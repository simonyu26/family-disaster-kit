// 讀取家庭資料改用 POST（② #23，S-04）驗證：node read-via-post.js（本機 http://localhost:8765 提供 repo）
// 範例資料一律虛構（S-08）：GAS 網址、通行碼、成員都是假的，請求由測試攔截回應，不會連到真的後端。
const {chromium}=require('playwright');
const BASE='http://localhost:8765/';
const GAS='https://script.google.com/macros/s/TEST-FAKE-ID/exec';
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const INV={characters:['測試爸爸'],categories:[],items:[]};
const OK_RESP={ok:true,pinRequired:true,inventory:INV,members:{},locations:[{id:'l1',type:'集合點',name:'測試公園',lat:25.03,lng:121.54}],contacts:[],snapshots:[],backendVersion:'v1.5',serverTime:'2026-11-22T00:00:00.000Z'};
async function run(b,name,responder,opts={}){
  const ctx=await b.newContext({viewport:{width:360,height:800}});
  const reqs=[];const allUrls=[];
  await ctx.route(/^https?:\/\/(?!localhost)/,async r=>{const q=r.request();allUrls.push(q.url());
    // 公開示警與 AED 查詢不帶通行碼，維持 GET，不列入檢查
    if(/[?&]action=(getAlerts|getAeds)/.test(q.url())) return r.fulfill({status:200,contentType:'application/json',body:'{"ok":false,"error":"測試不提供"}'});
    if(q.url().startsWith('https://script.google.com/')){const rec={method:q.method(),url:q.url(),ct:q.headers()['content-type']||'',body:q.postData()};reqs.push(rec);
      const out=responder(rec,reqs.length);return r.fulfill({status:200,contentType:out.ct||'application/json',body:out.body});}
    return r.abort();});
  await ctx.addInitScript(([g])=>{try{localStorage.setItem('camp_gas_url',g);localStorage.setItem('camp_gas_pin','1234');}catch(e){}},[GAS]);
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  // 開頁時的自動同步也會問通行碼：先一律按取消，進入手動同步才照 opts.answer 回答
  let armed=false;const dialogs=[];p.on('dialog',async d=>{dialogs.push(d.message());if(armed&&opts.answer!==undefined) await d.accept(opts.answer); else await d.dismiss();});
  await p.goto(BASE+'index.html');await p.waitForTimeout(1500);
  reqs.length=0;dialogs.length=0;armed=true;
  const toasts=[];await p.exposeFunction('__toast',t=>toasts.push(t));
  await p.evaluate(()=>{new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>n.innerText&&window.__toast(n.innerText)))).observe(document.getElementById('toast-container'),{childList:true});});
  await p.evaluate(()=>syncWithServer(true));await p.waitForTimeout(600);
  const state=await p.evaluate(()=>({chars:globalData&&globalData.characters,locs:(locationsData||[]).length,pin:localStorage.getItem('camp_gas_pin')}));
  await ctx.close();return {reqs,allUrls,dialogs,toasts,state,errs,name};
}
const json=o=>({body:JSON.stringify(o)});
(async()=>{const b=await chromium.launch();
 // 1. 正常讀取
 let r=await run(b,'ok',()=>json(OK_RESP));
 const q=r.reqs[0]||{};console.log('1',JSON.stringify({method:q.method,url:q.url,ct:q.ct,body:q.body}));
 ok(r.reqs.length===1&&q.method==='POST','1 正常：getAll 用 POST');
 ok(q.url===GAS,'1 正常：網址就是 GAS 網址，沒有任何參數');
 ok(/^text\/plain/.test(q.ct),'1 正常：Content-Type 是 text/plain（不觸發預檢）');
 let body={};try{body=JSON.parse(q.body);}catch(e){}
 ok(body.action==='getAll'&&body.pin==='1234','1 正常：本文帶 action 與 pin');
 ok(r.state.chars&&r.state.chars[0]==='測試爸爸'&&r.state.locs===1,'1 正常：資料寫入畫面與本機');
 ok(r.toasts.some(t=>/已同步至最新狀態/.test(t)),'1 正常：顯示同步完成');
 ok(!r.allUrls.some(u=>/[?&]pin=/.test(u)),'1 正常：所有外部請求的網址都沒有 pin=');
 ok(r.errs.length===0,'1 正常：沒有頁面錯誤 '+r.errs.join('|'));
 // 2. 通行碼錯誤：跳出輸入框，輸入新碼後重送
 r=await run(b,'auth',(rec,n)=>{const pin=JSON.parse(rec.body).pin;return pin==='5678'?json(OK_RESP):json({ok:false,authRequired:true,error:'請輸入正確的家庭通行碼以同步雲端資料'});},{answer:'5678'});
 console.log('2',JSON.stringify({n:r.reqs.length,dialogs:r.dialogs,toasts:r.toasts}));
 ok(r.dialogs.length===1&&/通行碼/.test(r.dialogs[0]),'2 通行碼錯誤：跳出通行碼輸入框');
 ok(r.reqs.length===2&&r.reqs.every(x=>x.method==='POST'&&x.url===GAS)&&JSON.parse(r.reqs[1].body).pin==='5678','2 通行碼錯誤：用新碼再 POST 一次，網址沒有通行碼');
 ok(r.state.pin==='5678'&&r.state.chars&&r.state.chars[0]==='測試爸爸','2 通行碼錯誤：存下新碼並同步成功');
 // 2b. 輸入框按取消
 r=await run(b,'auth-cancel',()=>json({ok:false,authRequired:true,error:'請輸入正確的家庭通行碼以同步雲端資料'}));
 ok(r.dialogs.length===1&&r.reqs.length===1&&r.toasts.some(t=>/同步失敗：請輸入正確的家庭通行碼/.test(t)),'2b 取消輸入：不重送，顯示白話訊息');
 // 3. 鎖定
 r=await run(b,'locked',()=>json({ok:false,locked:true,error:'通行碼錯誤次數過多，雲端同步已暫停 15 分鐘。本機資料仍可使用，請稍後再試'}));
 console.log('3',JSON.stringify(r.toasts));
 ok(r.dialogs.length===0&&r.toasts.some(t=>/雲端同步已暫停/.test(t)),'3 鎖定：不跳輸入框，顯示後端的白話訊息');
 // 3b. 雲端尚未設定通行碼
 r=await run(b,'pinNotSet',()=>json({ok:false,pinNotSet:true,error:'雲端尚未設定家庭通行碼，暫時無法同步。'}));
 ok(r.dialogs.length===0&&r.toasts.some(t=>/雲端尚未設定家庭通行碼/.test(t)),'3b 未設定通行碼：不跳輸入框，顯示白話訊息');
 // 4. 一般錯誤
 r=await run(b,'error',()=>json({ok:false,error:'找不到試算表'}));
 ok(r.dialogs.length===0&&r.toasts.some(t=>/同步失敗：找不到試算表/.test(t)),'4 一般錯誤：顯示後端訊息');
 // 5. 回應不是 JSON
 r=await run(b,'nonjson',()=>({ct:'text/html',body:'<html><body>Sorry, unable to open the file</body></html>'}));
 console.log('5',JSON.stringify(r.toasts));
 ok(r.toasts.some(t=>/雲端傳回的資料不正確/.test(t))&&!r.toasts.some(t=>/Unexpected|JSON|token/i.test(t)),'5 不是 JSON：白話訊息，沒有英文錯誤原文');
 ok(r.errs.length===0,'5 不是 JSON：沒有頁面錯誤 '+r.errs.join('|'));
 // 5b. 開 App 的自動同步失敗：不跳提示（使用者顧問）
 {const ctx=await b.newContext({viewport:{width:360,height:800}});
  await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.request().url().startsWith('https://script.google.com/')?r.fulfill({status:200,contentType:'text/html',body:'<html>x</html>'}):r.abort());
  await ctx.addInitScript(([g])=>{try{localStorage.setItem('camp_gas_url',g);localStorage.setItem('camp_gas_pin','1234');}catch(e){}},[GAS]);
  const p=await ctx.newPage();await p.goto(BASE+'index.html');await p.waitForTimeout(1500);
  const t=await p.evaluate(()=>document.getElementById('toast-container').innerText);
  ok(!/雲端傳回的資料不正確|同步失敗/.test(t),'5b 自動同步失敗：不跳提示');await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
