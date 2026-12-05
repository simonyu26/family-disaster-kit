// 用法：node upgrade-from-ref.js <空的暫存網站資料夾，先放好舊版檔案> <repo 路徑> <新版 git ref>。舊版載入→換新檔連網重整→離線重整，印出版號、CSS、快取與頁面錯誤（工程顧問 12/02，PR 89）
const { chromium } = require('playwright'); const { execSync } = require('child_process'); const http=require('http'),fs=require('fs'),path=require('path');
const SITE=process.argv[2], REPO=process.argv[3], REF=process.argv[4];
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(SITE,p);if(!fs.existsSync(f)){r.writeHead(404);return r.end();}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(r);}).listen(8781);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:360,height:640}});const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));
const U='http://127.0.0.1:8781/';
await page.goto(U);await page.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:20000}).catch(()=>{});await page.reload();await page.waitForTimeout(1500);
console.log('1-old',await page.locator('#app-version-pill').textContent(), 'ctrl',await page.evaluate(()=>!!navigator.serviceWorker.controller));
execSync(`cd ${REPO} && git archive ${REF} | tar -x -C ${SITE}`);
await page.reload();await page.waitForTimeout(2500);
const st=()=>page.evaluate(()=>({v:document.getElementById('app-version-pill')?.textContent,bg:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),bodyBg:getComputedStyle(document.body).backgroundColor,css:[...document.styleSheets].map(s=>s.href||'inline').filter(h=>h.includes('app.css'))}));
console.log('2-online',JSON.stringify(await st()));
const keys=await page.evaluate(async()=>{const o=[];for(const k of await caches.keys()){const c=await caches.open(k);for(const r of await c.keys())if(r.url.includes('app.css'))o.push(k+' '+r.url);}return o;});console.log('cache',JSON.stringify(keys));
await ctx.setOffline(true);await page.reload();await page.waitForTimeout(2000);
console.log('3-offline',JSON.stringify(await st()));
const em=await page.evaluate(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>/緊急/.test(x.textContent));return !!b;});
console.log('emergency-entry',em,'errors',JSON.stringify(errs));
await b.close();srv.close();})();
