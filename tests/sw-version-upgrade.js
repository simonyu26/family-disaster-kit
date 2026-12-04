const {chromium}=require('playwright');const fs=require('fs');const cp=require('child_process');
const S=process.argv[2], REPO=process.argv[3];
const URL='http://localhost:8770/index.html';
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:360,height:800}});
await ctx.route(/unpkg\.com|cdnjs\.cloudflare\.com/, r=>r.fulfill({status:200,contentType:r.request().url().endsWith('.css')?'text/css':'application/javascript',body:'/*stub*/'}));
const p=await ctx.newPage();
const state=async(label)=>{await p.waitForTimeout(2500);const r=await p.evaluate(async()=>{if(!navigator.serviceWorker) return {noSW:true,pill:(document.querySelector('.ver-pill')||{}).textContent};const reg=await navigator.serviceWorker.getRegistration();
 return {script:reg&&reg.active&&reg.active.scriptURL,ctrl:navigator.serviceWorker.controller&&navigator.serviceWorker.controller.scriptURL,caches:await caches.keys(),pill:(document.querySelector('.ver-pill')||{}).textContent,title:document.title,h1:!!document.querySelector('h1')}});console.log(label,JSON.stringify(r));return r;};
// 0 old version
await p.goto(URL);await state('0-old-first');await p.reload();await state('0-old-reload');
// 1 deploy new
for(const f of ['index.html','sw.js']) fs.copyFileSync(`${REPO}/${f}`,`${S}/swsite/${f}`);
await p.reload();await state('1-new-first');await p.reload();await state('1-new-second');
// 2 offline
await ctx.setOffline(true);await p.reload().catch(e=>console.log('reload err',e.message));await state('2-offline');
// 3 bump to v2.9.10
let h=fs.readFileSync(`${S}/swsite/index.html`,'utf8').replace("const APP_VERSION = 'v2.9.9';","const APP_VERSION = 'v2.9.10';");fs.writeFileSync(`${S}/swsite/index.html`,h);
await ctx.setOffline(false);await p.reload();await state('3-bump-first');await p.reload();await state('3-bump-second');
await ctx.setOffline(true);await p.reload();await state('3-offline-after-bump');await ctx.setOffline(false);await p.reload();await state('3-online-again');
await b.close();})();
