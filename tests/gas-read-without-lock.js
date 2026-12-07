// 後端 v1.6：讀取不進全域鎖 驗證：node gas-read-without-lock.js <Code.gs 路徑>
// 用假的 Apps Script 服務載入 Code.gs，不連真的試算表。通行碼為虛構（S-08）。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
function makeCtx(){
  const log={waitLock:0,tryLock:0,release:0};const cache={};
  const ctx={console,
    LockService:{getScriptLock:()=>({waitLock:()=>{log.waitLock++;},tryLock:()=>{log.tryLock++;return true;},releaseLock:()=>{log.release++;}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='FAMILY_PIN'?'TESTPIN99':null,setProperty:()=>{}})},
    CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>{cache[k]=v;},remove:k=>{delete cache[k];}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    SpreadsheetApp:{},UrlFetchApp:{},Utilities:{}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  ctx.readFamilyData=(action,auth)=>({ok:true,action,pinRequired:auth.pinRequired});
  const call=body=>{const out=ctx.doPost({postData:{contents:typeof body==='string'?body:JSON.stringify(body)}});return JSON.parse(out._t);};
  return {ctx,log,cache,call};
}
// 1. 讀取：通行碼正確，不等全域鎖
for(const action of ['getAll','getLocations','getContacts']){
  const {log,call}=makeCtx();const r=call({action,pin:'TESTPIN99'});
  ok(r.ok&&r.action===action&&log.waitLock===0&&log.tryLock===0,`1 ${action}：通行碼正確，回傳資料，沒有等鎖 ${JSON.stringify(log)}`);
}
{const {ctx}=makeCtx();ok(/^v1\.([6-9]|\d\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'1 BACKEND_VERSION 是 v1.6 以後');}
// 2. 讀取：通行碼錯誤，計數時自己短暫取鎖（tryLock），不用 waitLock
{const {log,cache,call}=makeCtx();const r=call({action:'getAll',pin:'WRONG'});
 ok(!r.ok&&r.authRequired&&log.waitLock===0&&log.tryLock===1&&log.release===1&&cache.pinFailCount==='1',`2 讀取猜錯：authRequired，計數 +1，用 tryLock 並釋放 ${JSON.stringify(log)}`);}
// 2b. 連續猜錯 10 次就鎖定，之後正確通行碼也不接受
{const {cache,call}=makeCtx();let r;for(let i=0;i<10;i++) r=call({action:'getAll',pin:'WRONG'+i});
 ok(r.locked&&cache.pinLocked==='1','2b 讀取猜錯 10 次：鎖定');
 r=call({action:'getAll',pin:'TESTPIN99'});ok(!r.ok&&r.locked,'2b 鎖定期間正確通行碼也不接受');}
// 3. 寫入：照舊等全域鎖並釋放
{const {log,call}=makeCtx();const r=call({action:'noSuchAction',pin:'TESTPIN99'});
 ok(!r.ok&&r.code==='UNKNOWN_ACTION'&&log.waitLock===1&&log.release===1,`3 寫入類：照舊等鎖、釋放 ${JSON.stringify(log)}`);}
{const {log,call}=makeCtx();const r=call({action:'noSuchAction',pin:'WRONG'});
 ok(!r.ok&&r.authRequired&&log.waitLock===1&&log.tryLock===0,`3 寫入類猜錯：在鎖內計數，不重複取鎖 ${JSON.stringify(log)}`);}
// 4. 本文不是 JSON：回錯誤，不等鎖
{const {log,call}=makeCtx();const r=call('not json');ok(!r.ok&&log.waitLock===0,'4 本文不是 JSON：回錯誤，不等鎖');}
// 5. 純讀取：用假的試算表跑真的 readFamilyData，不建分頁、不補成員列（工程顧問必改）
function fakeSheet(name,rows,w){return {getName:()=>name,getDataRange:()=>({getValues:()=>rows.map(r=>r.slice()),getNotes:()=>rows.map(r=>r.map(()=>''))}),
  getLastColumn:()=>rows[0]?rows[0].length:0,appendRow:r=>{w.push(['appendRow',name,r[0]]);rows.push(r);},
  getRange:()=>({setValues:()=>w.push(['setValues',name]),setValue:()=>w.push(['setValue',name])}),setFrozenRows:()=>{},getProtections:()=>[]};}
function sheetCtx(withSheets){
  const t=makeCtx();const w=[];
  const sheets=[fakeSheet('目前物資',[['分類','物品','測試甲','測試乙'],['飲水','瓶裝水','v','x']],w)];
  if(withSheets) sheets.push(fakeSheet('Members',[['名稱','頭像','夥伴動物','血型','過敏與用藥','緊急聯絡人','特殊醫療備註','成員類型','行動能力','急救技能'],['測試甲','🧑','🐾','O','','','','main','self','']],w),
    fakeSheet('Contacts',[['ID','姓名'],['c1','測試阿姨']],w),fakeSheet('Locations',[['ID','名稱'],['l1','測試公園','集合點',25,121,'','']],w));
  const ss={getSheets:()=>sheets,getSheetByName:n=>sheets.find(x=>x.getName()===n)||null,
    insertSheet:n=>{w.push(['insertSheet',n]);const sh=fakeSheet(n,[],w);sheets.push(sh);return sh;}};
  t.ctx.openFamilySpreadsheet=()=>ss;t.ctx.SpreadsheetApp={ProtectionType:{SHEET:'SHEET'}};
  // 換回真的 readFamilyData
  vm.runInContext(src.match(/function readFamilyData[\s\S]*?\n}\r?\n/)[0],t.ctx);
  return {...t,w,ss};
}
{const {call,w,log}=sheetCtx(true);const r=call({action:'getAll',pin:'TESTPIN99'});
 ok(r.ok&&r.members['測試甲']&&r.members['測試乙']&&r.contacts.length===1&&r.locations.length===1,'5 getAll：成員缺「測試乙」時只補在回傳資料裡');
 ok(w.length===0&&log.waitLock===0,'5 getAll：沒有寫入試算表，也沒有等鎖 '+JSON.stringify(w));}
{const {call,w}=sheetCtx(false);const r=call({action:'getAll',pin:'TESTPIN99'});
 ok(r.ok&&Object.keys(r.members).length===2&&r.contacts.length===0&&r.locations.length===0,'5 分頁都不存在：回傳空清單，成員只在回傳資料裡');
 ok(w.length===0,'5 分頁都不存在：沒有建立分頁 '+JSON.stringify(w));
 for(const action of ['getLocations','getContacts']){const w0=w.length;const r2=call({action,pin:'TESTPIN99'});ok(r2.ok&&w.length===w0,`5 ${action}：分頁不存在也不建立`);}}
{const {ctx,w}=sheetCtx(true);ctx.getMembersData(['測試甲','測試乙']);
 ok(w.some(x=>x[0]==='appendRow'&&x[2]==='測試乙'),'5 寫入流程（鎖內）照舊補成員列');}
{const {ctx,w}=sheetCtx(false);ctx.getContactsData();ctx.getLocationsData();
 ok(w.filter(x=>x[0]==='insertSheet').length===2,'5 寫入流程（鎖內）照舊建立分頁');}
console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);
