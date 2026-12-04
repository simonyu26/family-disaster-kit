// 移除已停用的 1991 報平安：node remove-1991.js（需 localhost:8765）
const {chromium}=require('playwright');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const SH='/mnt/project-files/reviews/shots-remove-1991/';require('fs').mkdirSync(SH,{recursive:true});
(async()=>{
  const b=await chromium.launch();
  for(const [w,h] of [[360,800],[390,844]]){
    // 平時模式：失聯匯合區塊
    let ctx=await b.newContext({viewport:{width:w,height:h}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
    await ctx.addInitScript(`try{localStorage.clear();localStorage.setItem('camp_local_mode_notice_shown','1');localStorage.setItem('camp_reunify_plan_v22',JSON.stringify({phone1991:'0200000000',h1:'舊的一小時'}));}catch(e){}`);
    let p=await ctx.newPage();let errs=[];p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(900);
    const r=await p.evaluate(()=>{
      switchTab('guide');setGuideSubMode('plan');
      const sec=document.getElementById('plan-reunify-sec');if(sec&&getComputedStyle(sec).display==='none'&&typeof togglePlanSec==='function')togglePlanSec('plan-reunify-sec');
      sec.style.display='block';
      const tips=document.querySelector('.reunify-tips');
      const smallest=[...tips.querySelectorAll('*')].map(e=>parseFloat(getComputedStyle(e).fontSize)).reduce((a,b)=>Math.min(a,b),99);
      return {tel1991:document.querySelectorAll('a[href="tel:1991"]').length,input:!!document.getElementById('reunify-1991'),
        tips:tips?tips.innerText:'',smallest,h1:document.getElementById('reunify-h1').value,
        ph:document.getElementById('reunify-h1').placeholder,
        tl:JSON.stringify(TIMELINE_DATA).includes('1991'),
        sw:document.documentElement.scrollWidth};});
    ok(r.tel1991===0,`${w} 整頁沒有 tel:1991 連結`);
    ok(!r.input,`${w} 1991 約定號碼輸入框已移除`);
    ok(/電話打不通時，怎麼報平安/.test(r.tips)&&/中繼聯絡人/.test(r.tips)&&/親友協尋/.test(r.tips)&&/確認外面安全時，再照計畫到約定的集合點會合/.test(r.tips),`${w} 失聯匯合區塊顯示四點報平安做法`);
    ok(/2022 年 12 月 31 日停止服務，請不要再撥 1991/.test(r.tips)&&/審閱日期：2026-11-24/.test(r.tips),`${w} 有停止服務提醒、出處與審閱日期（D-03）`);
    ok(r.smallest>=13,`${w} 說明字級 ≥13px（最小 ${r.smallest}px）`);
    ok(!/1991/.test(r.ph),`${w} 0～1 小時範例不再提 1991：${r.ph}`);
    ok(!r.tl,`${w} 時間軸不再提 1991`);
    ok(r.h1==='舊的一小時',`${w} 舊的失聯匯合計畫照常載入`);
    ok(r.sw<=w,`${w} 沒有橫向捲動（${r.sw}）`);
    await p.evaluate(()=>document.querySelector('.reunify-tips').scrollIntoView());await p.screenshot({path:SH+`reunify-${w}.png`});
    // 改 h1 存檔後，舊的 phone1991 仍保留（工程顧問）
    const kept=await p.evaluate(()=>{const i=document.getElementById('reunify-h1');i.value='新的一小時';saveReunifyPlan();return JSON.parse(localStorage.getItem('camp_reunify_plan_v22'));});
    ok(kept.phone1991==='0200000000'&&kept.h1==='新的一小時',`${w} 改 h1 存檔後舊的約定號碼仍保留：${JSON.stringify(kept)}`);
    const helpTxt=await p.evaluate(()=>[...document.querySelectorAll('button')].map(b=>b.textContent).join('|'));
    ok(!/1991/.test(helpTxt),`${w} 沒有「1991 報平安怎麼用」按鈕`);
    ok(errs.length===0,`${w} 平時模式沒有頁面錯誤`+(errs.length?'：'+errs.join(';'):''));
    await ctx.close();
    // 緊急模式首頁
    ctx=await b.newContext({viewport:{width:w,height:h}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
    await ctx.addInitScript(`try{localStorage.clear();localStorage.setItem('camp_emergency_mode','1');localStorage.setItem('camp_local_mode_notice_shown','1');}catch(e){}`);
    p=await ctx.newPage();errs=[];p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(900);
    const e=await p.evaluate(()=>{const g=s=>document.querySelector(s).getBoundingClientRect();const grid=g('#sos-focus-dial .dial-grid');const b112=g('#sos-focus-dial a[href="tel:112"]');
      return {txt:document.querySelector('.sos-triage-4grid').innerText,dials:[...document.querySelectorAll('#sos-focus-dial .dial-btn')].map(a=>a.getAttribute('href')),full:Math.abs(b112.width-grid.width)<2,h112:Math.round(b112.height),b119:Math.round(g('#sos-focus-dial a[href="tel:119"]').bottom)};});
    ok(!/1991/.test(e.txt),`${w} 緊急四大卡沒有 1991`);
    ok(JSON.stringify(e.dials)===JSON.stringify(['tel:119','tel:110','tel:112']),`${w} 直撥面板只剩 119、110、112：${e.dials}`);
    ok(e.full&&e.h112>=68,`${w} 112 改成整排、高 ${e.h112}px`);
    ok(e.b119<=h,`${w}x${h} 119 直撥鍵在首屏內（底部 ${e.b119}px）`);
    ok(errs.length===0,`${w} 緊急模式沒有頁面錯誤`+(errs.length?'：'+errs.join(';'):''));
    await p.screenshot({path:SH+`em-home-${w}.png`});
    await ctx.close();
  }
  // 舊震災第 6 步（撥 1991）的勾選清掉一次，其他勾選保留；清過後再勾不會被清
  {const ctx=await b.newContext({viewport:{width:360,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
   await ctx.addInitScript(`try{if(!sessionStorage.getItem('seeded')){localStorage.clear();localStorage.setItem('camp_local_mode_notice_shown','1');localStorage.setItem('camp_timeline_checks',JSON.stringify({eq:{0:true,5:true},ev:{4:true}}));sessionStorage.setItem('seeded','1');}}catch(e){}`);
   const p=await ctx.newPage();await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(800);
   let t=JSON.parse(await p.evaluate(()=>localStorage.getItem('camp_timeline_checks')));
   ok(t.eq&&t.eq[0]===true&&!t.eq[5]&&t.ev[4]===true,`舊第 6 步勾選已清掉，其他保留：${JSON.stringify(t)}`);
   await p.evaluate(()=>{currentTlKey='eq';toggleTimelineStep(5);});await p.reload();await p.waitForTimeout(800);
   t=JSON.parse(await p.evaluate(()=>localStorage.getItem('camp_timeline_checks')));
   ok(t.eq[5]===true,`清過一次後，新勾的第 6 步不會再被清：${JSON.stringify(t)}`);
   await ctx.close();}
  await b.close();console.log(fail?`${fail} 項失敗`:'全部通過');process.exit(fail?1:0);
})();
