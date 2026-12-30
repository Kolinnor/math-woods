import { createRequire } from 'node:module';
import { writeFileSync, readFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, webkit } from '@playwright/test';
const require=createRequire(import.meta.url), root=process.cwd(), dir=mkdtempSync(path.join(tmpdir(),'mathwoods-image-clipboard-'));
const webpack=require('next/dist/compiled/webpack/webpack');webpack.init();
const loader=path.join(dir,'loader.cjs');
writeFileSync(loader,`const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;`);
const entry=path.join(dir,'entry.js');
writeFileSync(entry,`import React from 'react';import {createRoot} from 'react-dom/client';import {MarkdownEditor} from '@/components/markdown/MarkdownEditor';import {MarkdownEditorLabelsProvider} from '@/components/markdown/MarkdownEditorLabelsContext';import {fr} from '@/lib/i18n/dictionaries/fr';import {en} from '@/lib/i18n/dictionaries/en';
const root=createRoot(document.getElementById('root'));let sequence=0;window.mount=(locale,value)=>root.render(React.createElement(MarkdownEditorLabelsProvider,{labels:(locale==='fr'?fr:en).markdownEditor},React.createElement('form',{key:++sequence,onSubmit:e=>{e.preventDefault();window.submitted=true}},React.createElement(MarkdownEditor,{name:'source',initialValue:value,localDrafts:false}),React.createElement(MarkdownEditor,{name:'target',initialValue:'',localDrafts:false}))));`);
await new Promise((resolve,reject)=>webpack.webpack({mode:'development',devtool:false,entry,output:{path:dir,filename:'bundle.js'},resolve:{extensions:['.js','.ts','.tsx'],modules:[path.join(root,'node_modules')],alias:{'@':root}},module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:loader}]}},(e,s)=>e||s.hasErrors()?reject(e??new Error(s.toString({all:false,errors:true}))):resolve()));
const css=readdirSync('.next/static/css').filter(f=>f.endsWith('.css')).map(f=>readFileSync(path.join('.next/static/css',f),'utf8')).join('\n')+'\n'+readFileSync('app/styles/21-exploration-studio.css','utf8');
const imageUrl='https://images.example.test/diagram.png';
for(const [engineName,engine] of [['chromium',chromium],['webkit',webkit]]) {
 const browser=await engine.launch({headless:true});
 try {
  for(const locale of ['fr','en']) {
   const page=await browser.newPage({viewport:{width:1100,height:1000}}), errors=[];let uploads=0;
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('http://localhost:3213/**',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));
   await page.route('**/api/editor-preferences',r=>r.fulfill({json:{}}));
   await page.route('**/api/images/upload',r=>{uploads++;return r.fulfill({status:500,json:{error:'Unexpected upload'}});});
   await page.route(imageUrl,r=>r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
   await page.goto('http://localhost:3213/');
   await page.evaluate(()=>{
    window.process={env:{NODE_ENV:'development'}};window.clipboardText='';window.clipboardMode='ok';
    Object.defineProperty(navigator,'clipboard',{configurable:true,get:()=>window.clipboardMode==='missing'?undefined:{writeText:async text=>{if(window.clipboardMode==='denied')throw new DOMException('Denied','NotAllowedError');window.clipboardText=text;}}});
   });
   await page.addStyleTag({content:css});await page.addScriptTag({path:path.join(dir,'bundle.js')});
   const markdown=`![Une figure](${imageUrl}#mw-width-45&mw-border "Titre de l’image")`;
   const sourceText=`Début\n\n${markdown}\n\nFin`;
   await page.evaluate(({locale,value})=>window.mount(locale,value),{locale,value:sourceText});
   const source=page.locator('.markdown-editor').nth(0), target=page.locator('.markdown-editor').nth(1);
   const copy=source.getByRole('button',{name:locale==='fr'?'Copier l’image':'Copy image',exact:true});
   await source.locator('.cm-md-image img').hover();
   await copy.click();
   await source.getByRole('status').filter({hasText:locale==='fr'?'Image copiée':'Image copied'}).waitFor();
   assert.equal(await page.evaluate(()=>window.clipboardText),markdown);
   assert.equal(await page.locator('[name=source]').inputValue(),sourceText);
   await target.locator('.cm-content').click();
   await target.locator('.cm-content').evaluate(el=>{const data=new DataTransfer();data.setData('text/plain',window.clipboardText);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));});
   await page.waitForFunction(value=>document.querySelector('[name=target]').value===value,markdown);
   await source.locator('.cm-content').click({position:{x:3,y:3}});
   const pasted=target.locator('.cm-md-image');await pasted.waitFor();
   assert.equal(await pasted.locator('img').getAttribute('src'),imageUrl);
   assert.equal(await pasted.locator('img').getAttribute('alt'),'Une figure');
   assert.equal(await pasted.locator('figcaption').count(),0);
   assert.equal(await pasted.evaluate(el=>el.style.width),'45%');
   assert.ok(await pasted.evaluate(el=>el.classList.contains('has-border')));
   // The next copy must read the updated source, not a stale URL or widget snapshot.
   await source.locator('.cm-md-image img').hover();
   await source.locator('.cm-md-image-border-toggle input').uncheck();
   const updated=(await page.locator('[name=source]').inputValue()).split('\n')[2];
   assert.ok(!updated.includes('mw-border'));assert.ok(updated.includes('mw-width-45'));
   assert.ok(updated.endsWith(' "Titre de l’image")'));
   await target.locator('.cm-content').click({position:{x:3,y:3}});
   await source.locator('.cm-md-image img').hover();
   await copy.click();await page.waitForFunction(value=>window.clipboardText===value,updated);
   for(const mode of ['denied','missing']) {
    await page.evaluate(mode=>window.clipboardMode=mode,mode);
    await copy.click();
    await source.getByRole('status').filter({hasText:locale==='fr'?'Copie impossible':'Could not copy'}).waitFor();
    assert.equal(await page.locator('[name=source]').inputValue(),`Début\n\n${updated}\n\nFin`);
   }
   assert.equal(uploads,0);assert.equal(await page.evaluate(()=>window.submitted??false),false);assert.deepEqual(errors,[]);
   console.log(`PASS ${engineName} ${locale}: copy/paste retains caption, width, border and title; no upload or submit; denied/missing clipboard handled`);
   await page.close();
  }
 } finally {await browser.close();}
}
