// QRCode.js 自行託管（② #44）Service Worker 升級測試，比照 sw-upgrade-leaflet.js
// 用法：node qrcode-sw-upgrade.js <暫存資料夾> <repo 路徑>
// 先用 main 的舊版（從 cdnjs 載 qrcodejs）上線，換成新版檔案後重新整理兩次，再離線重新整理，QR 碼要畫得出來。
const {chromium}=require('playwright');const fs=require('fs');const http=require('http');const path=require('path');const {execSync}=require('child_process');
const [S,R]=process.argv.slice(2);const SITE=path.join(S,'qrsite');const PORT=8771;
fs.rmSync(SITE,{recursive:true,force:true});fs.mkdirSync(SITE,{recursive:true});
// 舊版：origin/main 的 index.html、sw.js、manifest、圖示、vendor
for(const f of ['index.html','sw.js','manifest.json','icon-192.png','icon-512.png']) fs.writeFileSync(path.join(SITE,f),execSync(`git -C ${R} show origin/main:${f}`));
execSync(`git -C ${R} archive origin/main vendor | tar -x -C ${SITE}`);
const TYPES={'.html':'text/html','.js':'application/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(SITE,u.endsWith('/')?u+'index.html':u);
  if(!f.startsWith(SITE)||!fs.existsSync(f)){s.writeHead(404);return s.end();}s.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(s);}).listen(PORT);
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const QR_REAL=fs.readFileSync(path.join(R,'vendor/qrcodejs-1.0.0/qrcode.min.js'),'utf8');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:360,height:800}});const cdn=[];
 // 舊版從 cdnjs 取 qrcodejs：回真檔，模擬線上狀態；其餘外部一律擋掉
 await ctx.route(/^https?:\/\/(?!localhost)/,r=>{const u=r.request().url();if(/cdnjs\.cloudflare\.com\/ajax\/libs\/qrcodejs/.test(u)){cdn.push(u);return r.fulfill({status:200,contentType:'application/javascript',body:QR_REAL});}return r.abort();});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 const st=async l=>{await p.waitForTimeout(2500);const r=await p.evaluate(async()=>{const ks=await caches.keys();const out={};for(const k of ks){const c=await caches.open(k);out[k]=(await c.keys()).map(x=>x.url.replace(location.origin,'')).filter(u=>/qrcode/.test(u));}
   // 空家庭（只有固定標題）才不會碰到 qrcodejs 1.0.0 中文長度的既有問題（另案）
   globalData={characters:[]};contactsData=[];locationsData=[];let err=null;try{openFamilyQrModal();}catch(e){err=e.message;}
   const cv=document.querySelector('#qr-modal-box canvas');let dark=0;if(cv){const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;for(let i=0;i<d.length;i+=4) if(d[i]<100) dark++;}
   document.getElementById('qr-modal').classList.remove('open');
   return {ver:APP_VERSION,QR:typeof QRCode,dark,err,ctrl:navigator.serviceWorker.controller&&navigator.serviceWorker.controller.scriptURL.replace(location.origin,''),caches:out};});console.log(l,JSON.stringify(r));return r;};
 await p.goto(`http://localhost:${PORT}/index.html`);await st('0-old');let r=await st('0-old-reload');
 const oldVer=execSync(`git -C ${R} show origin/main:index.html`).toString().match(/APP_VERSION = '(v[0-9.]+)'/)[1];
 ok(r.ver===oldVer&&r.QR==='function'&&cdn.length>0,'舊版（當下的 main，'+oldVer+'）從 cdnjs 載入 QR 套件');
 // 換成新版
 fs.cpSync(path.join(R,'vendor'),path.join(SITE,'vendor'),{recursive:true});for(const f of ['index.html','sw.js']) fs.copyFileSync(path.join(R,f),path.join(SITE,f));
 const before=cdn.length;
 await p.reload();await st('1-new-first');await p.reload();r=await st('1-new-second');
 const newVer=execSync(`grep -o "APP_VERSION = 'v[0-9.]*'" ${R}/index.html`).toString().match(/v[0-9.]+/)[0];
 ok(r.ver===newVer,'升級到 '+newVer);
 ok(r.ctrl&&r.ctrl.includes(newVer),'新的 Service Worker 接手 '+r.ctrl);
 const newCache='disaster-app-'+newVer;
 ok(r.caches[newCache]&&r.caches[newCache].includes('/vendor/qrcodejs-1.0.0/qrcode.min.js'),'新快取預存本站 qrcode.min.js');
 ok(r.caches[newCache]&&!r.caches[newCache].some(u=>/cdnjs/.test(u)),'新快取沒有 cdnjs 檔');
 ok(!Object.keys(r.caches).some(k=>k.startsWith('disaster-app-')&&k!==newCache),'舊快取已清掉');
 await ctx.setOffline(true);await p.reload();r=await st('2-offline');
 ok(r.ver===newVer&&r.QR==='function'&&r.dark>500&&!r.err,'離線重新整理：QR 碼畫得出來');
 ok(cdn.length===before,'升級後沒有再向 cdnjs 要檔');
 ok(errs.length===0,'沒有頁面錯誤 '+errs.join('|'));
 await b.close();srv.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
