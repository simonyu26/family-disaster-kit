    // js/core.js（v3.0 拆檔 PR D）：最先載入，緊急模式（js/emergency.js）和其他檔都會用到。
    // 只放常數、資料狀態的宣告、不碰畫面的小工具（災防顧問條件）：載入當下不讀寫畫面、不連網，
    // 讀手機存的資料一律經過 readStored／readStoredJson，讀不到或資料壞掉就用預設值，不讓這個檔在載入時出錯。
    // CI（tests/smoke/check-load-order.js）會檢查這幾點。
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


    // 讀手機存的資料：瀏覽器不給讀（例如關掉網站資料）或內容壞掉時回傳預設值，不丟錯（v3.0 PR D）
    function readStored(key, fallback = '') {
      try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; }
    }
    function readStoredJson(key, fallback) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
    }

    // 呼叫其他檔的功能（v3.0 PR D）：緊急模式要用到平時功能時一律經過這裡。
    // 那個檔沒載入、或執行時出錯，就回傳 false、不丟錯，緊急模式繼續能用（D-05）。
    function callOptional(name, ...args) {
      const fn = window[name];
      if (typeof fn !== 'function') return false;
      try {
        const r = fn(...args);
        if (r && typeof r.catch === 'function') r.catch(e => console.warn('[callOptional]', name, e));
        return true;
      } catch (e) {
        console.warn('[callOptional]', name, e);
        return false;
      }
    }


    let contactsData = readStoredJson(STORAGE_KEYS.CONTACTS, []);
    let localHealthMap = readStoredJson(STORAGE_KEYS.LOCAL_HEALTH, {});
    let privacyRevealed = false; // maskText／maskPhone 會用到，放在 core.js（v3.0 PR D）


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


    // 健康欄位的讀取（工項 80，A5 前端第 1 步；格式依工程顧問 12/23 定案）：看得懂 ENC: 與 ENC2:，寫入仍用 ENC:。
    // ENC2: 是在明文前面加 8 位 FNV-1a 檢查碼再編碼；用錯的通行碼解開時檢查碼對不上，就判定「讀不出來」，不顯示亂碼（D-01）。
    // ENC: 舊格式沒有檢查碼，只能擋下轉不成文字的情況。
    function fnv1a32Hex(str) {
      let h = 0x811c9dc5;
      const bytes = new TextEncoder().encode(str);
      for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
      return h.toString(16).padStart(8, '0');
    }
    function xorWithPin(bytes, key) {
      const kBytes = new TextEncoder().encode(key);
      const out = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ kBytes[i % kBytes.length];
      return out;
    }
    function b64ToBytes(b64) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    // 第 2 步（家裡每支手機都更新後）才會拿來寫入；現在只給測試與之後用
    function encodeEnc2(plain, key) {
      const out = xorWithPin(new TextEncoder().encode(fnv1a32Hex(plain || '') + (plain || '')), key);
      let bin = '';
      out.forEach(b => bin += String.fromCharCode(b));
      return 'ENC2:' + btoa(bin);
    }
    // 回傳 { text, unreadable }
    function decodeHealthField(val, key) {
      const s = String(val || '');
      const isV2 = s.startsWith('ENC2:');
      if (!isV2 && !s.startsWith('ENC:')) return { text: s, unreadable: false };
      try {
        const k = key || getGasPin() || 'ForestCamp2026';
        const text = new TextDecoder('utf-8', { fatal: true }).decode(xorWithPin(b64ToBytes(s.slice(isV2 ? 5 : 4)), k));
        if (!isV2) return { text, unreadable: false };
        const body = text.slice(8);
        return fnv1a32Hex(body) === text.slice(0, 8) ? { text: body, unreadable: false } : { text: '', unreadable: true };
      } catch (e) { return { text: '', unreadable: true }; }
    }
    function decryptField(val) { return decodeHealthField(val).text; }
    // 讀不出來時的用語（災防顧問 2026-12-23）：平時畫面請人重填；緊急醫療卡、平安 QR、列印只說不代表沒有過敏
    const HEALTH_UNREADABLE_LONG = '⚠️ 這筆資料讀不出來（可能換過家庭通行碼），不代表沒有過敏。請重新填寫。';
    const HEALTH_UNREADABLE_MED = '⚠️ 過敏：讀不出來，不代表沒有過敏';
    const HEALTH_UNREADABLE_BLOOD = '血型：讀不出來';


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
    let selectedWeatherCity = readStored(STORAGE_KEYS.WEATHER_CITY) || '臺北市';
    let currentTab = 'inventory';
    let invSubMode = 'character';
    let currentChar = '';
    let myChar = readStored(STORAGE_KEYS.MY_CHAR);
    let onlyMissingFilter = false;
    let collapsedCats = readStoredJson(STORAGE_KEYS.COLLAPSED, {});
    let offlineQueue = readStoredJson(STORAGE_KEYS.QUEUE, []);


    let mapInstance = null, mapInitialized = false, markersLayer = null, aedLayer = null, routeLayer = null, userPos = null, userMarker = null;
    let aedsData = readStoredJson('camp_aeds_cache_v20', []);


    // 版本號（② #29）：升版改 APP_VERSION，畫面標籤、網頁標題與 Service Worker 快取名稱都從這裡來；index.html 裡 css、js 網址的 ?v= 也要改成同一個版號（v3.0 拆檔，CI 會檢查兩邊一致）
    const APP_VERSION = 'v3.0.19';


    function renderAvatarHTML(val, isBuddy = false) {
      if (val && val.startsWith('data:image/')) {
        return `<img src="${escapeHtml(val)}" class="${isBuddy ? 'buddy-img' : 'avatar-img'}" alt="頭像">`;
      }
      return val ? escapeHtml(val) : (isBuddy ? '🐾' : '🧑');
    }


    function getGasUrl() {
      return localStorage.getItem(STORAGE_KEYS.GAS_URL) || DEFAULT_GAS_URL;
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
      const field = k => localH[k] ? { text: localH[k], unreadable: false } : decodeHealthField(raw[k]);
      const blood = field('blood'), medical = field('medical'), rallyNote = field('rallyNote');
      return {
        ...raw,
        memberType: role,
        blood: blood.text || '',
        medical: medical.text || '',
        rallyNote: rallyNote.text || '',
        bloodUnreadable: blood.unreadable,
        medicalUnreadable: medical.unreadable,
        rallyNoteUnreadable: rallyNote.unreadable
      };
    }


    // 範本家庭以前預填「O型、無特殊過敏」，醫療卡、QR、列印會當成真的：剛好是這組值時加一行提醒（災防顧問 12/23 定稿，D-01）
    const TEMPLATE_HEALTH_NOTE = '這是範本的示範資料，不是你家人的真實資料。';
    function isTemplateHealth(m) { return !!m && m.blood === 'O型' && m.medical === '無特殊過敏'; }


    // 查 AED 時座標只送到小數 3 位（約 100 公尺），距離在手機上用真實位置算（工項 78，S-04 過渡做法）
    function roundCoord(v) { return Math.round(Number(v) * 1000) / 1000; }


    // 防窺 PIN 只在平常遮住，緊急模式自動全部顯示，方便救護人員看（第 10 批 B14，擁有者 12/28 決定）。
    // 用緊急模式的狀態判斷、不改 privacyRevealed，結束應變後自動又遮住；privacyEmergencyShowAll 由 emergency.js 依緊急模式設定
    let privacyEmergencyShowAll = false;
    function privacyShowsAll() {
      return privacyRevealed || !getUiPin() || privacyEmergencyShowAll;
    }
    function maskText(str) {
      if (!str) return '';
      if (privacyShowsAll()) return str;
      if (str.length <= 2) return '**';
      return str.slice(0, 2) + '***' + str.slice(-1);
    }


    function maskPhone(phone) {
      if (!phone) return '';
      if (privacyShowsAll()) return phone;
      return phone.replace(/(\d{2,4})[-\s]?(\d{2,4})[-\s]?(\d{2,4})/, '$1-***-$3');
    }


    function calcDistanceMeters(lat1, lon1, lat2, lon2) {
      const R = 6371000, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }


    function calcBearingText(lat1, lon1, lat2, lon2) {
      const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
      const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
                Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
      const brng = ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
      return `🧭 ${['北', '東北', '東', '東南', '南', '西南', '西', '西北'][Math.round(brng / 45) % 8]}方 (${Math.round(brng)}°)`;
    }




    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
      ));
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
    let aedsByLocCache = readStoredJson('camp_aeds_by_loc_v22', {});
    // 舊資料的 Plan C 點位還存著退役的 🚗，顯示時改成 🧭（🚗 現在專指「車上存放」，工程顧問 PR 67 建議）
    function locTypeLabel(t) {
      const s = String(t || '');
      return s.startsWith('🚗 Plan C') ? '🧭' + s.slice(2) : s;
    }
