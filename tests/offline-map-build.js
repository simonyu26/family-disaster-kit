// 第 10 批 3a：切檔工具產生的 manifest 要有來源日期、每區大小與 SHA-256；檔頭不對就停下（工程顧問必改 2）
// 用法：node tests/offline-map-build.js（用假的 pmtiles 執行檔，不連網）
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tools', 'offline-map', 'build.js');
const regions = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'offline-map', 'regions.json'), 'utf8')).regions;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omb-'));

// 假的 pmtiles：照參數把檔頭和 bbox 寫進目的檔；BAD_HEADER=1 時寫錯的檔頭
const fake = path.join(tmp, 'fake-pmtiles.js');
fs.writeFileSync(fake, `#!/usr/bin/env node
const [cmd, src, dest, bbox] = process.argv.slice(2);
if (cmd !== 'extract') process.exit(2);
require('fs').writeFileSync(dest, (process.env.BAD_HEADER ? 'NOTPMTL' : 'PMTiles') + '|' + src + '|' + bbox);
`);
fs.chmodSync(fake, 0o755);

const run = (out, extra = {}) => spawnSync(process.execPath, [SCRIPT, '20261228', out], { env: { ...process.env, PMTILES_BIN: fake, ...extra }, encoding: 'utf8' });

const out = path.join(tmp, 'maps');
const r = run(out);
ok(r.status === 0, '切檔工具正常結束' + (r.status ? '：' + r.stderr : ''));
const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
ok(m.source_build === '20261228', 'manifest 寫了來源建置日期');
ok(/OpenStreetMap/.test(m.attribution), 'manifest 寫了 OpenStreetMap 標示');
ok(m.regions.length === regions.length, `每區都有：${m.regions.length} 區`);
ok(m.regions.every(x => {
  const buf = fs.readFileSync(path.join(out, x.file));
  return x.bytes === buf.length && x.sha256 === crypto.createHash('sha256').update(buf).digest('hex');
}), '每區的大小和 SHA-256 與檔案相符');
ok(fs.readFileSync(path.join(out, 'kinmen.pmtiles'), 'utf8').includes('https://build.protomaps.com/20261228.pmtiles'), '來源用寫死日期的建置檔');
ok(regions.some(x => x.id === 'kinmen') && regions.some(x => x.id === 'matsu') && regions.some(x => x.id === 'penghu'), '金門、馬祖、澎湖都在');

const bad = run(path.join(tmp, 'bad'), { BAD_HEADER: '1' });
ok(bad.status !== 0, '檔頭不對就停下');
ok(!fs.existsSync(path.join(tmp, 'bad', 'manifest.json')), '檔頭不對時不寫 manifest');

const noDate = spawnSync(process.execPath, [SCRIPT, 'latest', out], { encoding: 'utf8' });
ok(noDate.status !== 0, '來源日期不是 8 位數字就停下（不可用 latest）');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? fail + ' FAIL' : 'ALL PASS'); process.exit(fail ? 1 : 0);
