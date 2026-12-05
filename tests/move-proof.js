// 用法：node move-proof.js <repo> <舊 git ref> [新 git ref，省略就是工作目錄]
// v3.0 PR D 搬移證明（執行長 12/04）：把新舊版本 index.html 依序載入的本機 js 都切成「頂層敘述＋前面的註解」小段，
// 比對每一段原文。印出：哪些段落原封不動搬到別的檔、哪些段落有改（附逐行差異）、哪些是新增或刪掉。
const { execSync } = require('child_process'); const fs = require('fs'); const path = require('path');
const [REPO, OLD, NEW] = process.argv.slice(2);
const acorn = require(path.join(REPO, 'node_modules/acorn'));
const read = (ref, f) => ref ? execSync(`git -C ${REPO} show ${ref}:${f}`, { encoding: 'utf8', maxBuffer: 1 << 26 }) : fs.readFileSync(path.join(REPO, f), 'utf8');
const names = p => !p ? [] : p.type === 'Identifier' ? [p.name] : p.type === 'ObjectPattern' ? p.properties.flatMap(q => names(q.type === 'RestElement' ? q.argument : q.value)) : p.type === 'ArrayPattern' ? p.elements.flatMap(names) : p.type === 'AssignmentPattern' ? names(p.left) : p.type === 'RestElement' ? names(p.argument) : [];
function chunks(ref) {
  const html = read(ref, 'index.html');
  const files = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']\.\/(js\/[^"'?#]+\.js)/gi)].map(m => m[1]);
  const out = [];
  for (const f of files) {
    const src = read(ref, f).replace(/\r\n/g, '\n'); const ast = acorn.parse(src, { ecmaVersion: 'latest', locations: true }); let prev = 0;
    ast.body.forEach((st, i) => {
      const text = src.slice(prev, st.end).replace(/[ \t]+$/gm, '').replace(/^\n+/, ''); prev = st.end;
      const ns = st.type === 'FunctionDeclaration' ? [st.id.name] : st.type === 'VariableDeclaration' ? st.declarations.flatMap(d => names(d.id)) : [];
      out.push({ file: f, line: st.loc.start.line, key: ns.length ? ns.join(',') : src.slice(st.start).split('\n')[0].slice(0, 32).trim(), text });
    });
  }
  return { files, out };
}
const A = chunks(OLD), B = chunks(NEW);
console.log('舊：' + A.files.join(' → ')); console.log('新：' + B.files.join(' → '));
const pool = new Map(); A.out.forEach(c => { if (!pool.has(c.text)) pool.set(c.text, []); pool.get(c.text).push(c); });
const moved = {}, same = {}, changed = [];
for (const c of B.out) {
  const hit = pool.get(c.text);
  if (hit && hit.length) { const o = hit.shift(); const k = `${o.file} → ${c.file}`; if (o.file === c.file) same[k] = (same[k] || 0) + 1; else (moved[k] = moved[k] || []).push(c.key); }
  else changed.push(c);
}
const leftover = [...pool.values()].flat();
console.log(`\n原封不動（同一個檔）：${Object.values(same).reduce((a, b) => a + b, 0)} 段`);
for (const [k, v] of Object.entries(same)) console.log(`  ${k}：${v} 段`);
console.log(`\n原封不動搬到別的檔：${Object.values(moved).reduce((a, b) => a + b.length, 0)} 段`);
for (const [k, v] of Object.entries(moved)) console.log(`  ${k}（${v.length}）：${v.join('、')}`);
console.log(`\n有改的段落：新版 ${changed.length} 段、舊版 ${leftover.length} 段`);
const diff = (a, b) => { // 逐行 LCS
  const x = a.split('\n'), y = b.split('\n'), m = x.length, n = y.length, L = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const o = []; let i = 0, j = 0;
  while (i < m || j < n) { if (i < m && j < n && x[i] === y[j]) { i++; j++; } else if (j < n && (i >= m || L[i][j + 1] >= L[i + 1][j])) o.push('    + ' + y[j++]); else o.push('    - ' + x[i++]); }
  return o.join('\n');
};
const common = (x, y) => { const sx = new Set(x.split('\n')); return y.split('\n').filter(l => sx.has(l)).length; };
const pairs = new Map(); // 新段落 → 舊段落；舊段落各自挑同名、內容最像的新段落
for (const o of [...leftover]) {
  const cands = changed.filter(c => c.key === o.key && !pairs.has(c));
  if (!cands.length) continue;
  const c = cands.sort((p, q) => common(o.text, q.text) - common(o.text, p.text))[0];
  pairs.set(c, o); leftover.splice(leftover.indexOf(o), 1);
}
for (const c of changed) {
  const o = pairs.get(c);
  if (o) console.log(`\n  ~ ${c.key}：${o.file}:${o.line} → ${c.file}:${c.line}\n${diff(o.text, c.text)}`);
  else console.log(`\n  + 新增 ${c.key}（${c.file}:${c.line}）\n${c.text.split('\n').map(l => '    + ' + l).join('\n')}`);
}
for (const o of leftover) console.log(`\n  - 刪掉 ${o.key}（${o.file}:${o.line}）\n${o.text.split('\n').map(l => '    - ' + l).join('\n')}`);
