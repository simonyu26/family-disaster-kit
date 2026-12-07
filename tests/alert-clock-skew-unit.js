// 工項 48：示警用伺服器時間（getAlerts 的 fetchedAt）校正走快的手機時間
// 用法：在 repo 目錄起 python3 -m http.server 8765，再 node tests/alert-clock-skew-unit.js
const { chromium } = require('playwright');
const fs = require('fs');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const M = 60e3, H = 3600e3, D = 24 * H;
(async () => {
  // 原始碼檢查：alertNow 只用在三個 classifyAlert 的地方；新鮮度不用它
  const src = require(require('path').join(__dirname,'read-src.js'))('index.html');
  const uses = (src.match(/alertNow\(\)/g) || []).length;
  ok(uses === 5, `alertNow() 出現 5 次（註解 1、定義 1、isActiveAlert、getAlertStatus、renderAlertItemHtml）：${uses}`);
  const fresh = src.slice(src.indexOf('function isAlertDataFresh'), src.indexOf('}', src.indexOf('function isAlertDataFresh')));
  ok(fresh.length > 10 && !fresh.includes('alertNow'), '15 分鐘新鮮度不用 alertNow');
  ok(!/tq[A-Za-z]*[^\n]*alertNow|alertNow[^\n]*tq/.test(src), '止血帶計時不用 alertNow');
  ok(src.includes("ALERT_CLOCK: 'camp_alert_clock_offset'"), '時差的鍵名在 STORAGE_KEYS');
  ok(/const recvAt = Date\.now\(\);[^\n]*\r?\n\s*const json = await res\.json\(\);/.test(src), '收到回應當下就記手機時間，在解析 JSON 之前');

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 360, height: 800 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(800);
  const U = await p.evaluate(([M, H, D]) => {
    const R = Date.parse('2026-11-27T14:00:00+08:00'); const iso = t => new Date(t).toISOString();
    const C = computeAlertClockOffset, Us = usableAlertClockOffset;
    const resp = (o) => Object.assign({ ok: true, cached: false, fetchedAt: iso(R) }, o);
    const fast30 = C(resp({}), R + 30 * M);
    const off = fast30.offset;
    const phone = R + 30 * M;
    const base = { title: '臺北市 豪雨特報', summary: '', updated: iso(R - 2 * H), msgType: 'Alert', status: 'Actual' };
    const justExpired = Object.assign({}, base, { expires: iso(R + 5 * M) });      // 其實還有 5 分鐘才失效
    const future = Object.assign({}, base, { effective: iso(R + 10 * M), expires: iso(R + 5 * H) }); // 10 分鐘後才生效
    const longGone = Object.assign({}, base, { updated: iso(R - 3 * D), expires: iso(R - 2 * D) });
    return {
      fast30, slow30: C(resp({}), R - 30 * M), near: C(resp({}), R + 50e3), exact: C(resp({}), R),
      cachedTrue: C(resp({ cached: true }), R + 30 * M), cachedMissing: C({ ok: true, fetchedAt: iso(R) }, R + 30 * M),
      okFalse: C(resp({ ok: false }), R + 30 * M), nan: C(resp({ fetchedAt: 'not-a-date' }), R + 30 * M), nul: C(null, R),
      over24: C(resp({}), R + 25 * H), over24slow: C(resp({}), R - 25 * H),
      // 手機快 30 分鐘：剛「過」expires 的示警
      noFix: classifyAlert(justExpired, phone), fixed: classifyAlert(justExpired, phone + Us({ offset: off, at: R }, phone)),
      // 手機快 30 分鐘：還沒生效的示警照樣列出（災防）
      futureFixed: classifyAlert(future, phone + Us({ offset: off, at: R }, phone)),
      // 早就失效的示警不會因校正而重新出現
      goneFixed: classifyAlert(longGone, phone + Us({ offset: off, at: R }, phone)),
      useFresh: Us({ offset: -30 * M, at: R }, R + 30 * M + 2 * D),
      useOld: Us({ offset: -30 * M, at: R }, R + 30 * M + 8 * D),
      usePos: Us({ offset: 30 * M, at: R }, R), useHuge: Us({ offset: -2 * D, at: R }, R - 2 * D), useBad: Us('x', R), useNull: Us(null, R),
      useNaN: Us({ offset: 'a', at: R }, R), useFuture: Us({ offset: -30 * M, at: R + 5 * D }, R),
    };
  }, [M, H, D]);
  ok(U.fast30.action === 'set' && U.fast30.offset === -30 * M, '手機快 30 分鐘 → 時差 -30 分鐘');
  ok(U.slow30.action === 'clear', '手機慢 30 分鐘 → 不校正（清掉）');
  ok(U.near.action === 'clear' && U.exact.action === 'clear', '差 60 秒以內 → 清掉時差');
  ok(U.cachedTrue.action === 'keep', '回應是快取（cached: true）→ 不算');
  ok(U.cachedMissing.action === 'keep', '回應沒有 cached 欄位 → 不算（工程顧問：要 === false）');
  ok(U.okFalse.action === 'keep' && U.nul.action === 'keep', 'ok 不是 true、或沒有回應 → 不算');
  ok(U.nan.action === 'keep', 'fetchedAt 讀不懂 → 不算');
  ok(U.over24.action === 'clear' && U.over24slow.action === 'clear', '差超過 24 小時 → 不校正（清掉）');
  ok(!U.noFix.list, '不校正時：手機快 30 分鐘，其實還有效的示警會被當成過期（重現問題）');
  ok(U.fixed.list && U.fixed.active, '校正後：手機快 30 分鐘，剛過 expires 的示警還列出來、算有示警');
  ok(U.futureFixed.list && /起生效/.test(U.futureFixed.timeNote), `校正後：還沒生效的示警照樣列出（${U.futureFixed.timeNote}）`);
  ok(!U.goneFixed.list, '校正後：兩天前就失效的示警不會重新出現');
  ok(U.useFresh === -30 * M, '存了 2 天的時差還能用');
  ok(U.useOld === 0, '存超過 7 天的時差不用');
  ok(U.usePos === 0 && U.useHuge === 0, '正數（手機慢）或超過 24 小時的時差不用');
  ok(U.useBad === 0 && U.useNull === 0 && U.useNaN === 0, '存的格式不對 → 當成沒有時差');
  ok(U.useFuture === 0, '算時差的時間在未來（手機後來調慢很多）→ 不用');

  // 整合：手機快 30 分鐘，從 getAlerts 現抓 → 存下時差 → 跑馬燈列出示警；再收到一次正常回應 → 時差清掉
  const ctx2 = await b.newContext({ viewport: { width: 360, height: 800 } });
  const REAL = Date.now();
  let serverNow = () => new Date().toISOString();
  await ctx2.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx2.route(/fake-gas/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    ok: true, cached: false, fetchedAt: serverNow(), limit: 30, truncated: false,
    alerts: [{ title: '臺北市 豪雨特報', summary: '', author: '氣象署', updated: new Date(Date.now() - 2 * H).toISOString(), expires: new Date(Date.now() + 5 * M).toISOString(), msgType: 'Alert', status: 'Actual' }] }) }));
  await ctx2.addInitScript((skew) => { const real = Date.now; Date.now = () => real() + skew;
    if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('camp_gas_url', 'http://localhost:8765/fake-gas'); } }, 30 * M);
  const q = await ctx2.newPage(); const errs2 = []; q.on('pageerror', e => errs2.push(e.message));
  await q.goto('http://localhost:8765/index.html'); await q.waitForTimeout(1500);
  await q.evaluate(() => fetchNcdrAlerts(true)); await q.waitForTimeout(600);
  let r = await q.evaluate(() => ({ st: JSON.parse(localStorage.getItem('camp_alert_clock_offset') || 'null'), shown: getComputedStyle(document.getElementById('global-alert-ticker')).display !== 'none', t: document.getElementById('global-alert-title').innerText, status: getAlertStatus('臺北市').state, fresh: isAlertDataFresh() }));
  ok(r.st && Math.abs(r.st.offset + 30 * M) < 5000, `現抓後存下時差約 -30 分鐘（${r.st && Math.round(r.st.offset / 1000)} 秒）`);
  ok(r.shown && r.t.includes('豪雨特報') && r.status === 'alerts', `手機快 30 分鐘時，跑馬燈與情報頁都列出還有效的示警：${r.t}`);
  // 新鮮度照舊用手機時間（工程顧問：不准用 alertNow）。手機快 30 分鐘時，剛抓的資料仍算「不新鮮」→ 只會顯示「無法確認」，不會顯示 ✅，跟 main 一樣
  ok(r.fresh === false, '新鮮度照舊用手機時間，沒有被校正影響（手機快 30 分鐘時算不新鮮，跟 main 相同）');
  // 手機後來對時：伺服器時間跟手機一致 → 時差清掉
  serverNow = () => new Date(Date.now() + 30 * M).toISOString();
  await q.evaluate(() => fetchNcdrAlerts(true)); await q.waitForTimeout(600);
  r = await q.evaluate(() => localStorage.getItem('camp_alert_clock_offset'));
  ok(r === null, '再收到一次正常的回應（差 60 秒內）→ 存的時差被清掉');
  ok(errs.length === 0 && errs2.length === 0, '沒有頁面錯誤 ' + errs.concat(errs2).join(';'));
  await b.close();
  console.log(fail ? fail + ' FAIL' : 'ALL PASS'); process.exit(fail ? 1 : 0);
})();
