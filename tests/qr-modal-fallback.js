// 平安 QR Code 產生失敗時視窗照開（D-05）驗證：node qr-modal-fallback.js（本機 http://localhost:8765 提供 repo）
// 注意：這支測的是 PR 56（qrcodejs 1.0.0 會失敗）的行為。換成 qrcode-generator（平安 QR 第 2 步）之後，請改跑 qr-scannable.js 與 qr-scannable-sw-upgrade.js。
// 不論 qrcodejs 從 cdnjs（main）或 vendor（PR 54 之後）載入，都回同一份 qrcodejs 1.0.0。範例資料一律虛構（S-08）。
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');
const BASE='http://localhost:8765/';
const SHOTS='/mnt/project-files/reviews/shots-qr-modal-fallback/';fs.mkdirSync(SHOTS,{recursive:true});
const QR_LIB=fs.readFileSync(path.join(__dirname,'qrcodejs-1.0.0.min.js'),'utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const FOUR={characters:['測試爸爸','測試媽媽','測試哥哥','測試妹妹']};
const CONTACTS=[{name:'測試阿姨',relation:'親戚',phone:'0900000001'},{name:'測試鄰居',relation:'鄰居',phone:'0900000002'}];
const LOCS=[{type:'集合點',name:'測試公園'},{type:'避難所',name:'測試國小'}];
async function run(b,w,{noLib=false,em=false,family=FOUR,contacts=CONTACTS,locs=LOCS}={}){
  const ctx=await b.newContext({viewport:{width:w,height:800}});
  await ctx.route(/^https?:\/\/(?!localhost)/,r=>/qrcodejs/.test(r.request().url())&&!noLib?r.fulfill({status:200,contentType:'application/javascript',body:QR_LIB}):r.abort());
  await ctx.route(/vendor\/qrcodejs/,r=>noLib?r.abort():r.fulfill({status:200,contentType:'application/javascript',body:QR_LIB}));
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE+'index.html');await p.waitForTimeout(900);
  if(em) await p.evaluate(()=>{if(!document.body.classList.contains('emergency-mode')) toggleEmergencyMode();});
  const st=await p.evaluate(([g,c,l])=>{globalData=g;contactsData=c;locationsData=l;let thrown=null;try{openFamilyQrModal();}catch(e){thrown=e.message;}
    const modal=document.getElementById('qr-modal');const box=document.getElementById('qr-modal-box');const prev=document.getElementById('qr-text-preview');
    const msg=box.querySelector('.qr-fallback-msg');const r=modal.getBoundingClientRect();
    return {thrown,open:modal.classList.contains('open'),visible:getComputedStyle(modal).display!=='none'&&r.height>0,
      canvas:!!box.querySelector('canvas'),boxKids:box.children.length,msg:msg&&msg.textContent,msgFs:msg?parseFloat(getComputedStyle(msg).fontSize):null,
      msgInline:msg?msg.getAttribute('style'):null,sub:getComputedStyle(document.getElementById('qr-modal-sub')).display,
      pv:(()=>{const cs=getComputedStyle(prev);const lum=c=>{const v=c.match(/\d+(\.\d+)?/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4);});return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2];};
        const a=lum(cs.color),b2=lum(cs.backgroundColor);return {fs:parseFloat(cs.fontSize),contrast:(Math.max(a,b2)+0.05)/(Math.min(a,b2)+0.05),inline:prev.getAttribute('style'),mh:cs.maxHeight};})(),prev:prev.textContent,hs:document.documentElement.scrollWidth<=window.innerWidth,QR:typeof QRCode};},[family,contacts,locs]);
  return {st,errs,p,ctx};
}
(async()=>{const b=await chromium.launch();
 for(const w of [360,390]){
  for(const [tag,opt] of [['4成員',{}],['套件不存在',{noLib:true}],['緊急模式',{em:true}]]){
   const {st,errs,p,ctx}=await run(b,w,opt);const t=`${w} ${tag}`;console.log(t,JSON.stringify({...st,prev:st.prev.length}));
   ok(!st.thrown&&st.open&&st.visible,t+'：視窗打得開');
   ok(['測試爸爸','測試媽媽','測試哥哥','測試妹妹','測試阿姨','0900000002','測試國小'].every(s=>st.prev.includes(s)),t+'：文字摘要完整（4 位成員、聯絡人、集合點）');
   ok(st.msg&&/QR 碼做不出來/.test(st.msg)&&!st.canvas&&st.boxKids===1,t+'：QR 框只剩白話說明，沒有畫一半的畫布');
   ok(st.msgInline===null,t+'：說明沒有行內樣式');
   ok(st.msgFs>=(opt.em?16:12),t+'：說明字級 '+st.msgFs);
   ok(st.prev.includes('過敏未填')&&!st.prev.includes('無過敏'),t+'：沒填過敏寫「過敏未填」，不寫「無過敏」（D-01）');
   ok(st.pv.contrast>=4.5,t+'：文字摘要對比 '+st.pv.contrast.toFixed(1));
   ok(st.pv.fs>=(opt.em?16:12),t+'：文字摘要字級 '+st.pv.fs);
   ok(st.pv.inline===null,t+'：文字摘要沒有行內樣式');
   ok(st.sub==='none',t+'：QR 做不出來時藏起「可用另一支手機掃描」副標');
   ok(st.hs,t+'：沒有橫向捲動');
   ok(errs.length===0,t+'：沒有頁面錯誤 '+errs.join('|'));
   await p.screenshot({path:SHOTS+`${tag}-${w}.png`});await ctx.close();}
  // 對照：空家庭時套件畫得出來，不顯示說明
  const {st,errs,ctx}=await run(b,w,{family:{characters:[]},contacts:[],locs:[]});console.log(w,'空家庭',JSON.stringify({...st,prev:st.prev.length}));
  ok(st.open&&st.canvas&&!st.msg,w+' 空家庭：QR 碼照常畫出，不顯示說明');ok(st.sub!=='none',w+' 空家庭：副標照常顯示');ok(errs.length===0,w+' 空家庭：沒有頁面錯誤');await ctx.close();
 }
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
