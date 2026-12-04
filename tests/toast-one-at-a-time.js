// 浮動提示最多 1 則一般＋1 則 sticky；本機模式提示只跳第一次：node toast-one-at-a-time.js
const {chromium}=require('playwright');
const SH='/mnt/project-files/reviews/shots-toast-one/';let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
(async()=>{const b=await chromium.launch();
 for(const w of [360,390]){
  const ctx=await b.newContext({viewport:{width:w,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(700);
  const first=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent));
  ok(first.some(t=>t.includes('還沒連接雲端')),`${w} 第一次開啟有「還沒連接雲端」`);
  await p.reload();await p.waitForTimeout(700);
  const second=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent));
  ok(!second.some(t=>t.includes('還沒連接雲端')),`${w} 第二次開啟不跳`);
  const box=await p.evaluate(()=>{renderAlertViews&&renderAlertViews();return (document.getElementById('ncdr-alerts-box')||{}).textContent||'';});
  ok(box.includes('尚未連接雲端'),`${w} 示警區狀態框照常顯示`);
  const three=await p.evaluate(()=>{showToast('一');showToast('二','warn');showToast('三','success');return [...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent);});
  ok(three.length===1&&three[0]==='三',`${w} 連續三則只剩最新一則 ${JSON.stringify(three)}`);
  const st=await p.evaluate(()=>{showToast('資料沒存到（測試）','warn',{sticky:true});showToast('一般提示（測試）');
    const ts=[...document.querySelectorAll('#toast-container .toast')];const r=ts.map(t=>t.getBoundingClientRect());
    const overlap=r.length===2&&!(r[0].bottom<=r[1].top||r[1].bottom<=r[0].top);
    return {n:ts.length,sticky:ts.filter(t=>t.classList.contains('toast-sticky')).length,overlap};});
  ok(st.n===2&&st.sticky===1&&!st.overlap,`${w} 有 sticky 時 sticky 仍在，加一則一般提示且不重疊 ${JSON.stringify(st)}`);
  await p.screenshot({path:SH+`sticky-plus-one-${w}.png`});
  const st2=await p.evaluate(()=>{showToast('新的 sticky（測試）','warn',{sticky:true});return [...document.querySelectorAll('#toast-container .toast')].map(t=>t.className+'|'+t.textContent);});
  ok(st2.length===1&&st2[0].includes('新的 sticky'),`${w} 新 sticky 出現時清掉一般提示與舊 sticky`);
  ok(errs.length===0,`${w} 沒有頁面錯誤 ${errs.join('|')}`);
  await ctx.close();}
 await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
