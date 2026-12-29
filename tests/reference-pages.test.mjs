import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { referenceParts, referenceContents, splitReferencePart } from "../lib/reference-parts.ts";
import { saveReferencePage } from "../lib/reference-page-save.ts";
import { parseProblemCitations, translatedProblemCitations, preserveHiddenCitations, visibleProblemCitations } from "../lib/problem-citations.ts";
import { syncProblemCitations } from "../lib/problem-citations-db.ts";
import { syncConceptCitations } from "../lib/concept-citations-db.ts";
import { pageBibliographyResponse } from "../lib/page-bibliography.ts";
import { readerPageLinks, validateCitationPages } from "../lib/citation-pages-db.ts";
import { referenceContainer } from "../lib/reference-editions.ts";
import { matchingResource, citationSources } from "../lib/citation-resources-db.ts";

const intro = "Présentation de l’œuvre.\r\n\r\n";
const body = "\r\n### Proposition 1\r\n[Un problème](/problems/test) · $x^2$\r\n\r\n~~~\r\n## Livre III\r\n~~~\r\n";
const tail = "## Sources\r\nÀ conserver.\r\n";
const legacy = intro + "## Livre I" + body + tail;

test("legacy pages keep whitespace, mathematics, links, fences and unrelated sections exactly", () => {
  const part = splitReferencePart(legacy,"book-1");
  assert.deepEqual(part,{title:"Livre I", markdown:body, rest:intro+tail});
  assert.equal(splitReferencePart(legacy+"## Livre 1\nAutre", "book-1"),null);
  assert.equal(splitReferencePart("## Livre I\n~~~\n~~~\n"+tail,"book-1").rest,tail);
  const old = referenceParts(legacy,[{locator:"Livre II, proposition 4"}],true);
  const pages = [{id:1,key:"book-2",translations:[{language:"en",title:"Book II"}]}];
  const contents = referenceContents(old.parts,pages,"fr");
  assert.deepEqual(contents.map(p=>p.key),["book-1","book-2"]);
  assert.equal(contents[1].pageId,1);
  assert.equal(contents[1].language,"en");
  const mixed = [{id:2,key:"book-1",translations:[{language:"en",title:"Book I"}]}];
  const french = referenceContents(old.parts,mixed,"fr")[0];
  assert.deepEqual(french.languages,["fr","en"]);
  assert.equal(french.markdown,body);
  const english = referenceContents([],mixed,"en","en",[{language:"fr",descriptionMarkdown:legacy}])[0];
  assert.deepEqual(english.languages,["fr","en"]);
  assert.equal(english.pageId,2);
});

function cite(key, ref, locator, spoiler=false) {
  return {citationKey:key,referenceId:ref,locator,text:"Book",role:"SOURCE",url:null,note:null,spoiler,isPrimary:false};
}

test("multiple passages retain distinct keys, spoilers and localized text when edited, added, reordered or removed",()=>{
  const text=cite("q",12,"Question"), answer=cite("a",12,"Correction",true);
  const items=parseProblemCitations([text,answer]);
  assert.throws(()=>parseProblemCitations([text,{...text,citationKey:"copy"}]));
  assert.deepEqual(visibleProblemCitations(items,false),[text]);
  assert.deepEqual(preserveHiddenCitations(items,[{...text,locator:"Updated"}],false).map(c=>c.citationKey),["q","a"]);
  assert.throws(()=>preserveHiddenCitations(items,[{...answer,spoiler:false}],false));
  const localized=[{...answer,locator:"Solution"},text];
  const next=translatedProblemCitations(items,[answer,{...text,locator:"Updated"},cite("b",12,"Appendix")],localized);
  assert.deepEqual(next.map(c=>c.locator),["Solution","Updated","Appendix"]);
  assert.deepEqual(next.map(c=>c.spoiler),[true,false,false]);
  assert.deepEqual(translatedProblemCitations(items,[text],items),[text]);
  assert.deepEqual(translatedProblemCitations([text],items,[text]),items);
  const local={...text,citationKey:"legacy",text:"English title",note:"English note"};
  const expanded=translatedProblemCitations([text],items,[local]);
  const changed=translatedProblemCitations(items,[{...text,locator:"II.4"},answer],expanded);
  assert.deepEqual(changed,[{...local,locator:"II.4"},answer]);
});

const connection=process.env.CITATION_TEST_DATABASE_URL;
test("resource matches are explicit, unambiguous and limited to the public catalogue", {skip:!connection}, async()=>{
  const url = new URL(connection);
  assert.equal(url.hostname,"127.0.0.1"); assert.equal(url.port,"55436");
  const db = new PrismaClient({datasourceUrl:connection});
  const tag = "resources-"+randomUUID();
  const id = randomUUID().replaceAll("-","").slice(0,11);
  const video = "https://www.youtube.com/watch?v="+id;
  const short = "https://youtu.be/"+id+"?t=77";
  try {
    await assert.rejects(db.$transaction(async tx=>{
      const make = (key, data={})=>tx.libraryReference.create({data:{
        slug:tag+key, canonicalTitle:key, dedupeKey:tag+key, referenceType:"VIDEO", url:video, status:"PUBLISHED", ...data
      }});
      const draft = await make("draft",{status:"DRAFT"});
      const hidden = await make("hidden",{searchable:false});
      const website = await make("unrelated",{url:"https://example.org/"+id});
      assert.equal(await matchingResource(tx,short,"fr"),null);
      assert.deepEqual(await citationSources(tx,[draft.id,hidden.id]),{});
      const live = await make("one",{translations:{create:{displayTitle:"Le titre français",language:"fr"}}});
      assert.equal((await matchingResource(tx,short,"fr")).title,"Le titre français");
      assert.equal((await matchingResource(tx,short,"en")).id,live.id);
      assert.equal((await matchingResource(tx,website.url,"en")).id,website.id);
      await make("two",{url:short});
      assert.equal(await matchingResource(tx,video,"en"),null);
      assert.equal(await matchingResource(tx,"https://secret:pwd@site.test/","fr"),null);
      throw new Error("TEST_ROLLBACK");
    }),/^Error: TEST_ROLLBACK$/);
  } finally { await db.$disconnect(); }
});
test("independent FR/EN pages, explicit transfer, conflicts, editions, attribution, multiple citations and exports", {skip:!connection}, async()=>{
  const url=new URL(connection);
  assert.equal(url.hostname,"127.0.0.1"); assert.equal(url.port,"55436");
  const db=new PrismaClient({datasourceUrl:connection});
  const tag="pages-"+randomUUID();
  try {
    await assert.rejects(db.$transaction(async tx=>{
      const actor=await tx.user.create({data:{username:tag,profileSlug:tag,role:"MODERATOR"}});
      const creator=await tx.user.create({data:{username:tag+"-a",profileSlug:tag+"-a",role:"ADMIN"}});
      const make=(key,data={})=>tx.libraryReference.create({data:{slug:tag+key,canonicalTitle:key,dedupeKey:tag+key,
        status:"PUBLISHED",referenceType:"BOOK",createdById:creator.id,...data}});
      const book=await make("book",{translations:{create:{language:"fr",descriptionMarkdown:legacy,descriptionHtml:"original html"}},
        presentationRevisions:{create:{language:"fr",markdown:legacy,editedById:creator.id}}});
      const edition=await make("edition",{workId:book.id});
      const other=await make("other");
      const source=()=>tx.libraryReferenceTranslation.findFirstOrThrow({where:{referenceId:book.id}});
      const getPage=key=>tx.libraryReferencePage.findFirstOrThrow({where:{referenceId:book.id,key},include:{translations:true}});
      const initial=await source();
      const base={language:"fr",title:"Livre II",markdown:"Résumé II",key:null,version:0,transfer:false,sourceVersion:null};
      const save=(opts={},user=actor)=>saveReferencePage(tx,book.id,user,{...base,...opts},async text=>"<p>"+text+"</p>",true);
      await assert.rejects(save({},{...actor,role:"USER"}));
      await assert.rejects(save({title:"Livre I"}));
      const {key}=await save();assert.equal(key,"book-2");
      assert.deepEqual(await source(),initial);
      const page=await getPage(key);
      await save({key,version:1,title:"Géométrie",markdown:"Version 2"});
      await assert.rejects(save({key,version:1,markdown:"Stale"}));
      await save({key,title:"Book II",language:"en",markdown:"In English"});
      assert.deepEqual((await getPage(key)).translations.map(t=>t.markdown).sort(),["In English","Version 2"]);
      assert.equal((await getPage(key)).id,page.id);
      assert.equal(await tx.libraryReferencePresentationRevision.count({where:{pageId:page.id}}),3);
      assert.deepEqual(await source(),initial);
      const move={key:"book-1",title:"Livre I",markdown:body,sourceVersion:initial.updatedAt.toISOString()};
      await assert.rejects(save(move));
      await assert.rejects(save({...move,transfer:true,sourceVersion:"stale"}));
      assert.deepEqual(await source(),initial);
      await save({...move,markdown:body.replaceAll("\r\n","\n"),transfer:true});
      assert.equal((await source()).descriptionMarkdown,intro+tail);
      assert.equal((await getPage("book-1")).translations[0].markdown,body);
      const old=await tx.libraryReferencePresentationRevision.findMany({where:{referenceId:book.id,pageId:null},orderBy:{id:"asc"}});
      assert.equal(old[0].editedById,creator.id);assert.equal(old[0].markdown,legacy);assert.equal(old[1].previousMarkdown,legacy);
      const problem=await tx.problem.create({data:{slug:tag,language:"fr",title:"Test",bodyMarkdown:"A",bodyHtml:"A",authorId:actor.id}});
      const concept=await tx.concept.create({data:{slug:tag,title:"Test",bodyMarkdown:"A",bodyHtml:"A"}});
      const q={...cite("q",edition.id,"II.4"),pageId:page.id},a=cite("answer",edition.id,"Secret answer",true);
      const checkLink=(citation,owner,user)=>validateCitationPages(tx,[citation],[edition,other],[],owner,async()=>user);
      const owner={kind:"problem",id:problem.id}, member={...actor,role:"USER"};
      await assert.rejects(checkLink({...q,referenceId:other.id},owner,actor),/Invalid page/);
      await assert.rejects(checkLink(q,owner,member),/Invalid page/);
      await checkLink(q,owner,actor);
      await tx.problemLibraryReference.create({data:{...q,problemId:problem.id}});
      await tx.conceptLibraryReference.create({data:{conceptId:concept.id,citationKey:q.citationKey,referenceId:q.referenceId,pageId:page.id,text:q.text,locator:q.locator}});
      const translation=await tx.problem.create({data:{slug:tag+"-en",title:"Test",bodyMarkdown:"A",bodyHtml:"A",authorId:actor.id,
        language:"en",translationGroupId:problem.translationGroupId}});
      await checkLink(q,{kind:"problem",id:translation.id},member);
      await assert.rejects(checkLink({...q,citationKey:"new"},{kind:"problem",id:translation.id},member),/Invalid page/);
      await syncProblemCitations(tx,problem.id,[q,a]);
      await syncConceptCitations(tx,concept.id,[q,{...a,spoiler:false}]);
      const rows=()=>tx.problemLibraryReference.findMany({where:{problemId:problem.id},orderBy:{position:"asc"}});
      const before=await rows();
      assert.equal(before.length,2);
      const detail = {...a,resourceTitle:"Une vidéo",url:"https://example.org/video"};
      await syncProblemCitations(tx,problem.id,[q,detail]);
      await syncConceptCitations(tx,concept.id,[q,detail]);
      assert.equal((await rows())[1].resourceTitle,"Une vidéo");
      const title = async()=>(await tx.conceptLibraryReference.findFirstOrThrow({where:{conceptId:concept.id,citationKey:detail.citationKey}})).resourceTitle;
      assert.equal(await title(),"Une vidéo");
      await syncConceptCitations(tx,concept.id,[q,a]);
      assert.equal(await title(),null);
      assert.equal(await tx.conceptLibraryReference.count({where:{conceptId:concept.id}}),2);
      await syncProblemCitations(tx,problem.id,[a,q]);
      assert.equal((await rows())[0].resourceTitle,null);
      assert.deepEqual((await rows()).map(c=>c.id),[before[1].id,before[0].id]);
      assert.deepEqual(await readerPageLinks(tx,null,[q],"en"),{});
      assert.deepEqual(await readerPageLinks(tx,{...actor,role:"USER"},[q],"fr"),{});
      assert.equal((await readerPageLinks(tx,actor,[q],"en"))[page.id].title,"Book II");
      const info={type:"problem",slug:tag,title:"Problem",language:"en"};
      const bib=await (await pageBibliographyResponse(tx,info,[q,a],"bibtex")).text();
      assert.equal(bib.match(/@book\{/g)?.length,1);assert.match(bib,/II\.4/);assert.match(bib,/Secret answer/);
      const json=await (await pageBibliographyResponse(tx,info,visibleProblemCitations([q,a],false),"json")).text();
      assert.doesNotMatch(json,/Secret answer|pageId|Book II/);
      await syncProblemCitations(tx,problem.id,[{...q,pageId:undefined}]);
      assert.equal((await rows())[0].pageId,null);
      const data=new FormData();data.set("containerId",String(book.id));
      assert.equal(await referenceContainer(tx,data,"ARTICLE"),book.id);
      await assert.rejects(referenceContainer(tx,data,"BOOK"));
      await assert.rejects(referenceContainer(tx,data,"ARTICLE",book.id));
      const chapter=await make("article",{referenceType:"ARTICLE",containerId:book.id,collectionTitle:"Essais"});
      const article=await (await pageBibliographyResponse(tx,info,[cite("ch",chapter.id,"p. 10")],"bibtex")).text();
      assert.match(article,/@incollection\{/);assert.match(article,/booktitle = \{book\}/);assert.match(article,/series = \{Essais\}/);
      throw new Error("TEST_ROLLBACK");
    },{timeout:18000}),/^Error: TEST_ROLLBACK$/);
  } finally {await db.$disconnect();}
});
