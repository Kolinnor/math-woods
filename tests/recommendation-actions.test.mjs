import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function fixture(){
  let user={id:1};const events=[],loads=[],limits=[];
  const modules={
    'next/cache':{revalidatePath:path=>assert.equal(path,'/')},
    '@/lib/auth':{getCurrentUser:async()=>user,requireUser:async()=>{if(!user)throw Error('login');return user}},
    '@/lib/db':{prisma:{recommendationBatch:{findFirst:async({where})=>where.id==='owned'&&where.userId===1?{problemIds:[10,11]}:null},problem:{findFirst:async({where})=>where.id===10&&where.status==='PUBLISHED'&&where.listed?{id:10,translationGroupId:'g10'}:null}}},
    '@/lib/rate-limit':{assertRateLimit:async(...args)=>limits.push(args)},
    '@/lib/recommendation-engine':{recommendationsForUser:async(...args)=>{loads.push(args);return {batchId:'test'}}},
    '@/lib/recommendation-presentation':{recommendationBatchView:async data=>data},
    '@/lib/recommendation-events':{recordRecommendationEvent:async event=>events.push(event)},
    '@/lib/problem-recommendation-eligibility':{RECOMMENDABLE_PROBLEM_WHERE:{isConjecture:false,difficulty:{lt:90}}},
    '@/lib/i18n/server':{getInterfaceLocale:async()=>'fr'},
    '@/lib/languages':{isActiveContentLanguage:language=>['fr','en'].includes(language)}
  };
  const exports={};const source=ts.transpileModule(readFileSync('lib/actions/recommendation-batch-actions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',source)(exports,name=>{assert.ok(name in modules,name);return modules[name]});
  return {...exports,events,loads,limits,guest:()=>{user=null}};
}
test('only an owned batch containing a visible problem can record a shown event',async()=>{
  const h=fixture();
  for(const [batch,id] of [['foreign',10],['owned',99],['owned',11],['owned',-1],['owned',1.5],[['owned'],10]])await h.markRecommendationShownAction(batch,id);
  assert.equal(h.events.length,0);
  await h.markRecommendationShownAction('owned',10);
  assert.deepEqual(h.events,[{userId:1,eventType:'SHOWN',problem:{id:10,translationGroupId:'g10'}}]);
  h.guest();await h.markRecommendationShownAction('owned',10);assert.equal(h.events.length,1);
});
test('renewal validates input, uses the authenticated user and applies a separate rate limit',async()=>{
  const h=fixture(),input={language:'fr',mode:'reader',refreshKey:'valid-renewal-key-1',batchId:'owned'};
  await h.loadRecommendationBatchAction(input);
  assert.equal(h.loads[0][0],1);assert.equal(h.loads[0][1],5);assert.equal(h.loads[0][2],'fr');
  assert.ok(h.limits.some(([key,limit])=>key==='recommendation-refresh:1'&&limit===12));
  for(const invalid of [null,{...input,language:'unknown'},{...input,mode:'other'},{...input,refreshKey:'short'},{...input,batchId:['owned']}])await assert.rejects(h.loadRecommendationBatchAction(invalid),/Invalid selection/);
  assert.equal(h.loads.length,1);
  for(const extra of [{change:'max'},{change:'easier',batchId:undefined},{change:'harder',mode:'cards'},{change:'automatic',refreshKey:undefined}]){
    await assert.rejects(h.loadRecommendationBatchAction({...input,...extra}),/Invalid selection/);
  }
  await h.loadRecommendationBatchAction({...input,change:'harder',userId:999,preview:true});
  assert.deepEqual(h.loads[1],[1,5,'fr',{batchId:'owned',refreshKey:input.refreshKey,change:'harder'}]);
  h.guest();await assert.rejects(h.loadRecommendationBatchAction(input),/login/);
});
