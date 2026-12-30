#!/usr/bin/env node
// 自備離線地圖：依 regions.json 從 Protomaps 指定日期的建置檔切出各區 .pmtiles，產生 manifest.json（第 10 批第 3 步 3a）
// - 只在 GitHub Actions 手動觸發的工作流程裡跑（工程顧問）；切好的檔不進 git，之後經擁有者同意才放上 Release
// - 來源日期寫死在工作流程，並寫進 manifest；每區記大小、SHA-256，手機下載後據此核對（工程顧問必改 2）
// 用法：node tools/offline-map/build.js <YYYYMMDD> <輸出資料夾>
//   環境變數 PMTILES_BIN：go-pmtiles 執行檔路徑（預設 pmtiles）；PMTILES_SOURCE：來源網址（預設 Protomaps 該日期的建置檔，測試時可換成本機檔）
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const MAX_REGION_BYTES = 150 * 1024 * 1024; // 單區超過就停下，回頭降級數或再分區（手機下載量）
const PMTILES_MAGIC = 'PMTiles';

function fail(msg) { console.error('錯誤：' + msg); process.exit(1); }

function main() {
  const [date, outDir] = process.argv.slice(2);
  if (!/^\d{8}$/.test(date || '')) fail('第一個參數要是建置日期，例如 20261228');
  if (!outDir) fail('第二個參數要是輸出資料夾');
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'regions.json'), 'utf8'));
  const bin = process.env.PMTILES_BIN || 'pmtiles';
  const source = process.env.PMTILES_SOURCE || `https://build.protomaps.com/${date}.pmtiles`;
  fs.mkdirSync(outDir, { recursive: true });

  const ids = new Set();
  const regions = [];
  for (const r of cfg.regions) {
    if (!/^[a-z0-9-]+$/.test(r.id) || ids.has(r.id)) fail(`分區代號不合法或重複：${r.id}`);
    ids.add(r.id);
    const [w, s, e, n] = r.bbox;
    if (!(w < e && s < n)) fail(`分區範圍不合法：${r.id}`);
    const file = `${r.id}.pmtiles`;
    const dest = path.join(outDir, file);
    execFileSync(bin, ['extract', source, dest, `--bbox=${w},${s},${e},${n}`, `--maxzoom=${cfg.maxzoom}`], { stdio: 'inherit' });
    const buf = fs.readFileSync(dest);
    if (buf.subarray(0, 7).toString('latin1') !== PMTILES_MAGIC) fail(`切出來的檔頭不對：${file}`);
    if (buf.length > MAX_REGION_BYTES) fail(`${file} 有 ${buf.length} bytes，超過上限，請降級數或再分區`);
    regions.push({
      id: r.id, name: r.name, bbox: r.bbox, file,
      bytes: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex')
    });
    console.log(`${r.id}：${(buf.length / 1048576).toFixed(1)} MB`);
  }

  const manifest = {
    format: 1,
    source_build: date,
    built_at: new Date().toISOString(),
    maxzoom: cfg.maxzoom,
    attribution: '© OpenStreetMap contributors（ODbL）、Protomaps',
    regions
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const total = regions.reduce((a, r) => a + r.bytes, 0);
  console.log(`共 ${regions.length} 區、${(total / 1048576).toFixed(1)} MB；manifest.json 已寫好`);
}

main();
