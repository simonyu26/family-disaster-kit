// 工項 43 止血帶超過 2 小時提醒：node tourniquet-2h.js（需 localhost:8765）
const {chromium}=require('playwright');const fs=require('fs');
const SH='/mnt/project-files/reviews/shots-tourniquet-2h/';fs.mkdirSync(SH,{recursive:true});let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const MSG='⚠️ 已超過 2 小時：請盡快送醫，並告訴救護人員止血帶綁了多久。沒受過訓練的人不要自己鬆開。';
(async()=>{const b=await chromium.launch();
 for(const [w,em] of [[360,true],[390,true],[360,false]]){
  const ctx=await b.newContext({viewport:{width:w,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  if(em) await ctx.addInitScript(()=>{try{if(!sessionStorage.getItem('__init')){localStorage.setItem('camp_emergency_mode','1');sessionStorage.setItem('__init','1');}}catch(e){}});
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.clock.install({time:new Date('2026-11-21T10:00:00+08:00')});
  const go=async()=>{await p.goto('http://localhost:8765/index.html');await p.waitForFunction(()=>{try{return typeof currentGuideSubMode!=='undefined'}catch(e){return false}});await p.waitForTimeout(300);await p.evaluate(()=>{switchTab('guide');setGuideSubMode('sop');});};
  const st=()=>p.evaluate(()=>({disp:document.getElementById('tq-display').innerText,meta:document.getElementById('tq-meta').textContent,metaFont:parseFloat(getComputedStyle(document.getElementById('tq-meta')).fontSize),
    status:(document.getElementById('em-status')||{}).textContent||'',toasts:[...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent),
    notified:localStorage.getItem('camp_tq_over2h_notified'),noScroll:document.documentElement.scrollWidth<=innerWidth,em:isEmergencyMode}));
  const tag=`${em?'em':'normal'}-${w}`;
  await go();await p.evaluate(()=>toggleTourniquetTimer());
  await p.clock.fastForward(119*60000);await p.evaluate(()=>updateTourniquetUI());let r=await st();
  ok(r.meta.startsWith('綁超過 2 小時，肢體受傷的風險會升高')&&!r.notified,`${tag} 119 分鐘：平時說明、還沒提醒`);
  await p.clock.fastForward(2*60000);await p.evaluate(()=>updateTourniquetUI());r=await st();
  ok(r.meta===MSG,`${tag} 121 分鐘：顯示警示`);ok(!r.disp.includes('⚠️'),`${tag} 計時那行不重複警示`);
  if(em){ok(r.status===MSG,`${tag} 緊急模式狀態列提醒一次`);ok(r.metaFont>=16,`${tag} 警示 16px（${r.metaFont}）`);}
  else ok(r.toasts.some(t=>t.startsWith(MSG)),`${tag} 平時模式用點一下才關的提示`);
  ok(r.noScroll,`${tag} 沒有橫向捲動`);
  await p.evaluate(()=>document.getElementById('tq-meta').scrollIntoView({block:'center'}));await p.screenshot({path:SH+`over2h-${tag}.png`});
  // 重開頁不重複提醒
  await go();r=await st();ok(r.meta===MSG&&r.status!==MSG&&!r.toasts.some(t=>t.startsWith(MSG)),`${tag} 重開頁：仍顯示警示、不重複提醒`);
  // 重置確認 5 秒過後回到警示
  await p.evaluate(()=>resetTourniquetTimer());r=await st();ok(r.meta.includes('5 秒內再按一次'),`${tag} 重置第一次按：顯示確認`);
  await p.clock.fastForward(5200);r=await st();ok(r.meta===MSG,`${tag} 5 秒後回到警示`);
  // 重置後重新計時，超過 2 小時會再提醒
  await p.evaluate(()=>{resetTourniquetTimer();resetTourniquetTimer();});r=await st();ok(!r.notified,`${tag} 重置後清掉已提醒紀錄`);
  await p.evaluate(()=>{setEmStatus&&setEmStatus('');document.getElementById('toast-container').textContent='';toggleTourniquetTimer();});
  await p.clock.fastForward(121*60000);await p.evaluate(()=>updateTourniquetUI());r=await st();
  ok(em?r.status===MSG:r.toasts.some(t=>t.startsWith(MSG)),`${tag} 重新計時超過 2 小時再提醒一次`);
  // 補提醒：關頁時還沒到，重開時已超過
  await p.evaluate(()=>{resetTourniquetTimer();resetTourniquetTimer();toggleTourniquetTimer();});
  await p.clock.fastForward(60*60000);await p.goto('about:blank');await p.clock.fastForward(61*60000);await go();r=await st();
  ok(em?r.status===MSG:r.toasts.some(t=>t.startsWith(MSG)),`${tag} 重開頁時已超過但沒提醒過 → 補提醒`);
  ok(errs.length===0,`${tag} 沒有頁面錯誤 ${errs.join('|')}`);await ctx.close();}
 // 說明卡
 const ctx=await b.newContext({viewport:{width:360,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());const p=await ctx.newPage();
 await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(700);
 const src=await (await p.request.get('http://localhost:8765/index.html')).text(); // 讀伺服器上的檔案（災防顧問）
 ok(!/壞死|120 分鐘/.test(src),'原始碼沒有「壞死」「120 分鐘」');
 const card=await p.evaluate(()=>TERM_HELP_DICT.tq.title+'|'+TERM_HELP_DICT.tq.body);
 ok(card.includes('2 小時')&&card.includes('出處：TCCC')&&card.includes('Holcomb')&&card.includes('審閱日期：2026-11-21'),'說明卡看得到出處與審閱日期');
 await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
