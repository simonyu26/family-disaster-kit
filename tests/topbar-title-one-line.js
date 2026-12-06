// 頂部列站名只佔一行（PR 79 合併後補測，工程顧問要求）：平時模式 360／390 寬 × 115%／100%，站名 h1 一行、版號和站名同一排、沒有橫向捲動
// 用法：在 repo 目錄起 python3 -m http.server 8765，再 node tests/topbar-title-one-line.js
const { chromium } = require('playwright');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[360, 640], [360, 800], [390, 844]]) {
    for (const fsUp of [true, false]) {
      const tag = `${w}x${h} ${fsUp ? '115%' : '100%'}`;
      const p = await b.newPage({ viewport: { width: w, height: h } });
      const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.route(/^https?:\/\/(?!localhost)/, r => r.abort());
      await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(1200);
      if (!fsUp) await p.evaluate(() => document.documentElement.classList.remove('fs-up'));
      const m = await p.evaluate(() => {
        const h1 = document.querySelector('.top-bar .brand-title-row h1'); const pill = document.getElementById('app-version-pill');
        const r = h1.getBoundingClientRect(); const cs = getComputedStyle(h1);
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
        const rects = h1.getClientRects().length; const range = document.createRange(); range.selectNodeContents(h1);
        const tops = new Set([...range.getClientRects()].map(x => Math.round(x.top)));
        const pr = pill && pill.offsetParent ? pill.getBoundingClientRect() : null;
        return { h: r.height, lh, lines: tops.size, rects, text: h1.innerText, pillTop: pr && pr.top, pillBottom: pr && pr.bottom, top: r.top, bottom: r.bottom,
          em: document.body.classList.contains('emergency-mode'), sw: document.documentElement.scrollWidth };
      });
      ok(!m.em, `${tag} 在平時模式`);
      ok(m.lines === 1 && m.h < m.lh * 1.5, `${tag} 站名「${m.text}」只佔一行（${m.lines} 行、高 ${Math.round(m.h)}px、行高 ${Math.round(m.lh)}px）`);
      ok(m.pillTop === null || (m.pillTop < m.bottom && m.pillBottom > m.top), `${tag} 版號跟站名在同一排`);
      ok(m.sw <= w, `${tag} 沒有橫向捲動`);
      ok(errs.length === 0, `${tag} 沒有頁面錯誤${errs.length ? '：' + errs[0] : ''}`);
      await p.close();
    }
  }
  await b.close();
  console.log(fail ? `${fail} FAIL` : 'ALL PASS'); process.exit(fail ? 1 : 0);
})();
