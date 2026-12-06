// 後端 v1.11：AI 辨識金鑰只能設定一次、照片大小上限（審查檔 V6）
// 用法：node tests/gas-gemini-limits.js（載入真的 gas/Code.gs，模擬 PropertiesService 與 UrlFetchApp）
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');
let props = {}, fetches = [];
const ctx = {
  console,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
  UrlFetchApp: { fetch: (url, opt) => { fetches.push({ url, opt }); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"name":"水"}' }] } }] }) }; } },
};
vm.createContext(ctx); vm.runInContext(src, ctx);
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const reset = () => { props = {}; fetches = []; };

// 1 第一次設定成功
reset(); let r = ctx.setGeminiKeyOnce('AIzaTEST_key-123');
ok(r.ok && r.hasGeminiKey && props.GEMINI_API_KEY === 'AIzaTEST_key-123', '首次設定成功');
// 2 已有金鑰不能覆蓋，也不能清空
r = ctx.setGeminiKeyOnce('OTHERKEY');
ok(!r.ok && r.code === 'GEMINI_KEY_EXISTS' && props.GEMINI_API_KEY === 'AIzaTEST_key-123', '已有金鑰不能覆蓋');
r = ctx.setGeminiKeyOnce('');
ok(!r.ok && props.GEMINI_API_KEY === 'AIzaTEST_key-123', '已有金鑰不能清空');
ok(/[一-鿿]/.test(r.error) && !/[A-Za-z]{6,}/.test(r.error.replace('GEMINI_API_KEY', '')), '訊息白話中文');
// 3 格式不對不寫入
reset(); r = ctx.setGeminiKeyOnce('abc def'); ok(!r.ok && r.code === 'INVALID_KEY' && !props.GEMINI_API_KEY, '含空白拒收');
r = ctx.setGeminiKeyOnce('=SUM(A1)'); ok(!r.ok && !props.GEMINI_API_KEY, '公式字元拒收');
r = ctx.setGeminiKeyOnce('a'.repeat(201)); ok(!r.ok && !props.GEMINI_API_KEY, '過長拒收');
r = ctx.setGeminiKeyOnce('   '); ok(!r.ok && r.code === 'INVALID_KEY' && !props.GEMINI_API_KEY, '空白拒收');
// 4 照片大小
reset(); props.GEMINI_API_KEY = 'K';
const big = 'data:image/jpeg;base64,' + 'A'.repeat(2000001);
r = ctx.recognizeItemLabelByGemini(big, '水'); ok(!r.ok && r.code === 'IMAGE_TOO_LARGE' && fetches.length === 0, '過大照片不送 Gemini');
r = ctx.recognizeItemLabelByGemini('data:image/jpeg;base64,' + 'A'.repeat(2000000), '水'); ok(r.ok && fetches.length === 1, '剛好上限照常辨識');
fetches = [];
r = ctx.recognizeItemLabelByGemini('data:image/jpeg;base64,AB<script>', '水'); ok(!r.ok && r.code === 'INVALID_IMAGE' && fetches.length === 0, '非 base64 拒收');
// 5 參考品名截短
fetches = [];
ctx.recognizeItemLabelByGemini('data:image/jpeg;base64,QUJD', '長'.repeat(300));
const body = JSON.parse(fetches[0].opt.payload); const prompt = body.contents[0].parts[0].text;
ok((prompt.match(/長/g) || []).length === 50, '參考品名最多 50 字');
// 6 沒金鑰照舊
reset(); r = ctx.recognizeItemLabelByGemini('data:image/jpeg;base64,QUJD', '水'); ok(!r.ok && r.noKey, '沒金鑰照舊');
// 7 版本
ok(/BACKEND_VERSION = 'v1\.(1[1-9]|[2-9]\d)'/.test(src), '版本 v1.11 以後');
console.log(fail ? 'FAILED' : 'ALL PASS', 'pass', pass, 'fail', fail);
process.exit(fail ? 1 : 0);
