import assert from 'node:assert/strict';
import {randomBytes,createHmac} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import nextEnv from '@next/env';
import {PrismaClient} from '@prisma/client';
import {chromium,webkit,expect} from '@playwright/test';
nextEnv.loadEnvConfig(process.cwd(),true);
const base=process.env.RECOMMENDATION_TEST_BASE_URL??'http://127.0.0.1:3000';
for(const url of [base,process.env.DATABASE_URL])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname),'Localhost only');
const db=new PrismaClient(),prefix=`rotation-ui-${Date.now()}`,users=[],problems=[];
const output='runtime/recommendation-rotation';mkdirSync(output,{recursive:true});
try {
  for(let i=0;i<4;i++)users.push(await db.user.create({data:{username:`${prefix}-${i}`,profileSlug:`${prefix}-${i}`,displayName:`Rotation test ${i}`,role:'USER',mathLevel:'UNDERGRAD',mathematicalDomains:['ALGEBRA'],emailVerifiedAt:new Date()}}));
  const [author,reader1,reader2,liker]=users;
  for(let i=0;i<35;i++)problems.push(await db.problem.create({data:{authorId:author.id,slug:`${prefix}-${i}`,title:`Suggestion test ${i}`,bodyMarkdown:'Trouver $x$ tel que $x^2=4$.',bodyHtml:'<p>Question</p>',status:'PUBLISHED',listed:true,qualityStatus:'REVIEWED',language:'fr',domain:i>=25&&i<30?'TOPOLOGY':'ALGEBRA',difficulty:i>=30?20:38,createdAt:i===34?new Date(Date.now()-100*86400000):new Date()}}));
  // The archival example must fit the target (the easier example has its own slot).
  await db.problem.update({where:{id:problems[34].id},data:{difficulty:38}});
  await db.problemFavorite.createMany({data:[{problemId:problems[34].id,userId:author.id},{problemId:problems[34].id,userId:liker.id},{problemId:problems[34].id,userId:reader2.id}]});
  for(const [index,engine] of [chromium,webkit].entries()) {
    if(process.env.RECOMMENDATION_TEST_ENGINE&&process.env.RECOMMENDATION_TEST_ENGINE!==engine.name())continue;
    const user=[reader1,reader2][index],token=randomBytes(32).toString('hex');
    await db.session.create({data:{userId:user.id,tokenHash:createHmac('sha256',process.env.AUTH_SECRET?.trim()||'development-only-change-me').update(token).digest('hex'),expiresAt:new Date(Date.now()+3600000)}});
    const browser=await engine.launch({headless:true});
    try {
      const context=await browser.newContext({viewport:{width:1365,height:1000}});
      await context.addCookies([{name:'math_woods_session',value:token,url:base,httpOnly:true,sameSite:'Lax'},{name:'math-woods-language',value:'fr',url:base}]);
      const page=await context.newPage(),errors=[];page.setDefaultTimeout(30000);
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(base+'/problems?viewLanguage=fr',{timeout:120000});
      await page.waitForLoadState('networkidle');
      await page.screenshot({path:`${output}/${engine.name()}-initial.png`});
      const reader=page.locator('#problems-shortcut-recommended .recommendation-reader');
      await expect(reader).toBeVisible({timeout:120000});await expect(reader.locator('.recommendation-reader-list button')).toHaveCount(5);
      await page.waitForURL(/recommendationSet=/);const firstId=new URL(page.url()).searchParams.get('recommendationSet');
      async function openAndReturn() {
        // A client-side navigation can still be loading when the previous page reports networkidle.
        const opened=page.waitForResponse(response=>response.url().includes('/recommendation-exposure?recommended=1'));
        await reader.locator('footer > a').click();
        await page.waitForURL(/recommended=1/,{timeout:120000});
        await expect(page.locator('.problem-statement')).toBeVisible();
        assert.ok((await opened).ok());
        await page.goBack();
      }
      const firstTitles=await reader.locator('.recommendation-reader-list strong').allTextContents();
      assert.ok(firstTitles.includes('Suggestion test 34'));
      await expect(reader.locator('h3')).toHaveText(firstTitles[2]);
      await reader.locator('.recommendation-reader-list button').nth(0).click();
      await expect(reader.locator('h3')).toHaveText(firstTitles[0]);
      await openAndReturn();await expect(reader).toBeVisible();
      await expect(reader.locator('h3')).toHaveText(firstTitles[0]);
      assert.deepEqual(await reader.locator('.recommendation-reader-list strong').allTextContents(),firstTitles);
      await reader.getByRole('button',{name:'D’autres problèmes',exact:true}).click();
      await page.waitForURL(url=>url.searchParams.has('recommendationSet') && url.searchParams.get('recommendationSet')!==firstId);
      await expect.poll(async()=> (await reader.locator('.recommendation-reader-list strong').allTextContents())
        .some(title=>!firstTitles.includes(title))).toBe(true);
      const nextId=new URL(page.url()).searchParams.get('recommendationSet');
      const nextTitles=await reader.locator('.recommendation-reader-list strong').allTextContents();
      assert.equal(nextTitles.length,5);
      assert.ok(nextTitles.includes('Suggestion test 34'));
      await reader.locator('.recommendation-reader-list button').nth(1).click();
      await openAndReturn();
      await expect(reader.locator('h3')).toHaveText(nextTitles[1]);
      assert.equal(new URL(page.url()).searchParams.get('recommendationSet'),nextId);
      assert.deepEqual(await reader.locator('.recommendation-reader-list strong').allTextContents(),nextTitles);
      const batch=await db.recommendationBatch.findUnique({where:{id:nextId}});
      const hiddenId=batch.problemIds[3];
      await reader.locator('.recommendation-reader-list button').nth(3).click();
      await page.getByRole('tab',{name:/Problèmes en cours/}).click();
      await page.waitForTimeout(1400);
      assert.equal(await db.recommendationEvent.count({where:{userId:user.id,problemId:hiddenId,eventType:'SHOWN'}}),0,'hidden tab does not count an impression');
      await page.getByRole('tab',{name:/Recommand/}).click();
      await reader.locator('h3').scrollIntoViewIfNeeded();
      await expect.poll(()=>db.recommendationEvent.count({where:{userId:user.id,problemId:hiddenId,eventType:'SHOWN'}})).toBe(1);
      await page.screenshot({path:`${output}/${engine.name()}-desktop.png`});
      await page.setViewportSize({width:390,height:844});
      await reader.scrollIntoViewIfNeeded();await page.screenshot({path:`${output}/${engine.name()}-mobile.png`});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'no mobile horizontal overflow');
      // A solve must repair the bookmarked batch, preserving the selected (unaffected) item.
      await db.problemAttempt.create({data:{userId:user.id,problemId:batch.problemIds[1],status:'SOLVED',discussionUnlockAt:new Date()}});
      await page.reload({timeout:120000});
      await expect(reader.locator('.recommendation-reader-list button')).toHaveCount(5);
      const titles=()=>reader.locator('.recommendation-reader-list strong').allTextContents();
      const repaired=await titles();
      assert.equal(new URL(page.url()).searchParams.get('recommendationSet'),nextId);
      assert.ok(!repaired.includes(nextTitles[1]));
      for(const i of [0,2,3,4])assert.equal(repaired[i],nextTitles[i]);
      await expect(reader.locator('h3')).toHaveText(nextTitles[3]);

      // Hiding and undoing a suggestion must not leave four or six visible items.
      await reader.locator('.recommendation-reader-more-trigger').click();
      await reader.getByRole('menuitem').first().click();
      const undo=reader.locator('.recommendation-dismissal-summary button').first();
      await expect(undo).toBeEnabled();
      await expect(reader.locator('.recommendation-reader-list button')).toHaveCount(5);
      assert.ok(!(await titles()).includes(nextTitles[3]));
      await undo.click();
      await expect(reader.locator('.recommendation-dismissal-summary')).toHaveCount(0);
      await expect.poll(titles).toEqual(repaired);
      await expect.poll(async()=> (await db.recommendationBatch.findUniqueOrThrow({where:{id:nextId}})).problemIds[3]).toBe(hiddenId);

      await page.waitForLoadState('networkidle');
      await page.goto(base+'/?viewLanguage=fr',{timeout:120000});
      const home=page.locator('[data-tour-target="recommendations"]');
      await expect(home.locator('.home-recommendation-grid > a')).toHaveCount(2);
      assert.deepEqual(await home.locator('.home-recommendation-grid > a > span:last-child > strong').allTextContents(),repaired.slice(0,2));
      await expect(home.getByRole('button',{name:'D’autres problèmes',exact:true})).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      await home.getByRole('link',{name:/Tout voir/}).click();
      await expect(reader.locator('.recommendation-reader-list button')).toHaveCount(5);
      assert.equal(new URL(page.url()).searchParams.get('recommendationSet'),nextId);
      assert.deepEqual(await titles(),repaired);
      const toggle=reader.locator('.recommendation-difficulty summary');
      const adjust=async(label,offset)=>{
        const id=new URL(page.url()).searchParams.get('recommendationSet');
        const previous=await db.user.findUniqueOrThrow({where:{id:user.id},select:{recommendationPreferenceVersion:true}});
        await toggle.click();
        await reader.getByRole('button',{name:label,exact:true}).click();
        // Next can briefly restore an older URL during revalidation. Wait for this change's batch.
        await expect.poll(async()=>{
          const changedId=new URL(page.url()).searchParams.get('recommendationSet');
          if(!changedId || changedId===id)return null;
          return db.recommendationBatch.findUnique({where:{id:changedId},select:{userId:true,preferenceVersion:true,difficultyBoost:true}});
        },{timeout:20000}).toEqual({userId:user.id,preferenceVersion:previous.recommendationPreferenceVersion+1,difficultyBoost:0});
        assert.equal((await db.user.findUniqueOrThrow({where:{id:user.id}})).recommendationDifficultyOffset,offset);
        await expect(reader.locator('.recommendation-reader-list button').nth(2)).toHaveClass('selected');
      };
      await expect(toggle).toBeVisible();
      await page.setViewportSize({width:320,height:780});
      await toggle.click();await reader.scrollIntoViewIfNeeded();
      await expect(reader.getByRole('button',{name:'Revenir au réglage automatique'})).toBeDisabled();
      await page.screenshot({path:output+'/'+engine.name()+'-menu.png'});
      const bounds=await reader.locator('.recommendation-difficulty .recommendation-reader-menu').boundingBox();
      assert.ok(bounds.x>=0 && bounds.x+bounds.width<=320);
      await page.keyboard.press('Escape');
      await expect(reader.locator('.recommendation-difficulty[open]')).toHaveCount(0);
      await adjust('Plus faciles',-12);
      await page.waitForLoadState('networkidle');
      await page.reload({timeout:120000});
      await expect(toggle).toHaveAttribute('data-custom','true');
      await adjust('Plus difficiles',0);
      await expect(toggle).toHaveAttribute('data-custom','false');
      await adjust('Plus difficiles',12);
      await adjust('Revenir au réglage automatique',0);
      await expect(toggle).toHaveAttribute('data-custom','false');
      const expiredId=new URL(page.url()).searchParams.get('recommendationSet');
      await db.recommendationBatch.updateMany({where:{userId:user.id},data:{createdAt:new Date(Date.now()-6*3600000)}});
      await page.waitForLoadState('networkidle');
      await page.reload({timeout:120000});
      await expect.poll(()=>new URL(page.url()).searchParams.get('recommendationSet')).not.toBe(expiredId);
      await expect(reader.locator('.recommendation-reader-list button')).toHaveCount(5);
      const rotatedId=new URL(page.url()).searchParams.get('recommendationSet');
      await page.waitForLoadState('networkidle');
      await page.reload({timeout:120000});
      await page.waitForLoadState('networkidle');
      assert.equal(new URL(page.url()).searchParams.get('recommendationSet'),rotatedId);
      const direct=problems.find(p=>!firstTitles.includes(p.title)&&!nextTitles.includes(p.title));
      await page.goto(base+'/problems/'+direct.slug+'?viewLanguage=fr',{timeout:120000});
      const directWhere={userId:user.id,translationGroupId:direct.translationGroupId};
      await expect.poll(()=>db.problemRecommendationExposure.count({where:directWhere})).toBe(1);
      assert.equal(await db.recommendationEvent.count({where:{...directWhere,eventType:'OPENED'}}),0);
      assert.deepEqual(errors,[]);
      console.log(`${engine.name()}: five slots, archive, renewal, native back, selected item, hidden impressions, home cards and mobile layout passed`);
    } finally {await browser.close()}
  }
} finally {
  await db.problem.deleteMany({where:{id:{in:problems.map(p=>p.id)}}});
  await db.user.deleteMany({where:{id:{in:users.map(u=>u.id)}}});
  await db.$disconnect();
}
