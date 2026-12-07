// 工項 58：緊急頁 AED 空狀態提示寫的更新符號，要跟按鈕實際的符號一樣（A-11 一符一義）
// 用法：node tests/aed-empty-icon.js index.html
const s = require(require('path').join(__dirname,'read-src.js'))(process.argv[2] || 'index.html');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const btn = (s.match(/class="[^"]*sos-aed-refresh[^"]*"[^>]*>([^<]*)</) || [])[1] || '';
const empty = (s.match(/尚無快取之 AED 資料，請點右上角「([^」]*)」/) || [])[1] || '';
ok(btn.trim().length > 0, `找到 AED 更新按鈕：${btn.trim()}`);
ok(empty.length > 0, `找到空狀態提示：${empty}`);
ok(btn.trim() === empty, '空狀態提示和按鈕寫的是同一個字樣');
ok(!s.includes('🔄 更新」或平時'), '空狀態提示不再寫 🔄');
console.log(fail ? fail + ' FAIL' : 'ALL PASS'); process.exit(fail ? 1 : 0);
