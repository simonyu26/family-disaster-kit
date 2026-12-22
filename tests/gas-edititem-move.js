// 後端 v1.14：物資換分類搬列不留半列、不會不見 驗證：node tests/gas-edititem-move.js [Code.gs 路徑]
// 用記憶體裡的假試算表載入真的 Code.gs，在指定的寫入丟錯，模擬試算表逾時等暫時性錯誤。
// 成員、物資都是虛構的（S-08）。情境對照工程顧問 12/22 開工意見五點。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};

const W=5; // A～E 欄：A 空、B 名稱、C D 成員、E 確認日期（成員欄右邊家人自己加的欄）
function baseRows(){return [
  ['','品項','虛構甲','虛構乙','確認日期'],
  ['','飲水','','',''],
  ['','虛構礦泉水','x','-','2026/12/01'],
  ['','虛構濾水壺','v','x','2026/12/02'],
  ['','食物','','',''],
  ['','虛構餅乾','v','x','2026/12/03'],
  ['','虛構罐頭','x','x','=TODAY()']];}
function baseNotes(){const n=baseRows().map(()=>new Array(W).fill(''));
  n[2][1]='ID:aaaa00000001';n[2][2]='效期 2027/01';
  n[3][1]='ID:aaaa00000002';n[3][3]='數量 2';
  n[5][1]='ID:aaaa00000003';n[5][2]='效期 2027/06';
  n[6][1]='ID:aaaa00000004';return n;}

function makeSheet(opts){
  opts=opts||{};
  const blank=()=>new Array(W).fill('');
  const sh={rows:baseRows(),notes:baseNotes(),extra:20,count:{},
    hit(kind){this.count[kind]=(this.count[kind]||0)+1;const f=(opts.failOn||{})[kind];
      if(f&&(Array.isArray(f)?f.includes(this.count[kind]):this.count[kind]===f)) throw new Error('Service Spreadsheets timed out（模擬 '+kind+'）');},
    getLastRow(){let n=this.rows.length;while(n>0&&this.rows[n-1].every(v=>v===''))n--;return n;},
    getLastColumn(){return W;},
    getMaxRows(){return this.rows.length+this.extra;},
    getDataRange(){const self=this;const n=self.getLastRow();return {getValues(){return self.rows.slice(0,n).map(r=>r.slice());}};},
    insertRowAfter(r){this.hit('insertRowAfter');this.rows.splice(r,0,blank());this.notes.splice(r,0,blank());},
    deleteRow(r){const ghost=(opts.deleteThenThrow||[]).includes((this.count.deleteRow||0)+1);
      if(ghost){this.count.deleteRow=(this.count.deleteRow||0)+1;this.rows.splice(r-1,1);this.notes.splice(r-1,1);throw new Error('Service Spreadsheets timed out（模擬 deleteRow，其實已刪）');}
      this.hit('deleteRow');this.rows.splice(r-1,1);this.notes.splice(r-1,1);},
    getRange(r,c,nr,nc){const self=this;nr=nr||1;nc=nc||1;
      const ensure=()=>{while(self.rows.length<r+nr-1){self.rows.push(blank());self.notes.push(blank());}};
      const cells=f=>{for(let i=0;i<nr;i++)for(let j=0;j<nc;j++)f(r-1+i,c-1+j,i,j);};
      return {r,c,nr,nc,
        getValue(){return (self.rows[r-1]||[])[c-1]??'';},
        setValue(v){self.hit('setValue');ensure();self.rows[r-1][c-1]=v;},
        getValues(){const o=[];for(let i=0;i<nr;i++){o.push([]);for(let j=0;j<nc;j++)o[i].push((self.rows[r-1+i]||[])[c-1+j]??'');}return o;},
        setValues(v){self.hit('setValues');ensure();cells((y,x,i,j)=>{self.rows[y][x]=v[i][j];});},
        getNote(){return (self.notes[r-1]||[])[c-1]||'';},
        getNotes(){const o=[];for(let i=0;i<nr;i++){o.push([]);for(let j=0;j<nc;j++)o[i].push((self.notes[r-1+i]||[])[c-1+j]||'');}return o;},
        setNotes(v){self.hit('setNotes');ensure();cells((y,x,i,j)=>{self.notes[y][x]=v[i][j];});},
        copyTo(dest){self.hit('copyTo');ensure();const vals=this.getValues(),ns=this.getNotes();
          while(self.rows.length<dest.r+nr-1){self.rows.push(blank());self.notes.push(blank());}
          for(let i=0;i<nr;i++)for(let j=0;j<nc;j++){self.rows[dest.r-1+i][dest.c-1+j]=vals[i][j];self.notes[dest.r-1+i][dest.c-1+j]=ns[i][j];}},
        clearContent(){self.hit('clearContent');cells((y,x)=>{if(self.rows[y])self.rows[y][x]='';});},
        clearNote(){self.hit('clearNote');cells((y,x)=>{if(self.notes[y])self.notes[y][x]='';});}
      };}
  };return sh;
}
function makeCtx(sheet){
  let uuid=0;
  const ctx={console:{log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
    Utilities:{getUuid:()=>String(++uuid).padStart(8,'0')+'-cccc-4000-8000-000000000000'},
    LockService:{},CacheService:{},ContentService:{},SpreadsheetApp:{},UrlFetchApp:{}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  ctx.openFamilySpreadsheet=()=>({});ctx.getTargetSheet=()=>sheet;
  return ctx;
}
// 只看有內容的列（最後面清空的列不算）
const content=sh=>{const n=sh.getLastRow();return JSON.stringify([sh.rows.slice(0,n),sh.notes.slice(0,n)]);};
const snap=sh=>JSON.stringify([sh.rows,sh.notes]);
const run=(ctx,ref,name,cat)=>{try{return {res:ctx.editExistingItem(ref,name,cat)};}catch(e){return {err:e};}};
const rowOf=(sh,id)=>sh.notes.findIndex(n=>n[1]==='ID:'+id)+1;
const idCount=(sh,id)=>sh.notes.filter(n=>n[1]==='ID:'+id).length;

{const ctx=makeCtx(makeSheet());ok(/^v1\.(1[4-9]|[2-9]\d)$/.test(vm.runInContext('BACKEND_VERSION',ctx)),'0 BACKEND_VERSION 是 v1.14 以後');}

// 1. 同分類只改名：一格寫入，不插列、不刪列
{const sh=makeSheet();const ctx=makeCtx(sh);const {res}=run(ctx,{itemId:'aaaa00000001'},'虛構瓶裝水','飲水');
 ok(res&&res.ok&&res.id==='aaaa00000001'&&sh.rows[2][1]==='虛構瓶裝水','1 同分類改名：名稱改好，回原 ID');
 ok(!sh.count.insertRowAfter&&!sh.count.deleteRow&&sh.count.setValue===1,'1 只寫一格，沒有插列刪列');}

// 2. 往下搬（舊列在新位置上方）：飲水→食物，整列帶走，舊列刪掉，ID 不變
{const sh=makeSheet();const ctx=makeCtx(sh);const {res}=run(ctx,{itemId:'aaaa00000001'},'虛構瓶裝水','食物');
 const r=rowOf(sh,'aaaa00000001');
 ok(res&&res.ok&&res.id==='aaaa00000001','2 往下搬：回 ok 和原 ID');
 ok(idCount(sh,'aaaa00000001')===1&&sh.rows.length===7,'2 只剩一列有這個 ID，總列數不變');
 ok(r===7&&sh.rows[r-2][1]==='虛構罐頭','2 搬到「食物」最後一筆之後 '+JSON.stringify(sh.rows.map(x=>x[1])));
 ok(JSON.stringify(sh.rows[r-1])===JSON.stringify(['','虛構瓶裝水','x','-','2026/12/01']),'2 新名稱、成員狀態、成員欄右邊的確認日期都在 '+JSON.stringify(sh.rows[r-1]));
 ok(sh.notes[r-1][2]==='效期 2027/01','2 狀態格的備註（效期）跟著搬');
 ok(!sh.rows.some(x=>x[1]==='虛構礦泉水'),'2 舊列已刪，舊名稱不在了');}

// 3. 往上搬（舊列在新位置下方，插列後舊列被推下一格）：食物→飲水
{const sh=makeSheet();const ctx=makeCtx(sh);const {res}=run(ctx,{itemId:'aaaa00000004'},'虛構鯖魚罐頭','飲水');
 const r=rowOf(sh,'aaaa00000004');
 ok(res&&res.ok&&idCount(sh,'aaaa00000004')===1&&sh.rows.length===7,'3 往上搬：只剩一列、總列數不變');
 ok(r===5&&sh.rows[4][1]==='虛構鯖魚罐頭'&&sh.rows[5][1]==='食物','3 搬到「飲水」最後一筆之後、「食物」之前 '+JSON.stringify(sh.rows.map(x=>x[1])));
 ok(sh.rows[r-1][4]==='=TODAY()','3 成員欄右邊的公式也跟著搬');
 ok(sh.rows[6][1]==='虛構餅乾'&&!sh.rows.some(x=>x[1]==='虛構罐頭'),'3 刪的是被推下一格的舊列，沒刪錯別的物資');}

// 4. 搬到還沒有的分類：最後面加分類列（只有 B 欄）與整列物資
{const sh=makeSheet();const ctx=makeCtx(sh);const {res}=run(ctx,{itemId:'aaaa00000002'},'虛構濾水器','虛構新分類');
 const r=rowOf(sh,'aaaa00000002');
 ok(res&&res.ok&&idCount(sh,'aaaa00000002')===1&&!sh.count.insertRowAfter,'4 新分類：沒有插列，只剩一列有這個 ID');
 ok(JSON.stringify(sh.rows[r-2])===JSON.stringify(['','虛構新分類','','','']),'4 分類列只寫 B 欄');
 ok(JSON.stringify(sh.rows[r-1])===JSON.stringify(['','虛構濾水器','v','x','2026/12/02'])&&sh.notes[r-1][3]==='數量 2','4 物資列整列帶到，備註也在');
 ok(!sh.rows.some(x=>x[1]==='虛構濾水壺'),'4 舊列已刪');}

// 5. 防注入：新名稱開頭是 = 時要被處理
{const sh=makeSheet();const ctx=makeCtx(sh);run(ctx,{itemId:'aaaa00000001'},'=1+1','食物');
 ok(sh.rows[rowOf(sh,'aaaa00000001')-1][1]==="'=1+1",'5 新名稱照舊經過 sanitizeCell');}

// 6. 複製失敗：自己插的空列刪掉，試算表和搬之前完全一樣，丟出原本的錯誤
{const sh=makeSheet({failOn:{copyTo:1}});const before=snap(sh);const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000001'},'虛構瓶裝水','食物');
 ok(err&&/copyTo/.test(err.message),'6 copyTo 失敗：丟出原本的錯誤');
 ok(snap(sh)===before,'6 試算表和搬之前完全一樣（舊列沒改名、沒刪）');}

// 7. 寫新名稱失敗：新列刪掉，舊列原封不動
{const sh=makeSheet({failOn:{setValue:1}});const before=snap(sh);const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000004'},'虛構鯖魚罐頭','飲水');
 ok(err&&/setValue/.test(err.message)&&snap(sh)===before,'7 寫新名稱失敗：丟出原錯誤，試算表和搬之前一樣');}

// 8. 刪舊列失敗、刪新列成功：回到搬之前，丟出原本的錯誤
{const sh=makeSheet({failOn:{deleteRow:1}});const before=snap(sh);const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000001'},'虛構瓶裝水','食物');
 ok(err&&/deleteRow/.test(err.message)&&snap(sh)===before,'8 刪舊列失敗：新列收回，試算表和搬之前一樣');}

// 9. 刪舊列和收回新列都失敗：兩列都在（資料不會少），丟出的是第一次的錯誤；ensureItemIds 換新後變兩筆
{const sh=makeSheet({failOn:{deleteRow:[1,2]}});const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000001'},'虛構瓶裝水','食物');
 ok(err&&/deleteRow/.test(err.message),'9 兩次刪除都失敗：丟出原本的錯誤');
 ok(sh.rows.some(x=>x[1]==='虛構礦泉水')&&sh.rows.some(x=>x[1]==='虛構瓶裝水')&&idCount(sh,'aaaa00000001')===2,'9 舊列與新列都在，資料沒有少');
 const n=vm.runInContext('ensureItemIds',ctx)(sh);
 ok(n===2&&idCount(sh,'aaaa00000001')===0,'9 下次寫入前 ensureItemIds 把重複的 ID 換新（換 '+n+' 筆），變成兩筆，請家人手動刪一筆');}

// 10. 新分類路徑複製失敗：清掉最後面寫的分類列，原本的內容不變
{const sh=makeSheet({failOn:{copyTo:1}});const before=content(sh);const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000002'},'虛構濾水器','虛構新分類');
 ok(err&&/copyTo/.test(err.message)&&content(sh)===before,'10 新分類複製失敗：丟出原錯誤，有內容的列和搬之前一樣');}

// 10b. 刪舊列回報失敗、其實已刪（GAS 逾時常見）：新列不能被清掉，物資還在
{const sh=makeSheet({deleteThenThrow:[1]});const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000002'},'虛構濾水器','虛構新分類');
 const r=rowOf(sh,'aaaa00000002');
 ok(err&&/其實已刪/.test(err.message),'10b 新分類：刪舊列回報失敗，丟出原本的錯誤');
 ok(r>0&&idCount(sh,'aaaa00000002')===1&&sh.rows[r-1][1]==='虛構濾水器'&&sh.rows[r-2][1]==='虛構新分類'&&!sh.count.clearContent,'10b 新分類：沒有清除，搬好的物資列還在、只有一份 '+JSON.stringify(sh.rows.map(x=>x[1])));}
{const sh=makeSheet({deleteThenThrow:[1]});const ctx=makeCtx(sh);const {err}=run(ctx,{itemId:'aaaa00000004'},'虛構鯖魚罐頭','飲水');
 ok(err&&idCount(sh,'aaaa00000004')===1&&sh.rows[rowOf(sh,'aaaa00000004')-1][1]==='虛構鯖魚罐頭','10b 插列路徑：刪舊列回報失敗但已刪，總列數不對所以不收回，新列保住');}

// 11. 刪舊列前的核對（isOldRowStill）
{const sh=makeSheet();const ctx=makeCtx(sh);const still=vm.runInContext('isOldRowStill',ctx);
 sh.insertRowAfter(6);sh.rows[6]=['','虛構瓶裝水','x','-','2026/12/01'];sh.notes[6]=sh.notes[2].slice();
 ok(still(sh,0,3,7,'aaaa00000001','虛構礦泉水','ID:aaaa00000001')===true,'11 新列之外剛好一列有這個 ID、就是舊列號：可以刪');
 ok(still(sh,0,4,7,'aaaa00000001','虛構礦泉水','ID:aaaa00000001')===false,'11 列號算錯（位移沒算對）：不刪');
 sh.notes[5][1]='ID:aaaa00000001';ok(still(sh,0,3,7,'aaaa00000001','虛構礦泉水','ID:aaaa00000001')===false,'11 另一列也有同一個 ID：不刪');
 sh.notes[5][1]='ID:aaaa00000003';sh.rows[2][1]='別人改過';ok(still(sh,0,3,7,'aaaa00000001','虛構礦泉水','ID:aaaa00000001')===false,'11 舊列名稱被改過：不刪');}

// 12. 找不到物資：照舊回 ITEM_NOT_FOUND，不寫任何東西
{const sh=makeSheet();const before=snap(sh);const ctx=makeCtx(sh);const {res}=run(ctx,{itemId:'ffff00000000'},'虛構','食物');
 ok(res&&!res.ok&&res.code==='ITEM_NOT_FOUND'&&snap(sh)===before,'12 ID 不存在：ITEM_NOT_FOUND，試算表不變');}

console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);
