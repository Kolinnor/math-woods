import * as bibliography from "../lib/reference-bibtex.ts";
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as permissions from '../lib/permissions.ts';
import { fr } from '../lib/i18n/dictionaries/fr.ts';

const require = createRequire(import.meta.url), root = process.cwd();
function fixture(user = null, entry = null) {
  const queries = [], cache = new Map();
  const db = new Proxy({}, { get: (_, model) => new Proxy({}, { get: (_, method) => async args => {
    queries.push({ model, method, ...args });
    if (method === 'count') return 0;
    if (method === 'findFirst') return null;
    if (method === 'findUnique') return model === 'libraryHomepageSelection' ? null : entry;
    return [];
  } }) });
  const modules = {
    '@/lib/auth': {
      getCurrentUser: async () => user,
      getLibraryContributor: async () => user && permissions.hasTrustedPrivileges(user.role) ? user : null,
      requireModerator: async () => { if (!user || !permissions.hasTrustedPrivileges(user.role)) throw Error('TRUSTED_GATE'); return user; },
      requireOwner: async () => { if (!user || !permissions.canUseOwnerTools(user)) throw Error('OWNER_GATE'); return user; },
      requireAdmin: async () => { throw Error('ADMIN_GATE'); },
      requireVerifiedUser: async () => { if (!user || !permissions.isVerifiedContributor(user)) throw Error('SIGN_IN'); return user; }
    },
    '@/lib/library-images': { IMAGES_PER_PAGE: 18, libraryImages: async () => { queries.push({model:'images'}); return []; } },
    '@/lib/reference-bibtex': bibliography,
    '@/lib/db': { prisma: db }, '@/lib/permissions': permissions,
    '@/lib/i18n/server': { getInterfaceLocale: async () => 'fr', getTranslations: async () => fr },
    'next/navigation': { notFound: () => { throw Error('NOT_FOUND'); }, permanentRedirect: () => { throw Error('REDIRECT'); } },
    'next/link': { default: 'a' }
  };
  function load(name, from = root) {
    if (name in modules) return modules[name];
    if (name.startsWith('@/lib/actions/')) return new Proxy({}, { get: () => async () => ({error:''}) });
    if (name.startsWith('@/components/')) return new Proxy({}, { get: (_, key) => String(key) });
    if (!name.startsWith('@/') && !name.startsWith('.') && !path.isAbsolute(name)) return require(name);
    const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(from, name);
    const file = [base, `${base}.ts`, `${base}.tsx`].find(candidate => existsSync(candidate));
    if (!file) throw Error(`Missing module ${name}`);
    if (cache.has(file)) return cache.get(file);
    const exports = {}; cache.set(file, exports);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    new Function('exports', 'require', code)(exports, dependency => load(dependency, path.dirname(file)));
    return exports;
  }
  return { load: file => load(path.join(root, file)), queries };
}


const catalogues = ['app/library/page.tsx','app/library/quotes/page.tsx','app/library/history/page.tsx','app/library/mathematicians/page.tsx','app/library/references/page.tsx'];
const details = ['app/library/mathematicians/[slug]/page.tsx','app/library/history/[slug]/page.tsx','app/library/references/[slug]/page.tsx'];
const history = 'app/library/references/[slug]/history/page.tsx';
const readers = [null, {id:2,role:'USER',emailVerifiedAt:null}, {id:2,role:'USER',emailVerifiedAt:new Date()}];
const args = {params:Promise.resolve({slug:'example'}),searchParams:Promise.resolve({})};

test('guests and ordinary members can browse published content without editing rights',async()=>{
 for(const user of readers) {
  const f=fixture(user);
  for(const file of [...catalogues,'app/library/layout.tsx']) {
   const page=await f.load(file).default(args);
   assert.ok(page,file);
   assert.ok(!page.props.actions,file);
  }
  for(const params of [{add:'1'},{edit:'example'},{translate:'example'}]) {
   const page=await f.load('app/library/quotes/page.tsx').default({searchParams:Promise.resolve({...params,status:'archived'})});
   assert.ok(!page.props.actions);
   assert.ok(!JSON.stringify(page).includes('QuoteEditor'));
  }
  assert.ok(f.queries.filter(q=>q.model==='quote').every(q=>q.where.archivedAt===null));
  const person=fixture(user,{status:'PUBLISHED',name:'Ada',translations:[]});
  assert.equal((await person.load(details[0]).generateMetadata(args)).title,'Ada');
 }
});

test('direct requests to contribution, revision history and editing pages still require a trusted role',async()=>{
 for(const user of readers) {
  for(const file of [history,'app/library/references/[slug]/pages/edit/page.tsx','app/library/contribute/page.tsx',...['history','mathematicians','references','quotes'].flatMap(kind=>[`app/library/${kind}/new/page.tsx`,`app/library/${kind}/[slug]/edit/page.tsx`])]) {
   await assert.rejects(fixture(user,{id:1,slug:'example',status:'PUBLISHED',createdById:2,translations:[]}).load(file).default(args),/TRUSTED_GATE/,file);
  }
 }
});

test('unpublished entries and retired records are unavailable to readers even via direct URLs',async()=>{
 for (const user of readers) {
  for (const status of ['DRAFT','PENDING_REVIEW','NEEDS_WORK','ARCHIVED']) {
   const f=fixture(user,{id:1,slug:'example',status,createdById:2,name:'Private',translations:[]});
   for (const file of details) await assert.rejects(f.load(file).default(args),/NOT_FOUND/);
   assert.equal((await f.load(details[0]).generateMetadata(args)).title,'Mathematician');
   for (const query of f.queries.filter(q=>q.method==='findUnique' && q.where.slug==='example')) {
    assert.equal(query.where.status,'PUBLISHED');
   }
  }
  const f=fixture(user,{id:1,slug:'example',status:'PUBLISHED',searchable:false});
  await assert.rejects(f.load('app/library/references/[slug]/page.tsx').default(args),/NOT_FOUND/);
  assert.deepEqual(f.queries.find(q=>q.model==='libraryReference').where,{slug:'example',status:'PUBLISHED',searchable:true,mergedIntoId:null});
 }
});

test('all trusted roles can render the shared layout and catalogues',async()=>{
 for(const role of ['MODERATOR','ADMIN','OWNER']) for(const file of [...catalogues,'app/library/layout.tsx']) {
  assert.ok(await fixture({id:2,role}).load(file).default(args),`${role}: ${file}`);
 }
});

test('only the owner can see or query the image catalogue, even via direct URLs', async () => {
  for (const role of [null, 'USER', 'MODERATOR', 'ADMIN', 'OWNER']) {
    const f = fixture(role && {id: 2, role, emailVerifiedAt: new Date()});
    const { LibraryTabs } = f.load('components/library/LibraryTabs.tsx');
    for (const locale of ['fr', 'en']) {
      const tabs = LibraryTabs({active:'references', locale, role:role ?? undefined});
      const links = tabs.props.children.props.children.map(item => item.props.href);
      assert.equal(links.includes('/library/images'), role === 'OWNER');
      assert.ok(links.includes('/library/references'));
    }
    const page = f.load('app/library/images/page.tsx').default;
    const request = {searchParams: Promise.resolve({q:'portrait', kind:'history', page:'2'})};
    if (role === 'OWNER') {
      assert.ok(await page(request));
      assert.equal(f.queries.length, 1);
    } else {
      await assert.rejects(page(request), /OWNER_GATE/);
      assert.equal(f.queries.length, 0);
    }
  }
});

test('entry visibility still protects other authors drafts from trusted members',async()=>{
 for(const file of [...details,history]) {
  const f=fixture({id:2,role:'MODERATOR'},{id:1,slug:'private',status:'DRAFT',createdById:77,name:'Private',translations:[]});
  await assert.rejects(f.load(file).default(args),/NOT_FOUND/);
  assert.ok(!f.queries.some(q=>q.model==='libraryReferencePresentationRevision'));
 }
 const f=fixture({id:2,role:'MODERATOR'},{name:'Private',status:'DRAFT',createdById:77,translations:[]});
 assert.equal((await f.load('app/library/mathematicians/[slug]/page.tsx').generateMetadata(args)).title,'Mathematician');
});

test('both catalogue export formats reject guests and ordinary members before querying data',async()=>{
 for(const user of [null,{id:2,role:'USER',emailVerifiedAt:new Date()}]) for(const format of ['json','bibtex']) {
  const f=fixture(user), response=await f.load('app/library/references/export/route.ts').GET(new Request(`https://example.test/library/references/export?format=${format}`));
  assert.equal(response.status,403);assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal(f.queries.length,0);
 }
 for(const role of ['MODERATOR','ADMIN','OWNER']) {
  const f=fixture({id:2,role}),response=await f.load('app/library/references/export/route.ts').GET(new Request('https://example.test/library/references/export?format=json'));
  assert.equal(response.status,200);assert.deepEqual(await response.json(),[]);
  assert.deepEqual(f.queries[0].where,{status:'PUBLISHED',searchable:true,mergedIntoId:null});
 }
});

test('opening the library leaves indexing unchanged and era management stays admin-only',async()=>{
 const f=fixture({id:2,role:'MODERATOR'});
 assert.equal((await f.load('app/sitemap.ts').default()).some(item=>item.url.includes('/library')),false);
 assert.equal(f.queries.some(q=>['mathematician','historyMilestone','libraryReference'].includes(q.model)),false);
 assert.deepEqual(f.load('app/library/layout.tsx').metadata.robots,{index:false,follow:false});
 await assert.rejects(f.load('app/library/eras/page.tsx').default(args),/ADMIN_GATE/);
});

test('missing library links keep their original title and prefill the matching creation form', async () => {
  for (const [section,type,field] of [['mathematicians','mathematician','name'],['history','history','translation'],['references','reference','canonicalTitle']]) {
    const title='Éléments (I)', slug='elements-i';
    const f=fixture({id:2,role:'ADMIN'});
    const page=await f.load(`app/library/${section}/[slug]/page.tsx`).default({params:Promise.resolve({slug}),searchParams:Promise.resolve({missingTitle:title})});
    assert.equal(page.type,'LibraryMissingEntry');assert.equal(page.props.title,title);assert.equal(page.props.type,type);
    const component=f.load('components/library/LibraryMissingEntry.tsx');
    const landing=component.LibraryMissingEntry(page.props);
    assert.equal(landing.props.title,title);
    assert.throws(()=>component.LibraryMissingEntry({...page.props,title:'Unrelated'}),/NOT_FOUND/);
    assert.throws(()=>component.LibraryMissingEntry({...page.props,title:undefined}),/NOT_FOUND/);
    const created=await f.load(`app/library/${section}/new/page.tsx`).default({searchParams:Promise.resolve({title})});
    const form=created.props.children.find(child=>child.props?.values);
    assert.equal(field==='translation'?form.props.values.translation.title:form.props.values[field],title);
    for (const user of [null,{id:5,role:'USER',emailVerifiedAt:new Date()}]) {
      await assert.rejects(fixture(user).load(`app/library/${section}/[slug]/page.tsx`).default({params:Promise.resolve({slug}),searchParams:Promise.resolve({missingTitle:title})}),/NOT_FOUND/);
    }
    const privateEntry={id:1,slug,status:'DRAFT',createdById:77,name:title,translations:[]};
    await assert.rejects(fixture({id:2,role:'MODERATOR'},privateEntry).load(`app/library/${section}/[slug]/page.tsx`).default({params:Promise.resolve({slug}),searchParams:Promise.resolve({missingTitle:title})}),/NOT_FOUND/);
  }
});
