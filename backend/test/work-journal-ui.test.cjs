'use strict';
// Browser integration smoke-test of the actual entry-point button and loaded journal assets,
// using only a mocked authorized/read-only RPC response; no network or production data.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const fs=require('node:fs'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'../..'),html=fs.readFileSync(path.join(base,'index.html'),'utf8');
const button=html.match(/<button[^>]+id="btnWorkJournal" hidden>.*?<\/button>/)[0];
const css=fs.readFileSync(path.join(base,'assets/css/work-journal.css'),'utf8'),script=fs.readFileSync(path.join(base,'js/work-journal.js'),'utf8');
const OWNER='aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49';
const e={id:'fixture',project:'avitoboss',direction:'Разработка',title:'<b>Mock content</b>',result:'Synthetic only',status:'done',startedAt:null,completedAt:'2027-01-01T15:00:00Z',correctionCount:null,elapsedMinutes:null,activeMinutes:null,updatedAt:'2027-01-01T15:00:00Z'};
test('browser opens exact navigation button; day view, filter, month and owner-only display',async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1060,height:900}});
  await page.clock.install({time:new Date('2027-01-01T15:30:00Z')});
  await page.setContent('<!doctype html><meta charset="utf-8"><style>'+css+'</style><div class="layout"><aside class="sidebar">Client</aside><div class="content-wrap"><div id="analyticsTopRow">'+button+'<button class="btn-projects" id="other">CRM</button></div><main id="mainContent"><input value="Unsaved"></main></div></div>');
  await page.evaluate(({owner,e})=>{
    window.AVITOLOG_BACKEND_SERVER_ONLY=true;window.AVITOLOG_KEY_SUFFIX='';window.__testUser=owner;window.__avitologBackendIdentity=()=>({id:window.__testUser});
    window.__avitologReadWorkJournal=async(month)=>({schema:'work-journal/v1',month,entries:month==='2027-01'?[e,{...e,id:'private',project:'dot',title:'DO NOT RENDER DOT'}]:[]});
  },{owner:OWNER,e});
  await page.addScriptTag({content:script});
  await page.getByRole('button',{name:'Дневник'}).click();
  await page.getByText('<b>Mock content</b>',{exact:true}).waitFor();
  assert.equal(await page.locator('#btnWorkJournal').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.wj-entry-title b').count(),0,'text escaped');
  assert.ok((await page.locator('.wj-content').innerText()).includes('н/д'));
  assert.equal(await page.locator('.wj-day').count(),31);
  assert.equal(await page.locator('dialog').count(),0);assert.equal(await page.locator('#mainContent').isVisible(),false);assert.equal(await page.locator('#analyticsTopRow').isVisible(),true);assert.equal(await page.getByText('DO NOT RENDER DOT').count(),0);assert.equal(await page.getByLabel('Проект').count(),0);assert.equal(await page.locator('.wj-entry').count(),1);
  await page.locator('#other').click();assert.equal(await page.locator('#workJournalPanel').isVisible(),false);assert.equal(await page.locator('#mainContent input').inputValue(),'Unsaved');await page.getByRole('button',{name:'Дневник'}).click();await page.getByText('<b>Mock content</b>',{exact:true}).waitFor();
  await page.getByLabel('Следующий месяц').click();
  await page.getByText('Подтверждённых записей за этот день нет.').waitFor();
  assert.equal(await page.locator('.wj-day').count(),28);
  await page.evaluate(()=>{window.__testUser='manager';window.dispatchEvent(new StorageEvent('storage'));});
  await page.waitForFunction(()=>document.getElementById('workJournalPanel').hidden && document.getElementById('btnWorkJournal').hidden);
  assert.equal(await page.locator('.wj-entry').count(),0);
  assert.equal(await page.locator('#btnWorkJournal').getAttribute('aria-pressed'),'false');
 }finally{await browser.close();}
});
