import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {notifyContentEdit, notifyLibraryEdit, libraryContentFingerprint} from '../lib/content-edit-notifications.ts';
import {conceptEditNotificationTitle} from '../lib/content-edit-notification-copy.ts';
import {localizeNotification} from '../lib/notification-copy.ts';
import * as permissions from '../lib/permissions.ts';
import * as limits from '../lib/content-limits.ts';
import * as feedback from '../lib/form-feedback.ts';
const require=createRequire(import.meta.url);

function recipientsDb({muted=[],fail=false}={}) {
  const writes=[];
  const users=[{id:1,username:'author',role:'MODERATOR',deletedAt:null},{id:2,username:'editor',role:'ADMIN',deletedAt:null},{id:3,username:'ancient-tree',role:'OWNER',deletedAt:null},{id:4,username:'gone',role:'USER',deletedAt:new Date()}];
  const db={
    user:{findMany:async({where})=>users.filter(u=>!u.deletedAt&&u.id!==where.id.not&&where.OR.some(rule=>Object.entries(rule).every(([k,v])=>u[k]===v)))},
    notificationPreference:{findUnique:async({where})=>muted.includes(where.userId_type.userId)?{enabled:false}:null},
    notification:{create:async({data})=>{if(fail)throw Error('notification failure');writes.push(data);return data}}
  };
  return {db,writes};
}
const input={kind:'reference',actorId:2,actorName:'Editor',creatorId:1,contentTitle:'Les "Éléments"',href:'/library/references/elements'};

test('library edits notify creator and owner once, excluding self/deleted users and respecting preferences',async()=>{
  for(const [changes,muted,expected] of [[{},[],[1,3]],[{creatorId:3},[],[3]],[{actorId:1},[],[3]],[{actorId:3},[],[1]],[{creatorId:4},[],[3]],[{creatorId:null},[],[3]],[{},[1,3],[]]]){
    const h=recipientsDb({muted});await notifyContentEdit(h.db,{...input,...changes});
    assert.deepEqual(h.writes.map(n=>n.userId),expected);
    assert.ok(h.writes.every(n=>n.type==='LIBRARY_ENTRY_EDITED'));
  }
});
test('solution edits only notify the author, with their own separate preference',async()=>{
  for(const [actorId,muted,expected] of [[2,[],[1]],[1,[],[]],[2,[1],[]]]){
    const h=recipientsDb({muted});await notifyContentEdit(h.db,{...input,kind:'solution',actorId});
    assert.deepEqual(h.writes.map(n=>n.userId),expected);
    assert.ok(h.writes.every(n=>n.type==='SOLUTION_EDITED'));
  }
});
test('library comparison ignores review bookkeeping, render cache and recreated relation IDs, but detects actual edits',async()=>{
  const before={id:1,status:'PUBLISHED',reviewedAt:'old',translations:[{id:11,language:'fr',biographyMarkdown:'A',biographyHtml:'A',relatedItems:[{id:12,referenceId:5,position:0}]}]};
  const same={...before,updatedAt:new Date(),reviewedAt:null,status:'PENDING_REVIEW',translations:[{...before.translations[0],id:99,biographyHtml:'<p>A</p>',relatedItems:[{id:23,referenceId:5,position:0}]}]};
  assert.equal(libraryContentFingerprint(before),libraryContentFingerprint(same));
  for(const kind of ['mathematician','reference','milestone']){
    const h=recipientsDb();let after=same;
    const model={findUnique:async()=>after};Object.assign(h.db,{mathematician:model,libraryReference:model,historyMilestone:model});
    await notifyLibraryEdit(h.db,before,{...input,kind,id:1});assert.equal(h.writes.length,0);
    after={...same,translations:[{...same.translations[0],biographyMarkdown:'Changed'}]};
    await notifyLibraryEdit(h.db,before,{...input,kind,id:1});assert.equal(h.writes.length,2);
  }
  assert.notEqual(libraryContentFingerprint(before),libraryContentFingerprint({...before,translations:[{...before.translations[0],relatedItems:[{id:12,referenceId:6,position:0}]}]}));
});
test('new notifications render in French and English without exposing stored JSON or breaking quoted titles',async()=>{
  for(const kind of ['mathematician','reference','milestone','solution']){
    const h=recipientsDb();await notifyContentEdit(h.db,{...input,kind});
    for(const locale of ['fr','en']){
      const copy=localizeNotification(h.writes[0],locale);
      assert.ok(copy.body.includes(input.contentTitle));assert.ok(copy.body.includes('Editor'));assert.ok(!copy.body.startsWith('{'));
    }
  }
  for(const [fields,title] of [[['historyMarkdown'],'Histoire du concept modifiée'],[['historyEnabled'],'Histoire du concept modifiée'],[['proofs'],'Preuves du concept modifiées'],[['historyMarkdown','proofs','bodyMarkdown'],'Histoire et preuves du concept modifiées'],[['bodyMarkdown'],'Concept modifié']]){
    assert.equal(localizeNotification({type:'CONCEPT_EDITED',title:conceptEditNotificationTitle(fields),body:'Editor edited "Test".'},'fr').title,title);
  }
});

function solutionFixture({actorId=2,body='changed',deny=false,fail=false}={}) {
  const h=recipientsDb({fail});let current={id:10,authorId:1,language:'fr',bodyMarkdown:'old',problem:{slug:'test',title:'Test',language:'fr'}};const revisions=[];
  const db={...h.db,problemProof:{findUnique:async()=>structuredClone(current),update:async({data})=>{current={...current,...data};return current}},pageRevision:{create:async({data})=>{revisions.push(data);return data}}};
  db.$transaction=async callback=>{const before=structuredClone(current);try{return await callback(db)}catch(e){current=before;revisions.length=0;h.writes.length=0;throw e}};
  const noop=async()=>{};
  const modules={
    '@prisma/client':require('@prisma/client'),'@/lib/content-edit-notifications':{notifyContentEdit},
    '@/lib/db':{prisma:db},'@/lib/auth':{requireVerifiedUser:async()=>({id:actorId,role:'ADMIN'})},
    '@/lib/rate-limit':{assertRateLimit:noop},'@/lib/content-limits':limits,'@/lib/form-feedback':feedback,
    '@/lib/permissions':{...permissions,canEditSolution:()=>!deny},'@/lib/languages':{editableContentLanguage:(_submitted,prior)=>prior},
    '@/lib/markdown':{renderMarkdown:async value=>value},'@/lib/transaction-lock':{acquireTransactionLock:noop},
    '@/lib/internal-links':{syncInternalLinks:noop},'@/lib/user-display':{displayNameForUser:()=> 'Editor'},
    '@/lib/citation-draft-receipt':{acknowledgeCitationDraft:noop},'@/lib/translation-routing':{contentLanguageViewHref:()=>'/problems/test'},
    'next/cache':{revalidatePath:()=>{}},'next/navigation':{redirect:()=>{}}
  };
  const code=ts.transpileModule(readFileSync('lib/actions/proof-actions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const actions={};new Function('exports','require',code)(actions,name=>modules[name]??{});
  const form=new FormData();form.set('bodyMarkdown',body);
  return {...h,revisions,save:()=>actions.updateProofAction(10,'test',form),current:()=>current};
}
test('actual solution save notifies only for a successful changed save and links to the open history',async()=>{
  const h=solutionFixture();await h.save();assert.equal(h.writes.length,1);assert.equal(h.revisions.length,1);
  assert.equal(h.writes[0].href,'/problems/test/proofs/10/discussion?history=1#solution-edit-history');
  const same=solutionFixture({body:'old'});await same.save();assert.equal(same.writes.length,0);assert.equal(same.revisions.length,0);
  const own=solutionFixture({actorId:1});await own.save();assert.equal(own.writes.length,0);
  const denied=solutionFixture({deny:true});await assert.rejects(denied.save(),/cannot edit/);assert.equal(denied.writes.length,0);
  const failed=solutionFixture({fail:true});await assert.rejects(failed.save(),/notification failure/);assert.equal(failed.current().bodyMarkdown,'old');assert.equal(failed.revisions.length,0);
});

test('library notifications respect draft visibility rather than revealing private titles', async () => {
  for (const [kind, expected] of [['reference', [1]], ['milestone', [1]], ['mathematician', [1,3]]]) {
    const h=recipientsDb(); await notifyContentEdit(h.db,{...input,kind,entryStatus:'DRAFT'});
    assert.deepEqual(h.writes.map(n=>n.userId),expected);
  }
});
