import test from 'node:test';
import assert from 'node:assert/strict';
import {composeProblemRecommendations, buildRecommendationProfile, changeRecommendationDifficulty, recommendationDifficultyAdjustment, scoreProblemRecommendation} from '../lib/recommendations.ts';
import {isArchiveRecommendation, pausedRecommendationGroups, recommendationBatchExpiry, activeRecommendationBatchFilter} from '../lib/recommendation-rotation.ts';
const now=new Date('2026-12-09T12:00:00Z');
const domains={ALGEBRA:{affinity:0.8,confidence:1,evidence:10,selectedByUser:true}};
const candidate=(id,difficulty=40,domain='ALGEBRA',extra={})=>({problem:{id,difficulty,domains:[domain]},score:80-id,confidence:0.8,...extra});

function score(extra) {
  const profile = buildRecommendationProfile({ mathLevel: 'UNDERGRAD', mathematicalDomains: ['ALGEBRA'], attempts: [], favorites: [] }, now);
  return scoreProblemRecommendation(profile, {
    id: 1, translationGroupId: 'g', difficulty: 38, isConjecture: false, domains: ['ALGEBRA'],
    qualityStatus: 'REVIEWED', isExercise: false, createdAt: new Date('2026-06-01T12:00:00Z'), ...extra
  }, { mathLevel: 'UNDERGRAD', now }).score;
}

test('problems the reader already liked or opened lose weight', () => {
  assert.ok(score({ favorite: true }) < score({}) - 15);
  assert.equal(score({ exposureCount: 0, lastOpenedAt: now }), score({}));
  assert.ok(score({ exposureCount: 1, lastOpenedAt: now }) < score({}));
  assert.ok(score({ exposureCount: 1, lastOpenedAt: new Date('2026-01-01') }) < score({}));
});

test('old reviewed problems liked at least once but rarely seen gain weight', () => {
  const hidden = score({ communityLikeCount: 1, communityViewCount: 0 });
  const popular = score({ communityLikeCount: 1, communityViewCount: 30 });
  const unliked = score({ communityLikeCount: 0, communityViewCount: 0 });
  assert.ok(hidden > popular + 10);
  assert.ok(hidden > unliked + 15);
  assert.equal(score({ createdAt: now, communityLikeCount: 3 }), score({ createdAt: now }));
  assert.ok(score({ communityLikeCount: 0, communityViewCount: 40 }) < unliked);
  assert.equal(score({ qualityStatus: 'NEEDS_WORK', communityLikeCount: 1 }), score({ qualityStatus: 'NEEDS_WORK' }));
});

test('five ordered positions reserve a reviewed archive and another domain without pinning their difficulty',()=>{
  const rows=[candidate(1),candidate(2,42),candidate(3,22),candidate(4,39,'TOPOLOGY'),candidate(5,41,'ALGEBRA',{archiveEligible:true}),candidate(6,40,'ALGEBRA',{attemptStatus:'STARTED',score:200})];
  const selected=composeProblemRecommendations(rows,5,40,domains);
  assert.deepEqual(selected.map(item=>item.problem.difficulty),[22,39,40,41,42]);
  assert.equal(selected.find(item=>item.selectionReason==='archive').problem.id,5);
  assert.equal(selected.find(item=>item.selectionReason==='explore').problem.id,4);
  assert.equal(new Set(selected.map(x=>x.problem.id)).size,5);
});

test('each end can widen independently without moving the central three on a single difficult day or exceptional solve',()=>{
  const date='2026-12-09';
  const days=[4,5,6].map(day=>({dateKey:'2026-12-0'+day,eventType:'TOO_HARD'}));
  const wins=[65,63,61].map((difficulty,index)=>({difficulty,translationGroupId:String(index),status:'SOLVED',updatedAt:now,domains:[]}));
  const targets=(events=[],attempts=[])=>recommendationDifficultyAdjustment(45,events,date,attempts).targets;
  assert.deepEqual(targets(),[32,39,45,51,58]);
  assert.deepEqual(targets([],wins.slice(0,1)),[32,39,45,51,63]);
  const lower=targets(days),upper=targets([],wins);
  assert.ok(lower[0]<32 && lower[1]<39);
  assert.ok(upper[3]>51 && upper[4]>58);
  assert.deepEqual(targets(days,wins),[lower[0],lower[1],45,upper[3],upper[4]]);
  assert.deepEqual(recommendationDifficultyAdjustment(45,days,'2027-01-15',wins).targets,targets());
  const rows=Array.from({length:89},(_,i)=>candidate(i+1,i+1,'ALGEBRA',{score:50}));
  const picked=composeProblemRecommendations(rows,5,45,domains,{targets:targets(days,wins)});
  assert.deepEqual(picked.map(item=>item.problem.difficulty),targets(days,wins));
  const slots=[picked[0],null,picked[2],null,picked[4]];
  const repaired=composeProblemRecommendations(rows.filter(item=>![picked[1].problem.id,picked[3].problem.id].includes(item.problem.id)),5,45,domains,{targets:targets(days,wins),slots});
  for(const index of [0,2,4]) assert.equal(repaired[index],slots[index]);
  assert.ok(repaired[1].problem.difficulty<45 && repaired[3].problem.difficulty>45);
});

test('an easy streak does not erase demonstrated ability and explicit feedback cannot reverse direction',()=>{
  const profile=(levels,dismissals=[],reactions=[])=>buildRecommendationProfile({
    mathLevel:'UNDERGRAD',mathematicalDomains:[],favorites:[],dismissals,reactions,
    attempts:levels.map((difficulty,index)=>({difficulty,translationGroupId:String(index),status:'SOLVED',updatedAt:now,domains:[]}))
  },now).targetDifficulty;
  const easy=Array(50).fill(5), strong=Array(8).fill(62);
  assert.ok(profile(easy)>=32);
  assert.equal(profile([...strong,...easy]),profile(strong));
  assert.ok(profile([85])<=40);
  assert.ok(profile(strong)>60);
  for(const [difficulty,reason,sign] of [[5,'TOO_EASY',1],[85,'TOO_HARD',-1]]){
    const value={difficulty,updatedAt:now,domains:[]};
    assert.ok(sign*(profile([],[{...value,reason}])-38)>=0);
    assert.ok(sign*(profile([],[],[{...value,difficultyReaction:reason}])-38)>=0);
  }
});

test('one click shifts the batch by twelve and retains two, preferences are bounded and reversible',()=>{
  for(const [change,sign] of [['easier',-1],['harder',1]]){
    const {offset,boost}=changeRecommendationDifficulty(0,change);
    assert.equal(offset,2*sign);
    assert.equal(offset+boost,12*sign);
    assert.equal(changeRecommendationDifficulty(10*sign,change).offset,10*sign);
    assert.deepEqual(changeRecommendationDifficulty(offset,'automatic'),{offset:0,boost:0});
  }
});

test('archive requires age, review, at least one like and a reasonable difficulty',()=>{
  const row={createdAt:new Date('2026-08-01'),qualityStatus:'REVIEWED',likeCount:1,difficulty:40};
  assert.equal(isArchiveRecommendation(row,40,now),true);
  for(const change of [{createdAt:new Date('2026-12-01')},{qualityStatus:'UNREVIEWED'},{likeCount:0},{difficulty:70},{difficulty:null}])assert.equal(isArchiveRecommendation({...row,...change},40,now),false);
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

test('a selection lasts six elapsed hours, including across midnight and daylight saving changes',()=>{
  for (const date of ['2026-12-21T11:59:59Z','2026-12-21T22:30:00Z','2026-03-29T00:45:00Z','2026-10-25T00:45:00Z']) {
    const created = new Date(date);
    const end = created.getTime() + 6 * 3600000;
    assert.equal(recommendationBatchExpiry(created), end);
    assert.ok(created > activeRecommendationBatchFilter(new Date(end - 1)).createdAt.gt);
    assert.equal(created > activeRecommendationBatchFilter(new Date(end)).createdAt.gt, false);
  }
});
