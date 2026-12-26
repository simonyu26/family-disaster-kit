    // ================= P1-1: 地圖點擊放圖釘、全點位離線包與 AED 依點位切換 =================
    let pinDropMode = false;
    let droppedPinMarker = null;
    let droppedPinCoords = null;
    let currentAedSourceKey = 'current';


    function togglePinDropMode() {
      pinDropMode = !pinDropMode;
      const btn = document.getElementById('btn-pin-drop');
      const banner = document.getElementById('pin-drop-banner');
      if (btn) btn.classList.toggle('pin-active', pinDropMode);
      if (banner) banner.style.display = pinDropMode ? 'flex' : 'none';
      if (pinDropMode) {
        showToast('📌 請直接點擊地圖任意位置放置圖釘（可拖曳微調）', 'info');
      }
    }


    function placeOrMoveDroppedPin(lat, lng) {
      if (!mapInstance) return;
      droppedPinCoords = { lat, lng };
      if (!droppedPinMarker) {
        droppedPinMarker = L.marker([lat, lng], { draggable: true }).addTo(mapInstance);
        droppedPinMarker.bindPopup('📌 自訂圖釘（拖曳可微調位置）').openPopup();
        droppedPinMarker.on('dragend', () => {
          const p = droppedPinMarker.getLatLng();
          droppedPinCoords = { lat: p.lat, lng: p.lng };
          const txt = document.getElementById('pin-drop-text');
          if (txt) txt.innerText = `📌 已微調圖釘：(${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`;
        });
      } else {
        droppedPinMarker.setLatLng([lat, lng]).openPopup();
      }
      const txt = document.getElementById('pin-drop-text');
      if (txt) txt.innerText = `📌 已放置圖釘：(${lat.toFixed(5)}, ${lng.toFixed(5)})，可拖曳微調`;
    }


    function saveDroppedPinAsLocation() {
      if (!droppedPinCoords) { showToast('請先點擊地圖放置圖釘', 'warn'); return; }
      prefillLocation('自訂集合點', droppedPinCoords.lat, droppedPinCoords.lng);
      pinDropMode = false;
      const btn = document.getElementById('btn-pin-drop');
      const banner = document.getElementById('pin-drop-banner');
      if (btn) btn.classList.remove('pin-active');
      if (banner) banner.style.display = 'none';
    }


    function populateAedLocationSelect() {
      const sel = document.getElementById('aed-loc-select');
      if (!sel) return;
      const prev = sel.value || 'current';
      sel.innerHTML = '<option value="current">📍 目前／畫面周邊 AED</option>';
      (locationsData || []).forEach(loc => {
        const cnt = (aedsByLocCache[loc.id] || []).length;
        sel.innerHTML += `<option value="${escapeHtml(loc.id)}">📌 ${escapeHtml(loc.name)}（已存 ${Number(cnt)} 台）</option>`;
      });
      sel.value = [...sel.options].some(o => o.value === prev) ? prev : 'current';
    }


    function onSelectAedSource(val) {
      currentAedSourceKey = val;
      if (val !== 'current') {
        const loc = locationsData.find(l => l.id === val);
        if (loc && mapInstance) mapInstance.setView([loc.lat, loc.lng], 15);
      }
      renderSosInlineAeds(); renderAedLocations(); // 緊急頁清單先畫，地圖程式庫沒載入也看得到
    }


    // 回傳 AED 陣列；兩個來源都查不到（斷線、被擋、逾時）回 null，呼叫的地方就保留舊的快取（工項 78）
    async function fetchAedsForCoord(lat, lng) {
      lat = roundCoord(lat); lng = roundCoord(lng);
      let reached = false;
      const url = getGasUrl();
      if (url) {
        try {
          const res = await fetchGasWithTimeout(`${url}?action=getAeds&lat=${lat}&lng=${lng}&_t=${Date.now()}`); // 逾時就改查 OSM（D-06）
          const json = await res.json();
          if (json.ok && Array.isArray(json.aeds)) { reached = true; if (json.aeds.length > 0) return json.aeds; }
        } catch (e) {}
      }
      try {
        const query = `[out:json][timeout:10];node["emergency"="defibrillator"](around:2000,${lat},${lng});out body 20;`;
        const res = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query));
        const data = await res.json();
        if (Array.isArray(data.elements)) {
          return data.elements.map(el => ({
            name: (el.tags && (el.tags['defibrillator:location'] || el.tags.name || el.tags.operator)) || '公共 AED 點位',
            place: (el.tags && (el.tags['defibrillator:location'] || el.tags.description)) || 'OpenStreetMap 登錄點',
            addr: (el.tags && el.tags['addr:full']) || '',
            lat: el.lat, lng: el.lon
          }));
        }
      } catch (e) {}
      return reached ? [] : null;
    }


    async function downloadAllLocationsOfflinePack() {
      if (!navigator.onLine) { showToast('🟠 預載離線包需要網路連線', 'warn'); return; }
      if (!(locationsData && locationsData.length > 0) && !mapInstance) { showToast('🟠 請先釘選集合點，或打開地圖移到要下載的地方', 'warn'); return; }
      const targets = (locationsData && locationsData.length > 0)
        ? locationsData
        : [{ id: 'current', name: '目前地圖中心', lat: mapInstance.getCenter().lat, lng: mapInstance.getCenter().lng }];


      const urlSet = new Set();
      targets.forEach(t => {
        const minLat = t.lat - 0.011, maxLat = t.lat + 0.011;
        const minLng = t.lng - 0.013, maxLng = t.lng + 0.013;
        [14, 15, 16].forEach(z => {
          const x1 = lng2tile(minLng, z), x2 = lng2tile(maxLng, z), y1 = lat2tile(maxLat, z), y2 = lat2tile(minLat, z);
          for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) {
            for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) urlSet.add(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`);
          }
        });
      });


      const urls = [...urlSet];
      const overLimit = (await tileCacheCount()) + urls.length > TILE_CACHE_MAX;
      if (!confirm(`準備為 ${targets.length} 個避難點位統一下載周邊離線圖磚（共 ${urls.length} 張）並同步快取各點周邊 AED，是否繼續？` + (overLimit ? `\n\n⚠️ ${TILE_LIMIT_MSG}` : ''))) return;


      const btn = document.getElementById('btn-download-all-pack'), progEl = document.getElementById('tile-progress');
      btn.disabled = true; progEl.style.display = 'block';
      const cache = await caches.open('disaster-map-tiles-v1');
      let done = 0, tileFail = 0; // 失敗的張數要算出來，不可說成已完成（工項 78，D-01）
      for (let i = 0; i < urls.length; i += 6) {
        await Promise.all(urls.slice(i, i + 6).map(async (u) => {
          try { if (!(await cache.match(u))) { const res = await fetch(u); if (res.ok) await cache.put(u, res); else tileFail++; } } catch (e) { tileFail++; }
          done++;
        }));
        progEl.innerText = `📥 預載全點位圖磚中：${done} / ${urls.length} 張 (${Math.round((done / urls.length) * 100)}%)`;
      }


      let aedFail = 0;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        progEl.innerText = `❤️ 預載【${t.name}】周邊 AED（${i + 1}/${targets.length}）...`;
        const aeds = await fetchAedsForCoord(t.lat, t.lng);
        if (aeds === null) { aedFail++; continue; } // 查不到就保留舊的 AED，不清空
        if (t.id === 'current') {
          aedsData = aeds;
          localStorage.setItem('camp_aeds_cache_v20', JSON.stringify(aedsData));
        } else {
          aedsByLocCache[t.id] = aeds;
        }
      }
      localStorage.setItem('camp_aeds_by_loc_v22', JSON.stringify(aedsByLocCache));
      btn.disabled = false;
      const trimmed = await trimTileCacheToMax();
      populateAedLocationSelect();
      renderSosInlineAeds(); renderAedLocations(); // 緊急頁清單先畫，地圖程式庫沒載入也看得到
      updateTileCacheCount();
      if (tileFail || aedFail) {
        const msg = `⚠️ 有 ${tileFail} 張地圖、${aedFail} 個地點的 AED 沒下載到，請在網路穩定時再按一次。` + (trimmed ? TILE_LIMIT_MSG : '');
        progEl.innerText = msg;
        showToast(msg, 'warn', { sticky: true });
      } else {
        progEl.innerText = `✅ 已完成 ${targets.length} 個避難點之離線地圖與 AED 預載！` + (trimmed ? TILE_LIMIT_MSG : '');
        showToast(trimmed ? '⚠️ ' + TILE_LIMIT_MSG : '✅ 全點位離線地圖與周邊 AED 已安裝完成！', trimmed ? 'warn' : 'success', trimmed ? { sticky: true } : undefined);
      }
    }


    // ================= P1-2 (v2.6 升級): 震後 30 秒建物快篩＋避難判定樹＋失聯匯合協議 =================
    function loadDecisionAndReunify() {
      const dec = readDecisionProfile();
      if (document.getElementById('dec-floor')) document.getElementById('dec-floor').value = dec.floor || 'mid';
      if (document.getElementById('dec-struct')) document.getElementById('dec-struct').value = dec.struct || 'good';
      if (document.getElementById('dec-hazard')) document.getElementById('dec-hazard').value = dec.hazard;
      if (document.getElementById('chk-bldg-crack')) document.getElementById('chk-bldg-crack').checked = !!dec.crack;
      if (document.getElementById('chk-bldg-door')) document.getElementById('chk-bldg-door').checked = !!dec.door;
      renderDecisionResult(dec);


      const reu = JSON.parse(localStorage.getItem('camp_reunify_plan_v22') || '{}');
      if (document.getElementById('reunify-h1')) document.getElementById('reunify-h1').value = reu.h1 || '';
      if (document.getElementById('reunify-h6')) document.getElementById('reunify-h6').value = reu.h6 || '';
      if (document.getElementById('reunify-h24')) document.getElementById('reunify-h24').value = reu.h24 || '';
      if (document.getElementById('reunify-care')) document.getElementById('reunify-care').value = reu.care || '';


      const careBox = document.getElementById('care-division-box');
      if (careBox && globalData && globalData.characters) {
        const needCare = globalData.characters.filter(n => {
          const m = getMemberVisual(n);
          return m.memberType === 'main' && (m.mobility === 'assist' || m.mobility === 'carry');
        });
        careBox.innerHTML = needCare.length > 0
          ? `<div style="padding:6px 8px; background:#FFF8E7; border-radius:8px; border:1px solid #E9C46A;">⚠️ <strong>需協助避難成員：</strong>${escapeHtml(needCare.join('、'))}（請於下方明確約定誰負責攙扶或接送）</div>`
          : '<div style="color:var(--primary-dark);">✅ 目前主要成員皆標記為可自行行動。</div>';
      }
    }


    // 避難判定設定（v:2）：周邊風險分成 unknown 還沒查、none 查過不在潛勢區、flood 淹水、debris 土石流（災防顧問 12/23 定稿）。
    // 舊設定改任何欄位就整份存下，存著 safe 不代表真的選過，一律當成還沒查；舊 flood 分不出淹水或土石流，先照土石流的撤離建議，並請使用者重選（工程顧問）。
    const DECISION_HAZARDS = ['unknown', 'none', 'flood', 'debris'];
    function readDecisionProfile() {
      let dec = {};
      try { dec = JSON.parse(localStorage.getItem('camp_decision_profile_v22') || '{}') || {}; } catch (e) { dec = {}; }
      if (dec.v !== 2) {
        const old = dec.hazard;
        dec.hazard = old === 'flood' ? 'debris' : 'unknown';
        if (old === 'flood') dec.reselect = true;
      }
      if (!DECISION_HAZARDS.includes(dec.hazard)) dec.hazard = 'unknown';
      return dec;
    }


    function saveDecisionProfile() {
      const dec = {
        v: 2,
        floor: document.getElementById('dec-floor').value,
        struct: document.getElementById('dec-struct').value,
        hazard: document.getElementById('dec-hazard').value,
        crack: !!document.getElementById('chk-bldg-crack')?.checked,
        door: !!document.getElementById('chk-bldg-door')?.checked
      };
      localStorage.setItem('camp_decision_profile_v22', JSON.stringify(dec));
      renderDecisionResult(dec);
    }


    function renderDecisionResult(dec) {
      const box = document.getElementById('decision-result-box');
      if (!box) return;
      if (dec.crack || dec.door) {
        box.className = 'decision-result warn';
        box.innerHTML = '🚨 <strong>【紅線危險！請立即撤離】</strong>：建物已出現結構受損徵兆（柱牆斜向裂縫／鋼筋外露／門框變形），<strong>無論居住幾樓皆不可留守室內</strong>，請立即穿鞋攜帶輕量／標準移動包前往 Plan A 空曠集合點！';
        return;
      }
      const eqAdvice = dec.struct === 'old'
        ? '🚨 <strong>強震後建議【立即撤離至 Plan A 空曠集合點】</strong>（因建物老舊或結構有疑慮，應優先避開餘震倒塌風險）。'
        : '🏠 <strong>強震後建議【優先在宅確認安全（留守避難）】</strong>（確認無結構紅線裂縫、瓦斯電線安全且水糧充足時，留在家中比湧入避難所更安全）。';
      const rainAdvice = {
        unknown: '❔ 豪雨／颱風：還不知道。請先查住家是不是在淹水或土石流潛勢區，查完再回來選。',
        none: '🏠 豪雨／颱風：以在家避難為主，準備停水停電時的用水與照明。政府發布撤離時，照指示撤離。',
        floodLow: '🚨 豪雨／颱風：發布淹水警戒或政府勸告撤離時，就提前撤離到 Plan B，不要等積水才走。',
        floodHigh: '⚠️ 豪雨／颱風：政府勸告撤離時，照指示撤離。來不及撤離時，若房子是鋼筋混凝土、不在水岸邊，才留在 2 樓以上暫時避難。停電時加壓馬達會停水，先備好用水和馬桶凝固劑。',
        floodOld: '🚨 豪雨／颱風：建物結構有疑慮，不適合留在家裡等水退。發布淹水警戒或政府勸告撤離時，就提前撤離到 Plan B。',
        debris: '🚨 豪雨／颱風：土石流黃色警戒時就準備撤離，長輩、小孩和行動不便的家人先走；紅色警戒時一定要撤離到避難處所或外地親友家。只有來不及撤離時，才往溪流兩側的高地，或鋼筋混凝土房子的 3 樓以上暫時避難。'
      };
      const h = dec.hazard;
      const rainKey = h === 'flood' ? (dec.floor === 'low' ? 'floodLow' : (dec.struct === 'old' ? 'floodOld' : 'floodHigh')) : (rainAdvice[h] ? h : 'unknown');
      const rainWarn = h === 'flood' || h === 'debris';
      box.className = 'decision-result' + ((dec.struct === 'old' || rainWarn) ? ' warn' : (h === 'unknown' ? ' neutral' : ''));
      box.innerHTML = `<div>${eqAdvice}</div><div class="dec-rain">${rainAdvice[rainKey]}</div>`
        + (dec.reselect ? '<div class="dec-rain">請重新選擇：淹水潛勢區，還是土石流潛勢溪流或山坡地附近？</div>' : ''); // 固定字串（程式內建議文字）
    }


    function saveReunifyPlan() {
      // 1991 已於 2022-12-31 停用：畫面不再顯示、不再寫入 phone1991，但先讀舊值合併，不把使用者以前填的號碼洗掉（工程顧問）
      let prev = {};
      try { prev = JSON.parse(localStorage.getItem('camp_reunify_plan_v22') || '{}') || {}; } catch (e) { prev = {}; }
      const reu = {
        ...prev,
        h1: document.getElementById('reunify-h1').value.trim(),
        h6: document.getElementById('reunify-h6').value.trim(),
        h24: document.getElementById('reunify-h24').value.trim(),
        care: document.getElementById('reunify-care').value.trim()
      };
      localStorage.setItem('camp_reunify_plan_v22', JSON.stringify(reu));
    }


    // ================= P1-3 (v2.6 升級): 飲用水 vs 生活水嚴格分流 × 4 種背包組合可持續天數引擎 =================
    let invLayerFilter = 'all';


    const SPEC_DEFS = {
      drink_600ml:   { type: 'drink', ml: 600,   label: '💧飲水600ml' },
      drink_1500ml:  { type: 'drink', ml: 1500,  label: '💧飲水1.5L' },
      drink_2000ml:  { type: 'drink', ml: 2000,  label: '💧飲水2L' },
      drink_5000ml:  { type: 'drink', ml: 5000,  label: '💧飲水5L' },
      drink_10000ml: { type: 'drink', ml: 10000, label: '💧飲水10L' },
      food_300kcal:  { type: 'food',  kcal: 300,  label: '🥫點心300kcal' },
      food_700kcal:  { type: 'food',  kcal: 700,  label: '🥫1餐700kcal' },
      food_2100kcal: { type: 'food',  kcal: 2100, label: '🥫1日2100kcal' },
      util_10L:      { type: 'util',  liters: 10, label: '🪣生活水10L' },
      util_20L:      { type: 'util',  liters: 20, label: '🪣生活水20L' },
      toilet_1:      { type: 'toilet', uses: 1,   label: '🚽凝固劑1次' },
      toilet_30:     { type: 'toilet', uses: 30,  label: '🚽凝固劑30次' }
    };


    // 沒選規格時只看品名、不看分類：分類「💧 飲水與糧食」本身有「水」，會把餅乾、罐頭都算成飲水（體檢 B11）。
    // 判斷不出來就回 null，不算進天數（寧可少算，D-01）；關鍵字表送災防顧問看過。
    const SPEC_NAME_TOILET_RE = /凝固劑|便袋|簡易馬桶/;
    const SPEC_NAME_UTIL_RE = /生活水|生活用水|儲水桶|儲水袋|清潔水/;
    const SPEC_NAME_FOOD_RE = /口糧|乾糧|泡麵|麵|飯|罐頭|餅乾|能量棒|巧克力|調理包|糧/;
    const SPEC_NAME_DRINK_RE = /飲用水|礦泉水|瓶裝水|開水|純水|蒸餾水|包裝水|飲水/;
    const SPEC_NAME_NOT_DRINK_RE = /防水|濾水|淨水|濕紙巾|乾洗手|藥水|雙氧水|食鹽水|膠水|水桶|水壺|水瓶|水杯|飲水機/;
    const SPEC_NAME_NOT_FOOD_RE = /寵物|狗|貓|飼料|飯盒|飯匙|餐具|麵粉/; // 狗糧、飯盒不是家人的糧食（災防顧問）
    function resolveItemSpec(specCode, item) {
      if (specCode && SPEC_DEFS[specCode]) return SPEC_DEFS[specCode];
      const text = String((item && item.name) || '').trim().toLowerCase();
      if (!text) return null;
      if (SPEC_NAME_TOILET_RE.test(text)) return SPEC_DEFS.toilet_1;
      if (SPEC_NAME_UTIL_RE.test(text)) return SPEC_DEFS.util_10L;
      if (!SPEC_NAME_NOT_DRINK_RE.test(text) && (SPEC_NAME_DRINK_RE.test(text) || text === '水')) {
        if (/2l|2000|大瓶|箱/.test(text)) return SPEC_DEFS.drink_2000ml;
        if (/1\.5l|1500/.test(text)) return SPEC_DEFS.drink_1500ml;
        return SPEC_DEFS.drink_600ml;
      }
      if (SPEC_NAME_FOOD_RE.test(text) && !SPEC_NAME_NOT_FOOD_RE.test(text)) {
        if (/一日|三餐|2100/.test(text)) return SPEC_DEFS.food_2100kcal;
        if (/チョコ|巧克力|能量棒|糖|點心/.test(text)) return SPEC_DEFS.food_300kcal;
        return SPEC_DEFS.food_700kcal;
      }
      return null;
    }


    function getSpecHumanLabel(specCode, item) {
      const def = resolveItemSpec(specCode, item);
      return def ? def.label : '';
    }


    function setInvLayerFilter(layer) {
      invLayerFilter = layer;
      document.querySelectorAll('#inv-layer-chips .city-chip').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-layer') === layer);
      });
      renderInventory();
    }


    function classifyItemLayer(item) {
      const text = (item.category + ' ' + item.name).toLowerCase();
      if (/衛生|馬桶|凝固劑|便袋|清潔|濕紙巾|垃圾袋|衛生棉|尿布|洗|消毒|洗手|口罩|生活水|儲水桶/.test(text)) return 'wash';
      if (resolveItemSpec('', item)) return 'vital';
      return 'other';
    }


    // 沒填數量不等於有 1 份：空白不算進天數，物資列標「數量未填，未算入天數」；明寫 0 就是 0（體檢 B11，災防顧問）
    const QTY_SIZE_RE = /\d+(\.\d+)?\s*(ml|毫升|cc|公升|l|kg|公斤|公克|克|g|kcal|大卡)(?![a-z])/gi;
    function parseQtyNumber(qtyStr) {
      if (qtyStr === undefined || qtyStr === null || String(qtyStr).trim() === '') return 0;
      // 先拿掉接著容量或重量單位的數字（「1.5L 12瓶」的 1.5、「500ml*24」的 500），剩下的第一個數字才是份數；
      // 只寫容量沒寫份數（「1.5L」）算 1 份（工程顧問 2026-12-27）
      // 完全沒有阿拉伯數字（「一箱」「兩瓶」）看不懂份數，不算進天數，物資列標「數量看不懂」（災防顧問）
      if (!/\d/.test(String(qtyStr))) return 0;
      const rest = String(qtyStr).replace(QTY_SIZE_RE, ' ');
      const m = rest.match(/\d+(\.\d+)?/);
      const v = m ? parseFloat(m[0]) : 1;
      if (isNaN(v) || v < 0) return 1;
      return v;
    }
    // 物資列的天數提示：分類是飲水或糧食、卻判斷不出規格 → 沒算進天數；有算進天數但數量空白 → 以 1 份計
    const SPEC_UNCOUNTED_HINT = '未算入天數（是水或糧食請選規格）';
    const QTY_BLANK_HINT = '數量未填，未算入天數';
    const QTY_UNREADABLE_HINT = '數量看不懂，未算入天數';
    function supplyCountHint(item, st) {
      if (!st || st.state !== 'ready') return '';
      const def = resolveItemSpec(st.spec, item);
      if (!def) return /飲水|糧/.test(String(item.category || '')) ? SPEC_UNCOUNTED_HINT : '';
      const q = String(st.qty || '').trim();
      if (q === '') return QTY_BLANK_HINT;
      return /\d/.test(q) ? '' : QTY_UNREADABLE_HINT;
    }


    function calcPackSupplyTotals(charNames) {
      let drinkMl = 0, foodKcal = 0, utilLiters = 0, toiletUses = 0;
      if (!globalData || !globalData.items) return { drinkMl, foodKcal, utilLiters, toiletUses };


      globalData.items.forEach(item => {
        charNames.forEach(cName => {
          const st = item.status[cName];
          if (!st || st.state !== 'ready') return;
          if (getExpStatus(st.exp).expired) return; // 已過期物資嚴格不計入有效天數
          const specDef = resolveItemSpec(st.spec, item);
          if (!specDef) return;
          const q = parseQtyNumber(st.qty);
          if (specDef.type === 'drink') drinkMl += q * specDef.ml;
          else if (specDef.type === 'food') foodKcal += q * specDef.kcal;
          else if (specDef.type === 'util') utilLiters += q * specDef.liters;
          else if (specDef.type === 'toilet') toiletUses += q * specDef.uses;
        });
      });
      return { drinkMl, foodKcal, utilLiters, toiletUses };
    }


    function formatDaysFromTotals(totals, peopleCount) {
      const p = Math.max(1, peopleCount || 1);
      // 依內政部消防署／全民安全指引基準：每人每日 3000ml 飲用水、2100 kcal 糧食
      const waterDays = (totals.drinkMl / (3000 * p));
      const foodDays = (totals.foodKcal / (2100 * p));
      const minDays = Math.min(waterDays, foodDays);
      return {
        waterDays: waterDays.toFixed(1),
        foodDays: foodDays.toFixed(1),
        minDays: minDays.toFixed(1),
        drinkLiters: (totals.drinkMl / 1000).toFixed(1),
        meals: Math.round(totals.foodKcal / 700)
      };
    }


    // ================= v2.9.30 存放地點：每個包記錄放在哪裡，天數照地點分開算（D-01，擁有者 2026-11-23 選擇卡「兩段一起做」） =================
    // 包的地點存在成員資料的 place：空白＝還沒選；home／car／work／other＝地點類型；plc_ 開頭＝存放地點清單的 ID。
    // 還沒選、地點不見了的包一律不算進任何地點（寧可顯示不知道，D-01；使用者顧問、災防顧問）。
    const PLACE_TYPES = ['home', 'car', 'work', 'other'];
    const PLACE_TYPE_META = {
      home: { icon: '🏠', label: '家裡' },
      car: { icon: '🚗', label: '車上' },
      work: { icon: '🏢', label: '公司或學校' },
      other: { icon: '📍', label: '其他' }
    };
    const PLACE_ID_RE = /^plc_[A-Za-z0-9-]{1,64}$/;
    const PLACE_NAME_MAX = 30;
    const PLACE_HEADCOUNT_MAX = 50;
    const PLACE_PHOTO_MAX_CHARS = 300000;
   // 與後端 v1.9 相同
    const PLACE_PHOTO_LONG_SIDE = 800;
      // 工程顧問：長邊 800px、約 100KB
    // 細部位置晶片：依包的地點顯示，只寫字（美術顧問）
    const PLACE_SPOT_CHIPS = {
      home: ['玄關櫃', '床底', '廚房櫃', '儲藏室'],
      car: ['後車廂', '座椅下', '置物箱'],
      work: ['辦公桌下', '置物櫃'],
      other: []
    };
    // 車上、公司或學校、其他：以檢查清單為主，建議 1 天（災防顧問依用途訂，不是官方標準）
    const PLACE_CHECK_WATER = { label: '水', kind: 'water' };
    const PLACE_CHECK_FOOD = { label: '乾糧', kind: 'food' };
    const PLACE_CHECK_LIGHT = { label: '手電筒', kws: ['手電筒', '頭燈', '照明'] };
    const PLACE_CHECK_FIRSTAID = { label: '急救包', kws: ['急救'] };
    const PLACE_CHECK_MEDS = { label: '個人藥品', kws: ['藥'], note: '每人 3 天份' };
    const PLACE_CHECKLISTS = {
      car: [PLACE_CHECK_WATER, PLACE_CHECK_FOOD, { label: '保暖', kws: ['保暖', '毯', '暖暖包', '外套'] }, PLACE_CHECK_LIGHT, PLACE_CHECK_FIRSTAID, { label: '行動電源', kws: ['行動電源'] }, PLACE_CHECK_MEDS],
      work: [PLACE_CHECK_WATER, PLACE_CHECK_FOOD, { label: '好走的鞋', kws: ['鞋'] }, PLACE_CHECK_LIGHT, { label: '口罩', kws: ['口罩'] }, PLACE_CHECK_MEDS],
      other: [PLACE_CHECK_WATER, PLACE_CHECK_FOOD, PLACE_CHECK_LIGHT, PLACE_CHECK_FIRSTAID, PLACE_CHECK_MEDS]
    };
    const PLACE_QUEUED_PHOTO_MSG = '這個地點的照片還在雲端，家人的手機還看得到。等這次刪除送到雲端後，照片才會一起刪掉。';
    const PLACE_DELETED_PHOTO_MSG = '照片已從 App 刪除，家人的手機也看不到了。但雲端試算表的「版本記錄」裡可能還留著舊照片，能編輯這份試算表的人看得到，不會自動清掉。有設定每日自動備份的話，備份檔裡也還有。想完全清除，請看使用說明。';
 // 災防顧問 PR 67 定稿＋每日備份（gas-backup，選用）事實補充

    let placesData = [];
    try { placesData = JSON.parse(localStorage.getItem(STORAGE_KEYS.PLACES) || '[]'); } catch (e) { placesData = []; }
    if (!Array.isArray(placesData)) placesData = [];
    const placePhotoMem = {};
               // 地點 ID → { b64, ver, shared }（照片放 IndexedDB，不放 localStorage）
    const openPlaceLists = {};
    const placePickerState = {};
    let placeModalState = null;

    function savePlacesCache() {
      try { localStorage.setItem(STORAGE_KEYS.PLACES, JSON.stringify(placesData)); } catch (e) {}
    }
    function setPlacesData(list) {
      if (!Array.isArray(list)) return;       // 舊後端沒有回 places：保留本機的
      placesData = list.filter(p => p && PLACE_ID_RE.test(String(p.id || '')));
      savePlacesCache();
    }
    function validPlaceValue(v) {
      const s = String(v || '');
      return PLACE_TYPES.includes(s) || PLACE_ID_RE.test(s);
    }
    function newPlaceId() {
      const rnd = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
      return 'plc_' + rnd;
    }
    function placeTypeOf(p) { return PLACE_TYPES.includes(p && p.type) ? p.type : 'other'; }

    // 解讀一個包的地點：state 是 ok／unset（還沒選）／missing（地點不見了）
    function resolvePackPlace(charName) {
      const raw = String((membersMap[charName] && membersMap[charName].place) || '');
      if (!raw) return { state: 'unset', key: '' };
      if (PLACE_TYPES.includes(raw)) return { state: 'ok', key: raw, type: raw, name: PLACE_TYPE_META[raw].label, place: null };
      const p = placesData.find(x => x.id === raw);
      if (!p) return { state: 'missing', key: raw };
      return { state: 'ok', key: p.id, type: placeTypeOf(p), name: p.name, place: p };
    }
    function familyMainHeadcount() {
      const chars = (globalData && globalData.characters) || [];
      return Math.max(1, chars.filter(c => getMemberVisual(c).memberType === 'main').length);
    }
    // 「以 N 人計算」寧可多算（災防顧問）：自訂地點用它記的人數；只選了類型的，家裡、車上、其他算全部主要成員，公司或學校算 1 人
    function placeHeadcount(group) {
      if (group.place) return Math.max(1, Math.min(PLACE_HEADCOUNT_MAX, Math.floor(Number(group.place.headcount) || 1)));
      return group.type === 'work' ? 1 : familyMainHeadcount();
    }
    function groupPacksByPlace() {
      const groups = [];
      const unset = [];
      const missing = [];
      ((globalData && globalData.characters) || []).forEach(c => {
        const r = resolvePackPlace(c);
        if (r.state === 'unset') { unset.push(c); return; }
        if (r.state === 'missing') { missing.push(c); return; }
        let g = groups.find(x => x.key === r.key);
        if (!g) { g = { key: r.key, type: r.type, name: r.name, place: r.place, packs: [] }; groups.push(g); }
        g.packs.push(c);
      });
      // 家裡排前面；只選類型「家裡」的排在自訂的家之前
      groups.sort((a, b) => (a.type === 'home' ? 0 : 1) - (b.type === 'home' ? 0 : 1) || (a.place ? 1 : 0) - (b.place ? 1 : 0));
      return { groups, unset, missing };
    }
    function packsAtPlaceId(id) {
      return ((globalData && globalData.characters) || []).filter(c => String((membersMap[c] && membersMap[c].place) || '') === id);
    }
    function itemReadyInPacks(kws, packs) {
      if (!globalData || !globalData.items) return false;
      return globalData.items.some(item => kws.some(k => String(item.name || '').includes(k)) && packs.some(c => {
        const st = item.status && item.status[c];
        return st && st.state === 'ready' && !getExpStatus(st.exp).expired;
      }));
    }
    // 其他地點的檢查清單：比對不到就是「沒找到」，不可預設成「有」（災防顧問）
    function evalPlaceChecklist(group) {
      const hc = placeHeadcount(group);
      const totals = calcPackSupplyTotals(group.packs);
      const rows = (PLACE_CHECKLISTS[group.type] || PLACE_CHECKLISTS.other).map(def => {
        if (def.kind === 'water') {
          const need = 3000 * hc;
          const ok = totals.drinkMl >= need;
          return { def, ok, text: ok ? `已達建議的 1 天（以 ${hc} 人計算）` : `還差 ${((need - totals.drinkMl) / 1000).toFixed(1)} 公升（以 ${hc} 人計算，建議 1 天）` };
        }
        if (def.kind === 'food') {
          const ok = totals.foodKcal >= 2100 * hc;
          return { def, ok, text: ok ? '已達建議的 1 天' : '還不到 1 天份' };
        }
        const ok = itemReadyInPacks(def.kws, group.packs);
        return { def, ok, text: ok ? '有' : '' };
      });
      const waterRow = rows.find(r => r.def.kind === 'water');
      return { rows, okCount: rows.filter(r => r.ok).length, total: rows.length, waterGap: waterRow && !waterRow.ok ? waterRow.text.split('（')[0] : '' };
    }
    function placeLabelHTML(r) {
      if (r.state === 'unset') return '還沒選';
      if (r.state === 'missing') return '⚠️ 地點不見了';
      return `${PLACE_TYPE_META[r.type].icon} ${escapeHtml(r.name)}`;
    }
    function placeSummaryForPack(charName) {
      const r = resolvePackPlace(charName);
      return { r, html: `<div class="ml-loc${r.state === 'ok' ? '' : ' none'}">${placeLabelHTML(r)}</div>` };
    }
    // 後端的錯誤訊息若不是白話中文（例如 Apps Script 的英文系統訊息），改用 fallback（U-03）
    function friendlyServerMessage(err, fallback) {
      const msg = String((err && err.message) || '');
      if (/[\u4e00-\u9fff]/.test(msg) && !/[A-Za-z]{6,}/.test(msg)) return msg;
      return fallback;
    }
    function photoSrcOf(id) {
      const p = placePhotoMem[id];
      return p && p.b64 ? 'data:image/jpeg;base64,' + p.b64 : '';
    }

    // ---------- 天數卡（取代原本的四格組合，四格收進第二層，災防顧問、美術顧問） ----------
    function homeDaysHTML(g) {
      const hc = placeHeadcount(g);
      const d = formatDaysFromTotals(calcPackSupplyTotals(g.packs), hc);
      const title = g.place ? `🏠 全家基地（${escapeHtml(g.name)}）` : '🏠 全家基地';
      return `<div class="ml-home">${title}：<span class="d">${escapeHtml(d.minDays)}</span> 天${Number(d.minDays) < 3 ? ' <span class="ml-short">⚠️ 還不到 3 天</span>' : ''}</div>
        <div class="ml-sub">只算放在家裡的包・以 ${Number(hc)} 人計算<br>至少 3 天，能多備更好・水以每人每天 3 公升計（喝水和煮食用水）<br>💧 飲水 ${escapeHtml(d.waterDays)} 天（${escapeHtml(d.drinkLiters)} 公升）・🥫 糧食 ${escapeHtml(d.foodDays)} 天</div>`;
    }
    function placeNoticeHTML(hasHome, unset, missing) {
      const u = unset.length, m = missing.length;
      const first = missing[0] || unset[0] || '';
      if (!hasHome) {
        const extra = (u + m) ? `（另有 ${u + m} 個包還沒有算進任何地點）` : '';
        const target = unset[0] || missing[0] || ((globalData && globalData.characters) || [])[0] || '';
        return `<div class="ml-note"><strong>還沒有設定放在家裡的包</strong>，所以算不出家裡能撐幾天。不是 0 天，是還不知道。${extra}
          <button type="button" class="btn btn-primary" data-act="pick-pack-place" data-name="${escapeHtml(target)}">選哪些包放在家裡</button></div>`;
      }
      if (!u && !m) return '';
      let text;
      if (u && m) text = `有 ${u + m} 個包沒有算進來：${u} 個還沒選、${m} 個地點不見了。`;
      else if (u) text = `有 ${u} 個包還沒選放在哪裡，沒有算進來。`;
      else if (m === 1) text = `「${escapeHtml(missing[0])}」原本的地點不見了，沒有算進來。請重新選它放在哪裡。`;
      else text = `有 ${m} 個包的地點不見了，沒有算進來。請重新選它們放在哪裡。`;
      return `<div class="ml-note">${text}<button type="button" class="btn btn-primary" data-act="pick-pack-place" data-name="${escapeHtml(first)}">去選</button></div>`;
    }
    function otherPlacesHTML(others) {
      if (!others.length) return '';
      const shown = others.slice(0, 3);
      const rows = shown.map(g => {
        const ev = evalPlaceChecklist(g);
        const open = !!openPlaceLists[g.key];
        const list = open ? `<ul class="ml-list">${ev.rows.map(r => `<li>${escapeHtml(r.def.label)}：${r.ok ? escapeHtml(r.text) : (r.def.kind ? escapeHtml(r.text) : '<span class="ml-st no">沒找到</span>')}${r.def.note ? `（${escapeHtml(r.def.note)}）` : ''}</li>`).join('')}</ul>` : '';
        return `<div class="ml-row"><span>${PLACE_TYPE_META[g.type].icon} ${escapeHtml(g.name)}：清單 ${Number(ev.okCount)}／${Number(ev.total)}${ev.waterGap ? '・水' + escapeHtml(ev.waterGap) : ''}</span>
          <button type="button" class="ml-more" data-act="toggle-place-list" data-key="${escapeHtml(g.key)}">${open ? '收起 ▲' : '看清單 ▼'}</button></div>${list}`;
      }).join('');
      const more = others.length > 3 ? `<div class="ml-sub">還有 ${others.length - 3} 個地點，請到「⛺ 物資總覽」的存放地點清單查看。</div>` : '';
      return `<div class="ml-sec">其他地點（各地點分開算，不加在一起）</div>${rows}${more}<div class="ml-sub">車上、公司或學校建議備 1 天份。</div>`;
    }

    // ---------- 包的地點選單（包的設定視窗、快速選地點視窗共用） ----------
    function placePickerOptions() {
      const opts = placesData.map(p => ({ value: p.id, icon: PLACE_TYPE_META[placeTypeOf(p)].icon, name: p.name, sub: PLACE_TYPE_META[placeTypeOf(p)].label, type: placeTypeOf(p) }));
      PLACE_TYPES.forEach(t => {
        if (!placesData.some(p => placeTypeOf(p) === t)) opts.push({ value: t, icon: PLACE_TYPE_META[t].icon, name: PLACE_TYPE_META[t].label, sub: `選了就用「${PLACE_TYPE_META[t].label}」當名稱`, type: t });
      });
      return opts;
    }
    function describePlaceValue(v) {
      if (PLACE_TYPES.includes(v)) return { name: PLACE_TYPE_META[v].label, type: v };
      const p = placesData.find(x => x.id === v);
      return p ? { name: p.name, type: placeTypeOf(p) } : null;
    }
    function placeConsequenceText(v) {
      const d = describePlaceValue(v);
      if (!d) return '';
      return d.type === 'home' ? '算進家裡的天數' : `不算進家裡的天數，改看「${d.name}」的檢查清單`;
    }
    function initPlacePicker(pickerId, packName, value) {
      placePickerState[pickerId] = { packName: packName || '', value: value || '', original: value || '' };
      renderPlacePicker(pickerId);
    }
    function renderPlacePicker(pickerId) {
      const box = document.getElementById(pickerId);
      const st = placePickerState[pickerId];
      if (!box || !st) return;
      const q = st.packName ? `「${escapeHtml(st.packName)}」放在哪裡？` : '這個包放在哪裡？';
      let hint = '';
      if (!st.value && !st.original) hint = '還沒選，所以這個包目前沒有算進任何地點的天數。';
      else if (st.original && !validPlaceValue(st.original)) hint = '';
      else if (st.original && !describePlaceValue(st.original) && st.value === st.original) hint = '原本的地點不見了，沒有算進任何地點的天數。請重新選。';
      const opts = placePickerOptions().map(o => {
        const on = o.value === st.value;
        return `<button type="button" class="ml-opt${on ? ' on' : ''}" role="radio" aria-checked="${on ? 'true' : 'false'}" data-act="pick-place-opt" data-picker="${escapeHtml(pickerId)}" data-value="${escapeHtml(o.value)}">
          <span class="ml-ic">${o.icon}</span><span>${escapeHtml(o.name)}<span class="ml-type">${escapeHtml(o.sub)}</span></span>${on ? '<span class="ml-check">✓ 已選</span>' : ''}</button>`;
      }).join('');
      let result = '';
      if (st.value && st.value !== st.original) {
        const d = describePlaceValue(st.value);
        if (d) result = `<div class="ml-result">按「儲存」後，這個包就放在「${escapeHtml(d.name)}」，${escapeHtml(placeConsequenceText(st.value))}。</div>`;
      }
      box.innerHTML = `<div class="ml-q">${q}</div>${hint ? `<p class="ml-hint">${hint}</p>` : ''}
        <div class="ml-radio" role="radiogroup">${opts}
          <button type="button" class="ml-opt add" data-act="add-place" data-picker="${escapeHtml(pickerId)}">＋ 新增存放地點</button></div>${result}`;
    }
    function pickPlaceOption(pickerId, value) {
      const st = placePickerState[pickerId];
      if (!st || !validPlaceValue(value)) return;
      st.value = value;
      renderPlacePicker(pickerId);
    }

    // 快速選地點（天數卡「去選」、選中的包那一列）：本機模式、離線也能改（工程顧問）
    function openPackPlaceModal(packName) {
      const chars = (globalData && globalData.characters) || [];
      if (!packName || !chars.includes(packName)) return;
      document.getElementById('pack-place-modal-name').value = packName;
      initPlacePicker('quick-place-picker', packName, String((membersMap[packName] && membersMap[packName].place) || ''));
      document.getElementById('pack-place-modal').classList.add('open');
    }
    async function savePackPlaceModal() {
      const name = document.getElementById('pack-place-modal-name').value;
      const st = placePickerState['quick-place-picker'];
      if (!st || !validPlaceValue(st.value)) { showToast('請先選一個地點，再按「儲存」。'); return; }
      closeModal('pack-place-modal');
      await savePackPlace(name, st.value); // 還沒選的包改由天數卡的「去選」提示，不再另跳浮動提示（美術顧問 PR 67）
    }
    async function savePackPlace(name, value) {
      if (!validPlaceValue(value)) return;
      const d = describePlaceValue(value);
      const doneText = `✅ 已改成放在「${d ? d.name : ''}」` + (d && d.type !== 'home' ? '，不算進家裡的天數。' : '，算進家裡的天數。');
      membersMap[name] = Object.assign({ name, avatar: '🧑', buddy: '🐾', memberType: '', mobility: 'self' }, membersMap[name] || {}, { place: value });
      try { localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); } catch (e) {}
      renderParty(); renderInventory();
      if (!getGasUrl()) { showToast(doneText, 'success'); return; }
      const payload = { action: 'setMemberPlace', name, place: value };
      if (!navigator.onLine) { enqueueAction(payload); showToast(doneText.replace('✅', '🟠') + '目前離線，先存在這支手機，連上網路後會送到雲端。', 'warn'); return; }
      try {
        const res = await postToGas(payload);
        if (res.members) { membersMap = res.members; localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); renderParty(); renderInventory(); }
        showToast(doneText, 'success');
      } catch (err) {
        if (err && err.code === 'AUTH') { enqueueAction(payload); writeFailToast(err, ''); return; } // 同上：留在佇列，換碼同步後送出
        if (err && err.data) { showToast('⚠️ ' + friendlyServerMessage(err, '這次沒有存到雲端。請按「同步」後再選一次地點。'), 'warn'); return; }
        enqueueAction(payload);
        showToast(doneText.replace('✅', '🟠') + '雲端暫時連不上，先存在這支手機，之後會補傳。', 'warn');
      }
    }

    // ---------- 選中的包上方那一列：放在哪裡＋小照片（美術顧問 f7 折衷） ----------
    function renderPackPlaceRow() {
      const box = document.getElementById('pack-place-row');
      if (!box) return;
      if (invSubMode !== 'character' || !currentChar || !globalData) { box.hidden = true; box.innerHTML = ''; return; }
      const r = resolvePackPlace(currentChar);
      box.hidden = false;
      if (r.state !== 'ok') {
        const text = r.state === 'unset' ? `「${escapeHtml(currentChar)}」還沒選放在哪裡` : `「${escapeHtml(currentChar)}」原本的地點不見了`;
        box.innerHTML = `<div class="ml-here"><div class="ml-here-text"><strong>${text}</strong><div class="ml-sub">沒有算進任何地點的天數。</div></div>
          <button type="button" class="btn btn-primary ml-here-btn" data-act="pick-pack-place" data-name="${escapeHtml(currentChar)}">去選</button></div>`;
        return;
      }
      const src = r.place ? photoSrcOf(r.place.id) : '';
      let thumb = '';
      if (src) thumb = `<button type="button" class="ml-here-photo" data-act="view-place-photo" data-id="${escapeHtml(r.place.id)}" aria-label="放大「${escapeHtml(r.name)}」的照片"><img src="${escapeHtml(src)}" alt=""></button>`;
      const sub = src ? '點照片放大' : (r.place ? (r.place.photoVer && !navigator.onLine ? '照片有網路時才看得到' : '還沒放照片') : '');
      const photoBtn = (!src && r.place) ? `<button type="button" class="btn btn-muted ml-here-btn" data-act="edit-place" data-id="${escapeHtml(r.place.id)}">加照片</button>` : '';
      box.innerHTML = `<div class="ml-here">${thumb}<div class="ml-here-text"><strong>放在：${PLACE_TYPE_META[r.type].icon} ${escapeHtml(r.name)}</strong>${sub ? `<div class="ml-sub">${sub}</div>` : ''}</div>
        ${photoBtn}<button type="button" class="btn btn-muted ml-here-btn" data-act="pick-pack-place" data-name="${escapeHtml(currentChar)}">改地點</button></div>`;
    }

    // ---------- 存放地點清單（物資總覽底下，美術顧問 f4） ----------
    function renderPlacesPanel() {
      const box = document.getElementById('places-panel');
      if (!box) return;
      if (invSubMode !== 'item') { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      const rows = placesData.map(p => {
        const t = placeTypeOf(p);
        const n = packsAtPlaceId(p.id).length;
        const hc = placeHeadcount({ place: p, type: t });
        const src = photoSrcOf(p.id);
        const mem = placePhotoMem[p.id];
        let thumb;
        if (src) thumb = `<button type="button" class="ml-thumb-btn" data-act="view-place-photo" data-id="${escapeHtml(p.id)}" aria-label="放大「${escapeHtml(p.name)}」的照片"><img class="ml-thumb" src="${escapeHtml(src)}" alt=""></button>`;
        else if (p.photoVer && !navigator.onLine) thumb = `<div class="ml-thumb empty"><span>有網路時才看得到</span></div>`;
        else thumb = `<button type="button" class="ml-thumb-btn ml-thumb empty" data-act="edit-place" data-id="${escapeHtml(p.id)}">${PLACE_TYPE_META[t].icon}<span>加照片</span></button>`;
        let share = '';
        if (mem && mem.b64 && !mem.shared) share = '<span class="ml-share">只存在這支手機</span>';
        else if (p.photoVer) share = '<span class="ml-share fam">家人看得到</span>';
        return `<div class="ml-place">${thumb}<div class="ml-place-text">
            <div class="ml-pname">${escapeHtml(p.name)}</div>
            <div class="ml-ptype">${PLACE_TYPE_META[t].icon} ${PLACE_TYPE_META[t].label}</div>
            <div class="ml-pmeta">${n ? `${Number(n)} 個包・以 ${Number(hc)} 人計算` : '還沒有包放在這裡'}</div>${share}</div>
          <button type="button" class="btn btn-muted ml-edit-btn" data-act="edit-place" data-id="${escapeHtml(p.id)}">編輯</button></div>`;
      }).join('');
      box.innerHTML = `<div class="ml-panel"><div class="ml-panel-title">⛺ 存放地點</div>
        <div class="ml-sub">東西放在哪裡，拍一張給家人看。點照片可以放大。</div>
        ${rows || '<div class="ml-sub ml-empty">還沒有自訂的存放地點。可以先新增「家裡」「車上」，再到每個包選它放在哪裡。</div>'}
        <button type="button" class="btn btn-muted ml-wide" data-act="add-place">＋ 新增存放地點</button></div>`;
    }

    // ---------- 新增或編輯存放地點（f5） ----------
    function openPlaceModal(id, returnPicker) {
      const p = id ? placesData.find(x => x.id === id) : null;
      if (id && !p) { showToast('這個存放地點已經不在了，請按「同步」看最新的清單。', 'warn'); return; }
      placeModalState = { id: p ? p.id : '', type: p ? placeTypeOf(p) : 'home', headcount: p ? placeHeadcount({ place: p }) : familyMainHeadcount(), pendingPhoto: '', returnPicker: returnPicker || '' };
      document.getElementById('place-modal-title').innerText = p ? '✏️ 編輯存放地點' : '＋ 新增存放地點';
      document.getElementById('place-name-input').value = p ? p.name : '';
      document.getElementById('place-delete-zone').hidden = !p;
      document.getElementById('place-delete-confirm').hidden = true;
      renderPlaceModalParts();
      document.getElementById('place-modal').classList.add('open');
    }
    function renderPlaceModalParts() {
      const s = placeModalState;
      if (!s) return;
      document.getElementById('place-type-picker').innerHTML = PLACE_TYPES.map(t => {
        const on = s.type === t;
        return `<button type="button" class="ml-opt${on ? ' on' : ''}" role="radio" aria-checked="${on ? 'true' : 'false'}" data-act="place-type-opt" data-value="${t}"><span class="ml-ic">${PLACE_TYPE_META[t].icon}</span><span>${PLACE_TYPE_META[t].label}</span>${on ? '<span class="ml-check">✓</span>' : ''}</button>`;
      }).join('');
      document.getElementById('place-hc-num').innerText = String(s.headcount);
      document.getElementById('place-hc-note').innerText = `以 ${s.headcount} 人計算，最少 1 人`;
      const src = s.pendingPhoto ? 'data:image/jpeg;base64,' + s.pendingPhoto : (s.id ? photoSrcOf(s.id) : '');
      document.getElementById('place-photo-thumb').innerHTML = src ? `<img class="ml-thumb" src="${escapeHtml(src)}" alt="地點照片預覽">` : `<div class="ml-thumb empty">${PLACE_TYPE_META[s.type].icon}<span>還沒有照片</span></div>`;
      document.getElementById('place-photo-pick-text').innerText = src ? '換一張照片' : '拍照或選照片';
      const mem = s.id ? placePhotoMem[s.id] : null;
      const p = s.id ? placesData.find(x => x.id === s.id) : null;
      const shareBox = document.getElementById('place-share-box');
      if (!src) { shareBox.hidden = true; return; }
      shareBox.hidden = false;
      const shared = !s.pendingPhoto && ((mem && mem.shared) || (!mem && p && p.photoVer));
      document.getElementById('place-share-status').innerText = shared ? '家人看得到' : '只存在這支手機';
      document.getElementById('place-share-status').className = 'ml-share' + (shared ? ' fam' : '');
      document.getElementById('place-share-text').innerText = shared
        ? '家人的手機也看得到這張照片。照片不會放進平安 QR、求救簡訊和避難卡。'
        : '照片現在只存在這支手機。上傳後，家人的手機也看得到。照片不會放進平安 QR、求救簡訊和避難卡。';
      document.getElementById('place-share-btn').hidden = !!shared;
    }
    function setPlaceModalType(t) {
      if (!placeModalState || !PLACE_TYPES.includes(t)) return;
      placeModalState.type = t;
      renderPlaceModalParts();
    }
    function stepPlaceHeadcount(delta) {
      if (!placeModalState) return;
      placeModalState.headcount = Math.max(1, Math.min(PLACE_HEADCOUNT_MAX, placeModalState.headcount + delta));
      renderPlaceModalParts();
    }
    async function onPlacePhotoPicked(event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file || !placeModalState) return;
      try {
        placeModalState.pendingPhoto = await shrinkPhotoToJpeg(file);
        renderPlaceModalParts();
      } catch (e) {
        showToast('⚠️ 這張照片讀不出來，請換一張，或重新拍一次。', 'warn');
      }
    }
    // 重新畫一次再存成 JPEG：長邊 800px，照片裡的 EXIF（含 GPS 座標）不會留下（工程顧問、災防顧問）
    function shrinkPhotoToJpeg(file) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          try {
            const scale = Math.min(1, PLACE_PHOTO_LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
            const w = Math.max(1, Math.round(img.naturalWidth * scale));
            const h = Math.max(1, Math.round(img.naturalHeight * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            URL.revokeObjectURL(url);
            for (const q of [0.7, 0.55, 0.4, 0.3]) {
              const b64 = (canvas.toDataURL('image/jpeg', q).split(',')[1] || '');
              if (b64.indexOf('/9j/') === 0 && b64.length <= PLACE_PHOTO_MAX_CHARS) { resolve(b64); return; }
            }
            reject(new Error('too-big'));
          } catch (e) { URL.revokeObjectURL(url); reject(e); }
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
        img.src = url;
      });
    }
    async function savePlaceModal() {
      const s = placeModalState;
      if (!s) return;
      const name = document.getElementById('place-name-input').value.trim() || PLACE_TYPE_META[s.type].label;
      if (name.length > PLACE_NAME_MAX) { showToast(`名字請在 ${PLACE_NAME_MAX} 個字以內。`, 'warn'); return; }
      const isNew = !s.id;
      const id = s.id || newPlaceId();
      const record = { id, name, type: s.type, headcount: s.headcount };
      if (isNew) {
        placesData.push(Object.assign({ photoVer: '', updatedAt: new Date().toISOString(), creator: myChar || '' }, record));
      } else {
        const p = placesData.find(x => x.id === id);
        if (p) Object.assign(p, record);
      }
      savePlacesCache();
      if (s.pendingPhoto) {
        placePhotoMem[id] = { b64: s.pendingPhoto, ver: '', shared: false };
        await photoDbPut(id, placePhotoMem[id]).catch(() => {});
      }
      closeModal('place-modal');
      if (s.returnPicker && placePickerState[s.returnPicker]) {
        placePickerState[s.returnPicker].value = id;
        renderPlacePicker(s.returnPicker);
      }
      renderParty(); renderInventory();
      await sendPlaceWrite(isNew
        ? { action: 'addPlace', place: Object.assign({ creator: myChar || '' }, record) }
        : { action: 'updatePlace', place: record }, `✅ 已存好「${name}」`);
    }
    // 地點的新增、修改、刪除：有雲端就送出，離線就進補傳佇列；本機模式只存這支手機
    // 回傳 'sent'（雲端已收到）、'local'（本機模式）、'queued'（先存在手機，之後補傳）或 false（沒存到）
    async function sendPlaceWrite(payload, doneText) {
      if (!getGasUrl()) { showToast(doneText, 'success'); return 'local'; }
      if (!navigator.onLine) { enqueueAction(payload); showToast(doneText.replace('✅', '🟠') + '。目前離線，連上網路後會送到雲端。', 'warn'); return 'queued'; }
      try {
        const res = await postToGas(payload);
        if (res.places) setPlacesData(res.places);
        if (res.members) { membersMap = res.members; localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); }
        renderParty(); renderInventory();
        showToast(doneText, 'success');
        return 'sent';
      } catch (err) {
        // 通行碼被拒絕：畫面已改，要留在佇列，換好通行碼按「同步」才會送出，不會被雲端蓋回（工程顧問，與物資、聯絡人一致）
        if (err && err.code === 'AUTH') { enqueueAction(payload); writeFailToast(err, ''); return 'queued'; }
        if (err && err.data) { showToast('⚠️ ' + friendlyServerMessage(err, '這次沒有存到雲端。請按「同步」看最新的地點清單後再試一次。'), 'warn'); return false; }
        enqueueAction(payload);
        showToast(doneText.replace('✅', '🟠') + '。雲端暫時連不上，先存在這支手機，之後會補傳。', 'warn');
        return 'queued';
      }
    }
    function askDeletePlace() {
      const s = placeModalState;
      const p = s && placesData.find(x => x.id === s.id);
      if (!p) return;
      document.getElementById('place-delete-text').innerText = `刪除「${p.name}」？照片會一起刪掉，放在這裡的包會變成「還沒選」。`;
      document.getElementById('place-delete-confirm').hidden = false;
    }
    function cancelDeletePlace() { document.getElementById('place-delete-confirm').hidden = true; }
    async function confirmDeletePlace() {
      const s = placeModalState;
      const p = s && placesData.find(x => x.id === s.id);
      if (!p) return;
      closeModal('place-modal');
      const hadShared = !!p.photoVer;
      placesData = placesData.filter(x => x.id !== p.id);
      savePlacesCache();
      packsAtPlaceId(p.id).forEach(c => { membersMap[c] = Object.assign({}, membersMap[c], { place: '' }); });
      try { localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); } catch (e) {}
      delete placePhotoMem[p.id];
      await photoDbDel(p.id).catch(() => {});
      renderParty(); renderInventory();
      const ok = await sendPlaceWrite({ action: 'deletePlace', id: p.id, reassignTo: '' }, `✅ 已刪除「${p.name}」`);
      // 雲端真的刪了才說「家人看不到了」；還在佇列時照實說（工程顧問 PR 67 建議，D-01）
      if (ok === 'sent' && hadShared) setTimeout(() => showToast(PLACE_DELETED_PHOTO_MSG, 'info', { sticky: true }), 1800);
      else if (ok === 'queued' && hadShared) setTimeout(() => showToast(PLACE_QUEUED_PHOTO_MSG, 'warn', { sticky: true }), 1800);
    }

    // ---------- 分享照片給家人、放大檢視、刪除照片（f5、f6） ----------
    async function sharePlacePhoto() {
      const s = placeModalState;
      if (!s || !s.id) { showToast('請先按「儲存」存好這個地點，再上傳照片。', 'warn'); return; }
      if (s.pendingPhoto) {
        placePhotoMem[s.id] = { b64: s.pendingPhoto, ver: '', shared: false };
        await photoDbPut(s.id, placePhotoMem[s.id]).catch(() => {});
        s.pendingPhoto = '';
      }
      const mem = placePhotoMem[s.id];
      if (!mem || !mem.b64) return;
      if (!getGasUrl()) { showToast('還沒有設定雲端，照片只存在這支手機。要分享給家人，請先到「營地」設定雲端。', 'warn'); return; }
      if (!navigator.onLine) { showToast('目前離線，照片先存在這支手機。連上網路後再按一次「上傳給家人」。', 'warn'); return; }
      try {
        showToast('📡 正在上傳照片給家人...');
        const res = await postToGas({ action: 'setPlacePhoto', placeId: s.id, photoBase64: mem.b64 });
        placePhotoMem[s.id] = { b64: mem.b64, ver: String(res.photoVer || ''), shared: true };
        await photoDbPut(s.id, placePhotoMem[s.id]).catch(() => {});
        if (res.places) setPlacesData(res.places);
        renderPlaceModalParts(); renderParty(); renderInventory();
        showToast('✅ 已上傳，家人的手機也看得到這張照片了。', 'success');
      } catch (err) {
        showToast('⚠️ ' + (err && err.data ? friendlyServerMessage(err, '照片沒有上傳成功，先存在這支手機。請按「同步」後再試一次。') : '照片沒有上傳成功，先存在這支手機。請稍後再按一次「上傳給家人」。'), 'warn');
      }
    }
    function openPlacePhotoViewer(id) {
      const p = placesData.find(x => x.id === id);
      const src = photoSrcOf(id);
      if (!p || !src) return;
      const t = placeTypeOf(p);
      const packs = packsAtPlaceId(id);
      const mem = placePhotoMem[id];
      document.getElementById('place-photo-img').src = src;
      document.getElementById('place-photo-img').alt = `「${p.name}」的照片`;
      document.getElementById('place-photo-name').innerText = p.name;
      document.getElementById('place-photo-type').innerText = `${PLACE_TYPE_META[t].icon} ${PLACE_TYPE_META[t].label}`;
      document.getElementById('place-photo-packs').innerText = packs.length ? '放在這裡的包：' + packs.join('、') : '還沒有包放在這裡';
      const shared = (mem && mem.shared) || (!(mem && mem.b64 && !mem.shared) && !!p.photoVer);
      document.getElementById('place-photo-share').innerText = shared ? '家人看得到' : '只存在這支手機';
      document.getElementById('place-photo-share').className = 'ml-share' + (shared ? ' fam' : '');
      document.getElementById('place-photo-modal').dataset.placeId = id;
      document.getElementById('place-photo-modal').classList.add('open');
    }
    function changePlacePhotoFromViewer() {
      const id = document.getElementById('place-photo-modal').dataset.placeId;
      closeModal('place-photo-modal');
      openPlaceModal(id);
    }
    async function deletePlacePhoto() {
      const id = document.getElementById('place-photo-modal').dataset.placeId;
      const p = placesData.find(x => x.id === id);
      if (!p) return;
      const wasShared = !!p.photoVer;
      if (wasShared && getGasUrl()) {
        if (!navigator.onLine) { showToast('家人看得到這張照片，要連上網路才能從雲端刪掉。請連上網路後再刪一次。', 'warn'); return; }
        try {
          const res = await postToGas({ action: 'deletePlacePhoto', placeId: id });
          if (res.places) setPlacesData(res.places);
        } catch (err) {
          showToast('⚠️ ' + (err && err.data ? friendlyServerMessage(err, '照片還沒刪掉。請按「同步」後再試一次。') : '照片還沒刪掉，雲端暫時連不上。請稍後再試一次。'), 'warn');
          return;
        }
      }
      delete placePhotoMem[id];
      await photoDbDel(id).catch(() => {});
      closeModal('place-photo-modal');
      renderParty(); renderInventory();
      showToast(wasShared ? PLACE_DELETED_PHOTO_MSG : '✅ 已刪除這支手機上的照片。', wasShared ? 'info' : 'success', wasShared ? { sticky: true } : undefined);
    }

    // ---------- 照片存在 IndexedDB（localStorage 只有約 5MB，會擠掉家庭資料，工程顧問） ----------
    const PLACE_PHOTO_DB = 'camp_place_photos';
    let placePhotoDbPromise = null;
    function placePhotoDb() {
      if (!placePhotoDbPromise) {
        placePhotoDbPromise = new Promise((resolve, reject) => {
          if (!window.indexedDB) { reject(new Error('no-idb')); return; }
          const req = indexedDB.open(PLACE_PHOTO_DB, 1);
          req.onupgradeneeded = () => req.result.createObjectStore('photos');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        placePhotoDbPromise.catch(() => { placePhotoDbPromise = null; });
      }
      return placePhotoDbPromise;
    }
    function photoDbTx(mode, fn) {
      return placePhotoDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('photos', mode);
        const out = fn(tx.objectStore('photos'));
        tx.oncomplete = () => resolve(out && out.result);
        tx.onerror = () => reject(tx.error);
      }));
    }
    function photoDbPut(id, val) { return photoDbTx('readwrite', st => st.put(val, id)); }
    function photoDbDel(id) { return photoDbTx('readwrite', st => st.delete(id)); }
    async function loadPlacePhotosFromDb() {
      try {
        const keys = await photoDbTx('readonly', st => st.getAllKeys());
        const vals = await photoDbTx('readonly', st => st.getAll());
        (keys || []).forEach((k, i) => { if (vals[i] && vals[i].b64) placePhotoMem[k] = vals[i]; });
      } catch (e) {}
      renderPackPlaceRow(); renderPlacesPanel();
      refreshSharedPlacePhotos();
    }
    // 家人上傳的照片：版本不同才重抓（POST＋通行碼，後端 getPlacePhoto）；這支手機上還沒分享的照片優先保留
    // 讀照片走 readFromGas：6 秒逾時、不帶 reqId、不跳「不確定有沒有存到」（工程顧問 PR 67 必改 1）
    // 這組通行碼被拒絕過就不自動抓；抓的時候被拒絕就記下來並停下，避免每次開 App 連續猜錯把全家鎖住（必改 2）
    let placePhotoFetching = false;
    async function refreshSharedPlacePhotos() {
      if (placePhotoFetching || !navigator.onLine || !getGasUrl() || isPinRejected()) return;
      placePhotoFetching = true;
      try {
        for (const p of placesData.slice()) {
          const mem = placePhotoMem[p.id];
          if (mem && mem.b64 && !mem.shared) continue;
          if (!p.photoVer) {
            if (mem && mem.shared) { delete placePhotoMem[p.id]; await photoDbDel(p.id).catch(() => {}); }
            continue;
          }
          if (mem && mem.ver === p.photoVer) continue;
          let res;
          try {
            res = await readFromGas('getPlacePhoto', { placeId: p.id });
          } catch (e) { break; } // 逾時或連不上：這次先不抓其他張，下次同步再試
          if (res && res.authRequired) { markPinRejected(); break; }
          if (res && (res.locked || res.pinNotSet)) break;
          if (res && res.ok && res.photoBase64 && String(res.photoBase64).indexOf('/9j/') === 0) {
            placePhotoMem[p.id] = { b64: res.photoBase64, ver: String(res.photoVer || p.photoVer), shared: true };
            await photoDbPut(p.id, placePhotoMem[p.id]).catch(() => {});
          }
          // 其他情況（照片還沒傳完、地點不見了）先不顯示，下次同步再試
        }
      } finally {
        placePhotoFetching = false;
        renderPackPlaceRow(); renderPlacesPanel();
      }
    }

    // ---------- 拍標籤視窗：細部位置晶片依包的地點顯示（美術顧問 f3） ----------
    function renderOcrSpotChips() {
      const where = document.getElementById('ocr-spot-where');
      const chips = document.getElementById('ocr-spot-chips');
      if (!where || !chips) return;
      const r = currentChar ? resolvePackPlace(currentChar) : { state: 'unset' };
      let list = ['背包內'];
      if (r.state === 'ok') {
        where.innerHTML = `這個包放在：${PLACE_TYPE_META[r.type].icon} ${escapeHtml(r.name)}`;
        list = list.concat(PLACE_SPOT_CHIPS[r.type] || []);
      } else {
        where.innerText = '這個包還沒選放在哪裡。先到包的設定選地點，這裡就會出現對應的位置。';
      }
      chips.innerHTML = list.map(t => `<button type="button" class="spec-chip ml-chip" data-act="spot-chip" data-text="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('');
    }


    function renderSustainDashboard() {
      if (!globalData || !globalData.items || !globalData.characters.length) return;
      const rawSelected = (invSubMode === 'character' && currentChar) ? currentChar : (myChar || globalData.characters[0]);
      // 找出對應的主角名稱（若點選某人的輕量包「○○+」，主角仍對應○○）
      const baseOwner = rawSelected.endsWith('+') ? rawSelected.slice(0, -1) : (rawSelected === '家庭儲備' ? (myChar || globalData.characters[0]) : rawSelected);
      const lightPackName = globalData.characters.find(c => c === baseOwner + '+') || '';
      // 地點分組（v2.9.30）：全家基地只算放在家裡的包；還沒選、地點不見了的包不算進任何地點（D-01）
      const placeGroups = groupPacksByPlace();
      const homeGroups = placeGroups.groups.filter(g => g.type === 'home');
      const otherGroups = placeGroups.groups.filter(g => g.type !== 'home');
      const homeGroup = homeGroups[0] || null;
      const familyHeadcount = homeGroup ? placeHeadcount(homeGroup) : familyMainHeadcount();


      // 個人背包的 3 種組合（必須馬上離開時）＋只算家裡的基地留守
      const lightTotals = lightPackName ? calcPackSupplyTotals([lightPackName]) : { drinkMl: 0, foodKcal: 0, utilLiters: 0, toiletUses: 0 };
      const mainTotals  = calcPackSupplyTotals([baseOwner]);
      const dualTotals  = calcPackSupplyTotals(lightPackName ? [baseOwner, lightPackName] : [baseOwner]);
      const baseTotals  = homeGroup ? calcPackSupplyTotals(homeGroup.packs) : null;


      const dLight = formatDaysFromTotals(lightTotals, 1);
      const dMain  = formatDaysFromTotals(mainTotals, 1);
      const dDual  = formatDaysFromTotals(dualTotals, 1);
      const dBase  = baseTotals ? formatDaysFromTotals(baseTotals, familyHeadcount) : null;


      const titleEl = document.getElementById('sustain-title-hours');
      const badgeEl = document.getElementById('sustain-hours-badge');
      if (titleEl) titleEl.innerText = `【${baseOwner}】標準包 ${dMain.minDays} 天 ｜ 🏠 全家基地 ${dBase ? dBase.minDays + ' 天' : '還不知道'}`;
      if (badgeEl) badgeEl.innerText = `標準 ${dMain.minDays}d / 基地 ${dBase ? dBase.minDays + 'd' : '?'}`;


      const pBox = document.getElementById('sustain-pillars');
      if (pBox) {
        const homeHTML = homeGroups.length ? homeGroups.map(homeDaysHTML).join('') : '<div class="ml-home">🏠 全家基地</div>';
        const baseCard = dBase ? `
          <div class="combo-card highlight">
            <div class="combo-title"><span>🏠 4. 基地留守（只算家裡的包，${familyHeadcount} 人）</span><span class="combo-days">${dBase.minDays} 天</span></div>
            <div class="combo-sub">💧 總飲水 ${dBase.waterDays} 天 (${dBase.drinkLiters}L / 3 天需${familyHeadcount * 9}L)<br>🥫 總糧食 ${dBase.foodDays} 天 (共 ${dBase.meals} 餐)</div>
          </div>` : '';
        pBox.innerHTML = `
          <div class="ml-days">${homeHTML}${placeNoticeHTML(homeGroups.length > 0, placeGroups.unset, placeGroups.missing)}${otherPlacesHTML(otherGroups)}</div>
          <details class="ml-personal"><summary>看個人背包天數（必須馬上離開時）</summary>
          <div class="combo-spectrum-grid">
          <div class="combo-card">
            <div class="combo-title"><span>⚡ 1. 輕裝即走 (${escapeHtml(lightPackName || '無輕量包')})</span><span class="combo-days">${dLight.minDays} 天</span></div>
            <div class="combo-sub">💧 飲水 ${dLight.waterDays} 天 (${dLight.drinkLiters}L)<br>🥫 糧食 ${dLight.foodDays} 天 (約 ${dLight.meals} 餐)</div>
          </div>
          <div class="combo-card highlight">
            <div class="combo-title"><span>🎒 2. 標準移動 (${escapeHtml(baseOwner)})</span><span class="combo-days">${dMain.minDays} 天</span></div>
            <div class="combo-sub">💧 飲水 ${dMain.waterDays} 天 (${dMain.drinkLiters}L / 目標9L)<br>🥫 糧食 ${dMain.foodDays} 天 (約 ${dMain.meals} 餐 / 目標9餐)</div>
          </div>
          <div class="combo-card">
            <div class="combo-title"><span>🎒+⚡ 3. 雙包充裕轉移</span><span class="combo-days">${dDual.minDays} 天</span></div>
            <div class="combo-sub">💧 飲水 ${dDual.waterDays} 天 (${dDual.drinkLiters}L)<br>🥫 糧食 ${dDual.foodDays} 天 (約 ${dDual.meals} 餐)</div>
          </div>
          ${baseCard}
          </div></details>
        `;
      }


      const washEl = document.getElementById('wash-base-summary');
      if (washEl && !baseTotals) {
        washEl.style.display = 'none';
      } else if (washEl) {
        washEl.style.display = 'block';
        const toiletDays = (baseTotals.toiletUses / (familyHeadcount * 5)).toFixed(1);
        washEl.innerHTML = `🪣 <strong>家裡的生活雜用水（不計入飲水）</strong>：共 ${baseTotals.utilLiters} 公升 ｜ 🚽 <strong>簡易馬桶凝固劑</strong>：共 ${baseTotals.toiletUses} 次（${familyHeadcount} 人約可撐 ${toiletDays} 天）`;
      }


      // 滾動式輪替任務
      const rollingItems = [];
      globalData.items.forEach(item => {
        const st = item.status[rawSelected];
        if (!st || st.state === 'na') return;
        const expInfo = getExpStatus(st.exp);
        if (st.state === 'ready' && (expInfo.expired || expInfo.warn)) {
          rollingItems.push({ row: item.row, name: item.name, exp: st.exp, expired: expInfo.expired, charName: rawSelected });
        }
      });


      const rBox = document.getElementById('rolling-stock-box');
      if (rBox) {
        if (rollingItems.length === 0) {
          rBox.style.display = 'none';
        } else {
          rBox.style.display = 'block';
          rBox.innerHTML = `<div style="font-weight:800; color:#9C5211; margin-bottom:4px;">🍂 滾動式消耗輪替任務（${Number(rollingItems.length)} 項需消耗換新）：</div>` +
            rollingItems.slice(0, 6).map(r => `
              <div class="rolling-row">
                <span>${r.expired ? '☢️' : '⚠️'} <strong>${escapeHtml(r.name)}</strong>（${escapeHtml(r.exp)}）</span>
                <button class="btn btn-primary" style="padding:2px 8px; font-size:0.72rem;" data-act="roll-stock" data-row="${Number(r.row)}" data-char="${escapeHtml(r.charName)}" data-exp="${escapeHtml(r.exp)}">✅ 已換新(+1年)</button>
              </div>
            `).join('');
        }
      }
    }


    function rollStockItem(rowIdx, charName, oldExp) {
      const item = globalData.items.find(i => i.row === rowIdx);
      if (!item || !item.status[charName]) return;
      let d = oldExp ? new Date(oldExp) : new Date();
      if (isNaN(d)) d = new Date();
      const base = d < new Date() ? new Date() : d;
      base.setFullYear(base.getFullYear() + 1);
      const nextExp = base.toISOString().slice(0, 10);
      item.status[charName].exp = nextExp;
      item.status[charName].state = 'ready';
      renderParty(); renderInventory(); commitItemUpdate(rowIdx, charName);
      showToast(`🍂 已完成輪替換新！新效期：${nextExp}`, 'success');
    }


