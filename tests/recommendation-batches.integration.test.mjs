import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import nextEnv from '@next/env';
import {PrismaClient} from '@prisma/client';
import {dailyProblemDateKey,addDaysToDateKey} from '../lib/daily-problem-schedule.ts';
const require=createRequire(import.meta.url);

test('PostgreSQL: rolling batches, manual renewal, back, ownership, community counts and eligibility', {skip:process.env.RUN_RECOMMENDATION_DB_TESTS!=='1'},async()=>{
  nextEnv.loadEnvConfig(process.cwd(),true);
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.DATABASE_URL).hostname),'Local database only');
  const db=new PrismaClient(),prefix=`reco-${Date.now()}`,users=[];
  const reads=[];
  let aggregates=0;
  globalThis.__recommendationTestDb=db.$extends({query:{
    $queryRaw({args,query}){aggregates++;return query(args)},
    problem:{findMany({args,query}){
      reads.push({ids:args.where.id?.in,fullText:!!args.select?.bodyMarkdown});
      args.where={AND:[args.where??{},{slug:{startsWith:prefix}}]};
      return query(args);
    }}
  }});
  const built=await build({stdin:{contents:'export * from "./lib/recommendation-engine.ts"; export * from "./lib/recommendation-community.ts"; export * from "./lib/daily-problem-flashback.ts"',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,plugins:[{name:'fixture-db',setup(b){b.onResolve({filter:/^@\/lib\/db$/},()=>({path:'db',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const prisma=globalThis.__recommendationTestDb;',loader:'js'}))}}]});
  const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);
  const {recommendationsForUser,recommendationShadowForUser,recommendationCommunityCounts,loadDailyProblemFlashback}=mod.exports;
  const old=new Date(Date.now()-100*86400000);
  try {
    for(let i=0;i<5;i++)users.push(await db.user.create({data:{username:`${prefix}-${i}`,profileSlug:`${prefix}-${i}`,displayName:`Recommendation fixture ${i}`,mathLevel:'UNDERGRAD',mathematicalDomains:['ALGEBRA'],emailVerifiedAt:new Date()}}));
    const [author,reader,other,liker1,liker2]=users;
    const make=async(suffix,values={})=>db.problem.create({data:{slug:`${prefix}-${suffix}`,title:`Test ${suffix}`,authorId:author.id,language:'fr',status:'PUBLISHED',listed:true,qualityStatus:'REVIEWED',difficulty:38,domain:'ALGEBRA',bodyMarkdown:'Question de test.',bodyHtml:'<p>Question de test.</p>',...values}});
    const entries=[];
    for(let i=0;i<25;i++)entries.push(await make(`fit-${i}`));
    for(let i=0;i<4;i++){entries.push(await make(`easy-${i}`,{difficulty:20}));entries.push(await make(`domain-${i}`,{domain:'TOPOLOGY'}));}
    const archive=await make('archive',{createdAt:old});
    const translation=await make('archive-en',{language:'en',createdAt:old,translationGroupId:archive.translationGroupId,translatedFromProblemId:archive.id});
    await db.problemFavorite.createMany({data:[{problemId:archive.id,userId:liker1.id},{problemId:translation.id,userId:liker1.id},{problemId:archive.id,userId:author.id}]});
    await db.problemRecommendationExposure.createMany({data:[
      {userId:liker1.id,problemId:archive.id,translationGroupId:archive.translationGroupId},
      {userId:other.id,problemId:archive.id,translationGroupId:archive.translationGroupId,exposureCount:0}
    ]});
    await db.problemAttempt.create({data:{userId:liker1.id,problemId:translation.id,status:'STARTED',discussionUnlockAt:new Date()}});
    const [stats,concurrentStats]=await Promise.all([recommendationCommunityCounts(),recommendationCommunityCounts()]);
    assert.equal(stats,concurrentStats);
    assert.deepEqual(stats.get(archive.translationGroupId),{likes:1,viewers:1},'deduplicate translations and visits, ignore author and zero opens');
    await db.problemAttempt.deleteMany({where:{userId:liker1.id}});
    const shadow=await recommendationShadowForUser(reader.id,5,'fr');
    assert.equal(shadow.recommendations.find(x=>x.selectionReason==='archive')?.problem.id,archive.id);
    assert.equal(await db.recommendationBatch.count({where:{userId:reader.id}}),0,'shadow inspection is read only');
    await db.problemFavorite.create({data:{problemId:translation.id,userId:liker2.id}});
    const [first,concurrent]=await Promise.all([recommendationsForUser(reader.id,5,'fr'),recommendationsForUser(reader.id,5,'fr')]);
    assert.equal(first.batchId,concurrent.batchId,'concurrent requests share a batch');
    assert.equal(aggregates,1,'community counts shared across concurrent and sequential requests');
    const realNow=Date.now;
    try {
      const start=realNow();
      Date.now=()=>start+59*60000;
      assert.equal(await recommendationCommunityCounts(),stats);
      Date.now=()=>start+60*60000;
      const [updated,concurrentUpdate]=await Promise.all([recommendationCommunityCounts(),recommendationCommunityCounts()]);
      assert.equal(updated,concurrentUpdate);
      assert.equal(updated.get(archive.translationGroupId).likes,2);
      assert.equal(aggregates,2,'a single refresh picks up new likes after one hour');
    } finally { Date.now=realNow; }
    assert.ok(reads.every(r=>!r.fullText || r.ids?.length<=5),'never load the text for every candidate');
    reads.length=0;
    await recommendationsForUser(reader.id,5,'fr',{batchId:first.batchId});
    assert.deepEqual(reads,[{ids:first.recommendations.map(x=>x.problem.id),fullText:true}],'a complete batch rechecks only its five problems');
    assert.deepEqual(first.recommendations.map(x=>x.problem.id),concurrent.recommendations.map(x=>x.problem.id));
    assert.equal(first.recommendations.find(item=>item.selectionReason==='archive')?.problem.id,archive.id);
    const refreshed=await recommendationsForUser(reader.id,5,'fr',{batchId:first.batchId,refreshKey:'manual-fixture-0001'});
    assert.notEqual(refreshed.batchId,first.batchId);
    assert.ok(refreshed.recommendations.some(x=>!first.recommendations.some(y=>y.problem.id===x.problem.id)));
    const back=await recommendationsForUser(reader.id,5,'fr',{batchId:first.batchId});
    assert.deepEqual(back.recommendations.map(x=>x.problem.id),first.recommendations.map(x=>x.problem.id));
    const repeat=await recommendationsForUser(reader.id,5,'fr',{refreshKey:'manual-fixture-0001'});assert.equal(repeat.batchId,refreshed.batchId);
    const foreign=await recommendationsForUser(other.id,5,'fr',{batchId:first.batchId});assert.notEqual(foreign.batchId,first.batchId);

    const ids=batch=>batch.recommendations.map(x=>x.problem.id);
    const before=ids(foreign);
    await db.problemAttempt.create({data:{userId:other.id,problemId:before[1],status:'SOLVED',discussionUnlockAt:new Date()}});
    const [afterSolve,fromHome]=await Promise.all([
      recommendationsForUser(other.id,5,'fr',{batchId:foreign.batchId}),
      recommendationsForUser(other.id,5,'fr')
    ]);
    assert.equal(afterSolve.recommendations.length,5,'solving one of five must fill the gap on reload');
    assert.equal(afterSolve.batchId,foreign.batchId);
    assert.deepEqual(ids(fromHome),ids(afterSolve),'concurrent readers share the replacement');
    assert.equal(new Set(ids(afterSolve)).size,5);
    assert.ok(!ids(afterSolve).includes(before[1]));
    for(const i of [0,2,3,4])assert.equal(ids(afterSolve)[i],before[i],'unaffected slots do not move');
    const stored=await db.recommendationBatch.findUniqueOrThrow({where:{id:foreign.batchId}});
    assert.deepEqual(stored.problemIds,ids(afterSolve),'the replacement belongs to the batch for impressions');
    assert.deepEqual(stored.selectionReasons,afterSolve.recommendations.map(x=>x.selectionReason));
    assert.deepEqual(ids(await recommendationsForUser(other.id,5,'fr',{batchId:foreign.batchId})),ids(afterSolve));
    assert.equal(await db.recommendationBatch.count({where:{userId:other.id}}),1,'refill is not a manual renewal');

    const choose = (batchId, change, key) => recommendationsForUser(liker2.id,5,'fr',{batchId,change,refreshKey:key});
    const preference = () => db.user.findUniqueOrThrow({where:{id:liker2.id},select:{
      recommendationDifficultyOffset:true,recommendationPreferenceVersion:true
    }});
    const initial=await recommendationsForUser(liker2.id,5,'fr');
    await choose(first.batchId,'easier','foreign-batch-0001');
    assert.equal((await preference()).recommendationDifficultyOffset,0,'a foreign batch cannot change preferences');
    const [easier,retried]=await Promise.all([
      choose(initial.batchId,'easier','adjust-easier-0001'),
      choose(initial.batchId,'easier','adjust-easier-0001')
    ]);
    assert.equal(retried.batchId,easier.batchId,'a concurrent retry is idempotent');
    assert.equal(easier.adaptation.adjustedTargetDifficulty,26);
    assert.equal((await preference()).recommendationDifficultyOffset,-12);
    assert.equal((await choose(initial.batchId,'easier','adjust-easier-0001')).batchId,easier.batchId);
    assert.equal((await preference()).recommendationPreferenceVersion,1);
    const previousLink=await recommendationsForUser(liker2.id,5,'fr',{batchId:initial.batchId});
    assert.equal(previousLink.batchId,easier.batchId);
    assert.equal(previousLink.adaptation.adjustedTargetDifficulty,26);
    const regular=await recommendationsForUser(liker2.id,5,'fr',{batchId:easier.batchId,refreshKey:'adjust-regular-0002'});
    assert.equal(regular.adaptation.adjustedTargetDifficulty,26);
    assert.equal((await recommendationsForUser(liker2.id,5,'en')).adaptation.adjustedTargetDifficulty,26);
    await db.recommendationBatch.updateMany({where:{userId:liker2.id},data:{createdAt:new Date(Date.now()-7*3600000)}});
    const renewed=await recommendationsForUser(liker2.id,5,'fr');
    assert.notEqual(renewed.batchId,regular.batchId);
    assert.equal(renewed.adaptation.adjustedTargetDifficulty,26);
    const easiest=await choose(renewed.batchId,'easier','adjust-easier-0002');
    assert.equal(easiest.adaptation.adjustedTargetDifficulty,14);
    const harder=await choose(easiest.batchId,'harder','adjust-harder-0003');
    assert.equal(harder.adaptation.adjustedTargetDifficulty,26);
    const reset=await choose(harder.batchId,'automatic','adjust-automatic-0004');
    assert.equal(reset.adaptation.adjustedTargetDifficulty,38);
    assert.equal((await preference()).recommendationDifficultyOffset,0);
    assert.equal((await recommendationsForUser(liker2.id,5,'en')).adaptation.adjustedTargetDifficulty,38);

    const [started,solved,hidden]=first.recommendations.filter(item=>item.problem.id!==archive.id).slice(0,3).map(item=>item.problem);
    await db.problemAttempt.createMany({data:[{userId:reader.id,problemId:started.id,status:'STARTED',discussionUnlockAt:new Date()},{userId:reader.id,problemId:solved.id,status:'SOLVED',discussionUnlockAt:new Date()}]});
    await db.problem.update({where:{id:hidden.id},data:{listed:false}});
    const safeBack=await recommendationsForUser(reader.id,5,'fr',{batchId:first.batchId});
    assert.equal(safeBack.recommendations.length,5,'several gaps can be filled at once in a historical batch');
    assert.equal(safeBack.batchId,first.batchId);
    for(const [i,id] of ids(first).entries())if(![started.id,solved.id,hidden.id].includes(id))assert.equal(ids(safeBack)[i],id);
    assert.deepEqual(ids(await recommendationsForUser(reader.id,5,'fr')),ids(refreshed),'repairing history does not change the latest batch');
    assert.ok(safeBack.recommendations.every(x=>![started.id,solved.id,hidden.id].includes(x.problem.id)));
    const archived=await db.recommendationBatch.findUnique({where:{id:refreshed.batchId}});
    await db.recommendationBatch.updateMany({where:{userId:reader.id},data:{dateKey:addDaysToDateKey(dailyProblemDateKey(),-1)}});
    const acrossMidnight=await recommendationsForUser(reader.id,5,'fr');
    assert.equal(acrossMidnight.batchId,archived.id,'calendar dates do not interrupt a session');
    assert.equal(acrossMidnight.expiresAt,archived.createdAt.getTime()+6*3600000);
    await db.recommendationBatch.updateMany({where:{userId:reader.id},data:{createdAt:new Date(Date.now()-6*3600000)}});
    const [rotated,viaOldLink]=await Promise.all([
      recommendationsForUser(reader.id,5,'fr'),
      recommendationsForUser(reader.id,5,'fr',{batchId:first.batchId})
    ]);
    assert.notEqual(rotated.batchId,archived.id);
    assert.notEqual(rotated.batchId,first.batchId);
    assert.equal(rotated.batchId,viaOldLink.batchId);
    assert.equal((await recommendationsForUser(reader.id,5,'fr',{batchId:archived.id})).batchId,rotated.batchId);
    const staleRetry=await recommendationsForUser(reader.id,5,'fr',{batchId:first.batchId,refreshKey:'manual-fixture-0001'});
    assert.equal(staleRetry.batchId,rotated.batchId,'an old manual request must not revive an expired selection');
    const today=dailyProblemDateKey();
    await db.recommendationEvent.createMany({data:[-2,-1,0].map(day=>({userId:reader.id,problemId:archive.id,translationGroupId:archive.translationGroupId,scopeKey:`problem:${archive.translationGroupId}`,eventType:'SHOWN',dateKey:addDaysToDateKey(today,day)}))});
    const paused=await recommendationsForUser(reader.id,5,'fr',{refreshKey:'manual-fixture-0002'});
    assert.ok(paused.recommendations.every(x=>x.problem.id!==archive.id),'ignored displays pause the archive in new batches');
    assert.equal(paused.adaptation.offset,0,'impressions do not lower difficulty');
    await db.recommendationEvent.create({data:{userId:reader.id,problemId:archive.id,translationGroupId:archive.translationGroupId,scopeKey:`problem:${archive.translationGroupId}`,eventType:'OPENED',dateKey:today}});
    const reopened=await recommendationsForUser(reader.id,5,'fr',{refreshKey:'manual-fixture-0003'});
    assert.ok(reopened.recommendations.some(x=>x.problem.id===archive.id&&x.selectionReason==='archive'));
    await db.problem.updateMany({where:{slug:{startsWith:prefix},id:{not:archive.id}},data:{listed:false}});
    const exhausted=await recommendationsForUser(reader.id,5,'fr',{batchId:reopened.batchId,refreshKey:'manual-fixture-0004'});
    assert.equal(exhausted.batchId,reopened.batchId);assert.equal(exhausted.recommendations.length,1);
    const short=await recommendationsForUser(liker1.id,5,'fr');
    assert.deepEqual(ids(short),[archive.id]);
    const released=entries.slice(0,4).map(x=>x.id);
    await db.problem.updateMany({where:{id:{in:released}},data:{listed:true}});
    const expanded=await recommendationsForUser(liker1.id,5,'fr');
    assert.equal(expanded.batchId,short.batchId);
    assert.equal(ids(expanded)[0],archive.id);
    assert.deepEqual(new Set(ids(expanded)),new Set([archive.id,...released]));
    await db.problemAttempt.create({data:{userId:liker1.id,problemId:translation.id,status:'SOLVED',discussionUnlockAt:new Date()}});
    await make('too-hard',{difficulty:85});
    const fewer=await recommendationsForUser(liker1.id,5,'fr');
    assert.deepEqual(new Set(ids(fewer)),new Set(released),'a translated solve also excludes the original and the difficulty cap still holds');
    const ignored=await make('ignored');
    await db.recommendationEvent.createMany({data:[-2,-1,0].map(day=>({
      userId:liker1.id,problemId:ignored.id,translationGroupId:ignored.translationGroupId,
      scopeKey:`problem:${ignored.translationGroupId}`,eventType:'SHOWN',dateKey:addDaysToDateKey(today,day)
    }))});
    const stillShort=await recommendationsForUser(liker1.id,5,'fr');
    assert.deepEqual(ids(stillShort),ids(fewer),'a refill must respect the pause on repeatedly ignored suggestions');
    const fresh=await make('newly-eligible');
    const complete=await recommendationsForUser(liker1.id,5,'fr');
    assert.deepEqual(ids(complete),[fresh.id,...ids(fewer)],'a new suitable problem fills the vacant archive slot');
    assert.equal(complete.batchId,short.batchId);
    // A changed difficulty can invalidate a previously complete batch.
    const regraded=ids(complete)[1];
    await db.problem.update({where:{id:regraded},data:{difficulty:60}});
    const replacement=await make('replacement');
    const repaired=await recommendationsForUser(liker1.id,5,'fr');
    assert.equal(repaired.batchId,complete.batchId);
    assert.equal(ids(repaired)[1],replacement.id);
    assert.ok(repaired.recommendations.slice(0,-1).every(item=>item.problem.difficulty<60));
    // Historical dates keep the fixture independent of real daily selections.
    const flashback=()=>loadDailyProblemFlashback(reader.id,'1900-01-05','fr');
    await db.dailyProblemSchedule.createMany({data:[
      {dateKey:'1900-01-01',problemId:started.id},
      {dateKey:'1900-01-02',problemId:solved.id},
      {dateKey:'1900-01-03',problemId:translation.id},
      {dateKey:'1900-01-05',problemId:fresh.id}
    ]});
    await db.problem.updateMany({where:{id:{in:[started.id,solved.id]}},data:{listed:true}});
    assert.equal((await flashback()).problem.slug,archive.slug,'prefer an untouched problem in the correct language');
    await db.problemFavorite.create({data:{userId:reader.id,problemId:translation.id}});
    assert.equal((await flashback()).problem.slug,started.slug,'skip likes in any language, past solves and today');
    await db.problemRecommendationExposure.create({data:{userId:reader.id,problemId:started.id,translationGroupId:started.translationGroupId,dismissedAt:new Date()}});
    assert.equal(await flashback(),null);
    assert.equal(await loadDailyProblemFlashback(author.id,'1900-01-05','fr'),null);
  } finally {
    await db.problem.deleteMany({where:{slug:{startsWith:prefix}}});
    await db.user.deleteMany({where:{id:{in:users.map(x=>x.id)}}});
    await db.$disconnect();delete globalThis.__recommendationTestDb;delete globalThis.recommendationCounts;
  }
});
