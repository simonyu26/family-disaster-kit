    // ================= 年度盤點紀錄（② #15；後端 PR 30 createYearSnapshot） =================
    // snapshotsData：null 代表不知道（舊後端沒回 snapshots），按鈕維持可以按，按了再看後端回什麼
    let snapshotsData = (() => { try { const v = JSON.parse(localStorage.getItem(STORAGE_KEYS.SNAPSHOTS) || 'null'); return Array.isArray(v) ? v : null; } catch (e) { return null; } })();
    let snapshotBusy = false;
    function setSnapshotsData(list) {
      if (!Array.isArray(list)) return;
      snapshotsData = list.filter(x => x && typeof x.sheetName === 'string');
      localStorage.setItem(STORAGE_KEYS.SNAPSHOTS, JSON.stringify(snapshotsData));
    }
    function addSnapshotEntry(entry) {
      const list = (snapshotsData || []).filter(x => x.sheetName !== entry.sheetName);
      list.push(entry);
      setSnapshotsData(list);
    }
    function getTaipeiYear() {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric' }).format(new Date());
    }
    function formatSnapshotTime(iso) {
      const t = Date.parse(iso || '');
      if (isNaN(t)) return '';
      const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t));
      const g = k => (p.find(x => x.type === k) || {}).value || '';
      return `${Number(g('month'))}/${Number(g('day'))} ${g('hour')}:${g('minute')}`;
    }
    // 內容都用 textContent 寫入：分頁名稱與時間可能被人在試算表手動改過（S-01，工程顧問 PR 30）
    function renderSnapshotCard() {
      const host = document.getElementById('snapshot-card-host');
      if (!host) return;
      host.innerHTML = '';
      if (invSubMode !== 'item') return;
      const year = getTaipeiYear();
      const sheetName = `${year} 盤點`;
      const done = (snapshotsData || []).find(x => x.sheetName === sheetName);
      const card = document.createElement('div'); card.className = 'section-card snapshot-card';
      const title = document.createElement('div'); title.className = 'snapshot-title'; title.textContent = '⛺ 年度盤點紀錄';
      const desc = document.createElement('div'); desc.className = 'snapshot-desc';
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-primary snapshot-btn';
      const reason = document.createElement('div'); reason.className = 'snapshot-reason'; reason.id = 'snapshot-reason';
      let why = '';
      if (done) {
        const pill = document.createElement('span'); pill.className = 'snapshot-pill'; pill.textContent = '已留下'; title.appendChild(pill);
        const when = formatSnapshotTime(done.createdAt);
        desc.textContent = `已留下「${done.sheetName}」${when ? `（${when}）` : ''}。在試算表下方的分頁可以找到。`;
        btn.textContent = `已留下 ${year} 年盤點紀錄`;
        btn.disabled = true;
      } else {
        desc.textContent = `盤點完後按一下，把目前的物資清單另存成「${sheetName}」分頁，之後的修改不會改到它。`;
        btn.textContent = snapshotBusy ? '正在留下紀錄…' : `留下 ${year} 年盤點紀錄`;
        if (!getGasUrl()) why = '要連接 Google 試算表，才能留下盤點紀錄。';
        else if (!navigator.onLine) why = '目前沒有網路，連上網路後才能留下盤點紀錄。';
        btn.disabled = !!why || snapshotBusy;
        btn.addEventListener('click', createYearSnapshot);
      }
      card.append(title, desc, btn);
      if (why) { reason.textContent = why; btn.setAttribute('aria-describedby', 'snapshot-reason'); card.appendChild(reason); }
      host.appendChild(card);
    }
    async function createYearSnapshot() {
      if (snapshotBusy) return;
      const year = getTaipeiYear();
      if (!confirm(`要留下 ${year} 年的盤點紀錄嗎？\n\n會把現在的物資清單，原樣存成試算表裡的「${year} 盤點」分頁。之後在 App 裡改物資，不會動到這一份。\n\n一年只能留一份。物資還沒盤點完的話，建議盤點完再按。\n\n按「確定」會留下紀錄；按「取消」什麼都不會發生。`)) return;
      snapshotBusy = true; renderSnapshotCard();
      try {
        const res = await postToGas({ action: 'createYearSnapshot' });
        const name = res.sheetName || `${year} 盤點`;
        addSnapshotEntry({ sheetName: name, createdAt: res.createdAt || '' });
        showToast(`✅ 已留下「${name}」。在試算表最下方的分頁可以找到。`, 'success');
      } catch (err) {
        // 用字：使用者顧問定稿（reviews/yearly-snapshot-user.md）
        const d = err.data || {};
        if (err.code === 'SNAPSHOT_EXISTS') {
          const name = d.sheetName || `${year} 盤點`;
          addSnapshotEntry({ sheetName: name, createdAt: '' });
          showToast(`「${name}」已經存在，這次沒有再建立，原本那一份沒有被改動。如果想重新留一份，請先到試算表，把舊的那一頁改個名字（例如「${name}（舊）」）。`, 'info', { sticky: true });
        } else if (err.code === 'SHEET_NAME_NOT_SET') {
          showToast('還不能留下盤點紀錄：試算表還沒有設定哪一頁是「目前物資」。這需要管理試算表的家人處理，請他設定好之後，再按一次。你的物資資料沒有受到影響。', 'info', { sticky: true });
        } else if (err.code === 'SNAPSHOT_FAILED' && d.leftoverSheet) {
          showToast(`⚠️ 這次沒有留下完整的盤點紀錄，試算表裡多了一頁沒做完的「${d.leftoverSheet}」。請到試算表找到這一頁，把它刪掉（或先改名放著），再按一次。「目前物資」那一頁沒有受影響，請不要動它。如果你不是管理試算表的人，請找管理試算表的家人處理。`, 'warn', { sticky: true });
        } else if (d.authRequired || d.locked || d.pinNotSet) {
          showToast('❌ ' + err.message, 'error'); // 通行碼類沿用後端的白話訊息
        } else {
          showToast('⚠️ 這次沒有留下盤點紀錄，請稍後再按一次。', 'warn');
        }
      } finally {
        snapshotBusy = false; renderSnapshotCard();
      }
    }


    async function confirmDeleteItem() {
      const { item, oldName } = getEditModalItem();
      if (!navigator.onLine) { showToast('🟠 刪除物資需於連線狀態執行', 'warn'); return; }
      if (!item) { closeModal('item-modal'); notifyItemGone(deleteSkipMessage(oldName)); return; }
      if (!confirm(`確定要從全營地永久刪除【${item.name}】嗎？`)) return;
      closeModal('item-modal');
      try {
        showToast('🗑️ 正在永久刪除...');
        const res = await postToGas({ action: 'deleteItem', row: item.row, ...itemRefFields(item) });
        if (res.inventory) globalData = res.inventory; // 重送命中時可能沒附資料，改由背景同步補上
        localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
        renderParty(); renderInventory();
        showToast('✅ 已永久刪除物資', 'success');
      } catch (err) {
        // 失敗時不用回傳的 inventory 覆蓋，一律提示加重新同步（工程顧問）
        if (SYNC_SKIP_CODES.includes(err.code)) { notifyItemGone(deleteSkipMessage(item.name)); return; }
        showToast('❌ 刪除失敗：' + err.message, 'error');
      }
    }


    // 營地分頁：成員管理與隱私設定
    function renderCampTab() {
      document.getElementById('setting-gas-url').value = getGasUrl();
      document.getElementById('setting-gas-pin').value = getGasPin();
      document.getElementById('setting-ui-pin').value = getUiPin();
      document.getElementById('setting-sync-health').checked = isHealthSyncEnabled();
      callOptional('applyGeminiKeyState'); // 工項 69：拍標籤辨識金鑰已設定時的說明（extras.js 沒載入也不影響營地頁）
      renderCalmCard();


      const select = document.getElementById('setting-my-char');
      select.innerHTML = '<option value="">-- 不鎖定（顯示全部）--</option>';
      if (globalData && globalData.characters) {
        globalData.characters.forEach(c => {
          select.innerHTML += `<option value="${escapeHtml(c)}" ${c === myChar ? 'selected' : ''}>${escapeHtml(c)}</option>`;
        });
      }


      const listEl = document.getElementById('members-manage-list');
      listEl.innerHTML = '';
      if (!globalData || !globalData.characters.length) {
        listEl.innerHTML = '<div style="font-size:0.85rem; color:var(--text-muted);">連線載入後即可管理小隊成員</div>';
        return;
      }


      globalData.characters.forEach(name => {
        const vis = getMemberVisual(name);
        const row = document.createElement('div');
        row.className = 'member-row';
        row.innerHTML = `
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="display:inline-flex; align-items:center; gap:4px; font-size:1.25rem;">
              ${renderAvatarHTML(vis.avatar, false)} ${renderAvatarHTML(vis.buddy, false)}
            </span>
            <strong>${escapeHtml(name)}</strong>
            ${vis.memberType === 'light' ? '<span class="badge-pill badge-pack">⚡ 輕量隨身包</span>' : (vis.memberType === 'base' ? '<span class="badge-pill badge-mob">🏠 基地儲備</span>' : '<span class="badge-pill" style="background:#E6F0EC;color:#264A3E;">🎒 標準移動包</span>')}
            ${(vis.firstAidSkill || '').includes('cpr') ? '<span class="badge-pill badge-cpr">💓 會CPR</span>' : ''}${(vis.firstAidSkill || '').includes('bousai') ? '<span class="badge-pill badge-mob">🦺 防災士</span>' : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button class="btn btn-muted" style="padding:4px 9px; font-size:0.78rem;" data-act="edit-member" data-name="${escapeHtml(name)}">✏️ 編輯</button>
            <button class="btn btn-danger" style="padding:4px 9px; font-size:0.78rem;" data-act="del-member" data-name="${escapeHtml(name)}">🗑️ 刪除</button>
          </div>
        `;
        listEl.appendChild(row);
      });
    }


    // 家庭通行碼只能換成新的，不能清空（② #14）：雲端本來就不接受空值，畫面也不再提供清空的選項
    const GAS_PIN_MIN_LENGTH = 6;
 // 和後端 PIN_MIN_LENGTH 相同
    async function saveGasServerPin() {
      const newPin = document.getElementById('setting-gas-pin').value.trim();
      const oldPin = getGasPin();
      if (newPin.length < GAS_PIN_MIN_LENGTH) {
        showToast(`🟠 新的家庭通行碼至少要 ${GAS_PIN_MIN_LENGTH} 碼。家庭通行碼只能換成新的，不能留空。`, 'warn');
        return;
      }
      if (!navigator.onLine || !getGasUrl()) { showToast('🟠 變更雲端通行碼需於連線狀態執行', 'warn'); return; }
      try {
        showToast('🔒 正在更新 GAS 雲端家庭通行碼...');
        await postToGas({ action: 'setFamilyPin', oldPin, newPin });
        localStorage.setItem(STORAGE_KEYS.GAS_PIN, newPin);
        showToast('✅ 已換成新的家庭通行碼。請告訴其他家人，在他們的手機上也改成新的通行碼；家人的手機改好之前，修改送不到雲端。', 'success');
      } catch (e) { showToast('❌ 更新失敗：' + e.message, 'error'); }
    }


    function openMemberModal(editName = '') {
      if (!navigator.onLine) { showToast('🟠 成員管理需於連線狀態執行', 'warn'); return; }
      const isEdit = !!editName;
      document.getElementById('member-modal-title').innerText = isEdit ? `✏️ 編輯成員【${editName}】` : '➕ 新增小隊成員';
      document.getElementById('member-old-name').value = editName;
      document.getElementById('member-name-input').value = editName;
      document.getElementById('member-default-state-group').style.display = isEdit ? 'none' : 'block';
      // 存放地點放在最上面（美術顧問、工程顧問）：舊包維持原值（空白＝還沒選）；新包預設家裡
      const defaultHome = (placesData.find(p => placeTypeOf(p) === 'home') || {}).id || 'home';
      initPlacePicker('pack-place-picker', editName, isEdit ? String((membersMap[editName] && membersMap[editName].place) || '') : defaultHome);


      if (isEdit) {
        const vis = getMemberVisual(editName);
        document.getElementById('member-avatar-input').value = vis.avatar;
        document.getElementById('member-buddy-input').value = vis.buddy;
        document.getElementById('member-type-input').value = vis.memberType || 'main';
        document.getElementById('member-mobility-input').value = vis.mobility || 'self';
        document.getElementById('member-cpr-input').checked = (vis.firstAidSkill || '').includes('cpr');
        if (document.getElementById('member-bousai-input')) document.getElementById('member-bousai-input').checked = (vis.firstAidSkill || '').includes('bousai');
        document.getElementById('member-blood-input').value = vis.blood || '';
        document.getElementById('member-medical-input').value = vis.medical || '';
        document.getElementById('member-rally-input').value = vis.rallyNote || '';
        // 讀不出來的欄位留空讓人重填，並說明原因（工項 80，災防顧問用語）
        const unreadEl = document.getElementById('member-health-unreadable');
        if (unreadEl) { unreadEl.hidden = !(vis.bloodUnreadable || vis.medicalUnreadable || vis.rallyNoteUnreadable); unreadEl.textContent = HEALTH_UNREADABLE_LONG; }
      } else {
        const unreadEl = document.getElementById('member-health-unreadable');
        if (unreadEl) unreadEl.hidden = true;
        document.getElementById('member-avatar-input').value = '🧑';
        document.getElementById('member-buddy-input').value = '🐾';
        document.getElementById('member-type-input').value = 'main';
        document.getElementById('member-mobility-input').value = 'self';
        document.getElementById('member-cpr-input').checked = false;
        if (document.getElementByById && document.getElementById('member-bousai-input')) document.getElementById('member-bousai-input').checked = false;
        document.getElementById('member-blood-input').value = '';
        document.getElementById('member-medical-input').value = '';
        document.getElementById('member-rally-input').value = '';
      }
      syncPhotoPreview('avatar');
      syncPhotoPreview('buddy');
      document.getElementById('member-modal').classList.add('open');
    }


    async function saveMemberModal() {
      const oldName = document.getElementById('member-old-name').value;
      const newName = document.getElementById('member-name-input').value.trim();
      const avatar = document.getElementById('member-avatar-input').value.trim() || '🧑';
      const buddy = document.getElementById('member-buddy-input').value.trim() || '🐾';
      const memberType = document.getElementById('member-type-input').value;
      const mobility = document.getElementById('member-mobility-input').value;
      const skillArr = []; if (document.getElementById('member-cpr-input')?.checked) skillArr.push('cpr'); if (document.getElementById('member-bousai-input')?.checked) skillArr.push('bousai'); const firstAidSkill = skillArr.join(',');
      const blood = document.getElementById('member-blood-input').value.trim();
      const medical = document.getElementById('member-medical-input').value.trim();
      const rallyNote = document.getElementById('member-rally-input').value.trim();
      const defaultState = document.getElementById('member-default-state').value;
      const pickerSt = placePickerState['pack-place-picker'] || {};
      const place = validPlaceValue(pickerSt.value) ? pickerSt.value : undefined;   // 還沒選就不送，後端不收空白
      const placeChanged = place !== undefined && place !== pickerSt.original;
      const placeNote = placeChanged ? `；已改成放在「${(describePlaceValue(place) || {}).name || ''}」` : '';


      if (!newName) { showToast('請輸入成員名稱', 'warn'); return; }
      closeModal('member-modal');


      // 永遠先儲存於本機健康快取；改名時舊名字的資料等雲端改名成功才刪（工項 80，失敗時醫療卡不會變空白）
      const renamed = oldName && oldName !== newName;
      localHealthMap[newName] = { blood, medical, rallyNote };
      if (renamed) localHealthMap[oldName] = { blood, medical, rallyNote };
      localStorage.setItem(STORAGE_KEYS.LOCAL_HEALTH, JSON.stringify(localHealthMap));


      // 使用者勾選同步健康資料時，才把編碼後的內容送往試算表（編碼不是加密，見 encryptField 註解）
      // 沒勾同步時完全不帶這些欄位：後端沒帶就不動，不會把家人存在雲端的資料清空（工項 80，工程顧問）。
      // 緊急聯絡欄這個畫面沒有，也一律不帶。
      const syncHealth = isHealthSyncEnabled();
      const healthFields = syncHealth ? { blood: encryptField(blood), medical: encryptField(medical), rallyNote: encryptField(rallyNote) } : {};


      try {
        if (oldName) {
          showToast('📡 正在更新成員資料...');
          const res = await postToGas({ action: 'updateMember', oldName, newName, avatar, buddy, ...healthFields, memberType, mobility, firstAidSkill, place });
          if (renamed) { delete localHealthMap[oldName]; localStorage.setItem(STORAGE_KEYS.LOCAL_HEALTH, JSON.stringify(localHealthMap)); }
          if (res.inventory) globalData = res.inventory;
          membersMap = res.members || membersMap;
          if (myChar === oldName) { myChar = newName; localStorage.setItem(STORAGE_KEYS.MY_CHAR, myChar); }
          if (currentChar === oldName) currentChar = newName;
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap));
          renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
          showToast((syncHealth ? '✅ 已更新成員資料（健康資料已同步到試算表）' : '✅ 已更新成員資料（健康資料只存在這支手機）') + placeNote, 'success');
        } else {
          showToast('📡 正在新增成員與試算表欄位...');
          const res = await postToGas({ action: 'addMember', name: newName, avatar, buddy, defaultState, ...healthFields, memberType, mobility, firstAidSkill, place });
          if (res.inventory) globalData = res.inventory; // 重送命中時可能沒附資料，改由背景同步補上
          membersMap = res.members || membersMap;
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap));
          renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
          showToast('✅ 已新增成員：' + newName, 'success');
        }
      } catch (err) { showToast('❌ 操作失敗：' + err.message, 'error'); }
    }


    async function deleteMember(name) {
      if (!navigator.onLine) { showToast('🟠 移除成員需於連線狀態執行', 'warn'); return; }
      if (!confirm(`確定要移除成員【${name}】嗎？\n試算表中該成員的整欄物資紀錄也會一併刪除。`)) return;
      try {
        showToast('🗑️ 正在移除成員...');
        const res = await postToGas({ action: 'deleteMember', name });
        if (res.inventory) globalData = res.inventory; // 重送命中時可能沒附資料，改由背景同步補上
        membersMap = res.members || membersMap;
        localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
        localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap));
        if (myChar === name) { myChar = ''; localStorage.removeItem(STORAGE_KEYS.MY_CHAR); }
        if (currentChar === name) currentChar = globalData.characters[0] || '';
        renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
        showToast('✅ 已移除成員：' + name, 'success');
      } catch (err) { showToast('❌ 移除失敗：' + err.message, 'error'); }
    }


    // 只接受 Google Apps Script 網頁應用程式網址，避免同步到其他網站
    // 一般帳號：https://script.google.com/macros/s/ID/exec
    // 公司或學校（Workspace）帳號：https://script.google.com/a/macros/網域/s/ID/exec（② #14：原本誤寫成 /a/網域/macros/s/）
    const GAS_URL_PATTERN = /^https:\/\/script\.google\.com\/(a\/macros\/[^\/?#]+\/|macros\/)s\/[A-Za-z0-9_-]+\/(exec|dev)$/;

    function saveSettings() {
      const url = document.getElementById('setting-gas-url').value.trim();
      if (url && !GAS_URL_PATTERN.test(url)) {
        showToast('🟠 雲端網址格式不正確。請貼上 GAS「部署」後取得的網址，開頭是 https://script.google.com/macros/s/（公司或學校帳號是 https://script.google.com/a/macros/網域/s/），結尾是 /exec', 'warn');
        return;
      }
      const gasPin = document.getElementById('setting-gas-pin').value.trim();
      const uiPin = document.getElementById('setting-ui-pin').value.trim();
      const syncHealth = document.getElementById('setting-sync-health').checked;
      const selectedChar = document.getElementById('setting-my-char').value;
      if (url) localStorage.setItem(STORAGE_KEYS.GAS_URL, url);
      if (gasPin) localStorage.setItem(STORAGE_KEYS.GAS_PIN, gasPin); else localStorage.removeItem(STORAGE_KEYS.GAS_PIN);
      if (uiPin) localStorage.setItem(STORAGE_KEYS.UI_PIN, uiPin); else localStorage.removeItem(STORAGE_KEYS.UI_PIN);
      localStorage.setItem(STORAGE_KEYS.SYNC_HEALTH, syncHealth ? '1' : '0');
      myChar = selectedChar;
      localStorage.setItem(STORAGE_KEYS.MY_CHAR, myChar);
      if (myChar) currentChar = myChar;
      callOptional('applyGeminiKeyState'); // 換了雲端網址，「已設定」紀錄跟著網址走
      updateOtherCharBanner(); renderParty(); renderInventory(); renderPlanTab(); syncWithServer(true);
    }


    function openPrintModal() {
      if (!globalData) return;
      const filterBox = document.getElementById('filter-partners');
      filterBox.innerHTML = '';
      globalData.characters.forEach(char => {
        filterBox.innerHTML += `<label class="filter-checkbox"><input type="checkbox" checked value="${escapeHtml(char)}" onchange="filterPrintItems()"> ${escapeHtml(char)}</label>`;
      });
      document.getElementById('print-modal').style.display = 'block';
      filterPrintItems();
    }


    function filterPrintItems() {
      const content = document.getElementById('print-content');
      content.innerHTML = '';
      const searchKey = document.getElementById('search-bar').value.toLowerCase().trim();
      const checkedPartners = Array.from(document.querySelectorAll('#filter-partners input:checked')).map(el => el.value);
      const missingItemsByCategory = {};


      renderDailyQuest();
      renderSustainDashboard();
      globalData.items.forEach(item => {
        if (invLayerFilter !== 'all' && classifyItemLayer(item) !== invLayerFilter) return;
        if (searchKey && !item.name.toLowerCase().includes(searchKey)) return;
        const missingFor = [], expFor = [];
        globalData.characters.forEach(char => {
          if (!checkedPartners.includes(char)) return;
          const st = item.status[char];
          if (!st) return;
          const qtyText = st.qty ? ` (數量：${st.qty})` : '';
          if (st.state === 'missing') missingFor.push(`${char}${qtyText}`);
          else if (st.state === 'ready' && getExpStatus(st.exp).expired) missingFor.push(`${char}${qtyText}已失效☢️`);
          else if (st.state === 'ready' && getExpStatus(st.exp).warn) expFor.push(`${char}${qtyText}⚠️快到期`);
        });
        const needBuy = missingFor.concat(expFor);
        if (needBuy.length > 0) {
          if (!missingItemsByCategory[item.category]) missingItemsByCategory[item.category] = [];
          missingItemsByCategory[item.category].push(`
            <div class="print-item">
              <div style="font-weight:bold;">📦 ${escapeHtml(item.name)}</div>
              <div style="font-size:0.85rem; color:#444; margin-top:2px;">對象：${escapeHtml(needBuy.join('、'))}</div>
            </div>
          `);
        }
      });


      if (Object.keys(missingItemsByCategory).length === 0) {
        content.innerHTML = '<p style="font-weight:bold; color:var(--primary); padding:20px 0;">🎉 所有選取夥伴的裝備都已就緒！目前無須採買。</p>';
      } else {
        for (let cat in missingItemsByCategory) {
          content.innerHTML += `<div class="print-cat">${getCategoryIcon(cat)}${escapeHtml(cat)}</div>`;
          content.innerHTML += missingItemsByCategory[cat].join('');
        }
      }
    }
    function closePrintModal() { document.getElementById('print-modal').style.display = 'none'; }
