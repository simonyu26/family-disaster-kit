    // ================= 情報分頁：天氣（地區選擇＋24h＋7日）與 NCDR 近 12h 示警 =================
    function initGuideTab() {
      if (!isEmergencyMode) {
        const sopPane = document.getElementById('guide-sop-pane');
        if (sopPane && sopPane.style.display !== 'none') setGuideSubMode('live');
      }
      renderWeatherCache();
      renderNcdrAlerts();
      renderWatchCities();
      if (navigator.onLine) {
        fetchWeather(false);
        fetchNcdrAlerts(false);
      }
    }


    function selectWeatherCity(city) {
      if (city === 'GPS') {
        if (!navigator.geolocation) { showToast('❌ 不支援 GPS', 'error'); return; }
        showToast('🛰️ 取得目前位置天氣中...');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setUserPos(pos);
            selectedWeatherCity = 'GPS定位';
            updateWeatherCityChips('GPS');
            fetchWeather(true);
          },
          () => showToast('❌ 無法取得 GPS，改用臺北市預設座標', 'warn')
        );
        return;
      }
      selectedWeatherCity = city;
      localStorage.setItem(STORAGE_KEYS.WEATHER_CITY, city);
      updateWeatherCityChips(city);
      fetchWeather(true);
    }


    function updateWeatherCityChips(activeKey) {
      document.querySelectorAll('[data-wcity]').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-wcity') === activeKey);
      });
    }


    function getWmoDesc(code) {
      if (code === 0) return '☀️ 晴朗';
      if (code <= 3) return '⛅ 多雲';
      if (code <= 48) return '🌫️ 有霧';
      if (code <= 67) return '🌧️ 降雨';
      if (code <= 82) return '⛈️ 陣雨';
      return '🌩️ 雷雨';
    }


    function renderWeatherCache() {
      const box = document.getElementById('weather-box');
      const raw = localStorage.getItem(STORAGE_KEYS.WEATHER);
      if (!raw) return;
      const w = JSON.parse(raw);


      let hourlyHTML = '';
      if (w.hourlyList && w.hourlyList.length) {
        hourlyHTML = `<div class="hourly-strip">` + w.hourlyList.map(h => `
          <div class="hourly-item">
            <div style="font-weight:bold;">${escapeHtml(h.hour)}</div>
            <div style="margin:2px 0;">${getWmoDesc(h.code).split(' ')[0]}</div>
            <div style="font-weight:800; color:var(--primary-dark);">${Math.round(h.temp)}°</div>
            <div style="color:#2A6F97; font-size:0.68rem;">💧${Number(h.pop)}%</div>
          </div>
        `).join('') + `</div>`;
      }


      let weeklyHTML = '';
      if (w.dailyList && w.dailyList.length) {
        weeklyHTML = `
          <div style="margin-top:8px;">
            <div style="font-weight:bold; font-size:0.8rem; color:var(--primary-dark); cursor:pointer;" onclick="toggleInfoSection('weekly-sub')">
              📅 未來一週天氣預報（點擊展開/收合）<span id="weekly-sub-arrow">▶</span>
            </div>
            <div id="weekly-sub" style="display:none;">
              <table class="weekly-table">
                <tr><th>日期</th><th>天氣</th><th>氣溫</th><th>降雨率</th></tr>
                ${w.dailyList.map(d => `
                  <tr>
                    <td>${escapeHtml(String(d.date).slice(5))}</td>
                    <td>${getWmoDesc(d.code)}</td>
                    <td><strong>${Math.round(d.min)}° ~ ${Math.round(d.max)}°C</strong></td>
                    <td>💧 ${Number(d.pop)}%</td>
                  </tr>
                `).join('')}
              </table>
            </div>
          </div>
        `;
      }


      box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:baseline; flex-wrap:wrap;">
          <div style="font-size:1.05rem; font-weight:800; color:var(--primary-dark);">📍 ${escapeHtml(w.cityName)}：${Number(w.temp)}°C ・ ${escapeHtml(getWmoDesc(w.code))}</div>
          <div style="font-size:0.74rem; color:var(--text-muted);">更新：${escapeHtml(w.timeText)}</div>
        </div>
        <div style="font-size:0.82rem; margin-top:3px;">濕度 ${Number(w.humidity)}% ・ 風速 ${Number(w.wind)} km/h ・ 目前降雨 ${Number(w.precip)} mm</div>
        ${hourlyHTML}
        ${weeklyHTML}
      `;
    }


    async function fetchWeather(manual = false) {
      if (!navigator.onLine) { if (manual) showToast('🟠 離線顯示最後快取天氣', 'warn'); return; }
      let coords = CITY_COORDS[selectedWeatherCity] || CITY_COORDS['臺北市'];
      if (selectedWeatherCity === 'GPS定位' && userPos) coords = userPos;


      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTaipei&forecast_days=7`;
        const res = await fetch(url);
        const data = await res.json();
        const cur = data.current;


        // 擷取未來 24 小時（每 3 小時一筆共 8 筆，方便手機橫向檢視）
        const nowHourIso = new Date().toISOString().slice(0, 13);
        let startIdx = data.hourly.time.findIndex(t => t.startsWith(nowHourIso));
        if (startIdx < 0) startIdx = 0;
        const hourlyList = [];
        for (let i = startIdx; i < Math.min(startIdx + 24, data.hourly.time.length); i += 3) {
          hourlyList.push({
            hour: data.hourly.time[i].slice(11, 16),
            temp: data.hourly.temperature_2m[i],
            pop: data.hourly.precipitation_probability[i] || 0,
            code: data.hourly.weather_code[i] || 0
          });
        }


        const dailyList = (data.daily.time || []).map((d, idx) => ({
          date: d,
          code: data.daily.weather_code[idx] || 0,
          max: data.daily.temperature_2m_max[idx],
          min: data.daily.temperature_2m_min[idx],
          pop: data.daily.precipitation_probability_max[idx] || 0
        }));


        const wObj = {
          cityName: selectedWeatherCity,
          temp: cur.temperature_2m, humidity: cur.relative_humidity_2m,
          precip: cur.precipitation, wind: cur.wind_speed_10m, code: cur.weather_code || 0,
          hourlyList, dailyList,
          timeText: new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })
        };
        localStorage.setItem(STORAGE_KEYS.WEATHER, JSON.stringify(wObj));
        renderWeatherCache();
        if (manual) showToast(`✅ 已更新【${selectedWeatherCity}】天氣預報`, 'success');
      } catch (e) {
        if (manual) showToast('⚠️ 天氣更新失敗', 'warn');
      }
    }


    function isWithin12Hours(isoStr, now = Date.now()) {
      if (!isoStr) return true;
      const t = new Date(isoStr).getTime();
      if (isNaN(t)) return true;
      return (now - t) <= 12 * 60 * 60 * 1000;
    }

    // ② #18 示警改看示警本身的有效時間（災防顧問規則表，reviews/alert-effective-time-display-rules.md，審閱 2026-11-20、11-21 補充）
    // 回傳 { list: 列不列, active: 算不算有示警, tag: 中性標籤, timeNote: 時間欄文字 }
    // 原則：只有讀得懂、而且確實已經過了的 expires 才可以讓示警失效；空的或不認得的欄位一律當成真的示警（D-01）
    // 純函式：「現在時間」由參數傳入，方便單元測試（工程顧問）
    const ALERT_EXPIRE_GRACE_MS = 10 * 60 * 1000; // 手機時鐘可能走快：expires 過了 10 分鐘以上才當成失效（工程顧問）
    function parseAlertTime(v) {
      if (!v) return null;
      const t = new Date(v).getTime();
      return Number.isNaN(t) ? null : t;
    }
    function classifyAlert(a, now) {
      const status = String((a && a.status) || '').trim().toLowerCase();
      const msgType = String((a && a.msgType) || '').trim().toLowerCase();
      const eff = parseAlertTime(a && a.effective);
      let exp = parseAlertTime(a && a.expires);
      // 生效時間晚於失效時間＝其中一個時間是錯的，不可以用錯的時間把示警藏起來：把 expires 當成讀不懂（災防顧問 11/21）
      if (eff !== null && exp !== null && eff > exp) exp = null;
      if (status === 'system' || status === 'draft' || msgType === 'ack') return { list: false, active: false, tag: '', timeNote: '' };
      // 已過期的不列；沒有讀得懂的 expires 時回到「最後更新在 12 小時內」的舊規則。中性項目也一樣套時間（災防顧問 11/21）
      const inTime = exp !== null ? exp + ALERT_EXPIRE_GRACE_MS > now : isWithin12Hours(a && a.updated, now);
      // Cancel 只把「這一則」標成已取消，不去找原本那則示警把它壓掉：比對錯了會把真的示警藏起來（工程顧問，D-01），請勿改成連動
      const tag = status === 'exercise' ? '演習' : status === 'test' ? '測試' : msgType === 'cancel' ? '已取消' : msgType === 'error' ? '前一則已更正' : '';
      if (tag) return { list: inTime, active: false, tag, timeNote: '' };
      if (!inTime) return { list: false, active: false, tag: '', timeNote: '' };
      let timeNote = '';
      if (eff !== null && eff > now) timeNote = `${formatAlertTime(new Date(eff).toISOString(), now)} 起生效`;
      else if (exp !== null) timeNote = `有效到 ${formatAlertTime(new Date(exp).toISOString(), now)}`;
      return { list: true, active: true, tag: '', timeNote };
    }
    // ===== 示警用的「現在」（工項 48，工程、災防顧問 11/27） =====
    // 手機時鐘走快時，還有效的示警會被當成過期而不列（D-01）。用後端現抓 NCDR 時的 fetchedAt 算出手機快了多少，
    // 只往保守的方向校正：手機快超過 60 秒才把示警用的現在往回調；手機慢時不校正（只會多列一陣子）。
    // alertNow() 只給示警判斷用（classifyAlert 的呼叫處：isActiveAlert、getAlertStatus、renderAlertItemHtml）；
    // 15 分鐘新鮮度、止血帶計時、同步時間都不准用它。
    const ALERT_CLOCK_MIN_MS = 60 * 1000;            // 60 秒以內當成網路延遲，不校正
    const ALERT_CLOCK_MAX_MS = 24 * 3600 * 1000;     // 差超過 24 小時當成資料有問題，不校正（避免早就失效的示警重新出現）
    const ALERT_CLOCK_KEEP_MS = 7 * 24 * 3600 * 1000; // 算出來超過 7 天的時差不再使用
    // 純函式：收到一次 getAlerts 回應後，時差要設成多少。回傳 { action: 'set', offset }、{ action: 'clear' } 或 { action: 'keep' }
    function computeAlertClockOffset(json, recvAt) {
      if (!json || json.ok !== true || json.cached !== false) return { action: 'keep' }; // 只用現抓的；欄位不在就不算（工程顧問）
      const serverT = Date.parse(json.fetchedAt);
      if (isNaN(serverT) || !Number.isFinite(recvAt)) return { action: 'keep' };
      const diff = serverT - recvAt; // 負數＝手機比伺服器快
      if (Math.abs(diff) > ALERT_CLOCK_MAX_MS) return { action: 'clear' };
      if (diff > -ALERT_CLOCK_MIN_MS) return { action: 'clear' }; // 手機準或慢：清掉舊時差
      return { action: 'set', offset: diff };
    }
    // 純函式：存起來的時差現在還能不能用；不能用就回 0
    function usableAlertClockOffset(stored, phoneNow) {
      if (!stored || typeof stored !== 'object') return 0;
      const off = Number(stored.offset), at = Number(stored.at);
      if (!Number.isFinite(off) || !Number.isFinite(at) || off >= 0 || off < -ALERT_CLOCK_MAX_MS) return 0;
      const age = phoneNow + off - at; // 用校正後的時間算放了多久
      if (age < 0 || age > ALERT_CLOCK_KEEP_MS) return 0;
      return off;
    }
    function readAlertClock() {
      try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.ALERT_CLOCK) || 'null'); } catch (e) { return null; }
    }
    function applyAlertClockResult(r, json) {
      try {
        if (r.action === 'set') localStorage.setItem(STORAGE_KEYS.ALERT_CLOCK, JSON.stringify({ offset: r.offset, at: Date.parse(json.fetchedAt) }));
        else if (r.action === 'clear') localStorage.removeItem(STORAGE_KEYS.ALERT_CLOCK);
      } catch (e) { /* 存不了就只是不校正 */ }
    }
    function alertNow() {
      const phoneNow = Date.now();
      return phoneNow + usableAlertClockOffset(readAlertClock(), phoneNow);
    }
    function isActiveAlert(a) { return classifyAlert(a, alertNow()).active; }
    // 舊後端或舊快取沒有 effective／expires 等欄位時，判斷仍是「近 12 小時」，文字也照舊，不混用「目前有效」（使用者顧問）
    function alertsHaveTimeFields() {
      return (alertsCache || []).some(a => a && ('expires' in a || 'effective' in a || 'msgType' in a || 'status' in a));
    }
    function alertScopeText() { return (alertsCache || []).length && !alertsHaveTimeFields() ? '近 12 小時' : '目前'; }


    // 示警廣域字詞 → 涵蓋縣市（② #17）。詞表由災防顧問審定，審閱日期 2026-11-18
    // （proposals/alert-broad-region.md、reviews/alert-broad-region-disaster-review.md）。
    // 原則：寧可多算，不可少算（D-01）。字詞一律寫「臺」，示警文字比對前已把「台」轉成「臺」。
    // 已知多算：「東北部」含「北部」、「西南部／中南部／東南部」含「南部」、「澎湖本島」含「本島」等，經災防顧問同意。
    const ALERT_ALL_COUNTIES = ['基隆市', '臺北市', '新北市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣'];
    const ALERT_REGION_WORDS = (() => {
      const N = ['基隆市', '臺北市', '新北市', '桃園市', '新竹市', '新竹縣', '苗栗縣'];
      const C = ['苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣'];
      const S = ['雲林縣', '嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣'];
      const E = ['宜蘭縣', '花蓮縣', '臺東縣'];
      const ISL = ['澎湖縣', '金門縣', '連江縣'];
      const MAIN = ALERT_ALL_COUNTIES.filter(c => !ISL.includes(c));
      return [
        [['全臺', '全國', '全省', '各縣市', '臺灣地區', '各地'], ALERT_ALL_COUNTIES],
        [['本島'], MAIN],
        [['北部', '北臺灣'], N],
        [['中部', '中臺灣'], C],
        [['南部', '南臺灣'], S],
        [['東部', '東臺灣', '東半部'], E],
        [['西半部'], [...N, ...C, ...S]],
        [['中南部'], [...C, ...S]],
        [['東北部'], ['基隆市', '臺北市', '新北市', '宜蘭縣']],
        [['西南部'], ['嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣']],
        [['東南部'], ['臺東縣', '屏東縣']],
        [['雙北'], ['臺北市', '新北市']],
        [['大臺北', '北北基'], ['臺北市', '新北市', '基隆市']],
        [['北北基桃'], ['臺北市', '新北市', '基隆市', '桃園市']],
        [['北海岸'], ['新北市', '基隆市']],
        [['竹苗'], ['新竹市', '新竹縣', '苗栗縣']],
        [['桃竹苗'], ['桃園市', '新竹市', '新竹縣', '苗栗縣']],
        [['中彰投'], ['臺中市', '彰化縣', '南投縣']],
        [['雲嘉南'], ['雲林縣', '嘉義市', '嘉義縣', '臺南市']],
        [['嘉南'], ['嘉義市', '嘉義縣', '臺南市']],
        [['阿里山'], ['嘉義縣']],
        [['高屏'], ['高雄市', '屏東縣']],
        [['恆春', '小琉球'], ['屏東縣']],
        [['花東'], ['花蓮縣', '臺東縣']],
        [['宜花東'], ['宜蘭縣', '花蓮縣', '臺東縣']],
        [['宜花'], ['宜蘭縣', '花蓮縣']],
        [['蘭嶼', '綠島'], ['臺東縣']],
        [['離島', '外島', '澎金馬'], ISL],
        [['金馬'], ['金門縣', '連江縣']],
        [['馬祖'], ['連江縣']],
        // 離島的島名與鄉鎮：示警只寫「馬公」「南竿」時也要對到（災防顧問，審閱日期 2026-11-27，reviews/font-step3-4-islands-disaster.md）
        [['馬公', '望安', '七美', '白沙', '西嶼', '湖西'], ['澎湖縣']],
        [['烈嶼', '小金門', '金城', '金湖', '金沙', '金寧'], ['金門縣']],
        [['南竿', '北竿', '東引', '莒光'], ['連江縣']]
      ];
    })();
    // 選單標籤不是完整縣市名時，對到哪些縣市：縣轄市對到所屬的縣（選「彰化市」時，「中彰投」也要算）；
    // 「新竹」「嘉義」同時代表市和縣，兩邊都算（寧可多算）
    const ALERT_LABEL_TO_COUNTIES = { '彰化市': ['彰化縣'], '新竹': ['新竹市', '新竹縣'], '嘉義': ['嘉義市', '嘉義縣'] };

    // 「各地」前一個字是地名結尾時（例如「高雄市各地區」「北部各地」），前面的地名已會對到，不算全國（災防顧問 2026-11-18）
    // ✅ 下方的比對範圍說明（災防顧問定意思、使用者顧問定用字，2026-11-18）；分兩句各成一行
    const ALERT_CLEAR_NOTE_HTML = '示警沒寫出縣市名稱時，這裡可能查不到。<br>請以手機的災防告警為準。';

    function hasNationwideGeDi(text) {
      let i = text.indexOf('各地');
      while (i !== -1) {
        if (i === 0 || !'市縣區鄉鎮部島'.includes(text[i - 1])) return true;
        i = text.indexOf('各地', i + 2);
      }
      return false;
    }

    function matchAlertRegion(alertItem, cityLabel) {
      if (!cityLabel || cityLabel === '全國' || cityLabel === '全部') return true;
      const text = (String(alertItem.title || '') + ' ' + String(alertItem.summary || '')).replace(/台/g, '臺');
      const label = cityLabel.replace(/台/g, '臺');
      const key = label.replace(/[市縣]/g, '');
      if (text.includes(key)) return true;
      const mine = ALERT_LABEL_TO_COUNTIES[label] || [label];
      return ALERT_REGION_WORDS.some(([words, counties]) =>
        counties.some(c => mine.includes(c)) && words.some(w => w === '各地' ? hasNationwideGeDi(text) : text.includes(w)));
    }


    function updateGlobalAlertTicker() {
      const ticker = document.getElementById('global-alert-ticker');
      const titleEl = document.getElementById('global-alert-title');
      const sumEl = document.getElementById('global-alert-summary');
      const recent = (alertsCache || []).filter(isActiveAlert); // 只放算有示警的，演習、測試、已取消不上跑馬燈（#18）


      // 跟著情報頁選的縣市（進度表 ② #19）；沒選過時是臺北市
      const city = selectedAlertCity;
      const isAll = city === '全國';
      const cityMatches = recent.filter(a => matchAlertRegion(a, city));
      if (cityMatches.length > 0) {
        const top = cityMatches[0];
        ticker.style.display = 'flex';
        const topType = getAlertTypeLabel(top);
        // 一定看得出是哪個縣市：標題沒寫到這個縣市時加前綴，選全國寫「全國・」（災防顧問 11/27）。
        // 前綴用選單的名稱（「新竹」「嘉義」），標題已經寫到時不重複加，避免 360px 折成兩行（使用者、美術顧問）
        const key = city.replace(/[市縣]/g, '');
        const cityPrefix = !isAll && String(top.title).replace(/台/g, '臺').includes(key) ? '' : city + '・';
        const typePrefix = topType && !String(top.title).includes(topType) ? '【' + topType + '】' : '';
        const scope = alertScopeText();
        const countText = isAll ? `全國${scope === '目前' ? '' : scope}共 ${cityMatches.length} 則` : `${scope}共 ${cityMatches.length} 則`;
        titleEl.innerText = `🚨 ${cityPrefix}${typePrefix}${top.title}（${countText}）`;
        sumEl.innerText = top.summary.slice(0, 85) + (top.summary.length > 85 ? '...' : '');
      } else {
        ticker.style.display = 'none';
      }
    }


    // 示警可選的縣市：縣市膠囊加上「其他地區...」選單，存起來的值只有在這份清單裡才採用（工程顧問 11/27）
    function alertCityCandidates() {
      const chips = [...document.querySelectorAll('#alert-city-chips .city-chip')].map(el => el.getAttribute('data-acity'));
      const opts = [...document.querySelectorAll('#alert-more-city option')].map(o => o.value);
      return chips.concat(opts).filter(Boolean);
    }

    function restoreAlertCity() {
      let saved = null;
      try { saved = localStorage.getItem(STORAGE_KEYS.ALERT_CITY); } catch (e) { saved = null; }
      if (saved && saved !== selectedAlertCity && alertCityCandidates().includes(saved)) setAlertCity(saved, false);
    }


    function setAlertCity(city, save = true) {
      selectedAlertCity = city;
      document.querySelectorAll('#alert-city-chips .city-chip').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-acity') === city);
      });
      // 「其他地區...」選單顯示目前選的縣市；選的是膠囊時回到「其他地區...」
      const more = document.getElementById('alert-more-city');
      if (more) more.value = [...more.options].some(o => o.value === city) ? city : '';
      if (save) { try { localStorage.setItem(STORAGE_KEYS.ALERT_CITY, city); } catch (e) { /* 存不了就只在這次有效 */ } }
      renderAlertViews();
    }


    // ================= 示警三態：有示警／無示警／無法確認（D-01、D-02、D-06） =================
    const ALERT_FRESH_MS = 15 * 60 * 1000;   // 資料超過 15 分鐘就不可顯示「無示警」（災防顧問 2026-11-16 定）
    const ALERT_FEED_LIMIT = 30;             // 舊後端只回傳 30 則；新後端會回傳 limit 與 truncated
    const ALERT_FETCH_TIMEOUT_MS = 6000;     // D-06 外部查詢逾時
    const ALERT_SOURCE_HTML = '資料來源：<a href="https://alerts.ncdr.nat.gov.tw/" target="_blank" rel="noopener">國家災害防救科技中心（NCDR）示警資料</a>。本頁不取代手機災防告警與政府廣播。';
    let alertsMeta = { fetchedAt: '', lastAttemptOk: null, anomaly: false };
    let alertsLoading = false;

    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
      ));
    }

    // 使用者與外部資料不拼進 onclick（S-01，② #3）：按鈕只放 data-act 與 data-*（值用 escapeHtml），由這裡統一處理
    const DATA_ACTIONS = {
      'focus-loc': d => focusLocation(Number(d.lat), Number(d.lng)),
      'route': d => planRouteTo(Number(d.lat), Number(d.lng), d.name || ''),
      'prefill-loc': d => prefillLocation(d.name || '', Number(d.lat), Number(d.lng)),
      'del-loc': d => deleteLocation(d.id || '', d.name || ''),
      'map-view': d => { switchTab('map'); setTimeout(() => { if (mapInstance) mapInstance.setView([Number(d.lat), Number(d.lng)], 16); }, 150); },
      'edit-member': d => openMemberModal(d.name || ''),
      'hide-member': d => hideFromIdCard(d.name || ''),
      'del-member': d => deleteMember(d.name || ''),
      'edit-contact': d => openContactModal(d.id || ''),
      'del-contact': d => deleteContact(d.id || ''),
      'step-qty': d => stepQty(Number(d.row), d.char || '', Number(d.delta)),
      'cycle-chip': d => cycleChipState(Number(d.row), d.char || ''),
      'buddy': d => interactWithBuddy(d.char || '', d.kind || 'pat'),
      'roll-stock': d => rollStockItem(Number(d.row), d.char || '', d.exp || ''),
      // v2.9.30 存放地點
      'pick-pack-place': d => openPackPlaceModal(d.name || ''),
      'pick-place-opt': d => pickPlaceOption(d.picker || '', d.value || ''),
      'add-place': d => openPlaceModal('', d.picker || ''),
      'edit-place': d => openPlaceModal(d.id || ''),
      'view-place-photo': d => openPlacePhotoViewer(d.id || ''),
      'place-type-opt': d => setPlaceModalType(d.value || ''),
      'place-hc': d => stepPlaceHeadcount(Number(d.delta) || 0),
      'toggle-place-list': d => { openPlaceLists[d.key] = !openPlaceLists[d.key]; renderSustainDashboard(); },
      'spot-chip': d => appendStorageLoc(d.text || '')
    };
    // 輸入框、勾選框的 change 也一樣：data-chg 指定動作
    const CHANGE_ACTIONS = {
      'toggle-ready': (d, el) => toggleItemReady(Number(d.row), d.char || '', el.checked),
      'update-field': (d, el) => updateField(Number(d.row), d.char || '', d.field || '', el.value, Number(d.gen))
    };
    // 用捕獲階段，外層有 stopPropagation（例如夥伴互動列）也接得到
    document.addEventListener('click', (e) => {
      const el = e.target.closest && e.target.closest('[data-act]');
      if (!el) return;
      const fn = DATA_ACTIONS[el.dataset.act];
      if (fn) fn(el.dataset);
    }, true);
    // change 綁在元素本身：重畫時輸入框已被移出畫面，change 仍要送得出去（工程顧問 PR #29 的情境）
    function bindDataChange(root) {
      root.querySelectorAll('[data-chg]').forEach(el => {
        el.addEventListener('change', () => {
          const fn = CHANGE_ACTIONS[el.dataset.chg];
          if (fn) fn(el.dataset, el);
        });
      });
    }
    // Leaflet 彈出框會擋住點擊往外傳，所以用 DOM 元素建內容，文字一律 textContent
    function buildPopupEl(lines, button) {
      const box = document.createElement('div');
      lines.forEach((ln, i) => {
        if (!ln || !ln.text) return;
        if (i > 0) box.appendChild(document.createElement('br'));
        const el = document.createElement(ln.tag || 'span');
        el.textContent = ln.text;
        box.appendChild(el);
      });
      if (button) {
        box.appendChild(document.createElement('br'));
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = button.label;
        b.addEventListener('click', button.onClick);
        box.appendChild(b);
      }
      return box;
    }

    function loadAlertsMeta() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.ALERTS_META) || '{}');
        alertsMeta = Object.assign({ fetchedAt: '', lastAttemptOk: null, anomaly: false }, saved);
      } catch (e) {
        alertsMeta = { fetchedAt: '', lastAttemptOk: null, anomaly: false };
      }
    }

    function saveAlertsMeta() {
      localStorage.setItem(STORAGE_KEYS.ALERTS_META, JSON.stringify(alertsMeta));
    }

    // 今天只寫時分；不是今天要加日期，避免把昨天的資料看成今天的
    function formatAlertTime(isoStr, nowMs = Date.now()) {
      const d = new Date(isoStr);
      if (!isoStr || isNaN(d.getTime())) return '';
      const pad = n => String(n).padStart(2, '0');
      const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const now = new Date(nowMs);
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      return sameDay ? hm : `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${hm}`;
    }

    function isAlertDataFresh() {
      if (!alertsMeta.fetchedAt || alertsMeta.anomaly || alertsMeta.lastAttemptOk === false) return false;
      const t = new Date(alertsMeta.fetchedAt).getTime();
      if (isNaN(t)) return false;
      return (Date.now() - t) <= ALERT_FRESH_MS;
    }

    // 後端回傳的上限；舊後端或舊快取沒有這個欄位時，用 30
    function getAlertFeedLimit() {
      const n = Number(alertsMeta.limit);
      return Number.isInteger(n) && n > 0 ? n : ALERT_FEED_LIMIT;
    }

    // 示警是否被截斷（災防顧問定，D-01）：
    // 後端有回傳 truncated 就照它判斷；沒有這個欄位時，收到筆數達上限就一律當成被截斷，不看最舊一則的時間
    function isAlertFeedTruncated() {
      if (typeof alertsMeta.truncated === 'boolean') return alertsMeta.truncated;
      return (alertsCache || []).length >= getAlertFeedLimit();
    }

    // 回傳某縣市的示警狀態；只有資料新鮮、來源正常、沒有被截斷時，才會回傳 clear
    function getAlertStatus(city) {
      const now = alertNow(); // 只給 classifyAlert 用；下面的新鮮度照舊用手機時間
      const listed = (alertsCache || []).map(a => ({ a, c: classifyAlert(a, now) })).filter(x => x.c.list && matchAlertRegion(x.a, city));
      const matches = listed.filter(x => x.c.active).map(x => x.a);
      // 只有演習、測試、已取消、已更正時不算有示警，其他條件成立仍可顯示 ✅，並把它們列在下方（#18）
      const inactive = listed.filter(x => !x.c.active).map(x => x.a);
      const fresh = isAlertDataFresh();
      if (matches.length > 0) return { state: 'alerts', matches, inactive, fresh };
      if (!getGasUrl()) return { state: 'unknown', reason: 'local', matches, inactive, fresh };
      if (alertsLoading && !fresh) return { state: 'loading', matches, inactive, fresh };
      if (alertsMeta.anomaly) return { state: 'unknown', reason: 'empty', matches, inactive, fresh };
      if (!fresh) return { state: 'unknown', reason: 'stale', matches, inactive, fresh };
      if (isAlertFeedTruncated()) return { state: 'unknown', reason: 'truncated', matches, inactive, fresh };
      return { state: 'clear', matches, inactive, fresh };
    }

    function renderAlertViews() {
      updateGlobalAlertTicker();
      renderNcdrAlerts();
      renderWatchCities();
    }

    // 一則示警的 HTML；外部欄位一律 escapeHtml（S-01）。時間欄：有生效／失效時間就寫出來，否則寫最後更新時間
    function renderAlertItemHtml(a) {
      const c = classifyAlert(a, alertNow());
      const summary = String(a.summary || '');
      const typeLabel = getAlertTypeLabel(a);
      const statusBadge = c.tag ? `<span class="alert-status-badge">${escapeHtml(c.tag)}</span>` : '';
      const typeBadge = typeLabel ? `<span class="alert-type-badge">${escapeHtml(typeLabel)}</span>` : '';
      const timeText = c.timeNote || formatAlertTime(a.updated) || String(a.updated || '').slice(0, 16).replace('T', ' ');
      return `
        <div class="alert-item${c.active ? '' : ' alert-item-inactive'}">
          <div class="alert-item-title">${c.active ? '🚨 ' : ''}${statusBadge}${typeBadge}${escapeHtml(a.title)}</div>
          <div class="alert-item-summary">${escapeHtml(summary.slice(0, 120))}${summary.length > 120 ? '...' : ''}</div>
          <div class="alert-item-meta">${escapeHtml(a.author)}・${escapeHtml(timeText)}</div>
        </div>`;
    }
    // 演習、測試、已取消、已更正：列出來但不算有示警（災防顧問 #18）
    function renderInactiveAlertsHtml(list) {
      if (!list || !list.length) return '';
      return '<div class="alert-inactive-head">以下不是有效的示警：</div>' + list.slice(0, 10).map(renderAlertItemHtml).join('');
    }

    function renderNcdrAlerts() {
      const box = document.getElementById('ncdr-alerts-box');
      const metaEl = document.getElementById('ncdr-alerts-meta');
      if (!box) return;
      const city = escapeHtml(selectedAlertCity);
      const status = getAlertStatus(selectedAlertCity);
      const heading = document.getElementById('ncdr-alerts-heading');
      if (heading) heading.textContent = alertScopeText() === '目前' ? '🚨 災害示警（目前有效）' : '🚨 災害示警（近 12 小時）';
      const lastTime = formatAlertTime(alertsMeta.fetchedAt);
      const lastText = lastTime ? `最後成功更新：${lastTime}` : '還沒有成功更新過';
      const freshText = status.fresh && lastTime ? `資料時間 ${lastTime}` : lastText;
      // 資料時間只出現一次：有示警清單時放在上方 meta 行，其他狀態放在狀態框的第二行
      if (metaEl) metaEl.textContent = status.state === 'alerts' && status.fresh ? freshText : '';

      let html = '';
      if (status.state === 'loading') {
        html = '<div class="alert-state">🔁 正在更新示警…</div>';
      } else if (status.state === 'alerts') {
        if (!status.fresh) {
          html += `<div class="alert-state alert-state-unknown alert-stale-note">⚠️ 這是 ${escapeHtml(lastTime || '更早')} 的資料，可能已有更新，請按「🔁 更新」</div>`;
        }
        html += `<div><span class="alert-pill alert-pill-alerts">有示警 ${status.matches.length} 則</span></div>`;
        html += status.matches.slice(0, 10).map(renderAlertItemHtml).join('');
        html += renderInactiveAlertsHtml(status.inactive);
      } else if (status.state === 'clear') {
        html = `<div class="alert-state alert-state-clear">
          <div><span class="alert-pill alert-pill-clear">沒有示警</span></div>
          <div class="alert-state-title">✅ ${alertScopeText() === '目前' ? `目前沒有【${city}】的有效災害示警` : `近 12 小時沒有【${city}】的災害示警`}</div>
          <div class="alert-state-time">資料時間 ${escapeHtml(lastTime)}</div>
          <div class="alert-state-note">${ALERT_CLEAR_NOTE_HTML}</div>
        </div>` + renderInactiveAlertsHtml(status.inactive);
      } else {
        const texts = {
          local: ['⚠️ 尚未連接雲端，這裡無法顯示示警。', '', '請以手機的災防告警和廣播、電視為準，也可以到中央氣象署網站查看。'],
          empty: [`⚠️ 示警資料這次沒有回傳內容，目前無法確認【${city}】有沒有示警。`, lastText, '請稍後按「🔁 更新」，並以手機的災防告警和廣播、電視為準。'],
          truncated: [`⚠️ 目前示警很多，這裡只收到其中 ${getAlertFeedLimit()} 則，無法確認【${city}】有沒有其他示警。`, freshText, '請到國家災害防救科技中心的示警網站查看完整內容。'],
          stale: [`⚠️ 目前無法確認【${city}】有沒有示警。`, lastText, '請連上網路後按「🔁 更新」；在這之前，請以手機的災防告警和廣播、電視為準。']
        };
        const [title, time, action] = texts[status.reason] || texts.stale;
        html = `<div class="alert-state alert-state-unknown">
          <div><span class="alert-pill alert-pill-unknown">無法確認</span></div>
          <div class="alert-state-title">${title}</div>
          ${time ? `<div class="alert-state-time">${escapeHtml(time)}</div>` : ''}
          <div>${action}</div>
        </div>`;
      }
      box.innerHTML = html + `<div class="alert-source">${ALERT_SOURCE_HTML}</div>`;
    }

    // 依示警內容標出災害類別（例如「颱風」），不寫「災防告警」：App 無法得知手機是否真的收到災防告警（災防顧問，工項 20）
    // 類別與先後順序由災防顧問定（依需要多快行動排列）；前端不再讀後端的 isCbs，所以不必和 cbsRegex 相同
    // 「豪雨」也涵蓋大豪雨、超大豪雨
    const ALERT_TYPE_WORDS = ['海嘯', '疏散避難', '防空', '地震', '土石流', '大規模崩塌', '堰塞湖', '水庫放流', '淹水', '火災', '火山', '大雷雨', '豪雨', '大雨', '颱風', '強風', '低溫', '高溫'];
    function getAlertTypeLabel(a) {
      // 先看標題，標題找不到才看摘要，避免摘要順帶提到的詞標錯類別（工程顧問）
      const title = String((a && a.title) || '');
      const summary = String((a && a.summary) || '');
      // 標題寫「解除」的不掛類別，免得「解除豪雨特報」看起來像還在下豪雨；只看標題，摘要順帶提到解除不算（災防顧問 #20 建議，進度表 ② #30）
      // 例外：標題同時寫「持續／仍／維持／其餘」，表示還有地方沒解除，照舊掛標籤（災防顧問 11/27）
      if (title.includes('解除') && !/持續|仍|維持|其餘/.test(title)) return '';
      return ALERT_TYPE_WORDS.find(w => title.includes(w)) || ALERT_TYPE_WORDS.find(w => summary.includes(w)) || '';
    }

    // 整包 0 筆，或每一筆都缺標題或時間，視為資料來源異常（災防顧問 Q2）
    function isAlertPayloadValid(alerts) {
      if (!Array.isArray(alerts) || alerts.length === 0) return false;
      return alerts.some(a => a && String(a.title || '').trim() && String(a.updated || '').trim());
    }

    async function fetchNcdrAlerts(manual = false) {
      const url = getGasUrl();
      if (!url) { renderAlertViews(); return; }
      if (!navigator.onLine) {
        renderAlertViews();
        if (manual) showToast('🟠 目前沒有網路，示警暫時無法更新', 'warn');
        return;
      }
      if (alertsLoading) return;
      alertsLoading = true;
      renderAlertViews();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ALERT_FETCH_TIMEOUT_MS);
      let okResult = false;
      try {
        const res = await fetch(`${url}?action=getAlerts&_t=${Date.now()}`, { signal: controller.signal });
        const recvAt = Date.now(); // 收到回應當下就記手機時間，不等解析完（工程顧問，工項 48）
        const json = await res.json();
        applyAlertClockResult(computeAlertClockOffset(json, recvAt), json);
        if (json.ok && isAlertPayloadValid(json.alerts)) {
          alertsCache = json.alerts;
          localStorage.setItem(STORAGE_KEYS.ALERTS, JSON.stringify(alertsCache));
          // 以後端抓取時間計時，日後後端加快取也不會把舊資料當成新的
          // 時鐘偏差防護（D-01）：取伺服器抓取時間與手機時間中較早者，手機時鐘慢時不會把舊資料當新的
          const serverT = Date.parse(json.fetchedAt);
          const fetchedAt = new Date(isNaN(serverT) ? Date.now() : Math.min(serverT, Date.now())).toISOString();
          // 截斷資訊跟著這批資料一起存；欄位不存在或格式不對時存 null，改用筆數判斷
          const limitN = Number(json.limit);
          alertsMeta = {
            fetchedAt, lastAttemptOk: true, anomaly: false,
            truncated: typeof json.truncated === 'boolean' ? json.truncated : null,
            limit: Number.isInteger(limitN) && limitN > 0 ? limitN : null
          };
          okResult = true;
        } else if (json.ok) {
          // 來源異常：保留舊快取與最後成功時間，只標記異常
          alertsMeta.anomaly = true;
          alertsMeta.lastAttemptOk = true;
        } else {
          alertsMeta.lastAttemptOk = false;
        }
      } catch (e) {
        alertsMeta.lastAttemptOk = false;
      } finally {
        clearTimeout(timer);
        alertsLoading = false;
        saveAlertsMeta();
        renderAlertViews();
      }
      if (manual) {
        if (okResult) showToast('✅ 已更新示警', 'success');
        else showToast('⚠️ 示警暫時無法更新，請稍後再按「🔁 更新」', 'warn');
      }
    }


