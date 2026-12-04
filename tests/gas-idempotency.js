// 後端 v1.7：重送防重複 驗證：node gas-idempotency.js <Code.gs 路徑>
// 用假的 Apps Script 服務載入 Code.gs，寫入函式換成計數器，不連真的試算表。通行碼為虛構（S-08）。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
function makeCtx(){
  const cache={};const calls={addContact:0,addLocation:0,addItem:0,updateItem:0};const throwOn={};
  const ctx={console,
    LockService:{getScriptLock:()=>({waitLock:()=>{},tryLock:()=>true,releaseLock:()=>{}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='FAMILY_PIN'?'TESTPIN99':null,setProperty:()=>{}})},
    CacheService:{getScriptCache:()=>({get:k=>(k in cache)?cache[k]:null,put:(k,v)=>{cache[k]=v;},remove:k=>{delete cache[k];}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    Utilities:{newBlob:t=>({getBytes:()=>Buffer.from(t,'utf8')})},
    SpreadsheetApp:{},UrlFetchApp:{}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  const bump=(k)=>{calls[k]++;if(throwOn[k]>0){throwOn[k]--;throw new Error('試算表暫時無法寫入');}};
  ctx.addContactRecord=()=>bump('addContact');
  ctx.addLocationRecord=()=>bump('addLocation');
  ctx.addNewItem=()=>{bump('addItem');return {id:'it-'+calls.addItem};};
  ctx.updateItemData=()=>{calls.updateItem++;return {ok:false,code:'notFound'};};
  ctx.itemRefFrom=p=>({id:p.itemId});ctx.itemErrorMessage=()=>'找不到這項物資';
  ctx.ensureItemIdsSafe=()=>{};ctx.openFamilySpreadsheet=()=>({});ctx.getTargetSheet=()=>({});
  ctx.getContactsData=()=>[{id:'c1',name:'虛構聯絡人'}];ctx.getLocationsData=()=>[];ctx.getPlacesData=()=>[];
  ctx.getInventoryData=()=>({characters:[],items:[]});ctx.getMembersData=()=>[];ctx.getSnapshotList=()=>[];
  const call=body=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(body)}})._t);
  return {ctx,cache,calls,throwOn,call};
}
const PIN='TESTPIN99';const ID='3f2a9c1e-7b4d-4e8a-9f00-123456789abc';
{const {ctx}=makeCtx();ok(/^v1\.([7-9]|\d\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'0 BACKEND_VERSION 是 v1.7 以後');}
// 1. 同一個 reqId 送兩次：只寫一次，第二次回 duplicate＋needSync，不附舊資料（工程顧問必改）
{const {calls,cache,call}=makeCtx();
 const a=call({action:'addContact',pin:PIN,reqId:ID,contact:{name:'虛構聯絡人'}});
 const b=call({action:'addContact',pin:PIN,reqId:ID,contact:{name:'虛構聯絡人'}});
 ok(a.ok&&!a.duplicate&&b.ok&&b.duplicate===true&&calls.addContact===1,`1 重送：只新增 1 次（實際 ${calls.addContact}），第二次 duplicate`);
 ok(b.needSync===true&&!('contacts' in b)&&!('inventory' in b)&&!('locations' in b)&&!('members' in b)&&('req:'+ID) in cache,'1 命中：有 needSync，沒有 inventory／locations／contacts／members；快取鍵有 req: 前綴');
 ok(cache['req:'+ID]==='1','1 快取只記「已完成」，不存整包資料');}
// 1b. addItem 重送回同一個 id
{const {calls,call}=makeCtx();
 const a=call({action:'addItem',pin:PIN,reqId:ID,category:'飲水',itemName:'瓶裝水'});
 const b=call({action:'addItem',pin:PIN,reqId:ID,category:'飲水',itemName:'瓶裝水'});
 ok(calls.addItem===1&&a.id===b.id&&b.duplicate&&b.needSync&&!('inventory' in b),`1b addItem 重送：只新增 1 次，id 相同（${a.id}／${b.id}），不附舊物資清單`);}
// 2. 第一次寫入失敗：不記 reqId，重送會真的再寫
{const {calls,cache,throwOn,call}=makeCtx();throwOn.addContact=1;
 const a=call({action:'addContact',pin:PIN,reqId:ID,contact:{}});
 ok(!a.ok&&!(('req:'+ID) in cache),'2 寫入失敗：回錯誤，沒有記下 reqId');
 const b=call({action:'addContact',pin:PIN,reqId:ID,contact:{}});
 ok(b.ok&&!b.duplicate&&calls.addContact===2,`2 失敗後重送：真的再寫一次並成功（共呼叫 ${calls.addContact} 次）`);}
// 3. 格式不對的 reqId：忽略，照一般寫入，不擋請求、不寫快取
for(const bad of ['有中文','a b','a'.repeat(65),'',12345,'x;y']){
  const {calls,cache,call}=makeCtx();
  const a=call({action:'addContact',pin:PIN,reqId:bad,contact:{}});const b=call({action:'addContact',pin:PIN,reqId:bad,contact:{}});
  ok(a.ok&&b.ok&&!b.duplicate&&calls.addContact===2&&!Object.keys(cache).some(k=>k.startsWith('req:')),`3 reqId=${JSON.stringify(bad).slice(0,20)}：忽略，兩次都寫入`);
}
{const {calls,call}=makeCtx();const id64='A'.repeat(64);
 call({action:'addContact',pin:PIN,reqId:id64,contact:{}});const b=call({action:'addContact',pin:PIN,reqId:id64,contact:{}});
 ok(b.duplicate&&calls.addContact===1,'3 64 字元的 reqId 有效');}
// 4. 先驗通行碼：通行碼錯誤時，就算 reqId 已記下也不回當初的結果
{const {call}=makeCtx();call({action:'addContact',pin:PIN,reqId:ID,contact:{}});
 const b=call({action:'addContact',pin:'WRONG',reqId:ID,contact:{}});
 ok(!b.ok&&b.authRequired&&!b.contacts,'4 通行碼錯：回驗證失敗，不洩漏記下的結果');}
// 5. 寫入結果是 ok:false（找不到物資）：不記 reqId
{const {cache,call}=makeCtx();const a=call({action:'updateItem',pin:PIN,reqId:ID,itemId:'x'});
 ok(!a.ok&&!(('req:'+ID) in cache),'5 寫入結果 ok:false：不記 reqId');}
// 6. batchSync：每一筆各自的 reqId；中途失敗，前面成功的記下，重送只補後面的
{const {calls,throwOn,call}=makeCtx();throwOn.addLocation=1;
 const acts=[{action:'addContact',reqId:'r-1',contact:{}},{action:'addLocation',reqId:'r-2',location:{}},{action:'addItem',reqId:'r-3',category:'a',itemName:'b'}];
 const a=call({action:'batchSync',pin:PIN,actions:acts});
 ok(!a.ok&&calls.addContact===1&&calls.addLocation===1&&calls.addItem===0,'6 批次第 2 筆失敗：整批回錯誤，第 1 筆已寫');
 const b=call({action:'batchSync',pin:PIN,actions:acts});
 ok(b.ok&&calls.addContact===1&&calls.addLocation===2&&calls.addItem===1&&JSON.stringify(b.duplicates)==='["r-1"]',`6 重送：第 1 筆略過（duplicates=${JSON.stringify(b.duplicates)}），2、3 筆補寫`);
 const c=call({action:'batchSync',pin:PIN,actions:acts});
 ok(c.ok&&calls.addContact===1&&calls.addLocation===2&&calls.addItem===1&&c.duplicates.length===3&&Array.isArray(c.contacts),'6 再送一次：三筆都略過，照樣回最新資料');}
// 6b. 批次裡 updateItem 被略過（ok:false）：不記 reqId，下次照樣再試
{const {calls,cache,call}=makeCtx();const acts=[{action:'updateItem',reqId:'u-1',itemId:'x'}];
 const a=call({action:'batchSync',pin:PIN,actions:acts});call({action:'batchSync',pin:PIN,actions:acts});
 ok(a.skipped.length===1&&calls.updateItem===2&&!('req:u-1' in cache),'6b 批次略過的更新：不記 reqId，重送會再試');}
// 6c. 沒帶 reqId 的舊版前端批次：照舊每次都寫
{const {calls,call}=makeCtx();const acts=[{action:'addContact',contact:{}}];
 call({action:'batchSync',pin:PIN,actions:acts});const b=call({action:'batchSync',pin:PIN,actions:acts});
 ok(b.ok&&calls.addContact===2&&(b.duplicates||[]).length===0,'6c 舊版前端（沒有 reqId）：照舊寫入');}
// 7. 單筆先送成功、之後同一個 reqId 進了離線佇列以批次重送：不重複
{const {calls,call}=makeCtx();call({action:'addContact',pin:PIN,reqId:'q-1',contact:{}});
 const b=call({action:'batchSync',pin:PIN,actions:[{action:'addContact',reqId:'q-1',contact:{}}]});
 ok(calls.addContact===1&&b.duplicates[0]==='q-1','7 單筆已成功，再以批次重送：略過');}
// 7b. 批次寫過、再以單筆重送：回 needSync
{const {calls,call}=makeCtx();call({action:'batchSync',pin:PIN,actions:[{action:'addContact',reqId:'q-2',contact:{}}]});
 const b=call({action:'addContact',pin:PIN,reqId:'q-2',contact:{}});
 ok(calls.addContact===1&&b.ok&&b.duplicate&&b.needSync,'7b 批次已寫，再以單筆重送：略過並請前端同步');}
// 8. 回應很大（約 120KB）：快取仍只存小結果，重送回 needSync
{const {ctx,cache,calls,call}=makeCtx();ctx.getContactsData=()=>[{name:'長'.repeat(40000)}];
 call({action:'addContact',pin:PIN,reqId:ID,contact:{}});const b=call({action:'addContact',pin:PIN,reqId:ID,contact:{}});
 ok(cache['req:'+ID]==='1'&&calls.addContact===1&&b.duplicate&&b.needSync&&!b.contacts,'8 回應很大：快取只存小結果，重送回 needSync');}
// 9. reqId 的快取壞掉（讀寫丟錯）：照常寫入，不擋
{const {ctx,calls,call}=makeCtx();const real=ctx.CacheService.getScriptCache();ctx.CacheService.getScriptCache=()=>({get(k){if(k.startsWith('req:'))throw new Error('x');return real.get(k);},put(k,v,t){if(k.startsWith('req:'))throw new Error('x');real.put(k,v,t);},remove(k){real.remove(k);}});
 const a=call({action:'addContact',pin:PIN,reqId:ID,contact:{}});
 const b=call({action:'addContact',pin:PIN,reqId:ID,contact:{}});
 ok(a.ok&&b.ok&&calls.addContact===2,'9 reqId 快取壞掉：照常寫入（防重複失效，但不擋寫入）');}
console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);
