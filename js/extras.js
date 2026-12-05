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


    async function saveGeminiApiKey() {
      if (!navigator.onLine || !getGasUrl()) { showToast('🟠 請於連線狀態儲存金鑰', 'warn'); return; }
      const apiKey = document.getElementById('setting-gemini-key').value.trim();
      if (!apiKey) { showToast('請輸入 Gemini API Key', 'warn'); return; }
      try {
        await postToGas({ action: 'setGeminiKey', apiKey });
        document.getElementById('setting-gemini-key').value = '';
        showToast('✅ 已將 Gemini API Key 安全存入 GAS 後端！', 'success');
      } catch (e) {
        showToast('❌ 儲存失敗：' + e.message, 'error');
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


    const QR_FALLBACK_MSG = '⚠️ QR 碼做不出來，平安卡的內容都在下面的文字裡（往下捲可看到聯絡人和集合點）。需要時，把手機交給救護人員或幫忙的人直接看；也可以先截圖存起來，沒網路也看得到。';
    // QR 碼要「掃得出來」（工程顧問）：版本最多 30（137 格），顯示至少 280px、每格至少 2px，四周留白 4 格
    const QR_MAX_MODULES = 137;
    const QR_QUIET = 4;
    const QR_MIN_PX = 280;
    const QR_TITLE = '[森林露營小隊・家庭平安卡]';

    function familyQrParts() {
      const mainChars = (globalData && globalData.characters) ? globalData.characters.filter(n => getMemberVisual(n).memberType !== 'pack') : [];
      const members = mainChars.map(n => {
        const m = getMemberVisual(n);
        return { name: n, blood: m.blood || '血型未填', medical: m.medical || '過敏未填' }; // 沒填不等於沒有過敏（D-01，災防顧問）
      });
      const contacts = (contactsData || []).slice(0, 3).map(c => `${c.name}(${c.relation}):${c.phone}`);
      const rally = (locationsData || []).slice(0, 2).map(l => `${locTypeLabel(l.type)}:${l.name}`);
      return { members, contacts, rally };
    }

    function composeFamilyQrText(parts, note) {
      const lines = [];
      if (note) lines.push(note); // 「內容過長，未完整」放第一行（D-01，災防顧問）
      lines.push(QR_TITLE);
      parts.members.forEach(m => lines.push(`${m.name}(${m.blood}):${m.medical}`)); // 醫療文字一律完整，不縮短（D-01）
      lines.push('[聯絡人]', ...(parts.contacts.length ? parts.contacts : ['未設定']));
      lines.push('[集合點]', ...(parts.rally.length ? parts.rally : ['未設定']));
      return lines.join('\n');
    }

    // 產生 QR；裝不下（超過版本 30）回傳 null
    function makeFamilyQr(text) {
      if (typeof qrcode === 'undefined') return null;
      qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']; // 中文以 UTF-8 編碼
      try {
        const qr = qrcode(0, 'M'); // 0：依內容自動選版本
        qr.addData(text, 'Byte');
        qr.make();
        return qr.getModuleCount() <= QR_MAX_MODULES ? qr : null;
      } catch (e) {
        return null;
      }
    }

    // 能不截就不截；一定要截時以一筆為單位拿掉，順序：集合點 → 其餘聯絡人 → 第 1 位聯絡人（災防顧問）
    // 成員與醫療文字一律完整：醫療文字常有否定句或但書，截了可能變成錯誤的「安全」。還是放不下就不畫 QR，只給完整文字（D-01）
    function fitFamilyQr(parts) {
      let qr = makeFamilyQr(composeFamilyQrText(parts));
      if (qr) return { qr, text: composeFamilyQrText(parts), dropped: null };
      const p = { members: parts.members, contacts: parts.contacts.slice(), rally: parts.rally.slice() };
      const dropped = { rally: 0, contacts: 0 };
      const noteOf = () => {
        const bits = [];
        if (dropped.rally) bits.push(`集合點 ${dropped.rally} 筆`);
        if (dropped.contacts) bits.push(`聯絡人 ${dropped.contacts} 筆`);
        return '[內容過長，未完整：已拿掉' + bits.join('、') + ']';
      };
      const attempt = () => { const t = composeFamilyQrText(p, noteOf()); const q = makeFamilyQr(t); return q ? { qr: q, text: t, dropped } : null; };
      while (p.rally.length) { p.rally.pop(); dropped.rally++; const r = attempt(); if (r) return r; }
      while (p.contacts.length > 1) { p.contacts.pop(); dropped.contacts++; const r = attempt(); if (r) return r; }
      if (p.contacts.length) { p.contacts.pop(); dropped.contacts++; const r = attempt(); if (r) return r; }
      return null;
    }

    // 自己畫：每格邊界取整數像素，避免縮放模糊；顯示寬度 280px 起，格子不小於 2px
    function drawFamilyQr(qr) {
      const count = qr.getModuleCount();
      const cells = count + QR_QUIET * 2;
      const cssSize = Math.max(QR_MIN_PX, cells * 2);
      const canvas = document.createElement('canvas');
      canvas.className = 'qr-canvas';
      canvas.width = canvas.height = cssSize; // 高解析度螢幕由 CSS image-rendering 保持銳利
      const ctx = canvas.getContext('2d');
      const css = getComputedStyle(document.documentElement);
      // QR 碼要純黑白才掃得到，借用緊急模式的純黑、純白色票（ART_DESIGN_SPEC）
      ctx.fillStyle = css.getPropertyValue('--em-text').trim() || '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = css.getPropertyValue('--em-bg').trim() || '#000000';
      const unit = canvas.width / cells;
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (!qr.isDark(r, c)) continue;
          const x0 = Math.round((c + QR_QUIET) * unit), x1 = Math.round((c + QR_QUIET + 1) * unit);
          const y0 = Math.round((r + QR_QUIET) * unit), y1 = Math.round((r + QR_QUIET + 1) * unit);
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
      return canvas;
    }

    function openFamilyQrModal() {
      const parts = familyQrParts();
      const fullText = composeFamilyQrText(parts);
      const box = document.getElementById('qr-modal-box');
      const prev = document.getElementById('qr-text-preview');
      if (prev) prev.textContent = fullText; // 畫面上永遠是完整內容
      let drawn = false;
      if (box) {
        box.innerHTML = '';
        try {
          const fit = fitFamilyQr(parts);
          if (fit) {
            if (fit.dropped) {
              const warn = document.createElement('div');
              warn.className = 'qr-fallback-msg';
              const d = fit.dropped, lost = [];
              if (d.rally) lost.push(`集合點 ${d.rally} 筆`);
              if (d.contacts) lost.push(`聯絡人 ${d.contacts} 筆`);
              warn.textContent = `⚠️ 內容太多，QR 碼裡只放了一部分：少了${lost.join('、')}。完整內容請看下面的文字。`; // 使用者顧問定稿
              box.appendChild(warn);
            }
            box.appendChild(drawFamilyQr(fit.qr));
            drawn = true;
          }
        } catch (e) {
          drawn = false;
        }
        if (!drawn) {
          box.innerHTML = ''; // 清掉畫到一半的畫布
          const msg = document.createElement('div');
          msg.className = 'qr-fallback-msg';
          msg.textContent = QR_FALLBACK_MSG;
          box.appendChild(msg);
        }
      }
      document.getElementById('qr-modal').classList.toggle('qr-failed', !drawn);
      document.getElementById('qr-modal').classList.toggle('qr-partial', drawn && !!(box && box.querySelector('.qr-fallback-msg')));
      document.getElementById('qr-modal').classList.add('open');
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






    // ================= v2.7: 專有名詞白話文 ? 說明與物資更新時間戳記 =================
    const TERM_HELP_DICT = {
      march: {
        title: '🩸 什麼是 MARCH 創傷優先原則？',
        body: '國際戰術與災難救援的第一線急救順序：<strong>M（Massive Hemorrhage 大出血控制）</strong>排在第一位，比呼吸道與心肺復甦更急！地震或倒塌現場傷患往往死於動脈大失血，先止血才能保命。'
      },
      tq: {
        title: '⏱️ 為什麼止血帶要記錄時間（2 小時）？',
        body: '當四肢發生噴濺狀動脈大出血、直接加壓止不住時使用止血帶。止血帶綁超過 <strong>2 小時</strong>，肢體受傷的風險會升高，因此務必記下綁紮起始時刻交給 119 救護人員。超過 2 小時請盡快送醫；沒受過訓練的人不要自己鬆開。<br><br>出處：TCCC 止血帶指引（J Spec Oper Med, 2015）、Holcomb 等（J Trauma Acute Care Surg, 2023）、Mayo Clinic〈嚴重出血：急救〉、洛杉磯市消防局〈Tourniquet〉。災防顧問審閱日期：2026-11-21。'
      },
      wash: {
        title: '🧼 什麼是 WASH（水、衛生與環境清潔）？',
        body: '聯合國與人道救援標準中的核心指標（Water, Sanitation & Hygiene）。大型停水災難第 3 天起，馬桶無法沖水與無法洗手引發的腸胃炎或感染常比地震本身更棘手，因此生活用水與馬桶凝固劑須與飲用水嚴格分開計算。'
      },
      shelter: {
        title: '🧭 什麼是「在宅垂直避難」與「建物快篩」？',
        body: '借鏡日本內閣府指引：避難是「避開危險」，不一定要離開家。若大樓耐震良好且未出現柱牆 45 度 X 型裂縫或門框變形，在宅留守往往比去擁擠的避難所更安全；淹水時則往 3 樓以上高處移動。'
      },
      barrel: {
        title: '🔥 什麼是「木桶短板天數」與「滾動式輪替」？',
        body: '<strong>木桶短板</strong>：就算糧食夠吃 10 天，但飲水只夠 2 天，實際能撐的天數就是 2 天（取最短的生存項目）。<br><strong>滾動式輪替（Rolling Stock）</strong>：平時就把快到期的儲備水糧吃掉喝掉、再補進新品，讓防災物資永遠保持在效期內且不浪費。'
      }
    };


    function showTermHelp(key) {
      const info = TERM_HELP_DICT[key];
      if (!info) return;
      document.getElementById('term-help-title').innerHTML = info.title;
      document.getElementById('term-help-body').innerHTML = info.body;
      document.getElementById('term-help-modal').classList.add('open');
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


  
