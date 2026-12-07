// 進度表 ② #19：跑馬燈跟著選的縣市；選的縣市會記住；一定看得出是哪個縣市
// 用法：在 repo 目錄起 python3 -m http.server 8765，再 node tests/alert-ticker-city.js [截圖資料夾]
const { chromium } = require('playwright');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const SHOT = process.argv[2] || null;
const H = 3600e3;
const mk = (title, summary = '') => ({ title, summary, author: '氣象署', updated: new Date(Date.now() - H).toISOString(), expires: new Date(Date.now() + 5 * H).toISOString(), msgType: 'Alert', status: 'Actual' });
const ALERTS = [mk('高雄市 豪雨特報', '高雄山區豪雨'), mk('臺北市 大雨特報'), mk('陸上強風特報', '高雄市、屏東縣沿海'), mk('新竹縣 低溫特報')];
const MANY = Array.from({ length: 30 }, (_, i) => mk(`第${i + 1}則 某某地區非常長非常長非常長非常長的豪雨特報標題用來測試換行`, '很長的摘要'.repeat(30)));
async function setup(b, w, alerts, pre) {
  const ctx = await b.newContext({ viewport: { width: w, height: 800 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx.addInitScript(([a, pre]) => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('camp_ncdr_alerts_cache', JSON.stringify(a));
    localStorage.setItem('camp_ncdr_alerts_meta', JSON.stringify({ fetchedAt: new Date().toISOString(), lastAttemptOk: true, anomaly: false, truncated: false, limit: 30 }));
    if (pre !== null) localStorage.setItem('camp_alert_city', pre);
  }, [alerts, pre]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(1000);
  await p.evaluate(() => document.querySelectorAll('.toast').forEach(e => e.remove()));
  return { ctx, p, errs };
}
const T = p => p.evaluate(() => { const t = document.getElementById('global-alert-ticker'); const ti = document.getElementById('global-alert-title'); const cs = getComputedStyle(ti);
  return { shown: t.style.display !== 'none' && !!t.offsetParent, title: ti.innerText, lines: Math.round(ti.getBoundingClientRect().height / parseFloat(cs.lineHeight)), sw: document.documentElement.scrollWidth,
    city: selectedAlertCity, more: document.getElementById('alert-more-city').value, active: [...document.querySelectorAll('#alert-city-chips .city-chip.active')].map(e => e.dataset.acity) }; });
(async () => {
  const b = await chromium.launch();
  // 1. 沒選過：預設臺北市
  let { ctx, p, errs } = await setup(b, 360, ALERTS, null);
  let r = await T(p);
  ok(r.city === '臺北市' && r.shown && r.title.includes('臺北市 大雨特報') && r.title.includes('共 1 則'), `沒選過時跑馬燈播臺北市：${r.title}`);
  // 2. 選高雄市：只播高雄
  await p.evaluate(() => setAlertCity('高雄市')); r = await T(p);
  ok(r.title.includes('高雄市 豪雨特報') && r.title.includes('共 2 則') && !r.title.includes('臺北'), `選高雄市時播高雄的示警（2 則）：${r.title}`);
  ok(r.active.join() === '高雄市' && r.more === '', '高雄市膠囊亮起，其他地區選單回到預設');
  // 3. 標題沒寫縣市時加前綴、只有一行（美術）
  await p.evaluate(() => { alertsCache = [alertsCache[2]]; renderAlertViews(); }); r = await T(p);
  ok(r.title.startsWith('🚨 高雄市・') , `標題沒寫縣市時加「高雄市・」前綴：${r.title}`);
  // main 上「臺北市・陸上強風特報（目前共 1 則）」在 360 寬本來就是兩行；前綴換成其他三字縣市不會更長
  const tpe = await p.evaluate(() => { const a = alertsCache[0]; a.summary = '臺北市、新北市沿海'; setAlertCity('臺北市', false); const ti = document.getElementById('global-alert-title'); const n = Math.round(ti.getBoundingClientRect().height / parseFloat(getComputedStyle(ti).lineHeight)); a.summary = '高雄市、屏東縣沿海'; setAlertCity('高雄市', false); return n; });
  ok(r.lines <= tpe && r.lines <= 2, `360 寬加前綴後的行數（${r.lines}）不多於原本臺北市的寫法（${tpe}），最多兩行`);
  if (SHOT) await p.screenshot({ path: `${SHOT}/ticker-kaohsiung-prefix-360.png`, clip: { x: 0, y: 0, width: 360, height: 260 } });
  // 4. 重新載入後還記得高雄市
  await p.reload(); await p.waitForTimeout(1000); r = await T(p);
  ok(r.city === '高雄市' && r.active.join() === '高雄市', `重新載入後還記得高雄市（${r.city}）`);
  // 5. 選單裡的縣市（新竹）：標題已寫「新竹縣」就不加前綴（美術）
  await p.evaluate(() => { const s = document.getElementById('alert-more-city'); s.value = '新竹'; s.dispatchEvent(new Event('change')); }); r = await T(p);
  ok(r.city === '新竹' && r.more === '新竹' && r.active.length === 0, '從其他地區選單選新竹，選單顯示新竹、膠囊都不亮');
  ok(r.title.startsWith('🚨 新竹縣 低溫特報') || r.title.startsWith('🚨 【低溫】新竹縣'), `新竹：標題已寫新竹縣，不加前綴：${r.title}`);
  ok(!r.title.includes('新竹・'), '新竹：沒有重複的「新竹・」');
  await p.reload(); await p.waitForTimeout(1000); r = await T(p);
  ok(r.city === '新竹' && r.more === '新竹', '重新載入後還記得新竹，選單也顯示新竹');
  // 6. 全國：全部有效示警、「全國・」前綴、「全國共 N 則」
  await p.evaluate(() => setAlertCity('全國')); r = await T(p);
  ok(r.title.startsWith('🚨 全國・') && r.title.includes('全國共 4 則'), `全國：前綴「全國・」、寫「全國共 4 則」：${r.title}`);
  ok(errs.length === 0, '沒有頁面錯誤 ' + errs.join(';'));
  await ctx.close();
  // 7. 存的是不認得的值：退回臺北市；不會寫進畫面
  for (const bad of ['<img src=x onerror=alert(1)>', '火星市', '']) {
    ({ ctx, p, errs } = await setup(b, 360, ALERTS, bad)); r = await T(p);
    ok(r.city === '臺北市' && r.active.join() === '臺北市', `存了「${bad}」時退回臺北市`);
    ok(errs.length === 0, '沒有頁面錯誤 ' + errs.join(';'));
    await ctx.close();
  }
  // 8. 全國 30 則：360／390 寬只有一行、沒有橫向捲動（工程顧問）
  for (const w of [360, 390]) {
    ({ ctx, p, errs } = await setup(b, w, MANY, '全國')); r = await T(p);
    ok(r.shown && r.title.includes('全國共 30 則'), `${w} 全國 30 則：${r.title.slice(0, 30)}…`);
    ok(r.sw <= w, `${w} 全國 30 則沒有橫向捲動（${r.sw}）`);
    ok(r.lines <= 3, `${w} 全國 30 則標題沒有無限變高（${r.lines} 行）`);
    if (SHOT && w === 360) await p.screenshot({ path: `${SHOT}/ticker-all-30-360.png`, clip: { x: 0, y: 0, width: 360, height: 260 } });
    await ctx.close();
  }
  await b.close();
  console.log(fail ? fail + ' FAIL' : 'ALL PASS'); process.exit(fail ? 1 : 0);
})();
