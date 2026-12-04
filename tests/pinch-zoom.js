// 字級工項第 1 步：允許兩指放大 驗證：node pinch-zoom.js（本機 http://localhost:8765）
const {chromium}=require('playwright');let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
(async()=>{const b=await chromium.launch();
for(const w of [360,390]){
 const ctx=await b.newContext({viewport:{width:w,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(800);
 const r=await p.evaluate(()=>{
  const ch='測試爸爸',ch2='小明';membersMap={[ch]:{memberType:'main',avatar:'🧔'},[ch2]:{memberType:'light',avatar:'🧑'}};
  globalData={characters:[ch,ch2],items:[{row:2,id:'i1',name:'瓶裝水',category:'飲水',status:{[ch]:{state:'ready',qty:'12',exp:'2027-01-01',note:'放在玄關櫃',spec:''},[ch2]:{state:'missing',qty:'',exp:'',note:''}}}]};currentChar=ch;
  contactsData=[{id:'c1',name:'鄰居',group:'core',phone:'0912000000'}];locationsData=[{id:'l1',type:'集合點',name:'公園',lat:25.03,lng:121.54}];
  switchTab('inventory');renderInventory();renderParty();renderPlanTab();renderCampTab();toggleItemExpand(2);
  const vp=document.querySelector('meta[name=viewport]').content;
  const small=[...document.querySelectorAll('input,select,textarea')].filter(e=>!['checkbox','radio','hidden','range','file','color'].includes(e.type)).map(e=>({id:e.id||e.className,fs:parseFloat(getComputedStyle(e).fontSize)})).filter(x=>x.fs<16);
  const date=document.querySelector('.exp-date-input');const db=date.getBoundingClientRect();
  return {vp,ta:getComputedStyle(document.documentElement).touchAction,small,dateFits:date.scrollWidth<=date.clientWidth+1,dateW:db.width,hs:document.documentElement.scrollWidth>window.innerWidth};});
 ok(!/maximum-scale|user-scalable/.test(r.vp)&&/width=device-width/.test(r.vp),`${w} viewport 不再擋放大：${r.vp}`);
 ok(r.ta==='manipulation',`${w} html touch-action 是 manipulation（連點兩下不放大）`);
 ok(r.small.length===0,`${w} 所有輸入框、選單至少 16px `+JSON.stringify(r.small));
 ok(r.dateFits,`${w} 到期日欄寬 ${r.dateW}px 放得下完整日期`);
 ok(!r.hs,`${w} 沒有橫向捲動`);
 // 緊急模式：畫面上的按鈕尺寸與字級，和改動前（main）完全相同（四大鍵 D-05 不受影響）
 const em=await p.evaluate(async()=>{toggleEmergencyMode(true);await new Promise(r=>setTimeout(r,500));
  const bs=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.getBoundingClientRect().height>0);
  return {on:document.body.classList.contains('emergency-mode'),sig:bs.map(b=>{const r=b.getBoundingClientRect();return (b.id||b.className)+':'+Math.round(r.width)+'x'+Math.round(r.height)+'@'+getComputedStyle(b).fontSize;}).join('|'),hs:document.documentElement.scrollWidth>window.innerWidth};});
 const fs=require('fs');const f='/mnt/project-files/tests/pinch-zoom-em-'+w+'.txt';
 if(process.env.RECORD){fs.writeFileSync(f,em.sig);console.log('recorded',f);}
 else ok(em.on&&!em.hs&&fs.existsSync(f)&&fs.readFileSync(f,'utf8')===em.sig,`${w} 緊急模式按鈕尺寸、字級和 main 相同，沒有橫向捲動`);
 ok(errs.length===0,`${w} 沒有頁面錯誤 `+errs.join('|'));
 await ctx.close();}
await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
