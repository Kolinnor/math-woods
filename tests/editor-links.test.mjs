import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import * as links from '../lib/editor-links.ts';
import * as search from '../lib/reference-search.ts';
import * as ranking from '../lib/search-ranking.ts';
import * as library from '../lib/library.ts';
import * as articles from '../lib/articles.ts';
import * as permissions from '../lib/permissions.ts';
import { renderInlineMarkdown } from '../lib/markdown.ts';
const require = createRequire(import.meta.url);

test('all link destinations preserve custom text and can be reopened', () => {
  for (const type of links.EDITOR_LINK_TYPES) {
    const target = { targetType: type, slug: 'elements', title: 'Éléments' };
    const markup = links.editorLinkMarkup(target, 'les Éléments $x$');
    const parsed = links.parseEditorLink(markup);
    assert.equal(parsed.targetType, type); assert.equal(parsed.target, 'elements'); assert.equal(parsed.label, 'les Éléments $x$');
    assert.ok(links.editorLinkMarkup(target, '').includes('Éléments'));
    assert.equal(links.editorLinkMarkup({ ...target, slug: '../../admin' }, 'x'), '');
  }
  assert.equal(links.parseEditorLink('[x](https://evil.example)'), null);
  assert.equal(links.parseEditorLink('[x](/library/references/../../admin)'), null);
  assert.equal(links.parseEditorLink('[[Nombre premier|nombres premiers]]').target, 'Nombre premier');
});

test('PostgreSQL global search respects access, translations, accents, draft visibility and result limits', { skip: !process.env.MW_PGLITE_MODULE && process.env.MW_EDITOR_LINKS_INTEGRATION !== '1' }, async () => {
  await withEditorLinkDatabase(async db => {
    await db.exec(`
      CREATE TABLE "ExplorationArticle" (id INT, slug TEXT, title TEXT, language TEXT, "publishedAt" timestamp, "hiddenAt" timestamp);
      INSERT INTO "ExplorationArticle" VALUES (1,'foret','Forêt','fr',now(),null),(2,'foret-draft','Forêt privée','fr',null,null),(3,'foret-hidden','Forêt masquée','fr',now(),now());
      CREATE TABLE "Mathematician" (id INT PRIMARY KEY, slug TEXT, name TEXT, aliases TEXT[], status TEXT);
      CREATE TABLE "MathematicianTranslation" ("mathematicianId" INT, language TEXT, "displayName" TEXT);
      CREATE TABLE "HistoryMilestone" (id INT PRIMARY KEY, slug TEXT, status TEXT);
      CREATE TABLE "HistoryMilestoneTranslation" ("milestoneId" INT, title TEXT, language TEXT, "yearLabel" TEXT);
      CREATE TABLE "LibraryReference" (id INT PRIMARY KEY, slug TEXT, "canonicalTitle" TEXT, authors TEXT, publisher TEXT, year INT, doi TEXT, isbn TEXT, "citationKey" TEXT, url TEXT, edition TEXT, volume TEXT, translator TEXT, editors TEXT, journal TEXT, aliases TEXT[] DEFAULT '{}', "workId" INT, "containerId" INT, "collectionTitle" TEXT, status TEXT DEFAULT 'PUBLISHED', searchable BOOLEAN DEFAULT true, "mergedIntoId" INT, "referenceType" TEXT DEFAULT 'BOOK');
      CREATE TABLE "LibraryReferencePage" (id INT, "referenceId" INT);
      CREATE TABLE "LibraryReferencePageTranslation" ("pageId" INT, title TEXT);
      CREATE TABLE "LibraryReferenceTranslation" ("referenceId" INT, language TEXT, "displayTitle" TEXT, "descriptionMarkdown" TEXT);
      INSERT INTO "Mathematician" VALUES (1,'euclide','Euclid',ARRAY['Εὐκλείδης','Euclide'],'PUBLISHED'),(2,'euclide-private','Euclide privé','{}','DRAFT'),(3,'euclide-archived','Euclide archivé','{}','ARCHIVED'),(4,'euclide-review','Euclide en relecture','{}','PENDING_REVIEW'),(5,'euclide-work','Euclide à retravailler','{}','NEEDS_WORK');
      INSERT INTO "MathematicianTranslation" VALUES (1,'fr','Euclide'),(1,'en','Euclid');
      INSERT INTO "HistoryMilestone" VALUES (1,'elements-history','PUBLISHED'),(2,'euclide-draft','DRAFT');
      INSERT INTO "HistoryMilestoneTranslation" VALUES (1,'Les Éléments d’Euclide','fr','Antiquité'),(1,'Euclid’s Elements','en','Antiquity'),(2,'Euclide brouillon','fr','');
      INSERT INTO "LibraryReference" (id,slug,"canonicalTitle",authors) VALUES (1,'elements','Éléments','Euclide'),(2,'private','Éléments privés','Euclide'),(3,'hidden','Éléments cachés','Euclide'),(4,'merged','Éléments fusionnés','Euclide');
      UPDATE "LibraryReference" SET status='DRAFT' WHERE id=2;
      UPDATE "LibraryReference" SET searchable=false WHERE id=3;
      UPDATE "LibraryReference" SET "mergedIntoId"=1 WHERE id=4;
      INSERT INTO "LibraryReferenceTranslation" VALUES (1,'en','Elements',''),(1,'fr','Éléments','');
      INSERT INTO "LibraryReference" (id,slug,"canonicalTitle") SELECT n,'pagination-'||n,'Pagination '||n FROM generate_series(10,45) n;
    `);
    let user = { id: 1, role: 'ADMIN' }, language = 'fr', rateLimited = false, dbCalls = 0;
    const code = ts.transpileModule(readFileSync('app/api/links/suggest/route.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const modules = {
      '@prisma/client': require('@prisma/client'), '@/lib/auth': { getCurrentUser: async () => user }, '@/lib/permissions': permissions, '@/lib/articles': articles,
      '@/lib/db': { prisma: { $queryRaw: async sql => { dbCalls++; return (await db.query(sql.text,sql.values)).rows; } } },
      '@/lib/server-language': { getPreferredContentLanguage: async () => language }, '@/lib/rate-limit': { assertRateLimit: async () => { if(rateLimited) throw Error('limit'); } },
      '@/lib/request-security': { clientAddressFromHeaders: () => 'test' }, '@/lib/search-ranking': ranking, '@/lib/reference-search': search,
      '@/lib/editor-link-target': { resolveEditorLinkTarget: async () => null },
      '@/lib/library': library, '@/lib/markdown': { renderInlineMarkdown }, '@/lib/editor-links': links,
      '@/app/api/concepts/suggest/route': { GET: async () => Response.json({ concepts: [{ slug:'euclide', title:'Euclide',titleHtml:'Euclide',aliases:[] }] }) },
      '@/app/api/problems/suggest/route': { GET: async request => { assert.equal(new URL(request.url).searchParams.get('listed'),'1'); return Response.json({problems:[]}); } }
    };
    const exports={};vm.runInNewContext(code,{exports,require:name=>{assert.ok(modules[name],name);return modules[name];},URL,Request,Response,Error});
    const run = async (q, type='all') => exports.GET(new Request('http://localhost/api/links/suggest?'+new URLSearchParams({q,type})));
    let response=await run('euclide'), data=await response.json();
    assert.equal(response.headers.get('Cache-Control'),'private, no-store');
    assert.deepEqual(data.availableTypes,[...links.EDITOR_LINK_TYPES]);
    assert.deepEqual(new Set(data.results.map(r=>r.targetType)),new Set(['concept','mathematician','history','reference']));
    assert.equal(data.results.filter(r=>r.targetType==='mathematician').length,4);
    assert.equal(data.results.find(r=>r.slug==='euclide-private').meta, 'Brouillon');
    assert.equal(data.results.find(r=>r.slug==='euclide-review').meta, 'À relire');
    assert.equal(data.results.find(r=>r.slug==='euclide-work').meta, 'À retravailler');
    assert.ok(!data.results.some(r=>r.slug==='euclide-archived'));
    assert.ok(!data.results.some(r=>r.slug==='euclide-draft' || r.slug==='private'), 'other library categories retain their publication filters');
    const draftLink = links.editorLinkMarkup(data.results.find(r=>r.slug==='euclide-private'), 'Euclide');
    assert.equal(draftLink, '[Euclide](/library/mathematicians/euclide-private)');
    for (const role of ['ADMIN', 'OWNER']) {
      user={id:1,role};
      const draft=await (await run('euclide privé','mathematician')).json();
      assert.deepEqual(draft.results.map(r=>r.slug), ['euclide-private']);
    }
    assert.equal((await db.query('SELECT status FROM "Mathematician" WHERE id=2', [])).rows[0].status, 'DRAFT', 'link suggestions never publish drafts');
    for(const q of ['les ÉLÉMENTS','elements','Les E\u0301le\u0301ments']) {
      data=await (await run(q,'reference')).json();assert.deepEqual(data.results.map(r=>r.slug),['elements']);
    }
    data=await (await run('Εὐκλείδης','mathematician')).json();assert.equal(data.results[0].slug,'euclide');
    language='en';const englishDraft=await (await run('euclide privé','mathematician')).json();assert.equal(englishDraft.results[0].meta,'Draft');data=await (await run('euclide','mathematician')).json();assert.equal(data.results[0].title,'Euclid');
    data=await (await run('pagination','reference')).json();assert.equal(data.results.length,20);
    data=await (await run("x' OR 1=1 --",'reference')).json();assert.deepEqual(data.results,[]);
    for (const role of ['ADMIN', 'OWNER', 'MODERATOR']) {
      user={id:1,role};
      const found=await (await run('foret','exploration')).json();
      assert.deepEqual(found.results.map(r=>r.slug), ['foret']);
      if (role==='MODERATOR') assert.deepEqual(found.availableTypes,['concept','problem','exploration']);
    }
    for(const role of [null,'USER']) {
      user=role?{id:2,role}:null;const before=dbCalls;
      data=await (await run('euclide')).json();assert.deepEqual(data.availableTypes,['concept','problem']);assert.equal(dbCalls,before);
      data=await (await run('foret','exploration')).json();assert.deepEqual(data.results,[]);assert.equal(dbCalls,before);
      data=await (await run('euclide','mathematician')).json();assert.deepEqual(data.results,[]);assert.equal(dbCalls,before);
      data=await (await run('euclide','reference')).json();assert.deepEqual(data.results,[]);assert.equal(dbCalls,before);
    }
    assert.equal((await run('euclide','invalid')).status,400);
    rateLimited=true;assert.equal((await run('euclide')).status,429);
  });
});

test('future library links preserve titles, custom labels and destinations when reopened', async () => {
  for (const type of ['mathematician', 'history', 'reference']) {
    const title = 'Éléments (livre I) & suites';
    const link = links.missingEditorLink(type, title, 'ce texte $x$');
    assert.ok(link);
    const parsed = links.parseEditorLink(link.markup);
    assert.equal(parsed.targetType, type);
    assert.equal(parsed.target, 'elements-livre-i-suites');
    assert.equal(parsed.missingTitle, title);
    assert.equal(parsed.label, 'ce texte $x$');
    assert.equal(new URL(link.createHref, 'https://mathwoods.test').searchParams.get('title'), title);
    assert.equal(links.editorLinkMarkup({targetType: type, slug: parsed.target, title, missingTitle: parsed.missingTitle}, parsed.label), link.markup);
    const html = await renderInlineMarkdown(link.markup);
    assert.ok(html.includes('missingTitle='), html);
    assert.ok(html.includes('%28livre%20I%29'), html);
  }
  assert.equal(links.missingEditorLink('concept', 'Éléments', 'les éléments').markup, '[[Éléments|les éléments]]');
  for (const type of ['all', 'problem', 'invalid']) assert.equal(links.missingEditorLink(type, 'Absent', ''), null);
  assert.equal(links.missingEditorLink('reference', 'new', ''), null);
  assert.equal(links.missingEditorLink('reference', 'export', ''), null);
  assert.equal(links.missingEditorLink('history', '!!!', ''), null);
  assert.equal(links.missingLibraryTitle('elements', 'Autre titre'), null);
  assert.equal(links.missingLibraryTitle('elements', ['Éléments']), null);
  assert.equal(links.parseEditorLink('[x](/library/history/absent?missingTitle=Autre)'), null);
  assert.equal(links.parseEditorLink('[x](/problems/absent?missingTitle=Absent)'), null);
});


// Optional real PostgreSQL run: temporary tables shadow the production-shaped
// names on one local transaction connection, and every write is rolled back.
async function withEditorLinkDatabase(run) {
  if (process.env.MW_PGLITE_MODULE) {
    const { PGlite } = await import(pathToFileURL(process.env.MW_PGLITE_MODULE).href);
    const db = new PGlite();
    try { await run(db); } finally { await db.close(); }
    return;
  }
  const { default: nextEnv } = await import('@next/env');
  nextEnv.loadEnvConfig(process.cwd(), true);
  if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)) throw Error('Local database required');
  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient(), rollback = new Error('test rollback');
  try {
    await db.$transaction(async tx => {
      await run({
        exec: async sql => {
          for (const statement of sql.replaceAll('CREATE TABLE ', 'CREATE TEMP TABLE ').split(';').map(s=>s.trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
        },
        query: async (sql, values) => ({ rows: await tx.$queryRawUnsafe(sql, ...values) })
      });
      throw rollback;
    }, { timeout: 30000 });
  } catch (error) { if (error !== rollback) throw error; }
  finally { await db.$disconnect(); }
}
