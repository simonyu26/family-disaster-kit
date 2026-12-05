// 平安 QR 第 2 步 Service Worker 升級測試（比照 qrcode-sw-upgrade.js）
// 用法：node qr-scannable-sw-upgrade.js <暫存資料夾> <repo 路徑> [舊版 git ref，預設 origin/claude/self-host-qrcode]
// 先跑舊版（qrcodejs 1.0.0 自行託管），換成新版重新整理兩次，再離線重新整理，用 jsQR 解碼平安 QR。
const {chromium}=require('playwright');const fs=require('fs');const http=require('http');const path=require('path');const {execSync}=require('child_process');
const [S,R,OLD='origin/claude/self-host-qrcode']=process.argv.slice(2);const SITE=path.join(S,'qr2site');const PORT=8772;
const JSQR=fs.readFileSync(path.join(__dirname,'vendor/jsQR-1.4.0.js'),'utf8');
fs.rmSync(SITE,{recursive:true,force:true});fs.mkdirSync(SITE,{recursive:true});
for(const f of ['index.html','sw.js','manifest.json','icon-192.png','icon-512.png']) fs.writeFileSync(path.join(SITE,f),execSync(`git -C ${R} show ${OLD}:${f}`));
execSync(`git -C ${R} archive ${OLD} vendor | tar -x -C ${SITE}`);
const TYPES={'.html':'text/html','.js':'application/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(SITE,u.endsWith('/')?u+'index.html':u);
  if(!f.startsWith(SITE)||!fs.existsSync(f)){s.writeHead(404);return s.end();}s.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(s);}).listen(PORT);
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:360,height:800}});
 await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 const st=async l=>{await p.waitForTimeout(2500);const r=await p.evaluate(async()=>{const ks=await caches.keys();const out={};for(const k of ks){const c=await caches.open(k);out[k]=(await c.keys()).map(x=>x.url.replace(location.origin,'')).filter(u=>/qrcode/.test(u));}
   return {ver:APP_VERSION,ctrl:navigator.serviceWorker.controller&&navigator.serviceWorker.controller.scriptURL.replace(location.origin,''),caches:out};});console.log(l,JSON.stringify(r));return r;};
 await p.goto(`http://localhost:${PORT}/index.html`);await st('0-old');await st('0-old-reload');
 fs.rmSync(path.join(SITE,'vendor'),{recursive:true,force:true});
 fs.cpSync(path.join(R,'vendor'),path.join(SITE,'vendor'),{recursive:true});for(const f of ['index.html','sw.js']) fs.copyFileSync(path.join(R,f),path.join(SITE,f));
 await p.reload();await st('1-new-first');await p.reload();let r=await st('1-new-second');
 const newVer=execSync(`grep -o "APP_VERSION = 'v[0-9.]*'" ${R}/index.html`).toString().match(/v[0-9.]+/)[0];const newCache='disaster-app-'+newVer;
 ok(r.ver===newVer&&r.ctrl&&r.ctrl.includes(newVer),'升級到 '+newVer+'，新的 Service Worker 接手');
 ok(r.caches[newCache]&&r.caches[newCache].includes('/vendor/qrcode-generator-1.4.4/qrcode.js'),'新快取預存 qrcode-generator');
 ok(!Object.values(r.caches).flat().some(u=>/qrcodejs/.test(u)),'快取裡已沒有 qrcodejs');
 await ctx.setOffline(true);await p.reload();await p.waitForTimeout(1500);await p.addScriptTag({content:JSQR});
 const d=await p.evaluate(()=>{globalData={characters:['測試爸爸','測試媽媽','測試哥哥','測試妹妹']};contactsData=[{name:'測試阿姨',relation:'親戚',phone:'0900000001'}];locationsData=[{type:'集合點',name:'測試公園'}];
   openFamilyQrModal();const cv=document.querySelector('#qr-modal-box canvas');if(!cv) return {cv:false};
   const im=cv.getContext('2d').getImageData(0,0,cv.width,cv.height);const q=jsQR(im.data,im.width,im.height);
   return {cv:true,ok:!!q,text:q?new TextDecoder('utf-8').decode(new Uint8Array(q.binaryData)):null,expected:composeFamilyQrText(familyQrParts()),ver:APP_VERSION};});
 console.log('2-offline',JSON.stringify({cv:d.cv,ok:d.ok,ver:d.ver}));
 ok(d.ver===newVer&&d.cv&&d.ok&&d.text===d.expected,'離線重新整理：平安 QR 畫得出來，jsQR 解碼文字完全一致');
 ok(errs.length===0,'沒有頁面錯誤 '+errs.join('|'));
 await b.close();srv.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
