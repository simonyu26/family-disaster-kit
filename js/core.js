    const DEFAULT_GAS_URL = '';


    const STORAGE_KEYS = {
      GAS_URL: 'camp_gas_url',
      GAS_PIN: 'camp_gas_pin',
      UI_PIN: 'camp_ui_pin',
      SYNC_HEALTH: 'camp_sync_health_consent',
      LOCAL_HEALTH: 'camp_local_health_v21',
      DATA: 'camp_inventory_cache_v19',
      MEMBERS: 'camp_members_cache_v19',
      LOCATIONS: 'camp_locations_cache_v19',
      PLACES: 'camp_places_cache_v30',
      CONTACTS: 'camp_contacts_cache_v21',
      SNAPSHOTS: 'camp_snapshots_cache_v21',
      QUEUE: 'camp_offline_queue_v19',
      ALERTS: 'camp_ncdr_alerts_cache',
      ALERTS_META: 'camp_ncdr_alerts_meta',
      WEATHER: 'camp_weather_cache_v20',
      WEATHER_CITY: 'camp_weather_city',
      MY_CHAR: 'camp_my_char',
      COLLAPSED: 'camp_collapsed_cats',
      LAST_SYNC: 'camp_last_sync',
      LOCAL_NOTICE: 'camp_local_mode_notice_shown', // 本機模式的「還沒連接雲端」浮動提示只跳第一次（美術顧問 N2）
      REUNIFY: 'camp_reunify_plan_v22',          // 失聯匯合計畫（只存本機）；備份匯出、匯入都用這個鍵（工程顧問：舊版匯出誤讀 camp_reunify_v22）
      LAST_BACKUP: 'camp_last_backup_at',        // 上次匯出備份成功的時間（毫秒）；匯入不算（工程顧問 #22）
      BACKUP_NUDGE_DAY: 'camp_backup_nudge_day', // 上次跳備份提醒的時間（毫秒），7 天最多一次（使用者顧問 #22）
      SAMPLE_SIG: 'camp_sample_sig',             // 剛載入範本時的資料指紋；資料沒改過就不提醒備份範例資料
      ALERT_CITY: 'camp_alert_city',             // 示警選的縣市（只存選單裡的縣市名稱）；跑馬燈也跟著它（進度表 ② #19）
      ALERT_CLOCK: 'camp_alert_clock_offset',    // 手機比伺服器快多少毫秒（只存負數）與算出的時間，只給示警判斷用（工項 48）
      TQ_OVER2H_NOTIFIED: 'camp_tq_over2h_notified' // 已提醒「超過 2 小時」的那次計時的起始毫秒數，同一次計時只提醒一次（工程顧問 工項 43）
    };


    let contactsData = JSON.parse(localStorage.getItem(STORAGE_KEYS.CONTACTS) || '[]');
    let localHealthMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_HEALTH) || '{}');
    let privacyRevealed = false;
    let tqTimer = null;
    // 止血帶 2 小時（工項 43，災防顧問定稿，審閱 2026-11-21）。出處（D-03）：
    // Shackelford SA 等，TCCC Guidelines Change 14-02，J Spec Oper Med 15(1), 2015：「2 hours is generally considered a safe duration」
    //   https://www.naemt.org/docs/default-source/education-documents/tccc/tccc-updates_092017/tccc-reference-materials/05-tccc-change-documents/14-02-tccc-shackelford-optimizing-tourniquet-use-jsom-2015.pdf
    // Holcomb JB 等，J Trauma Acute Care Surg 95(6):e54–e60, 2023：超過 2 小時風險升高，只有受過訓練的人才處理止血帶 https://pmc.ncbi.nlm.nih.gov/articles/PMC10662576/
    // Mayo Clinic〈嚴重出血：急救〉https://mayoclinic.org/zh-hans/first-aid/first-aid-severe-bleeding/basics/art-20056661 、
    // 洛杉磯市消防局〈Tourniquet〉https://lafd.org/stop-the-bleed-tourniquet ：告訴救護人員綁了多久（審閱 2026-11-20）
    const TQ_META_DEFAULT = '綁超過 2 小時，肢體受傷的風險會升高；請把綁上的時間告訴救護人員';
    const TQ_OVER_2H_MSG = '⚠️ 已超過 2 小時：請盡快送醫，並告訴救護人員止血帶綁了多久。沒受過訓練的人不要自己鬆開。';
    const TQ_WARN_MIN = 120;
    let tqResetArmedUntil = 0; // 重置第一次按下後，5 秒內再按才清掉
    let tqStartMs = parseInt(localStorage.getItem('camp_tq_start_ms') || '0', 10) || 0;
    let sosFlashTimer = null;


    function getGasPin() { return localStorage.getItem(STORAGE_KEYS.GAS_PIN) || ''; }
    function getUiPin() { return localStorage.getItem(STORAGE_KEYS.UI_PIN) || ''; }
    function isHealthSyncEnabled() { return localStorage.getItem(STORAGE_KEYS.SYNC_HEALTH) === '1'; }


    // 前端欄位用家庭通行碼做 XOR + Base64 編碼，只讓試算表不會一眼看到明文，這不是加密（S-03）：
    // 沒設通行碼時金鑰是公開的固定字串，有設時也很容易反推，所以畫面上不寫「加密」。
    // 函式名稱暫不改，避免牽動其他程式（W-09，工程顧問）。
    function encryptField(plain) {
      if (!plain) return '';
      const key = getGasPin() || 'ForestCamp2026';
      const bytes = new TextEncoder().encode(plain);
      const kBytes = new TextEncoder().encode(key);
      const out = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ kBytes[i % kBytes.length];
      let bin = '';
      out.forEach(b => bin += String.fromCharCode(b));
      return 'ENC:' + btoa(bin);
    }


    function decryptField(val) {
      if (!val || !String(val).startsWith('ENC:')) return val || '';
      try {
        const key = getGasPin() || 'ForestCamp2026';
        const bin = atob(String(val).slice(4));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const kBytes = new TextEncoder().encode(key);
        const out = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ kBytes[i % kBytes.length];
        return new TextDecoder().decode(out);
      } catch (e) { return val; }
    }


    const CITY_COORDS = {
      '臺北市': { lat: 25.0330, lng: 121.5654 },
      '彰化市': { lat: 24.0818, lng: 120.5387 },
      '高雄市': { lat: 22.6273, lng: 120.3014 },
      '新北市': { lat: 25.0122, lng: 121.4654 },
      '桃園市': { lat: 24.9936, lng: 121.3010 },
      '新竹市': { lat: 24.8138, lng: 120.9675 },
      '臺中市': { lat: 24.1477, lng: 120.6736 },
      '臺南市': { lat: 22.9997, lng: 120.2270 },
      '宜蘭縣': { lat: 24.7570, lng: 121.7530 },
      '花蓮縣': { lat: 23.9872, lng: 121.6015 },
      '臺東縣': { lat: 22.7583, lng: 121.1444 }
    };


    const AVATAR_EMOJIS = ['👨', '👩', '👧', '👦', '👴', '👵', '🧑', '👶', '⛺', '🦸'];
    const BUDDY_EMOJIS = ['🐶', '🐱', '🐰', '🐹', '🐻', '🦊', '🐨', '🐼', '🦉', '🐾'];


    let globalData = null;
    let membersMap = {};
    let locationsData = [];
    let alertsCache = [];
    let selectedAlertCity = '臺北市';
    let selectedWeatherCity = localStorage.getItem(STORAGE_KEYS.WEATHER_CITY) || '臺北市';
    let currentTab = 'inventory';
    let invSubMode = 'character';
    let currentChar = '';
    let myChar = localStorage.getItem(STORAGE_KEYS.MY_CHAR) || '';
    let onlyMissingFilter = false;
    let collapsedCats = JSON.parse(localStorage.getItem(STORAGE_KEYS.COLLAPSED) || '{}');
    let offlineQueue = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || '[]');


    let mapInstance = null, mapInitialized = false, markersLayer = null, aedLayer = null, routeLayer = null, userPos = null, userMarker = null;
    let aedsData = JSON.parse(localStorage.getItem('camp_aeds_cache_v20') || '[]');


    // 版本號（② #29）：升版改 APP_VERSION，畫面標籤、網頁標題與 Service Worker 快取名稱都從這裡來；index.html 裡 css、js 網址的 ?v= 也要改成同一個版號（v3.0 拆檔，CI 會檢查兩邊一致）
    const APP_VERSION = 'v2.9.41';
    (function showAppVersion() {
      const pill = document.getElementById('app-version-pill');
      if (pill) pill.textContent = APP_VERSION;
      document.title = document.title + ' ' + APP_VERSION;
    })();

    // 重新開頁時，若止血帶正在計時就接著更新畫面（② #34）
    if (tqStartMs) updateTourniquetUI();
    // 手機切到背景時計時器會變慢，回到前景馬上更新（工程顧問）
    document.addEventListener('visibilitychange', () => { if (!document.hidden && tqStartMs) updateTourniquetUI(); });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js?v=' + encodeURIComponent(APP_VERSION)).catch(() => {});
    }


    window.addEventListener('online', () => {
      updateNetworkUI();
      renderSnapshotCard();
      if (isEmergencyMode && emStatusIdle) setEmStatus();
      showToast('🌐 網路已恢復，自動同步暫存資料...', 'success');
      flushOfflineQueue();
    });
    window.addEventListener('offline', () => {
      updateNetworkUI();
      renderSnapshotCard();
      if (isEmergencyMode && emStatusIdle) setEmStatus();
      showToast('🟠 目前處於離線模式，變更將暫存於本機', 'warn');
    });


        let isEmergencyMode = localStorage.getItem('camp_emergency_mode') === '1';


    function applyEmergencyModeUI( navigateNow = false ) {
      const btn = document.getElementById('btn-emergency-mode');
      document.body.classList.toggle('emergency-mode', isEmergencyMode);
      document.documentElement.classList.toggle('fs-up', !isEmergencyMode); // 預設字級 115% 只用在平時模式
      if (btn) {
        btn.classList.toggle('active', isEmergencyMode);
        btn.innerText = isEmergencyMode ? '✖ 結束應變' : '🆘 緊急應變';
      }
      if (!isEmergencyMode) document.body.classList.remove('em-away');
      if (isEmergencyMode && navigateNow) {
        switchTab('guide');
        setGuideSubMode('sop');
      }
    }


    function toggleEmergencyMode() {
      isEmergencyMode = !isEmergencyMode;
      localStorage.setItem('camp_emergency_mode', isEmergencyMode ? '1' : '0');
      applyEmergencyModeUI(true);
      if (isEmergencyMode) {
        setEmStatus();
      } else {
        setGuideSubMode('live'); // 退出緊急模式時重設情報子分頁回「即時情報」
        switchTab('inventory');
        showToast('已結束應變，回到平時模式。想緩一緩，可以到「營地」的營火靜心。', 'success');
        if (navigator.onLine && getGasUrl()) syncWithServer(false);
        ensurePersist(); // 緊急模式中不要求保留資料，離開時補做（工程顧問 PR 49）
      }
    }


    // 單一結束鍵：按住 2 秒才結束，手抖誤觸不會跳出緊急模式（U-06）
    // 注意：#btn-em-end 不可加 onclick，否則點一下就會結束應變
    const EM_END_HOLD_MS = 2000;
    function setupEmEndButton() {
      const btn = document.getElementById('btn-em-end');
      if (!btn) return;
      let timer = null;
      let countdown = null;
      const start = (e) => {
        if (e.type === 'keydown' && (e.repeat || (e.key !== 'Enter' && e.key !== ' '))) return;
        e.preventDefault();
        if (timer) return;
        btn.classList.add('holding');
        if (e.pointerId !== undefined && btn.setPointerCapture) btn.setPointerCapture(e.pointerId);
        const t0 = Date.now();
        const tick = () => setEmStatus(`繼續按住，還剩 ${Math.max(1, Math.ceil((EM_END_HOLD_MS - (Date.now() - t0)) / 1000))} 秒`);
        tick(); countdown = setInterval(tick, 250);
        timer = setTimeout(() => { timer = null; clearInterval(countdown); btn.classList.remove('holding'); if (isEmergencyMode) toggleEmergencyMode(); }, EM_END_HOLD_MS);
      };
      const cancel = () => {
        if (!timer) return;
        clearTimeout(timer); clearInterval(countdown); timer = null; btn.classList.remove('holding');
        setEmStatus('請按住右上角「結束應變」不放，約 2 秒。');
      };
      btn.addEventListener('pointerdown', start);
      // 手指稍微滑出不取消（已 setPointerCapture），只有放開或被系統中斷才取消（使用者顧問）
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => btn.addEventListener(t, cancel));
      btn.addEventListener('keydown', start);
      btn.addEventListener('keyup', cancel);
      btn.addEventListener('contextmenu', e => e.preventDefault());
      document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
    }

    window.onload = () => {
      applyEmergencyModeUI(false);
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


      const cachedInv = localStorage.getItem(STORAGE_KEYS.DATA) || localStorage.getItem('camp_inventory_cache_v18');
      const cachedMem = localStorage.getItem(STORAGE_KEYS.MEMBERS) || localStorage.getItem('camp_members_cache_v18');
      const cachedLoc = localStorage.getItem(STORAGE_KEYS.LOCATIONS) || localStorage.getItem('camp_locations_cache_v18');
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


      if (cachedInv) {
        globalData = JSON.parse(cachedInv);
        if (cachedMem) membersMap = JSON.parse(cachedMem);
        if (cachedLoc) locationsData = JSON.parse(cachedLoc);
        selectInitialCharacter();
        renderParty();
        renderInventory();
        renderCampTab();
      }


      initDataKeep();
      loadPlacePhotosFromDb();
      setupEmEndButton();
      if (isEmergencyMode) setEmStatus();
      if (!getGasUrl()) {
        // 緊急模式優先：沒設雲端也要留在緊急頁（D-05），不跳到營地、不提示設定
        if (isEmergencyMode) { switchTab('guide'); setGuideSubMode('sop'); }
        else {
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
        if (isEmergencyMode) {
          switchTab('guide');
          setGuideSubMode('sop');
        }
        if (navigator.onLine) {
          syncWithServer(false);
          fetchNcdrAlerts(false);
        }
      }
    };


    function toggleInfoSection(secId) {
      const body = document.getElementById(secId);
      const arrow = document.getElementById(secId + '-arrow');
      const isHidden = body.style.display === 'none';
      body.style.display = isHidden ? 'block' : 'none';
      if (arrow) arrow.innerText = isHidden ? '▼' : '▶';
    }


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


    function renderAvatarHTML(val, isBuddy = false) {
      if (val && val.startsWith('data:image/')) {
        return `<img src="${escapeHtml(val)}" class="${isBuddy ? 'buddy-img' : 'avatar-img'}" alt="頭像">`;
      }
      return val ? escapeHtml(val) : (isBuddy ? '🐾' : '🧑');
    }


    function getGasUrl() {
      return localStorage.getItem(STORAGE_KEYS.GAS_URL) || DEFAULT_GAS_URL;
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


    // 緊急模式不用浮動提示：訊息寫進固定佔位的狀態列，永遠不疊在撥號鍵上（進度表 #6）
    let emStatusTimer = null;
    let emStatusIdle = true;

    function setEmStatus(msg, type = 'info') {
      const el = document.getElementById('em-status');
      if (!el) return;
      clearTimeout(emStatusTimer);
      emStatusIdle = !msg;
      el.textContent = msg || getEmIdleStatus();
      // 一般訊息 10 秒後回到閒置狀態；錯誤訊息保留到下一則訊息出現
      if (msg && type !== 'error') emStatusTimer = setTimeout(() => setEmStatus(), 10000);
    }
    // 緊急頁的功能用這個回報結果；平時模式照舊用浮動提示
    function emNotify(msg, type = 'info') {
      if (isEmergencyMode) setEmStatus(msg, type); else showToast(msg, type);
    }
    function getEmIdleStatus() {
      // 用語由災防顧問定稿：App 只知道有沒有上網，不知道通話訊號，所以不保證撥號
      return navigator.onLine ? '有網路，可以查最近的 AED 和導航。' : '目前沒有網路。定位、哨音仍能用；撥號要看手機訊號，打不通請改撥 112。';
    }

    // opts.sticky：「資料沒存到」這類通知不自動消失，點一下才關（使用者顧問 #31）
    function showToast(msg, type = 'info', opts = {}) {
      if (isEmergencyMode) return; // 緊急模式不顯示浮動提示（工程諮詢：背景訊息不可蓋掉緊急提示）
      const container = document.getElementById('toast-container');
      const toast = document.createElement('div');
      toast.className = `toast ${type}`;
      // 畫面上最多 1 則 sticky 加 1 則一般提示（美術顧問 PR 49、工程顧問）：新的一般提示只取代舊的一般提示
      container.querySelectorAll('.toast:not(.toast-sticky)').forEach(t => t.remove());
      if (opts.sticky) {
        container.querySelectorAll('.toast-sticky').forEach(t => t.remove()); // 只留最新一張，避免疊滿畫面（使用者顧問複審）
        toast.classList.add('toast-sticky');
        toast.innerText = msg + '（點一下關閉）';
        toast.addEventListener('click', () => toast.remove());
        container.appendChild(toast);
        return;
      }
      toast.innerText = msg;
      container.appendChild(toast);
      setTimeout(() => { toast.remove(); }, 2800);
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
    function writeFailToast(err, fallbackMsg) {
      if (err && err.code === 'AUTH') {
        const d = err.data || {};
        if (d.locked || d.pinNotSet) showToast('⚠️ ' + err.message + '。這次的修改先存在這支手機，等雲端可以用了，按「同步」才會送出。', 'warn', { sticky: true });
        else showToast(PIN_WRONG_WRITE_MSG, 'warn', { sticky: true });
        return;
      }
      if (fallbackMsg) showToast(fallbackMsg, 'warn');
    }

    async function postToGas(payload) {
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
      const slowTimer = setTimeout(() => showToast(GAS_WRITE_SLOW_MSG), GAS_WRITE_SLOW_MS);
      const unsureTimer = setTimeout(() => { unsureShown = true; showToast(GAS_WRITE_UNSURE_MSG, 'warn', { sticky: true }); }, GAS_WRITE_UNSURE_MS);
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


    // manual：使用者自己按「同步」或「待同步」標籤。通行碼被拒絕過時，只有手動才會再試一次（工程顧問）。
    async function flushOfflineQueue(manual = false) {
      if (offlineQueue.length === 0 || !navigator.onLine || !getGasUrl()) return;
      if (manual) clearPinRejected();
      else if (isPinRejected()) return;
      // 舊版留下、沒有編號的待傳資料，先補上並存起來，這次沒送成功下次也用同一個編號
      if (offlineQueue.some(q => !q.reqId)) {
        offlineQueue.forEach(ensureReqId);
        localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(offlineQueue));
      }
      const toSend = [...offlineQueue];
      try {
        const res = await postToGas({ action: 'batchSync', actions: toSend });
        // 物資名稱要在雲端資料覆蓋本機之前查好
        const skipped = Array.isArray(res.skipped) ? res.skipped : [];
        const oldItems = (globalData && globalData.items) || [];
        const nameOfRow = row => { const it = oldItems.find(i => i.row === row); return (it && it.name) || '1 項物資'; }; // 查不到時不顯示列號（工程顧問）
        // 地點的動作（v2.9.30）另外提示，不顯示後端原文（可能是英文系統訊息，U-03）
        const placeSkipped = skipped.filter(sk => sk && PLACE_QUEUE_ACTIONS.includes(sk.action));
        const otherSkipped = skipped.filter(sk => isOtherSkipped(sk));
        const itemSkipped = skipped.filter(sk => !(sk && PLACE_QUEUE_ACTIONS.includes(sk.action)) && !isOtherSkipped(sk));
        const msgs = [];
        if (itemSkipped.length) msgs.push(syncSkippedBatchMessage(itemSkipped, toSend.length - placeSkipped.length - otherSkipped.length, nameOfRow));
        if (placeSkipped.length) msgs.push(`⚠️ 離線時改的存放地點有 ${placeSkipped.length} 筆沒有存到雲端：可能家人已經刪掉或改過那個地點。已重新同步，請確認地點清單後再改一次。`);
        if (otherSkipped.length) msgs.push(otherSkippedMessage(otherSkipped));
        const skippedMsg = msgs.join('\n');
        offlineQueue = [];
        localStorage.setItem(STORAGE_KEYS.QUEUE, '[]');
        updatePendingBadge();
        if (res.inventory) { globalData = res.inventory; localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData)); }
        setSnapshotsData(res.snapshots);
        if (res.members) { membersMap = res.members; localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); }
        if (res.locations) { locationsData = res.locations; localStorage.setItem(STORAGE_KEYS.LOCATIONS, JSON.stringify(locationsData)); }
        if (res.contacts) { contactsData = res.contacts; localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData)); }
        setPlacesData(res.places);
        localStorage.setItem(STORAGE_KEYS.LAST_SYNC, res.serverTime || new Date().toISOString());
        updateLastSyncText();
        renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
        if (currentTab === 'map') renderMapLocations();
        if (skippedMsg) showToast(skippedMsg, 'warn', { sticky: true });
        else showToast(`✅ 已補傳 ${toSend.length} 筆離線變更`, 'success');
      } catch (err) {
        writeFailToast(err, '⚠️ 部分離線資料補傳失敗，稍後再試');
      }
    }


    function switchTab(tab) {
      currentTab = tab;
      updateEmAway();
      ['inventory', 'map', 'guide', 'camp'].forEach(t => {
        document.getElementById('tab-' + t).style.display = (t === tab) ? 'block' : 'none';
        document.getElementById('nav-' + t).classList.toggle('active', t === tab);
      });
      document.getElementById('fab-group').style.display = (tab === 'inventory') ? 'flex' : 'none';
      if (tab === 'map') { try { initMapIfNeeded(); } catch (e) { emNotify('地圖暫時打不開，請依清單上的方向和距離前往。', 'error'); } } // 地圖程式庫沒載入時不困住人（工程顧問）
      if (tab === 'guide') initGuideTab();
      if (tab === 'camp') renderCampTab();
    }


    function setInvSubMode(mode) {
      invSubMode = mode;
      document.getElementById('btn-sub-char').classList.toggle('active', mode === 'character');
      document.getElementById('btn-sub-item').classList.toggle('active', mode === 'item');
      updateOtherCharBanner();
      renderParty(); renderInventory();
    }


    
    
    // ================= 離線高頻求救哨音 (Web Audio API) =================
    let audioCtx = null;
    let whistleTimer = null;
    let activeWhistleMode = '';


    function playTone(durationMs) {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(3000, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.95, audioCtx.currentTime);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + durationMs / 1000);
    }


    function stopWhistle() {
      if (whistleTimer) { clearTimeout(whistleTimer); whistleTimer = null; }
      activeWhistleMode = '';
      const sosBtn = document.getElementById('btn-whistle-sos');
      const pulseBtn = document.getElementById('btn-whistle-pulse');
      const stEl = document.getElementById('whistle-status');
      if (sosBtn) sosBtn.classList.remove('active');
      if (pulseBtn) pulseBtn.classList.remove('active');
      if (stEl) stEl.innerText = '目前狀態：待機中';
    }


    function toggleWhistle(mode) {
      if (activeWhistleMode === mode) { stopWhistle(); return; }
      stopWhistle();
      activeWhistleMode = mode;
      document.getElementById(mode === 'sos' ? 'btn-whistle-sos' : 'btn-whistle-pulse').classList.add('active');
      document.getElementById('whistle-status').innerText =
        mode === 'sos' ? '🔊 發聲中：SOS 摩斯密碼循環（・・・－－－・・・）' : '🔊 發聲中：高頻間歇長哨音循環';


      if (mode === 'pulse') {
        const loopPulse = () => {
          if (activeWhistleMode !== 'pulse') return;
          playTone(800);
          whistleTimer = setTimeout(loopPulse, 1600);
        };
        loopPulse();
      } else {
        // SOS pattern: ... --- ...
        const seq = [180, 120, 180, 120, 180, 320, 500, 140, 500, 140, 500, 320, 180, 120, 180, 120, 180, 1100];
        let step = 0;
        const loopSos = () => {
          if (activeWhistleMode !== 'sos') return;
          const dur = seq[step];
          if (step % 2 === 0) playTone(dur);
          step = (step + 1) % seq.length;
          whistleTimer = setTimeout(loopSos, dur);
        };
        loopSos();
      }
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
        '4. 依離線地圖規劃路線避開危險建物前往集合點',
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


    
    // ================= 黃金 4 分鐘急救處置卡 + 110BPM CPR 節拍器 =================
    let cprMetroTimer = null;


    function setFirstAidTab(tab) {
      ['cpr', 'bleed', 'choke'].forEach(k => {
        const p = document.getElementById('fa-pane-' + k);
        if (p) p.style.display = (k === tab) ? 'block' : 'none';
      });
      document.querySelectorAll('#fa-tab-chips .city-chip').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-fa') === tab);
      });
    }


    function playCprClick() {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.85, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.075);


      const btn = document.getElementById('btn-cpr-metro');
      if (btn) {
        btn.classList.add('beat');
        setTimeout(() => btn.classList.remove('beat'), 140);
      }
    }


    function toggleCprMetronome() {
      const btn = document.getElementById('btn-cpr-metro');
      if (cprMetroTimer) {
        clearInterval(cprMetroTimer);
        cprMetroTimer = null;
        if (btn) {
          btn.classList.remove('beat');
          btn.innerText = '💓 啟動 110 下/分 CPR 壓胸聲音節拍器';
        }
        return;
      }
      // 110 BPM = 60000 / 110 ≈ 545 ms per beat
      stopWhistle();
      if (btn) btn.innerText = '⏹️ 停止 CPR 節拍器（目前 110 下/分・請跟著節奏壓胸）';
      playCprClick();
      cprMetroTimer = setInterval(playCprClick, 545);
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


    // 定位失敗改用白話並告訴下一步，不顯示英文系統錯誤（U-03）
    // 出處（D-03）：內政部消防署〈緊急報案宣導〉（報案須告知事故地點）https://www.nfa.gov.tw/kid/index.php?code=list&flag=detail&ids=659&article_id=1288 。
    // 「門牌、路口或明顯地標」是依此原則寫成的白話說明，經災防顧問審閱（2026-11-18）。
    function gpsErrorText(err) {
      const head = '報案時請說出門牌、路口或明顯地標。';
      if (err && err.code === 1) return head + '手機沒有允許這個 App 使用定位，可以到手機設定打開定位權限。';
      if (err && err.code === 3) return head + '定位太久沒有回應，可以到空曠處再按一次「更新座標」。';
      return head + '現在收不到定位訊號，可以到空曠處再試一次。';
    }

    // 所有定位都經過這裡，一併記下取得時間與誤差，求救簡訊才寫得出「幾點定位、誤差多少」（工程顧問開工諮詢必改）
    function setUserPos(pos) {
      let ts = Number(pos && pos.timestamp);
      if (ts > Date.now() + 60000) ts = Date.now(); // 少數手機回傳的時間比現在晚很多，改用手機時間（工程顧問）
      userPos = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        acc: isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        ts: ts > 0 ? ts : null,
        time: new Date(ts > 0 ? ts : Date.now()).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      };
      return userPos;
    }

    // 按複製時重新定位一次，最多等 6 秒（D-06）；失敗或逾時就沿用舊座標
    function refreshUserPosQuick() {
      return new Promise(resolve => {
        if (!navigator.geolocation) return resolve(false);
        let done = false;
        const finish = ok => { if (!done) { done = true; resolve(ok); } };
        setTimeout(() => finish(false), 6000);
        navigator.geolocation.getCurrentPosition(pos => { setUserPos(pos); finish(true); }, () => finish(false),
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 });
      });
    }

    const SOS_POS_STALE_MS = 5 * 60 * 1000;    // 超過 5 分鐘就寫「這是 N 分鐘前的位置」（災防顧問定）
    const SOS_POS_REFRESH_MS = 2 * 60 * 1000;  // 超過 2 分鐘，按複製時先重新定位
    const SOS_ACC_POOR_M = 100;                // 誤差超過 100 公尺寫「誤差較大」

    // 求救簡訊文字（用語由災防、使用者顧問定稿：proposals/sos-sms-coord.md 第八、九節）
    function buildSosText(nowMs) {
      const mainChars = (globalData && globalData.characters)
        ? globalData.characters.filter(n => !['pack', 'light', 'base'].includes(getMemberVisual(n).memberType))
        : [];
      const needCare = mainChars.filter(n => ['assist', 'carry'].includes(getMemberVisual(n).mobility));
      // App 不知道求救當下誰在身邊，所以寫「至少」與「不一定都在我身邊」（災防、使用者顧問）
      const people = `家庭成員至少 ${mainChars.length || 1} 人（不一定都在我身邊` + (needCare.length ? `；行動需要人幫忙：${needCare.join('、')}` : '') + '）';
      const ending = '如果我沒接電話，請幫我打 119，並把這則簡訊告訴他們。';

      if (userPos && isFinite(userPos.lat) && isFinite(userPos.lng)) {
        const lat = userPos.lat.toFixed(6), lng = userPos.lng.toFixed(6);
        const notes = [];
        if (!userPos.ts) notes.push('定位時間不明，位置可能已經改變');
        else if (nowMs - userPos.ts > SOS_POS_STALE_MS) notes.push(`${formatAlertTime(new Date(userPos.ts).toISOString())} 定位，這是 ${Math.floor((nowMs - userPos.ts) / 60000)} 分鐘前的位置`); // 保留絕對時間：收到的人可能晚點才看（災防顧問）
        else notes.push(`${formatAlertTime(new Date(userPos.ts).toISOString())} 定位`);
        if (userPos.acc != null) notes.push(userPos.acc > SOS_ACC_POOR_M ? `誤差較大，約 ${userPos.acc} 公尺` : `誤差約 ${userPos.acc} 公尺`);
        // 第一行先讓人看出是求救，通知預覽才不會只看到網址（使用者顧問 PR #22 必改）
        return [
          '【緊急求救】請點連結看我的位置：',
          `https://maps.google.com/?q=${lat},${lng}`,
          `北緯 ${lat}，東經 ${lng}（${notes.join('，')}）`,
          people,
          ending
        ].join('\n');
      }
      // 沒有定位：集合點只寫名稱、不附座標，避免被當成目前位置（災防顧問 Q2）
      const lines = ['【緊急求救】目前無法取得 GPS 座標，請打電話或傳訊息問我在哪裡。'];
      const rally = (locationsData && locationsData.length > 0 && locationsData[0].name) ? String(locationsData[0].name) : '';
      if (rally) lines.push(`家庭約定的集合點是：${rally}（我不一定在那裡）`);
      lines.push(people, ending);
      return lines.join('\n');
    }

    function refreshSosGps() {
      const disp = document.getElementById('sos-coord-display');
      const meta = document.getElementById('sos-coord-meta');
      if (!navigator.geolocation) {
        disp.innerText = '此裝置不支援 GPS';
        return;
      }
      disp.innerText = '衛星定位讀取中...';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserPos(pos);
          disp.innerText = `${userPos.lat.toFixed(6)}, ${userPos.lng.toFixed(6)}`; disp.classList.remove('pending');
          meta.innerText = (userPos.acc != null ? `精準度約 ±${userPos.acc} 公尺 ・ ` : '') + `更新於 ${userPos.time}`;
          emNotify('✅ 已更新目前報案座標', 'success');
        },
        (err) => {
          disp.innerText = '還沒取得位置'; disp.classList.add('pending');
          meta.innerText = gpsErrorText(err);
          // 定位卡內已顯示原因，平時模式也不再跳浮動提示，免得疊在文字框上（美術顧問 PR 49）
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }


    // iPhone 的 Safari 只在「剛按下按鈕」時允許寫剪貼簿，所以一按就要呼叫剪貼簿（工程顧問 PR #22 必改）：
    // 需要重新定位時，用 ClipboardItem 先佔住剪貼簿、內容等定位後再給；不支援就先用現有座標複製，背景更新後請人再按一次
    let sosCopyBusy = false;
    // #33 複製失敗的備援：不用 prompt()（單行、會擋住緊急頁），改在四大鍵下方顯示唯讀文字框
    // 原本規劃放在定位卡內，但 360×640 實測會把「立即報案求救」推出畫面，所以移到四大鍵下方（使用者顧問）
    const SOS_COPY_FAIL_MSG = '沒辦法自動複製。請長按下面的文字，選「全選」，再選「拷貝」或「複製」，然後貼到簡訊或 LINE。';
    function showSosCopyFallback(text) {
      const box = document.getElementById('sos-copy-fallback');
      const ta = document.getElementById('sos-copy-text');
      if (!box || !ta) return;
      ta.value = text;
      const hint = document.getElementById('sos-copy-hint');
      if (hint) hint.textContent = SOS_COPY_FAIL_MSG; // 捲到文字框時狀態列已在畫面外，框上方再寫一次（災防顧問 PR 49）
      box.hidden = false;
      try {
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(0, ta.value.length); // iPhone 的 select() 有時不反白（工程顧問）
      } catch (e) {}
      try { box.scrollIntoView({ block: 'nearest' }); } catch (e) {} // 不把頁面捲到頂（美術顧問）
      if (isEmergencyMode) setEmStatus(SOS_COPY_FAIL_MSG, 'warn'); // 平時模式不再跳浮動提示，免得蓋住文字框（美術顧問 PR 49）
    }
    function hideSosCopyFallback() {
      const box = document.getElementById('sos-copy-fallback');
      if (box) box.hidden = true;
    }
    function copySosCoord() {
      if (sosCopyBusy) return; // 等待定位中再按一次就略過
      const needRefresh = !userPos || !userPos.ts || Date.now() - userPos.ts > SOS_POS_REFRESH_MS;
      const okMsg = '📋 已複製求救簡訊，可以直接貼到簡訊或 LINE。可以在後面補上受傷情形和在幾樓。';
      const fallback = (text) => showSosCopyFallback(text);
      const clip = navigator.clipboard;
      if (!needRefresh) {
        const text = buildSosText(Date.now());
        if (!clip || !clip.writeText) return fallback(text);
        clip.writeText(text).then(() => { hideSosCopyFallback(); emNotify(okMsg, 'success'); }, () => fallback(text));
        return;
      }
      sosCopyBusy = true;
      emNotify('正在更新位置，最多 6 秒…');
      const textPromise = refreshUserPosQuick().then(() => buildSosText(Date.now()));
      const done = () => { sosCopyBusy = false; };
      if (clip && clip.write && typeof ClipboardItem !== 'undefined') {
        let item;
        try {
          item = new ClipboardItem({ 'text/plain': textPromise.then(t => new Blob([t], { type: 'text/plain' })) });
        } catch (e) { item = null; }
        if (item) {
          clip.write([item])
            .then(() => { hideSosCopyFallback(); emNotify(okMsg, 'success'); }, () => textPromise.then(fallback))
            .finally(done);
          return;
        }
      }
      // 不支援 ClipboardItem：先用現有資料立刻複製（文字會寫幾分鐘前），位置更新後請人再按一次
      const nowText = buildSosText(Date.now());
      const beforeTs = userPos && userPos.ts;
      const copyNow = (clip && clip.writeText) ? clip.writeText(nowText) : Promise.reject();
      copyNow.then(() => { hideSosCopyFallback(); emNotify(okMsg, 'success'); }, () => fallback(nowText));
      textPromise.then(() => {
        if (userPos && userPos.ts && userPos.ts !== beforeTs) emNotify('位置已更新，請再按一次「複製求救簡訊」，簡訊會用新的位置。');
      }).finally(done);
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


    function renderSosInlineAeds() {
      const box = document.getElementById('sos-inline-aed-box');
      if (!box) return;
      const refPos = userPos || (locationsData && locationsData[0] ? { lat: locationsData[0].lat, lng: locationsData[0].lng } : { lat: 25.0330, lng: 121.5430 });
      const pool = (aedsData && aedsData.length > 0) ? aedsData : Object.values(aedsByLocCache || {}).flat();
      if (!pool || pool.length === 0) {
        box.innerHTML = '<div style="color:var(--text-muted);">尚無快取之 AED 資料，請點右上角「🔁 更新」或平時先於地圖預載離線包。</div>';
        return;
      }
      const sorted = pool.map(a => ({
        ...a,
        d: Math.round(calcDistanceMeters(refPos.lat, refPos.lng, a.lat, a.lng)),
        brng: calcBearingText(refPos.lat, refPos.lng, a.lat, a.lng)
      })).sort((x, y) => x.d - y.d).slice(0, 3);


      box.innerHTML = sorted.map((a, idx) => `
        <div class="em-aed-item">
          <div class="em-aed-name"><strong>${idx + 1}. ${escapeHtml(a.name)}</strong> <span class="em-aed-place">(${escapeHtml(a.place || '現場標示')})</span></div>
          <div class="em-aed-row2">
            <span class="em-aed-dir">${escapeHtml(a.brng)} ${Number(a.d)}m</span>
            <button class="em-nav-btn" onclick="openAedNavigation(${Number(a.lat)}, ${Number(a.lng)})">導航（開地圖）</button>
          </div>
        </div>
      `).join('');
    }


    // AED 導航：不結束緊急模式，交給手機的地圖 App；沒網路時，上面的方位與距離仍可用（工程諮詢必改 1，方案 a）
    function openAedNavigation(lat, lng) {
      if (!isFinite(lat) || !isFinite(lng)) return;
      // 沒網路時照樣開啟：手機地圖 App 可能有離線地圖（災防顧問建議）
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`, '_blank', 'noopener');
      if (navigator.onLine) emNotify('🧭 已開啟地圖導航。回到這個 App 仍是緊急模式。');
      else emNotify('沒有網路，地圖可能打不開。打不開時，請依清單上的方向和距離前往。', 'error');
    }

    // 緊急模式中，使用者自己按去別頁（例如集合點的地圖、醫療卡）照常可以，
    // 但只要不在緊急頁，底部就出現「回到緊急頁」（災防顧問必改 2；工程顧問 PR #19 必改：情報分頁的其他子頁也算離開）
    let currentGuideSubMode = 'live';
    function updateEmAway() {
      const onSop = currentTab === 'guide' && currentGuideSubMode === 'sop';
      document.body.classList.toggle('em-away', isEmergencyMode && !onSop);
    }

    function setGuideSubMode(mode) {
      currentGuideSubMode = mode;
      if (mode === 'sop') {
        renderTimelineChecklist();
        updateTourniquetUI();
        renderSosInlineAeds();
        if (!userPos) refreshSosGps();
      }
      if (mode === 'plan') {
        renderPlanTab();
      }
      ['live', 'sop', 'plan'].forEach(k => {
        const b = document.getElementById('btn-guide-' + k);
        const p = document.getElementById('guide-' + k + '-pane');
        if (b) b.classList.toggle('active', k === mode);
        if (p) p.style.display = (k === mode) ? 'block' : 'none';
      });
      updateEmAway();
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


    function inferDefaultPackRole(charName, savedType) {
      if (charName === '家庭儲備' || savedType === 'base') return 'base';
      if (charName.endsWith('+') || savedType === 'light' || savedType === 'pack') return 'light';
      return 'main';
    }


    function getMemberVisual(charName) {
      const raw = membersMap[charName] || { avatar: '🧑', buddy: '🐾', blood: '', medical: '', iceContact: '', rallyNote: '', memberType: '', mobility: 'self', firstAidSkill: '' };
      const role = inferDefaultPackRole(charName, raw.memberType);
      const localH = localHealthMap[charName] || {};
      return {
        ...raw,
        memberType: role,
        blood: localH.blood || decryptField(raw.blood) || '',
        medical: localH.medical || decryptField(raw.medical) || '',
        rallyNote: localH.rallyNote || decryptField(raw.rallyNote) || ''
      };
    }


    function maskText(str) {
      if (!str) return '';
      if (privacyRevealed || !getUiPin()) return str;
      if (str.length <= 2) return '**';
      return str.slice(0, 2) + '***' + str.slice(-1);
    }


    function maskPhone(phone) {
      if (!phone) return '';
      if (privacyRevealed || !getUiPin()) return phone;
      return phone.replace(/(\d{2,4})[-\s]?(\d{2,4})[-\s]?(\d{2,4})/, '$1-***-$3');
    }


    function togglePrivacyReveal() {
      if (privacyRevealed) {
        privacyRevealed = false;
        renderPlanTab();
        showToast('🔒 已重新遮罩隱私資訊', 'info');
        return;
      }
      const uiPin = getUiPin();
      if (uiPin) {
        const entered = prompt('🔒 請輸入畫面防窺 PIN 碼以展開完整醫療與聯絡資料：');
        if (entered === null) return;
        if (entered.trim() !== uiPin) { emNotify('❌ PIN 碼錯誤', 'error'); return; }
      }
      privacyRevealed = true;
      renderPlanTab();
    }


    function renderPlanTab() {
      const stEl = document.getElementById('privacy-status-text');
      const btnEl = document.getElementById('btn-toggle-privacy');
      if (stEl && btnEl) {
        const hasPin = !!getUiPin();
        if (!hasPin) {
          stEl.innerText = '尚未設定畫面 PIN 碼（可至「🏕️ 營地」設定 4 位數防窺鎖）';
          btnEl.style.display = 'none';
        } else {
          btnEl.style.display = 'inline-block';
          stEl.innerText = privacyRevealed ? '🔓 已暫時解鎖顯示完整個資' : '🔒 已遮罩醫療與電話資訊（點擊按鈕輸入 PIN 碼解鎖）';
          btnEl.innerText = privacyRevealed ? '🔒 立即遮罩' : '🔓 顯示完整個資';
        }
      }
      renderFamilyIdCards();
      renderContactsGraph();
      renderRallyHierarchy();
      loadDecisionAndReunify();
      renderDrillStatus();
    }


    function renderFamilyIdCards() {
      const box = document.getElementById('family-idcards-box');
      if (!box) return;
      if (!globalData || !globalData.characters || !globalData.characters.length) {
        box.innerHTML = '<div style="color:var(--text-muted);">尚未載入成員資料</div>';
        return;
      }
      const mainChars = globalData.characters.filter(name => getMemberVisual(name).memberType === 'main');
      if (mainChars.length === 0) {
        box.innerHTML = '<div style="color:var(--text-muted);">目前無主要成員防災卡（所有項目皆標記為備用背包）</div>';
        return;
      }
      const mobLabels = { self: '🚶 自行行動', assist: '🤝 需攙扶', carry: '🦽 輪椅／抬送' };
      box.innerHTML = mainChars.map(name => {
        const m = getMemberVisual(name);
        const bloodShow = m.blood ? escapeHtml(maskText(m.blood)) : '';
        const medShow = m.medical ? escapeHtml(maskText(m.medical)) : '<span style="color:var(--text-muted);">未填寫</span>';
        const noteShow = m.rallyNote ? escapeHtml(maskText(m.rallyNote)) : '<span style="color:var(--text-muted);">未填寫</span>';
        return `
          <div class="id-card">
            <div class="id-card-header">
              <div style="display:flex; align-items:center; gap:6px; font-size:0.95rem; font-weight:800; color:var(--primary-dark); flex-wrap:wrap;">
                <span>${renderAvatarHTML(m.avatar, false)}</span>
                <span>${escapeHtml(name)}</span>
                ${bloodShow ? `<span style="background:#F7E3DC; color:var(--danger); padding:1px 7px; border-radius:10px; font-size:0.74rem;">🩸 ${bloodShow}</span>` : ''}
                <span class="badge-pill badge-mob">${mobLabels[m.mobility] || '🚶 自行行動'}</span>
                ${(m.firstAidSkill || '').includes('cpr') ? '<span class="badge-pill badge-cpr">💓 會CPR</span>' : ''}${(m.firstAidSkill || '').includes('bousai') ? '<span class="badge-pill badge-mob">🦺 防災士</span>' : ''}
              </div>
              <div style="display:flex; gap:4px;">
                <button class="btn btn-muted" style="padding:3px 7px; font-size:0.72rem;" data-act="edit-member" data-name="${escapeHtml(name)}">✏️ 編輯</button>
                <button class="btn btn-warn" style="padding:3px 7px; font-size:0.72rem;" data-act="hide-member" data-name="${escapeHtml(name)}" title="標記為備用背包（保留物資紀錄但不列防災卡）">🚫 移出</button>
              </div>
            </div>
            <div><strong>💊 過敏／常用藥：</strong>${medShow}</div>
            <div style="margin-top:2px;"><strong>🩺 醫療與照顧備註：</strong>${noteShow}</div>
          </div>
        `;
      }).join('');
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


    function renderContactsGraph() {
      const box = document.getElementById('contacts-graph-box');
      if (!box) return;
      const groups = [
        { key: 'core', title: '🏠 核心家庭' },
        { key: 'relative', title: '🌳 親屬支援（跨縣市備援）' },
        { key: 'friend', title: '🤝 信任好友／在地鄰里' }
      ];
      if (!contactsData || contactsData.length === 0) {
        box.innerHTML = '<div style="font-size:0.84rem; color:var(--text-muted);">尚未建立緊急聯絡網。建議優先新增：① 外縣市親屬中繼聯絡人 ② 社區大樓管理室／保全專線 ③ 里長與隔壁熟識鄰居。</div>';
        return;
      }
      box.innerHTML = groups.map(g => {
        const list = contactsData.filter(c => (c.group || 'core') === g.key);
        if (list.length === 0) return '';
        return `
          <div class="contact-group">
            <div class="contact-group-title"><span>${g.title}（${list.length}）</span></div>
            ${list.map(c => {
              const cleanTel = (c.phone || '').replace(/[^\d+#*]/g, ''); // 撥號連結只留數字與 + # *
              return `
                <div class="contact-card">
                  <div style="min-width:0; flex:1;">
                    <div style="font-weight:800; font-size:0.9rem;">${escapeHtml(c.name)} <span class="badge-pill badge-pack">${escapeHtml(c.relation || '親友')}</span>${c.region ? `<span style="font-size:0.74rem; color:var(--text-muted); margin-left:4px;">📍${escapeHtml(c.region)}</span>` : ''}</div>
                    <div style="font-size:0.8rem; margin-top:2px;">📞 ${escapeHtml(maskPhone(c.phone || '未填電話'))}${c.note ? ` ・ <span style="color:var(--text-muted);">${escapeHtml(c.note)}</span>` : ''}</div>
                  </div>
                  <div style="display:flex; gap:4px; flex-shrink:0;">
                    ${cleanTel ? `<a href="tel:${cleanTel}" class="btn btn-primary" style="text-decoration:none; padding:4px 8px; font-size:0.74rem;">📞 撥打</a>` : ''}
                    <button class="btn btn-muted" style="padding:4px 7px; font-size:0.72rem;" data-act="edit-contact" data-id="${escapeHtml(c.id)}">✏️</button>
                    <button class="btn btn-danger" style="padding:4px 7px; font-size:0.72rem;" data-act="del-contact" data-id="${escapeHtml(c.id)}">🗑️</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }).join('');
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


    function renderRallyHierarchy() {
      const box = document.getElementById('rally-hierarchy-box');
      if (!box) return;
      if (!locationsData || locationsData.length === 0) {
        box.innerHTML = '<div style="font-size:0.84rem; color:var(--text-muted);">尚未設定集合點位，請至「🧭 地圖」新增 Plan A / B / C 集合點。</div>';
        return;
      }
      box.innerHTML = locationsData.map(loc => `
        <div class="rally-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <div>
              <strong>${escapeHtml(locTypeLabel(loc.type))}</strong>・<strong style="color:var(--primary-dark);">${escapeHtml(loc.name)}</strong>
              ${loc.note ? `<div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">備註：${escapeHtml(loc.note)}</div>` : ''}
            </div>
            <button class="btn btn-primary" style="padding:4px 8px; font-size:0.74rem; white-space:nowrap;" data-act="map-view" data-lat="${Number(loc.lat)}" data-lng="${Number(loc.lng)}">🧭 地圖查看</button>
          </div>
        </div>
      `).join('');
    }


    // P0-3: 止血帶計時器、螢幕 SOS 閃光、離線語音朗讀
    // 止血帶開始時刻：不是今天就加上日期（災防顧問建議）
    function formatTqTime(ms) {
      const d = new Date(ms);
      const hm = d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
    }

    // 計時中畫面要一直更新，重新開頁也要接著跑（② #34，災防顧問 PR 19 審查第四節第 3 點）
    function ensureTqTicking() {
      if (tqStartMs && !tqTimer) tqTimer = setInterval(updateTourniquetUI, 15000);
    }

    function updateTourniquetUI() {
      const disp = document.getElementById('tq-display');
      const btn = document.getElementById('btn-tq-toggle');
      const meta = document.getElementById('tq-meta');
      if (!disp || !btn) return;
      if (!tqStartMs) {
        disp.innerText = '尚未開始計時';
        btn.innerText = '⏱️ 開始計時';
        btn.classList.add('btn-danger'); btn.classList.remove('btn-muted');
        // 重置後保留原本的起始時刻，不自動消失，避免誤按重置後資訊救不回來（災防顧問必改）
        if (meta) meta.textContent = localStorage.getItem('camp_tq_last_reset') || TQ_META_DEFAULT;
        return;
      }
      ensureTqTicking();
      const elapsedMin = Math.floor((Date.now() - tqStartMs) / 60000);
      const over2h = elapsedMin >= TQ_WARN_MIN;
      disp.innerText = `起始 ${formatTqTime(tqStartMs)}（已綁紮 ${elapsedMin} 分鐘）`;
      btn.innerText = '⏱️ 計時中';
      // 計時中改成不搶眼的樣式，免得焦急時一直按（使用者顧問）
      btn.classList.add('btn-muted'); btn.classList.remove('btn-danger');
      // 超過 2 小時一律顯示警示；確認重置的 5 秒過了也回到警示，不回到平時說明（工程顧問）
      if (meta && !tqResetArmedUntil) {
        meta.textContent = over2h ? TQ_OVER_2H_MSG : TQ_META_DEFAULT;
        meta.classList.toggle('tq-meta-over', over2h);
      }
      if (over2h) maybeNotifyTqOver2h();
    }

    // 同一次計時只提醒一次；重開頁面時已超過 2 小時但還沒提醒過，也補提醒一次
    function maybeNotifyTqOver2h() {
      // 頁面還在載入時（例如開頁就已超過 2 小時），等載入完成、緊急頁狀態列就緒後再提醒；
      // 這裡若出錯會讓整段程式停掉，緊急頁就不能用（D-05），所以一律延後並包 try
      if (document.readyState !== 'complete') {
        window.addEventListener('load', () => setTimeout(maybeNotifyTqOver2h, 0), { once: true });
        return;
      }
      try { notifyTqOver2hNow(); } catch (e) {}
    }
    function notifyTqOver2hNow() {
      let done = '';
      try { done = localStorage.getItem(STORAGE_KEYS.TQ_OVER2H_NOTIFIED) || ''; } catch (e) {}
      if (done === String(tqStartMs)) return;
      try { localStorage.setItem(STORAGE_KEYS.TQ_OVER2H_NOTIFIED, String(tqStartMs)); } catch (e) {}
      // 平時模式用點一下才關的提示，避免被下一則一般提示蓋掉（工程顧問）
      if (isEmergencyMode) setEmStatus(TQ_OVER_2H_MSG, 'error');
      else showToast(TQ_OVER_2H_MSG, 'warn', { sticky: true });
    }


    function toggleTourniquetTimer() {
      if (tqStartMs) {
        // 第二次按不停止計時，只提示綁紮時間；只有「重置」能清掉
        ensureTqTicking();
        updateTourniquetUI();
        const elapsedMin = Math.floor((Date.now() - tqStartMs) / 60000);
        emNotify(`⏱️ 計時還在進行：止血帶 ${formatTqTime(tqStartMs)} 綁上，已過 ${elapsedMin} 分鐘。`, 'info');
        return;
      }
      tqStartMs = Date.now();
      localStorage.setItem('camp_tq_start_ms', String(tqStartMs));
      localStorage.removeItem('camp_tq_last_reset');
      updateTourniquetUI();
      emNotify('⏱️ 已開始記錄止血帶綁紮時間', 'error');
    }


    // 重置要在 5 秒內按兩次才清掉，避免誤按把要交給 119 的時間清掉（使用者、災防顧問必改）
    function resetTourniquetTimer() {
      const meta = document.getElementById('tq-meta');
      if (tqStartMs && Date.now() > tqResetArmedUntil) {
        tqResetArmedUntil = Date.now() + 5000;
        if (meta) meta.textContent = `要清掉 ${formatTqTime(tqStartMs)} 的紀錄，請在 5 秒內再按一次「重置」`;
        setTimeout(() => { if (tqResetArmedUntil && Date.now() >= tqResetArmedUntil) { tqResetArmedUntil = 0; updateTourniquetUI(); } }, 5100);
        return;
      }
      tqResetArmedUntil = 0;
      if (tqTimer) { clearInterval(tqTimer); tqTimer = null; }
      if (tqStartMs) {
        const elapsedMin = Math.floor((Date.now() - tqStartMs) / 60000);
        localStorage.setItem('camp_tq_last_reset', `已重置。原本綁紮起始 ${formatTqTime(tqStartMs)}（已綁 ${elapsedMin} 分鐘）`);
      }
      tqStartMs = 0;
      localStorage.removeItem('camp_tq_start_ms');
      try { localStorage.removeItem(STORAGE_KEYS.TQ_OVER2H_NOTIFIED); } catch (e) {}
      updateTourniquetUI();
    }


    function startScreenSosFlash() {
      const ov = document.getElementById('sos-flash-overlay');
      if (!ov) return;
      ov.style.display = 'flex';
      let on = false;
      sosFlashTimer = setInterval(() => {
        on = !on;
        ov.style.background = on ? '#FFFFFF' : '#000000';
        ov.style.color = on ? '#000000' : '#FFFFFF';
      }, 350);
    }


    function stopScreenSosFlash() {
      if (sosFlashTimer) { clearInterval(sosFlashTimer); sosFlashTimer = null; }
      const ov = document.getElementById('sos-flash-overlay');
      if (ov) ov.style.display = 'none';
    }


    function toggleFirstAidSpeech() {
      if (!('speechSynthesis' in window)) { emNotify('這支手機不支援朗讀，請直接看畫面上的步驟。', 'warn'); return; }
      const btn = document.getElementById('btn-fa-speech');
      if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        if (btn) btn.innerText = '🔊 語音朗讀步驟';
        return;
      }
      const activeChip = document.querySelector('#fa-tab-chips .city-chip.active');
      const key = activeChip ? activeChip.getAttribute('data-fa') : 'bleed';
      const pane = document.getElementById('fa-pane-' + key);
      if (!pane) return;
      const utter = new SpeechSynthesisUtterance(pane.innerText.replace(/⏱️.*/s, ''));
      utter.lang = 'zh-TW';
      utter.rate = 0.95;
      utter.onend = () => { if (btn) btn.innerText = '🔊 語音朗讀步驟'; };
      window.speechSynthesis.speak(utter);
      if (btn) btn.innerText = '⏹️ 停止語音朗讀';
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
            const expPill = charData.exp
              ? `<span class="meta-pill ${expInfo.expired ? 'danger' : (expInfo.warn ? 'warn' : '')}">${expInfo.expired ? '⚠️過期 ' : (expInfo.warn ? '🍂快到期 ' : '')}${escapeHtml(charData.exp)}</span>`
              : '';
            const notePill = charData.note ? `<span class="meta-pill">${escapeHtml(String(charData.note).slice(0, 10))}${String(charData.note).length > 10 ? '…' : ''}</span>` : '';


            row.innerHTML = `
              <div class="item-header">
                <div style="flex:1; min-width:0; cursor:pointer;" onclick="toggleItemExpand(${Number(item.row)})">
                  <div class="item-name-line" style="flex-wrap:wrap;">
                    <span class="item-name">${escapeHtml(item.name)}</span>
                    <span class="item-summary-pills">${qtyPill}${specPill}${expPill}${notePill}</span>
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


    function stepQty(rowIdx, charName, delta) {
      const charData = globalData.items.find(i => i.row === rowIdx).status[charName];
      const currentNum = parseInt(charData.qty, 10);
      const next = Math.max(0, (isNaN(currentNum) ? 0 : currentNum) + delta);
      charData.qty = next === 0 ? '' : String(next);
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


        if (!navigator.onLine) {
          const statusObj = {};
          globalData.characters.forEach(c => {
            statusObj[c] = { state: targets.includes(c) ? 'missing' : 'na', exp: '', qty: '', note: '' };
          });
          globalData.items.push({ row: Date.now(), category: cat, name, status: statusObj });
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          enqueueAction(payload);
          renderParty(); renderInventory();
          showToast('🟠 已離線新增，連線後將同步', 'warn');
          return;
        }
        try {
          showToast('📡 正在新增物資...');
          const res = await postToGas(payload);
          if (res.inventory) globalData = res.inventory; // 重送命中時可能沒附資料，改由背景同步補上
          localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
          renderParty(); renderInventory();
          showToast('✅ 已新增物資：' + name, 'success');
        } catch (err) { showToast('❌ 新增失敗：' + err.message, 'error'); }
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


