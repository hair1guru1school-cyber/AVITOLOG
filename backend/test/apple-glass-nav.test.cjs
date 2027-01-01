'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const fs=require('node:fs'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'../..'),read=n=>fs.readFileSync(path.join(base,n),'utf8');
const html=read('index.html'), row=html.match(/<div class="analytics-top-row" id="analyticsTopRow">[\s\S]*?<\/div>/)[0],css=Array.from(html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g),m=>m[1]).join('\n')+read('assets/css/apple-glass-nav.css')+read('assets/css/work-journal.css');
const shell='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><button id="manualSaveBtn">Сохранить</button>'+row+'<main id="mainContent"><input value="Unsaved note"></main><script>'+read('js/apple-glass-nav.js')+'\n'+read('js/main-menu-settings.js')+'</script></body></html>';
const host='https://avito-test.invalid/';
test('actual navigation and Settings skin UI desktop/mobile, persistence, restored text and late protection button',async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try {
  const context=await browser.newContext({viewport:{width:1320,height:600}}),page=await context.newPage();
  await page.route('**/*',r=>r.request().url()===host?r.fulfill({contentType:'text/html',body:shell}):r.abort());
  const open=async()=>{await page.goto(host);await page.waitForFunction(()=>window.AVITOLOG_MAIN_MENU_SETTINGS?.getState().storageMode!=='loading');};await open();
  const rowLocator=page.locator('#analyticsTopRow'); assert.equal(await rowLocator.getAttribute('data-nav-skin'),'classic');
  const classic=await page.locator('#btnGoals').textContent();assert.match(classic,/💽/);
  await page.locator('#mainMenuSettingsBtn').click();await page.locator('#mainMenuSkin').selectOption('apple-glass');await page.waitForFunction(()=>window.AVITOLOG_MAIN_MENU_SETTINGS.getState().pendingWrites===0);
  assert.equal(await rowLocator.getAttribute('data-nav-skin'),'apple-glass');if(process.env.SKIN_SCREENSHOT_DIR)await page.locator('#mainMenuSettingsMenu').screenshot({path:process.env.SKIN_SCREENSHOT_DIR+'/Apple_Glass_settings.png'});await page.locator('#mainMenuSettingsClose').click();
  await page.evaluate(()=>{const row=document.getElementById('analyticsTopRow'),b=document.createElement('button');b.id='btnAvitoProtection';b.className='btn-projects';b.dataset.tab='protection';b.textContent='🛡️';b.setAttribute('aria-label','Антискрутка и автозагрузка');row.append(b);document.getElementById('btnGoals').classList.add('is-on');document.getElementById('btnWorkJournal').hidden=false;});
  await page.locator('#btnAvitoProtection svg').waitFor();assert.equal(await page.locator('#btnGoals').textContent(),'CRM');assert.equal(await page.locator('#btnWorkJournal svg').count(),1);assert.equal(await page.locator('#btnWorkJournal').getAttribute('aria-label'),'Дневник');assert.equal(await page.locator('#btnWorkJournal').textContent(),'');assert.equal(await page.locator('#btnAvitoProtection').evaluate(x=>x.nextElementSibling.id),'btnWorkJournal');assert.equal(await page.locator('#btnWorkJournal').evaluate(x=>x.getBoundingClientRect().width),42);assert.equal(await page.locator('#btnAvitoAccounts svg').count(),1);
  const style=await page.locator('#btnGoals').evaluate(x=>{let c=getComputedStyle(x);return [c.borderBottomLeftRadius,c.borderBottomRightRadius,c.backgroundColor,c.height]});assert.equal(style[0],'13px');assert.equal(style[1],'13px');
  if(process.env.SKIN_SCREENSHOT_DIR)await rowLocator.screenshot({path:process.env.SKIN_SCREENSHOT_DIR+'/Apple_Glass_desktop.png'});
  await page.setViewportSize({width:390,height:720});assert.equal(await page.locator('#btnGoals').evaluate(x=>getComputedStyle(x).borderBottomLeftRadius),'12px');assert.ok(await page.locator('#btnGoals').evaluate(x=>x.getBoundingClientRect().height>=44));assert.ok(await rowLocator.evaluate(x=>x.scrollWidth>x.clientWidth));
  if(process.env.SKIN_SCREENSHOT_DIR)await rowLocator.screenshot({path:process.env.SKIN_SCREENSHOT_DIR+'/Apple_Glass_mobile.png'});
  await page.locator('#btnWorkJournal').scrollIntoViewIfNeeded();if(process.env.SKIN_SCREENSHOT_DIR)await rowLocator.screenshot({path:process.env.SKIN_SCREENSHOT_DIR+'/Apple_Glass_mobile_utilities.png'});await open();assert.equal(await rowLocator.getAttribute('data-nav-skin'),'apple-glass');await page.locator('#mainMenuSettingsBtn').click();await page.locator('#mainMenuSkin').selectOption('classic');await page.waitForFunction(()=>window.AVITOLOG_MAIN_MENU_SETTINGS.getState().pendingWrites===0);assert.equal(await page.locator('#btnGoals').textContent(),classic);assert.equal(await page.locator('#btnGoals svg').count(),0);assert.equal(await page.locator('#mainContent input').inputValue(),'Unsaved note');
  await open();assert.equal(await rowLocator.getAttribute('data-nav-skin'),'classic');
 }finally{await browser.close();}
});
