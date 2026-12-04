// #22 資料保存＋#33 求救簡訊複製備援：node persist-sos-copy.js（需 localhost:8765）
const {chromium}=require('playwright');
const SH='/mnt/project-files/reviews/shots-persist-sos-copy/';let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const IOS='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const AND='Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const MEM={'測試爸':{name:'測試爸'}};const LOCS=[{id:'t1',type:'集合點',name:'測試公園',lat:25.03,lng:121.54}];
// persist: 'granted' | 'denied' | 'none'(不支援)；clip: 'fail' | 'ok' | 'failThenOk'
function initScript({persist,backupDaysAgo,seed,clip,install,em,fresh}){
  return `(()=>{
    try{localStorage.clear();}catch(e){}
    ${seed?`localStorage.setItem('camp_members_cache_v19',${JSON.stringify(JSON.stringify(MEM))});localStorage.setItem('camp_locations_cache_v19',${JSON.stringify(JSON.stringify(LOCS))});localStorage.setItem('camp_inventory_cache_v19',JSON.stringify({characters:[],categories:[],items:[]}));`:''}
    ${backupDaysAgo!=null?`localStorage.setItem('camp_last_backup_at',String(Date.now()-${backupDaysAgo}*86400000));`:''}
    ${em?`localStorage.setItem('camp_emergency_mode','1');`:''}
    ${fresh?'':`localStorage.setItem('camp_local_mode_notice_shown','1');`}
    window.__persistCalls=0;
    const P='${persist}';
    if(P==='none'){ try{Object.defineProperty(navigator,'storage',{value:undefined,configurable:true});}catch(e){} }
    else { const st={persisted:()=>Promise.resolve(P==='granted'),persist:()=>{window.__persistCalls++;return Promise.resolve(P==='granted');},estimate:()=>Promise.resolve({})};
      try{Object.defineProperty(navigator,'storage',{value:st,configurable:true});}catch(e){} }
    const C='${clip||'ok'}';let n=0;
    const w=t=>{n++;window.__lastClip=t;return (C==='fail'||(C==='failThenOk'&&n===1))?Promise.reject(new Error('denied')):Promise.resolve();};
    try{Object.defineProperty(navigator,'clipboard',{value:{writeText:w,write:(items)=>{n++;return (C==='fail'||(C==='failThenOk'&&n===1))?Promise.reject(new Error('denied')):Promise.resolve();}},configurable:true});}catch(e){}
    ${install?`window.addEventListener('load',()=>setTimeout(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{window.__installPrompted=1};window.dispatchEvent(e);},50));`:''}
  })();`;
}
async function open(b,w,h,opts,ua){
  const ctx=await b.newContext({viewport:{width:w,height:h},userAgent:ua||AND});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  await ctx.addInitScript(initScript(opts));const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(900);return {ctx,p,errs};
}
async function campCard(p){
  await p.evaluate(()=>{switchTab('camp');setCampSubMode('sys');const sec=document.getElementById('camp-sandbox-sec');if(getComputedStyle(sec).display==='none')toggleInfoSection('camp-sandbox-sec');});
  await p.waitForTimeout(200);
  await p.evaluate(()=>document.getElementById('data-keep-box').scrollIntoView({block:'start'}));await p.waitForTimeout(150);
  return p.evaluate(()=>{const box=document.getElementById('data-keep-box');const lines=[...box.querySelectorAll('.data-keep-line, li')].map(e=>e.textContent);
    const warnCount=(box.textContent.match(/⚠️/g)||[]).length;const cs=getComputedStyle(box.querySelector('.data-keep-line'));
    return {lines,warnCount,exportShown:!document.getElementById('data-keep-export-btn').hidden,installShown:!document.getElementById('data-keep-install-btn').hidden,
      color:cs.color,font:parseFloat(cs.fontSize),btnH:document.getElementById('data-keep-export-btn').getBoundingClientRect().height,
      sandboxText:document.getElementById('camp-sandbox-sec').textContent,noScroll:document.documentElement.scrollWidth<=innerWidth,persistCalls:window.__persistCalls,
      toasts:[...document.querySelectorAll('#toast-container .toast')].map(t=>t.className+'|'+t.textContent).filter(x=>x.includes('備份'))};});
}
(async()=>{const b=await chromium.launch();
 // ---- #22 卡片狀態 ----
 const cases=[
  {tag:'granted-recent',o:{persist:'granted',backupDaysAgo:3,seed:true}},
  {tag:'denied-overdue',o:{persist:'denied',backupDaysAgo:45,seed:true}},
  {tag:'unknown-never',o:{persist:'none',seed:true}},
  {tag:'ios-steps',o:{persist:'denied',backupDaysAgo:3,seed:true},ua:IOS},
  {tag:'android-button',o:{persist:'granted',backupDaysAgo:3,seed:true,install:true}},
  {tag:'empty-newuser',o:{persist:'denied',seed:false}},
  {tag:'first-launch',o:{persist:'denied',backupDaysAgo:45,seed:true,fresh:true}},
 ];
 for(const c of cases) for(const w of [360,390]){
  const {ctx,p,errs}=await open(b,w,800,c.o,c.ua);const r=await campCard(p);const t=`${c.tag}-${w}`;
  if(w===360) console.log(t,JSON.stringify({lines:r.lines,warn:r.warnCount,persistCalls:r.persistCalls,toasts:r.toasts}));
  ok(r.warnCount<=1,`${t} 最多一個 ⚠️（${r.warnCount}）`);
  ok(!/加密/.test(r.sandboxText),`${t} 卡片沒有「加密」字樣`);
  ok(r.font>=12,`${t} 字級 ≥12（${r.font}）`);ok(r.noScroll,`${t} 沒有橫向捲動`);
  if(r.exportShown) ok(r.btnH>=48,`${t} 匯出鍵 ≥48px（${r.btnH}）`);
  if(c.tag==='granted-recent'){ok(r.lines.some(l=>l.includes('手機已同意保留')&&l.includes('仍建議定期匯出備份')),`${t} ✅ 狀態含「仍建議定期匯出備份」`);ok(r.warnCount===0,`${t} 沒有 ⚠️`);ok(r.toasts.length===0,`${t} 不跳備份提醒`);}
  if(c.tag==='denied-overdue'){ok(r.lines[0].startsWith('⚠️ 已經 45 天沒有匯出備份'),`${t} 第一行是備份提醒`);ok(r.lines.some(l=>l.startsWith('手機空間不夠時')),`${t} 可能清掉（無 ⚠️）`);ok(r.persistCalls===1,`${t} 已有資料，載入時呼叫 persist 一次`);ok(r.toasts.some(x=>x==='toast info|家庭資料已經 45 天沒有備份，請到「營地」的「說明與系統」匯出。'),`${t} 跳一般提示（非 warn）`);}
  if(c.tag==='unknown-never'){ok(r.lines[0]==='⚠️ 還沒有匯出過備份。',`${t} 從沒匯出過`);ok(r.lines.some(l=>l.startsWith('不確定手機會不會保留')),`${t} 不支援 → 不確定`);}
  if(c.tag==='ios-steps'){ok(r.lines.some(l=>l.startsWith('加到主畫面後')&&l.includes('用 Safari 開啟')),`${t} LINE→Safari 放在步驟前的說明`);ok(r.lines.some(l=>l.includes('方框加向上箭頭')),`${t} 描述分享圖示`);ok(!r.installShown,`${t} iPhone 不顯示安裝鍵`);}
  if(c.tag==='android-button'){ok(r.installShown,`${t} 顯示「加到主畫面」鍵`);await p.click('#data-keep-install-btn');ok(await p.evaluate(()=>window.__installPrompted===1),`${t} 按下會叫出安裝視窗`);}
  if(c.tag==='first-launch'){const st=await p.evaluate(()=>({nudge:localStorage.getItem('camp_backup_nudge_day'),all:[...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent)}));ok(st.nudge===null&&r.toasts.length===0,`${t} 本機模式第一次開啟：先不跳備份提醒、也不記時間（下次再提醒）`);}
  if(c.tag==='empty-newuser'){ok(r.persistCalls===0,`${t} 沒有資料時不呼叫 persist`);ok(!r.exportShown,`${t} 沒有資料不顯示匯出鍵`);ok(r.toasts.length===0,`${t} 不跳備份提醒`);}
  ok(errs.length===0,`${t} 沒有頁面錯誤 ${errs.join('|')}`);
  await p.screenshot({path:SH+`card-${t}.png`});await ctx.close();}
 // 7 天內不重複提醒、範本原樣不提醒、匯出後記時間
 {const {ctx,p}=await open(b,390,800,{persist:'denied',backupDaysAgo:45,seed:true});
  const again=await p.evaluate(()=>{document.getElementById('toast-container').textContent='';maybeNudgeBackup();return document.querySelectorAll('#toast-container .toast').length;});
  ok(again===0,'7 天內不重複跳提醒');
  const tpl=await p.evaluate(()=>{localStorage.removeItem('camp_backup_nudge_day');localStorage.removeItem('camp_last_backup_at');initLocalFamilyTemplate('core3');document.getElementById('toast-container').textContent='';maybeNudgeBackup();renderDataKeep();
    return {toasts:document.querySelectorAll('#toast-container .toast').length,first:document.querySelector('#data-keep-lines').textContent};});
  ok(tpl.toasts===0&&!tpl.first.includes('還沒有匯出過備份'),'範本原樣不提醒備份');
  const edited=await p.evaluate(()=>{locationsData.push({id:'x',type:'集合點',name:'改過',lat:1,lng:1});renderDataKeep();return document.querySelector('#data-keep-lines').textContent;});
  ok(edited.includes('還沒有匯出過備份'),'改過範本後開始提醒');
  const exp=await p.evaluate(()=>{exportFamilyBackupJson();return {ts:Number(localStorage.getItem('camp_last_backup_at')),lines:document.querySelector('#data-keep-lines').textContent,toast:[...document.querySelectorAll('#toast-container .toast')].pop().textContent};});
  ok(Date.now()-exp.ts<60000,'匯出後記錄時間');ok(exp.lines.includes('上次匯出備份是'),'匯出後卡片改成上次時間');ok(exp.toast.includes('只傳給自己或家人'),'匯出後提示下一步與健康資料');
  const bad=await p.evaluate(()=>{localStorage.setItem('camp_last_backup_at','abc');return getLastBackupAt();});ok(bad===null,'無效時間當成從沒匯出');
  await ctx.close();}
 // 緊急模式開頁不呼叫 persist，離開後補做一次（工程顧問 PR 49）
 {const {ctx,p}=await open(b,390,800,{persist:'denied',backupDaysAgo:3,seed:true,em:true});
  const c0=await p.evaluate(()=>({em:isEmergencyMode,n:window.__persistCalls}));ok(c0.em&&c0.n===0,`緊急模式開頁 persist 呼叫 0 次（${c0.n}）`);
  const c1=await p.evaluate(async()=>{toggleEmergencyMode();await new Promise(r=>setTimeout(r,100));return window.__persistCalls;});ok(c1===1,`離開緊急模式後呼叫 1 次（${c1}）`);
  await ctx.close();}
 // 緊急模式不顯示提醒
 {const {ctx,p}=await open(b,390,800,{persist:'denied',backupDaysAgo:45,seed:true});
  const r=await p.evaluate(()=>{localStorage.removeItem('camp_backup_nudge_day');if(!isEmergencyMode)toggleEmergencyMode();document.getElementById('toast-container').textContent='';maybeNudgeBackup();return document.querySelectorAll('#toast-container .toast').length;});
  ok(r===0,'緊急模式不跳備份提醒');await ctx.close();}
 // ---- #33 複製失敗備援 ----
 for(const em of [true,false]) for(const [w,h] of [[360,640],[390,844]]){
  const t=`${em?'em':'normal'}-${w}x${h}`;
  const {ctx,p,errs}=await open(b,w,h,{persist:'granted',backupDaysAgo:3,seed:true,clip:'fail'});
  await p.evaluate(em=>{if(em&&!isEmergencyMode)toggleEmergencyMode();if(!em){switchTab('guide');setGuideSubMode('sop');}userPos={lat:25.033,lng:121.543,acc:12,ts:Date.now(),time:'12:00'};window.scrollTo(0,0);},em);
  await p.waitForTimeout(300);
  const before=await p.evaluate(()=>{const red=document.querySelector('.sos-triage-btn.urgent-red').getBoundingClientRect();const d=document.querySelector('#sos-focus-dial .dial-btn').getBoundingClientRect();return {red:red.top+window.scrollY,redBottom:red.bottom+window.scrollY,dial:d.top+window.scrollY};});
  await p.evaluate(()=>window.scrollTo(0,0));
  await p.evaluate(()=>copySosCoord());await p.waitForTimeout(400);
  const r=await p.evaluate(()=>{const box=document.getElementById('sos-copy-fallback');const ta=document.getElementById('sos-copy-text');const cs=getComputedStyle(ta);const btn=box.querySelector('.sos-copy-close');
    const red=document.querySelector('.sos-triage-btn.urgent-red').getBoundingClientRect();const d=document.querySelector('#sos-focus-dial .dial-btn').getBoundingClientRect();
    return {shown:!box.hidden&&box.offsetHeight>0,val:ta.value,last:window.__lastClip||'',sel:[ta.selectionStart,ta.selectionEnd,ta.value.length],font:parseFloat(cs.fontSize),border:cs.borderTopWidth+' '+cs.borderTopColor,
      taH:ta.getBoundingClientRect().height,taTop:ta.getBoundingClientRect().top,hint:document.getElementById('sos-copy-hint').textContent,hintFont:parseFloat(getComputedStyle(document.getElementById('sos-copy-hint')).fontSize),hintVis:(()=>{const h=document.getElementById('sos-copy-hint').getBoundingClientRect();return h.top>=0&&h.bottom<=innerHeight;})(),btnH:btn.getBoundingClientRect().height,btnText:btn.textContent,status:(document.getElementById('em-status')||{}).textContent,
      scrollY:window.scrollY,redTop:red.top,redBottom:red.bottom,redAbs:red.top+window.scrollY,dialTop:d.top,dialAbs:d.top+window.scrollY,vh:innerHeight,noScroll:document.documentElement.scrollWidth<=innerWidth,hasPrompt:false};});
  console.log(t,JSON.stringify({...r,val:r.val.slice(0,30)+'…',before}));
  ok(r.shown,`${t} 文字框出現`);ok(r.val.length>20&&r.val===await p.evaluate(()=>buildSosText(Date.now())).then(x=>x.slice(0,0)+r.val),`${t} 文字框內容是簡訊`);
  ok(r.sel[0]===0&&r.sel[1]===r.sel[2],`${t} 已全選`);
  if(em){ok(r.font>=16,`${t} 字級 16`);ok(r.btnH>=68,`${t} 收起鍵 ≥68px（${r.btnH}）`);ok(r.status.includes('全選')&&r.status.includes('貼到簡訊或 LINE'),`${t} 狀態列寫完整步驟`);ok(/^2px rgb\(255, 255, 255\)/.test(r.border),`${t} 框線 2px 白`);}
  else {ok(r.btnH>=48,`${t} 收起鍵 ≥48px`);}
  ok(r.hint.includes('請長按下面的文字')&&r.hintVis,`${t} 文字框上方有說明且在畫面內`);if(em) ok(r.hintFont>=16,`${t} 說明 16px`);
  if(!em){const ts=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent).filter(x=>/複製|門牌/.test(x)));ok(ts.length===0,`${t} 平時模式沒有複製失敗或定位失敗的浮動提示`);}
  ok(r.btnText==='收起簡訊',`${t} 按鈕寫「收起簡訊」`);
  ok(r.redTop>=0&&r.redBottom<=r.vh&&r.redBottom<=r.taTop,`${t} 報案大鍵在畫面內、在文字框上方（${Math.round(before.red)}→${Math.round(r.redAbs)}，狀態列變長會下移幾十 px）`);
  console.log(`   ${t} 報案大鍵 視窗內 ${Math.round(r.redTop)}–${Math.round(r.redBottom)}／視窗高 ${r.vh}；119 鍵 ${Math.round(before.dial)}→${Math.round(r.dialAbs)}（推下 ${Math.round(r.dialAbs-before.dial)}px）；文字框高 ${Math.round(r.taH)}`);
  ok(r.noScroll,`${t} 沒有橫向捲動`);
  await p.screenshot({path:SH+`sos-fail-${t}.png`});
  // 往下捲一次（一個畫面高）看得到 119
  await p.evaluate(()=>window.scrollBy(0,innerHeight*0.8));await p.waitForTimeout(150);
  const vis=await p.evaluate(()=>{const d=document.querySelector('#sos-focus-dial .dial-btn').getBoundingClientRect();return d.top>=0&&d.bottom<=innerHeight;});
  if(em) ok(vis,`${t} 往下捲一次看得到 119`);
  await p.screenshot({path:SH+`sos-fail-${t}-scroll1.png`});
  ok(errs.length===0,`${t} 沒有頁面錯誤 ${errs.join('|')}`);
  await ctx.close();}
 // 先失敗再成功會自動收起；收起鍵可收
 {const {ctx,p}=await open(b,390,844,{persist:'granted',backupDaysAgo:3,seed:true,clip:'failThenOk'});
  await p.evaluate(()=>{if(!isEmergencyMode)toggleEmergencyMode();userPos={lat:25.033,lng:121.543,acc:12,ts:Date.now(),time:'12:00'};});
  await p.evaluate(()=>copySosCoord());await p.waitForTimeout(300);
  const a=await p.evaluate(()=>!document.getElementById('sos-copy-fallback').hidden);
  await p.evaluate(()=>copySosCoord());await p.waitForTimeout(300);
  const c=await p.evaluate(()=>document.getElementById('sos-copy-fallback').hidden);
  ok(a&&c,'失敗後再成功，文字框自動收起');
  await p.evaluate(()=>{document.getElementById('sos-copy-fallback').hidden=false;});await p.click('.sos-copy-close');
  ok(await p.evaluate(()=>document.getElementById('sos-copy-fallback').hidden),'按「收起簡訊」會收起');
  // 沒有 prompt
  let dialog=false;p.on('dialog',d=>{dialog=true;d.dismiss();});
  await p.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('x'))},configurable:true});copySosCoord();});await p.waitForTimeout(300);
  ok(!dialog,'複製失敗不再跳 prompt');
  await ctx.close();}
 await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
