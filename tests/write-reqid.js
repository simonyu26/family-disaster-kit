// 寫入帶請求編號 reqId（前端，配合後端 v1.7）驗證：node write-reqid.js（本機 http://localhost:8765 提供 repo）
// GAS 網址、通行碼與聯絡人都是虛構（S-08）；請求由測試攔截。
const {chromium}=require('playwright');
const BASE='http://localhost:8765/';
const GAS='https://script.google.com/macros/s/TEST-FAKE-ID/exec';
const RE=/^[A-Za-z0-9-]{1,64}$/;
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const OK_RESP={ok:true,pinRequired:true,inventory:{characters:['測試爸爸'],categories:[],items:[]},members:{},locations:[],contacts:[{id:'cnt_s',name:'雲端聯絡人'}],snapshots:[],backendVersion:'v1.7',serverTime:'2026-11-23T00:00:00.000Z'};
async function setup(b,{noUUID=false,queue=null,mode={}}={}){
  const ctx=await b.newContext({viewport:{width:360,height:800}});
  const st={bodies:[],reads:0,mode:Object.assign({},mode)};
  await ctx.route(/^https?:\/\/(?!localhost)/,async r=>{const q=r.request();const u=q.url();
    if(!u.startsWith('https://script.google.com/')) return r.abort();
    if(q.method()==='GET') return r.fulfill({status:200,contentType:'application/json',body:'{"ok":false}'});
    const body=JSON.parse(q.postData()||'{}');
    if(body.action==='getAll'){st.reads++;return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(OK_RESP)});}
    st.bodies.push(body);const m=st.mode[body.action];
    if(m==='fail'){return r.abort();}
    if(m==='dup'){return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,duplicate:true,needSync:true,serverTime:'2026-11-23T00:00:00.000Z'})});}
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(Object.assign({},OK_RESP,{duplicates:[]}))});});
  await ctx.addInitScript(([g,noUUID,queue])=>{
    if(noUUID){try{Object.defineProperty(Crypto.prototype,'randomUUID',{value:undefined,configurable:true});}catch(e){}}
    try{localStorage.setItem('camp_gas_url',g);localStorage.setItem('camp_gas_pin','TESTPIN99');localStorage.setItem('camp_local_mode_notice_shown','1');
      if(queue&&!sessionStorage.getItem('qset')){localStorage.setItem('camp_offline_queue_v19',JSON.stringify(queue));sessionStorage.setItem('qset','1');}}catch(e){}},[GAS,noUUID,queue]);
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE+'index.html');await p.waitForTimeout(1200);
  await p.evaluate(()=>{window.confirm=()=>true;});
  return {ctx,p,st,errs};
}
async function saveContact(p,name){
  await p.evaluate(n=>{openContactModal();document.getElementById('contact-name').value=n;return saveContactModal();},name);
  await p.waitForTimeout(300);
}
(async()=>{const b=await chromium.launch();
 const qkey=await (async()=>{const {ctx,p}=await setup(b);const k=await p.evaluate(()=>STORAGE_KEYS.QUEUE);await ctx.close();return k;})();
 ok(qkey==='camp_offline_queue_v19','0 離線佇列的 localStorage 鍵是 '+qkey);
 // 1. 新增聯絡人送失敗 → 轉入佇列，佇列裡是同一個編號；補傳時整批裡那一筆沿用它
 {const {ctx,p,st,errs}=await setup(b);st.mode.addContact='fail';
  await saveContact(p,'測試鄰居');
  const sent=st.bodies.find(x=>x.action==='addContact');const q=await p.evaluate(()=>offlineQueue);
  const saved=JSON.parse(await p.evaluate(k=>localStorage.getItem(k),qkey));
  ok(sent&&RE.test(sent.reqId),'1 送出的新增聯絡人帶 reqId：'+(sent&&sent.reqId));
  ok(q.length===1&&q[0].reqId===sent.reqId&&saved[0].reqId===sent.reqId,'1 送失敗轉入佇列：佇列（含本機儲存）沿用同一個編號');
  st.mode.addContact=null;await p.evaluate(()=>flushOfflineQueue());await p.waitForTimeout(300);
  const batch=st.bodies.find(x=>x.action==='batchSync');
  ok(batch&&!('reqId' in batch)&&batch.actions[0].reqId===sent.reqId,'1 補傳：batchSync 本身不帶編號，裡面那一筆沿用同一個編號');
  ok(errs.length===0,'1 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 2. 兩個不同動作，編號不同；格式符合後端
 {const {ctx,p,st}=await setup(b);await saveContact(p,'甲');await saveContact(p,'乙');
  const ids=st.bodies.filter(x=>x.action==='addContact').map(x=>x.reqId);
  ok(ids.length===2&&ids.every(i=>RE.test(i))&&ids[0]!==ids[1],'2 兩次新增：各自的編號，格式符合 ^[A-Za-z0-9-]{1,64}$');await ctx.close();}
 // 3. 沒有 crypto.randomUUID（舊版 iOS）：改用 getRandomValues
 {const {ctx,p,st,errs}=await setup(b,{noUUID:true});const has=await p.evaluate(()=>typeof crypto.randomUUID);
  await saveContact(p,'丙');const id=(st.bodies.find(x=>x.action==='addContact')||{}).reqId;
  ok(has!=='function'&&/^[0-9a-f]{32}$/.test(id||''),'3 沒有 randomUUID：改用 getRandomValues，32 位十六進位 '+id);ok(errs.length===0,'3 沒有頁面錯誤');await ctx.close();}
 // 4. 離線新增：佇列裡就帶編號
 {const {ctx,p}=await setup(b);await ctx.setOffline(true);await saveContact(p,'丁');
  const q=await p.evaluate(()=>offlineQueue);ok(q.length===1&&RE.test(q[0].reqId||''),'4 離線新增：佇列裡帶編號');await ctx.close();}
 // 5. 舊版留下、沒有編號的佇列：補傳前先補上並存起來；第一次失敗，第二次沿用同一組編號
 {const old=[{action:'addLocation',location:{id:'loc_1',name:'測試公園'}},{action:'deleteContact',id:'cnt_9'}];
  // 開 App 時會自動補傳一次：這次讓它失敗
  const {ctx,p,st,errs}=await setup(b,{queue:old,mode:{batchSync:'fail'}});
  const first=st.bodies.filter(x=>x.action==='batchSync').pop();const saved=JSON.parse(await p.evaluate(k=>localStorage.getItem(k),qkey));
  ok(first&&first.actions.every(a=>RE.test(a.reqId||''))&&saved.every((a,i)=>a.reqId===first.actions[i].reqId),'5 舊佇列：補上編號並存進本機');
  st.mode.batchSync=null;await p.evaluate(()=>flushOfflineQueue());await p.waitForTimeout(300);
  const second=st.bodies.filter(x=>x.action==='batchSync').pop();
  ok(second!==first&&second.actions.map(a=>a.reqId).join()===first.actions.map(a=>a.reqId).join(),'5 第二次補傳沿用同一組編號');ok(errs.length===0,'5 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 6. 後端回 duplicate＋needSync（不附資料）：畫面不壞，背景重新同步
 {const {ctx,p,st,errs}=await setup(b);
  await p.evaluate(()=>{globalData={characters:['測試爸爸','測試媽媽'],categories:[],items:[]};membersMap={};});
  st.mode.deleteMember='dup';const r0=st.reads;
  await p.evaluate(()=>deleteMember('測試媽媽'));await p.waitForTimeout(800);
  const gd=await p.evaluate(()=>globalData&&Array.isArray(globalData.items));
  ok(gd,'6 重送命中（刪除成員）：globalData 沒被蓋成 undefined');
  ok(st.reads>r0,'6 重送命中：背景重新同步（讀取 '+(st.reads-r0)+' 次）');
  st.mode.addContact='dup';const r1=st.reads;await saveContact(p,'戊');await p.waitForTimeout(800);
  const cs=await p.evaluate(()=>contactsData.map(c=>c.name));
  ok(st.reads>r1&&cs.includes('雲端聯絡人'),'6 重送命中（新增聯絡人）：重新同步後畫面是雲端的聯絡人 '+JSON.stringify(cs));
  ok(errs.length===0,'6 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}
 // 7. 不帶編號的操作
 {const {ctx,p,st}=await setup(b);
  await p.evaluate(()=>Promise.allSettled([postToGas({action:'setFamilyPin',oldPin:'TESTPIN99',newPin:'TESTPIN88'}),postToGas({action:'recognizeLabel',imageBase64:'x'})]));
  const sp=st.bodies.find(x=>x.action==='setFamilyPin'),rl=st.bodies.find(x=>x.action==='recognizeLabel');
  ok(sp&&rl&&!('reqId' in sp)&&!('reqId' in rl),'7 改通行碼、辨識標籤：不帶編號');await ctx.close();}
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
