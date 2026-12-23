// 後端 v1.15：查 AED 改用 POST、地址含逗號的 AED 不漏 驗證：node tests/gas-aed-post.js [Code.gs 路徑]
// 用假的 Apps Script 服務載入 Code.gs；AED 資料是虛構的，不連衛福部。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
// 簡化的 CSV 解析，等同 Utilities.parseCsv 對單行的行為（處理引號與逗號）
function parseCsv(text){const out=[];for(const line of text.split(/\r?\n/)){const row=[];let cur='',q=false;
  for(let i=0;i<line.length;i++){const ch=line[i];if(q){if(ch==='"'){if(line[i+1]==='"'){cur+='"';i++;}else q=false;}else cur+=ch;}
    else if(ch==='"')q=true;else if(ch===','){row.push(cur);cur='';}else cur+=ch;}row.push(cur);out.push(row);}return out;}
const CSV=['場所名稱,場所地址,放置地點,地點LAT,地點LON',
  '虛構活動中心,虛構市虛構路1號,一樓大廳,25.0400,121.5600',
  '"虛構診所","虛構市虛構路2號,3樓","櫃台旁",25.0410,121.5610',
  '"虛構「引號」站","虛構市虛構路3號","月台, 出口旁",25.0420,121.5620',
  '遠方的店,虛構市遠方路,門口,23.0000,120.2000'].join('\n');
function makeCtx(){
  const log={waitLock:0,fetch:0,pinCheck:0};
  const ctx={console:{log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>{if(k==='FAMILY_PIN')log.pinCheck++;return k==='FAMILY_PIN'?'TESTPIN99':null;},setProperty(){}})},
    LockService:{getScriptLock:()=>({waitLock(){log.waitLock++;},tryLock(){return true;},releaseLock(){}})},
    CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    SpreadsheetApp:{},
    UrlFetchApp:{fetch:()=>{log.fetch++;return {getResponseCode:()=>200,getContentText:()=>CSV};}},
    Utilities:{parseCsv}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  const post=body=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(body)}})._t);
  const get=p=>JSON.parse(ctx.doGet({parameter:p})._t);
  return {ctx,log,post,get};
}
// 1. POST 正常：不需通行碼、不等鎖、不讀通行碼
{const {post,log}=makeCtx();const r=post({action:'getAeds',lat:25.04,lng:121.56});
 ok(r.ok&&Array.isArray(r.aeds),'1 POST 查 AED 成功');
 ok(log.waitLock===0&&log.pinCheck===0,'1 不驗通行碼、不等全域鎖 '+JSON.stringify(log));
 const names=r.aeds.map(a=>a.name);
 ok(names.includes('虛構活動中心'),'1 一般的列找得到');
 ok(names.includes('虛構診所'),'1 地址含逗號的列找得到（以前會漏）');
 const c=r.aeds.find(a=>a.name==='虛構診所');ok(c&&c.addr==='虛構市虛構路2號,3樓'&&c.place==='櫃台旁','1 含逗號的地址完整 '+JSON.stringify(c));
 ok(names.includes('虛構「引號」站'),'1 放置地點含逗號的列也找得到');
 ok(!names.includes('遠方的店'),'1 範圍外的照舊不列');}
// 2. 座標是字串數字也接受
{const {post}=makeCtx();ok(post({action:'getAeds',lat:'25.04',lng:'121.56'}).ok,'2 字串座標也接受');}
// 3. 沒帶座標、格式不對、超出範圍：BAD_LOCATION，不查衛福部，不預設臺北
for(const [p,why] of [[{},'沒帶座標'],[{lat:'',lng:''},'空字串'],[{lat:null,lng:null},'null'],[{lat:'abc',lng:121},'不是數字'],
  [{lat:0,lng:0},'0,0'],[{lat:35.6,lng:139.7},'國外'],[{lat:20.4,lng:121},'緯度太南'],[{lat:25,lng:122.6},'經度太東']]){
  const {post,log}=makeCtx();const r=post(Object.assign({action:'getAeds'},p));
  ok(!r.ok&&r.code==='BAD_LOCATION'&&/沒有取得位置/.test(r.error)&&log.fetch===0,'3 '+why+'：BAD_LOCATION、沒有去查');}
// 4. 範圍涵蓋臺澎金馬與東沙（邊界值）
for(const [lat,lng,where] of [[24.43,118.32,'金門'],[26.16,119.95,'馬祖'],[23.57,119.58,'澎湖'],[22.05,121.55,'蘭嶼'],[20.70,116.72,'東沙'],[20.5,116.5,'範圍下限'],[26.5,122.5,'範圍上限']]){
  const {post,log}=makeCtx();const r=post({action:'getAeds',lat,lng});ok(r.ok&&log.fetch===1,'4 '+where+' 可以查');}
// 5. GET 舊介面保留給舊前端，行為不變
{const {get}=makeCtx();const r=get({action:'getAeds',lat:'25.04',lng:'121.56'});ok(r.ok&&r.aeds.some(a=>a.name==='虛構診所'),'5 GET 舊介面照常可用');}
// 6. 衛福部連不上（例外）：回中文，不回英文原文
{const {ctx,post}=makeCtx();ctx.UrlFetchApp.fetch=()=>{throw new Error('DNS error: tw-aed.mohw.gov.tw');};
 const r=post({action:'getAeds',lat:25.04,lng:121.56});ok(!r.ok&&!/DNS|error|mohw/i.test(r.error),'6 連不上時回中文：'+r.error);}
console.log(fail?`\n${fail} 項失敗`:'\n全部通過');process.exit(fail?1:0);
