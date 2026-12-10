// 後端 v1.13：新增物資整列一次寫入、不留半列（工項 71） 驗證：node tests/gas-additem-atomic.js [Code.gs 路徑]
// 用記憶體裡的假試算表載入真的 Code.gs，在指定的寫入丟錯，模擬試算表逾時等暫時性錯誤。
// 成員、物資都是虛構的（S-08）。情境對照工程顧問回覆（reviews/additem-pinhash-eng-reply.md）的六項。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};

const HEADER=['','品項','虛構甲','虛構乙','確認日期'];
function baseRows(){return [
  HEADER.slice(),
  ['','飲水','','',''],
  ['','虛構礦泉水','x','-','2026/12/01'],
  ['','食物','','',''],
  ['','虛構餅乾','v','x','2026/12/01']];}
function baseNotes(){return ['','','ID:aaaa00000001','','ID:aaaa00000002'];}

// opts.failOn：{setValues:1} 表示第 1 次 setValues 丟錯；setNote、deleteRow 同理
// opts.fillRight：插列後在 E 欄（成員欄右邊）放一個值，模擬家人自己加的欄位或公式
function makeSheet(opts){
  opts=opts||{};
  const sh={rows:baseRows(),notes:baseNotes(),extra:20,count:{},writes:[],
    hit(kind){this.count[kind]=(this.count[kind]||0)+1;const n=(opts.failOn||{})[kind];
      if(n&&this.count[kind]===n) throw new Error('Service Spreadsheets timed out（模擬）');},
    getLastRow(){let n=this.rows.length;while(n>0&&this.rows[n-1].every(v=>v===''))n--;return n;},
    getMaxRows(){return this.rows.length+this.extra;},
    getDataRange(){const self=this;const n=self.getLastRow();const w=HEADER.length;
      return {getValues(){return self.rows.slice(0,n).map(r=>{const o=r.slice();while(o.length<w)o.push('');return o;});}};},
    insertRowAfter(r){this.hit('insertRowAfter');const blank=new Array(HEADER.length).fill('');
      if(opts.fillRight) blank[4]='家人的註記';
      this.rows.splice(r,0,blank);this.notes.splice(r,0,'');},
    deleteRow(r){this.hit('deleteRow');this.rows.splice(r-1,1);this.notes.splice(r-1,1);},
    getRange(r,c,nr,nc){const self=this;nr=nr||1;nc=nc||1;
      const ensure=()=>{while(self.rows.length<r+nr-1){self.rows.push(new Array(HEADER.length).fill(''));self.notes.push('');}};
      return {
        setValue(v){self.hit('setValue');self.writes.push([r,c,1,1]);ensure();self.rows[r-1][c-1]=v;},
        setValues(vals){self.hit('setValues');self.writes.push([r,c,nr,nc]);
          if(vals.length!==nr||vals.some(v=>v.length!==nc)) throw new Error('大小不符');
          ensure();vals.forEach((vr,i)=>vr.forEach((v,j)=>{self.rows[r-1+i][c-1+j]=v;}));},
        getValues(){const out=[];for(let i=0;i<nr;i++){const row=self.rows[r-1+i]||[];const o=[];for(let j=0;j<nc;j++)o.push(row[c-1+j]===undefined?'':row[c-1+j]);out.push(o);}return out;},
        getNote(){return self.notes[r-1]||'';},
        setNote(n){self.hit('setNote');ensure();self.notes[r-1]=n;},
        getNotes(){const out=[];for(let i=0;i<nr;i++)out.push([self.notes[r-1+i]||'']);return out;},
        setNotes(ns){self.hit('setNotes');ns.forEach((n,i)=>{self.notes[r-1+i]=n[0];});}
      };}
  };return sh;
}
function makeCtx(sheet){
  let uuid=0;
  const ctx={console:{log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
    Utilities:{getUuid:()=>'bbbb0000-0000-4000-8000-'+String(++uuid).padStart(12,'0')},
    LockService:{},CacheService:{},ContentService:{},SpreadsheetApp:{},UrlFetchApp:{}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  ctx.openFamilySpreadsheet=()=>({});ctx.getTargetSheet=()=>sheet;
  return ctx;
}
const snap=sh=>JSON.stringify([sh.rows,sh.notes]);
const run=(ctx,cat,name,chars)=>{try{return {res:ctx.addNewItem(cat,name,chars)};}catch(e){return {err:e};}};

{const ctx=makeCtx(makeSheet());ok(/^v1\.(1[3-9]|[2-9]\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'0 BACKEND_VERSION 是 v1.13 以後');}

// 6. 正常新增：插在分類最後，整列一次寫入，回傳 {ok:true,id}，ID 寫在 B 欄備註
{const sh=makeSheet();const ctx=makeCtx(sh);const {res}=run(ctx,'飲水','虛構濾水壺',['虛構乙']);
 ok(res&&res.ok===true&&/^[0-9a-f]{12}$/.test(res.id),`6 正常新增：回 ok 和 12 碼 id（${res&&res.id}）`);
 ok(JSON.stringify(sh.rows[3])===JSON.stringify(['','虛構濾水壺','-','x','']),'6 新列在「飲水」最後一筆之後，名稱與每位成員狀態都寫好 '+JSON.stringify(sh.rows[3]));
 ok(sh.notes[3]==='ID:'+res.id,'6 B 欄備註是回傳的 ID');
 ok((sh.count.setValues||0)===1&&!sh.count.setValue,`6 名稱和狀態只用 1 次 setValues（setValues ${sh.count.setValues}、setValue ${sh.count.setValue||0}）`);
 ok(sh.rows.length===6&&sh.rows[4][1]==='食物','6 只多一列，後面的分類往下移');}

// 防注入照舊：名稱、分類開頭是 = 時要被處理
{const sh=makeSheet();const ctx=makeCtx(sh);run(ctx,'=1+1','=2+2',[]);
 const names=sh.rows.map(r=>String(r[1]));ok(!names.includes('=1+1')&&!names.includes('=2+2'),'6 名稱與分類照舊經過 sanitizeCell，不會變成公式 '+JSON.stringify(names.slice(-2)));}

// 5. 成員欄右邊另有一欄有值：寫入範圍只到最後一個成員欄，那一欄不變
{const sh=makeSheet({fillRight:true});const ctx=makeCtx(sh);run(ctx,'飲水','虛構濾水壺',['虛構甲']);
 ok(sh.rows[3][4]==='家人的註記','5 插列後 E 欄（成員欄右邊）原本的值沒被清掉');
 ok(sh.writes.every(([r,c,nr,nc])=>c+nc-1<=4),'5 每次寫入都不超過最後一個成員欄（D 欄） '+JSON.stringify(sh.writes));}

// 1. setValues 丟錯：刪掉自己插的空列，丟出原本的錯誤
{const sh=makeSheet({failOn:{setValues:1}});const before=snap(sh);const ctx=makeCtx(sh);const {res,err}=run(ctx,'飲水','虛構濾水壺',['虛構甲']);
 ok(!res&&err&&/timed out/.test(err.message),'1 setValues 失敗：丟出原本的錯誤（'+(err&&err.message)+'）');
 ok(snap(sh)===before,'1 自己插的空列已刪掉，試算表和新增前完全一樣');
 ok(sh.count.deleteRow===1,'1 只刪了 1 列');}

// 3. 刪除也丟錯：丟出去的仍然是原本的錯誤
{const sh=makeSheet({failOn:{setValues:1,deleteRow:1}});const ctx=makeCtx(sh);const {err}=run(ctx,'飲水','虛構濾水壺',['虛構甲']);
 ok(err&&/timed out/.test(err.message)&&!/deleteRow/.test(err.message),'3 刪除也失敗：丟出的是 setValues 的原本錯誤');
 ok(sh.rows.length===6&&sh.rows[3].slice(1,4).every(v=>v===''),'3 留下的是一列空白（名稱空白，讀取和定位都會跳過）');
 const data=sh.getDataRange().getValues();ok(!vm.runInContext('isInventoryItemRow',ctx)(data,0,4),'3 那一列不會被當成物資');}

// 刪除前的判斷條件（顧問條件 4）：那一列已經有東西（不是自己插的空列）就不刪
{const sh=makeSheet();const ctx=makeCtx(sh);const remove=vm.runInContext('removeOwnBlankRow',ctx);
 const max=sh.getMaxRows();sh.insertRowAfter(3);sh.rows[3][1]='別人的資料';const before=snap(sh);
 remove(sh,4,3,max);ok(snap(sh)===before,'條件4 那一列有名稱：不刪');
 sh.rows[3][1]='';sh.notes[3]='ID:cccc00000001';remove(sh,4,3,max);ok(sh.rows.length===6&&sh.notes[3]==='ID:cccc00000001','條件4 那一列 B 欄有備註：不刪');
 sh.notes[3]='';remove(sh,4,3,max-1);ok(sh.rows.length===6,'條件4 總列數不是剛好多 1：不刪');
 remove(sh,4,3,max);ok(sh.rows.length===5,'條件4 全空、沒備註、總列數剛好多 1：才刪');}

// 2. setNote 丟錯：那一列保留、照樣回成功（不讓前端重送變兩筆），下次寫入前 ensureItemIds 補上 ID
{const sh=makeSheet({failOn:{setNote:1}});const ctx=makeCtx(sh);const {res,err}=run(ctx,'飲水','虛構濾水壺',['虛構甲','虛構乙']);
 ok(!err&&res&&res.ok===true&&res.id==='','2 setNote 失敗：回 ok，id 是空字串（不回沒寫進去的 ID）');
 ok(JSON.stringify(sh.rows[3])===JSON.stringify(['','虛構濾水壺','x','x',''])&&sh.notes[3]==='','2 那一列保留，名稱與狀態完整，只差 ID');
 const n=vm.runInContext('ensureItemIds',ctx)(sh);
 ok(n===1&&/^ID:[0-9a-f]{12}$/.test(sh.notes[3]),`2 ensureItemIds 補上 ID（補 ${n} 筆，備註 ${sh.notes[3]}）`);
 ok(sh.notes[2]==='ID:aaaa00000001'&&sh.notes[5]==='ID:aaaa00000002','2 其他物資的 ID 不變');}

// 4. 沒有分類的路：分類列和物資列一次寫兩列；失敗時不刪任何列
{const sh=makeSheet();const ctx=makeCtx(sh);const {res}=run(ctx,'虛構新分類','虛構收音機',['虛構甲']);
 ok(res&&res.ok&&(sh.count.setValues||0)===1&&!sh.count.setValue&&!sh.count.insertRowAfter,'4 新分類：沒有插列，分類列與物資列 1 次 setValues 寫完');
 ok(JSON.stringify(sh.rows.slice(5,7).map(r=>r.slice(1,4)))===JSON.stringify([['虛構新分類','',''],['虛構收音機','x','-']]),'4 最後兩列是分類與物資 '+JSON.stringify(sh.rows.slice(5,7)));
 ok(sh.notes[6]==='ID:'+res.id&&sh.notes[5]==='','4 ID 寫在物資列，分類列沒有備註');}
{const sh=makeSheet({failOn:{setValues:1}});const before=snap(sh);const ctx=makeCtx(sh);const {err}=run(ctx,'虛構新分類','虛構收音機',['虛構甲']);
 ok(err&&/timed out/.test(err.message)&&!sh.count.deleteRow&&snap(sh)===before,'4 新分類寫入失敗：丟出原本的錯誤，沒有刪任何列，試算表不變');}

console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);
