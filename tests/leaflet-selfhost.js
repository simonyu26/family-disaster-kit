// Leaflet 自行託管（② #28）驗證：node leaflet-selfhost.js（本機 http://localhost:8765 提供 repo）
const {chromium}=require('playwright');
const BASE='http://localhost:8765/';
const SHOTS='/mnt/project-files/reviews/shots-leaflet-selfhost/';
const ASSETS=['./','./index.html','./manifest.json','./icon-192.png','./icon-512.png','./vendor/leaflet-1.9.4/leaflet.css','./vendor/leaflet-1.9.4/leaflet.js','./vendor/leaflet-1.9.4/images/marker-icon.png','./vendor/leaflet-1.9.4/images/marker-icon-2x.png','./vendor/leaflet-1.9.4/images/marker-shadow.png'];
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const FAKE_AED=[{name:'測試 AED 甲',place:'一樓大廳',addr:'虛構路 1 號',lat:25.0335,lng:121.5435},{name:'測試 AED 乙',place:'服務台',addr:'虛構路 2 號',lat:25.0325,lng:121.5425}];
const FAKE_LOC={id:'t1',type:'集合點',name:'測試公園',note:'虛構',lat:25.0330,lng:121.5430};
async function ctxWith(b,opts={}){
  const ctx=await b.newContext({viewport:{width:opts.w||360,height:800}});
  const ext=[];
  await ctx.route(/^https?:\/\/(?!localhost)/,r=>{const u=r.request().url();ext.push(u);
    if(/cdnjs\.cloudflare\.com/.test(u)) return r.fulfill({status:200,contentType:'application/javascript',body:'/*stub qrcode*/'});
    return r.abort();});
  if(opts.blockLeaflet) await ctx.route(/vendor\/leaflet-1\.9\.4\/leaflet\.js/,r=>r.abort());
  await ctx.addInitScript(a=>{try{localStorage.setItem('camp_aeds_cache_v20',JSON.stringify(a));}catch(e){}},FAKE_AED);
  return {ctx,ext};
}
const openMap=async p=>{await p.evaluate(loc=>{locationsData=[loc];switchTab('map');},FAKE_LOC);await p.waitForTimeout(800);};
const mapState=p=>p.evaluate(()=>({L:typeof L!=='undefined'?L.version:null,container:!!document.querySelector('#map.leaflet-container'),
  icons:[...document.querySelectorAll('#map img.leaflet-marker-icon')].map(i=>({src:i.getAttribute('src'),w:i.naturalWidth})),
  shadows:[...document.querySelectorAll('#map img.leaflet-marker-shadow')].map(i=>i.naturalWidth),
  aedPins:document.querySelectorAll('#map .aed-pin').length,aedList:document.querySelectorAll('#aed-list .loc-card').length,
  locList:document.querySelectorAll('#locations-list > *').length,unavail:(document.querySelector('.map-unavailable')||{}).textContent||null}));
(async()=>{const b=await chromium.launch();
 // A：正常載入，SW 預存
 {const {ctx,ext}=await ctxWith(b);const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE+'index.html');await p.waitForFunction(()=>navigator.serviceWorker&&navigator.serviceWorker.controller||false,null,{timeout:8000}).catch(()=>{});
  await p.reload();await p.waitForTimeout(1500);
  const cache=await p.evaluate(async()=>{const k=(await caches.keys()).find(k=>k.startsWith('disaster-app-'));const c=await caches.open(k);return {k,urls:(await c.keys()).map(r=>new URL(r.url).pathname)};});
  console.log('cache',cache.k);
  for(const a of ASSETS){const path=new URL(a,BASE).pathname;ok(cache.urls.includes(path),'SW 預存 '+path);}
  ok(cache.k===('disaster-app-'+await p.evaluate(()=>APP_VERSION)),'快取名稱 '+cache.k);
  await openMap(p);let s=await mapState(p);console.log(JSON.stringify(s));
  ok(s.L==='1.9.4'&&s.container,'地圖建立，L.version=1.9.4');
  ok(s.icons.some(i=>/vendor\/leaflet-1\.9\.4\/images\/marker-icon(-2x)?\.png$/.test(i.src)&&i.w>0),'預設標記圖示從 vendor 載入');
  ok(s.shadows.length>0&&s.shadows.every(w=>w>0),'標記陰影圖載入');
  ok(s.aedPins===2&&s.aedList===2,'AED 標記與清單');
  ok(!ext.some(u=>/unpkg\.com/.test(u)),'沒有任何 unpkg 請求');
  await p.screenshot({path:SHOTS+'map-online-360.png'});
  // B：離線重開
  await ctx.setOffline(true);await p.reload();await p.waitForTimeout(1200);await openMap(p);s=await mapState(p);console.log(JSON.stringify(s));
  ok(s.L==='1.9.4'&&s.container,'離線：地圖程式庫從快取載入');
  ok(s.icons.some(i=>i.w>0)&&s.shadows.every(w=>w>0),'離線：標記圖示從快取載入');
  ok(s.aedList===2,'離線：AED 清單');
  await p.screenshot({path:SHOTS+'map-offline-360.png'});
  ok(errs.length===0,'沒有頁面錯誤 '+errs.join('|'));
  await ctx.close();}
 // C：程式庫沒載入（不裝 SW 的新環境，擋掉 leaflet.js）
 for(const w of [360,390]) for(const em of [false,true]){
  const {ctx}=await ctxWith(b,{w,blockLeaflet:true});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE+'index.html');await p.waitForTimeout(800);
  if(em) await p.evaluate(()=>{if(!document.body.classList.contains('emergency-mode')) toggleEmergencyMode();});
  await openMap(p);await p.evaluate(()=>switchTab('map'));await p.waitForTimeout(300);const s=await mapState(p);
  const tag=`${em?'em':'normal'}-${w}`;console.log(tag,JSON.stringify(s));
  ok(s.L===null&&s.unavail&&s.unavail.includes('地圖暫時打不開'),tag+'：地圖框顯示白話');
  ok(s.aedList===2&&s.locList>0,tag+'：AED 與點位清單照常顯示');
  const fs=await p.evaluate(()=>parseFloat(getComputedStyle(document.querySelector('.map-unavailable')).fontSize));
  ok(fs>=(em?16:12),tag+'：字級 '+fs);
  const hs=await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);ok(hs,tag+'：沒有橫向捲動');
  ok(errs.length===0,tag+'：沒有頁面錯誤 '+errs.join('|'));
  // 地圖沒載入時按「路線」：不畫線，但橫幅、直線距離、Google 地圖連結照常（工程顧問必修）
  const rt=await p.evaluate(async()=>{userPos={lat:25.0330,lng:121.5430};await planRouteTo(25.0400,121.5500,'測試公園');
    const bn=document.getElementById('route-banner');return {disp:getComputedStyle(bn).display,text:document.getElementById('route-info-text').innerText,href:document.getElementById('gmap-nav-link').getAttribute('href')};});
  console.log(tag,'route',JSON.stringify(rt));
  ok(rt.disp!=='none'&&/測試公園/.test(rt.text)&&/公尺|公里/.test(rt.text),tag+'：路線橫幅顯示距離');
  ok(/google\.com\/maps\/dir\/.*destination=25\.04,121\.55/.test(rt.href),tag+'：Google 地圖連結');
  ok(errs.length===0,tag+'：按路線沒有頁面錯誤 '+errs.join('|'));
  const mapTab=await p.$('#tab-map');if(mapTab&&!em) await p.evaluate(()=>document.getElementById('map').scrollIntoView({block:'start'}));
  await p.screenshot({path:SHOTS+`map-unavailable-${tag}.png`});
  await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
