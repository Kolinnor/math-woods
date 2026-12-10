// Real Next navigation + native Markdown links. No database or authenticated data.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,symlinkSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn,spawnSync} from 'node:child_process';
import {chromium,webkit} from '@playwright/test';
const root=process.cwd(),dir=mkdtempSync(path.join(os.tmpdir(),'mw-history-navigation-'));
symlinkSync(path.join(root,'node_modules'),path.join(dir,'node_modules'),process.platform==='win32'?'junction':'dir');
mkdirSync(path.join(dir,'app/concepts/[slug]'),{recursive:true});
for(const file of ['components/ContentHistorySection.tsx','lib/history-reading-state.ts','lib/content-history.ts','lib/content-limits.ts']) {const destination=path.join(dir,file);mkdirSync(path.dirname(destination),{recursive:true});writeFileSync(destination,readFileSync(path.join(root,file)));}
writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'history-navigation-fixture',private:true}));
writeFileSync(path.join(dir,'jsconfig.json'),JSON.stringify({compilerOptions:{baseUrl:'.',paths:{'@/components/MarkdownBlock':['./markdown-block.jsx'],'@/*':['./*']}}}));
writeFileSync(path.join(dir,'next.config.mjs'),'export default { devIndicators: false, experimental: { externalDir: true } };');
writeFileSync(path.join(dir,'refresh.jsx'),`'use client'; import {useRouter} from 'next/navigation'; export function Refresh(){const router=useRouter();return <button id="refresh" style={{position:'fixed',top:0,left:0,zIndex:5}} onClick={()=>router.refresh()}>Refresh</button>}`);
writeFileSync(path.join(dir,'app/layout.jsx'),`import {Refresh} from '../refresh'; export default function Layout({children}) { return <html><body style={{margin:0,fontFamily:'sans-serif'}}><Refresh/>{children}</body></html>; }`);
writeFileSync(path.join(dir,'markdown-block.jsx'),`import Link from 'next/link'; export function MarkdownBlock({html}) { return <><Link id="client-link" href="/concepts/c" style={{position:'fixed',top:0,right:0,background:'white',zIndex:5}}>Client navigation</Link><div dangerouslySetInnerHTML={{__html:html}} /></>; }`);
writeFileSync(path.join(dir,'app/concepts/[slug]/page.jsx'),`import Link from 'next/link'; import {ContentHistorySection} from '@/components/ContentHistorySection'; export const dynamic='force-dynamic';
export default async function Page({params}) {const {slug}=await params; const spoiler=slug.startsWith('spoiler');
const html=Array.from({length:60},(_,i)=>'<p id="p'+i+'" style="height:80px;margin:0">'+slug+' — paragraph '+i+(i===20?' <a id="native-link" href="/concepts/b">Native navigation</a>':'')+'</p>').join('');
return <main><h1>{slug}</h1><span id="render-version" hidden>{Date.now()}</span><div style={{height:750}}>Definition <Link id="new-visit" href="/concepts/a">New visit A</Link></div><ContentHistorySection html={spoiler?'SECRET '+slug:html} locale="fr" remember={slug!=='preview'} spoiler={spoiler}/><div style={{height:1200}}>End <Link href="/concepts/spoiler-two">Other spoiler</Link></div></main>}`);
const port=Number(process.env.MW_HISTORY_TEST_PORT??3047),base=`http://127.0.0.1:${port}`;
mkdirSync('runtime',{recursive:true});
let serverLog='';
const server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',dir,'-p',String(port),'-H','127.0.0.1'],{cwd:dir,windowsHide:true,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
server.stdout.on('data',data=>{serverLog+=data;writeFileSync('runtime/history-reading-next.log',serverLog)});server.stderr.on('data',data=>{serverLog+=data;writeFileSync('runtime/history-reading-next.log',serverLog)});
try {
  let ready=false;
  for(let i=0;i<90;i++) {try{const response=await fetch(base+'/concepts/a');if(response.ok){ready=true;break} if(response.status===500) throw new Error('Fixture compilation failed: '+serverLog)}catch{} await new Promise(resolve=>setTimeout(resolve,500));}
  assert.ok(ready,'Next fixture did not start');
  for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]) {
    const browser=await engine.launch({headless:true});
    try {
      const context=await browser.newContext({viewport:{width:1100,height:800}}),page=await context.newPage();
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      const details=()=>page.locator('details.content-history-section');
      const waitHydrated=async()=>{await page.waitForFunction(()=>window.history.state?.mathWoodsHistoryReading?.href===location.href)};
      await page.goto(base+'/concepts/a');await waitHydrated();assert.equal(await details().evaluate(el=>el.open),false);
      await details().locator('summary').click();
      await page.waitForFunction(()=>localStorage.getItem('math-woods:history-open')==='true');
      await page.locator('#p20').scrollIntoViewIfNeeded();
      const before=await page.evaluate(()=>scrollY);
      const rendered=await page.locator('#render-version').textContent();
      await page.locator('#refresh').click();
      await page.waitForFunction(value=>document.querySelector('#render-version').textContent!==value,rendered);
      // Mirror the language selector normalizing the URL after the initial render.
      await page.evaluate(()=>history.replaceState(history.state,'',location.pathname+'?viewLanguage=fr'));
      const afterRefresh=await page.evaluate(()=>({y:scrollY,state:history.state,views:sessionStorage.getItem('math-woods:history-reading-positions')}));
      await page.locator('#native-link').click();await page.waitForURL('**/concepts/b');await waitHydrated();
      assert.equal(await details().evaluate(el=>el.open),true,'new pages inherit open history');
      await page.goBack();await waitHydrated();await page.waitForTimeout(1700);
      assert.equal(await details().evaluate(el=>el.open),true);
      const restored=await page.evaluate(()=>({y:scrollY,state:history.state,views:sessionStorage.getItem('math-woods:history-reading-positions')}));
      assert.ok(Math.abs(restored.y-before)<8,`${name}: native back restores position ${JSON.stringify({before,afterRefresh,restored})}`);
      assert.equal(new URL(page.url()).searchParams.get('viewLanguage'),'fr','normalized language URL is retained');
      await page.reload();await waitHydrated();await page.waitForTimeout(1700);
      assert.ok(Math.abs((await page.evaluate(()=>scrollY))-before)<8,`${name}: reload restores position`);
      await page.locator('#client-link').click();await page.waitForURL('**/concepts/c');await waitHydrated();
      assert.equal(await details().evaluate(el=>el.open),true);
      await page.goBack();await page.waitForURL('**/concepts/a?viewLanguage=fr');await waitHydrated();await page.waitForTimeout(1700);
      assert.ok(Math.abs((await page.evaluate(()=>scrollY))-before)<8,`${name}: Next back restores position`);
      await page.locator('#client-link').click();await page.waitForURL('**/concepts/c');await waitHydrated();
      await details().locator('summary').click();await page.waitForFunction(()=>localStorage.getItem('math-woods:history-open')==='false');
      await page.locator('#new-visit').click();await page.waitForURL('**/concepts/a');await waitHydrated();
      assert.equal(await details().evaluate(el=>el.open),false,'a new visit follows the latest preference, not the old URL position');
      await details().locator('summary').click();await page.waitForFunction(()=>localStorage.getItem('math-woods:history-open')==='true');
      await page.goto(base+'/concepts/preview');await page.waitForTimeout(500);
      assert.equal(await details().evaluate(el=>el.open),false,'preview does not inherit preference');
      await page.goto(base+'/concepts/spoiler-one');await page.waitForTimeout(500);
      assert.equal(await details().evaluate(el=>el.open),false,'spoiler history is not automatically opened');
      assert.equal(await page.getByText('SECRET spoiler-one').count(),0);
      await details().locator('summary').click();await details().getByRole('button').click();
      await page.getByRole('link',{name:'Other spoiler'}).click();await page.waitForURL('**/concepts/spoiler-two');
      assert.equal(await page.getByText('SECRET spoiler-two').count(),0,'revealing one spoiler must not reveal the next');
      const blocked=await browser.newContext();
      await blocked.addInitScript(()=>{for(const key of ['localStorage','sessionStorage'])Object.defineProperty(window,key,{get(){throw new DOMException('Denied','SecurityError')}})});
      const blockedPage=await blocked.newPage();const blockedErrors=[];blockedPage.on('pageerror',error=>blockedErrors.push(error.message));
      await blockedPage.goto(base+'/concepts/a');await blockedPage.waitForFunction(()=>history.state?.mathWoodsHistoryReading);
      await blockedPage.locator('summary').click();await blockedPage.locator('#client-link').click();await blockedPage.waitForURL('**/concepts/c');
      await blockedPage.waitForFunction(()=>document.querySelector('details').open);
      assert.deepEqual(blockedErrors,[],'storage denial must not crash the reader');await blocked.close();
      assert.deepEqual(errors,[]);await context.close();
      console.log(`${name}: native/Next navigation, router refresh, normalized language URLs, back, reload, distinct visits, shared preference, previews, spoilers and blocked storage passed`);
    } finally {await browser.close()}
  }
} finally {
  writeFileSync('runtime/history-reading-next.log',serverLog);
  if(process.platform==='win32')spawnSync('taskkill',['/pid',String(server.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});else server.kill('SIGTERM');
}
