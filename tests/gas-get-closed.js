// 後端 v1.8：關閉 GET 讀取家庭資料（② #25，S-04）驗證：node gas-get-closed.js <Code.gs 路徑>
// 用假的 Apps Script 服務載入 Code.gs。通行碼為虛構（S-08）。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
function makeCtx(){
  const cache={};const st={reads:0,alerts:0,aeds:0,lock:0};
  const ctx={console,
    LockService:{getScriptLock:()=>({waitLock:()=>{st.lock++;},tryLock:()=>{st.lock++;return true;},releaseLock:()=>{}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='FAMILY_PIN'?'TESTPIN99':null,setProperty:()=>{}})},
    CacheService:{getScriptCache:()=>({get:k=>(k in cache)?cache[k]:null,put:(k,v)=>{cache[k]=v;},remove:k=>{delete cache[k];}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    Utilities:{newBlob:t=>({getBytes:()=>Buffer.from(t,'utf8')})},SpreadsheetApp:{},UrlFetchApp:{}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  ctx.readFamilyData=(a)=>{st.reads++;return {ok:true,action:a,inventory:{}};};
  ctx.getDisasterAlerts=()=>{st.alerts++;return {ok:true,alerts:[]};};
  ctx.getNearbyAeds=(lat,lng)=>{st.aeds++;return {ok:true,aeds:[],lat,lng};};
  const get=p=>JSON.parse(ctx.doGet({parameter:p})._t);
  const post=b=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(b)}})._t);
  return {ctx,cache,st,get,post};
}
{const {ctx}=makeCtx();ok(/^v1\.([8-9]|\d\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'0 BACKEND_VERSION 是 v1.8 以後');}
// 1. 家庭資料的 GET：通行碼正確也拒絕，不讀資料
for(const action of ['getAll','getLocations','getContacts','getMembers']){
  const {st,get}=makeCtx();const r=get({action,pin:'TESTPIN99'});
  ok(!r.ok&&r.code==='GET_READ_DISABLED'&&/已經停用/.test(r.error)&&st.reads===0&&!r.inventory,`1 GET ${action}＋正確通行碼：拒絕，沒有讀資料`);
}
// 2. 沒帶 action、沒帶任何參數、e 是 undefined：都拒絕
{const {st,get,ctx}=makeCtx();const a=get({pin:'TESTPIN99'});const b=get({});const c=JSON.parse(ctx.doGet(undefined)._t);
 ok([a,b,c].every(r=>!r.ok&&r.code==='GET_READ_DISABLED')&&st.reads===0,'2 沒帶 action（含沒參數、沒有 e）：拒絕');}
// 3. 帶錯的通行碼：不計猜錯次數、不鎖定、不取鎖
{const {cache,st,get,post}=makeCtx();for(let i=0;i<12;i++) get({action:'getAll',pin:'WRONG'+i});
 ok(!('pinFailCount' in cache)&&!('pinLocked' in cache)&&st.lock===0,'3 GET 帶錯通行碼 12 次：不計猜錯次數、不鎖定、不取鎖');
 const r=post({action:'getAll',pin:'TESTPIN99'});ok(r.ok&&st.reads===1,'3 之後用 POST 正確通行碼照常讀得到');}
// 4. 回應不帶通行碼內容
{const {get}=makeCtx();const r=get({action:'getAll',pin:'TESTPIN99'});ok(!JSON.stringify(r).includes('TESTPIN99'),'4 回應不含通行碼');}
// 5. 公開情資照常
{const {st,get}=makeCtx();const a=get({action:'getAlerts'});const b=get({action:'getAeds',lat:'25.1',lng:'121.6'});
 ok(a.ok&&b.ok&&st.alerts===1&&st.aeds===1&&b.lat===25.1,'5 getAlerts、getAeds 照常（免通行碼）');}
// 6. POST 讀取照常、POST 錯誤通行碼仍會計數
{const {cache,post}=makeCtx();const r=post({action:'getContacts',pin:'TESTPIN99'});const w=post({action:'getAll',pin:'WRONG'});
 ok(r.ok&&!w.ok&&w.authRequired&&cache.pinFailCount==='1','6 POST 讀取照常；POST 猜錯仍計數');}
console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);
