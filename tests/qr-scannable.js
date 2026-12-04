// 平安 QR 第 2 步驗證：node qr-scannable.js（本機 http://localhost:8765 提供 repo）
// 用 jsQR 1.4.0（tests/vendor/）實際解碼，比對文字完全一致。範例資料一律虛構（S-08）。
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');
const BASE='http://localhost:8765/';
const SHOTS='/mnt/project-files/reviews/shots-qr-scannable/';fs.mkdirSync(SHOTS,{recursive:true});
const JSQR=fs.readFileSync(path.join(__dirname,'vendor/jsQR-1.4.0.js'),'utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const MEMBERS={'測試爸爸':{blood:'O',medical:'對盤尼西林過敏；高血壓，每天早上吃降壓藥'},'測試媽媽':{blood:'A',medical:''},'測試哥哥':{blood:'',medical:'氣喘，隨身帶吸入劑'},'測試妹妹':{blood:'B',medical:'花生過敏（嚴重），有腎上腺素筆'}};
const CONTACTS=[{name:'測試阿姨',relation:'親戚',phone:'0900000001'},{name:'測試鄰居',relation:'鄰居',phone:'0900000002'},{name:'測試同事',relation:'同事',phone:'0900000003'}];
const LOCS=[{type:'集合點',name:'測試公園'},{type:'避難所',name:'測試國小'}];
const LONG=n=>'很長的醫療說明'.repeat(n);
async function run(b,w,{em=false,noLib=false,long=false}={}){
  const ctx=await b.newContext({viewport:{width:w,height:800}});
  await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  if(noLib) await ctx.route(/vendor\/qrcode-generator/,r=>r.abort());
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE+'index.html');await p.waitForTimeout(900);
  await p.addScriptTag({content:JSQR});
  if(em) await p.evaluate(()=>{if(!document.body.classList.contains('emergency-mode')) toggleEmergencyMode();});
  const st=await p.evaluate(([mem,c,l,long])=>{
    const names=Object.keys(mem);globalData={characters:names};contactsData=c;locationsData=l;
    const realVis=getMemberVisual;getMemberVisual=n=>Object.assign({},realVis(n),{blood:mem[n].blood,medical:long==='huge'?('很長的醫療說明，'.repeat(60)+n):long?('對乳膠過敏，'.repeat(15)+n):mem[n].medical,memberType:'main'});
    let thrown=null;try{openFamilyQrModal();}catch(e){thrown=e.message;}
    const box=document.getElementById('qr-modal-box');const cv=box.querySelector('canvas');
    let decoded=null,mod=null,cssW=null;
    if(cv){const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height);const r=jsQR(d.data,d.width,d.height);
      if(r) decoded=new TextDecoder('utf-8').decode(new Uint8Array(r.binaryData));
      cssW=cv.getBoundingClientRect().width;}
    const fullCount=null;
    const card=document.querySelector('#qr-modal .modal-card');const btn=document.querySelector('#qr-modal .modal-actions .btn');
    const cs=getComputedStyle(card),bs=getComputedStyle(btn);
    return {thrown,open:document.getElementById('qr-modal').classList.contains('open'),canvas:!!cv,cssW,decoded,
      msgs:[...box.querySelectorAll('.qr-fallback-msg')].map(m=>m.textContent),prev:document.getElementById('qr-text-preview').textContent,
      cardBg:cs.backgroundColor,btnH:btn.getBoundingClientRect().height,btnFs:parseFloat(bs.fontSize),btnBg:bs.backgroundColor,
      emCard:getComputedStyle(document.documentElement).getPropertyValue('--em-card').trim(),
      hs:document.documentElement.scrollWidth<=window.innerWidth,subHidden:getComputedStyle(document.getElementById('qr-modal-sub')).display==='none',prevFs:parseFloat(getComputedStyle(document.getElementById('qr-text-preview')).fontSize),
      boxRight:box.getBoundingClientRect().right,vw:window.innerWidth,
      expected:composeFamilyQrText(familyQrParts()),count:(()=>{const f=fitFamilyQr(familyQrParts());return f?f.qr.getModuleCount():null;})()};
  },[MEMBERS,CONTACTS,LOCS,long]);
  return {st,errs,p,ctx};
}
(async()=>{const b=await chromium.launch();
 for(const w of [360,390]){
  // 1. 一般家庭：完整放進 QR，解碼文字完全一致
  for(const em of [false,true]){
   const {st,errs,p,ctx}=await run(b,w,{em});const t=`${w}${em?' 緊急模式':''}`;
   console.log(t,JSON.stringify({count:st.count,cssW:st.cssW,btnH:st.btnH,cardBg:st.cardBg,msgs:st.msgs}));
   ok(!st.thrown&&st.open&&st.canvas&&st.msgs.length===0,t+'：視窗打開，畫出 QR 碼，沒有警告');
   ok(!st.subHidden,t+'：完整放進 QR 時副標照常顯示');
   ok(st.decoded===st.expected&&st.decoded===st.prev,t+'：jsQR 解碼文字和完整內容完全一致');
   ok(/測試妹妹\(B\):花生過敏/.test(st.decoded)&&/測試媽媽\(A\):過敏未填/.test(st.decoded)&&/測試哥哥\(血型未填\)/.test(st.decoded),t+'：中文、過敏未填、血型未填都正確');
   const cells=st.count+8;ok(st.cssW>=280&&st.cssW/cells>=2,t+`：QR 寬 ${st.cssW}px，每格 ${(st.cssW/cells).toFixed(2)}px（至少 280px、每格至少 2px）`);
   ok(st.hs&&st.boxRight<=st.vw,t+'：沒有橫向捲動，QR 框沒有超出畫面');
   ok(st.btnH>=(em?68:48),t+'：關閉鍵高度 '+st.btnH);
   if(em){ok(st.btnFs>=16,t+'：關閉鍵字級 '+st.btnFs);ok(st.cardBg!=='rgb(255, 253, 248)'&&!/255, 2[45]\d, 2[45]\d/.test(st.cardBg),t+'：視窗外框改用緊急模式深色 '+st.cardBg);ok(!/255, 214, 10/.test(st.btnBg),t+'：關閉鍵不是琥珀色');}
   ok(errs.length===0,t+'：沒有頁面錯誤 '+errs.join('|'));
   await p.screenshot({path:SHOTS+`qr-${em?'em':'normal'}-${w}.png`});await ctx.close();}
  // 2. 內容太長：照災防規則截斷，第一行寫明未完整，所有成員都在
  {const {st,errs,p,ctx}=await run(b,w,{long:true});const t=`${w} 內容太長`;
   console.log(t,JSON.stringify({count:st.count,first:st.decoded&&st.decoded.split('\n')[0],msgs:st.msgs}));
   ok(st.canvas&&st.decoded&&/^\[內容過長，未完整/.test(st.decoded),t+'：QR 第一行是「內容過長，未完整」');
   ok(['測試爸爸','測試媽媽','測試哥哥','測試妹妹'].every(n=>st.decoded.includes(n+'(')),t+'：四位成員都還在 QR 裡');
   ok(/^\[內容過長，未完整：已拿掉集合點 2 筆/.test(st.decoded.split('\n')[0])&&!/醫療/.test(st.decoded.split('\n')[0]),t+'：先拿掉集合點，並寫出拿掉什麼');
   ok(['測試爸爸','測試媽媽','測試哥哥','測試妹妹'].every(n=>st.decoded.includes(':'+'對乳膠過敏，'.repeat(15)+n+'\n')),t+'：每位成員的醫療文字和原文完全相同，沒有縮短');
   ok(st.msgs.some(m=>/^⚠️ 內容太多，QR 碼裡只放了一部分：少了集合點 2 筆(、聯絡人 \d 筆)?。完整內容請看下面的文字。$/.test(m)),t+'：畫面上也寫明 QR 未完整（使用者顧問定稿句）');
   ok(st.subHidden&&st.prevFs>=14,t+'：藏起副標、放大下方文字框');
   ok(st.prev.includes('[集合點]\n集合點:測試公園')&&!/未完整/.test(st.prev),t+'：下方文字是完整內容');
   ok(st.cssW>=280&&st.cssW/(st.count+8)>=2&&st.hs,t+`：QR 寬 ${st.cssW}px、版本格數 ${st.count}，沒有橫向捲動`);
   ok(errs.length===0,t+'：沒有頁面錯誤 '+errs.join('|'));
   await p.screenshot({path:SHOTS+`qr-long-${w}.png`});await ctx.close();}
  // 2b. 醫療文字超長：醫療文字一律不截（災防顧問），QR 放不下就只給完整文字
  {const {st,errs,ctx}=await run(b,w,{long:'huge'});
   ok(st.open&&!st.canvas&&st.msgs.some(m=>/QR 碼做不出來/.test(m))&&st.prev.includes('很長的醫療說明，很長'),`${w} 醫療文字長到拿掉聯絡人和集合點也放不下：不截醫療文字，不畫 QR，改顯示說明與完整文字`);
   ok(errs.length===0,`${w} 醫療文字超長：沒有頁面錯誤 `+errs.join('|'));await ctx.close();}
 // 3. 套件沒載入：照 56 的說明
  {const {st,errs,ctx}=await run(b,w,{noLib:true});
   ok(st.open&&!st.canvas&&st.msgs.some(m=>/QR 碼做不出來/.test(m))&&st.prev.includes('測試爸爸'),`${w} 套件沒載入：視窗照開，顯示說明與完整文字`);
   ok(errs.length===0,`${w} 套件沒載入：沒有頁面錯誤 `+errs.join('|'));await ctx.close();}
 }
 // 5. 緊急模式捲到底：關閉鍵拿得到（美術顧問）
 for(const w of [360,390]){const {st,p,ctx}=await run(b,w,{em:true});
  const sub=await p.evaluate(()=>{const e=document.getElementById('qr-modal-sub');const cs=getComputedStyle(e);return {inline:e.getAttribute('style'),fs:parseFloat(cs.fontSize),color:cs.color};});
  ok(sub.inline===null&&sub.fs>=16&&sub.color==='rgb(255, 255, 255)',`${w} 緊急模式：副標沒有行內樣式，16px 白字 ${JSON.stringify(sub)}`);
  await p.evaluate(()=>document.querySelector('#qr-modal .modal-actions .btn').scrollIntoView({block:'end'}));await p.waitForTimeout(200);
  const vis=await p.evaluate(()=>{const r=document.querySelector('#qr-modal .modal-actions .btn').getBoundingClientRect();return r.top>=0&&r.bottom<=window.innerHeight;});
  ok(vis,`${w} 緊急模式：捲到底看得到關閉鍵`);await p.screenshot({path:SHOTS+`qr-em-bottom-${w}.png`});await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
