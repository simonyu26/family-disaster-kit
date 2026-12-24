// 後端（gas/Code.gs）單元測試總跑：node tests/run-gas-tests.js
// 自動找 tests/gas-*.js 逐一執行；以後新增的 gas 測試不用改這支，也不用改 CI。
// gas-timeout.js 要開本機伺服器和瀏覽器，不在這裡跑（工程顧問 12/23）。
// 只用 Node 內建模組，不連網路、不用 secrets（S-08）。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const EXCLUDE = new Set(['gas-timeout.js']);
const dir = __dirname;
const code = path.join(dir, '..', 'gas', 'Code.gs');
const files = fs.readdirSync(dir).filter(f => /^gas-.+\.js$/.test(f) && !EXCLUDE.has(f)).sort();

if (files.length === 0) {
  console.error('找不到任何 tests/gas-*.js，請確認路徑');
  process.exit(1);
}

let failed = [];
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(dir, f), code], { encoding: 'utf8', timeout: 60000 });
  const out = (r.stdout || '') + (r.stderr || '');
  // 兩種輸出格式：逐行 PASS／FAIL，或最後一行「pass N fail M」
  const summary = out.match(/pass (\d+) fail (\d+)/);
  const passCount = summary ? Number(summary[1]) : (out.match(/^PASS /gm) || []).length;
  const failCount = summary ? Number(summary[2]) : (out.match(/^FAIL /gm) || []).length;
  const okRun = r.status === 0 && failCount === 0 && passCount > 0;  // 一項都沒跑也算失敗
  console.log(`${okRun ? '通過' : '失敗'}  ${f}（PASS ${passCount}、FAIL ${failCount}${r.status === 0 ? '' : '，結束碼 ' + r.status}）`);
  if (!okRun) {
    failed.push(f);
    console.log(out.split('\n').filter(l => /^FAIL /.test(l) || r.status !== 0).slice(0, 40).join('\n'));
  }
}
console.log(failed.length ? `\n${failed.length} 個測試檔失敗：${failed.join('、')}` : `\n${files.length} 個測試檔全部通過`);
process.exit(failed.length ? 1 : 0);
