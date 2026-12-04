const {chromium}=require('playwright');
const PORT=process.argv[2]||'8765';
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const MEM={'測試爸':{name:'測試爸',memberType:'main',avatar:'🧔',blood:'O',medical:'無'},'小明':{name:'小明',memberType:'light',avatar:'🧑'}};
(async()=>{
 const b=await chromium.launch();
 for(const [w,h] of [[360,640],[360,800],[390,844]]){
  const ctx=await b.newContext({viewport:{width:w,height:h}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  await ctx.addInitScript(`try{localStorage.clear();localStorage.setItem('camp_local_mode_notice_shown','1');localStorage.setItem('camp_last_backup_at',String(Date.now()));localStorage.setItem('camp_members_cache_v19',${JSON.stringify(JSON.stringify(MEM))});}catch(e){}`);
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(`http://localhost:${PORT}/index.html`);await p.waitForTimeout(1000);
  const hf=await p.evaluate(()=>getComputedStyle(document.documentElement).fontSize);
  await p.evaluate(()=>{switchTab('guide');setGuideSubMode('live');});await p.waitForTimeout(300);
  const now=new Date().toISOString();const old=new Date(Date.now()-3600e3*2).toISOString();
  const cases={
   local:`localStorage.removeItem(STORAGE_KEYS.GAS_URL);DEFAULT_GAS_URL_OVERRIDE=1;`,
  };
  const states=[
   ['local(未連雲端)',null,{fetchedAt:'',lastAttemptOk:null,anomaly:false},[]],
   ['stale(過期)','x',{fetchedAt:old,lastAttemptOk:true,anomaly:false},[]],
   ['empty(無回傳)','x',{fetchedAt:old,lastAttemptOk:true,anomaly:true},[]],
   ['truncated(截斷)','x',{fetchedAt:now,lastAttemptOk:true,anomaly:false,truncated:true,limit:30},[]],
   ['clear(沒有示警)','x',{fetchedAt:now,lastAttemptOk:true,anomaly:false,truncated:false},[]],
   ['alerts 過期(有示警)','x',{fetchedAt:old,lastAttemptOk:true,anomaly:false},[{title:'大雷雨特報：臺北市、新北市山區有局部大雨或豪雨發生的機率',summary:'測試摘要'.repeat(30),author:'中央氣象署',updated:new Date(Date.now()-600e3).toISOString()}]],
  ];
  for(const city of ['臺北市','南投縣']){
  for(const [name,gas,meta,alerts] of states){
   const r=await p.evaluate(({gas,meta,alerts,city})=>{
     if(gas)localStorage.setItem(STORAGE_KEYS.GAS_URL,'https://script.google.com/macros/s/TEST/exec');else localStorage.removeItem(STORAGE_KEYS.GAS_URL);
     alertsMeta=meta;alertsCache=alerts;alertsLoading=false;selectedAlertCity=city;
     renderNcdrAlerts();
     const box=document.getElementById('ncdr-alerts-box');
     const lines=e=>{const rg=document.createRange();rg.selectNodeContents(e);return new Set([...rg.getClientRects()].filter(r=>r.width>1).map(r=>Math.round(r.top/4))).size;};
     const pill=box.querySelector('.alert-pill');
     const bb=box.getBoundingClientRect();
     const over=[...box.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>bb.right+1||r.left<bb.left-1);}).map(e=>e.className);
     const title=box.querySelector('.alert-state-title');
     return {sw:document.documentElement.scrollWidth,pillText:pill&&pill.textContent,pillLines:pill?lines(pill):0,pillFs:pill?getComputedStyle(pill).fontSize:'',
       titleFs:title?getComputedStyle(title).fontSize:'',titleLines:title?lines(title):0,boxW:Math.round(bb.width),over,
       hasUnknownPill:!!box.querySelector('.alert-pill-unknown'),gasGet:!!getGasUrl()};
   },{gas,meta,alerts,city});
   const tag=`${w}x${h} ${city} ${name}`;
   ok(r.sw<=w,`${tag} 沒有橫向捲動（${r.sw}）`);
   ok(r.pillLines===1,`${tag} 狀態膠囊「${r.pillText}」一行（${r.pillLines} 行，${r.pillFs}）`);
   ok(r.over.length===0,`${tag} 內容沒有超出示警框`+(r.over.length?JSON.stringify(r.over.slice(0,5)):''));
   if(r.titleFs)console.log(`     標題 ${r.titleFs}，${r.titleLines} 行，框寬 ${r.boxW}`);
  }}
  // 平安卡
  await p.evaluate(()=>openFamilyQrModal());await p.waitForTimeout(500);
  const q=await p.evaluate(()=>{const m=document.getElementById('qr-modal');const c=m.querySelector('.modal-content,.modal-box,.modal')||m.firstElementChild;const cb=c.getBoundingClientRect();
    const over=[...c.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>cb.right+1||r.left<cb.left-1);}).map(e=>e.id||e.className);
    const btn=[...m.querySelectorAll('button')].map(x=>{const r=x.getBoundingClientRect();return [x.textContent.trim(),Math.round(r.bottom),Math.round(r.height)];});
    return {open:m.classList.contains('open'),sw:document.documentElement.scrollWidth,msw:m.scrollWidth,mcw:m.clientWidth,cw:Math.round(cb.width),cl:Math.round(cb.left),cr:Math.round(cb.right),over,failed:m.classList.contains('qr-failed'),btn,csh:c.scrollHeight,cch:c.clientHeight};});
  ok(q.open,`${w}x${h} 平安卡視窗打開（QR ${q.failed?'畫不出來，顯示文字摘要':'畫出來'}）`);
  ok(q.sw<=w&&q.msw<=q.mcw,`${w}x${h} 平安卡沒有橫向捲動（頁 ${q.sw}，視窗 ${q.msw}/${q.mcw}）`);
  ok(q.cl>=0&&q.cr<=w,`${w}x${h} 平安卡框在畫面內（${q.cl}～${q.cr}）`);
  ok(q.over.length===0,`${w}x${h} 平安卡內容沒有超出框`+(q.over.length?JSON.stringify(q.over):''));
  console.log(`     按鈕 ${JSON.stringify(q.btn)}，框內高 ${q.csh}/${q.cch}`);
  await p.screenshot({path:`/tmp/claude-0/-home-user/02ee8725-e037-5170-9ccb-9d2b24e3e0ad/scratchpad/qr-${PORT}-${w}x${h}.png`});
  ok(errs.length===0,`${w}x${h} 沒有頁面錯誤 ${errs.join('|')}`);
  await ctx.close();
 }
 await b.close();console.log(fail?`共 ${fail} 項失敗`:'全部通過');process.exit(fail?1:0);
})();
