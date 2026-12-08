// 靜態檢查（工程顧問 v3.0 諮詢條件）：JS 拆成多個 classic script 之後，函式宣告只會在「自己那個檔」裡提前（hoist），
// 不會跨檔。所以每個檔案載入當下就執行的程式（頂層敘述、IIFE、const X = foo()，以及它們再呼叫到的頂層函式），
// 只能用到同檔或更前面的檔案宣告的名稱；用到後面檔案才宣告的名稱，載入時就會 ReferenceError，緊急模式可能整個不能用（D-05）。
// 另外檢查：把 js/*.js 依 index.html 的載入順序串起來，整段能解析，且頂層名稱沒有重複宣告。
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
function walk(node, at, ctx, seen) {
  if (!node || typeof node.type !== 'string') return;
  switch (node.type) {
    case 'FunctionDeclaration': return; // 宣告本身不執行
    case 'FunctionExpression': case 'ArrowFunctionExpression': case 'ClassExpression': return; // 沒有立即呼叫就不執行
    case 'CallExpression': case 'NewExpression': {
      const c = node.callee;
      if (c.type === 'FunctionExpression' || c.type === 'ArrowFunctionExpression') walkFnBody(c, at, ctx + '（IIFE）', seen);
      else walk(c, at, ctx, seen);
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

console.log(fail ? `${fail} FAIL` : 'ALL PASS');
process.exit(fail ? 1 : 0);
