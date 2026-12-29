#!/usr/bin/env node
// 核對放進網站的離線地圖：manifest 列的每區檔都在，大小、SHA-256、檔頭都對；多出 manifest 沒列的檔也算錯（第 10 批 3b）
// 用法：node tools/offline-map/verify.js <maps 資料夾>
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function fail(msg) { console.error('錯誤：' + msg); process.exit(1); }

const dir = process.argv[2];
if (!dir) fail('要給 maps 資料夾');
const mf = path.join(dir, 'manifest.json');
if (!fs.existsSync(mf)) fail('找不到 manifest.json');
const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
if (!/^\d{8}$/.test(String(m.source_build || ''))) fail('manifest 沒有來源建置日期');
if (!Array.isArray(m.regions) || m.regions.length === 0) fail('manifest 沒有分區');
const listed = new Set(['manifest.json']);
for (const r of m.regions) {
  if (!/^[a-z0-9-]+\.pmtiles$/.test(r.file || '')) fail(`檔名不合法：${r.file}`);
  listed.add(r.file);
  const p = path.join(dir, r.file);
  if (!fs.existsSync(p)) fail(`缺 ${r.file}`);
  const buf = fs.readFileSync(p);
  if (buf.length !== r.bytes) fail(`${r.file} 大小不符：${buf.length}，manifest 寫 ${r.bytes}`);
  if (buf.subarray(0, 7).toString('latin1') !== 'PMTiles') fail(`${r.file} 檔頭不對`);
  const h = crypto.createHash('sha256').update(buf).digest('hex');
  if (h !== r.sha256) fail(`${r.file} SHA-256 不符`);
  console.log(`${r.file}：${buf.length} bytes，SHA-256 相符`);
}
for (const f of fs.readdirSync(dir)) if (!listed.has(f)) fail(`多出 manifest 沒列的檔：${f}`);
console.log(`共 ${m.regions.length} 區核對完成（來源 ${m.source_build}）`);
