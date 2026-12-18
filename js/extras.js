    // ================= v2.6: 📷 拍照辨識標籤與規格／存放位置確認小卡 =================
    function openOcrModal(rowIdx) {
      const item = globalData.items.find(i => i.row === rowIdx);
      if (!item || !currentChar) return;
      const st = item.status[currentChar] || {};
      document.getElementById('ocr-row-idx').value = rowIdx;
      document.getElementById('ocr-item-id').value = item.id || '';
      document.getElementById('ocr-item-name').value = item.name;
      document.getElementById('ocr-modal-title').innerText = `📷 【${item.name}】規格與標籤辨識`;
      document.getElementById('ocr-status-msg').innerText = '可拍包裝標籤由 AI 自動判讀效期與容量，或直接手動點選下方規格與存放位置：';
      const resolved = resolveItemSpec(st.spec, item);
      const defaultKey = st.spec || (resolved ? Object.keys(SPEC_DEFS).find(k => SPEC_DEFS[k] === resolved) : '');
      document.getElementById('ocr-spec-select').value = defaultKey || '';
      document.getElementById('ocr-qty-input').value = st.qty || '1';
      document.getElementById('ocr-exp-input').value = st.exp || '';
      document.getElementById('ocr-note-input').value = st.note || '';
      renderOcrSpotChips();
      document.getElementById('ocr-modal').classList.add('open');
    }


    function appendStorageLoc(locTag) {
      const inp = document.getElementById('ocr-note-input');
      if (!inp) return;
      const cur = inp.value.trim();
      if (cur.includes(locTag)) return;
      inp.value = cur ? `${locTag}｜${cur}` : locTag;
    }


    function handleLabelPhotoOcr(event) {
      const file = event.target.files[0];
      if (!file) return;
      const msgEl = document.getElementById('ocr-status-msg');
      msgEl.innerText = '⏳ 正在壓縮照片並辨識包裝效期與規格...';
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = async () => {
          const maxSide = 800;
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.75);


          if (!navigator.onLine || !getGasUrl()) {
            msgEl.innerText = '🟠 目前離線：請直接從下方選單確認規格與效期後儲存。';
            return;
          }
          try {
            const res = await postToGas({ action: 'recognizeLabel', imageBase64: dataUrl, itemName: document.getElementById('ocr-item-name').value });
            if (res.ok && res.recognized) {
              const r = res.recognized;
              if (r.expDate && /^\d{4}-\d{2}-\d{2}$/.test(r.expDate)) {
                document.getElementById('ocr-exp-input').value = r.expDate;
              }
              if (r.specCode && SPEC_DEFS[r.specCode]) {
                document.getElementById('ocr-spec-select').value = r.specCode;
              }
              if (r.specNote) {
                const curNote = document.getElementById('ocr-note-input').value.trim();
                if (!curNote.includes(r.specNote)) {
                  document.getElementById('ocr-note-input').value = curNote ? `${curNote} (${r.specNote})` : r.specNote;
                }
              }
              msgEl.innerText = `✅ AI 辨識完成！請核對下方欄位後點「確認填入並儲存」。`;
            } else {
              msgEl.innerText = `💡 ${res.error || '請直接點選下方規格與效期'}（可於營地設定 GEMINI_API_KEY 啟用自動辨識）`;
            }
          } catch (err) {
            if (err && err.data && err.data.noKey) setGeminiKeyFlag(false); // 雲端金鑰被刪了：設定頁恢復可輸入（工項 69 驗收 7）
            msgEl.innerText = '💡 請直接確認下方規格、有效期限與存放位置後儲存。';
          }
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }


    function applyOcrModalToItem() {
      const ocrName = document.getElementById('ocr-item-name').value;
      const item = findItemByRef(Number(document.getElementById('ocr-row-idx').value), document.getElementById('ocr-item-id').value, ocrName);
      if (!currentChar) return;
      if (!item) { closeModal('ocr-modal'); notifyItemGone(syncSkipMessage('ITEM_NOT_FOUND', ocrName)); return; }
      const st = item.status[currentChar];
      st.spec = document.getElementById('ocr-spec-select').value;
      st.qty = document.getElementById('ocr-qty-input').value.trim();
      st.exp = document.getElementById('ocr-exp-input').value;
      st.note = document.getElementById('ocr-note-input').value.trim();
      if (st.qty && st.state !== 'ready') st.state = 'ready';
      closeModal('ocr-modal');
      renderParty(); renderInventory(); commitItemUpdate(item.row, currentChar, item);
      showToast('✅ 已更新物資規格、效期與可持續天數！', 'success');
    }


    // 工項 69：這個雲端網址已經有拍標籤辨識金鑰。後端（v1.11 起）只准設定一次，開 App 時讀不到有沒有金鑰，
    // 所以按「儲存金鑰」收到 hasGeminiKey:true 時記在本機。只存布林值；鍵名用網址的雜湊，換網址就不沿用（工程顧問）
    const GEMINI_KEY_SET_PREFIX = 'camp_gemini_key_set_';
    function geminiKeyFlagName() {
      const url = getGasUrl();
      if (!url) return '';
      let h = 0x811c9dc5; // FNV-1a 32 位元：只為了不把網址寫進鍵名，不是加密
      for (let i = 0; i < url.length; i++) { h ^= url.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      return GEMINI_KEY_SET_PREFIX + h.toString(16);
    }
    function isGeminiKeySet() {
      const k = geminiKeyFlagName();
      return !!k && localStorage.getItem(k) === '1';
    }
    function setGeminiKeyFlag(on) {
      const k = geminiKeyFlagName();
      if (!k) return;
      try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch (e) { /* 存不了就照舊顯示輸入框 */ }
      applyGeminiKeyState();
    }
    // 設定頁：已設定時藏起輸入框和按鈕，只顯示說明（用 hidden，不寫行內樣式，A-04）
    function applyGeminiKeyState() {
      const set = isGeminiKeySet();
      const note = document.getElementById('gemini-key-set');
      const entry = document.getElementById('gemini-key-entry');
      if (note) note.hidden = !set;
      if (entry) entry.hidden = set;
    }

    const GEMINI_KEY_SET_MSG = '✅ 拍標籤辨識物資的功能已經設定好了，不用再設定。要更換金鑰，請找管理試算表的家人。';
    const GEMINI_KEY_OFFLINE_MSG = '⚠️ 現在連不上雲端，這次沒有儲存。請確認網路後，再按一次「儲存金鑰」。';
    async function saveGeminiApiKey() {
      if (!navigator.onLine || !getGasUrl()) { showToast(GEMINI_KEY_OFFLINE_MSG, 'warn'); return; }
      const apiKey = document.getElementById('setting-gemini-key').value.trim();
      if (!apiKey) { showToast('請先貼上金鑰，再按「儲存金鑰」。', 'warn'); return; }
      try {
        await postToGas({ action: 'setGeminiKey', apiKey });
        document.getElementById('setting-gemini-key').value = '';
        setGeminiKeyFlag(true);
        showToast('✅ 金鑰已經存到雲端，拍標籤辨識物資的功能可以用了。', 'success');
      } catch (e) {
        const d = (e && e.data) || {};
        if (d.code === 'GEMINI_KEY_EXISTS' || d.hasGeminiKey === true) {
          // 雲端已經有金鑰：這不是壞了，講清楚、藏起輸入框（不出現「儲存失敗」）
          document.getElementById('setting-gemini-key').value = '';
          setGeminiKeyFlag(true);
          showToast(GEMINI_KEY_SET_MSG, 'success');
          return;
        }
        if (d.code === 'INVALID_KEY' && typeof d.error === 'string' && d.error) { showToast('⚠️ ' + d.error, 'warn'); return; } // 後端的中文說明
        if (e && e.code === 'AUTH') { writeFailToast(e); return; }
        showToast(GEMINI_KEY_OFFLINE_MSG, 'warn'); // 其他（斷線、逾時、後端出錯）一律白話，不顯示原文（U-03）
      }
    }


    async function quickAddWashTemplate() {
      if (!globalData || !globalData.characters.length) { showToast('請先連線載入資料', 'warn'); return; }
      if (!navigator.onLine) { showToast('🟠 批次新增模板需於連線狀態執行', 'warn'); return; }
      const washItems = ['簡易馬桶凝固劑與便袋', '大容量黑色垃圾袋（1捲）', '無水清潔抗菌濕紙巾', '備用衛生棉／濕式衛生紙'];
      const existing = new Set(globalData.items.map(i => i.name));
      const toAdd = washItems.filter(n => !existing.has(n));
      if (toAdd.length === 0) { showToast('✅ 您的清單已包含所有 WASH 斷水衛生項目！', 'success'); return; }
      if (!confirm(`將自動新增以下 ${toAdd.length} 項斷水衛生（WASH）物資至「醫藥衛生」分類：
・${toAdd.join('\n・')}`)) return;
      const target = myChar || globalData.characters[0];
      showToast('🧼 正在新增 WASH 斷水衛生清單...');
      for (const name of toAdd) {
        try {
          const res = await postToGas({ action: 'addItem', category: '醫藥衛生', itemName: name, requiredChars: [target] });
          if (res.inventory) globalData = res.inventory;
        } catch (e) {}
      }
      localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
      renderParty(); renderInventory();
      showToast(`✅ 已新增 ${toAdd.length} 項 WASH 斷水衛生建議物資`, 'success');
    }




    // ================= P2-1: 多點位外地親友縣市關注 =================
    const WATCH_CANDIDATES = ['新北市', '桃園市', '臺中市', '彰化市', '臺南市', '高雄市', '宜蘭縣', '花蓮縣'];
    let watchCities = JSON.parse(localStorage.getItem('camp_watch_cities_v23') || '["彰化市","高雄市"]');


    function toggleWatchCity(city) {
      if (watchCities.includes(city)) {
        watchCities = watchCities.filter(c => c !== city);
      } else {
        if (watchCities.length >= 3) { showToast('最多同時釘選 3 個外地親友縣市', 'warn'); return; }
        watchCities.push(city);
      }
      localStorage.setItem('camp_watch_cities_v23', JSON.stringify(watchCities));
      renderWatchCities();
    }


    function renderWatchCities() {
      const pillsEl = document.getElementById('watch-city-pills');
      const sumEl = document.getElementById('watch-city-summary');
      if (!pillsEl || !sumEl) return;
      pillsEl.innerHTML = WATCH_CANDIDATES.map(c =>
        `<span class="watch-pill ${watchCities.includes(c) ? 'active' : ''}" onclick="toggleWatchCity('${c}')">${c}</span>` // 固定字串（WATCH_CANDIDATES）
      ).join('');
      if (watchCities.length === 0) {
        sumEl.innerHTML = '<span style="color:var(--text-muted);">尚未釘選外地親友縣市</span>';
        return;
      }
      let anyClear = false;
      sumEl.innerHTML = watchCities.map(c => {
        const status = getAlertStatus(c);
        const name = escapeHtml(c);
        if (status.state === 'alerts') {
          const staleTag = status.fresh ? '' : '（舊資料，請按「🔁 更新」）';
          return `<div class="watch-line-alerts">🚨 <strong>${name}</strong>（${status.matches.length} 則）：${escapeHtml(status.matches[0].title)}${staleTag}</div>`;
        }
        if (status.state === 'clear') {
          anyClear = true;
          return `<div class="watch-line-clear">✅ <strong>${name}</strong>：${alertScopeText() === '目前' ? '目前沒有有效災害示警' : '近 12 小時沒有災害示警'}</div>`;
        }
        if (status.state === 'loading') {
          return `<div class="watch-line-unknown">🔁 <strong>${name}</strong>：正在更新示警…</div>`;
        }
        return `<div class="watch-line-unknown">⚠️ <strong>${name}</strong>：無法確認</div>`;
      }).join('') + (anyClear ? `<div class="alert-state-note">${ALERT_CLEAR_NOTE_HTML}</div>` : '');
    }


    // ================= P2-2: 半年家庭演練排程、離線 QR Code 與 PDF 匯出 =================
    function renderDrillStatus() {
      const box = document.getElementById('drill-status-box');
      if (!box) return;
      const lastDrill = localStorage.getItem('camp_last_drill_date') || '';
      if (!lastDrill) {
        box.innerHTML = '⚠️ <strong>尚未記錄家庭演練</strong>：依消防局建議，每 6 個月應進行一次家庭防災演練與物資檢視。';
        return;
      }
      const d = new Date(lastDrill);
      const nextD = new Date(d); nextD.setMonth(nextD.getMonth() + 6);
      const daysSince = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
      const overdue = daysSince >= 180;
      box.innerHTML = `${overdue ? '🔔 <strong>已屆半年演練時間！</strong>' : '✅ <strong>演練進度正常</strong>'}<br>上次演練：<strong>${escapeHtml(lastDrill)}</strong>（已過 ${Number(daysSince)} 天）・下次建議：<strong>${nextD.toISOString().slice(0, 10)}</strong>`;
    }


    function completeFamilyDrill() {
      const today = new Date().toISOString().slice(0, 10);
      localStorage.setItem('camp_last_drill_date', today);
      renderDrillStatus();
      showToast(`🎉 已記錄今日（${today}）家庭演練！下次提醒：6 個月後`, 'success');
    }


    function openPlanPrintModal() {
      const box = document.getElementById('plan-print-content');
      if (!box) return;
      const mainChars = (globalData && globalData.characters) ? globalData.characters.filter(n => getMemberVisual(n).memberType !== 'pack') : [];
      const dec = JSON.parse(localStorage.getItem('camp_decision_profile_v22') || '{"floor":"mid","struct":"good","hazard":"safe"}');
      const reu = JSON.parse(localStorage.getItem('camp_reunify_plan_v22') || '{}');


      box.innerHTML = `
        <h2>🏕️ 森林露營小隊・家庭防災應變計畫書</h2>
        <div style="font-size:0.85rem; color:#555; margin-bottom:12px;">列印日期：${new Date().toLocaleDateString('zh-TW')}（建議護貝或折疊放入個人避難包）</div>
        <h3>1. 家庭成員醫療卡</h3>
        ${mainChars.map(n => {
          const m = getMemberVisual(n);
          return `<div style="border:1px solid #ccc; padding:8px; border-radius:6px; margin-bottom:6px;">
            <strong>${escapeHtml(n)}</strong>（血型：${escapeHtml(m.blood || '未填')}｜行動：${escapeHtml(m.mobility || 'self')}）<br>
            過敏與用藥：${escapeHtml(m.medical || '無')} ｜ 備註：${escapeHtml(m.rallyNote || '無')}
          </div>`;
        }).join('')}
        <h3>2. 緊急聯絡網</h3>
        ${(contactsData || []).map(c => `<div>・<strong>${escapeHtml(c.name)}</strong>（${escapeHtml(c.relation)}）📞 ${escapeHtml(c.phone)} ${c.region ? '📍' + escapeHtml(c.region) : ''} ${escapeHtml(c.note || '')}</div>`).join('') || '<div>尚未設定</div>'}
        <h3>3. 約定集合點（Plan A / B / C）</h3>
        ${(locationsData || []).map(l => `<div>・<strong>${escapeHtml(locTypeLabel(l.type))}</strong>：${escapeHtml(l.name)}（${Number(l.lat).toFixed(5)}, ${Number(l.lng).toFixed(5)}）${escapeHtml(l.note || '')}</div>`).join('') || '<div>尚未設定</div>'}
        <h3>4. 歸宅困難與失聯匯合協議</h3>
        <div>・0～1 小時：${escapeHtml(reu.h1 || '各自安全待命並報平安')}</div>
        <div>・1～6 小時：${escapeHtml(reu.h6 || '視交通狀況徒步返家或暫留安全處')}</div>
        <div>・6 小時以上：${escapeHtml(reu.h24 || '前往約定集合點會合')}</div>
        <div>・照顧分工：${escapeHtml(reu.care || '無特別備註')}</div>
      `;
      document.getElementById('plan-print-modal').style.display = 'block';
    }


    // ================= P2-3: 附近防空／避難設施（OSM）＋ 動物夥伴心情與每日 30 秒小任務 =================
    async function loadNearbyShelters() {
      if (!navigator.onLine) { showToast('🟠 查詢公開防空避難設施需要網路連線', 'warn'); return; }
      const center = userPos || (mapInstance ? mapInstance.getCenter() : { lat: 25.0330, lng: 121.5430 });
      showToast('🛡️ 查詢周邊防空／緊急避難設施中...');
      try {
        const query = `[out:json][timeout:10];(node["amenity"="shelter"](around:1500,${center.lat},${center.lng});node["social_facility"="shelter"](around:1500,${center.lat},${center.lng}););out body 15;`;
        const res = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query));
        const data = await res.json();
        const items = data.elements || [];
        if (items.length === 0) {
          showToast('此範圍 OSM 暫無登錄避難設施，建議改查內政部防空避難專區', 'warn');
          return;
        }
        items.forEach(el => {
          const name = (el.tags && (el.tags.name || el.tags.description)) || '緊急避難設施';
          if (markersLayer) {
            L.circleMarker([el.lat, el.lon], { radius: 8, fillColor: '#2A6F97', color: '#fff', weight: 2, fillOpacity: 0.9 })
              .addTo(markersLayer)
              .bindPopup(buildPopupEl([{ tag: 'b', text: `🛡️ ${name}` }], { label: '➕ 存為集合點', onClick: () => prefillLocation(String(name), Number(el.lat), Number(el.lon)) }));
          }
        });
        showToast(`✅ 已於地圖標記周邊 ${items.length} 處公開避難設施`, 'success');
      } catch (e) { showToast('⚠️ 防空避難查詢逾時', 'warn'); }
    }


    const DAILY_QUESTS = [
      '檢查客廳或床邊手電筒是否能正常點亮、電池有無漏液',
      '確認玄關 72h 緊急避難包的拉鍊順暢且無重物壓住',
      '問一位家人：如果現在大停電失聯，我們的 Plan A 集合點在哪裡？',
      '檢查家中飲用水儲備的保存期限，順便輪替喝掉最舊的一瓶',
      '確認手機「災防告警細胞廣播」與緊急聯絡人快捷設定正常',
      '看看家裡高櫃或電視後方有沒有防傾倒固定，順手檢查逃生走道是否淨空'
    ];


    function renderDailyQuest() {
      const today = new Date().toISOString().slice(0, 10);
      const dayIdx = Math.floor(Date.now() / 86400000) % DAILY_QUESTS.length;
      const doneDate = localStorage.getItem('camp_quest_done_date') || '';
      const streak = parseInt(localStorage.getItem('camp_quest_streak') || '0', 10);
      const txtEl = document.getElementById('daily-quest-text');
      const btnEl = document.getElementById('btn-daily-quest');
      const strEl = document.getElementById('quest-streak-badge');
      if (txtEl) txtEl.innerText = DAILY_QUESTS[dayIdx];
      if (strEl) strEl.innerText = `🔥 連勝 ${streak} 天`;
      const qSum = document.getElementById('quest-header-summary');
      if (qSum) qSum.innerText = (doneDate === today) ? `🐾 今日任務已完成 (🔥${streak}天)` : `🐾 今日小任務待打卡 (🔥${streak}天)`;
      if (btnEl) {
        const isDone = doneDate === today;
        btnEl.innerText = isDone ? '🎉 今日已完成' : '✅ 完成打卡';
        btnEl.disabled = isDone;
      }
    }


    function completeDailyQuest() {
      const today = new Date().toISOString().slice(0, 10);
      const doneDate = localStorage.getItem('camp_quest_done_date') || '';
      if (doneDate === today) return;
      const streak = parseInt(localStorage.getItem('camp_quest_streak') || '0', 10) + 1;
      localStorage.setItem('camp_quest_done_date', today);
      localStorage.setItem('camp_quest_streak', String(streak));
      renderDailyQuest();
      showToast(`🐾 動物夥伴好開心！完成今日小任務（連勝 ${streak} 天）`, 'success');
    }


    function getBuddyMoodText(charName, pct) {
      if (!globalData) return '🐾 準備中';
      let expCnt = 0;
      globalData.items.forEach(i => {
        const st = i.status[charName];
        if (st && st.state === 'ready' && getExpStatus(st.exp).expired) expCnt++;
      });
      if (expCnt > 0) return `🍂 提醒：${expCnt} 項過期`;
      if (pct === 100) return '✨ 元氣滿點！';
      if (pct >= 70) return '🏕️ 整備得不錯';
      return '🔥 一起補裝備吧';
    }




    // ================= Arter v2.4: 兩段式物資展開與底部拇指熱區 🆘 應變快捷 =================
    let expandedItems = {};


    function toggleItemExpand(rowIdx) {
      expandedItems[rowIdx] = !expandedItems[rowIdx];
      renderInventory();
    }


    function openEmergencyQuick() {
      switchTab('guide');
      setGuideSubMode('sop');
    }


    function getCharLastUpdatedText(charName) {
      if (!globalData || !globalData.items) return '🕒 尚未盤點';
      let latest = '';
      globalData.items.forEach(item => {
        const st = item.status[charName];
        if (st && st.updatedAt && st.updatedAt > latest) latest = st.updatedAt;
      });
      return latest ? `🕒 更新 ${latest.slice(5, 10)}` : '🕒 待盤點記錄';
    }


  
