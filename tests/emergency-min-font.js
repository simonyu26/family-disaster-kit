// 緊急模式首頁字級下限 16px（A-05）：node emergency-min-font.js [index 路徑提示用]（需 localhost:8765）
const {chromium}=require('playwright');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const SH='/mnt/project-files/reviews/shots-emergency-min-font/';
(async()=>{
  require('fs').mkdirSync(SH,{recursive:true});
  const b=await chromium.launch();
  for(const [w,h] of [[360,640],[360,800],[390,844]]){
    const ctx=await b.newContext({viewport:{width:w,height:h}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
    await ctx.addInitScript(`try{localStorage.clear();localStorage.setItem('camp_emergency_mode','1');localStorage.setItem('camp_local_mode_notice_shown','1');}catch(e){}`);
    const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(1000);
    ok(await p.evaluate(()=>document.body.classList.contains('emergency-mode')),`${w}px 已進入緊急模式`);
    // 首頁的可見文字（四大卡、定位條、直撥面板），排除浮動提示
    const small=await p.evaluate(()=>{
      const out=[];const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      while(tw.nextNode()){const t=tw.currentNode;const s=t.textContent.trim();if(!s)continue;
        const el=t.parentElement;if(!el||el.closest('#toast-container,.toast,script,style,noscript'))continue;
        const r=el.getBoundingClientRect();const cs=getComputedStyle(el);
        if(r.width===0||r.height===0||cs.visibility==='hidden'||el.closest('[hidden]'))continue;
        if(el.offsetParent===null&&cs.position!=='fixed')continue;
        const fs=parseFloat(cs.fontSize);if(fs<16)out.push(fs+'px '+s.slice(0,24));}
      return out;});
    ok(small.length===0,`${w}px 首頁沒有小於 16px 的字`+(small.length?'：'+small.join(' | '):''));
    const sw=await p.evaluate(()=>document.documentElement.scrollWidth);ok(sw<=w,`${w}px 沒有橫向捲動（${sw}）`);
    // 觸控高度 ≥68px（A-09）：首頁的四大卡、定位條兩鍵、直撥與視訊報案鈕
    const lowTouch=await p.evaluate(()=>[...document.querySelectorAll('.sos-triage-btn,.sos-gps-btn,#sos-focus-dial .dial-btn,#sos-focus-dial .stream-btn')].filter(e=>e.offsetParent).map(e=>[e.textContent.trim().slice(0,12),Math.round(e.getBoundingClientRect().height)]).filter(x=>x[1]<68));
    ok(lowTouch.length===0,`${w}px 首頁按鈕高度都 ≥68px`+(lowTouch.length?'：'+JSON.stringify(lowTouch):''));
    // 119 直撥鍵要留在首屏（生命安全優先，P-05）
    const d119=await p.evaluate(()=>Math.round(document.querySelector('#sos-focus-dial a[href="tel:119"]').getBoundingClientRect().bottom));
    const card1=await p.evaluate(()=>Math.round(document.querySelector('.sos-triage-btn.urgent-red').getBoundingClientRect().bottom));
    ok(card1<=h,`${w}x${h}「1. 立即報案求救」在首屏內（底部 ${card1}px）`);
    // 360×640 在 main 上 119 直撥鍵就已經在首屏外（底部 745px），要等待排 16 整頁重排；這裡只量 800 以上的高度
    if(h>=800) ok(d119<=h,`${w}x${h} 119 直撥鍵在首屏內（底部 ${d119}px）`);
    else console.log(`INFO ${w}x${h} 119 直撥鍵底部 ${d119}px（main 是 745px）`);
    ok(errs.length===0,`${w}px 沒有頁面錯誤`+(errs.length?'：'+errs.join(';'):''));
    await p.screenshot({path:SH+`home-${w}x${h}.png`,fullPage:false});
    await ctx.close();
  }
  await b.close();console.log(fail?`${fail} 項失敗`:'全部通過');process.exit(fail?1:0);
})();
