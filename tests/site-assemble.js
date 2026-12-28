// 第 10 批 3b：發布用的網站資料夾只放 App 需要的檔、預存清單的檔都在；離線地圖核對抓得到大小、SHA-256、檔頭不符與多出的檔
// 用法：node tests/site-assemble.js（不連網）
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8' });

const site = path.join(tmp, '_site');
const a = node([path.join(ROOT, 'tools', 'site', 'assemble.js'), site]);
ok(a.status === 0, '組網站正常結束' + (a.status ? '：' + a.stderr : ''));
for (const f of ['index.html', 'sw.js', 'manifest.json', 'js/core.js', 'css/app.css', 'vendor/leaflet-1.9.4/leaflet.js']) ok(fs.existsSync(path.join(site, f)), `有 ${f}`);
for (const f of ['tests', 'tools', '.github', 'gas', 'gas-backup', 'docs', 'node_modules', 'package.json', 'CLAUDE.md', 'CHANGELOG.md']) ok(!fs.existsSync(path.join(site, f)), `沒有放 ${f}`);
ok(fs.readFileSync(path.join(site, 'index.html')).equals(fs.readFileSync(path.join(ROOT, 'index.html'))), 'index.html 和原檔一模一樣');

// 離線地圖核對
const maps = path.join(tmp, 'maps'); fs.mkdirSync(maps);
const mk = (name, body) => { fs.writeFileSync(path.join(maps, name), body); const b = Buffer.from(body); return { id: name.replace('.pmtiles', ''), name, file: name, bytes: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') }; };
const regions = [mk('kinmen.pmtiles', 'PMTiles-fake-kinmen'), mk('matsu.pmtiles', 'PMTiles-fake-matsu')];
const writeManifest = (rs) => fs.writeFileSync(path.join(maps, 'manifest.json'), JSON.stringify({ format: 1, source_build: '20261228', regions: rs }));
const verify = () => node([path.join(ROOT, 'tools', 'offline-map', 'verify.js'), maps]);
writeManifest(regions);
ok(verify().status === 0, '檔案都對時核對通過');
fs.writeFileSync(path.join(maps, 'matsu.pmtiles'), 'PMTiles-fake-matsX');
ok(verify().status !== 0, 'SHA-256 不符時停下');
fs.writeFileSync(path.join(maps, 'matsu.pmtiles'), 'PMTiles-fake-matsu');
fs.writeFileSync(path.join(maps, 'extra.pmtiles'), 'PMTiles');
ok(verify().status !== 0, '多出 manifest 沒列的檔時停下');
fs.rmSync(path.join(maps, 'extra.pmtiles'));
writeManifest([{ ...regions[0], bytes: 1 }, regions[1]]);
ok(verify().status !== 0, '大小不符時停下');
fs.writeFileSync(path.join(maps, 'kinmen.pmtiles'), 'NOTPMTL-fake-kinmen');
writeManifest([mk('kinmen.pmtiles', 'NOTPMTL-fake-kinmen'), regions[1]]);
ok(verify().status !== 0, '檔頭不對時停下');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? fail + ' FAIL' : 'ALL PASS'); process.exit(fail ? 1 : 0);
