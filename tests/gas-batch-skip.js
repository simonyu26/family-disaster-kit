// 後端 v1.10：批次補傳逐筆接住「資料有問題」的錯誤，暫時性錯誤整批失敗（工項 57） 驗證：node gas-batch-skip.js <Code.gs 路徑>
// 用記憶體裡的假試算表載入真的 Code.gs，不連真的試算表。通行碼、成員、地點都是虛構的（S-08）。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const PIN='TESTPIN99';

function makeSheet(name,rows){
  const sh={name,rows:rows||[],writes:0,
    getName(){return name;},
    getLastRow(){return this.rows.length;},
    getLastColumn(){return this.rows.reduce((m,r)=>Math.max(m,r.length),0);},
    setFrozenRows(){},
    appendRow(v){this.writes++;this.rows.push(v.slice());},
    deleteRow(r){this.writes++;this.rows.splice(r-1,1);},
    getDataRange(){const self=this;const w=self.getLastColumn();return {getValues(){return self.rows.map(r=>{const o=r.slice();while(o.length<w)o.push('');return o;});}};},
    getRange(r,c,nr,nc){const self=this;nr=nr||1;nc=nc||1;
      const ensure=()=>{while(self.rows.length<r+nr-1)self.rows.push([]);};
      return {
        setValue(v){self.writes++;ensure();const row=self.rows[r-1];while(row.length<c)row.push('');row[c-1]=v;},
        setValues(vals){self.writes++;ensure();vals.forEach((vr,i)=>{const row=self.rows[r-1+i];while(row.length<c+nc-1)row.push('');vr.forEach((v,j)=>{row[c-1+j]=v;});});},
        getValue(){self.reads=(self.reads||0)+1;const row=self.rows[r-1]||[];return row[c-1]===undefined?'':row[c-1];},
        getValues(){const out=[];for(let i=0;i<nr;i++){const row=self.rows[r-1+i]||[];const o=[];for(let j=0;j<nc;j++)o.push(row[c-1+j]===undefined?'':row[c-1+j]);out.push(o);}return out;}
      };}
  };return sh;
}
function makeCtx(opts){
  opts=opts||{};
  const cache={};const sheets={};let inserted=[];
  const ss={getSheetByName:n=>sheets[n]||null,insertSheet:n=>{inserted.push(n);sheets[n]=makeSheet(n,[]);return sheets[n];},getSheets:()=>Object.values(sheets)};
  // 舊的 10 欄 Members（v1.8 以前）
  sheets.Members=makeSheet('Members',[
    ['名稱','頭像','夥伴動物','血型','過敏與用藥','緊急聯絡人','特殊醫療備註','成員類型','行動能力','急救技能'],
    ['虛構甲','🧑','🐾','','','','','main','self',''],
    ['虛構甲+','🎒','🐾','','','','','light','self',''],
    ['車上包','🎒','🐾','','','','','base','self','']]);
  let uuid=0;
  const ctx={console,
    LockService:{getScriptLock:()=>({waitLock:()=>{},tryLock:()=>true,releaseLock:()=>{}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='FAMILY_PIN'?PIN:null,setProperty:()=>{}})},
    CacheService:{getScriptCache:()=>({get:k=>(k in cache)?cache[k]:null,put:(k,v)=>{cache[k]=v;},remove:k=>{delete cache[k];}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    Utilities:{getUuid:()=>'0000aaaa-0000-4000-8000-'+String(++uuid).padStart(12,'0'),newBlob:t=>({getBytes:()=>Buffer.from(t,'utf8')})},
    SpreadsheetApp:{},UrlFetchApp:{}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  ctx.openFamilySpreadsheet=()=>ss;
  ctx.ensureItemIdsSafe=()=>{};ctx.getTargetSheet=()=>({});
  ctx.getInventoryData=()=>({characters:['虛構甲','虛構甲+','車上包'],items:[]});
  ctx.getLocationsData=()=>[];ctx.getContactsData=()=>[];ctx.getSnapshotList=()=>[];
  const call=body=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(Object.assign({pin:PIN},body))}})._t);
  return {ctx,ss,sheets,cache,call,inserted:()=>inserted};
}

const rows=(sheets,n)=>(sheets[n]?sheets[n].rows.length-1:0);
const contact=(id,name)=>({id,name,group:'core',relation:'虛構',phone:'0900000000'});
const loc=(id,name,lat,lng)=>({id,name,type:'避難處所',lat,lng});
const R=n=>'req-'+String(n).padStart(8,'0')+'-aaaa-4bbb-8ccc-000000000000';

{const {ctx}=makeCtx();ok(/^v1\.(1\d|[2-9]\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'0 BACKEND_VERSION 是 v1.10 或更新');
 ok(vm.runInContext("REQ_ID_PATTERN.test('"+R(1)+"')",ctx),'0 測試用的 reqId 格式合格');}

// 1. 中間幾筆資料有問題：只略過那幾筆，前後都寫入；skipped 只有代碼和名稱，沒有後端原文
const BATCH=[
  {action:'addContact',contact:contact('c1','虛構阿姨'),reqId:R(1)},
  {action:'addContact',contact:{id:'c2',name:''},reqId:R(2)},
  {action:'addLocation',location:loc('l1','虛構公園','abc',121.5),reqId:R(3)},
  {action:'addLocation',location:loc('l2','虛構國小',25.03,121.54),reqId:R(4)},
  {action:'addLocation',location:null,reqId:R(5)},
  {action:'futureAction',reqId:R(6)},
  {action:'addItem',category:'飲水',itemName:123,requiredChars:[],reqId:R(7)},
  {action:'addItem',category:'飲水',itemName:'虛構礦泉水',requiredChars:[],row:99,reqId:R(8)},
  {action:'updateContact',contact:{id:'',name:'沒有編號'},reqId:R(9)},
  {action:'deleteContact',id:'c-not-here',reqId:R(10)}];
{const {ctx,sheets,call,cache}=makeCtx();let addN=0;ctx.addNewItem=(c,n)=>{addN++;return {id:'itm_'+addN};};
 const r=call({action:'batchSync',actions:JSON.parse(JSON.stringify(BATCH))});
 ok(r.ok===true,'1 整批回 ok:true，前端會清空佇列，不會卡住 '+(r.error||''));
 ok(rows(sheets,'Contacts')===1&&sheets.Contacts.rows[1][1]==='虛構阿姨','1 好的聯絡人寫入 1 筆，空白姓名那筆沒寫');
 ok(rows(sheets,'Locations')===1&&sheets.Locations.rows[1][1]==='虛構國小'&&!sheets.Locations.rows.some(x=>x.some(v=>typeof v==='number'&&isNaN(v))),'1 點位只寫入座標正確的那筆，沒有寫進 NaN');
 ok(addN===1&&r.added.length===1&&r.added[0].itemName==='虛構礦泉水'&&r.added[0].tempRow===99,'1 物資名不是字串那筆沒新增，也不在 added');
 const codes=r.skipped.map(x=>x.action+':'+x.code).join(',');
 ok(codes==='addContact:ACTION_FAILED,addLocation:ACTION_FAILED,addLocation:ACTION_FAILED,futureAction:UNKNOWN_ACTION,addItem:ACTION_FAILED,updateContact:ACTION_FAILED','1 skipped 依序列出 6 筆 '+codes);
 ok(r.skipped.every(x=>!('error' in x)),'1 skipped 不帶後端原文（U-03）');
 ok(r.skipped[1].name==='虛構公園'&&r.skipped[5].name==='沒有編號','1 skipped 帶名稱，前端可以說是哪一筆');
 ok([1,4,8,10].every(n=>('rq_'+R(n)) in cache||Object.keys(cache).some(k=>k.endsWith(R(n)))),'1 成功的幾筆都記下 reqId');
 ok([2,3,5,6,7,9].every(n=>!Object.keys(cache).some(k=>k.endsWith(R(n)))),'1 被略過的幾筆不記 reqId');
 // 2. 同一批重送（回應在路上掉了）：成功的進 duplicates，不重複寫入；壞的照樣略過
 const r2=call({action:'batchSync',actions:JSON.parse(JSON.stringify(BATCH))});
 ok(r2.ok&&r2.duplicates.length===4&&rows(sheets,'Contacts')===1&&rows(sheets,'Locations')===1&&addN===1,'2 重送：成功的 4 筆都是 duplicates，沒有重複寫入');
 ok(r2.skipped.length===6,'2 重送：壞的 6 筆照樣略過');}

// 3. 暫時性錯誤（試算表逾時）：整批回 ok:false，前端保留佇列；前一筆已記 reqId，重送不重複
{const {sheets,call,ss}=makeCtx();
 call({action:'batchSync',actions:[]}); // 先建好分頁
 const L=sheets.Locations||ss.insertSheet('Locations');if(L.rows.length===0)L.rows.push(['ID','名稱','類型','緯度','經度','備註','建立者']);let boom=true;const orig=L.appendRow.bind(L);
 L.appendRow=v=>{if(boom){boom=false;throw new Error('Service Spreadsheets timed out while accessing document');}return orig(v);};
 const batch=[{action:'addContact',contact:contact('c1','虛構阿姨'),reqId:R(21)},{action:'addLocation',location:loc('l1','虛構國小',25,121),reqId:R(22)},{action:'addContact',contact:contact('c3','虛構舅舅'),reqId:R(23)}];
 const r=call({action:'batchSync',actions:JSON.parse(JSON.stringify(batch))});
 ok(r.ok===false,'3 暫時性錯誤：整批回 ok:false（前端保留佇列稍後重送，不會悄悄遺失）');
 ok(rows(sheets,'Contacts')===1&&rows(sheets,'Locations')===0,'3 出錯之前那筆已寫入，之後的沒寫');
 const r2=call({action:'batchSync',actions:JSON.parse(JSON.stringify(batch))});
 ok(r2.ok&&r2.duplicates.length===1&&rows(sheets,'Contacts')===2&&rows(sheets,'Locations')===1&&r2.skipped.length===0,'3 重送：前一筆是 duplicates，其他兩筆補寫，沒有重複');}

// 4. 地點動作也一樣：暫時性錯誤整批失敗；資料有問題才略過
{const {sheets,call,ss}=makeCtx();
 const P='plc_0000aaaa-0000-4000-8000-00000000abcd';
 call({action:'batchSync',actions:[]});
 const PS=sheets.Places||ss.insertSheet('Places');
 if(PS.rows.length===0)PS.rows.push(['ID','名稱','類型','人數','照片版本','照片段數','更新時間','建立者']);
 let boom=true;const orig=PS.appendRow.bind(PS);
 PS.appendRow=v=>{if(boom){boom=false;throw new Error('Service invoked too many times for one day');}return orig(v);};
 const r=call({action:'batchSync',actions:[{action:'addPlace',place:{id:P,name:'虛構的家',type:'home',headcount:2},reqId:R(31)}]});
 ok(r.ok===false&&rows(sheets,'Places')===0,'4 地點遇到暫時性錯誤：整批失敗，不會被當成「家人已刪掉」略過');
 const r2=call({action:'batchSync',actions:[{action:'addPlace',place:{id:P,name:'虛構的家',type:'home',headcount:2},reqId:R(31)},{action:'deletePlace',id:P,reassignTo:'plc_0000aaaa-0000-4000-8000-0000000000ff',reqId:R(32)}]});
 ok(r2.ok&&rows(sheets,'Places')===1&&r2.skipped.length===1&&r2.skipped[0].code==='PLACE_ACTION_FAILED','4 重送：地點寫入；改放到不存在的地點那筆照樣略過');}

// 5. 單筆 addLocation 座標不是數字：拒收、白話訊息、不寫入
{const {sheets,call}=makeCtx();
 const r=call({action:'addLocation',location:loc('l9','虛構廣場','',121)});
 ok(!r.ok&&/位置不正確/.test(r.error||'')&&rows(sheets,'Locations')<=0,'5 單筆新增點位座標空白：拒收並說「位置不正確」 '+(r.error||''));}

console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);
