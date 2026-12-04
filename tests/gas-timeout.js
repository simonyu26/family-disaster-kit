// 呼叫 GAS 的逾時（D-06）驗證：node gas-timeout.js（本機 http://localhost:8765 提供 repo）
// GAS 網址與通行碼都是虛構（S-08）；請求由測試攔截、刻意不回應，用 page.clock 快轉時間。
const {chromium}=require('playwright');
const BASE='http://localhost:8765/';
const GAS='https://script.google.com/macros/s/TEST-FAKE-ID/exec';
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const OK_RESP={ok:true,pinRequired:true,inventory:{characters:['測試爸爸'],categories:[],items:[]},members:{},locations:[],contacts:[],snapshots:[],backendVersion:'v1.6',serverTime:'2026-11-23T00:00:00.000Z'};
async function setup(b,{hangRead=false,hangWrite=false,hangAed=false}={}){
  const ctx=await b.newContext({viewport:{width:360,height:800}});
  const st={reads:0,writes:0,aed:0,overpass:0,release:null,aborted:0};
  const held=[];
  await ctx.route(/^https?:\/\/(?!localhost)/,async r=>{const q=r.request();const u=q.url();
    if(/overpass-api/.test(u)){st.overpass++;return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({elements:[{lat:25.03,lon:121.54,tags:{name:'測試 AED'}}]})});}
    if(!u.startsWith('https://script.google.com/')) return r.abort();
    if(/action=getAlerts/.test(u)) return r.fulfill({status:200,contentType:'application/json',body:'{"ok":false}'});
    if(/action=getAeds/.test(u)){st.aed++;if(hangAed){held.push(r);return;}return r.fulfill({status:200,contentType:'application/json',body:'{"ok":true,"aeds":[]}'});}
    const body=JSON.parse(q.postData()||'{}');
    if(body.action==='getAll'){st.reads++;if(hangRead){held.push(r);return;}return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(OK_RESP)});}
    st.writes++;if(hangWrite){held.push(r);st.release=()=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,serverTime:'2026-11-23T00:00:00.000Z'})});return;}
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true})});});
  await ctx.addInitScript(([g])=>{try{localStorage.setItem('camp_gas_url',g);localStorage.setItem('camp_gas_pin','TESTPIN99');localStorage.setItem('camp_local_mode_notice_shown','1');}catch(e){}},[GAS]);
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.clock.install();
  await p.goto(BASE+'index.html');await p.clock.runFor(1500);
  const toasts=[];await p.exposeFunction('__toast',t=>toasts.push(t));
  await p.evaluate(()=>{new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>n.innerText&&window.__toast(n.innerText)))).observe(document.getElementById('toast-container'),{childList:true});});
  return {ctx,p,st,errs,toasts,held};
}
(async()=>{const b=await chromium.launch();
 // 1. 開 App 的自動同步逾時：不跳提示
 {const {ctx,p,st,errs}=await setup(b,{hangRead:true});await p.clock.runFor(7000);await p.waitForTimeout(200);
  const t=await p.evaluate(()=>document.getElementById('toast-container').innerText);
  ok(st.reads>=1&&!/雲端回應太慢|同步失敗/.test(t),'1 自動同步逾時：不跳提示');ok(errs.length===0,'1 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 2. 手動同步逾時：6 秒中止，白話提示，本機資料不動
 {const {ctx,p,st,errs,toasts}=await setup(b,{hangRead:true});
  await p.evaluate(()=>{globalData={characters:['本機成員'],categories:[],items:[]};window.__done=false;syncWithServer(true).then(()=>{window.__done=true;});});
  await p.clock.runFor(5000);await p.waitForTimeout(100);let done=await p.evaluate(()=>window.__done);ok(!done,'2 手動同步：5 秒時還在等');
  await p.clock.runFor(1500);await p.waitForTimeout(300);done=await p.evaluate(()=>window.__done);
  const chars=await p.evaluate(()=>globalData.characters);console.log('2',JSON.stringify(toasts));
  ok(done,'2 手動同步：6 秒逾時後結束，不再轉圈');
  ok(toasts.some(t=>/同步失敗：雲端回應太慢，先用這支手機上的資料/.test(t))&&!toasts.some(t=>/abort|AbortError|signal/i.test(t)),'2 手動同步：白話提示，沒有英文錯誤');
  ok(chars[0]==='本機成員','2 手動同步：本機資料不動');ok(errs.length===0,'2 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 3. 寫入很慢：不中止，6 秒與 30 秒提示，回應後收起「不確定」
 {const {ctx,p,st,errs,toasts}=await setup(b,{hangWrite:true});
  await p.evaluate(()=>{window.__res=null;postToGas({action:'addContact',contact:{id:'c9',name:'測試鄰居'}}).then(r=>{window.__res=r;}).catch(e=>{window.__res={err:e.message};});});
  await p.clock.runFor(6500);await p.waitForTimeout(200);
  ok(toasts.some(t=>/雲端還在處理，請稍等/.test(t)),'3 寫入 6 秒：顯示「雲端還在處理」');
  await p.clock.runFor(24000);await p.waitForTimeout(200);
  let sticky=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast-sticky')].map(t=>t.innerText));console.log('3',JSON.stringify(sticky));
  ok(sticky.some(t=>/不確定剛才的資料有沒有存到/.test(t)),'3 寫入 30 秒：顯示不會自動消失的「不確定剛才的資料有沒有存到」');
  ok(st.writes===1,'3 寫入沒有中止、也沒有重送（請求數 '+st.writes+'）');
  st.release();await p.waitForTimeout(500);
  const res=await p.evaluate(()=>window.__res);sticky=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast-sticky')].map(t=>t.innerText));
  ok(res&&res.ok,'3 最後有回應：照常完成');ok(!sticky.some(t=>/不確定剛才的資料有沒有存到/.test(t)),'3 最後有回應：收起「不確定」提示');
  ok(st.writes===1,'3 全程只送出一次');ok(errs.length===0,'3 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 3c. 「不確定」提示點一下可收起；緊急模式不顯示任何等待提示
 {const {ctx,p,st}=await setup(b,{hangWrite:true});
  await p.evaluate(()=>{postToGas({action:'addContact',contact:{id:'c7',name:'測試'}}).catch(()=>{});});
  await p.clock.runFor(31000);await p.waitForTimeout(200);
  await p.click('#toast-container .toast-sticky');await p.waitForTimeout(100);
  const left=await p.evaluate(()=>document.querySelectorAll('#toast-container .toast-sticky').length);
  ok(left===0,'3c 「不確定」提示點一下就收起');st.release();await ctx.close();}
 {const {ctx,p,st,toasts}=await setup(b,{hangWrite:true});
  await p.evaluate(()=>{if(!document.body.classList.contains('emergency-mode')) toggleEmergencyMode();postToGas({action:'addContact',contact:{id:'c6',name:'測試'}}).catch(()=>{});});
  await p.clock.runFor(31000);await p.waitForTimeout(200);
  ok(!toasts.some(t=>/雲端還在處理|不確定剛才/.test(t)),'3c 緊急模式：不顯示等待提示，不蓋住撥號鍵');st.release();await ctx.close();}
 // 3b. 寫入很快：不顯示任何等待提示
 {const {ctx,p,toasts}=await setup(b);await p.evaluate(()=>postToGas({action:'addContact',contact:{id:'c8',name:'測試'}}));await p.clock.runFor(31000);await p.waitForTimeout(200);
  ok(!toasts.some(t=>/雲端還在處理|不確定剛才的資料有沒有存到/.test(t)),'3b 寫入很快：不顯示等待提示（計時器有清掉）');await ctx.close();}
 // 4. AED 查詢逾時：改查 OSM
 {const {ctx,p,st,errs}=await setup(b,{hangAed:true});
  await p.evaluate(()=>{window.__aeds=null;fetchAedsForCoord(25.03,121.54).then(a=>{window.__aeds=a;});});
  await p.clock.runFor(6500);await p.waitForTimeout(500);const a=await p.evaluate(()=>window.__aeds);
  ok(a&&a.length===1&&st.overpass>=1,'4 AED 查詢 6 秒逾時：改查 OpenStreetMap');ok(errs.length===0,'4 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
