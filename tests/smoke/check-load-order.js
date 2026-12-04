// 靜態檢查（工程顧問 v3.0 諮詢條件）：JS 拆成多個 classic script 之後，函式宣告只會在「自己那個檔」裡提前（hoist），
// 不會跨檔。所以每個檔案載入當下就執行的程式（頂層敘述、IIFE、const X = foo()，以及它們再呼叫到的頂層函式），
// 只能用到同檔或更前面的檔案宣告的名稱；用到後面檔案才宣告的名稱，載入時就會 ReferenceError，緊急模式可能整個不能用（D-05）。
// 另外檢查：把 js/*.js 依 index.html 的載入順序串起來，整段能解析，且頂層名稱沒有重複宣告。
// v3.0 PR D 加上第 4 節：緊急模式（js/emergency.js）只靠 js/core.js，core.js 載入時不會出錯。
// 用法：node tests/smoke/check-load-order.js
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const ROOT = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };

// 1. 依 index.html 的順序列出本機（非 vendor）的 js
const files = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']\.\/(js\/[^"'?#]+\.js)(?:\?[^"']*)?["']/gi)].map(m => m[1]);
ok(files.length > 0, `index.html 載入 ${files.length} 個本機 js：${files.join('、')}`);
const srcs = files.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));
const asts = srcs.map((s, i) => acorn.parse(s, { ecmaVersion: 'latest', sourceType: 'script', locations: true, sourceFile: files[i] }));
ok(!!acorn.parse(srcs.join(''), { ecmaVersion: 'latest', sourceType: 'script' }), '依載入順序串起來能整段解析');

// 2. 每個檔案的頂層宣告
const declIn = new Map(); // 名稱 → 檔案序號
const fnNode = new Map(); // 頂層函式名稱 → { node, file }
const dups = [];
const names = p => !p ? [] : p.type === 'Identifier' ? [p.name] : p.type === 'ObjectPattern' ? p.properties.flatMap(q => names(q.type === 'RestElement' ? q.argument : q.value))
  : p.type === 'ArrayPattern' ? p.elements.flatMap(names) : p.type === 'AssignmentPattern' ? names(p.left) : p.type === 'RestElement' ? names(p.argument) : [];
asts.forEach((ast, i) => {
  for (const st of ast.body) {
    const ns = st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration' ? [st.id.name]
      : st.type === 'VariableDeclaration' ? st.declarations.flatMap(d => names(d.id)) : [];
    for (const n of ns) {
      if (declIn.has(n)) dups.push(`${n}（${files[declIn.get(n)]}、${files[i]}）`); else declIn.set(n, i);
    }
    if (st.type === 'FunctionDeclaration') fnNode.set(st.id.name, { node: st, file: i });
  }
});

ok(dups.length === 0, `頂層名稱都只宣告一次（共 ${declIn.size} 個）${dups.length ? '：' + dups.join('、') : ''}`);

// 3. 載入當下會執行的程式：走訪頂層敘述；遇到函式只有「立即呼叫」才往裡面走；呼叫到頂層函式就順著走進它的函式本體
const problems = [];
const IMMEDIATE_CALLBACK = new Set(['forEach', 'map', 'filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'reduce', 'reduceRight', 'sort', 'flatMap', 'from', 'replace', 'replaceAll']);
function walk(node, at, ctx, seen) {
  if (!node || typeof node.type !== 'string') return;
  switch (node.type) {
    case 'FunctionDeclaration': return; // 宣告本身不執行
    case 'FunctionExpression': case 'ArrowFunctionExpression': case 'ClassExpression': return; // 沒有立即呼叫就不執行
    case 'CallExpression': case 'NewExpression': {
      const c = node.callee;
      if (c.type === 'FunctionExpression' || c.type === 'ArrowFunctionExpression') walkFnBody(c, at, ctx + '（IIFE）', seen);
      else walk(c, at, ctx, seen);
      // 當參數傳進去、會當場執行的 callback（forEach、map、new Promise 等）也要往裡追（工程顧問 PR 94 建議）
      const runsNow = (node.type === 'NewExpression' && c.type === 'Identifier' && c.name === 'Promise')
        || (c.type === 'MemberExpression' && !c.computed && IMMEDIATE_CALLBACK.has(c.property.name));
      if (runsNow) node.arguments.forEach(a => { if (a.type === 'FunctionExpression' || a.type === 'ArrowFunctionExpression') walkFnBody(a, at, ctx + ' → ' + (c.property ? c.property.name : 'Promise') + ' 的 callback', seen); });
      if (c.type === 'Identifier' && fnNode.has(c.name) && fnNode.get(c.name).file <= at) {
        const key = c.name + '@' + at;
        if (!seen.has(key)) { seen.add(key); walkFnBody(fnNode.get(c.name).node, at, ctx + ' → ' + c.name + '()', seen); }
      }
      node.arguments.forEach(a => walk(a, at, ctx, seen));
      return;
    }
    case 'Identifier': {
      const j = declIn.get(node.name);
      if (j !== undefined && j > at) problems.push(`${files[at]} 載入時（${ctx}，第 ${node.loc.start.line} 行附近）用到 ${files[j]} 才宣告的 ${node.name}`);
      return;
    }
    case 'MemberExpression': walk(node.object, at, ctx, seen); if (node.computed) walk(node.property, at, ctx, seen); return;
    case 'Property': case 'MethodDefinition': case 'PropertyDefinition': if (node.computed) walk(node.key, at, ctx, seen); walk(node.value, at, ctx, seen); return;
    case 'LabeledStatement': walk(node.body, at, ctx, seen); return;
    case 'BreakStatement': case 'ContinueStatement': return;
    case 'VariableDeclarator': walk(node.init, at, ctx, seen); walkPattern(node.id, at, ctx, seen); return;
  }
  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'start' || k === 'end') continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach(x => walk(x, at, ctx, seen)); else if (v && typeof v.type === 'string') walk(v, at, ctx, seen);
  }
}
function walkPattern(p, at, ctx, seen) { // 只走預設值，名稱本身是宣告
  if (!p) return;
  if (p.type === 'AssignmentPattern') { walkPattern(p.left, at, ctx, seen); walk(p.right, at, ctx, seen); }
  else if (p.type === 'ObjectPattern') p.properties.forEach(q => { if (q.computed) walk(q.key, at, ctx, seen); walkPattern(q.type === 'RestElement' ? q.argument : q.value, at, ctx, seen); });
  else if (p.type === 'ArrayPattern') p.elements.forEach(e => walkPattern(e, at, ctx, seen));
  else if (p.type === 'RestElement') walkPattern(p.argument, at, ctx, seen);
}
function walkFnBody(fn, at, ctx, seen) {
  fn.params.forEach(p => walkPattern(p, at, ctx, seen));
  walk(fn.body, at, ctx, seen);
}
asts.forEach((ast, i) => { const seen = new Set(); ast.body.forEach(st => walk(st, i, '頂層', seen)); });
ok(problems.length === 0, '每個檔案載入當下只用到同檔或更前面檔案宣告的名稱');
problems.forEach(p => console.log('  - ' + p));

// 4. 緊急模式獨立（v3.0 PR D，工程顧問條件 1、災防顧問條件 2）
//   4a. 載入順序固定：core.js → emergency.js → 其他
//   4b. emergency.js 裡用到的所有名稱（包括函式裡面）只能來自 core.js 或 emergency.js；要用平時功能一律寫 callOptional('名稱')
//   4c. callOptional('名稱') 的名稱要真的是其他檔的頂層函式（打錯字就會默默失效）
//   4d. 緊急模式畫面上的 onclick 等，只能呼叫 core／emergency 的函式；平時功能的按鈕列在 EM_AREA_OPTIONAL，壞掉時只影響那顆按鈕
//   4b'. core.js 只能用到自己的名稱
//   4e. core.js 載入當下不碰畫面、不連網、不會丟錯：頂層只有宣告；初始值只能呼叫 readStored／readStoredJson
const CORE = files.indexOf('js/core.js'), EM = files.indexOf('js/emergency.js');
ok(CORE === 0 && EM === 1, `載入順序是 core.js → emergency.js → 其他（目前：${files.slice(0, 2).join(' → ')}）`);
if (CORE === 0 && EM === 1) {
  const emOk = n => { const j = declIn.get(n); return j === undefined || j === CORE || j === EM; }; // undefined：瀏覽器或外部函式庫的名稱
  // 簡易作用域：函式參數、區塊裡的 let／const／function、catch 參數都算區域名稱
  const bad = new Map();
  const declsOf = body => {
    const out = new Set();
    for (const st of body) {
      if (st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') out.add(st.id.name);
      if (st.type === 'VariableDeclaration') st.declarations.forEach(d => names(d.id).forEach(n => out.add(n)));
    }
    return out;
  };
  const varsIn = (node, out = new Set()) => { // 函式裡所有 var（會提升到整個函式）
    if (!node || typeof node.type !== 'string') return out;
    if (node !== null && (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression')) return out;
    if (node.type === 'VariableDeclaration' && node.kind === 'var') node.declarations.forEach(d => names(d.id).forEach(n => out.add(n)));
    for (const k of Object.keys(node)) { if (k === 'loc') continue; const v = node[k]; if (Array.isArray(v)) v.forEach(x => varsIn(x, out)); else if (v && typeof v.type === 'string') varsIn(v, out); }
    return out;
  };
  function strict(node, scopes) {
    if (!node || typeof node.type !== 'string') return;
    const local = n => scopes.some(sc => sc.has(n));
    switch (node.type) {
      case 'Identifier':
        if (!local(node.name) && !allowed(node.name)) bad.set(node.name, `${files[declIn.get(node.name)]}（${checking} 第 ${node.loc.start.line} 行）`);
        return;
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        const sc = new Set();
        if (node.id && node.type === 'FunctionExpression') sc.add(node.id.name);
        node.params.forEach(p => names(p).forEach(n => sc.add(n)));
        if (node.body.type === 'BlockStatement') { declsOf(node.body.body).forEach(n => sc.add(n)); varsIn(node.body).forEach(n => sc.add(n)); }
        const inner = [...scopes, sc];
        node.params.forEach(p => strictPattern(p, inner));
        if (node.body.type === 'BlockStatement') node.body.body.forEach(st => strict(st, inner)); else strict(node.body, inner);
        return;
      }
      case 'BlockStatement': case 'Program': { const inner = [...scopes, declsOf(node.body)]; node.body.forEach(st => strict(st, inner)); return; }
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': {
        const sc = new Set(); const init = node.init || node.left;
        if (init && init.type === 'VariableDeclaration') init.declarations.forEach(d => names(d.id).forEach(n => sc.add(n)));
        const inner = [...scopes, sc];
        for (const k of ['init', 'left', 'test', 'update', 'right', 'body']) if (node[k]) strict(node[k], inner);
        return;
      }
      case 'CatchClause': { const sc = new Set(node.param ? names(node.param) : []); strict(node.body, [...scopes, sc]); return; }
      case 'VariableDeclarator': strictPattern(node.id, scopes); strict(node.init, scopes); return;
      case 'MemberExpression': strict(node.object, scopes); if (node.computed) strict(node.property, scopes); return;
      case 'Property': case 'MethodDefinition': case 'PropertyDefinition': if (node.computed) strict(node.key, scopes); strict(node.value, scopes); return;
      case 'LabeledStatement': strict(node.body, scopes); return;
      case 'BreakStatement': case 'ContinueStatement': return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach(x => strict(x, scopes)); else if (v && typeof v.type === 'string') strict(v, scopes);
    }
  }
  function strictPattern(p, scopes) {
    if (!p) return;
    if (p.type === 'AssignmentPattern') { strictPattern(p.left, scopes); strict(p.right, scopes); }
    else if (p.type === 'ObjectPattern') p.properties.forEach(q => { if (q.computed) strict(q.key, scopes); strictPattern(q.type === 'RestElement' ? q.argument : q.value, scopes); });
    else if (p.type === 'ArrayPattern') p.elements.forEach(e => strictPattern(e, scopes));
    else if (p.type === 'RestElement') strictPattern(p.argument, scopes);
  }
  let allowed = emOk, checking = 'emergency.js';
  asts[EM].body.forEach(st => strict(st, []));
  ok(bad.size === 0, `emergency.js 只用到 core.js 和自己的名稱${bad.size ? '：' + [...bad].map(([n, w]) => `${n} 來自 ${w}`).join('、') : ''}`);
  // core.js 更嚴格：只能用自己的名稱（工程顧問 PR 95 建議）
  bad.clear(); allowed = n => { const j = declIn.get(n); return j === undefined || j === CORE; }; checking = 'core.js';
  asts[CORE].body.forEach(st => strict(st, []));
  ok(bad.size === 0, `core.js 只用到自己的名稱${bad.size ? '：' + [...bad].map(([n, w]) => `${n} 來自 ${w}`).join('、') : ''}`);

  const optional = [...srcs[EM].matchAll(/\bcallOptional\(\s*'([A-Za-z_$][\w$]*)'/g)].map(m => m[1]);
  const notFn = optional.filter(n => !fnNode.has(n) || fnNode.get(n).file <= EM);
  ok(optional.length > 0 && notFn.length === 0, `callOptional 的 ${optional.length} 個名稱都是其他檔的頂層函式${notFn.length ? '：找不到 ' + notFn.join('、') : ''}`);

  // 緊急模式畫面：緊急頁、應變計畫頁（醫療卡、聯絡人、集合點）、緊急鍵、結束鍵、回到緊急頁、平安 QR、名詞說明、全螢幕閃光
  const EM_AREAS = [['<div id="guide-sop-pane"', '<div id="tab-camp"'], ['<button id="btn-emergency-mode"', '</button>'], ['<button id="btn-em-end"', '</button>'],
    ['<button id="btn-em-back"', '</button>'], ['<div id="qr-modal"', '<div id="plan-print-modal"'], ['<div id="term-help-modal"', '</div>\n  </div>'], ['<div id="sos-flash-overlay"', '</div>']];
  // 緊急模式畫面上、但屬於平時功能的按鈕：那個檔壞掉時只有這顆按鈕沒反應，不影響緊急模式
  const EM_AREA_OPTIONAL = ['openContactModal', 'loadNearbyAeds', 'saveDecisionProfile', 'saveReunifyPlan', 'completeFamilyDrill', 'openPlanPrintModal'];
  const htmlN = html.replace(/\r\n/g, '\n');
  const handlerBad = new Set(), areaMissing = [];
  for (const [a, b] of EM_AREAS) {
    const i = htmlN.indexOf(a); if (i < 0) { areaMissing.push(a); continue; }
    const seg = htmlN.slice(i, htmlN.indexOf(b, i + a.length) + b.length);
    for (const m of seg.matchAll(/\son[a-z]+="([^"]*)"/g)) {
      const ids = new Set(); strictCollect(acorn.parse(m[1], { ecmaVersion: 'latest' }), ids);
      ids.forEach(n => { if (!emOk(n) && !EM_AREA_OPTIONAL.includes(n)) handlerBad.add(n); });
    }
  }
  function strictCollect(node, out) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'Identifier') { out.add(node.name); return; }
    if (node.type === 'MemberExpression') { strictCollect(node.object, out); if (node.computed) strictCollect(node.property, out); return; }
    for (const k of Object.keys(node)) { if (k === 'loc') continue; const v = node[k]; if (Array.isArray(v)) v.forEach(x => strictCollect(x, out)); else if (v && typeof v.type === 'string') strictCollect(v, out); }
  }
  ok(areaMissing.length === 0, `找得到緊急模式畫面的 ${EM_AREAS.length} 個區塊${areaMissing.length ? '：找不到 ' + areaMissing.join('、') : ''}`);
  ok(handlerBad.size === 0, `緊急模式畫面上的按鈕只呼叫 core／emergency 的函式${handlerBad.size ? '：' + [...handlerBad].map(n => `${n}（${files[declIn.get(n)]}）`).join('、') : ''}`);
  const optMissing = EM_AREA_OPTIONAL.filter(n => !fnNode.has(n) || fnNode.get(n).file <= EM);
  ok(optMissing.length === 0, `EM_AREA_OPTIONAL 列的都是其他檔的函式${optMissing.length ? '：' + optMissing.join('、') : ''}`);

  const SAFE_LOAD = new Set(['readStored', 'readStoredJson']);
  const coreBad = [];
  const FORBIDDEN = new Set(['document', 'window', 'navigator', 'localStorage', 'sessionStorage', 'fetch', 'XMLHttpRequest', 'indexedDB', 'caches', 'JSON', 'setTimeout', 'setInterval']);
  function coreEager(node, line) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return; // 沒呼叫就不執行（呼叫在下面就擋掉）
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      if (!(node.type === 'CallExpression' && node.callee.type === 'Identifier' && SAFE_LOAD.has(node.callee.name))) coreBad.push(`第 ${line} 行載入時呼叫了 ${node.callee.name || (node.callee.property && node.callee.property.name) || '函式'}`);
    }
    if (node.type === 'Identifier' && FORBIDDEN.has(node.name)) coreBad.push(`第 ${line} 行載入時用到 ${node.name}`);
    if (node.type === 'MemberExpression') { coreEager(node.object, line); if (node.computed) coreEager(node.property, line); return; }
    if (node.type === 'Property') { if (node.computed) coreEager(node.key, line); coreEager(node.value, line); return; }
    for (const k of Object.keys(node)) { if (k === 'loc') continue; const v = node[k]; if (Array.isArray(v)) v.forEach(x => coreEager(x, line)); else if (v && typeof v.type === 'string') coreEager(v, line); }
  }
  for (const st of asts[CORE].body) {
    if (st.type === 'FunctionDeclaration') continue;
    if (st.type !== 'VariableDeclaration') { coreBad.push(`第 ${st.loc.start.line} 行有會執行的敘述（${st.type}）`); continue; }
    st.declarations.forEach(d => coreEager(d.init, st.loc.start.line));
  }
  ok(coreBad.length === 0, `core.js 載入當下只有宣告，初始值只呼叫 readStored／readStoredJson${coreBad.length ? '：' + coreBad.join('；') : ''}`);
  // readStored／readStoredJson 本身不能丟錯：整個函式本體包在 try 裡
  const safeBad = [...SAFE_LOAD].filter(n => { const f = fnNode.get(n); return !f || f.file !== CORE || f.node.body.body.length !== 1 || f.node.body.body[0].type !== 'TryStatement' || !f.node.body.body[0].handler; });
  ok(safeBad.length === 0, `readStored／readStoredJson 在 core.js，整個本體包在 try 裡${safeBad.length ? '：' + safeBad.join('、') : ''}`);
}

console.log(fail ? `${fail} FAIL` : 'ALL PASS');
process.exit(fail ? 1 : 0);
