// 後端 v1.12：不認得的操作回白話訊息與代碼，不帶出動作名稱原文（U-03）
// 用法：node tests/gas-unknown-action.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');
const ctx = { console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) } };
vm.createContext(ctx); vm.runInContext(src, ctx);
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
for (const a of ['fooBar', '<img src=x onerror=alert(1)>', 'getAll2']) {
  const r = ctx.handleWriteAction(a, {}, { ok: true, pinRequired: true });
  ok(r && r.ok === false && r.code === 'UNKNOWN_ACTION', '回 UNKNOWN_ACTION：' + a);
  ok(!r.error.includes(a) && !r.error.includes('<'), '訊息不含動作名稱原文：' + a);
  ok(/重新整理 App/.test(r.error), '訊息告訴下一步');
}
ok(/^ \* 安全守則/m.test(src) && /只分享給擁有者本人/.test(src) && /不要和銀行/.test(src) && /更換通行碼/.test(src), '檔頭安全守則四點');
console.log(fail ? 'FAILED' : 'ALL PASS', 'pass', pass, 'fail', fail);
process.exit(fail ? 1 : 0);
