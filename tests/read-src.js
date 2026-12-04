// v3.0 拆檔後讀原始碼用的共用小工具（執行長 11/27 諮詢第二節 C）：
// 傳入 index.html 的路徑，回傳「拆檔前長相」的字串：本機 css 的 <link> 換回 <style>…</style>，
// 本機 js 的 <script src> 依載入順序換回 <script>…</script>。還沒拆檔的版本原樣回傳。
// 用法：const readSrc = require('./read-src.js'); const s = readSrc('index.html');
const fs = require('fs');
const path = require('path');
module.exports = function readSrc(indexPath) {
  const p = path.resolve(indexPath || 'index.html');
  const dir = path.dirname(p);
  let html = fs.readFileSync(p, 'utf8');
  const local = u => !/^(https?:)?\/\//i.test(u) && !/\/vendor\//.test(u);
  const file = u => path.join(dir, u.split('?')[0].split('#')[0]);
  html = html.replace(/[ \t]*<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>\r?\n/gi, (m, u) =>
    local(u) && fs.existsSync(file(u)) ? '  <style>\r\n' + fs.readFileSync(file(u), 'utf8') + '  </style>\r\n' : m);
  const tags = [...html.matchAll(/[ \t]*<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*><\/script>\r?\n/gi)].filter(m => local(m[1]) && fs.existsSync(file(m[1])));
  if (tags.length) {
    const first = tags[0].index, last = tags[tags.length - 1];
    const end = last.index + last[0].length;
    const body = tags.map(m => fs.readFileSync(file(m[1]), 'utf8')).join('');
    html = html.slice(0, first) + '  <script>\r\n' + body + '  </script>\r\n' + html.slice(end);
  }
  return html;
};
