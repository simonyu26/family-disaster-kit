// 後端 v1.9：存放地點與地點照片 驗證：node gas-places.js <Code.gs 路徑>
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
const jpeg=n=>'/9j/'+'A'.repeat(n-4);

{const {ctx}=makeCtx();ok(/^v1\.(9|[1-9]\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'0 BACKEND_VERSION 是 v1.9 以後');
 ok(vm.runInContext("FIXED_SHEET_NAMES.includes('Places')&&FIXED_SHEET_NAMES.includes('PlacePhotos')",ctx),'0 Places、PlacePhotos 列為固定分頁，不會被當成物資表');}

// 1. 讀取不寫入：getAll 回 places（沒有分頁時是空的），不建立分頁、不改 Members
{const {sheets,call,inserted}=makeCtx();const before=JSON.stringify(sheets.Members.rows);
 const r=call({action:'getAll'});
 ok(r.ok&&Array.isArray(r.places)&&r.places.length===0,'1 getAll 回 places 空清單');
 ok(inserted().length===0&&JSON.stringify(sheets.Members.rows)===before,'1 讀取沒有建立分頁，也沒有改 Members');
 ok(r.members['虛構甲'].place==='','1 舊的 10 欄成員：place 是空字串（前端當成「還沒選」）');}

// 2. updateMember 帶地點：補第 11 欄欄頭並寫入；不帶 place 的舊版前端不會洗掉
{const {sheets,call}=makeCtx();
 const r=call({action:'updateMember',name:'車上包',place:'car'});
 ok(r.ok&&sheets.Members.rows[0][10]==='存放地點'&&sheets.Members.rows[3][10]==='car','2 updateMember place=car：補上欄頭，第 11 欄寫入 car');
 ok(r.members['車上包'].place==='car','2 回傳的 members 有 place');
 call({action:'updateMember',name:'車上包',avatar:'🎒'});
 ok(sheets.Members.rows[3][10]==='car','2 舊版前端沒帶 place：地點保留');}

// 3. 不合格的地點值一律拒收，也不能改回空白
for(const bad of ['','house','=IMPORTXML(1)','plc_','plc_有中文','plc_'+'a'.repeat(65),null,123]){
  const {sheets,call}=makeCtx();call({action:'updateMember',name:'車上包',place:'work'});
  const r=call({action:'updateMember',name:'車上包',place:bad});
  ok(!r.ok&&sheets.Members.rows[3][10]==='work'&&!/[A-Za-z]{6,}/.test(r.error.replace(/App/g,'')),`3 place=${JSON.stringify(bad).slice(0,20)}：拒收、白話訊息、原值不變`);
}
{const {call}=makeCtx();const r=call({action:'updateMember',name:'車上包',place:'plc_0000aaaa-0000-4000-8000-000000000001'});
 ok(r.ok,'3 plc_ 開頭的地點 ID 可以存');}

// 4. 新增地點：建立分頁、產生 ID；同一個 ID 重送不會多一筆
{const {sheets,call}=makeCtx();
 const a=call({action:'addPlace',place:{name:'虛構的車',type:'car',headcount:2,creator:'虛構甲'}});
 ok(a.ok&&/^plc_/.test(a.id)&&a.places.length===1&&a.places[0].type==='car'&&a.places[0].headcount===2&&a.places[0].photoVer==='','4 addPlace：產生 plc_ ID，回 places');
 ok(sheets.Places&&sheets.Places.rows[0][0]==='地點 ID','4 第一次新增時才建立 Places 分頁');
 const id='plc_offline-1';
 call({action:'addPlace',place:{id,name:'離線新增',type:'home',headcount:3}});
 const b=call({action:'addPlace',place:{id,name:'離線新增',type:'home',headcount:3}});
 ok(b.places.filter(p=>p.id===id).length===1,'4 前端自帶 ID 重送：只有一筆');}
{const {call}=makeCtx();
 for(const [p,why] of [[{name:'',type:'home'},'沒名字'],[{name:'甲'.repeat(31),type:'home'},'名字太長'],[{name:'x',type:'base'},'類型不對']]){
   const r=call({action:'addPlace',place:p});ok(!r.ok&&r.error&&!/Error|undefined/.test(r.error),`4 ${why}：拒收，白話訊息「${r.error}」`);}
 const r=call({action:'addPlace',place:{name:'=HYPERLINK("x")',type:'other',headcount:999}});
 ok(r.ok&&r.places[0].headcount===50,'4 人數上限 50');}
{const {sheets,call}=makeCtx();call({action:'addPlace',place:{name:'=HYPERLINK("x")',type:'other'}});
 ok(sheets.Places.rows[1][1]==="'=HYPERLINK(\"x\")",'4 名稱以 = 開頭：前置單引號，不會變成公式');}

// 5. 修改地點
{const {call}=makeCtx();const a=call({action:'addPlace',place:{name:'公司',type:'work'}});
 const b=call({action:'updatePlace',place:{id:a.id,name:'新公司',headcount:3}});
 ok(b.ok&&b.places[0].name==='新公司'&&b.places[0].type==='work'&&b.places[0].headcount===3,'5 updatePlace：只改有帶的欄位');
 const c=call({action:'updatePlace',place:{id:'plc_none',name:'x'}});
 ok(!c.ok&&/找不到這個存放地點/.test(c.error),'5 改不存在的地點：白話錯誤');
 const d=call({action:'updatePlace',place:{id:a.id,name:'',type:'car'}});
 ok(!d.ok&&call({action:'getAll'}).places[0].type==='work','5 有一欄不合格：整筆不改');}

// 6. 照片：存、讀、換、刪
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'家裡',type:'home'}});
 const photo=jpeg(100000);
 const s1=call({action:'setPlacePhoto',placeId:a.id,photoBase64:photo});
 ok(s1.ok&&s1.photoVer&&s1.places[0].photoVer===s1.photoVer&&!('photoBase64' in s1),'6 setPlacePhoto：回新版本號，不回照片本身');
 ok(sheets.PlacePhotos.rows.length===1+3&&sheets.PlacePhotos.rows.slice(1).every(r=>r[3].length<=40001&&r[3][0]==='b'),'6 10 萬字切成 3 段，每段 4 萬字以內、前面加 b');
 const all=call({action:'getAll'});ok(!JSON.stringify(all).includes('AAAAAAAAAA'),'6 getAll 不含照片內容');
 const g=call({action:'getPlacePhoto',placeId:a.id});
 ok(g.ok&&g.photoBase64===photo&&g.photoVer===s1.photoVer,'6 getPlacePhoto：讀回完整照片');
 const photo2=jpeg(50000);const ctxNow=Date.now;
 const s2=call({action:'setPlacePhoto',placeId:a.id,photoBase64:photo2});
 const g2=call({action:'getPlacePhoto',placeId:a.id});
 ok(g2.photoBase64===photo2&&sheets.PlacePhotos.rows.length===1+2,'6 換照片：讀到新照片，舊的段刪掉');
 const d=call({action:'deletePlacePhoto',placeId:a.id});
 const g3=call({action:'getPlacePhoto',placeId:a.id});
 ok(d.ok&&g3.ok&&g3.photoBase64===''&&sheets.PlacePhotos.rows.length===1&&d.places[0].photoVer==='','6 刪照片：段全刪，地點的 photoVer 清空');}
{const {call}=makeCtx();const a=call({action:'addPlace',place:{name:'家裡',type:'home'}});
 for(const [b64,why] of [['','空的'],['iVBORw0KGgo'+'A'.repeat(100),'PNG'],[jpeg(300001),'太大'],['/9j/<script>','有怪字元']]){
   const r=call({action:'setPlacePhoto',placeId:a.id,photoBase64:b64});ok(!r.ok&&r.error&&!/Error/.test(r.error),`6 照片${why}：拒收，白話訊息`);}
 const r=call({action:'setPlacePhoto',placeId:'plc_none',photoBase64:jpeg(100)});
 ok(!r.ok&&/找不到/.test(r.error),'6 地點不存在：不存照片');}

// 7. 換照片途中被讀到（段數對不上）：回 PHOTO_NOT_READY，不回半張
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'家裡',type:'home'}});
 call({action:'setPlacePhoto',placeId:a.id,photoBase64:jpeg(90000)});
 sheets.PlacePhotos.rows.splice(2,1);
 const g=call({action:'getPlacePhoto',placeId:a.id});
 ok(!g.ok&&g.code==='PHOTO_NOT_READY'&&!g.photoBase64,'7 段數不齊：回 PHOTO_NOT_READY');}

// 8. 讀照片要通行碼，而且不能用 GET
{const {ctx,call}=makeCtx();const a=call({action:'addPlace',place:{name:'家裡',type:'home'}});
 call({action:'setPlacePhoto',placeId:a.id,photoBase64:jpeg(1000)});
 const w=JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({action:'getPlacePhoto',placeId:a.id,pin:'WRONG1'})}})._t);
 ok(!w.ok&&w.authRequired&&!w.photoBase64,'8 通行碼錯：不給照片');
 const g=JSON.parse(ctx.doGet({parameter:{action:'getPlacePhoto',placeId:a.id,pin:PIN}})._t);
 ok(!g.ok&&g.code==='GET_READ_DISABLED'&&!g.photoBase64,'8 GET 讀照片：拒絕');}

// 9. 刪地點：一起刪照片；有帶 reassignTo 就把包改過去；沒帶就留著舊 ID
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'虛構的車',type:'car'}});
 call({action:'setPlacePhoto',placeId:a.id,photoBase64:jpeg(1000)});
 call({action:'updateMember',name:'車上包',place:a.id});
 const d=call({action:'deletePlace',id:a.id,reassignTo:'home'});
 ok(d.ok&&d.places.length===0&&sheets.PlacePhotos.rows.length===1,'9 刪地點：地點與照片都刪掉');
 ok(sheets.Members.rows[3][10]==='home'&&d.members['車上包'].place==='home','9 reassignTo=home：放在這裡的包改成家裡');}
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'公司',type:'work'}});
 call({action:'updateMember',name:'車上包',place:a.id});
 call({action:'deletePlace',id:a.id});
 ok(sheets.Members.rows[3][10]===a.id,'9 沒帶 reassignTo：包留著舊 ID（前端顯示「地點不見了」，不算成家裡）');
 const again=call({action:'deletePlace',id:a.id});ok(again.ok,'9 重送刪除：不丟錯');
 const b2=call({action:'addPlace',place:{name:'公司2',type:'work'}});call({action:'updateMember',name:'車上包',place:b2.id});
 const d2=call({action:'deletePlace',id:b2.id,reassignTo:''});
 ok(d2.ok&&sheets.Members.rows[3][10]===''&&d2.members['車上包'].place==='','9 reassignTo 空字串：包改成「還沒選」');
 const self=call({action:'addPlace',place:{name:'x',type:'car'}});
 const bad=call({action:'deletePlace',id:self.id,reassignTo:self.id});
 ok(!bad.ok&&call({action:'getAll'}).places.length===1,'9 改放到正在刪的地點：拒絕，不刪');}
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'x',type:'car'}});call({action:'updateMember',name:'車上包',place:a.id});
 const r=call({action:'deletePlace',id:a.id,reassignTo:'plc_nothere'});
 ok(!r.ok&&call({action:'getAll'}).places.length===1&&sheets.Members.rows[3][10]===a.id,'9 改放到不存在的地點：拒絕，不刪、包不動');
 const b=call({action:'addPlace',place:{name:'y',type:'home'}});
 const r2=call({action:'deletePlace',id:a.id,reassignTo:b.id});
 ok(r2.ok&&sheets.Members.rows[3][10]===b.id,'9 改放到存在的地點：可以');}
{const {sheets,call}=makeCtx();call({action:'addPlace',place:{name:'x',type:'car',creator:'甲'.repeat(80)}});
 ok(sheets.Places.rows[1][7].length===30,'4 建立者最多 30 字');}
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'a',type:'home'}});const b=call({action:'addPlace',place:{name:'b',type:'car'}});
 call({action:'setPlacePhoto',placeId:a.id,photoBase64:jpeg(90000)});call({action:'setPlacePhoto',placeId:b.id,photoBase64:jpeg(120000)});
 sheets.PlacePhotos.reads=0;const g=call({action:'getPlacePhoto',placeId:a.id});
 ok(g.ok&&g.photoBase64.length===90000,'7 有兩張照片時讀得到正確的那張');}
// 7c. 讀完 A～C 欄後、讀資料前，上方的列被刪掉（別人換照片）：列往上移，回 PHOTO_NOT_READY，不回拼錯的照片
{const {sheets,call}=makeCtx();const a=call({action:'addPlace',place:{name:'a',type:'home'}});const b=call({action:'addPlace',place:{name:'b',type:'car'}});
 call({action:'setPlacePhoto',placeId:a.id,photoBase64:jpeg(90000)});call({action:'setPlacePhoto',placeId:b.id,photoBase64:'/9j/'+'B'.repeat(119996)});
 const sh=sheets.PlacePhotos;const orig=sh.getRange.bind(sh);let n=0;
 sh.getRange=function(r,c,nr,nc){n++;if(n===2)sh.rows.splice(1,1);return orig(r,c,nr,nc);};
 const g=call({action:'getPlacePhoto',placeId:b.id});
 ok(!g.ok&&g.code==='PHOTO_NOT_READY'&&!g.photoBase64,'7c 兩次讀之間列往上移：回 PHOTO_NOT_READY');
 sh.getRange=orig;const g2=call({action:'getPlacePhoto',placeId:a.id});
 ok(!g2.ok&&g2.code==='PHOTO_NOT_READY','7c 自己的段被刪了一段：回 PHOTO_NOT_READY');}
// 13. setMemberPlace：只改地點，可放進批次；找不到包時不新增一列
{const {sheets,call}=makeCtx();const rowsBefore=sheets.Members.rows.length;
 const a=call({action:'setMemberPlace',name:'車上包',place:'car'});
 ok(a.ok&&sheets.Members.rows[3][10]==='car'&&a.members['車上包'].place==='car','13 setMemberPlace：寫入第 11 欄');
 const b=call({action:'setMemberPlace',name:'不存在的包',place:'car'});
 ok(!b.ok&&b.code==='UNKNOWN_MEMBER'&&sheets.Members.rows.length===rowsBefore,'13 找不到包：回 UNKNOWN_MEMBER，不新增一列');
 const c=call({action:'setMemberPlace',name:'車上包',place:'garage'});
 ok(!c.ok&&sheets.Members.rows[3][10]==='car','13 地點值不合格：拒收');
 const d=call({action:'batchSync',actions:[{action:'setMemberPlace',reqId:'m-1',name:'虛構甲',place:'home'},{action:'setMemberPlace',reqId:'m-2',name:'沒有',place:'home'}]});
 ok(d.ok&&sheets.Members.rows[1][10]==='home'&&d.skipped.length===1&&d.skipped[0].code==='UNKNOWN_MEMBER','13 批次：成功的寫入，找不到的放進 skipped');}

// 10. 批次補傳：地點的新增、修改、刪除可以進離線佇列；照片不行
{const {call}=makeCtx();
 const r=call({action:'batchSync',actions:[
   {action:'addPlace',reqId:'p-1',place:{id:'plc_q1',name:'離線家',type:'home'}},
   {action:'updatePlace',reqId:'p-2',place:{id:'plc_q1',headcount:4}},
   {action:'addPlace',reqId:'p-3',place:{id:'plc_q2',name:'離線車',type:'car'}},
   {action:'deletePlace',reqId:'p-4',id:'plc_q2'},
   {action:'setPlacePhoto',reqId:'p-5',placeId:'plc_q1',photoBase64:jpeg(100)}]});
 ok(r.ok&&r.places.length===1&&r.places[0].headcount===4&&r.places[0].photoVer==='','10 batchSync：地點三種動作都會做，照片不在批次裡處理');
 const again=call({action:'batchSync',actions:[{action:'addPlace',reqId:'p-1',place:{id:'plc_q1',name:'離線家',type:'home'}}]});
 ok(again.duplicates[0]==='p-1'&&again.places.length===1,'10 重送：略過，不多一筆');}

// 11. 單筆寫入帶 reqId 重送不會重複
{const {call}=makeCtx();const ID='3f2a9c1e-7b4d-4e8a-9f00-123456789abc';
 const a=call({action:'addPlace',reqId:ID,place:{name:'家裡',type:'home'}});
 const b=call({action:'addPlace',reqId:ID,place:{name:'家裡',type:'home'}});
 ok(b.duplicate&&b.needSync&&call({action:'getAll'}).places.length===1,'11 addPlace 重送：只新增一次');}

// 12. 新建 Members（沒有舊表）就是 11 欄；addMember 可以帶地點
{const {ctx,sheets,call}=makeCtx();delete sheets.Members;
 ctx.addMemberRecord.toString();
 const ss=ctx.openFamilySpreadsheet();vm.runInContext('0',ctx);
 const sh=ctx.getMembersSheet(ss,['虛構乙']);
 ok(sh.rows[0].length===11&&sh.rows[1].length===11&&sh.rows[1][10]==='','12 新建 Members：11 欄，存放地點空白');}

// 14. 批次三筆中間那筆出錯（家人已刪掉這個地點）：放進 skipped，不記 reqId，前後兩筆照寫，不整批丟錯
{const {cache,call}=makeCtx();
 const r=call({action:'batchSync',actions:[
   {action:'addPlace',reqId:'x-1',place:{id:'plc_x1',name:'前',type:'home'}},
   {action:'updatePlace',reqId:'x-2',place:{id:'plc_gone',name:'被刪掉的'}},
   {action:'addPlace',reqId:'x-3',place:{id:'plc_x3',name:'後',type:'car'}}]});
 ok(r.ok&&r.places.length===2,'14 中間那筆出錯：整批照樣成功，前後兩筆都寫入');
 ok(r.skipped.length===1&&r.skipped[0].code==='PLACE_ACTION_FAILED'&&r.skipped[0].action==='updatePlace'&&/找不到/.test(r.skipped[0].error),'14 出錯那筆放進 skipped，附白話原因');
 ok(('req:x-1' in cache)&&!('req:x-2' in cache)&&('req:x-3' in cache),'14 出錯那筆不記 reqId');
 const r2=call({action:'batchSync',actions:[{action:'deletePlace',reqId:'x-4',id:'plc_x1',reassignTo:'plc_nope'},{action:'setMemberPlace',reqId:'x-5',name:'虛構甲',place:'bad value'},{action:'addPlace',reqId:'x-6',place:{name:'',type:'home'}}]});
 ok(r2.ok&&r2.skipped.length===3&&r2.places.length===2,'14 刪除、改包地點、新增各自出錯：都進 skipped，不刪不改');}
console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);
