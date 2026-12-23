// 後端 v1.15：換家庭通行碼時，健康資料跟著重新編碼（ENC2 檢查碼） 驗證：node tests/gas-pin-reencode.js [Code.gs 路徑]
// 用假的 Apps Script 服務載入 Code.gs。通行碼、成員、健康資料都是虛構的（S-08）。
const fs=require('fs');const vm=require('vm');
const src=fs.readFileSync(process.argv[2]||'gas/Code.gs','utf8');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};

// 和前端 js/core.js 相同的舊格式 ENC（TextEncoder＋btoa），用來產生「舊手機存的」資料
const te=new TextEncoder();
const xor=(bytes,key)=>{const k=te.encode(key);return Uint8Array.from(bytes,(b,i)=>b^k[i%k.length]);};
const encLegacy=(plain,pin)=>'ENC:'+Buffer.from(xor(te.encode(plain),pin)).toString('base64');
// 照工程顧問 12/23 的規格另外寫一份 ENC2 編解碼（前端會用同一套），和後端互相核對
const fnv=bytes=>{let h=0x811c9dc5;for(const b of bytes){h^=b;h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0');};
const enc2=(plain,pin)=>{const body=te.encode(plain);return 'ENC2:'+Buffer.from(xor(te.encode(fnv(body)+plain),pin)).toString('base64');};
const dec2=(val,pin)=>{try{const t=new TextDecoder('utf-8',{fatal:true}).decode(xor(Buffer.from(val.slice(5),'base64'),pin));
  if(t.length<8)return null;const p=t.slice(8);return fnv(te.encode(p))===t.slice(0,8)?p:null;}catch(e){return null;}};

const HEAD=['名稱','頭像','夥伴動物','血型','過敏與用藥','緊急聯絡人','特殊醫療備註','成員類型','行動能力','急救技能','存放地點'];
function makeCtx(opts){
  opts=opts||{};
  const props={FAMILY_PIN:opts.pin||'111111',SPREADSHEET_ID:'fake'};
  const log={setValue:0,setProperty:0};
  const members={rows:(opts.rows||[]).map(r=>r.slice()),
    getDataRange(){const self=this;return {getValues:()=>self.rows.map(r=>r.slice())};},
    getRange(r,c){const self=this;return {setValue(v){log.setValue++;if(opts.failSetValueAt===log.setValue)throw new Error('Service Spreadsheets timed out');self.rows[r-1][c-1]=v;}};}};
  const cache={};
  const ctx={console:{log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]||null,setProperty:(k,v)=>{log.setProperty++;if(opts.failSetProperty)throw new Error('Properties quota');props[k]=v;}})},
    LockService:{getScriptLock:()=>({waitLock(){},tryLock(){return true;},releaseLock(){}})},
    CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>{cache[k]=v;},remove:k=>{delete cache[k];}})},
    ContentService:{createTextOutput:t=>({_t:t,setMimeType(){return this;}}),MimeType:{JSON:'json'}},
    SpreadsheetApp:{openById:()=>({getSheetByName:n=>n==='Members'&&!opts.noMembers?members:null})},
    UrlFetchApp:{},
    Utilities:{base64Decode:s=>{if(!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw new Error('Could not decode string.');return Array.from(Buffer.from(s,'base64'),b=>b>127?b-256:b);},
      base64Encode:a=>{a.forEach(b=>{if(b<-128||b>127)throw new Error('byte out of range');});return Buffer.from(a.map(b=>b&255)).toString('base64');}}};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  const call=body=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(body)}})._t);
  return {ctx,props,members,log,call};
}
const SAMPLES=['penicillin','O型','對花生過敏 🥜',''];

// 1. ENC2 編解碼：後端和照規格寫的前端版本一致；用錯的碼一律讀不出來
{const {ctx}=makeCtx();
 for(const s of SAMPLES){
   const v=ctx.encodeHealthEnc2(s,'1234');
   ok(v===enc2(s,'1234'),'1 「'+s+'」後端 ENC2 和規格版本逐字相同');
   const d=ctx.decodeHealthValue(v,'1234');ok(d.ok&&d.plain===s,'1 「'+s+'」正確的碼還原');
   ok(dec2(v,'1234')===s,'1 「'+s+'」前端版本也能還原後端寫的');
   for(const bad of ['5678','12345'])ok(!ctx.decodeHealthValue(v,bad).ok&&dec2(v,bad)===null,'1 「'+s+'」用錯的碼 '+bad+' 判定讀不出來');
 }
 // 舊格式 ENC 的已知限制：錯碼解出合法 UTF-8 時無法分辨（災防顧問實測），所以換碼後一律改存 ENC2
 const weak=ctx.decodeHealthValue(encLegacy('penicillin','1234'),'5678');
 ok(weak.ok&&weak.plain!=='penicillin','1 已知限制：舊格式 ENC 用錯碼仍會「解開」成別的字（記錄，不是要它過）');
 ok(ctx.decodeHealthValue(encLegacy('O型','1234'),'1234').plain==='O型','1 舊格式 ENC 用正確的碼還原');
 ok(ctx.encodeHealthEnc2('penicillin','1234')==='ENC2:CQRXDVAHVgRBV11dUltfWFhc','1 和前端 PR 115 的對照值逐字相同（工程顧問重算）');
 let threw=false;try{ctx.encodeHealthEnc2('O型','');}catch(e){threw=true;}
 ok(threw&&!ctx.decodeHealthValue(enc2('O型','1234'),'').ok,'1 空通行碼：編碼丟錯、解碼回讀不出來（防呆）');
 ok(!ctx.decodeHealthValue('O型','1234').ok&&!ctx.decodeHealthValue('ENC:###','1234').ok,'1 沒編碼的明文、壞掉的 Base64 都回讀不出來');}

// 2. 換碼：舊格式與 ENC2 都用舊碼解開、改存新碼 ENC2；明文和空格不動；壞格子原樣保留
{const broken=enc2('O型','999999');  // 早就用別的碼存的，換碼前已讀不出來
 const rows=[HEAD,
  ['虛構甲','🧑','🐾',encLegacy('O型','111111'),encLegacy('penicillin','111111'),'0912000000',enc2('對花生過敏 🥜','111111'),'main','self','',''],
  ['虛構乙','🧑','🐾','','', '',broken,'main','self','',''],
  ['虛構丙','🧑','🐾','A型','明文不動','',enc2('','111111'),'main','self','','']];
 const {call,props,members}=makeCtx({rows});
 const r=call({action:'setFamilyPin',oldPin:'111111',newPin:'222222'});
 ok(r.ok&&props.FAMILY_PIN==='222222','2 換碼成功');
 ok(r.reencoded&&r.reencoded.cells===4&&r.reencoded.unreadable===1,'2 回報重新編碼 4 格、讀不出來 1 格 '+JSON.stringify(r.reencoded));
 const m=members.rows;
 ok(dec2(m[1][3],'222222')==='O型'&&dec2(m[1][4],'222222')==='penicillin'&&dec2(m[1][6],'222222')==='對花生過敏 🥜','2 用新碼讀得出原本內容（舊格式也轉成 ENC2）');
 ok(m[1][3].startsWith('ENC2:')&&m[1][4].startsWith('ENC2:'),'2 舊格式 ENC 改存 ENC2');
 ok(dec2(m[3][6],'222222')==='','2 ENC2 的空字串也照樣轉');
 ok(m[1][5]==='0912000000'&&m[3][3]==='A型'&&m[3][4]==='明文不動'&&m[2][3]==='','2 明文（電話開頭的 0）與空格子沒動');
 ok(m[2][6]===broken,'2 換碼前就壞掉的格子原樣保留');
 ok(dec2(m[1][3],'111111')===null,'2 舊碼讀不出新資料');}

// 3. 欄位位置用標題找：欄位順序換了也寫對欄
{const head=['名稱','特殊醫療備註','頭像','血型'];const rows=[head,['虛構甲',enc2('備註甲','111111'),'🧑',encLegacy('B型','111111')]];
 const {call,members}=makeCtx({rows});const r=call({action:'setFamilyPin',oldPin:'111111',newPin:'222222'});
 ok(r.ok&&dec2(members.rows[1][1],'222222')==='備註甲'&&dec2(members.rows[1][3],'222222')==='B型'&&members.rows[1][2]==='🧑','3 欄位順序不同時照標題找到健康欄');}

// 4. 寫回失敗：不換碼，已寫的格子還原
{const rows=[HEAD,['虛構甲','🧑','🐾',encLegacy('O型','111111'),encLegacy('penicillin','111111'),'','','main','self','','']];
 const before=JSON.stringify(rows);
 const {call,props,members,log}=makeCtx({rows,failSetValueAt:2});
 const r=call({action:'setFamilyPin',oldPin:'111111',newPin:'222222'});
 ok(!r.ok&&r.code==='PIN_REENCODE_FAILED'&&props.FAMILY_PIN==='111111'&&log.setProperty===0,'4 寫回失敗：回錯誤、不換碼 '+JSON.stringify(r));
 ok(JSON.stringify(members.rows)===before,'4 已寫的第一格還原，試算表和換碼前一樣');
 ok(/還是原來的/.test(r.error),'4 訊息說明通行碼沒換：'+r.error);}

// 5. 換碼失敗（setProperty 丟錯）：健康資料寫回原值
{const rows=[HEAD,['虛構甲','🧑','🐾',encLegacy('O型','111111'),'','','','main','self','','']];
 const before=JSON.stringify(rows);
 const {call,props,members}=makeCtx({rows,failSetProperty:true});
 const r=call({action:'setFamilyPin',oldPin:'111111',newPin:'222222'});
 ok(!r.ok&&r.code==='PIN_CHANGE_FAILED'&&props.FAMILY_PIN==='111111','5 換碼失敗：回錯誤，通行碼不變');
 ok(JSON.stringify(members.rows)===before,'5 健康資料還原成舊碼的內容');}

// 6. 舊碼錯、新碼太短：照舊拒絕，什麼都不動；沒有成員分頁也能換
{const rows=[HEAD,['虛構甲','🧑','🐾',encLegacy('O型','111111'),'','','','main','self','','']];const before=JSON.stringify(rows);
 let t=makeCtx({rows});let r=t.call({action:'setFamilyPin',oldPin:'000000',newPin:'222222'});
 ok(!r.ok&&r.authRequired&&t.props.FAMILY_PIN==='111111'&&JSON.stringify(t.members.rows)===before,'6 舊碼錯：拒絕，資料不動');
 t=makeCtx({rows});r=t.call({action:'setFamilyPin',oldPin:'111111',newPin:'22'});
 ok(!r.ok&&t.props.FAMILY_PIN==='111111'&&JSON.stringify(t.members.rows)===before,'6 新碼太短：拒絕，資料不動');
 t=makeCtx({noMembers:true});r=t.call({action:'setFamilyPin',oldPin:'111111',newPin:'222222'});
 ok(r.ok&&t.props.FAMILY_PIN==='222222'&&r.reencoded.cells===0,'6 沒有成員分頁：照常換碼');
 t=makeCtx({rows});r=t.call({action:'setFamilyPin',oldPin:'111111',newPin:'111111'});
 ok(r.ok&&JSON.stringify(t.members.rows)===before,'6 新舊碼相同：不改資料');}

console.log(fail?`\n${fail} 項失敗`:'\n全部通過');process.exit(fail?1:0);
