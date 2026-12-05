// 字級第 4 步（工項 54）：營火頁呼吸鍵在首屏內、小按鈕至少 48px、不再寫「下面的營火」、沒有橫向捲動
// 用法：在 repo 目錄起 python3 -m http.server 8765，再 node tests/font-step4.js
const { chromium } = require('playwright');
const fs = require('fs');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const src = require(require('path').join(__dirname,'read-src.js'))('index.html');
  ok(!src.includes('下面的營火'), '原始碼不再出現「下面的營火」');
  // 營火卡搬到森森上面後，森森的陪伴語都不能再講「下面／下方」（工程顧問 11/27）
  const q = src.slice(src.indexOf('const PFA_COMPANION_QUOTES'), src.indexOf('];', src.indexOf('const PFA_COMPANION_QUOTES')));
  ok(q.length > 50 && !/下面|下方/.test(q), '森森的陪伴語（PFA_COMPANION_QUOTES）沒有「下面」「下方」');
  const b = await chromium.launch();
  for (const [w, h] of [[360, 640], [360, 800], [390, 844]]) {
    for (const fsUp of [true, false]) {
      const tag = `${w}x${h} ${fsUp ? '115%' : '100%'}`;
      const p = await b.newPage({ viewport: { width: w, height: h } });
      const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.route(/^https?:\/\/(?!localhost)/, r => r.abort());
      await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(1200);
      if (!fsUp) await p.evaluate(() => document.documentElement.classList.remove('fs-up'));
      await p.evaluate(() => { document.querySelectorAll('.toast').forEach(e => e.remove()); switchTab('camp'); window.scrollTo(0, 0); });
      await p.waitForTimeout(400);
      const r = await p.evaluate(() => {
        const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
        const bt = document.getElementById('btn-breath-toggle').getBoundingClientRect();
        const pane = document.getElementById('camp-fire-pane');
        const order = [...pane.children].filter(e => e.offsetParent).map(e => e.classList.contains('guide-capsule') ? 'capsule' : (e.querySelector('#btn-breath-toggle') ? 'breath' : 'other'));
        const quote = document.getElementById('pfa-companion-quote').textContent;
        return { navTop: nav.top, btTop: bt.top, btBot: bt.bottom, order, quote, sw: document.documentElement.scrollWidth };
      });
      ok(r.btTop >= 0 && r.btBot <= r.navTop, `${tag} 呼吸鍵完整在首屏、不被導覽列擋住（底 ${Math.round(r.btBot)} ≤ 導覽 ${Math.round(r.navTop)}）`);
      ok(r.order.indexOf('breath') < r.order.indexOf('capsule'), `${tag} 營火靜心卡在森森膠囊上面`);
      ok(!r.quote.includes('下面'), `${tag} 森森的話沒有「下面」`);
      ok(r.sw <= w, `${tag} 沒有橫向捲動（${r.sw}）`);
      // 小按鈕：營火頁三顆 + 物資頁一顆 + 情報頁兩顆
      const mini = async () => p.evaluate(() => [...document.querySelectorAll('.btn-mini')].filter(e => e.offsetParent).map(e => {
        const q = e.getBoundingClientRect(); const cs = getComputedStyle(e);
        return { t: e.textContent.trim(), h: q.height, fs: parseFloat(cs.fontSize), lines: Math.round((q.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4)), inline: e.getAttribute('style') };
      }));
      let all = await mini();
      await p.evaluate(() => switchTab('inventory')); await p.waitForTimeout(200); all = all.concat(await mini());
      await p.evaluate(() => { switchTab('guide'); document.querySelectorAll('.section-body').forEach(e => e.style.display = 'block'); }); await p.waitForTimeout(300); all = all.concat(await mini());
      const names = ['陪我說話', '換一則', '看答案', '換一句叮嚀', '更新'];
      for (const n of names) ok(all.some(x => x.t.includes(n)), `${tag} 找到小按鈕「${n}」`);
      ok(all.every(x => x.h >= 48), `${tag} 小按鈕都 ≥48px ${JSON.stringify(all.filter(x => x.h < 48).map(x => x.t + ':' + Math.round(x.h)))}`);
      ok(all.every(x => x.fs >= 12), `${tag} 小按鈕字都 ≥12px`);
      ok(all.every(x => !x.inline), `${tag} 小按鈕沒有行內樣式`);
      ok(errs.length === 0, `${tag} 沒有頁面錯誤 ${errs.join(';')}`);
      await p.close();
    }
  }
  // 緊急模式：AED 的更新鍵不在這次範圍，緊急模式畫面不應出現 .btn-mini
  const p = await b.newPage({ viewport: { width: 360, height: 800 } });
  await p.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(1000);
  await p.evaluate(() => { if (!document.body.classList.contains('emergency-mode')) toggleEmergencyMode(); });
  await p.waitForTimeout(500);
  const em = await p.evaluate(() => [...document.querySelectorAll('.btn-mini')].filter(e => e.offsetParent).length);
  ok(em === 0, '緊急模式首頁沒有 .btn-mini（緊急模式不受影響）');
  await b.close();
  console.log(fail ? fail + ' FAIL' : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
