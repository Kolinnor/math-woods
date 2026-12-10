import test from 'node:test';
import assert from 'node:assert/strict';
import {composeProblemRecommendations, recommendationDifficultyAdjustment} from '../lib/recommendations.ts';
import {isArchiveRecommendation, pausedRecommendationGroups} from '../lib/recommendation-rotation.ts';
const now=new Date('2026-12-09T12:00:00Z');
const domains={ALGEBRA:{affinity:0.8,confidence:1,evidence:10,selectedByUser:true}};
const candidate=(id,difficulty=40,domain='ALGEBRA',extra={})=>({problem:{id,difficulty,domains:[domain]},score:80-id,confidence:0.8,...extra});

test('five places retain two fits, easier, different domain and a reserved archive',()=>{
  const rows=[candidate(1),candidate(2,42),candidate(3,22),candidate(4,39,'TOPOLOGY'),candidate(5,41,'ALGEBRA',{archiveEligible:true}),candidate(6,40,'ALGEBRA',{attemptStatus:'STARTED',score:200})];
  const selected=composeProblemRecommendations(rows,5,40,domains);
  assert.deepEqual(selected.map(x=>x.selectionReason),['fit','fit','confidence','explore','archive']);
  assert.equal(selected[4].problem.id,5);assert.equal(new Set(selected.map(x=>x.problem.id)).size,5);
  assert.ok(selected.every(x=>x.problem.id!==6));
});
test('archive requires age, review, two people and a reasonable difficulty',()=>{
  const row={createdAt:new Date('2026-08-01'),qualityStatus:'REVIEWED',likeCount:2,difficulty:40};
  assert.equal(isArchiveRecommendation(row,40,now),true);
  for(const change of [{createdAt:new Date('2026-12-01')},{qualityStatus:'UNREVIEWED'},{likeCount:1},{difficulty:70},{difficulty:null}])assert.equal(isArchiveRecommendation({...row,...change},40,now),false);
});
test('rotation is repeatable within a batch and avoids the preceding candidates when alternatives exist',()=>{
  const rows=Array.from({length:20},(_,i)=>candidate(i+1,40));
  const pick=options=>composeProblemRecommendations(rows,5,40,domains,options).map(x=>x.problem.id);
  const first=pick({seed:'first'});assert.deepEqual(pick({seed:'first'}),first);
  const next=pick({seed:'next',avoidIds:new Set(first)});assert.ok(next.every(id=>!first.includes(id)));
  assert.equal(composeProblemRecommendations([candidate(1,85)],5,40,domains).length,0);
  assert.equal(composeProblemRecommendations([candidate(1)],5,40,domains).length,1);
});
test('three distinct display days pause for seven days, opens reset the streak, cooldown expires',()=>{
  const shown=day=>({translationGroupId:'one',dateKey:`2026-12-${String(day).padStart(2,'0')}`,eventType:'SHOWN'});
  const events=[shown(1),shown(1),shown(2)];assert.equal(pausedRecommendationGroups(events,'2026-12-03').size,0);
  events.push(shown(3));assert.deepEqual([...pausedRecommendationGroups(events,'2026-12-09')],['one']);
  assert.equal(pausedRecommendationGroups(events,'2026-12-10').size,0);
  assert.equal(pausedRecommendationGroups([...events,shown(10)],'2026-12-10').size,0);
  assert.equal(pausedRecommendationGroups([...events,{...shown(4),eventType:'OPENED'}],'2026-12-04').size,0);
  assert.equal(pausedRecommendationGroups([...events,{...shown(3),eventType:'OPENED'}],'2026-12-04').size,0);
});
test('display-only days do not alter difficulty or delay recovery after inactivity',()=>{
  const opened=[{dateKey:'2026-12-01',eventType:'OPENED'}];
  const displays=Array.from({length:8},(_,i)=>({dateKey:`2026-12-0${i+1}`,eventType:'SHOWN'}));
  assert.deepEqual(recommendationDifficultyAdjustment(40,displays,'2026-12-09'),recommendationDifficultyAdjustment(40,[],'2026-12-09'));
  assert.deepEqual(recommendationDifficultyAdjustment(40,[...opened,...displays],'2026-12-09'),recommendationDifficultyAdjustment(40,opened,'2026-12-09'));
});
