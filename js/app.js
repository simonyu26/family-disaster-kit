    // js/app.js（v3.0 拆檔 PR D）：原本在 js/core.js 裡的平時功能（同步、物資清單、時間軸、平時的開頁流程等），原封不動搬到這裡。
    // 緊急模式不靠這個檔：這個檔沒載入或出錯，緊急模式照樣能用（CI 冒煙測試「擋掉／出錯 js/app.js」）。



    window.addEventListener('online', () => {
      updateNetworkUI();
      renderSnapshotCard();
      showToast('🌐 網路已恢復，自動同步暫存資料...', 'success');
      flushOfflineQueue();
    });
    window.addEventListener('offline', () => {
      updateNetworkUI();
      renderSnapshotCard();
      showToast('🟠 目前處於離線模式，變更將暫存於本機', 'warn');
    });

    // 平時的開頁流程。緊急模式的部分（套用緊急模式畫面、讀快取資料、結束鍵、切到緊急頁）在 js/emergency.js，會先跑（v3.0 PR D）
    window.onload = () => {
      initEmojiPickers();
      updateGuideNudgeBar();
      // S-05：網址參數不得改變同步目的地。舊版 ?api= 連結一律忽略，只清掉網址列，不寫入設定。
      const params = new URLSearchParams(window.location.search);
      if (params.has('api')) {
        window.history.replaceState({}, document.title, window.location.pathname);
        showToast('🔒 為保護家庭資料，連結不會自動更改雲端網址。如需連接，請到「營地」系統設定手動貼上', 'warn');
      }


      updateNetworkUI();
      updatePendingBadge();
      updateLastSyncText();


      const cachedAlerts = localStorage.getItem(STORAGE_KEYS.ALERTS);
      if (cachedAlerts) {
        alertsCache = JSON.parse(cachedAlerts);
      }
      loadAlertsMeta();
      restoreAlertCity();
      renderAlertViews();
      // 每分鐘重算一次示警狀態（只重算、不重抓），資料超過 15 分鐘就不再顯示 ✅（D-02）
      setInterval(renderAlertViews, 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (navigator.onLine) fetchNcdrAlerts(false); else renderAlertViews();
      });


      if (globalData) { // 快取資料已由 js/emergency.js 的 loadCachedFamilyData() 讀進來
        selectInitialCharacter();
        renderParty();
        renderInventory();
        renderCampTab();
      }


      initDataKeep();
      loadPlacePhotosFromDb();
      if (!getGasUrl()) {
        // 緊急模式優先：沒設雲端也要留在緊急頁（D-05），不跳到營地、不提示設定（緊急頁由 js/emergency.js 切過去）
        if (!isEmergencyMode) {
          switchTab('camp');
          // 只在第一次開啟時跳；示警區的「尚未連接雲端」狀態照常每次顯示（D-02）
          let noticed = false;
          try { noticed = localStorage.getItem(STORAGE_KEYS.LOCAL_NOTICE) === '1'; } catch (e) {}
          if (!noticed) {
            showToast('還沒連接雲端，資料只存在這支手機。想和家人同步，請在「營地」設定雲端網址。', 'warn');
            try { localStorage.setItem(STORAGE_KEYS.LOCAL_NOTICE, '1'); } catch (e) {}
          }
        }
      } else {
        if (navigator.onLine) {
          syncWithServer(false);
          fetchNcdrAlerts(false);
        }
      }
    };


    function initEmojiPickers() {
      const avBox = document.getElementById('avatar-emoji-picker');
      const bdBox = document.getElementById('buddy-emoji-picker');
      // 固定字串（內建 emoji 清單）
      avBox.innerHTML = AVATAR_EMOJIS.map(e => `<button type="button" class="emoji-opt" onclick="pickEmoji('avatar','${e}')">${e}</button>`).join('');
      bdBox.innerHTML = BUDDY_EMOJIS.map(e => `<button type="button" class="emoji-opt" onclick="pickEmoji('buddy','${e}')">${e}</button>`).join('');
    }


    function pickEmoji(target, emoji) {
      const input = document.getElementById(target === 'avatar' ? 'member-avatar-input' : 'member-buddy-input');
      input.value = emoji;
      syncPhotoPreview(target);
    }


    function syncPhotoPreview(target) {
      const val = document.getElementById(target === 'avatar' ? 'member-avatar-input' : 'member-buddy-input').value.trim();
      const img = document.getElementById(target === 'avatar' ? 'preview-avatar-img' : 'preview-buddy-img');
      if (val.startsWith('data:image/')) { img.src = val; img.style.display = 'inline-block'; }
      else { img.style.display = 'none'; }
    }


    function handlePhotoUpload(event, target) {
      const file = event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const size = 128;
          const canvas = document.createElement('canvas');
          canvas.width = size; canvas.height = size;
          const ctx = canvas.getContext('2d');
          const minSide = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - minSide) / 2, (img.height - minSide) / 2, minSide, minSide, 0, 0, size, size);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          document.getElementById(target === 'avatar' ? 'member-avatar-input' : 'member-buddy-input').value = dataUrl;
          syncPhotoPreview(target);
          showToast('✅ 照片已壓縮就緒，記得按儲存！', 'success');
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }


    function updateNetworkUI() {
      const el = document.getElementById('net-status');
      if (navigator.onLine) { el.className = 'status-badge online'; el.innerText = '🟢 已連線'; }
      else { el.className = 'status-badge offline'; el.innerText = '🟠 離線模式'; }
    }


    function updatePendingBadge() {
      const badge = document.getElementById('pending-badge');
      if (offlineQueue.length > 0) {
        badge.style.display = 'inline-block';
        badge.innerText = `待同步 ${offlineQueue.length} 筆`;
      } else { badge.style.display = 'none'; }
    }


    function updateLastSyncText() {
      const ts = localStorage.getItem(STORAGE_KEYS.LAST_SYNC);
      const el = document.getElementById('last-sync-text');
      if (!ts) { el.innerText = '尚未同步'; return; }
      const d = new Date(ts);
      el.innerText = `同步於 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }


    async function syncWithServer(manual = false) {
      if (isEmergencyMode) return; // 緊急模式不同步，避免通行碼視窗蓋住緊急頁；結束應變後再同步
      const url = getGasUrl();
      if (!url) { switchTab('camp'); return; }
      if (!navigator.onLine) { if (manual) showToast('🟠 目前無網路，無法連線至試算表', 'warn'); return; }
      // 通行碼被拒絕過：自動同步先停，等使用者自己按「同步」或換通行碼（工程顧問）
      if (!manual && isPinRejected()) return;
      if (manual) clearPinRejected();
      if (offlineQueue.length > 0) await flushOfflineQueue(manual);


      try {
        if (manual) showToast('🔄 正在從營地同步最新進度...');
        const json = await readFromGas('getAll');
        if (json.authRequired) {
          markPinRejected();
          const inputPin = prompt('🔒 此家庭試算表已啟用通行碼保護，請輸入家庭通行碼：');
          if (inputPin !== null) {
            localStorage.setItem(STORAGE_KEYS.GAS_PIN, inputPin.trim());
            return syncWithServer(manual);
          }
          throw new Error(json.error || '需要家庭通行碼');
        }
        if (!json.ok) throw new Error(json.error || '回傳格式錯誤');
        clearPinRejected();


        globalData = json.inventory;
        overlayPendingQueue(); // 補傳還沒成功的修改疊回畫面，不會看起來像不見了（體檢 B9）
        setSnapshotsData(json.snapshots);
        membersMap = json.members || {};
        locationsData = json.locations || [];
        contactsData = json.contacts || [];
        setPlacesData(json.places);


        localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
        localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap));
        localStorage.setItem(STORAGE_KEYS.LOCATIONS, JSON.stringify(locationsData));
        localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData));
        localStorage.setItem(STORAGE_KEYS.LAST_SYNC, json.serverTime || new Date().toISOString());
        ensurePersist();


        selectInitialCharacter();
        updateLastSyncText();
        renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
        if (currentTab === 'map') renderMapLocations();
        refreshSharedPlacePhotos();
        if (manual) showToast('✅ 已同步至最新狀態', 'success');
      } catch (err) {
        if (manual) showToast('❌ 同步失敗：' + err.message, 'error');
      }
    }


    // 雲端讀回來的資料蓋掉本機後，把佇列裡還沒送到的物資修改疊回去（體檢 B9）。佇列本身不動，之後照常補傳。
    // 只疊佇列裡真的有帶的欄位；沒有物資 ID 時用列號＋品名核對，品名對不上就不疊（寧可不顯示也不疊錯列，工程顧問）。
    const QUEUE_FIELD_MAP = { state: 'state', expDate: 'exp', qty: 'qty', textNote: 'note', spec: 'spec' };
    function overlayPendingQueue() {
      if (!globalData || !Array.isArray(globalData.items) || !offlineQueue.length) return;
      offlineQueue.forEach(q => {
        if (q.action === 'updateItem') {
          const it = q.itemId ? globalData.items.find(i => i.id === q.itemId) : globalData.items.find(i => i.row === q.row && i.name === q.itemName);
          if (!it || !it.status || !it.status[q.charName]) return;
          const st = it.status[q.charName];
          Object.keys(QUEUE_FIELD_MAP).forEach(k => { if (q[k] !== undefined) st[QUEUE_FIELD_MAP[k]] = q[k]; });
        } else if (q.action === 'addItem') {
          if (globalData.items.some(i => i.name === q.itemName && i.category === q.category)) return; // 雲端已經有了
          const statusObj = {};
          (globalData.characters || []).forEach(c => {
            statusObj[c] = { state: (q.requiredChars || []).includes(c) ? 'missing' : 'na', exp: '', qty: '', note: '' };
          });
          globalData.items.push({ row: Date.now() + Math.random(), category: q.category, name: q.itemName, status: statusObj });
        }
      });
    }


    // 呼叫 GAS 的逾時（D-06，工程顧問）
    // 讀取：6 秒中止，改用本機資料。寫入：不中止（GAS 可能已經在寫，中止後重送會重複新增），只顯示白話狀態。
    const GAS_READ_TIMEOUT_MS = 6000;
    const GAS_WRITE_SLOW_MS = 6000;
    const GAS_WRITE_UNSURE_MS = 30000;
    const GAS_READ_TIMEOUT_MSG = '雲端回應太慢，先用這支手機上的資料。請稍後再按「同步」。';
    const GAS_WRITE_SLOW_MSG = '⏳ 雲端還在處理，請稍等，不用重按。';
    // 不寫「資料還在這支手機上」：頁面若在等待中被關掉，這筆不會進離線佇列，下次同步可能被雲端資料蓋掉（D-01）
    const GAS_WRITE_UNSURE_MSG = '⚠️ 雲端很久沒有回應，不確定剛才的資料有沒有存到。請稍後按「同步」，確認雲端有沒有收到；沒有的話請再改一次。';

    async function fetchGasWithTimeout(input, init) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), GAS_READ_TIMEOUT_MS);
      try {
        return await fetch(input, Object.assign({}, init || {}, { signal: controller.signal }));
      } catch (e) {
        if (e && e.name === 'AbortError') {
          const err = new Error(GAS_READ_TIMEOUT_MSG);
          err.code = 'TIMEOUT';
          throw err;
        }
        throw e;
      } finally {
        clearTimeout(timer);
      }
    }

    // 讀取家庭資料改用 POST，通行碼放在本文、不放網址（② #23，S-04）。
    // 不沿用 postToGas：讀取時 authRequired／locked 也是 ok:false，要原樣交回給呼叫端判斷（工程顧問）
    // extra：讀取要帶的參數（例如 getPlacePhoto 的 placeId），不會蓋掉 action 和 pin
    async function readFromGas(action, extra) {
      const url = getGasUrl();
      if (!url) throw new Error('尚未設定 GAS API 網址');
      const res = await fetchGasWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({}, extra || {}, { action: action, pin: getGasPin() }))
      });
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch (e) {
        // 不顯示英文的解析錯誤原文（U-03）
        throw new Error('雲端傳回的資料不正確。請稍後再試。一直失敗的話，請管理試算表的家人，到「營地」確認雲端網址有沒有貼對。');
      }
    }

    // 重送防重複（後端 v1.7）：每個寫入帶一個請求編號 reqId。
    // 同一個動作重送（轉入離線佇列再補傳）沿用同一個編號，後端認得就不會再寫一次。
    // batchSync 由裡面每一筆各自帶編號；辨識標籤不寫入；改通行碼另外處理，都不帶。
    const NO_REQ_ID_ACTIONS = ['batchSync', 'recognizeLabel', 'setFamilyPin'];
    function newReqId() {
      try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* 改用下面的方式 */ }
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    }
    // 直接寫回呼叫端的 payload：送失敗轉入離線佇列時，佇列裡是同一個物件、同一個編號
    function ensureReqId(payload) {
      if (payload && !payload.reqId && !NO_REQ_ID_ACTIONS.includes(payload.action)) payload.reqId = newReqId();
      return payload;
    }

    // 通行碼被雲端拒絕（工程顧問）：記下「這組通行碼不對」，在換通行碼或使用者自己按「同步」之前，
    // 不再自動送出，避免每次開 App 自動補傳＋讀取都算猜錯，累積到上限把全家鎖住。
    // 只存通行碼的簡短指紋，不另存一份通行碼本身。
    const PIN_REJECTED_KEY = 'camp_gas_pin_rejected';
    const PIN_WRONG_WRITE_MSG = '⚠️ 家庭通行碼不對，這次的修改先存在這支手機。可能是家人換過通行碼了。請向家人問新的通行碼，到「營地」改好，再按「同步」，就會送出。';
    const PIN_REJECTED_ERR = '家庭通行碼不對，請到「營地」更新通行碼後，再按「同步」。';
    function pinFingerprint(pin) {
      let h = 5381;
      for (let i = 0; i < pin.length; i++) h = ((h * 33) ^ pin.charCodeAt(i)) >>> 0;
      return pin.length + ':' + h.toString(36);
    }
    function markPinRejected() { try { localStorage.setItem(PIN_REJECTED_KEY, pinFingerprint(getGasPin())); } catch (e) { /* 存不了就照舊 */ } }
    function clearPinRejected() { try { localStorage.removeItem(PIN_REJECTED_KEY); } catch (e) { /* 同上 */ } }
    function isPinRejected() {
      try { const v = localStorage.getItem(PIN_REJECTED_KEY); return v !== null && v === pinFingerprint(getGasPin()); } catch (e) { return false; }
    }
    function isAuthFailure(json) { return !!(json && (json.authRequired || json.locked || json.pinNotSet)); }
    // 寫入失敗的提示：通行碼類照實說，不說成「連線不穩」（U-03）；其他錯誤沿用原本的提示
    function authFailMessage(err) {
      const d = (err && err.data) || {};
      if (d.locked || d.pinNotSet) return '⚠️ ' + err.message + '。這次的修改先存在這支手機，等雲端可以用了，按「同步」才會送出。';
      return PIN_WRONG_WRITE_MSG;
    }
    function writeFailToast(err, fallbackMsg) {
      if (err && err.code === 'AUTH') {
        showToast(authFailMessage(err), 'warn', { sticky: true });
        return;
      }
      if (fallbackMsg) showToast(fallbackMsg, 'warn');
    }

    // opts.quietSlow：不跳「比較慢／不確定有沒有存到」，由呼叫的人自己計時（離線補傳一輪各最多一次，工程顧問）
    async function postToGas(payload, opts = {}) {
      const url = getGasUrl();
      if (!url) throw new Error('尚未設定 GAS API 網址');
      // 這組通行碼已被拒絕：不送出，直接當作通行碼錯誤（改通行碼本身除外）
      if (payload.action !== 'setFamilyPin' && isPinRejected()) {
        const err = new Error(PIN_REJECTED_ERR);
        err.code = 'AUTH';
        err.data = { ok: false, authRequired: true, notSent: true };
        throw err;
      }
      ensureReqId(payload);
      const finalPayload = Object.assign({}, payload, { pin: getGasPin() });
      // 寫入不中止，只在久等時告訴使用者狀態（D-06）
      let unsureShown = false;
      const slowTimer = opts.quietSlow ? null : setTimeout(() => showToast(GAS_WRITE_SLOW_MSG), GAS_WRITE_SLOW_MS);
      const unsureTimer = opts.quietSlow ? null : setTimeout(() => { unsureShown = true; showToast(GAS_WRITE_UNSURE_MSG, 'warn', { sticky: true }); }, GAS_WRITE_UNSURE_MS);
      let res;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(finalPayload)
        });
      } finally {
        clearTimeout(slowTimer);
        clearTimeout(unsureTimer);
        // 最後有回應了，就收起「不確定有沒有存到」
        if (unsureShown) document.querySelectorAll('#toast-container .toast-sticky').forEach(t => { if (t.textContent.startsWith(GAS_WRITE_UNSURE_MSG)) t.remove(); });
      }
      const json = await res.json();
      if (!json.ok) {
        const err = new Error(json.error || '寫入失敗');
        err.code = isAuthFailure(json) ? 'AUTH' : (json.code || '');
        err.data = json;
        if (json.authRequired) markPinRejected();
        throw err;
      }
      clearPinRejected();
      // 重送命中（後端 v1.7）：這次沒有寫入，回應也不附資料，在背景同步一次，讓畫面對齊雲端
      if (json.duplicate || json.needSync) setTimeout(() => syncWithServer(false), 0);
      return json;
    }

    const ADD_ITEM_QUEUED_MSG = '🟠 連線不穩，已存在這支手機，連線後會補傳';
    const ADD_ITEM_REJECTED_MSG = '❌ 沒有新增成功，剛填的內容還在，請確認後再按一次儲存。';
    // 後端 addItem 本身不回 code；舊版後端不認得這個動作時回 UNKNOWN_ACTION，重送也不會成功（工程顧問 2026-12-25 核對 gas/Code.gs）
    const ADD_ITEM_NO_RETRY_CODES = ['UNKNOWN_ACTION'];
    // 後端確定不會寫入的物資更新（重送也一樣），不放進離線佇列（② #31，後端 PR 13）
    // ITEM_NOT_FOUND、ITEM_MOVED：物資穩定 ID（② #26，後端 PR 28）
    const SYNC_SKIP_CODES = ['INVALID_ROW', 'UNKNOWN_MEMBER', 'ITEM_NOT_FOUND', 'ITEM_MOVED'];
    const ITEM_CHANGED_TEXT = '這項物資的資料已經變動（可能被家人改過或刪除）。已重新同步，';
    function syncSkipMessage(code, itemName, charName) {
      const name = itemName || '這項物資';
      if (code === 'UNKNOWN_MEMBER') {
        return `⚠️「${name}」這次的修改沒有存到雲端：營地的成員名單裡找不到「${charName || ''}」。已重新同步，請到營地確認成員後再改一次。`;
      }
      return `⚠️「${name}」這次的修改沒有存到雲端：${ITEM_CHANGED_TEXT}請確認這項物資還在，再改一次。`;
    }
    // 改名、刪除沒完成（用字：使用者顧問 2026-11-18）
    function editSkipMessage(oldName, newName) {
      if (newName && newName !== oldName) return `⚠️「${oldName}」改名為「${newName}」沒有完成：${ITEM_CHANGED_TEXT}請確認這項物資還在，再改一次。`;
      return syncSkipMessage('ITEM_NOT_FOUND', oldName);
    }
    function deleteSkipMessage(name) {
      return `⚠️「${name}」這次的刪除沒有完成：${ITEM_CHANGED_TEXT}請確認這項物資還在；還在的話再刪一次，不見了就不用再做。`;
    }
    // 送到雲端時附上 itemId（有才送）與 itemName，讓後端改到「我看到的那一項」
    function itemRefFields(item) {
      const f = { itemName: (item && item.name) || '' };
      if (item && item.id) f.itemId = item.id;
      return f;
    }
    // 彈窗開著時 globalData 可能被補傳整份換掉、列號位移（工程顧問）：
    // 用開彈窗那一刻記下的 id 找；沒有 id 時用列號並核對名稱，對不上就當作找不到
    function findItemByRef(rowIdx, id, name) {
      if (!globalData || !globalData.items) return null;
      if (id) return globalData.items.find(i => i.id === id) || null;
      const it = globalData.items.find(i => i.row === rowIdx);
      return it && it.name === name ? it : null;
    }
    function notifyItemGone(msg) {
      showToast(msg, 'warn', { sticky: true });
      syncWithServer(false);
    }
    function syncSkippedBatchMessage(skipped, total, nameOfRow) {
      const n = skipped.length;
      const list = skipped.slice(0, 3).map(sk => `${sk.itemName || nameOfRow(sk.row)}（${sk.charName || ''}）`).join('、') + (n > 3 ? `…等 ${n} 筆` : '');
      const saved = total - n;
      return `⚠️ 離線時改的有 ${n} 筆沒有存到雲端：${list}。這些物資或成員名單已經變動（可能被家人改過或刪除），請確認這些物資還在，再改一次。` + (saved > 0 ? `其他 ${saved} 筆已經存好。` : '');
    }


    const PLACE_QUEUE_ACTIONS = ['setMemberPlace', 'addPlace', 'updatePlace', 'deletePlace'];
    // 後端 v1.10 起，新增物資、點位、聯絡人的那一筆資料有問題時會被略過（工項 57），另外提示
    const OTHER_QUEUE_ACTIONS = { addItem: '物資', addLocation: '避難點', deleteLocation: '避難點', addContact: '聯絡人', updateContact: '聯絡人', deleteContact: '聯絡人' };
    function isOtherSkipped(sk) {
      return !!sk && (Object.prototype.hasOwnProperty.call(OTHER_QUEUE_ACTIONS, sk.action) || sk.code === 'UNKNOWN_ACTION');
    }
    // 名稱只當文字，交給 showToast（innerText）顯示（S-01）；沒有名稱時寫「沒有名字的聯絡人 1 筆」
    function otherSkippedMessage(list) {
      const n = list.length;
      const label = sk => {
        const name = typeof sk.name === 'string' ? sk.name.trim() : '';
        const kind = OTHER_QUEUE_ACTIONS[sk.action] || '資料';
        return name ? `「${name}」` : `沒有名字的${kind} 1 筆`;
      };
      const shown = list.slice(0, 3).map(label).join('、') + (n > 3 ? `…等 ${n} 筆` : '');
      return `⚠️ 離線時改的資料，有 ${n} 筆沒有存到雲端：${shown}。可能是資料不完整，或家人已經改過、刪掉。已重新同步，請確認後再做一次。`; // 使用者顧問定稿
    }
    function enqueueAction(payload) {
      if (payload.action === 'updateItem') {
        const key = q => (q.itemId ? 'id:' + q.itemId : 'row:' + q.row) + '|' + q.charName;
        offlineQueue = offlineQueue.filter(q => !(q.action === 'updateItem' && key(q) === key(payload)));
      }
      offlineQueue.push(ensureReqId(payload));
      localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(offlineQueue));
      updatePendingBadge();
    }


    // 離線補傳分批送（工項 70 前端，v3.0.1）：每批 FLUSH_BATCH_SIZE 筆，依原順序、一批送完才送下一批。
    // 每批成功只用 reqId 移除那一批；任一批失敗（斷線、通行碼、後端拒絕）就停，這批和後面的都留在佇列。
    // 先用 50 筆：副執行長估計 100 筆可能超過 60 秒（估計，未實測；實測工具 tools/bench-batchsync.gs）。量到結果後只改這個數字，後端上限是 100 筆。
    const FLUSH_BATCH_SIZE = 50;
    let flushRunning = null; // 進行中的補傳；同一時間只跑一次（工程顧問）

    // manual：使用者自己按「同步」或「待同步」標籤。通行碼被拒絕過時，只有手動才會再試一次（工程顧問）。
    function flushOfflineQueue(manual = false) {
      if (flushRunning) return flushRunning; // 已經在送：不重複送，等同一輪結束（送出期間新進佇列的資料，這一輪會接著送）
      flushRunning = runOfflineFlush(manual).finally(() => { flushRunning = null; });
      return flushRunning;
    }

    async function runOfflineFlush(manual) {
      if (offlineQueue.length === 0 || !navigator.onLine || !getGasUrl()) return;
      if (manual) clearPinRejected();
      else if (isPinRejected()) return;
      // 舊版留下、沒有編號的待傳資料，先補上並存起來，這次沒送成功下次也用同一個編號
      if (offlineQueue.some(q => !q.reqId)) {
        offlineQueue.forEach(ensureReqId);
        localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(offlineQueue));
      }
      // 物資名稱要在雲端資料覆蓋本機之前查好
      const oldItems = (globalData && globalData.items) || [];
      const nameOfRow = row => { const it = oldItems.find(i => i.row === row); return (it && it.name) || '1 項物資'; }; // 查不到時不顯示列號（工程顧問）
      let sentCount = 0;
      const skipped = [];
      let lastRes = null;
      let failErr = null;
      // 「比較慢」「不確定有沒有存到」：每批各自計時，但一輪補傳各最多顯示一次（工程顧問）
      let slowShown = false, unsureShown = false;
      // 送出期間又有新改動進佇列：送完手上這批後接著送，直到佇列空了或有一批失敗
      while (offlineQueue.length > 0 && !failErr) {
        const batch = offlineQueue.slice(0, FLUSH_BATCH_SIZE);
        const slowTimer = setTimeout(() => { if (!slowShown) { slowShown = true; showToast(GAS_WRITE_SLOW_MSG); } }, GAS_WRITE_SLOW_MS);
        const unsureTimer = setTimeout(() => { if (!unsureShown) { unsureShown = true; showToast(GAS_WRITE_UNSURE_MSG, 'warn', { sticky: true }); } }, GAS_WRITE_UNSURE_MS);
        let res;
        try {
          res = await postToGas({ action: 'batchSync', actions: batch }, { quietSlow: true });
        } catch (err) {
          failErr = err; // 這批（包括不確定有沒有存到的）和後面的都留在佇列；重送時後端用 reqId 略過已寫入的（災防條件二）
        } finally {
          clearTimeout(slowTimer);
          clearTimeout(unsureTimer);
        }
        if (failErr) break;
        // 只移除這一批（比對物件本身），不是清空、也不是砍前幾筆：送出期間新進佇列的資料不會被誤刪；不靠 reqId，沒有編號的也不會連帶被刪（工程顧問）
        const sent = new Set(batch);
        offlineQueue = offlineQueue.filter(q => !sent.has(q));
        try { localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(offlineQueue)); } catch (e) { /* 存檔空間滿：記憶體照樣移除；重開頂多重送一批，後端用 reqId 略過 */ }
        updatePendingBadge();
        sentCount += batch.length;
        if (Array.isArray(res.skipped)) skipped.push(...res.skipped);
        lastRes = res;
      }
      // 最後有回應了，就收起「不確定有沒有存到」
      if (unsureShown) document.querySelectorAll('#toast-container .toast-sticky').forEach(t => { if (t.textContent.startsWith(GAS_WRITE_UNSURE_MSG)) t.remove(); });

      // 地點的動作（v2.9.30）另外提示，不顯示後端原文（可能是英文系統訊息，U-03）
      const placeSkipped = skipped.filter(sk => sk && PLACE_QUEUE_ACTIONS.includes(sk.action));
      const otherSkipped = skipped.filter(sk => isOtherSkipped(sk));
      const itemSkipped = skipped.filter(sk => !(sk && PLACE_QUEUE_ACTIONS.includes(sk.action)) && !isOtherSkipped(sk));
      const msgs = [];
      if (itemSkipped.length) msgs.push(syncSkippedBatchMessage(itemSkipped, sentCount - placeSkipped.length - otherSkipped.length, nameOfRow));
      if (placeSkipped.length) msgs.push(`⚠️ 離線時改的存放地點有 ${placeSkipped.length} 筆沒有存到雲端：可能家人已經刪掉或改過那個地點。已重新同步，請確認地點清單後再改一次。`);
      if (otherSkipped.length) msgs.push(otherSkippedMessage(otherSkipped));

      if (failErr) {
        // 有一批沒送成：不用雲端回應覆蓋本機（佇列裡還有資料），一輪只出一則總結（災防條件三）
        if (sentCount === 0) {
          writeFailToast(failErr, '⚠️ 部分離線資料補傳失敗，稍後再試');
          return;
        }
        // 部分成功：先講沒存到的（災防順序，使用者顧問用字）；送了幾批後才遇到通行碼錯誤，也附上通行碼的說明（工程顧問）
        msgs.unshift(`⚠️ 離線時改的資料，還有 ${offlineQueue.length} 筆還沒存到雲端（已經存好 ${sentCount} 筆）。這些資料還在這支手機上，連上網路後按「同步」，會接著送。`);
        if (failErr.code === 'AUTH') msgs.splice(1, 0, authFailMessage(failErr));
        showToast(msgs.join('\n'), 'warn', { sticky: true });
        return;
      }
      if (!lastRes) return;
      // 全部送完、佇列空了：才用最後一次成功的雲端回應更新本機
      if (lastRes.inventory) { globalData = lastRes.inventory; localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData)); }
      setSnapshotsData(lastRes.snapshots);
      if (lastRes.members) { membersMap = lastRes.members; localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); }
      if (lastRes.locations) { locationsData = lastRes.locations; localStorage.setItem(STORAGE_KEYS.LOCATIONS, JSON.stringify(locationsData)); }
      if (lastRes.contacts) { contactsData = lastRes.contacts; localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData)); }
      setPlacesData(lastRes.places);
      localStorage.setItem(STORAGE_KEYS.LAST_SYNC, lastRes.serverTime || new Date().toISOString());
      updateLastSyncText();
      renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
      if (currentTab === 'map') renderMapLocations();
      const skippedMsg = msgs.join('\n');
      if (skippedMsg) showToast(skippedMsg, 'warn', { sticky: true });
      else showToast(`✅ 離線時改的資料，${sentCount} 筆都已經存到雲端。`, 'success');
    }


    function setInvSubMode(mode) {
      invSubMode = mode;
      document.getElementById('btn-sub-char').classList.toggle('active', mode === 'character');
      document.getElementById('btn-sub-item').classList.toggle('active', mode === 'item');
      updateOtherCharBanner();
      renderParty(); renderInventory();
    }


    
    // ================= 情境處置檢查表 (My Timeline) =================
    const TIMELINE_DATA = {
      eq: [
        '1. 立刻執行「趴下、掩護、穩住」，保護頭頸部遠離玻璃與高櫃',
        '2. 搖晃停止後，立即關閉火源與瓦斯總開關，打開大門並確認電子鎖機械鑰匙可用',
        '3. 🧱 30 秒建物快篩：檢查柱牆有無 45 度 X 型裂縫或鋼筋外露（若有請立即撤離）',
        '4. 穿上包鞋或厚底拖鞋，防止踩到碎玻璃，切勿搭乘電梯',
        '5. 社區大樓注意：確認管委會公告地下室糞管無破裂前，暫勿沖馬桶（改用便袋＋凝固劑）',
        '6. 傳簡訊向家人或中繼聯絡人報平安，並說你會留在家裡，還是要去哪個集合點；有網路時，也可以用「親友協尋」',
        '7. 依判定建議「在宅留守」，或帶撤離包前往 Plan A 集合點'
      ],
      ty: [
        '1. 將手機、行動電源與緊急照明燈具充飽電，備妥大門電子鎖備用電池',
        '2. 社區大樓注意：停電後大樓加壓馬達即停止供水，請預先儲滿飲用水與浴缸／水桶生活水',
        '3. 拔除或關閉非必要電器，預防停電後復電突波，並確認地下室車道防水閘門與鐵捲門狀態',
        '4. 檢查門窗鎖緊並清理陽台／露臺排水孔',
        '5. 備妥手電筒、哨子與收音機（對頻警廣 FM 104.9／94.3）'
      ],
      ev: [
        '1. 確認所有家庭成員與寵物皆已穿戴整齊（著包鞋、長袖）',
        '2. 帶齊個人緊急避難包、常備藥與身分證件／現金',
        '3. 關閉室內總電源、水閥與瓦斯總開關',
        '4. 依事先存好的地圖截圖或熟悉的路線，避開危險建物前往集合點',
        '5. 抵達集合點後，透過簡訊或電話，向家人和中繼聯絡人報平安'
      ]
    };
    let currentTlKey = 'eq';
    let tlState = JSON.parse(localStorage.getItem('camp_timeline_checks') || '{}');
    // 舊震災第 6 步是「撥 1991 報平安」，1991 已停用，勾過的人其實沒報到平安；新第 6 步改成傳簡訊報平安，所以一次性清掉舊勾選，不顯示錯誤的「已完成」（D-01，工程顧問）
    try {
      if (localStorage.getItem('camp_timeline_1991_cleared') !== '1') {
        if (tlState.eq && tlState.eq[5]) { delete tlState.eq[5]; localStorage.setItem('camp_timeline_checks', JSON.stringify(tlState)); }
        localStorage.setItem('camp_timeline_1991_cleared', '1');
      }
    } catch (e) {}


    function setTimelineScenario(key) {
      currentTlKey = key;
      document.querySelectorAll('#tl-scenario-chips .city-chip').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-tl') === key);
      });
      renderTimelineChecklist();
    }


    function toggleTimelineStep(idx) {
      if (!tlState[currentTlKey]) tlState[currentTlKey] = {};
      tlState[currentTlKey][idx] = !tlState[currentTlKey][idx];
      localStorage.setItem('camp_timeline_checks', JSON.stringify(tlState));
      renderTimelineChecklist();
    }


    function resetTimelineScenario() {
      tlState[currentTlKey] = {};
      localStorage.setItem('camp_timeline_checks', JSON.stringify(tlState));
      renderTimelineChecklist();
      showToast('🔄 已重置此情境檢查表', 'info');
    }


    function renderTimelineChecklist() {
      const list = TIMELINE_DATA[currentTlKey] || [];
      const checks = tlState[currentTlKey] || {};
      let doneCount = 0;
      const box = document.getElementById('tl-checklist-box');
      if (!box) return;
      box.innerHTML = list.map((text, idx) => {
        const isDone = !!checks[idx];
        if (isDone) doneCount++;
        return `<label class="tl-item ${isDone ? 'done' : ''}"><input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleTimelineStep(${idx})"><span>${text}</span></label>`; // 固定字串（TIMELINE_DATA）
      }).join('');
      const progEl = document.getElementById('tl-progress-text');
      if (progEl) progEl.innerText = `完成進度：${doneCount} / ${list.length}`;
    }


    
    // ================= 工序 4：營火 4-4-6 靜心呼吸＋離線自然雨聲＋親子安撫卡 =================
    let breathTimer = null;
    let isBreathing = false;
    let noiseNode = null;
    let noiseGain = null;
    let isNoisePlaying = false;


    const CALM_CARDS = [
      { q: '🧩 【露營腦筋急轉彎】什麼東西越洗越髒，不洗反而很乾淨？', a: '💧 答案是「水」！喝一口溫水潤潤喉嚨，我們都很安全。' },
      { q: '🧩 【森林小謎題】有腳卻不會走，有背卻沒有手，大家累了都靠它？', a: '🪑 答案是「椅子」！找個最舒服的姿勢坐下來，肩膀放輕鬆。' },
      { q: '🌿 【心理急救安心小叮嚀】感到緊張或心跳加快是身體保護我們的正常反應。', a: '🤝 試著握住身邊家人的手，說出眼前看到的 3 樣綠色或溫暖色調的物品，把注意力帶回當下。' },
      { q: '🧩 【露營腦筋急轉彎】什麼布剪不斷？', a: '🏞️ 答案是「瀑布」！想像森林裡清涼的瀑布聲，深深吸一口氣吧。' },
      { q: '🧩 【森林小謎題】白天躲起來，晚上眨眼睛，數一數有幾顆？', a: '✨ 答案是「星星」！黑暗只是暫時的，我們的營地裝備都準備得很齊全。' }
    ];
    let calmIdx = 0;


    function renderCalmCard() {
      const item = CALM_CARDS[calmIdx % CALM_CARDS.length];
      const qEl = document.getElementById('calm-card-question');
      const aEl = document.getElementById('calm-card-answer');
      if (qEl) qEl.innerText = item.q;
      if (aEl) { aEl.innerText = item.a; aEl.style.display = 'none'; }
    }


    function revealCalmAnswer() {
      const aEl = document.getElementById('calm-card-answer');
      if (aEl) aEl.style.display = 'block';
    }


    function nextCalmCard() {
      calmIdx = (calmIdx + 1) % CALM_CARDS.length;
      renderCalmCard();
    }


    function toggleBreathingGuide() {
      const circle = document.getElementById('breath-circle');
      const inst = document.getElementById('breath-instruction');
      const btn = document.getElementById('btn-breath-toggle');
      if (isBreathing) {
        isBreathing = false;
        if (breathTimer) { clearTimeout(breathTimer); breathTimer = null; }
        if (circle) circle.className = 'breath-circle';
        if (inst) inst.innerText = '點擊下方按鈕，跟著營火做 4-4-6 減壓呼吸';
        if (btn) btn.innerText = '🌿 開始 4-4-6 呼吸引導';
        return;
      }
      isBreathing = true;
      if (btn) btn.innerText = '⏹️ 停止呼吸引導';


      const runCycle = () => {
        if (!isBreathing) return;
        circle.className = 'breath-circle inhale';
        inst.innerText = '🌬️ 鼻吸氣 4 秒...（感受溫暖營火擴張）';
        if (document.getElementById('chk-breath-speech')?.checked && 'speechSynthesis' in window) {
          const u = new SpeechSynthesisUtterance('吸氣四秒'); u.lang='zh-TW'; window.speechSynthesis.speak(u);
        }
        breathTimer = setTimeout(() => {
          if (!isBreathing) return;
          circle.className = 'breath-circle hold';
          inst.innerText = '✨ 屏息停留 4 秒...（全身肩膀放鬆）';
          breathTimer = setTimeout(() => {
            if (!isBreathing) return;
            circle.className = 'breath-circle exhale';
            inst.innerText = '🍃 嘴慢吐氣 6 秒...（把緊張慢慢吐出去）';
            breathTimer = setTimeout(runCycle, 6000);
          }, 4000);
        }, 4000);
      };
      runCycle();
    }


    function toggleForestWhiteNoise() {
      const btn = document.getElementById('btn-noise-toggle');
      if (isNoisePlaying) {
        isNoisePlaying = false;
        if (noiseNode) { try { noiseNode.stop(); noiseNode.disconnect(); } catch (e) {} noiseNode = null; }
        if (btn) btn.innerText = '🌧️ 播放離線森林細雨聲';
        return;
      }
      stopWhistle();
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();


      // 以 Brown/Pink Noise 濾波合成柔和森林細雨與營火環境白噪音
      const bufferSize = audioCtx.sampleRate * 3;
      const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const output = buffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + (0.02 * white)) / 1.02;
        lastOut = output[i];
        output[i] *= 2.2;
      }


      noiseNode = audioCtx.createBufferSource();
      noiseNode.buffer = buffer;
      noiseNode.loop = true;


      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650, audioCtx.currentTime);


      noiseGain = audioCtx.createGain();
      noiseGain.gain.setValueAtTime(0.18, audioCtx.currentTime);


      noiseNode.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(audioCtx.destination);
      noiseNode.start();
      isNoisePlaying = true;
      if (btn) btn.innerText = '⏹️ 停止森林細雨聲';
      showToast('🌧️ 已開啟離線森林細雨白噪音', 'success');
    }


    function openSopAccordion(targetId) {
      ['sos-gps-sec', 'sos-firstaid-sec', 'sos-whistle-sec', 'sos-timeline-sec'].forEach(id => {
        const el = document.getElementById(id);
        const ar = document.getElementById(id + '-arrow');
        if (!el) return;
        const show = (id === targetId);
        el.style.display = show ? 'block' : 'none';
        if (ar) ar.innerText = show ? '▼' : '▶';
      });
      const targetEl = document.getElementById(targetId);
      if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }


    function selectInitialCharacter() {
      if (!globalData || !globalData.characters.length) return;
      if (myChar && globalData.characters.includes(myChar)) {
        if (!currentChar || !globalData.characters.includes(currentChar)) currentChar = myChar;
      } else if (!currentChar || !globalData.characters.includes(currentChar)) {
        currentChar = globalData.characters[0];
      }
      updateOtherCharBanner();
    }


    function switchToMyChar() {
      if (myChar && globalData.characters.includes(myChar)) {
        currentChar = myChar;
        renderParty(); renderInventory(); updateOtherCharBanner();
      }
    }


    function updateOtherCharBanner() {
      const banner = document.getElementById('other-char-banner');
      if (invSubMode === 'character' && myChar && currentChar && myChar !== currentChar) {
        banner.style.display = 'flex';
        document.getElementById('other-char-text').innerText = `👀 檢視【${currentChar}】背包（你的身份：${myChar}）`;
      } else { banner.style.display = 'none'; }
    }


    function toggleOnlyMissing() {
      onlyMissingFilter = !onlyMissingFilter;
      document.getElementById('btn-only-missing').classList.toggle('active', onlyMissingFilter);
      renderInventory();
    }


    function toggleCategory(cat) {
      collapsedCats[cat] = !collapsedCats[cat];
      localStorage.setItem(STORAGE_KEYS.COLLAPSED, JSON.stringify(collapsedCats));
      renderInventory();
    }


    function calcProgress(charName) {
      if (!globalData) return { total: 0, checked: 0, pct: 0 };
      let total = 0, checked = 0;
      globalData.items.forEach(item => {
        const st = item.status[charName];
        if (st && st.state !== 'na') { total++; if (st.state === 'ready') checked++; }
      });
      return { total, checked, pct: total === 0 ? 0 : Math.round((checked / total) * 100) };
    }


    function getCategoryIcon(cat) {
      if (/水|飲/.test(cat)) return '💧 ';
      if (/食|糧|口糧|麵|罐頭/.test(cat)) return '🥫 ';
      if (/醫藥|衛生|急救|口罩/.test(cat)) return '💊 ';
      if (/照明|保濕|保暖|毯/.test(cat)) return '🔦 ';
      if (/通訊|電力|電/.test(cat)) return '🔋 ';
      if (/工具|安全|繩|刀|鏟/.test(cat)) return '🛠️ ';
      if (/身份|文件|錢|護照/.test(cat)) return '📄 ';
      return '🎒 ';
    }


    function getExpStatus(dateString) {
      if (!dateString) return { expired: false, warn: false };
      const expDate = new Date(dateString);
      if (isNaN(expDate)) return { expired: false, warn: false };
      const diffMonths = (expDate - new Date()) / (1000 * 60 * 60 * 24 * 30);
      return { expired: diffMonths < 0, warn: diffMonths >= 0 && diffMonths <= 6 };
    }


    async function hideFromIdCard(name) {
      if (!confirm(`確定要將【${name}】移出家庭防災卡嗎？
（會改標記為「備用背包」，物資紀錄仍完整保留）`)) return;
      const m = getMemberVisual(name);
      if (membersMap[name]) membersMap[name].memberType = 'light';
      localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap));
      renderPlanTab(); renderCampTab();
      if (navigator.onLine && getGasUrl()) {
        try {
          await postToGas({ action: 'updateMember', oldName: name, newName: name, avatar: m.avatar, buddy: m.buddy, memberType: 'light', mobility: m.mobility, firstAidSkill: m.firstAidSkill });
          showToast(`✅ 已將【${name}】設為備用背包並移出防災卡`, 'success');
        } catch (e) { showToast('⚠️ 已於本機移出防災卡', 'warn'); }
      }
    }


    function openContactModal(id = '') {
      const c = id ? contactsData.find(x => x.id === id) : null;
      document.getElementById('contact-modal-title').innerText = c ? `✏️ 編輯聯絡人【${c.name}】` : '➕ 新增緊急聯絡人';
      document.getElementById('contact-edit-id').value = c ? c.id : '';
      document.getElementById('contact-name').value = c ? c.name : '';
      document.getElementById('contact-group').value = c ? (c.group || 'core') : 'core';
      document.getElementById('contact-relation').value = c ? (c.relation || '') : '';
      document.getElementById('contact-phone').value = c ? (c.phone || '') : '';
      document.getElementById('contact-region').value = c ? (c.region || '') : '';
      document.getElementById('contact-note').value = c ? (c.note || '') : '';
      document.getElementById('contact-modal').classList.add('open');
    }


    async function saveContactModal() {
      const id = document.getElementById('contact-edit-id').value;
      const name = document.getElementById('contact-name').value.trim();
      if (!name) { showToast('請輸入姓名', 'warn'); return; }
      const contact = {
        id: id || ('cnt_' + Date.now()),
        name,
        group: document.getElementById('contact-group').value,
        relation: document.getElementById('contact-relation').value.trim(),
        phone: document.getElementById('contact-phone').value.trim(),
        region: document.getElementById('contact-region').value.trim(),
        note: document.getElementById('contact-note').value.trim()
      };
      closeModal('contact-modal');
      if (id) {
        const idx = contactsData.findIndex(x => x.id === id);
        if (idx >= 0) contactsData[idx] = contact; else contactsData.push(contact);
      } else {
        contactsData.push(contact);
      }
      localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData));
      renderContactsGraph();
      const action = id ? 'updateContact' : 'addContact';
      const payload = { action, contact };
      if (!navigator.onLine || !getGasUrl()) { enqueueAction(payload); showToast('🟠 已離線儲存聯絡人', 'warn'); return; }
      try {
        const res = await postToGas(payload);
        if (res.contacts) { contactsData = res.contacts; localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData)); renderContactsGraph(); }
        showToast('✅ 已同步家庭聯絡人', 'success');
      } catch (e) { enqueueAction(payload); writeFailToast(e, '🟠 轉為離線暫存'); }
    }


    async function deleteContact(id) {
      if (!confirm('確定要刪除此緊急聯絡人嗎？')) return;
      contactsData = contactsData.filter(x => x.id !== id);
      localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData));
      renderContactsGraph();
      const payload = { action: 'deleteContact', id };
      if (!navigator.onLine || !getGasUrl()) { enqueueAction(payload); showToast('🟠 已離線刪除', 'warn'); return; }
      try {
        await postToGas(payload);
        showToast('✅ 已刪除聯絡人', 'success');
      } catch (e) { enqueueAction(payload); writeFailToast(e, ''); }
    }


    function renderParty() {
      const container = document.getElementById('party');
      container.innerHTML = '';
      if (!globalData) return;


      globalData.characters.forEach(char => {
        const prog = calcProgress(char);
        const card = document.createElement('div');
        card.className = 'character-card ' + (invSubMode === 'character' && char === currentChar ? 'active' : '');
        if (invSubMode === 'character') {
          card.onclick = () => { currentChar = char; updateOtherCharBanner(); renderParty(); renderInventory(); };
        }


        const vis = getMemberVisual(char);
        const barColor = prog.pct === 100 ? '#D99B26' : (prog.pct >= 50 ? '#52796F' : '#E07A5F');
        const myBadgeHTML = (char === myChar) ? '<span class="my-badge">我</span>' : '';


        const roleLabels = { main: '🎒 標準移動', light: '⚡ 輕量隨身', base: '🏠 基地儲備' };
        const roleBadge = `<div class="pack-role-badge ${vis.memberType}">${roleLabels[vis.memberType] || '🎒 標準移動'}</div>` + placeSummaryForPack(char).html;


        card.innerHTML = `
          ${myBadgeHTML}
          <div class="char-avatar">${renderAvatarHTML(vis.avatar, false)}<span class="char-buddy">${renderAvatarHTML(vis.buddy, true)}</span></div>
          <div style="font-weight:800; font-size:0.9rem; margin-top:3px;">${escapeHtml(char)}</div>
          ${roleBadge}
          <div class="progress-track">
            <div class="progress-fill" style="width:${Number(prog.pct)}%; background:${barColor};"></div>
          </div>
          <div style="font-size:0.75rem; font-weight:bold; color:var(--primary-dark); margin-top:4px;">${Number(prog.checked)}/${Number(prog.total)} (${Number(prog.pct)}%)</div>
          <div class="pack-updated-date">${escapeHtml(getCharLastUpdatedText(char))}</div>
          <div class="mood-bubble" id="mood-bubble-${escapeHtml(char)}">${getBuddyMoodText(char, prog.pct)}</div>
          <div class="bond-pill">${getBuddyBondLabel(char)}</div>
          <div class="buddy-react-row" onclick="event.stopPropagation();">
            <button type="button" class="buddy-react-btn" data-act="buddy" data-char="${escapeHtml(char)}" data-kind="pat">🐾 拍拍</button>
            <button type="button" class="buddy-react-btn" data-act="buddy" data-char="${escapeHtml(char)}" data-kind="snack">🍪 點心</button>
            <button type="button" class="buddy-react-btn" data-act="buddy" data-char="${escapeHtml(char)}" data-kind="safe">🌿 安心</button>
          </div>
        `;
        container.appendChild(card);
      });
      renderPackPlaceRow();
      renderPlacesPanel();
    }


    // 列表輸入框在 change 時才送出；重畫時正在輸入的框被移除也會觸發 change，
    // 這時 globalData 可能已被補傳換掉、列號位移。每次重畫記下「列號 → ID、名稱」，輸入框帶著當時的編號（工程顧問 PR #29）
    let invRenderGen = 0;
    const invRenderSnap = {};
    function renderInventory() {
      renderSnapshotCard();
      const container = document.getElementById('inventory');
      if (globalData && globalData.items) {
        invRenderGen++;
        invRenderSnap[invRenderGen] = new Map(globalData.items.map(i => [i.row, { id: i.id || '', name: i.name }]));
        delete invRenderSnap[invRenderGen - 5];
      }
      container.innerHTML = '';
      if (!globalData) {
        container.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted);">尚未載入物資資料，請至下方「🏕️ 營地」設定 API 網址</div>';
        return;
      }


      const searchKey = document.getElementById('main-search').value.toLowerCase().trim();
      const grouped = {};


      renderDailyQuest();
      renderSustainDashboard();
      globalData.items.forEach(item => {
        if (invLayerFilter !== 'all' && classifyItemLayer(item) !== invLayerFilter) return;
        if (invSubMode === 'character') {
          const st = item.status[currentChar];
          if (!st || st.state === 'na') return;
          if (onlyMissingFilter) {
            const expInfo = getExpStatus(st.exp);
            if (st.state === 'ready' && !expInfo.expired && !expInfo.warn) return;
          }
          if (searchKey && !item.name.toLowerCase().includes(searchKey) && !(st.note || '').toLowerCase().includes(searchKey)) return;
        } else {
          if (onlyMissingFilter) {
            const hasIssue = globalData.characters.some(c => {
              const st = item.status[c];
              if (!st) return false;
              const exp = getExpStatus(st.exp);
              return st.state === 'missing' || (st.state === 'ready' && (exp.expired || exp.warn));
            });
            if (!hasIssue) return;
          }
          if (searchKey && !item.name.toLowerCase().includes(searchKey)) return;
        }


        const cat = item.category || '未分類';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(item);
      });


      const cats = Object.keys(grouped);
      if (cats.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted); font-weight:bold;">🎉 沒有符合條件的物資項目！</div>';
        return;
      }


      cats.forEach(cat => {
        const list = grouped[cat];
        const isCollapsed = !!collapsedCats[cat] && !searchKey;
        let readyCount = invSubMode === 'character' ? list.filter(i => i.status[currentChar].state === 'ready').length : 0;


        const catEl = document.createElement('div');
        catEl.className = 'category-title';
        catEl.onclick = () => toggleCategory(cat);
        catEl.innerHTML = `
          <span>${getCategoryIcon(cat)}${escapeHtml(cat)}</span>
          <span class="cat-meta">${invSubMode === 'character' ? `${readyCount}/${list.length}` : `${list.length} 項`} ${isCollapsed ? '▶' : '▼'}</span>
        `;
        container.appendChild(catEl);


        if (isCollapsed) return;


        list.forEach(item => {
          const row = document.createElement('div');
          row.className = 'item-row';


          if (invSubMode === 'character') {
            const charData = item.status[currentChar];
            const isChecked = charData.state === 'ready';
            const expInfo = getExpStatus(charData.exp);
            const expClass = expInfo.expired ? 'exp-danger' : (expInfo.warn ? 'exp-warning' : '');
            const alertLabel = expInfo.expired
              ? '<div class="alert-tag" style="color:var(--danger)">⚠️ 這個物品已過期！</div>'
              : (expInfo.warn ? '<div class="alert-tag" style="color:var(--warning)">🍂 快過期了（剩不到 6 個月）</div>' : '');


            const isExpRow = !!expandedItems[item.row];
            if (isExpRow) row.classList.add('expanded');
            const specLabel = getSpecHumanLabel(charData.spec, item);
            const specPill = specLabel ? `<span class="meta-pill" style="background:#EEF6FA; color:#1D5273;">${escapeHtml(specLabel)}</span>` : '';
            const qtyPill = charData.qty ? `<span class="meta-pill qty">×${escapeHtml(charData.qty)}</span>` : '';
            const countHint = supplyCountHint(item, charData);
            const countPill = countHint ? `<span class="meta-pill warn count-hint">${escapeHtml(countHint)}</span>` : '';
            const expPill = charData.exp
              ? `<span class="meta-pill ${expInfo.expired ? 'danger' : (expInfo.warn ? 'warn' : '')}">${expInfo.expired ? '⚠️過期 ' : (expInfo.warn ? '🍂快到期 ' : '')}${escapeHtml(charData.exp)}</span>`
              : '';
            const notePill = charData.note ? `<span class="meta-pill">${escapeHtml(String(charData.note).slice(0, 10))}${String(charData.note).length > 10 ? '…' : ''}</span>` : '';


            row.innerHTML = `
              <div class="item-header">
                <div style="flex:1; min-width:0; cursor:pointer;" onclick="toggleItemExpand(${Number(item.row)})">
                  <div class="item-name-line" style="flex-wrap:wrap;">
                    <span class="item-name">${escapeHtml(item.name)}</span>
                    <span class="item-summary-pills">${qtyPill}${specPill}${countPill}${expPill}${notePill}</span>
                    <span class="expand-hint">${isExpRow ? '▲ 收合' : '▾ 數量/效期'}</span>
                  </div>
                  ${alertLabel}
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <button class="btn-edit-item" onclick="openEditItemModal(${Number(item.row)})" title="編輯、移出或刪除物資">✏️</button>
                  <label class="switch">
                    <input type="checkbox" data-chg="toggle-ready" data-row="${Number(item.row)}" data-char="${escapeHtml(currentChar)}" ${isChecked ? 'checked' : ''}>
                    <span class="slider"></span>
                  </label>
                </div>
              </div>
              <div class="util-bar">
                <div class="stepper">
                  <button class="step-btn" data-act="step-qty" data-row="${Number(item.row)}" data-char="${escapeHtml(currentChar)}" data-delta="-1">−</button>
                  <input type="text" class="qty-input" placeholder="數量" value="${escapeHtml(charData.qty)}" data-chg="update-field" data-row="${Number(item.row)}" data-char="${escapeHtml(currentChar)}" data-field="qty" data-gen="${Number(invRenderGen)}">
                  <button class="step-btn" data-act="step-qty" data-row="${Number(item.row)}" data-char="${escapeHtml(currentChar)}" data-delta="1">+</button>
                </div>
                <input type="date" class="util-input exp-date-input ${expClass}" value="${escapeHtml(charData.exp)}" data-chg="update-field" data-row="${Number(item.row)}" data-char="${escapeHtml(currentChar)}" data-field="exp" data-gen="${Number(invRenderGen)}">
                <button class="btn-cam-ocr" onclick="openOcrModal(${Number(item.row)})" title="拍照辨識有效期限與容量規格，或點選存放位置">📷 拍標籤/規格</button>
                <input type="text" class="util-input note-input" placeholder="存放位置或備註..." value="${escapeHtml(charData.note)}" data-chg="update-field" data-row="${Number(item.row)}" data-char="${escapeHtml(currentChar)}" data-field="note" data-gen="${Number(invRenderGen)}">
                <div class="item-updated-meta">🕒 最後更新：${escapeHtml(charData.updatedAt || '尚未記錄')}</div>
              </div>
            `;
            bindDataChange(row);
          } else {
            const chipsHTML = globalData.characters.map(char => {
              const st = item.status[char] || { state: 'na', qty: '', exp: '' };
              const qtyText = (st.state === 'ready' && st.qty) ? ` (${escapeHtml(st.qty)})` : '';
              const icon = st.state === 'ready' ? '✔' : (st.state === 'missing' ? '✖' : '➖');
              const expInfo = getExpStatus(st.exp);
              const borderStyle = expInfo.expired ? 'border: 2px solid var(--danger);' : (expInfo.warn ? 'border: 2px solid var(--warning);' : '');
              return `<div class="chip ${escapeHtml(st.state)}" style="${borderStyle}" data-act="cycle-chip" data-row="${Number(item.row)}" data-char="${escapeHtml(char)}">${escapeHtml(char)} ${icon}${qtyText}</div>`;
            }).join('');


            row.innerHTML = `
              <div class="item-header">
                <div class="item-name-line">
                  <span class="item-name">${escapeHtml(item.name)}</span>
                  <button class="btn-edit-item" onclick="openEditItemModal(${Number(item.row)})" title="編輯或刪除物資">✏️</button>
                </div>
              </div>
              <div class="chip-container">${chipsHTML}</div>
            `;
          }
          container.appendChild(row);
        });
      });
    }


    // itemObj：從彈窗送出時傳入開彈窗時那一項；點一下立即送出的地方用列號當下查
    async function commitItemUpdate(rowIdx, charName, itemObj) {
      localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
      const theItem = itemObj || globalData.items.find(i => i.row === rowIdx);
      rowIdx = theItem.row;
      const charData = theItem.status[charName];
      const nowD = new Date();
      charData.updatedAt = nowD.getFullYear() + '-' + String(nowD.getMonth()+1).padStart(2,'0') + '-' + String(nowD.getDate()).padStart(2,'0') + ' ' + String(nowD.getHours()).padStart(2,'0') + ':' + String(nowD.getMinutes()).padStart(2,'0');
      const payload = {
        action: 'updateItem', row: rowIdx, charName, ...itemRefFields(theItem),
        state: charData.state, expDate: charData.exp, qty: charData.qty, textNote: charData.note, spec: charData.spec || ''
      };


      if (!navigator.onLine || !getGasUrl()) { enqueueAction(payload); showToast('🟠 已離線暫存', 'warn'); return; }
      try {
        const res = await postToGas(payload);
        if (res.serverTime) { localStorage.setItem(STORAGE_KEYS.LAST_SYNC, res.serverTime); updateLastSyncText(); }
        showToast('✅ 已儲存', 'success');
      } catch (err) {
        if (SYNC_SKIP_CODES.includes(err.code)) {
          notifyItemGone(syncSkipMessage(err.code, theItem.name, charName)); // 畫面對齊雲端，不重送
          return;
        }
        enqueueAction(payload);
        writeFailToast(err, '🟠 連線不穩，已轉為離線暫存');
      }
    }


    function toggleItemReady(rowIdx, charName, isChecked) {
      globalData.items.find(i => i.row === rowIdx).status[charName].state = isChecked ? 'ready' : 'missing';
      renderParty(); renderInventory(); commitItemUpdate(rowIdx, charName);
    }


    // 按 +／−：數量裡只有一個整數時才改那個數字、保留單位（「18瓶」→「19瓶」）；
    // 有兩個以上的數字或有小數（如「1.5L 12瓶」）就不猜，請使用者自己改（體檢 B11，工程顧問）。按到 0 存成「0」，0 就是 0。
    const QTY_AMBIGUOUS_MSG = '這個數量裡有好幾個數字，請直接在數量欄改。';
    function stepQty(rowIdx, charName, delta) {
      const charData = globalData.items.find(i => i.row === rowIdx).status[charName];
      const cur = String(charData.qty || '');
      const nums = cur.match(/\d+(\.\d+)?/g) || [];
      if (nums.length > 1 || (nums.length === 1 && nums[0].includes('.'))) {
        showToast(QTY_AMBIGUOUS_MSG, 'warn');
        const inp = document.querySelector(`.qty-input[data-row="${Number(rowIdx)}"]`);
        if (inp) inp.focus();
        return;
      }
      const currentNum = nums.length ? parseInt(nums[0], 10) : 0;
      const next = Math.max(0, currentNum + delta);
      charData.qty = nums.length ? cur.replace(/\d+/, String(next)) : String(next);
      if (next > 0) charData.state = 'ready';
      renderParty(); renderInventory(); commitItemUpdate(rowIdx, charName);
    }


    function updateField(rowIdx, charName, field, value, gen) {
      // 有編號：只信那次重畫的快照，快照已清掉或查不到就當作找不到（不退回列號）；沒帶編號的舊呼叫才用列號
      const ref = gen ? (invRenderSnap[gen] && invRenderSnap[gen].get(rowIdx)) || null : null;
      const item = gen ? (ref ? findItemByRef(rowIdx, ref.id, ref.name) : null) : globalData.items.find(i => i.row === rowIdx);
      if (!item || !item.status[charName]) { notifyItemGone(syncSkipMessage('ITEM_NOT_FOUND', ref && ref.name, charName)); return; }
      rowIdx = item.row;
      const charData = item.status[charName];
      charData[field] = value;
      if (field === 'qty' && value.trim() !== '' && charData.state !== 'ready') charData.state = 'ready';
      renderParty(); renderInventory(); commitItemUpdate(rowIdx, charName, item);
    }


    function cycleChipState(rowIdx, charName) {
      const charData = globalData.items.find(i => i.row === rowIdx).status[charName];
      charData.state = charData.state === 'ready' ? 'missing' : (charData.state === 'missing' ? 'na' : 'ready');
      renderParty(); renderInventory(); commitItemUpdate(rowIdx, charName);
    }


    function populateCategoryDatalist() {
      const dl = document.getElementById('category-datalist');
      dl.innerHTML = '';
      if (!globalData) return;
      [...new Set(globalData.items.map(i => i.category))].forEach(c => {
        const opt = document.createElement('option'); opt.value = c; dl.appendChild(opt);
      });
    }


    function openAddItemModal() {
      if (!globalData) { showToast('請先連線載入小隊資料', 'warn'); return; }
      populateCategoryDatalist();
      document.getElementById('item-modal-title').innerText = '➕ 新增防災物資';
      document.getElementById('edit-item-row').value = '';
      document.getElementById('edit-item-id').value = '';
      document.getElementById('edit-item-name').value = '';
      document.getElementById('modal-item-name').value = '';
      document.getElementById('modal-item-cat').value = '';
      document.getElementById('modal-chars-group').style.display = 'block';
      document.getElementById('btn-remove-from-char').style.display = 'none';
      document.getElementById('btn-delete-item').style.display = 'none';
      const charsBox = document.getElementById('modal-chars-list');
      charsBox.innerHTML = '';
      globalData.characters.forEach(c => {
        charsBox.innerHTML += `<label class="char-check-pill"><input type="checkbox" value="${escapeHtml(c)}" ${c === currentChar ? 'checked' : ''}> ${escapeHtml(c)}</label>`;
      });
      document.getElementById('item-modal').classList.add('open');
    }


    function openEditItemModal(rowIdx) {
      const item = globalData.items.find(i => i.row === rowIdx);
      if (!item) return;
      populateCategoryDatalist();
      document.getElementById('item-modal-title').innerText = '✏️ 編輯物資項目';
      document.getElementById('edit-item-row').value = rowIdx;
      document.getElementById('edit-item-id').value = item.id || '';
      document.getElementById('edit-item-name').value = item.name;
      document.getElementById('modal-item-name').value = item.name;
      document.getElementById('modal-item-cat').value = item.category;
      document.getElementById('modal-chars-group').style.display = 'none';
      document.getElementById('btn-remove-from-char').style.display = (invSubMode === 'character') ? 'inline-block' : 'none';
      document.getElementById('btn-delete-item').style.display = 'inline-block';
      document.getElementById('item-modal').classList.add('open');
    }


    function getEditModalItem() {
      const oldName = document.getElementById('edit-item-name').value;
      const item = findItemByRef(Number(document.getElementById('edit-item-row').value), document.getElementById('edit-item-id').value, oldName);
      return { item, oldName };
    }

    function removeFromCurrentChar() {
      const { item, oldName } = getEditModalItem();
      if (!currentChar) return;
      if (!item) { closeModal('item-modal'); notifyItemGone(syncSkipMessage('ITEM_NOT_FOUND', oldName)); return; }
      if (!confirm(`確定要將【${item.name}】移出【${currentChar}】的背包嗎？`)) return;
      closeModal('item-modal');
      item.status[currentChar].state = 'na';
      renderParty(); renderInventory(); commitItemUpdate(item.row, currentChar, item);
    }


    async function saveItemModal() {
      const rowStr = document.getElementById('edit-item-row').value;
      const name = document.getElementById('modal-item-name').value.trim();
      const cat = document.getElementById('modal-item-cat').value.trim() || '未分類';
      if (!name) { showToast('請輸入物資名稱', 'warn'); return; }


      if (!rowStr) {
        const targets = Array.from(document.querySelectorAll('#modal-chars-list input:checked')).map(el => el.value);
        if (targets.length === 0) { showToast('請至少選擇一位隊員', 'warn'); return; }
        closeModal('item-modal');
        const payload = { action: 'addItem', category: cat, itemName: name, requiredChars: targets };


        // 本機模式（沒設雲端）不論有沒有網路都存在這支手機，和離線一樣進補傳佇列；之後設定雲端、按同步就會送出（工項 66）
        const localOnly = !getGasUrl();
        const addLocally = () => {
          const statusObj = {};
          globalData.characters.forEach(c => {
            statusObj[c] = { state: targets.includes(c) ? 'missing' : 'na', exp: '', qty: '', note: '' };
          });
          globalData.items.push({ row: Date.now(), category: cat, name, status: statusObj });
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          enqueueAction(payload);
          renderParty(); renderInventory();
        };
        if (localOnly || !navigator.onLine) {
          addLocally();
          if (localOnly) showToast('✅ 已新增物資：' + name + '（存在這支手機）', 'success');
          else showToast('🟠 已離線新增，連線後將同步', 'warn');
          return;
        }
        try {
          showToast('📡 正在新增物資...');
          const res = await postToGas(payload);
          if (res.inventory) globalData = res.inventory; // 重送命中時可能沒附資料，改由背景同步補上
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          renderParty(); renderInventory();
          showToast('✅ 已新增物資：' + name, 'success');
        } catch (err) {
          // 只有後端明確說「重送也不會成功」的才不進補傳；白話說沒成功（U-03），並把剛填的內容放回視窗，不讓使用者重打
          if (err && ADD_ITEM_NO_RETRY_CODES.includes(err.code)) {
            showToast(ADD_ITEM_REJECTED_MSG, 'error');
            openAddItemModal();
            document.getElementById('modal-item-name').value = name;
            document.getElementById('modal-item-cat').value = cat;
            document.querySelectorAll('#modal-chars-list input').forEach(el => { el.checked = targets.includes(el.value); });
            return;
          }
          // 其他一律存在這支手機、進補傳（體檢 B10）：連不上、逾時、通行碼被拒、後端忙碌或出錯（含沒有 code 的舊版錯誤，工程顧問）。
          // payload 已有 reqId，萬一後端其實寫到了，重送會被判成重複。
          // 通行碼被拒時補傳會自動停下，等使用者改通行碼或手動按同步才再送（runOfflineFlush），不會一直用錯的碼重試。
          addLocally();
          writeFailToast(err, ADD_ITEM_QUEUED_MSG);
        }
      } else {
        if (!navigator.onLine) { showToast('🟠 編輯物資需於連線狀態執行', 'warn'); return; }
        const { item, oldName } = getEditModalItem();
        closeModal('item-modal');
        if (!item) { notifyItemGone(editSkipMessage(oldName, name)); return; }
        try {
          showToast('📡 正在更新物資資訊...');
          // itemName 送改名前的舊名，後端用舊名比對（工程顧問）
          const res = await postToGas({ action: 'editItem', row: item.row, ...itemRefFields(item), newName: name, newCategory: cat });
          if (res.inventory) globalData = res.inventory; // 重送命中時可能沒附資料，改由背景同步補上
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          renderParty(); renderInventory();
          showToast('✅ 已更新物資', 'success');
        } catch (err) {
          if (SYNC_SKIP_CODES.includes(err.code)) { notifyItemGone(editSkipMessage(oldName, name)); return; }
          showToast('❌ 更新失敗：' + err.message, 'error');
        }
      }
    }


