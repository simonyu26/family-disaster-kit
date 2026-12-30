// 冒煙測試（v3.0 拆檔的安全網）：只檢查「有沒有壞」，不鎖定版面細節。
// 緊急模式的檢查項目依災防顧問 2026-11-27（reviews/v30-split-smoke-disaster.md 第 4 點）；離線與改版情境依 D-05、工程顧問。
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('./server');

const ROOT = path.resolve(__dirname, '..', '..');
// v3.0 拆檔後 APP_VERSION 在 js/core.js；拆檔前在 index.html
const APP_VERSION = (['js/core.js', 'index.html'].filter(f => fs.existsSync(path.join(ROOT, f))).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n').match(/const APP_VERSION = '([^']+)'/) || [])[1];

let site;
test.beforeAll(async () => { site = await startServer(ROOT); });
test.afterAll(async () => { if (site) await site.close(); });

// 擋掉所有外部網址；記錄頁面錯誤
async function open(page, url, { geo = true } = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, r => r.abort());
  if (geo) {
    await page.context().setGeolocation({ latitude: 25.033, longitude: 121.543, accuracy: 20 }).catch(() => {});
    await page.context().grantPermissions(['geolocation']).catch(() => {});
  }
  await page.goto(url);
  await page.waitForFunction(() => typeof switchTab === 'function');
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach(e => e.remove()));
  return errors;
}

async function noHScroll(page) {
  const w = page.viewportSize().width;
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(sw, '不可有橫向捲動').toBeLessThanOrEqual(w);
}

async function enterEmergency(page) {
  await page.evaluate(() => { if (!document.body.classList.contains('emergency-mode')) toggleEmergencyMode(); });
  await expect(page.locator('body')).toHaveClass(/emergency-mode/);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach(e => e.remove()));
}

// 「緊急模式能操作」：災防顧問列的項目逐一檢查
async function checkEmergencyUsable(page, { full = true } = {}) {
  await enterEmergency(page);
  const cards = page.locator('#guide-sop-pane .sos-triage-btn');
  await expect(cards).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await expect(cards.nth(i)).toBeVisible();
    const box = await cards.nth(i).boundingBox();
    expect(box.height, `四大卡第 ${i + 1} 張高度 ≥68px`).toBeGreaterThanOrEqual(68);
  }
  // 1. 立即報案：119、110、112 是 tel 連結
  await cards.nth(0).click();
  for (const n of ['119', '110', '112']) await expect(page.locator(`#guide-sop-pane a[href="tel:${n}"]`).first()).toBeVisible();
  await noHScroll(page);
  if (!full) return;

  // 複製求救簡訊：剪貼簿或備援文字框，至少一個有文字
  await page.evaluate(() => { window.__clip = ''; try { navigator.clipboard.writeText = t => { window.__clip = t; return Promise.resolve(); }; } catch (e) {} });
  await page.locator('#guide-sop-pane button', { hasText: '複製求救簡訊' }).click();
  await expect.poll(async () => page.evaluate(() => (window.__clip || '') + (document.getElementById('sos-copy-text').value || '')), { timeout: 10_000 }).toContain('25.03');

  // 2. 有人受傷：止血帶計時能開始
  await cards.nth(1).click();
  const tqBefore = await page.locator('#tq-display').innerText();
  await page.locator('#btn-tq-toggle').click();
  await expect.poll(() => page.evaluate(() => typeof tqStartMs !== 'undefined' && tqStartMs > 0)).toBe(true);
  expect(tqBefore.length).toBeGreaterThan(0);

  // 3. 受困：求救閃光能開能停（哨音要聲音裝置，只確認不丟錯）
  await cards.nth(2).click();
  await page.evaluate(() => { try { stopWhistle(); } catch (e) {} });
  await page.locator('#sos-whistle-card button', { hasText: /閃光/ }).first().click();
  await expect(page.locator('#sos-flash-overlay')).toBeVisible();
  await page.locator('#sos-flash-overlay').click();
  await expect(page.locator('#sos-flash-overlay')).toBeHidden();

  // 4. 醫療卡與集合點顯示得出來
  await page.evaluate(() => switchTab('guide'));
  await page.locator('#guide-sop-pane .sos-triage-btn').nth(3).click();
  await expect(page.locator('#guide-plan-pane')).toBeVisible();
  await expect(page.locator('#family-idcards-box')).toBeAttached();
  await expect(page.locator('#rally-hierarchy-box')).toBeAttached();

  // 平安 QR 視窗打得開，QR 碼或文字摘要至少出現一個
  await page.evaluate(() => openFamilyQrModal());
  await expect(page.locator('#qr-modal')).toHaveClass(/open/);
  const qrOk = await page.evaluate(() => !!document.querySelector('#qr-modal-box canvas, #qr-modal-box img') || (document.getElementById('qr-text-preview').innerText || '').includes('家庭平安卡'));
  expect(qrOk, 'QR 碼或文字摘要至少一個').toBe(true);
  await page.evaluate(() => closeModal('qr-modal'));

  // 結束應變：點一下不會結束，按住 2 秒才結束
  const end = page.locator('#btn-em-end');
  await expect(end).toBeVisible();
  await end.click();
  await page.waitForTimeout(300);
  await expect(page.locator('body')).toHaveClass(/emergency-mode/);
  const b = await end.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(2400);
  await page.mouse.up();
  await expect(page.locator('body')).not.toHaveClass(/emergency-mode/);
}

test('載入沒有錯誤，版本號一致', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  expect(APP_VERSION).toMatch(/^v\d/);
  await expect(page.locator('#app-version-pill')).toHaveText(APP_VERSION);
  expect(await page.title()).toContain(APP_VERSION);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('四個主分頁都切得過去，沒有橫向捲動', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  for (const tab of ['camp', 'inventory', 'map', 'guide']) {
    await page.evaluate(t => switchTab(t), tab);
    await page.waitForTimeout(300);
    await expect(page.locator('#tab-' + tab), `${tab} 分頁顯示`).toBeVisible();
    const h = await page.evaluate(t => document.getElementById('tab-' + t).getBoundingClientRect().height, tab);
    expect(h, `${tab} 分頁有內容`).toBeGreaterThan(100);
    await noHScroll(page);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

test('沒網路時能新增物資，重新載入後還在（本機保存）', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  const name = '冒煙測試口糧' + Date.now() % 100000;
  // 第一次使用：載入「三人小家庭」範本，進入本機模式
  await page.evaluate(() => initLocalFamilyTemplate('core3'));
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach(e => e.remove()); switchTab('inventory'); openAddItemModal(); });
  await page.fill('#modal-item-name', name);
  await page.locator('#modal-chars-list input[type=checkbox]').first().check();
  // 沒網路時走本機保存（離線佇列）；有網路但沒設雲端的情形見下一項（工項 66）
  await page.context().setOffline(true);
  await page.locator('#item-modal button', { hasText: '儲存' }).click();
  await page.waitForTimeout(500);
  await page.context().setOffline(false);
  await page.reload();
  await page.waitForFunction(() => typeof switchTab === 'function');
  await page.evaluate(() => switchTab('inventory'));
  await expect(page.locator('body')).toContainText(name);
  expect(errors, errors.join('\n')).toEqual([]);
});

// 工項 66：本機模式（沒設雲端）有網路時新增物資，原本會顯示「新增失敗：尚未設定 GAS API 網址」
test('本機模式有網路時能新增物資，不顯示失敗，重新載入後還在', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  const name = '本機模式口糧' + Date.now() % 100000;
  await page.evaluate(() => initLocalFamilyTemplate('core3'));
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach(e => e.remove()); switchTab('inventory'); openAddItemModal(); });
  await page.fill('#modal-item-name', name);
  await page.locator('#modal-chars-list input[type=checkbox]').first().check();
  await page.locator('#item-modal button', { hasText: '儲存' }).click();
  await page.waitForTimeout(300);
  const toasts = await page.evaluate(() => [...document.querySelectorAll('#toast-container .toast')].map(t => t.innerText).join('|'));
  expect(toasts).not.toContain('失敗');
  expect(toasts).toContain('已新增物資');
  await page.reload();
  await page.waitForFunction(() => typeof switchTab === 'function');
  await page.evaluate(() => switchTab('inventory'));
  await expect(page.locator('body')).toContainText(name);
  expect(errors, errors.join('\n')).toEqual([]);
});

// 工項 62：「待同步 N 筆」膠囊的點擊範圍至少 48px 高（A-09），外觀不變；熱區不蓋到旁邊的按鈕
test('「待同步」膠囊點擊範圍至少 48px 高', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  const r = await page.evaluate(() => {
    offlineQueue = [{ action: 'x', reqId: 'r-1' }]; updatePendingBadge();
    const el = document.getElementById('pending-badge');
    const b = el.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const hit = (x, y) => { const t = document.elementFromPoint(x, y); return t === el || el.contains(t); };
    const btn = document.getElementById('btn-emergency-mode').getBoundingClientRect();
    return { top: hit(cx, cy - 23.5), bottom: hit(cx, cy + 23.5), overlapBtn: b.right + 4 > btn.left && b.top < btn.bottom && b.bottom > btn.top };
  });
  expect(r.top && r.bottom, '上下各 24px 內點得到').toBe(true);
  expect(r.overlapBtn, '熱區不可蓋到緊急應變按鈕').toBe(false);
  await page.evaluate(() => { offlineQueue = []; updatePendingBadge(); });
  expect(errors, errors.join('\n')).toEqual([]);
});

// 工項 77：避難判定、噎到步驟、過敏未填、避難處所（文字依災防顧問 2026-12-23 定稿）
test.describe('應變文字（工項 77）', () => {
  async function decisionText(page, profile) {
    await page.evaluate(p => {
      if (p === null) localStorage.removeItem('camp_decision_profile_v22'); else localStorage.setItem('camp_decision_profile_v22', JSON.stringify(p));
      loadDecisionAndReunify();
    }, profile);
    return page.evaluate(() => { const b = document.getElementById('decision-result-box'); return { text: b.innerText, cls: b.className, hazard: document.getElementById('dec-hazard').value }; });
  }
  test('避難判定：沒設定、舊的 safe 都當成還沒查；舊的 flood 照土石流撤離並請重選', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    for (const p of [null, { floor: 'mid', struct: 'good', hazard: 'safe' }]) {
      const r = await decisionText(page, p);
      expect(r.hazard).toBe('unknown');
      expect(r.text).toContain('還不知道');
      expect(r.text).not.toContain('✅');
      expect(r.text).not.toContain('在宅避難為主');
      expect(r.cls).toContain('neutral');
    }
    const r = await decisionText(page, { floor: 'high', struct: 'good', hazard: 'flood' });
    expect(r.hazard).toBe('debris');
    expect(r.text).toContain('一定要撤離');
    expect(r.text).toContain('請重新選擇');
    expect(r.cls).toContain('warn');
    // 使用者改任一欄存檔後寫 v:2，不再要求重選
    await page.evaluate(() => saveDecisionProfile());
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('camp_decision_profile_v22')));
    expect(saved.v).toBe(2);
    expect(saved.hazard).toBe('debris');
    expect((await decisionText(page, saved)).text).not.toContain('請重新選擇');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('避難判定：土石流任何樓層都撤離；淹水 3 樓以上不再是「就地垂直避難」', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    for (const floor of ['low', 'mid', 'high']) {
      const r = await decisionText(page, { v: 2, floor, struct: 'good', hazard: 'debris' });
      expect(r.text).toContain('一定要撤離');
      expect(r.text).not.toContain('就地垂直避難');
      expect(r.cls).toContain('warn');
    }
    const fh = await decisionText(page, { v: 2, floor: 'high', struct: 'good', hazard: 'flood' });
    expect(fh.text).toContain('照指示撤離');
    expect(fh.text).not.toContain('就地垂直避難');
    expect(fh.cls).toContain('warn');
    const fo = await decisionText(page, { v: 2, floor: 'mid', struct: 'old', hazard: 'flood' });
    expect(fo.text).toContain('不適合留在家裡等水退');
    const none = await decisionText(page, { v: 2, floor: 'mid', struct: 'good', hazard: 'none' });
    expect(none.text).toContain('以在家避難為主');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('噎到步驟：先拍背再推壓；出處在朗讀範圍外', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(() => setFirstAidTab('choke'));
    const pane = page.locator('#fa-pane-choke');
    await expect(pane).toContainText('拍背 5 次');
    await expect(pane).toContainText('單手掌根壓胸 5 次');
    await expect(pane).not.toContainText('兩指');
    await expect(pane).not.toContainText('出處');
    expect(await page.evaluate(() => document.getElementById('fa-src-choke').hidden)).toBe(false);
    await expect(page.locator('#fa-src-choke')).toContainText('審閱日期');
    await page.evaluate(() => setFirstAidTab('cpr'));
    expect(await page.evaluate(() => document.getElementById('fa-src-choke').hidden)).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('過敏未填不寫成「無」；範本不預填血型與過敏；舊範本值有提醒', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(() => initLocalFamilyTemplate('core3'));
    await page.waitForTimeout(300);
    const tpl = await page.evaluate(() => globalData.characters.map(n => getMemberVisual(n)).map(m => [m.blood, m.medical]));
    tpl.forEach(([b, m]) => { expect(b).toBe(''); expect(m).toBe(''); });
    await page.evaluate(() => openPlanPrintModal());
    await expect(page.locator('#plan-print-content')).toContainText('未填（不代表沒有過敏）');
    await expect(page.locator('#plan-print-content')).not.toContainText('範本的示範資料');
    // 以前載入的範本：血型 O型、過敏「無特殊過敏」
    await page.evaluate(() => { const n = globalData.characters.find(c => getMemberVisual(c).memberType === 'main'); localHealthMap[n] = { blood: 'O型', medical: '無特殊過敏', rallyNote: '' }; renderFamilyIdCards(); openPlanPrintModal(); });
    await expect(page.locator('#family-idcards-box')).toContainText('範本的示範資料');
    await expect(page.locator('#plan-print-content')).toContainText('範本的示範資料');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('避難處所：改連官方專區，舊的地圖查詢已移除；存過地點提醒核對一次', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    await expect(page.locator('a.shelter-link')).toHaveAttribute('href', 'https://adr.npa.gov.tw/');
    expect(await page.evaluate(() => typeof loadNearbyShelters)).toBe('undefined');
    await page.evaluate(() => { locationsData = [{ id: 'l1', name: '緊急避難設施', type: 'rally', lat: 25.04, lng: 121.55, note: '' }]; switchTab('map'); renderMapLocations(); });
    await expect(page.locator('#shelter-check-notice')).toBeVisible();
    await expect(page.locator('#locations-list')).toContainText('緊急避難設施（請核對）');
    await page.locator('#shelter-check-notice button').click();
    await expect(page.locator('#shelter-check-notice')).toBeHidden();
    await page.evaluate(() => renderMapLocations());
    await expect(page.locator('#shelter-check-notice')).toBeHidden();
    await noHScroll(page);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 工項 78：AED 清單沒有定位時不顯示錯的距離、不用寫死的座標；查不到時保留舊資料
test.describe('AED 參考點（工項 78）', () => {
  const AEDS = [{ name: '虛構里民活動中心', place: '一樓大廳', addr: '', lat: 22.6300, lng: 120.3000 }, { name: '虛構國小', place: '警衛室', addr: '', lat: 22.6310, lng: 120.3010 }];
  const LOC = { id: 'l1', name: '虛構公園', type: '🏠 Plan A 第一集合點（住家周邊）', lat: 22.6305, lng: 120.3005, note: '' };
  test('沒有定位、有集合點：說明是哪裡附近，不顯示距離；定位後重算', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html', { geo: false });
    await page.evaluate(({ aeds, loc }) => { userPos = null; aedsData = aeds; locationsData = [loc]; renderSosInlineAeds(); }, { aeds: AEDS, loc: LOC });
    const box = page.locator('#sos-inline-aed-box');
    await expect(box).toContainText('還沒取得位置。下面是「虛構公園」附近的 AED');
    expect(await box.innerText()).not.toMatch(/\d+\s*(m|公尺)/);
    await page.evaluate(() => setUserPos({ coords: { latitude: 22.6301, longitude: 120.3001, accuracy: 10 }, timestamp: Date.now() }));
    await expect(box).not.toContainText('還沒取得位置');
    expect(await box.innerText()).toMatch(/\d+m/);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('沒有定位也沒有地點：按更新不查詢、不覆蓋已存的 AED', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html', { geo: false });
    const asked = [];
    page.context().on('request', r => { if (/overpass|script\.google/.test(r.url())) asked.push(r.url()); }); // 含 Service Worker 發出的請求
    await page.evaluate(aeds => { userPos = null; locationsData = []; aedsData = aeds; localStorage.setItem('camp_aeds_cache_v20', JSON.stringify(aeds)); }, AEDS);
    await page.evaluate(() => loadNearbyAeds(true));
    expect(asked).toEqual([]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('camp_aeds_cache_v20')).length)).toBe(2);
    const text = await page.locator('#sos-inline-aed-box').innerText();
    expect(text).toContain('無法排出最近的 AED');
    expect(text).not.toMatch(/\d+\s*(m|公尺)/);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('查 AED 時座標只送到小數 3 位', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html', { geo: false });
    // 直接在頁面裡攔 fetch 記下網址：不經 Service Worker、不連外網，各瀏覽器結果一致（CI 有真網路）
    const asked = await page.evaluate(async () => {
      const urls = []; const realFetch = window.fetch;
      window.fetch = async (u, o) => { urls.push(decodeURIComponent(String(u)) + ' ' + decodeURIComponent(String((o && o.body) || ''))); return new Response('{"elements":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }); };
      try { userPos = { lat: 22.6301234, lng: 120.3009876, acc: 10, ts: Date.now(), time: '' }; await loadNearbyAeds(false); } finally { window.fetch = realFetch; }
      return urls;
    });
    expect(asked.length).toBeGreaterThan(0);
    expect(asked[0]).toContain('22.63,120.301');
    expect(asked[0]).not.toContain('22.6301234');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('預載 AED 失敗：保留舊的 AED，不說已完成', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html', { geo: false });
    page.on('dialog', d => d.accept());
    await page.evaluate(({ aeds, loc }) => { locationsData = [loc]; aedsByLocCache = { l1: aeds }; localStorage.setItem('camp_aeds_by_loc_v22', JSON.stringify(aedsByLocCache)); }, { aeds: AEDS, loc: LOC });
    // 外部網址一律失敗（CI 有真網路，不能靠連不出去來模擬）
    await page.evaluate(async () => {
      const realFetch = window.fetch;
      window.fetch = (u, o) => new URL(String(u), location.href).origin === location.origin ? realFetch(u, o) : Promise.reject(new TypeError('Failed to fetch'));
      try { await preloadAedsForLocations(); } finally { window.fetch = realFetch; }
    });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('camp_aeds_by_loc_v22')).l1.length)).toBe(2);
    const prog = await page.locator('#tile-progress').innerText();
    expect(prog).toContain('沒下載到');
    expect(prog).not.toContain('已完成');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  // 第 10 批 10-2：地圖來源不允許預先下載，批次下載停用，只預載 AED
  test('地圖整備：不再批次下載地圖，只預載 AED，並說明離線地圖暫停', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html', { geo: false });
    let dialogText = '';
    page.on('dialog', d => { dialogText = d.message(); d.accept(); });
    await expect(page.locator('#btn-download-tiles')).toHaveCount(0);
    await expect(page.locator('#btn-download-all-pack')).toHaveCount(0);
    expect(await page.evaluate(() => [typeof downloadAreaTiles, typeof downloadAllLocationsOfflinePack])).toEqual(['undefined', 'undefined']);
    await expect(page.locator('#offline-map-paused-note')).toContainText('離線地圖暫停提供');
    await expect(page.locator('#offline-map-paused-note')).toContainText('截圖');
    await page.evaluate(loc => { locationsData = [loc, { ...loc, id: 'l2', name: '虛構車站', lat: 22.64, lng: 120.31 }]; aedsByLocCache = {}; }, LOC);
    // 在頁面裡攔 fetch 記下所有網址（CI 有真網路、WebKit 的 page.route 攔不到）
    const asked = await page.evaluate(async () => {
      const urls = []; const realFetch = window.fetch;
      window.fetch = async (u, o) => { urls.push(String(u)); return new Response('{"elements":[{"lat":22.63,"lon":120.3,"tags":{"name":"虛構 AED"}}]}', { status: 200, headers: { 'Content-Type': 'application/json' } }); };
      try { await preloadAedsForLocations(); } finally { window.fetch = realFetch; }
      return urls;
    });
    expect(dialogText).toContain('2 個地點');
    expect(dialogText).toContain('地圖不會下載');
    expect(asked.length).toBe(2);
    expect(asked.some(u => /tile\.openstreetmap\.org/.test(u))).toBe(false);
    expect(await page.evaluate(() => [aedsByLocCache.l1.length, aedsByLocCache.l2.length])).toEqual([1, 1]);
    const prog = await page.locator('#tile-progress').innerText();
    expect(prog).toContain('AED 已存在手機裡');
    expect(prog).not.toContain('離線地圖');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('以前存過圖磚的手機：地圖頁說一次以前下載的地圖不會再更新', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html', { geo: false });
    await page.evaluate(async () => { localStorage.removeItem('camp_old_tiles_notice_done'); await (await caches.open('disaster-map-tiles-v1')).put('https://tile.openstreetmap.org/1/0/0.png', new Response('x')); switchTab('map'); await updateOldTilesNotice(); });
    await expect(page.locator('#old-tiles-notice')).toBeVisible();
    await expect(page.locator('#old-tiles-notice')).toContainText('以前下載的地圖不會再更新，斷網時不一定看得到');
    await noHScroll(page);
    await page.locator('#old-tiles-notice button').click();
    await expect(page.locator('#old-tiles-notice')).toBeHidden();
    await page.evaluate(() => updateOldTilesNotice());
    await expect(page.locator('#old-tiles-notice')).toBeHidden();
    // 沒存過圖磚的手機：不提醒，之後看了地圖也不再提醒
    await page.evaluate(async () => { localStorage.removeItem('camp_old_tiles_notice_done'); await caches.delete('disaster-map-tiles-v1'); await updateOldTilesNotice(); });
    await expect(page.locator('#old-tiles-notice')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('camp_old_tiles_notice_done'))).toBe('1');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 工項 79：訊號弱、更新到一半斷網時也打得開
test.describe('打不開的情況（工項 79）', () => {
  // 每項用自己的伺服器，才能模擬壞網路而不影響其他測試
  async function withSite(fn) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-net-'));
    fs.cpSync(ROOT, tmp, { recursive: true, filter: s => !/[\\/](node_modules|\.git|test-results|tests)([\\/]|$)/.test(s) });
    const s2 = await startServer(tmp);
    try { await fn(s2, tmp); } finally { await s2.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  async function waitSw(page) {
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15_000 }).catch(async () => { await page.reload(); });
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15_000 });
  }
  test('伺服器收下連線但不回應：3.5 秒內開出緊急模式', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright 的 WebKit 不支援 Service Worker 離線測試');
    await withSite(async s2 => {
      const errors = await open(page, s2.url + '/index.html');
      await waitSw(page);
      await page.waitForTimeout(500);
      s2.setNet({ hang: p => true });
      const t0 = Date.now();
      await page.reload({ waitUntil: 'commit' });
      await page.waitForFunction(() => typeof toggleEmergencyMode === 'function', null, { timeout: 10_000 });
      await enterEmergency(page);
      const ms = Date.now() - t0;
      expect(ms, `開出緊急模式花了 ${ms}ms`).toBeLessThan(3500);
      await expect(page.locator('#guide-sop-pane .sos-triage-btn')).toHaveCount(4);
      s2.setNet({});
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
  test('更新到一半斷網：只抓到新首頁、其他檔沒抓到，之後離線重開緊急模式仍可用', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright 的 WebKit 不支援 Service Worker 離線測試');
    await withSite(async (s2, tmp) => {
      const errors = await open(page, s2.url + '/index.html');
      await waitSw(page);
      await page.waitForTimeout(500);
      // 發布新版：改版號，舊 SW 的快取裡沒有新網址的檔案
      const NEW = APP_VERSION + '-half';
      for (const f of fs.readdirSync(tmp, { recursive: true }).map(String).filter(f => /\.(html|js|css)$/.test(f) && !f.includes('vendor'))) {
        const p = path.join(tmp, f); const t = fs.readFileSync(p, 'utf8');
        if (t.includes(APP_VERSION)) fs.writeFileSync(p, t.split(APP_VERSION).join(NEW));
      }
      // 只有首頁抓得到，其他檔（含新的 sw.js）抓到一半就斷
      s2.setNet({ drop: p => !(p === '/' || p.endsWith('/index.html')) });
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForTimeout(1500);
      await page.context().setOffline(true);
      const before = errors.length;
      await page.reload();
      await page.waitForFunction(() => typeof switchTab === 'function');
      await checkEmergencyUsable(page, { full: false });
      await page.context().setOffline(false);
      s2.setNet({});
      const after = errors.slice(before);
      expect(after, after.join('\n')).toEqual([]);
    });
  });
});

// 工項 80：健康資料不被清空、改名失敗不遺失、讀不出來時明說（GAS 網址、通行碼、成員都是虛構的，S-08）
test.describe('健康資料（工項 80）', () => {
  const FAKE_GAS = 'https://script.google.com/macros/s/TEST-FAKE-ID/exec';
  // 在頁面裡換掉 fetch 攔後端請求：不經 Service Worker、不連外網，WebKit 也一樣（mode：'ok' 成功、'fail' 連線失敗）
  async function setup(page, mode) {
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(({ gas, mode }) => {
      localStorage.setItem('camp_gas_url', gas); localStorage.setItem('camp_gas_pin', 'TESTPIN99');
      globalData = { characters: ['虛構甲'], items: [] }; membersMap = { '虛構甲': { avatar: '🧑', buddy: '🐾', memberType: 'main', mobility: 'self' } };
      localHealthMap = { '虛構甲': { blood: 'A型', medical: '對花生過敏', rallyNote: '' } };
      window.__gasPosts = [];
      const realFetch = window.fetch;
      window.fetch = (u, o) => {
        if (!String(u).startsWith(gas)) return realFetch(u, o);
        try { window.__gasPosts.push(JSON.parse((o && o.body) || '{}')); } catch (e) { window.__gasPosts.push({}); }
        if (mode === 'fail') return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      };
    }, { gas: FAKE_GAS, mode });
    return { errors, posts: () => page.evaluate(() => window.__gasPosts) };
  }
  async function editMember(page, newName) {
    await page.evaluate(() => openMemberModal('虛構甲'));
    if (newName) await page.fill('#member-name-input', newName);
    await page.locator('#member-modal button', { hasText: '儲存' }).click();
    await page.waitForTimeout(500);
  }
  test('沒勾同步：編輯成員不送血型、過敏、備註、緊急聯絡欄', async ({ page }) => {
    const { errors, posts } = await setup(page, 'ok');
    await page.evaluate(() => localStorage.removeItem(STORAGE_KEYS.SYNC_HEALTH));
    await editMember(page);
    const up = (await posts()).find(p => p.action === 'updateMember');
    expect(up).toBeTruthy();
    for (const k of ['blood', 'medical', 'rallyNote', 'iceContact']) expect(Object.keys(up)).not.toContain(k);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('有勾同步：健康欄位照舊用 ENC: 送出（第 1 步不寫 ENC2）', async ({ page }) => {
    const { errors, posts } = await setup(page, 'ok');
    await page.evaluate(() => localStorage.setItem(STORAGE_KEYS.SYNC_HEALTH, '1'));
    await editMember(page);
    const up = (await posts()).find(p => p.action === 'updateMember');
    expect(up.medical.startsWith('ENC:')).toBe(true);
    expect(Object.keys(up)).not.toContain('iceContact');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('改名時雲端失敗：醫療卡上的過敏資料還在', async ({ page }) => {
    const { errors } = await setup(page, 'fail');
    await editMember(page, '虛構乙');
    const kept = await page.evaluate(() => localHealthMap['虛構甲'] && localHealthMap['虛構甲'].medical);
    expect(kept).toBe('對花生過敏');
    await page.evaluate(() => renderFamilyIdCards());
    await expect(page.locator('#family-idcards-box')).toContainText('對花生過敏');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('ENC2：正確的碼還原，錯的碼判定讀不出來（與後端同一組測試例）', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    const r = await page.evaluate(() => ['penicillin', 'O型', '對花生過敏 🥜', ''].map(x => {
      const enc = encodeEnc2(x, '1234');
      return { x, ok: decodeHealthField(enc, '1234'), w1: decodeHealthField(enc, '5678'), w2: decodeHealthField(enc, '12345') };
    }));
    for (const c of r) {
      expect(c.ok).toEqual({ text: c.x, unreadable: false });
      expect(c.w1.unreadable, c.x + ' 用 5678').toBe(true);
      expect(c.w2.unreadable, c.x + ' 用 12345').toBe(true);
    }
    // 固定的對照值，後端測試用同一個字串核對兩邊格式一致
    expect(await page.evaluate(() => encodeEnc2('penicillin', '1234'))).toBe('ENC2:CQRXDVAHVgRBV11dUltfWFhc');
    expect(await page.evaluate(() => decodeHealthField('ENC:' + btoa('\xff\xfe'), 'x').unreadable)).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('讀不出來：醫療卡、平安 QR、列印都說不代表沒有過敏，不顯示亂碼', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(() => {
      localStorage.setItem('camp_gas_pin', '5678');
      globalData = { characters: ['虛構甲'], items: [] }; localHealthMap = {};
      membersMap = { '虛構甲': { avatar: '🧑', buddy: '🐾', memberType: 'main', mobility: 'self', blood: encodeEnc2('O型', '1234'), medical: encodeEnc2('penicillin', '1234'), rallyNote: '' } };
      renderFamilyIdCards(); openPlanPrintModal();
    });
    const card = await page.locator('#family-idcards-box').innerText();
    expect(card).toContain('過敏：讀不出來，不代表沒有過敏');
    expect(card).toContain('血型：讀不出來');
    expect(card, '讀不出來時警示和標題併成一行').not.toContain('過敏／常用藥');
    const qr = await page.evaluate(() => JSON.stringify(familyQrParts().members));
    expect(qr).toContain('讀不出來，不代表沒有過敏');
    await expect(page.locator('#plan-print-content')).toContainText('過敏：讀不出來，不代表沒有過敏');
    await page.evaluate(() => openMemberModal('虛構甲'));
    await expect(page.locator('#member-health-unreadable')).toBeVisible();
    await expect(page.locator('#member-health-unreadable')).toContainText('請重新填寫');
    expect(await page.inputValue('#member-medical-input')).toBe('');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 緊急模式黑底的醫療卡：成員名字要看得見（白字、16px 以上；災防顧問 PR 115 追記）
test('緊急模式醫療卡：成員名字是白字、16px 以上', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  await page.evaluate(() => {
    globalData = { characters: ['虛構甲'], items: [] }; localHealthMap = {};
    membersMap = { '虛構甲': { avatar: '🧑', buddy: '🐾', memberType: 'main', mobility: 'self' } };
    toggleEmergencyMode();
  });
  await page.locator('.sos-triage-btn', { hasText: '4. 醫療卡' }).click();
  await page.evaluate(() => renderFamilyIdCards());
  const st = await page.locator('#family-idcards-box .id-card-name-line').first().evaluate(el => { const c = getComputedStyle(el); return { color: c.color, size: parseFloat(c.fontSize) }; });
  expect(st.color).toBe('rgb(255, 255, 255)');
  expect(st.size).toBeGreaterThanOrEqual(16);
  expect(errors, errors.join('\n')).toEqual([]);
});

// 體檢第 10 批 B14：防窺 PIN 只在平常遮住，緊急模式自動全部顯示，結束應變又遮住（資料都是虛構的，S-08）
test('防窺 PIN：平常遮住、緊急模式全部顯示、結束應變又遮住', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  const setupData = () => page.evaluate(() => {
    localStorage.setItem(STORAGE_KEYS.UI_PIN, '1234');
    globalData = { characters: ['虛構甲'], items: [] };
    membersMap = { '虛構甲': { avatar: '🧑', buddy: '🐾', memberType: 'main', mobility: 'self' } };
    localHealthMap = { '虛構甲': { blood: 'A型', medical: '對花生過敏', rallyNote: '' } };
    renderPlanTab();
  });
  await setupData();
  const box = page.locator('#family-idcards-box');
  await expect(box).not.toContainText('對花生過敏');
  expect(await page.evaluate(() => maskPhone('0900-000-000'))).toContain('***');
  // 平常先解鎖，進緊急模式再結束：要回到遮住，不延續解鎖
  await page.evaluate(() => { privacyRevealed = true; renderPlanTab(); });
  await expect(box).toContainText('對花生過敏');
  await enterEmergency(page);
  await expect(box).toContainText('對花生過敏');
  expect(await page.evaluate(() => maskPhone('0900-000-000'))).toBe('0900-000-000');
  await expect(page.locator('#privacy-status-text')).toHaveText('緊急模式：醫療資料和電話已全部顯示，結束應變後會再遮住。');
  await expect(page.locator('#btn-toggle-privacy')).toBeHidden();
  expect(await page.locator('#privacy-status-text').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  await page.evaluate(() => toggleEmergencyMode());
  await expect(page.locator('body')).not.toHaveClass(/emergency-mode/);
  expect(await page.evaluate(() => privacyRevealed)).toBe(false);
  await expect(box).not.toContainText('對花生過敏');
  expect(await page.locator('#btn-toggle-privacy').evaluate(el => el.style.display)).not.toBe('none'); // 結束後回到物資頁，按鈕所在分頁沒顯示，只看按鈕本身
  // 重開 App 時仍在緊急模式：全部顯示
  await enterEmergency(page);
  await page.reload();
  await page.waitForFunction(() => typeof renderPlanTab === 'function');
  await expect(page.locator('body')).toHaveClass(/emergency-mode/);
  await setupData();
  await expect(box).toContainText('對花生過敏');
  await page.evaluate(() => { toggleEmergencyMode(); localStorage.removeItem(STORAGE_KEYS.UI_PIN); });
  expect(errors, errors.join('\n')).toEqual([]);
});

// 體檢第 7 批 B11：可撐天數只看品名判斷規格，判斷不出就不算；0 就是 0；按 +／− 不弄丟單位
test.describe('可撐天數（體檢 B11）', () => {
  test('品名判斷：餅乾、罐頭不算飲水，防水、濾水、淨水不算，水才算', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    const r = await page.evaluate(() => {
      const cat = '💧 飲水與糧食';
      const t = n => { const d = resolveItemSpec('', { category: cat, name: n }); return d ? d.type + (d.ml || d.kcal || d.liters || d.uses) : null; };
      return { 餅乾: t('餅乾'), 罐頭: t('鮪魚罐頭'), 開罐器: t('開罐器'), 手電筒: t('防水手電筒'), 防水袋: t('防水袋'), 礦泉水2L: t('礦泉水 2L'), 水: t('水'), 濾水壺: t('濾水壺'), 淨水錠: t('淨水錠'), 生活水: t('儲水桶'), 次氯酸: t('次氯酸水') };
    });
    expect(r).toEqual({ 餅乾: 'food700', 罐頭: 'food700', 開罐器: null, 手電筒: null, 防水袋: null, 礦泉水2L: 'drink2000', 水: 'drink600', 濾水壺: null, 淨水錠: null, 生活水: 'util10', 次氯酸: null });
    // 災防顧問：這些不是飲水、不是家人的糧食，每個排除詞各驗一次
    const notCounted = await page.evaluate(() => ['水壺', '保溫水瓶', '水杯', '開水壺', '飲水機', '寵物罐頭', '狗糧', '貓罐頭', '飼料', '飯盒', '飯匙', '餐具', '麵粉'].filter(n => resolveItemSpec('', { category: '💧 飲水與糧食', name: n })));
    expect(notCounted).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('數量 0 不算、空白也不算並標示；分類是糧食但判斷不出就標「請選規格」', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    const r = await page.evaluate(() => {
      const mk = (name, qty) => ({ row: Math.random(), category: '💧 飲水與糧食', name, status: { '虛構甲': { state: 'ready', qty, exp: '', note: '', spec: '' } } });
      globalData = { characters: ['虛構甲'], items: [mk('餅乾', '10'), mk('礦泉水', '0'), mk('開罐器', '1'), mk('飲用水', '')] };
      const tot = calcPackSupplyTotals(['虛構甲']);
      return { tot, hints: globalData.items.map(i => supplyCountHint(i, i.status['虛構甲'])) };
    });
    expect(r.tot.drinkMl).toBe(0); // 0 瓶礦泉水、沒填數量的飲用水都不算（災防顧問：沒填不等於有 1 份）
    expect(r.tot.foodKcal).toBe(7000);
    expect(r.hints).toEqual(['', '', '未算入天數（是水或糧食請選規格）', '數量未填，未算入天數']);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('按 +／−：「18瓶」變「19瓶」；「1.5L 12瓶」不自動改；按到 0 存「0」', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    const r = await page.evaluate(() => {
      localStorage.removeItem('camp_gas_url');
      const mk = (row, qty) => ({ row, category: '💧 飲水與糧食', name: '礦泉水', status: { '虛構甲': { state: 'ready', qty, exp: '', note: '', spec: '' } } });
      globalData = { characters: ['虛構甲'], items: [mk(1, '18瓶'), mk(2, '1.5L 12瓶'), mk(3, '1')] };
      currentChar = '虛構甲';
      stepQty(1, '虛構甲', 1); stepQty(3, '虛構甲', -1); stepQty(2, '虛構甲', 1);
      return globalData.items.map(i => i.status['虛構甲'].qty);
    });
    expect(r).toEqual(['19瓶', '1.5L 12瓶', '0']);
    await expect(page.locator('#toast-container')).toContainText('好幾個數字');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 體檢第 8 批：補傳失敗時剛改的內容不從畫面消失（B9）；雲端連不上時新增的物資不遺失（B10）
// 在頁面裡換掉 fetch 模擬後端（不經 Service Worker、不連外網，WebKit 也一樣）；網址、通行碼、物資都是虛構的（S-08）
test.describe('同步失敗不遺失（體檢 B9、B10）', () => {
  const FAKE_GAS = 'https://script.google.com/macros/s/TEST-FAKE-ID/exec';
  async function setup(page, handler) {
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(({ gas, handler }) => {
      localStorage.setItem('camp_gas_url', gas); localStorage.setItem('camp_gas_pin', 'TESTPIN99');
      const item = (row, id, name, qty) => ({ row, id, category: '💧 飲水與糧食', name, status: { '虛構甲': { state: 'ready', qty, exp: '', note: '', spec: '' } } });
      window.__cloud = { characters: ['虛構甲'], items: [item(2, 'it_a', '礦泉水', '3')] };
      globalData = JSON.parse(JSON.stringify(window.__cloud)); currentChar = '虛構甲';
      window.__posts = [];
      const realFetch = window.fetch;
      const H = new Function('body', 'cloud', handler);
      window.fetch = (u, o) => {
        if (!String(u).startsWith(gas)) return realFetch(u, o);
        const body = o && o.body ? JSON.parse(o.body) : { action: 'getAll' };
        window.__posts.push(body);
        const r = H(body, window.__cloud);
        if (r === 'FAIL') return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(new Response(JSON.stringify(r), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      };
    }, { gas: FAKE_GAS, handler });
    return errors;
  }
  const READ_OK = `if (body.action === 'getAll') return { ok: true, inventory: JSON.parse(JSON.stringify(cloud)), members: { '虛構甲': { memberType: 'main' } }, locations: [], contacts: [] };`;
  test('B9：補傳失敗、讀取成功時，剛改的數量仍顯示，佇列保留', async ({ page }) => {
    const errors = await setup(page, READ_OK + ` return 'FAIL';`);
    const r = await page.evaluate(async () => {
      offlineQueue = []; enqueueAction({ action: 'updateItem', row: 2, itemId: 'it_a', itemName: '礦泉水', charName: '虛構甲', state: 'ready', expDate: '', qty: '9', textNote: '', spec: '' });
      await syncWithServer(true);
      return { qty: globalData.items.find(i => i.id === 'it_a').status['虛構甲'].qty, queued: offlineQueue.length };
    });
    expect(r).toEqual({ qty: '9', queued: 1 });
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('B9：沒有物資 ID 時品名對不上就不疊，避免疊錯列', async ({ page }) => {
    const errors = await setup(page, READ_OK + ` return 'FAIL';`);
    const r = await page.evaluate(async () => {
      window.__cloud.items[0].id = ''; offlineQueue = [];
      enqueueAction({ action: 'updateItem', row: 2, itemName: '別的物資', charName: '虛構甲', state: 'ready', expDate: '', qty: '9', textNote: '', spec: '' });
      await syncWithServer(true);
      return globalData.items[0].status['虛構甲'].qty;
    });
    expect(r).toBe('3');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('B10：連不上雲端時新增物資，存在手機並進補傳，不顯示英文錯誤', async ({ page }) => {
    const errors = await setup(page, `return 'FAIL';`);
    await page.evaluate(() => { offlineQueue = []; openAddItemModal(); });
    await page.fill('#modal-item-name', '虛構口糧');
    await page.fill('#modal-item-cat', '💧 飲水與糧食');
    await page.evaluate(() => document.querySelectorAll('#modal-chars-list input').forEach(i => { i.checked = true; }));
    await page.locator('#item-modal button', { hasText: '儲存' }).click();
    await expect(page.locator('#toast-container')).toContainText('已存在這支手機');
    await expect(page.locator('#toast-container')).not.toContainText('Failed');
    const r = await page.evaluate(() => ({ has: globalData.items.some(i => i.name === '虛構口糧'), q: offlineQueue.map(q => q.action) }));
    expect(r).toEqual({ has: true, q: ['addItem'] });
    expect(errors, errors.join('\n')).toEqual([]);
  });
  test('B10：通行碼被拒時進補傳，但自動補傳不會用錯的碼一直重送', async ({ page }) => {
    const errors = await setup(page, `return { ok: false, authRequired: true, error: 'PIN' };`);
    const r = await page.evaluate(async () => {
      offlineQueue = [];
      document.getElementById('modal-item-name').value = '虛構罐頭';
      document.getElementById('modal-item-cat').value = '💧 飲水與糧食';
      document.getElementById('edit-item-row').value = '';
      document.getElementById('modal-chars-list').innerHTML = '<input type="checkbox" value="虛構甲" checked>';
      await saveItemModal();
      const before = window.__posts.length;
      await flushOfflineQueue(false);
      return { queued: offlineQueue.length, resent: window.__posts.length - before, has: globalData.items.some(i => i.name === '虛構罐頭') };
    });
    expect(r).toEqual({ queued: 1, resent: 0, has: true });
    expect(errors, errors.join('\n')).toEqual([]);
  });
  for (const [label, reply] of [['後端忙碌（BUSY）', `return { ok: false, code: 'BUSY', error: 'busy' };`], ['後端出錯但沒有 code（舊版）', `return { ok: false, error: 'Exception: Service timed out' };`]]) {
    test('B10：' + label + '時也進補傳，不顯示英文', async ({ page }) => {
      const errors = await setup(page, reply);
      const r = await page.evaluate(async () => {
        offlineQueue = [];
        document.getElementById('modal-item-name').value = '虛構罐頭';
        document.getElementById('modal-item-cat').value = '💧 飲水與糧食';
        document.getElementById('edit-item-row').value = '';
        document.getElementById('modal-chars-list').innerHTML = '<input type="checkbox" value="虛構甲" checked>';
        await saveItemModal();
        return { q: offlineQueue.map(q => q.action), has: globalData.items.some(i => i.name === '虛構罐頭') };
      });
      expect(r).toEqual({ q: ['addItem'], has: true });
      await expect(page.locator('#toast-container')).not.toContainText('Exception');
      expect(errors, errors.join('\n')).toEqual([]);
    });
  }
  test('B10：後端明確說重送也不會成功時，不進補傳，剛填的內容放回視窗', async ({ page }) => {
    const errors = await setup(page, `return { ok: false, code: 'UNKNOWN_ACTION', error: 'Unknown action' };`);
    await page.evaluate(() => { offlineQueue = []; openAddItemModal(); });
    await page.fill('#modal-item-name', '虛構罐頭');
    await page.fill('#modal-item-cat', '💧 飲水與糧食');
    await page.evaluate(() => document.querySelectorAll('#modal-chars-list input').forEach(i => { i.checked = true; }));
    await page.locator('#item-modal button', { hasText: '儲存' }).click();
    await expect(page.locator('#toast-container')).toContainText('剛填的內容還在');
    await expect(page.locator('#toast-container')).not.toContainText('Unknown');
    expect(await page.evaluate(() => offlineQueue.length)).toBe(0);
    await expect(page.locator('#item-modal')).toHaveClass(/open/);
    expect(await page.inputValue('#modal-item-name')).toBe('虛構罐頭');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 小修正（2026-12-27）：數量裡的容量不算份數；看不懂的數量不算；醫療卡按鈕不折字、緊急模式夠大、「未填寫」看得見
test.describe('小修正（數量解析、醫療卡按鈕）', () => {
  test('數量：容量不算份數，沒有數字的不算', async ({ page }) => {
    const errors = await open(page, site.url + '/index.html');
    const r = await page.evaluate(() => ['1.5L 12瓶', '500ml*24', '2公升 3瓶', '1.5 L', '1.5L', '2L x 6', '18瓶', '一箱', '兩瓶', ''].map(q => parseQtyNumber(q)));
    expect(r).toEqual([12, 24, 3, 1, 1, 6, 18, 0, 0, 0]);
    const hint = await page.evaluate(() => supplyCountHint({ category: '💧 飲水與糧食', name: '礦泉水' }, { state: 'ready', qty: '一箱', spec: '' }));
    expect(hint).toBe('數量看不懂，未算入天數');
    expect(errors, errors.join('\n')).toEqual([]);
  });
  for (const em of [false, true]) {
    test('醫療卡按鈕不折字、高度夠（' + (em ? '緊急模式 68px' : '平時 48px') + '）', async ({ page }) => {
      const errors = await open(page, site.url + '/index.html');
      await page.evaluate(em => {
        globalData = { characters: ['虛構甲'], items: [] }; localHealthMap = {};
        membersMap = { '虛構甲': { avatar: '🧑', buddy: '🐾', memberType: 'main', mobility: 'self' } };
        if (em) toggleEmergencyMode(); else { switchTab('guide'); setGuideSubMode('plan'); }
      }, em);
      if (em) await page.locator('.sos-triage-btn', { hasText: '4. 醫療卡' }).click();
      await page.evaluate(() => renderFamilyIdCards());
      const btns = await page.locator('#family-idcards-box .id-card-btn').evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.3; return { h: r.height, fs: parseFloat(getComputedStyle(el).fontSize), lines: Math.round((el.scrollHeight - parseFloat(getComputedStyle(el).paddingTop) - parseFloat(getComputedStyle(el).paddingBottom)) / lh) }; }));
      expect(btns.length).toBe(2);
      for (const b of btns) {
        expect(b.h).toBeGreaterThanOrEqual(em ? 68 : 48);
        if (em) expect(b.fs).toBeGreaterThanOrEqual(16);
      }
      const oneLine = await page.locator('#family-idcards-box .id-card-btn').evaluateAll(els => els.every(el => el.getClientRects().length === 1 && el.innerText.split('\n').length === 1 && getComputedStyle(el).whiteSpace === 'nowrap'));
      expect(oneLine).toBe(true);
      if (em) {
        const c = await page.locator('#family-idcards-box .id-card-empty').first().evaluate(el => getComputedStyle(el).color);
        expect(c).toBe('rgb(255, 255, 255)');
      }
      expect(errors, errors.join('\n')).toEqual([]);
    });
  }
});

test('緊急模式：四大卡、報案、求救簡訊、止血帶、閃光、醫療卡、平安 QR、長按結束都能用', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  await checkEmergencyUsable(page);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('離線：Service Worker 裝好後斷網重新載入，緊急模式能用（D-05）', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright 的 WebKit 不支援 Service Worker 離線測試');
  const errors = await open(page, site.url + '/index.html');
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15_000 }).catch(async () => { await page.reload(); });
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15_000 });
  const swUrl = await page.evaluate(() => navigator.serviceWorker.controller.scriptURL);
  expect(swUrl).toContain('v=' + encodeURIComponent(APP_VERSION));
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(() => typeof switchTab === 'function');
  await checkEmergencyUsable(page);
  await page.context().setOffline(false);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('改版後離線：舊版載入、換新檔案連網載入一次、再斷網重新載入，緊急模式能用', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright 的 WebKit 不支援 Service Worker 離線測試');
  // 把網站複製到暫存資料夾，在複本上「部署新版」
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-site-'));
  fs.cpSync(ROOT, tmp, { recursive: true, filter: s => !/[\\/](node_modules|\.git|test-results|tests)([\\/]|$)/.test(s) });
  const s2 = await startServer(tmp);
  try {
    const errors = await open(page, s2.url + '/index.html');
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15_000 }).catch(async () => { await page.reload(); });
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15_000 });
    // 部署新版：改版號，連帶換掉 css（之後還有 js）的 ?v=，舊 SW 的快取裡沒有新網址的檔案（工程顧問 (c)）
    const NEW = APP_VERSION + '-smoke';
    for (const f of fs.readdirSync(tmp, { recursive: true }).map(String).filter(f => /\.(html|js|css)$/.test(f) && !f.includes('vendor'))) {
      const p = path.join(tmp, f); const t = fs.readFileSync(p, 'utf8');
      if (t.includes(APP_VERSION)) fs.writeFileSync(p, t.split(APP_VERSION).join(NEW));
    }
    await page.reload();
    await page.waitForFunction(() => typeof switchTab === 'function');
    await page.waitForTimeout(1500);
    await page.context().setOffline(true);
    await page.reload();
    await page.waitForFunction(() => typeof switchTab === 'function');
    // 拆檔後改成完整檢查（災防顧問 PR 85 提醒 1）：新 HTML 配新 css，緊急模式每一項都要能操作
    await checkEmergencyUsable(page);
    await page.context().setOffline(false);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await s2.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// 一個非緊急的 js 檔載入失敗或載入時出錯，緊急模式照樣能用（災防顧問 v3.0 諮詢第 3 點、工程顧問 PR D 條件 2）
// 「擋掉」：檔案整個沒載入。「出錯」：檔案第一行就丟錯（函式宣告還在，但 let／const 都不能用）。
// 檢查：用畫面上的按鈕進入緊急模式並跑完整檢查；再模擬「緊急模式中重新開 App」；緊急模式自己的檔（core、emergency）不可丟錯。
const EMERGENCY_FILES = ['js/core.js', 'js/emergency.js'];
const LOCAL_JS = [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/<script\b[^>]*\bsrc\s*=\s*["']\.\/(js\/[^"'?#]+\.js)/gi)].map(m => m[1]);
// 不開 Service Worker：它自己抓檔案、自己快取，page.route 擋不到，重新開 App 時會拿到快取裡沒壞的檔
test.describe('一個檔壞掉', () => {
test.use({ serviceWorkers: 'block' });
for (const broken of LOCAL_JS.filter(f => !EMERGENCY_FILES.includes(f))) {
  for (const mode of ['擋掉', '出錯']) {
    test(`${mode} ${broken}：緊急模式照樣能用`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', '每個檔各跑一次，只在 Chromium 跑以節省 CI 時間');
      const emErrors = [];
      page.on('pageerror', e => { if (/\/js\/(core|emergency)\.js/.test(e.stack || '')) emErrors.push(e.stack); });
      await page.route(u => new URL(u).pathname.endsWith('/' + broken), async r => {
        if (mode === '擋掉') return r.abort();
        const body = fs.readFileSync(path.join(ROOT, broken), 'utf8');
        return r.fulfill({ status: 200, contentType: 'application/javascript', body: "throw new Error('測試：模擬載入出錯');\n" + body });
      });
      await open(page, site.url + '/index.html');
      await page.locator('#btn-emergency-mode').click();
      await checkEmergencyUsable(page);
      // 緊急模式中重新開 App：直接回到緊急頁
      await page.evaluate(() => localStorage.setItem('camp_emergency_mode', '1'));
      await page.reload();
      await expect(page.locator('body')).toHaveClass(/emergency-mode/);
      await expect(page.locator('#guide-sop-pane')).toBeVisible();
      await expect(page.locator('#guide-sop-pane .sos-triage-btn')).toHaveCount(4);
      await expect(page.locator('#btn-em-end')).toBeVisible();
      // 避難判定結果區不可空白；plan.js 沒載入時顯示白話提示（災防顧問 PR 95 必改）
      await page.evaluate(() => setGuideSubMode('plan'));
      const dec = (await page.locator('#decision-result-box').textContent()).trim();
      expect(dec.length, '避難判定結果區不可空白').toBeGreaterThan(0);
      if (broken === 'js/plan.js' && mode === '擋掉') expect(dec).toBe('⚠️ 判定結果暫時無法顯示。上面紅線任一項成立，就立即撤離；不確定時，請聽從消防人員、里長或廣播的指示。');
      expect(emErrors, emErrors.join('\n')).toEqual([]);
    });
  }
}
});

// 通行碼安全提醒四點（工項 72 前端）：在設定頁看得到、字級至少 12px、不出現「加密」以外的誤導（S-03）
test('設定頁有通行碼安全提醒四點', async ({ page }) => {
  const errors = await open(page, site.url + '/index.html');
  await page.evaluate(() => { switchTab('camp'); setCampSubMode('sys'); toggleInfoSection('camp-sys-sec'); document.getElementById('camp-cloud-adv-box').style.display = 'block'; });
  const note = page.locator('.pin-safety-note');
  await expect(note).toBeVisible();
  await expect(note.locator('li')).toHaveCount(4);
  await expect(note).toContainText('不是加密');
  const fs = await note.locator('li').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(fs).toBeGreaterThanOrEqual(12);
  await noHScroll(page);
  expect(errors, errors.join('\n')).toEqual([]);
});

// 拍標籤辨識金鑰已設定時的說明（工項 69 前端）：假後端；GAS 網址、通行碼、金鑰都是虛構的（S-08）
test.describe('拍標籤辨識金鑰', () => {
  const FAKE_GAS = 'https://script.google.com/macros/s/TEST-FAKE-ID/exec';
  const FAKE_GAS_2 = 'https://script.google.com/macros/s/TEST-FAKE-ID-2/exec';
  async function setup(page, reply) {
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(gas => { localStorage.setItem('camp_gas_url', gas); localStorage.setItem('camp_gas_pin', 'TESTPIN99'); }, FAKE_GAS);
    await page.route(u => u.toString().startsWith('https://script.google.com/'), async r => {
      const body = JSON.parse(r.request().postData() || '{}');
      const res = reply(body);
      if (res === 'ABORT') return r.abort();
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(res) });
    });
    await page.evaluate(() => { switchTab('camp'); document.getElementById('camp-cloud-adv-box').style.display = 'block'; renderCampTab(); });
    return errors;
  }
  const state = page => page.evaluate(() => ({ note: !document.getElementById('gemini-key-set').hidden, entry: !document.getElementById('gemini-key-entry').hidden }));
  const toastText = page => page.evaluate(() => [...document.querySelectorAll('#toast-container .toast')].map(t => t.innerText).join('|'));
  async function save(page) {
    // 設定區在折疊的進階區塊裡，不靠點開版面，直接填值
    await page.evaluate(() => { document.getElementById('setting-gemini-key').value = 'AIzaSy-FAKE-KEY-FOR-TEST-ONLY'; });
    await page.evaluate(() => saveGeminiApiKey());
  }

  test('存成功：之後只顯示「已設定」說明，輸入框藏起來；換網址就恢復', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const errors = await setup(page, b => (b.action === 'setGeminiKey' ? { ok: true, hasGeminiKey: true } : { ok: true }));
    expect(await state(page)).toEqual({ note: false, entry: true });
    await save(page);
    expect(await state(page)).toEqual({ note: true, entry: false });
    await expect(page.locator('#gemini-key-set')).toContainText('拍標籤辨識物資的功能已經設定好了');
    const fs = await page.locator('#gemini-key-set').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(fs).toBeGreaterThanOrEqual(12);
    await noHScroll(page);
    // 換一個雲端網址：紀錄不沿用
    await page.evaluate(gas => { localStorage.setItem('camp_gas_url', gas); applyGeminiKeyState(); }, FAKE_GAS_2);
    expect(await state(page)).toEqual({ note: false, entry: true });
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('雲端已經有金鑰：說「已設定好了」，不出現「儲存失敗」', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const errors = await setup(page, b => (b.action === 'setGeminiKey' ? { ok: false, code: 'GEMINI_KEY_EXISTS', hasGeminiKey: true, error: '已經設定過金鑰' } : { ok: true }));
    await save(page);
    const t = await toastText(page);
    expect(t).toContain('拍標籤辨識物資的功能已經設定好了');
    expect(t).not.toMatch(/儲存失敗|❌/);
    expect(await state(page)).toEqual({ note: true, entry: false });
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('金鑰格式錯：顯示後端中文說明，輸入框不藏', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const errors = await setup(page, b => (b.action === 'setGeminiKey' ? { ok: false, code: 'INVALID_KEY', hasGeminiKey: false, error: '金鑰格式不正確，請確認是否完整複製' } : { ok: true }));
    await save(page);
    expect(await toastText(page)).toContain('金鑰格式不正確');
    expect(await state(page)).toEqual({ note: false, entry: true });
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('連不上雲端：白話提示，沒有英文原文', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const errors = await setup(page, b => (b.action === 'setGeminiKey' ? 'ABORT' : { ok: true }));
    await save(page);
    const t = await toastText(page);
    expect(t).toContain('現在連不上雲端，這次沒有儲存');
    expect(t).not.toMatch(/[A-Za-z]{4,}/);
    expect(await state(page)).toEqual({ note: false, entry: true });
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('拍標籤時雲端說沒有金鑰：設定頁恢復可輸入', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const errors = await setup(page, b => {
      if (b.action === 'setGeminiKey') return { ok: true, hasGeminiKey: true };
      if (b.action === 'recognizeLabel') return { ok: false, noKey: true, error: '尚未設定金鑰' };
      return { ok: true };
    });
    await save(page);
    expect(await state(page)).toEqual({ note: true, entry: false });
    await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 20; c.height = 20;
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      handleLabelPhotoOcr({ target: { files: [new File([blob], 'label.png', { type: 'image/png' })], value: '' } });
    });
    await expect.poll(() => state(page)).toEqual({ note: false, entry: true });
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 離線補傳分批送（工項 70 前端）：假後端，250 筆分 5 批（每批 50 筆）。GAS 網址、通行碼都是虛構的（S-08）
test.describe('離線補傳分批', () => {
  const FAKE_GAS = 'https://script.google.com/macros/s/TEST-FAKE-ID/exec';
  const makeQueue = n => Array.from({ length: n }, (_, i) => ({ action: 'addContact', contact: { id: 'c' + (i + 1), name: '虛構聯絡人' + (i + 1) }, reqId: 'r-' + (i + 1) }));
  // 開好 App 後才放佇列與網址，再接上假後端（open() 會擋掉所有外部網址，後註冊的 route 優先）
  async function setup(page, n, onBatch) {
    const posts = [];
    const errors = await open(page, site.url + '/index.html');
    await page.evaluate(({ q, gas }) => {
      localStorage.setItem('camp_gas_url', gas);
      localStorage.setItem('camp_gas_pin', 'TESTPIN99');
      localStorage.setItem('camp_offline_queue_v19', JSON.stringify(q));
      offlineQueue = q;
    }, { q: makeQueue(n), gas: FAKE_GAS });
    await page.route(u => u.toString().startsWith(FAKE_GAS), async r => {
      const body = JSON.parse(r.request().postData() || '{}');
      if (body.action !== 'batchSync') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      posts.push(body.actions.map(a => a.reqId));
      const res = await onBatch(posts.length, body);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(res) });
    });
    return { posts, errors };
  }
  const queueIds = page => page.evaluate(() => JSON.parse(localStorage.getItem('camp_offline_queue_v19') || '[]').map(q => q.reqId));
  const toastText = page => page.evaluate(() => [...document.querySelectorAll('#toast-container .toast')].map(t => t.innerText).join('|'));
  const ids = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => 'r-' + (from + i));

  test('250 筆分 5 批全部送達，依原順序，佇列清空', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const { posts, errors } = await setup(page, 250, () => ({ ok: true, skipped: [] }));
    await page.evaluate(() => flushOfflineQueue(true));
    expect(posts.map(p => p.length)).toEqual([50, 50, 50, 50, 50]);
    expect(posts.flat()).toEqual(ids(1, 250));
    expect(await queueIds(page)).toEqual([]);
    expect(await toastText(page)).toContain('250 筆都已經存到雲端');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('第 2 批失敗：第 1 批已移除、其餘留著；再同步只送剩下的', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    let failSecond = true;
    const { posts, errors } = await setup(page, 250, n => (n === 2 && failSecond ? { ok: false, error: 'Service Spreadsheets timed out' } : { ok: true, skipped: [] }));
    await page.evaluate(() => flushOfflineQueue(true));
    expect(posts.map(p => p.length)).toEqual([50, 50]);
    expect(await queueIds(page)).toEqual(ids(51, 250));
    await expect(page.locator('#pending-badge')).toHaveText('待同步 200 筆');
    const t = await toastText(page);
    expect(t).toContain('還有 200 筆還沒存到雲端（已經存好 50 筆）');
    expect(t).not.toMatch(/Service|timed out/);
    failSecond = false;
    posts.length = 0;
    await page.evaluate(() => flushOfflineQueue(true));
    expect(posts.flat()).toEqual(ids(51, 250));
    expect(await queueIds(page)).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('通行碼錯誤：第 1 批就停，全部留在佇列', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const { posts, errors } = await setup(page, 250, () => ({ ok: false, authRequired: true, error: '通行碼錯誤' }));
    await page.evaluate(() => flushOfflineQueue(true));
    expect(posts.length).toBe(1);
    expect(await queueIds(page)).toEqual(ids(1, 250));
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('送了幾批後才遇到通行碼錯誤：總結寫出已存和沒存的筆數，也說明通行碼', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    const { posts, errors } = await setup(page, 250, n => (n === 3 ? { ok: false, authRequired: true, error: '通行碼錯誤' } : { ok: true, skipped: [] }));
    await page.evaluate(() => flushOfflineQueue(true));
    expect(posts.length).toBe(3);
    expect(await queueIds(page)).toEqual(ids(101, 250));
    const t = await toastText(page);
    expect(t).toContain('還有 150 筆還沒存到雲端（已經存好 100 筆）');
    expect(t).toContain(await page.evaluate(() => PIN_WRONG_WRITE_MSG));
    expect(await page.locator('#toast-container .toast-sticky').count()).toBe(1);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('送出期間新改的資料不會被清掉；重複觸發只跑一輪', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑以節省 CI 時間');
    let release;
    const gate = new Promise(r => { release = r; });
    const { posts, errors } = await setup(page, 120, async n => { if (n === 1) await gate; return { ok: true, skipped: [] }; });
    await page.evaluate(() => { window.__flush = flushOfflineQueue(true); });
    await expect.poll(() => posts.length).toBe(1);
    // 第 1 批還在送：又改了一筆、又觸發一次補傳
    const same = await page.evaluate(() => {
      enqueueAction({ action: 'addContact', contact: { id: 'c-new', name: '虛構新聯絡人' }, reqId: 'r-new' });
      return flushOfflineQueue(true) === window.__flush;
    });
    expect(same).toBe(true);
    release();
    await page.evaluate(() => window.__flush);
    expect(posts.map(p => p.length)).toEqual([50, 50, 21]);
    expect(posts.flat()).toEqual([...ids(1, 120), 'r-new']);
    expect(await queueIds(page)).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// 看過的圖磚（12/8 Android 補測發現）：瀏覽過的圖磚存進手機，斷網重新開還看得到底圖。擁有者 12/28 決定保留到自備圖資上線（第 10 批），畫面上不再稱為離線地圖
test('看過的圖磚：連網看過的會存起來，斷網重新開還顯示得出來', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright 的 WebKit 不支援 Service Worker 離線測試');
  // 假的圖磚伺服器：1×1 PNG，帶 CORS 標頭（OSM 圖磚伺服器也有）；context.route 也攔得到 Service Worker 發出的請求
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const tileHosts = new Set();
  await page.context().route(u => /tile\.openstreetmap\.org$/.test(new URL(u).hostname), r => {
    tileHosts.add(new URL(r.request().url()).hostname);
    return r.fulfill({ status: 200, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: PNG });
  });
  const errors = await open(page, site.url + '/index.html');
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15_000 }).catch(async () => { await page.reload(); });
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await page.evaluate(() => switchTab('map'));
  await page.waitForSelector('#map img.leaflet-tile-loaded');
  expect([...tileHosts]).toEqual(['tile.openstreetmap.org']); // 不用 a/b/c 子網域，才對得上預存的網址
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('disaster-map-tiles-v1')).keys()).length)).toBeGreaterThan(0);
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(() => typeof switchTab === 'function');
  await page.evaluate(() => switchTab('map'));
  await page.waitForSelector('#map img.leaflet-tile-loaded', { timeout: 10_000 });
  await page.context().setOffline(false);
  expect(errors, errors.join('\n')).toEqual([]);
});
