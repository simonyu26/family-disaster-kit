// 後端 v1.15：離線補傳不蓋掉較新的資料、錯誤訊息改中文、新增成員中途失敗可重試、不能刪最後一位成員
// 驗證：node tests/gas-batch5-misc.js [Code.gs 路徑]。成員、物資都是虛構的（S-08）。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};

// 通用的假分頁：rows／notes 二維陣列
function makeSheet(rows,notes,opts){
  opts=opts||{};const sh={rows:rows.map(r=>r.slice()),notes:(notes||rows.map(r=>r.map(()=>''))).map(r=>r.slice()),count:{},
    hit(k){this.count[k]=(this.count[k]||0)+1;const f=(opts.failOn||{})[k];if(f&&this.count[k]===f)throw new Error('Service Spreadsheets timed out');},
    width(){return Math.max(...this.rows.map(r=>r.length));},
    getDataRange(){const self=this;const pad=(a,f)=>a.map(r=>{const o=r.slice();while(o.length<self.width())o.push(f);return o;});return {getValues:()=>pad(self.rows,''),getNotes:()=>pad(self.notes,'')};},
    getLastColumn(){return this.width();},getName(){return '物資';},
    getLastRow(){return this.rows.length;},getMaxRows(){return this.rows.length+10;},
    insertColumnBefore(c){this.hit('insertColumnBefore');this.rows.forEach(r=>r.splice(c-1,0,''));this.notes.forEach(r=>r.splice(c-1,0,''));},
    deleteColumn(c){this.hit('deleteColumn');this.rows.forEach(r=>r.splice(c-1,1));this.notes.forEach(r=>r.splice(c-1,1));},
    appendRow(v){this.hit('appendRow');this.rows.push(v.slice());this.notes.push(v.map(()=>''));},
    deleteRow(r){this.rows.splice(r-1,1);this.notes.splice(r-1,1);},
    getRange(r,c,nr,nc){const self=this;nr=nr||1;nc=nc||1;const ens=()=>{while(self.rows.length<r+nr-1){self.rows.push([]);self.notes.push([]);}};
      return {getValue:()=>(self.rows[r-1]||[])[c-1]??'',setValue(v){self.hit('setValue');ens();self.rows[r-1][c-1]=v;},
        getNote:()=>(self.notes[r-1]||[])[c-1]||'',setNote(v){self.hit('setNote');ens();self.notes[r-1][c-1]=v;},
        getNotes(){const o=[];for(let i=0;i<nr;i++){o.push([]);for(let j=0;j<nc;j++)o[i].push((self.notes[r-1+i]||[])[c-1+j]||'');}return o;},
        setValues(v){self.hit('setValues');ens();for(let i=0;i<nr;i++)for(let j=0;j<nc;j++)self.rows[r-1+i][c-1+j]=v[i][j];}};}};
  return sh;
}
function makeCtx(o){
  o=o||{};const cache={};const log={waitLock:0,release:0};
  const ctx={console:{log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='FAMILY_PIN'?(o.noPin?null:'TESTPIN99'):(k==='SPREADSHEET_ID'?'fake':null),setProperty(){}})},
    LockService:{getScriptLock:()=>({waitLock(){log.waitLock++;if(o.lockTimeout)throw new Error('Lock timeout: another process was holding the lock for too long.');},tryLock(){return true;},releaseLock(){log.release++;}})},
    CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>{cache[k]=v;},remove:k=>{delete cache[k];}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    SpreadsheetApp:{openById:()=>({getSheetByName:n=>n==='Members'?o.members:null})},UrlFetchApp:{},
    Utilities:{formatDate:()=>'2026-12-23 10:00',getUuid:()=>'abcdef12-0000-4000-8000-000000000000'}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  if(o.inv){ctx.getTargetSheet=()=>o.inv;}
  if(o.members){ctx.getMembersSheet=()=>o.members;}
  const call=body=>JSON.parse(ctx.doPost({postData:{contents:typeof body==='string'?body:JSON.stringify(body)}})._t);
  return {ctx,log,cache,call};
}
const MIN=60000;

// 1. STALE_EDIT 判斷（容許 5 分鐘）
{const {ctx}=makeCtx();const now=Date.parse('2026-12-23T12:00:00+08:00');
 const note='Date: 2027-01-01\nUpdated: 2026-12-23 10:00';const upd=Date.parse('2026-12-23T10:00:00+08:00');
 const iso=ms=>new Date(ms).toISOString();
 ok(ctx.isStaleEdit(note,iso(upd-5*MIN-1000),now)===true,'1 雲端比手機晚 5 分 01 秒：略過不寫');
 ok(ctx.isStaleEdit(note,iso(upd-5*MIN+1000),now)===false,'1 晚 4 分 59 秒：在誤差內，照寫');
 ok(ctx.isStaleEdit(note,iso(upd+MIN),now)===false,'1 手機改得比較晚：照寫');
 ok(ctx.isStaleEdit(note,iso(now+5*MIN+1000),now)===false,'1 editedAt 比現在晚 5 分鐘以上（手機時鐘快）：當成沒帶，照寫');
 ok(ctx.isStaleEdit(note,iso(now+4*MIN),now)===false,'1 editedAt 稍微在未來（4 分鐘內）：照常比較，照寫');
 ok(ctx.isStaleEdit(note,undefined,now)===false&&ctx.isStaleEdit(note,'',now)===false,'1 沒帶 editedAt（舊前端）：照寫');
 ok(ctx.isStaleEdit(note,'昨天',now)===false&&ctx.isStaleEdit(note,'2026-13-45',now)===false,'1 格式不對：當成沒帶，照寫');
 ok(ctx.isStaleEdit('',iso(upd-60*MIN),now)===false&&ctx.isStaleEdit('Note: 只有備註',iso(upd-60*MIN),now)===false,'1 格子沒有 Updated：照寫');}

// 2. batchSync 實際路徑：較舊的離線修改放進 skipped（STALE_EDIT），不寫；沒帶 editedAt 照舊寫
function invSheet(){return makeSheet([
  ['','品項','虛構甲','虛構乙','確認日期'],['','飲水','','',''],['','虛構礦泉水','x','-','']],
  [['','','','',''],['','','','',''],['','ID:aaaa00000001','Updated: 2026-12-23 10:00','','']]);}
{const inv=invSheet();const {ctx}=makeCtx({inv});
 const r=ctx.updateItemData({itemId:'aaaa00000001'},'虛構甲','ready','','','','',new Date(Date.parse('2026-12-23T09:00:00+08:00')).toISOString());
 ok(!r.ok&&r.code==='STALE_EDIT'&&r.itemName==='虛構礦泉水'&&inv.rows[2][2]==='x','2 較舊的離線修改：STALE_EDIT，格子沒被蓋掉');
 ok(/家人在你離線時改過/.test(ctx.itemErrorMessage('STALE_EDIT')),'2 STALE_EDIT 有中文訊息');}
{const inv=invSheet();const {ctx}=makeCtx({inv});
 const r=ctx.updateItemData({itemId:'aaaa00000001'},'虛構甲','ready','','','','');
 ok(r.ok&&inv.rows[2][2]==='v','2 沒帶 editedAt（舊前端）：照舊寫入');}
{const src2=src.match(/updateItemData\(itemRefFrom\(act\),[^\n]*/);
 ok(src2&&/act\.editedAt\);$/.test(src2[0]),'2 batchSync 有把 editedAt 傳給 updateItemData');
 const src3=src.match(/if \(action === 'updateItem'\) \{\s*const result = updateItemData\([^)]*\)/);
 ok(src3&&!/editedAt/.test(src3[0]),'2 即時的 updateItem 不看 editedAt（只有離線補傳才判斷）');}

// 3. 錯誤訊息：系統英文原文改中文；程式自己的中文訊息與既有 code 不變
{const {ctx}=makeCtx();
 let r=ctx.serverErrorResponse(new Error('Service Spreadsheets timed out while accessing document'));
 ok(r.code==='SERVER_ERROR'&&/雲端暫時出了問題/.test(r.error),'3 英文系統錯誤：SERVER_ERROR＋中文');
 r=ctx.serverErrorResponse(new Error('成員名稱已存在：虛構甲'));ok(!r.code&&r.error==='成員名稱已存在：虛構甲','3 程式自己丟的中文訊息照原樣');
 r=ctx.serverErrorResponse(undefined);ok(r.code==='SERVER_ERROR','3 沒有 message 也回 SERVER_ERROR');}
{const {call}=makeCtx();const r=call('not json');ok(!r.ok&&r.code==='SERVER_ERROR'&&!/JSON|token/i.test(r.error),'3 本文不是 JSON：中文訊息 '+r.error);}
{const {call,log}=makeCtx({lockTimeout:true});const r=call({action:'updateItem',pin:'TESTPIN99'});
 ok(!r.ok&&r.code==='BUSY'&&r.error==='雲端忙線中，請稍後再試'&&log.release===0,'3 等不到鎖：BUSY，不釋放沒拿到的鎖');}
{const {ctx,call}=makeCtx();ctx.handleWriteAction=()=>{throw new TypeError("Cannot read properties of undefined (reading 'trim')");};
 const r=call({action:'whatever',pin:'TESTPIN99'});ok(r.code==='SERVER_ERROR'&&!/Cannot|undefined/.test(r.error),'3 寫入時的英文例外：改中文');}
// 既有的中文 code 逐一確認沒有被改成 SERVER_ERROR
{let t=makeCtx();let r=t.call({action:'updateItem',pin:'WRONG'});ok(r.authRequired&&r.code!=='SERVER_ERROR'&&/家庭通行碼驗證失敗/.test(r.error),'3 既有：通行碼錯誤（authRequired）');
 for(let i=0;i<10;i++)r=t.call({action:'updateItem',pin:'WRONG'+i});ok(r.locked&&r.code!=='SERVER_ERROR'&&/錯誤次數過多/.test(r.error),'3 既有：鎖定（locked）');
 t=makeCtx({noPin:true});r=t.call({action:'updateItem',pin:'x'});ok(r.pinNotSet&&r.code!=='SERVER_ERROR','3 既有：未設通行碼（pinNotSet）');
 t=makeCtx();r=t.call({action:'noSuchAction',pin:'TESTPIN99'});ok(r.code==='UNKNOWN_ACTION','3 既有：UNKNOWN_ACTION');
 r=JSON.parse(t.ctx.doGet({parameter:{action:'getAll',pin:'x'}})._t);ok(r.code==='GET_READ_DISABLED','3 既有：GET_READ_DISABLED');
 r=t.call({action:'getAeds'});ok(r.code==='BAD_LOCATION','3 新增：BAD_LOCATION');
 r=t.call({action:'setFamilyPin',oldPin:'TESTPIN99',newPin:'12'});ok(!r.ok&&!r.code&&/至少要/.test(r.error),'3 既有：新通行碼太短');
 for(const c of ['UNKNOWN_MEMBER','ITEM_NOT_FOUND','ITEM_MOVED','INVALID_ROW'])ok(/[\u4e00-\u9fff]/.test(t.ctx.itemErrorMessage(c)),'3 既有：'+c+' 中文訊息不變');}

// 4. 新增成員中途失敗：刪掉剛插的欄；重試照常成功，健康資料有存到
function memSheet(rows){return makeSheet([['名稱','頭像','夥伴動物','血型','過敏與用藥','緊急聯絡人','特殊醫療備註','成員類型','行動能力','急救技能','存放地點']].concat(rows||[]));}
{const inv=invSheet();const members=memSheet([['虛構甲','🧑','🐾','','','','','main','self','',''],['虛構乙','🧑','🐾','','','','','main','self','','']]);
 members.count={};const failMembers=makeSheet(members.rows,null,{failOn:{appendRow:1}});
 let t=makeCtx({inv,members:failMembers});
 const before=JSON.stringify(inv.rows);
 let r=t.call({action:'addMember',pin:'TESTPIN99',name:'虛構丙',medical:'ENC2:xxxx',reqId:'r1'});
 ok(!r.ok&&JSON.stringify(inv.rows)===before,'4 成員表寫入失敗：物資表剛插的欄已刪掉 '+JSON.stringify(inv.rows[0]));
 t=makeCtx({inv,members:failMembers});r=t.call({action:'addMember',pin:'TESTPIN99',name:'虛構丙',medical:'ENC2:xxxx',reqId:'r2'});
 ok(r.ok&&inv.rows[0].includes('虛構丙'),'4 重試成功，不會說「名稱已存在」');
 const row=failMembers.rows.filter(x=>x[0]==='虛構丙');ok(row.length===1&&row[0][4]==='ENC2:xxxx','4 成員表只有一列，健康資料有存到');}
// 4b. 上次只做到插欄（物資表有、成員表沒有）：補寫成員表後回成功
{const inv=makeSheet([['','品項','虛構甲','虛構丙','確認日期'],['','飲水','','',''],['','虛構礦泉水','x','-','']]);
 const members=memSheet([['虛構甲','🧑','🐾','','','','','main','self','','']]);
 const {call}=makeCtx({inv,members});const r=call({action:'addMember',pin:'TESTPIN99',name:'虛構丙',blood:'ENC2:yyyy'});
 ok(r.ok&&members.rows.some(x=>x[0]==='虛構丙'&&x[3]==='ENC2:yyyy')&&inv.rows[0].filter(h=>h==='虛構丙').length===1,'4b 補寫成員表（含健康資料），物資表沒再插一欄');}
// 4c. 真的已經有這位成員：照舊回「已存在」
{const inv=makeSheet([['','品項','虛構甲','虛構丙','確認日期'],['','飲水','','',''],['','虛構礦泉水','x','-','']]);
 const members=memSheet([['虛構甲','🧑','🐾','','','','','main','self','',''],['虛構丙','🧑','🐾','','','','','main','self','','']]);
 const {call}=makeCtx({inv,members});const r=call({action:'addMember',pin:'TESTPIN99',name:'虛構丙'});
 ok(!r.ok&&/成員名稱已存在/.test(r.error)&&members.rows.length===3,'4c 已有的成員：回「已存在」，沒有多寫');}
// 4d. 一般新增：欄位、預設狀態、成員表都對
{const inv=invSheet();const members=memSheet([['虛構甲','🧑','🐾','','','','','main','self','',''],['虛構乙','🧑','🐾','','','','','main','self','','']]);
 const {call}=makeCtx({inv,members});const r=call({action:'addMember',pin:'TESTPIN99',name:'虛構丙',defaultState:'x'});
 const col=inv.rows[0].indexOf('虛構丙');
 ok(r.ok&&col===4&&inv.rows[2][col]==='x'&&inv.rows[1][col]==='','4d 一般新增：插在成員欄後、物資列填預設、分類列空白 '+JSON.stringify(inv.rows));
 ok(members.rows.length===4&&members.rows[3][0]==='虛構丙','4d 成員表多一列');}

// 5. 不能刪最後一位成員
{const inv=makeSheet([['','品項','虛構甲','確認日期'],['','飲水','',''],['','虛構礦泉水','x','']]);const members=memSheet([['虛構甲','🧑','🐾','','','','','main','self','','']]);
 const {call}=makeCtx({inv,members});const before=JSON.stringify(inv.rows);const r=call({action:'deleteMember',pin:'TESTPIN99',name:'虛構甲'});
 ok(!r.ok&&r.code==='LAST_MEMBER'&&/至少要保留一位成員/.test(r.error),'5 最後一位：LAST_MEMBER');
 ok(JSON.stringify(inv.rows)===before&&members.rows.length===2,'5 物資表和成員表都沒動');}
{const inv=invSheet();const members=memSheet([['虛構甲','🧑','🐾','','','','','main','self','',''],['虛構乙','🧑','🐾','','','','','main','self','','']]);
 const {call}=makeCtx({inv,members});const r=call({action:'deleteMember',pin:'TESTPIN99',name:'虛構乙'});
 ok(r.ok&&!inv.rows[0].includes('虛構乙')&&members.rows.length===2,'5 還有別人：照常刪除');}

console.log(fail?`\n${fail} 項失敗`:'\n全部通過');process.exit(fail?1:0);
