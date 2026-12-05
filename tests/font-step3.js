// 字級第 3 步（工項 53）：平時模式頂部列兩排、兩顆按鈕至少 48px；緊急模式頂部列不變；切進緊急模式再切回來會恢復兩排
// 用法：在 repo 目錄起 python3 -m http.server 8765，再 node tests/font-step3.js
const { chromium } = require('playwright');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const measure = p => p.evaluate(() => {
  const tb = document.querySelector('.top-bar'); const r = tb.getBoundingClientRect();
  const q = s => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, h: b.height, w: b.width }; };
  return {
    h: r.height, display: getComputedStyle(tb).display,
    title: q('.brand-title-row'), status: q('.status-inline'), em: q('#btn-emergency-mode'), sync: q('#btn-sync'), end: q('#btn-em-end'),
    dot: q('.status-dot'), sw: document.documentElement.scrollWidth
  };
});
const twoRows = (m) => m.title && m.status && m.em && m.sync &&
  m.status.top >= m.title.bottom - 1 && m.em.top >= m.title.bottom - 1 &&   // 第二排在站名下面
  Math.abs((m.em.top + m.em.bottom) / 2 - (m.status.top + m.status.bottom) / 2) < 12 && // 狀態和按鈕同一排
  Math.abs(m.em.top - m.sync.top) < 2;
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
      let m = await measure(p);
      ok(m.display === 'grid', `${tag} 平時模式頂部列用 grid`);
      ok(twoRows(m), `${tag} 頂部列兩排：站名一排，連線狀態和兩顆按鈕一排`);
      ok(m.em.h >= 48 && m.sync.h >= 48, `${tag} 緊急應變 ${Math.round(m.em.h)}px、同步 ${Math.round(m.sync.h)}px 都 ≥48px`);
      ok(!m.dot, `${tag} 狀態中間的「·」藏起來`);
      ok(m.h <= 110, `${tag} 頂部列高 ${Math.round(m.h)}px（原本三層 118px）`);
      ok(m.sw <= w, `${tag} 沒有橫向捲動`);
      // 進緊急模式：頂部列只剩結束應變，排法跟原本一樣（flex）
      await p.evaluate(() => toggleEmergencyMode()); await p.waitForTimeout(500);
      const e = await measure(p);
      ok(e.display === 'flex', `${tag} 緊急模式頂部列維持 flex（不套用新排法）`);
      ok(e.end && e.end.h >= 68, `${tag} 緊急模式「結束應變」還在、≥68px（${e.end && Math.round(e.end.h)}）`);
      ok(!e.em && !e.sync && !e.status, `${tag} 緊急模式不顯示緊急應變、同步、連線狀態`);
      // 切回平時模式：恢復兩排
      await p.evaluate(() => { const ex = window.exitEmergencyMode || null; if (ex) ex(); else toggleEmergencyMode(); });
      await p.waitForTimeout(500);
      if (!fsUp) await p.evaluate(() => document.documentElement.classList.remove('fs-up'));
      m = await measure(p);
      ok(m.display === 'grid' && twoRows(m) && m.em.h >= 48, `${tag} 切回平時模式後恢復兩排、按鈕 ≥48px`);
      ok(errs.length === 0, `${tag} 沒有頁面錯誤 ${errs.join(';')}`);
      await p.close();
    }
  }
  await b.close();
  console.log(fail ? fail + ' FAIL' : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
