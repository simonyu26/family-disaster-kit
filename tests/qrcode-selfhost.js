// QRCode.js 自行託管（② #44）驗證：node qrcode-selfhost.js（本機 http://localhost:8765 提供 repo）
const {chromium}=require('playwright');
const fs=require('fs');
const BASE='http://localhost:8765/';
const SHOTS='/mnt/project-files/reviews/shots-qrcode-selfhost/';
fs.mkdirSync(SHOTS,{recursive:true});
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
// 範例資料一律虛構（S-08）
// qrcodejs 1.0.0 遇到中文長度會丟「code length overflow」（既有問題，另案處理），這裡用空家庭只驗證套件載入
const FAKE={characters:[],items:[]};
const FAKE_CONTACTS=[];
const FAKE_LOCS=[];
const qrState=p=>p.evaluate(()=>{const box=document.getElementById('qr-modal-box');
  const cv=box.querySelector('canvas');const img=box.querySelector('img');
  // 畫布上要真的有深色模組，不是空白
  let dark=0;if(cv){const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;for(let i=0;i<d.length;i+=4) if(d[i]<100) dark++;}
  return {QR:typeof QRCode,canvas:!!cv,dark,img:!!img,fallback:/離線尚未快取/.test(box.textContent),open:document.getElementById('qr-modal').classList.contains('open')};});
const openQr=p=>p.evaluate(([g,c,l])=>{globalData=g;contactsData=c;locationsData=l;openFamilyQrModal();},[FAKE,FAKE_CONTACTS,FAKE_LOCS]);
(async()=>{const b=await chromium.launch();
 for(const w of [360,390]){
  const ctx=await b.newContext({viewport:{width:w,height:800}});const ext=[];
  await ctx.route(/^https?:\/\/(?!localhost)/,r=>{ext.push(r.request().url());return r.abort();});
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE+'index.html');
  await p.waitForFunction(()=>navigator.serviceWorker&&navigator.serviceWorker.controller||false,null,{timeout:8000}).catch(()=>{});
  await p.reload();await p.waitForTimeout(1500);
  const cache=await p.evaluate(async()=>{const k=(await caches.keys()).find(k=>k.startsWith('disaster-app-'));const c=await caches.open(k);return {k,urls:(await c.keys()).map(r=>r.url)};});
  ok(cache.urls.some(u=>u.endsWith('/vendor/qrcodejs-1.0.0/qrcode.min.js')),w+'：SW 預存 vendor/qrcodejs-1.0.0/qrcode.min.js');
  ok(cache.urls.every(u=>u.startsWith(BASE)),w+'：預存清單沒有跨網域檔案');
  ok(cache.k===('disaster-app-'+await p.evaluate(()=>APP_VERSION)),w+'：快取名稱 '+cache.k);
  await openQr(p);let s=await qrState(p);console.log(w,'online',JSON.stringify(s));
  ok(s.QR==='function'&&s.canvas&&s.dark>500&&!s.fallback&&s.open,w+'：連線時 QR 碼畫得出來');
  ok(!ext.some(u=>/cdnjs\.cloudflare\.com/.test(u)),w+'：沒有任何 cdnjs 請求');
  await p.screenshot({path:SHOTS+`qr-online-${w}.png`});
  await ctx.setOffline(true);await p.reload();await p.waitForTimeout(1200);
  await openQr(p);s=await qrState(p);console.log(w,'offline',JSON.stringify(s));
  ok(s.QR==='function'&&s.canvas&&s.dark>500&&!s.fallback,w+'：離線重開，QR 碼照樣畫得出來');
  const hs=await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);ok(hs,w+'：沒有橫向捲動');
  await p.screenshot({path:SHOTS+`qr-offline-${w}.png`});
  ok(errs.length===0,w+'：沒有頁面錯誤 '+errs.join('|'));
  await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
