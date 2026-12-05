// XSS 酬載測試（② #3）：node xss-payload.js（本機 http://localhost:8765 提供 repo）
const {chromium}=require('playwright');let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const P1='<img src=x onerror="window.__xss=1">';
const P2=`'");window.__xss=2;//`;
const P3=`<svg onload=window.__xss=3>`;
(async()=>{const b=await chromium.launch();
for(const payload of [P1,P2,P3]){
 const ctx=await b.newContext({viewport:{width:390,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(800);
 const r=await p.evaluate(async(X)=>{
  const ch='成員'+X, ch2='小明';
  membersMap={[ch]:{memberType:'main',avatar:X,buddy:X,blood:X,medical:X,rallyNote:X,mobility:'assist',firstAidSkill:''},[ch2]:{memberType:'light',avatar:'🧑',buddy:'🐾'}};
  globalData={characters:[ch,ch2],items:[{row:2,id:'i1',name:'物資'+X,category:'分類'+X,status:{[ch]:{state:'ready',qty:X,exp:'2020-01-01',note:X,updatedAt:X,spec:''},[ch2]:{state:'missing',qty:'',exp:'',note:''}}}]};
  currentChar=ch;
  contactsData=[{id:'c'+X,name:'聯絡'+X,group:'core',relation:X,phone:'0912'+X,region:X,note:X}];
  locationsData=[{id:'l'+X,type:'集合點'+X,name:'地點'+X,note:X,lat:25.03,lng:121.54}];
  aedsData=[{name:'AED'+X,place:X,addr:X,lat:25.031,lng:121.541}];
  localStorage.setItem('camp_last_drill_date','2026-01-01');
  const steps=[];
  const run=(n,f)=>{try{f();steps.push(n);}catch(e){steps.push(n+'!'+e.message);}};
  run('inv',()=>renderInventory());
  run('invOverview',()=>{invSubMode='overview';renderInventory();invSubMode='character';});
  run('party',()=>renderParty());
  run('plan',()=>renderPlanTab());
  run('camp',()=>renderCampTab());
  run('map',()=>{switchTab('map');renderMapLocations();renderAedLocations();});
  run('sosAed',()=>renderSosInlineAeds());
  run('sustain',()=>renderSustainDashboard());
  run('print',()=>{ if(typeof openPrintModal==='function') openPrintModal(); });
  run('planPrint',()=>{ if(typeof openPlanPrintModal==='function') openPlanPrintModal(); });
  run('qr',()=>openFamilyQrModal());
  localStorage.setItem(STORAGE_KEYS.WEATHER,JSON.stringify({cityName:X,temp:20,humidity:50,precip:0,wind:3,code:0,timeText:X,hourlyList:[{hour:X,code:0,temp:20,pop:10}],dailyList:[{date:'2026-'+X,code:0,max:25,min:18,pop:10}]}));
  run('weather',()=>renderWeatherCache());
  await new Promise(r=>setTimeout(r,500));
  // 點按鈕：路線、刪除等不應執行注入
  const html=document.body.innerHTML;
  return {xss:window.__xss,steps,shown:html.includes('物資&lt;')||html.includes("物資'\\\"")||document.body.innerText.includes('物資'+X)};
 },payload);
 console.log(JSON.stringify(r.steps));
 ok(r.xss===undefined,`酬載 ${payload.slice(0,20)}：沒有執行（window.__xss=${r.xss}）`);
 ok(r.shown,`酬載 ${payload.slice(0,20)}：畫面照原樣顯示文字`);
 // 點路線按鈕，確認 data-act 傳到的名稱原樣
 const nm=await p.evaluate(()=>{const b=document.querySelector('#locations-list [data-act="route"]');return b?b.dataset.name:null;});
 ok(nm==='地點'+payload,'data-name 原樣保留');
 ok(errs.length===0,'沒有頁面錯誤 '+errs.join('|'));
 await ctx.close();}
await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
