#!/usr/bin/env node
// 組出要發布的網站資料夾（第 10 批第 3 步 3b）：只複製 site-files.json 列的檔，並核對 sw.js 預存清單的檔都在
// 用法：node tools/site/assemble.js <輸出資料夾>；組好後印出每個檔的 SHA-256，供上線核對（E-11）
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
function fail(msg) { console.error('錯誤：' + msg); process.exit(1); }

function main() {
  const out = process.argv[2];
  if (!out) fail('要給輸出資料夾');
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'site-files.json'), 'utf8'));
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const f of cfg.files) {
    if (!fs.existsSync(path.join(ROOT, f))) fail(`找不到 ${f}`);
    fs.copyFileSync(path.join(ROOT, f), path.join(out, f));
  }
  for (const d of cfg.dirs) {
    if (!fs.existsSync(path.join(ROOT, d))) fail(`找不到資料夾 ${d}`);
    fs.cpSync(path.join(ROOT, d), path.join(out, d), { recursive: true });
  }

  // sw.js 預存清單的每個檔都要在發布資料夾裡，否則斷網時缺檔（D-05）
  const sw = fs.readFileSync(path.join(out, 'sw.js'), 'utf8');
  const list = (sw.match(/const APP_ASSETS = \[([\s\S]*?)\];/) || [])[1];
  if (!list) fail('sw.js 找不到 APP_ASSETS');
  const assets = [...list.matchAll(/'\.\/([^'?]*)/g)].map(m => m[1]).filter(Boolean);
  for (const a of assets) if (!fs.existsSync(path.join(out, a))) fail(`預存清單的 ${a} 沒有放進網站`);

  const all = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else all.push(p);
    }
  })(out);
  all.sort();
  for (const p of all) {
    const rel = path.relative(out, p).split(path.sep).join('/');
    console.log(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') + '  ' + rel);
  }
  console.log(`共 ${all.length} 個檔；預存清單 ${assets.length} 個檔都在`);
}

main();
