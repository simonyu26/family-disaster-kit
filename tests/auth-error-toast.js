// 通行碼錯誤不再說成「連線不穩」＋被拒絕後不自動重送（v2.9.27）驗證：node auth-error-toast.js（本機 http://localhost:8765）
// GAS 網址、通行碼、聯絡人都是虛構（S-08）；請求由測試攔截。
const {chromium}=require('playwright');
const BASE='http://localhost:8765/';
const GAS='https://script.google.com/macros/s/TEST-FAKE-ID/exec';
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const OK_RESP={ok:true,pinRequired:true,inventory:{characters:['測試爸爸'],categories:[],items:[]},members:{},locations:[],contacts:[],snapshots:[],duplicates:[],backendVersion:'v1.8',serverTime:'2026-11-23T00:00:00.000Z'};
const AUTH={ok:false,authRequired:true,error:'家庭通行碼驗證失敗，無法寫入雲端'};
const READ_AUTH={ok:false,authRequired:true,error:'家庭通行碼不正確'};
const LOCKED={ok:false,locked:true,error:'通行碼錯誤次數過多，雲端同步已暫停 10 分鐘。本機資料仍可使用，請稍後再試'};
const GOOD='TESTPIN99';
async function setup(b,{pin='WRONGPIN1',queue=null}={}){
  const ctx=await b.newContext({viewport:{width:360,height:800}});
  const st={posts:[],mode:'auth'};
  await ctx.route(/^https?:\/\/(?!localhost)/,async r=>{const q=r.request();const u=q.url();
    if(!u.startsWith('https://script.google.com/')) return r.abort();
    if(q.method()==='GET') return r.fulfill({status:200,contentType:'application/json',body:'{"ok":false}'});
    const body=JSON.parse(q.postData()||'{}');st.posts.push(body);
    if(st.mode==='net') return r.abort();
    const good=body.pin===GOOD;
    let resp;
    if(st.mode==='locked') resp=LOCKED;
    else if(!good) resp=body.action==='getAll'?READ_AUTH:AUTH;
    else resp=OK_RESP;
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(resp)});});
  await ctx.addInitScript(([g,pin,queue])=>{try{
    if(!sessionStorage.getItem('init')){localStorage.setItem('camp_gas_url',g);localStorage.setItem('camp_gas_pin',pin);localStorage.setItem('camp_local_mode_notice_shown','1');
      if(queue)localStorage.setItem('camp_offline_queue_v19',JSON.stringify(queue));sessionStorage.setItem('init','1');}}catch(e){}},[GAS,pin,queue]);
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.dismiss().catch(()=>{}));
  const toasts=[];await p.exposeFunction('__toast',t=>toasts.push(t));
  const hook=async()=>{await p.evaluate(()=>{new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>n.innerText&&window.__toast(n.innerText)))).observe(document.getElementById('toast-container'),{childList:true});window.confirm=()=>true;});};
  await p.goto(BASE+'index.html');await hook();await p.waitForTimeout(1200);
  return {ctx,p,st,errs,toasts,hook};
}
async function saveContact(p,name){await p.evaluate(n=>{openContactModal();document.getElementById('contact-name').value=n;return saveContactModal();},name);await p.waitForTimeout(400);}
const rej=p=>p.evaluate(()=>localStorage.getItem('camp_gas_pin_rejected'));
(async()=>{const b=await chromium.launch();
 // 1. 通行碼錯：新增聯絡人 → 照實說通行碼不對，不說連線不穩；資料進佇列；記下被拒絕
 {const {ctx,p,st,errs,toasts,hook}=await setup(b);
  const startPosts=st.posts.length;
  ok(startPosts>=1,'1 開 App 自動同步：第一次照常送出（共 '+startPosts+' 次）');
  st.posts.length=0;toasts.length=0;
  await saveContact(p,'測試鄰居');
  const q=await p.evaluate(()=>offlineQueue.length);const r=await rej(p);
  console.log('1',JSON.stringify(toasts));
  ok(toasts.some(t=>/家庭通行碼不對，這次的修改先存在這支手機/.test(t))&&!toasts.some(t=>/連線不穩|轉為離線暫存/.test(t)),'1 寫入被拒：顯示「家庭通行碼不對」，不說連線不穩');
  ok(q>=1&&r,'1 資料留在佇列，並記下這組通行碼被拒絕');
  ok(r&&!r.includes('WRONGPIN1'),'1 本機只存指紋，不另存通行碼 '+r);
  // 2. 重新整理兩次：不再自動送出 batchSync 或 getAll
  st.posts.length=0;
  for(let i=0;i<2;i++){await p.reload();await hook();await p.waitForTimeout(1200);}
  ok(st.posts.length===0,'2 通行碼被拒後重新整理兩次：沒有再送出任何請求（'+st.posts.map(x=>x.action).join(',')+'）');
  // 2b. 網路恢復事件：也不自動補傳
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(500);
  ok(st.posts.length===0,'2b 網路恢復事件：不自動補傳');
  // 3. 被拒絕期間再改資料：不送出，直接提示，資料進佇列
  toasts.length=0;await saveContact(p,'測試鄰居二');
  ok(st.posts.length===0&&toasts.some(t=>/家庭通行碼不對/.test(t))&&await p.evaluate(()=>offlineQueue.length)>=2,'3 被拒期間再新增：不送出、提示通行碼、進佇列');
  // 4. 手動按同步：會再試一次
  await p.evaluate(()=>syncWithServer(true));await p.waitForTimeout(800);
  ok(st.posts.some(x=>x.action==='batchSync'),'4 手動同步：重新送出（'+st.posts.map(x=>x.action).join(',')+'）');
  // 5. 換成正確的通行碼：自動同步恢復，佇列送出，標記清掉
  st.posts.length=0;await p.evaluate(g=>localStorage.setItem('camp_gas_pin',g),GOOD);
  await p.reload();await hook();await p.waitForTimeout(1500);
  const q5=await p.evaluate(()=>offlineQueue.length);const r5=await rej(p);
  ok(st.posts.some(x=>x.action==='batchSync'&&x.pin===GOOD)&&q5===0&&r5===null,'5 換成正確通行碼：自動補傳恢復，佇列清空，標記清掉');
  ok(errs.length===0,'1–5 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 6. 鎖定中：沿用後端白話訊息，不記被拒絕（鎖定期間後端不計數）
 {const {ctx,p,st,toasts}=await setup(b,{pin:GOOD});st.mode='locked';toasts.length=0;
  await saveContact(p,'測試甲');console.log('6',JSON.stringify(toasts));
  ok(toasts.some(t=>/通行碼錯誤次數過多/.test(t)&&/先存在這支手機/.test(t))&&!toasts.some(t=>/連線不穩/.test(t)),'6 鎖定：顯示後端的白話訊息，不說連線不穩');
  ok(await rej(p)===null,'6 鎖定：不記被拒絕');await ctx.close();}
 // 7. 真的是網路問題：照舊說連線不穩／轉為離線暫存
 {const {ctx,p,st,toasts}=await setup(b,{pin:GOOD});st.mode='net';toasts.length=0;
  await saveContact(p,'測試乙');
  ok(toasts.some(t=>/轉為離線暫存/.test(t))&&!toasts.some(t=>/家庭通行碼不對/.test(t))&&await rej(p)===null,'7 網路斷：照舊提示轉為離線暫存');await ctx.close();}
 // 8. 舊佇列＋錯的通行碼：開 App 只試一次，之後不再自動試
 {const {ctx,p,st,hook}=await setup(b,{queue:[{action:'addLocation',location:{id:'loc_1',name:'測試公園'}}]});
  const n1=st.posts.filter(x=>x.action==='batchSync').length;st.posts.length=0;
  await p.reload();await hook();await p.waitForTimeout(1200);
  ok(n1===1&&st.posts.length===0,`8 舊佇列＋錯通行碼：開 App 補傳 ${n1} 次，重新整理後不再送`);await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
