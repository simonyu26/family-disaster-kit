    // === v2.8 新增：四大頁籤雙次按鈕切換、極簡緊急專注面板、三態夥伴陪伴與獨立家庭本機模式 ===
    let mapSubMode = 'nav';
    let campSubMode = 'fire';


    function setMapSubMode(mode) {
      mapSubMode = mode;
      const navBtn = document.getElementById('btn-map-nav');
      const prepBtn = document.getElementById('btn-map-prep');
      const navPane = document.getElementById('map-nav-pane');
      const prepPane = document.getElementById('map-prep-pane');
      if (navBtn) {
        navBtn.classList.toggle('active', mode === 'nav');
        if (mode === 'nav') navBtn.setAttribute('aria-current', 'page'); else navBtn.removeAttribute('aria-current');
      }
      if (prepBtn) {
        prepBtn.classList.toggle('active', mode === 'prep');
        if (mode === 'prep') prepBtn.setAttribute('aria-current', 'page'); else prepBtn.removeAttribute('aria-current');
      }
      if (navPane) navPane.style.display = (mode === 'nav') ? 'block' : 'none';
      if (prepPane) prepPane.style.display = (mode === 'prep') ? 'block' : 'none';
      if (mapInstance) setTimeout(() => mapInstance.invalidateSize(), 120);
    }


    function setCampSubMode(mode) {
      campSubMode = mode;
      const fireBtn = document.getElementById('btn-camp-fire');
      const sysBtn = document.getElementById('btn-camp-sys');
      const firePane = document.getElementById('camp-fire-pane');
      const sysPane = document.getElementById('camp-sys-pane');
      if (fireBtn) {
        fireBtn.classList.toggle('active', mode === 'fire');
        if (mode === 'fire') fireBtn.setAttribute('aria-current', 'page'); else fireBtn.removeAttribute('aria-current');
      }
      if (sysBtn) {
        sysBtn.classList.toggle('active', mode === 'sys');
        if (mode === 'sys') sysBtn.setAttribute('aria-current', 'page'); else sysBtn.removeAttribute('aria-current');
      }
      if (firePane) firePane.style.display = (mode === 'fire') ? 'block' : 'none';
      if (sysPane) sysPane.style.display = (mode === 'sys') ? 'block' : 'none';
    }


    function switchSosFocusPane(target) {
      const dialCard = document.getElementById('sos-focus-dial');
      const faCard = document.getElementById('sos-firstaid-card');
      const whCard = document.getElementById('sos-whistle-card');
      if (dialCard) dialCard.style.display = (target === 'dial') ? 'block' : 'none';
      if (faCard) faCard.style.display = (target === 'firstaid') ? 'block' : 'none';
      if (whCard) whCard.style.display = (target === 'whistle') ? 'block' : 'none';
      const activeEl = target === 'firstaid' ? faCard : (target === 'whistle' ? whCard : dialCard);
      if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }


    const GUIDE_TIPS = [
      '「點選夥伴背包後，展開任一物資按 📷 拍標籤，就能自動讀出效期並幫你算好可撐天數喔！」',
      '「社區大樓停電時加壓馬達會停擺，記得在家庭基地儲備準備簡易馬桶凝固劑與生活雜用水桶。」',
      '「有網路時先去 🧭 地圖 ＞ 🛠️ 地圖整備 按一次『預載全點位離線包』，斷網時也能看集合點與最近 AED。」',
      '「地震搖晃剛停下來的 30 秒，先去 📡 情報 ＞ 🤝 應變計畫 檢查大樓柱子與大門紅線，安全時優先在宅留守。」'
    ];
    let guideTipIdx = 0;


    function getGuidePersona() {
      const raw = localStorage.getItem('camp_guide_persona_v28') || '🦉|森森|warm';
      const parts = raw.split('|');
      return { emoji: parts[0] || '🦉', name: parts[1] || '森森', style: parts[2] || 'warm' };
    }


    function saveGuidePersona() {
      const sel = document.getElementById('guide-persona-select');
      if (!sel) return;
      localStorage.setItem('camp_guide_persona_v28', sel.value);
      updateGuideNudgeBar();
      showToast('🐾 已更新營地總嚮導設定', 'success');
    }


    function updateGuideNudgeBar() {
      const g = getGuidePersona();
      const el = document.getElementById('camp-guide-nudge-text');
      if (el) {
        el.innerHTML = `${g.emoji} <strong>營地嚮導${g.name}</strong>：${GUIDE_TIPS[guideTipIdx % GUIDE_TIPS.length]}`; // 固定字串（嚮導設定與提示）
      }
      const pfaTitle = document.getElementById('pfa-companion-title');
      if (pfaTitle) {
        pfaTitle.innerText = `${g.emoji} 營地總嚮導・${g.name}（災時等待・安心陪伴模式）`;
      }
      const sel = document.getElementById('guide-persona-select');
      if (sel) sel.value = `${g.emoji}|${g.name}|${g.style}`;
    }


    function cycleGuideTip() {
      guideTipIdx = (guideTipIdx + 1) % GUIDE_TIPS.length;
      updateGuideNudgeBar();
    }


    const PFA_COMPANION_QUOTES = [
      '「如果在停電或餘震等待時覺得心跳很快，先坐下來喝一小口水，跟著營火吸氣 4 秒、屏息 4 秒、慢吐 6 秒，我陪你們一起等消息。」',
      '「現在外面可能比較暗，但我們的手電筒、飲水跟背包都已經準備好了。先把肩膀放輕鬆，有我在這裡陪你。」',
      '「餘震來的時候害怕是很正常的反應，我們先待在遠離玻璃與高櫃的安全角落，慢慢深呼吸，一步一步來就好。」',
      '「等一下如果覺得安靜得有點緊張，可以點『播放離線森林細雨聲』，讓營地的自然雨聲陪大家休息一下。」'
    ];
    let pfaQuoteIdx = 0;
    function nextPfaCompanionQuote() {
      pfaQuoteIdx = (pfaQuoteIdx + 1) % PFA_COMPANION_QUOTES.length;
      const el = document.getElementById('pfa-companion-quote');
      if (el) el.innerText = PFA_COMPANION_QUOTES[pfaQuoteIdx];
    }


    const BOND_TIERS = ['🌱 初識夥伴', '🐾 熟悉默契', '⛺ 露營搭檔', '🔥 安心守護', '🌟 永遠的夥伴'];
    function getBuddyBondMap() {
      try { return JSON.parse(localStorage.getItem('camp_buddy_bonds_v28') || '{}'); } catch (e) { return {}; }
    }
    function getBuddyBondLabel(charName) {
      const m = getBuddyBondMap();
      const pts = m[charName] || 0;
      const tier = Math.min(BOND_TIERS.length - 1, Math.floor(pts / 3));
      return BOND_TIERS[tier];
    }
    function interactWithBuddy(charName, actType) {
      const m = getBuddyBondMap();
      m[charName] = (m[charName] || 0) + 1;
      localStorage.setItem('camp_buddy_bonds_v28', JSON.stringify(m));
      const vis = getMemberVisual(charName);
      const replies = {
        pat: `${vis.buddy} 開心地搖了搖尾巴，靠在你身邊！`,
        snack: `${vis.buddy} 津津有味地收下小點心，精神百倍！`,
        safe: `${vis.buddy} 輕輕點頭：「別擔心，我們的裝備很齊全喔！」`
      };
      const bubble = document.getElementById('mood-bubble-' + charName);
      if (bubble) bubble.innerText = replies[actType] || replies.pat;
      renderParty();
      showToast(`${vis.buddy} 與【${charName}】的夥伴默契提升了！（只升不降）`, 'success');
    }


    function resetOnboardingCards() {
      localStorage.removeItem('camp_onboard_seen_v28');
      showToast('✅ 已重置各頁首訪導覽小卡', 'success');
    }


    // 公用版方案 1：免新開 Google Sheet 的獨立家庭本機範本與 JSON 備份匯出/匯入
    function initLocalFamilyTemplate(tplType) {
      const isElder = tplType === 'elder';
      const chars = isElder ? ['爸爸', '爸爸+', '媽媽', '長輩', '家庭儲備'] : ['爸爸', '爸爸+', '媽媽', '孩子', '家庭儲備'];
      const tplInv = {
        characters: chars,
        categories: ['💧 飲水與糧食', '🚽 斷水衛生與生活水', '🔦 照明通訊與急救'],
        items: [
          {
            row: 2, category: '💧 飲水與糧食', name: '長效瓶裝飲用水 (2L)',
            status: Object.fromEntries(chars.map(c => [c, { state: c.endsWith('+') ? 'na' : 'ready', qty: c === '家庭儲備' ? '18瓶' : '5瓶', exp: '2027-09-01', spec: 'drink_2000ml', updated: '2026-11-15 12:00', note: '🍳廚房儲藏' }]))
          },
          {
            row: 3, category: '💧 飲水與糧食', name: '高能量防災壓縮餅乾',
            status: Object.fromEntries(chars.map(c => [c, { state: 'ready', qty: c === '家庭儲備' ? '12盒' : (c.endsWith('+') ? '2盒' : '4盒'), exp: '2027-08-15', spec: 'food_2100kcal', updated: '2026-11-15 12:00', note: '🚪玄關鞋櫃' }]))
          },
          {
            row: 4, category: '🚽 斷水衛生與生活水', name: '簡易馬桶凝固劑組（30次/盒）',
            status: Object.fromEntries(chars.map(c => [c, { state: (c === '家庭儲備' || c === '爸爸') ? 'ready' : 'na', qty: c === '家庭儲備' ? '3盒' : '1盒', exp: '2029-12-31', spec: 'toilet_30', updated: '2026-11-15 12:00', note: '🛏️主臥床底' }]))
          },
          {
            row: 5, category: '🔦 照明通訊與急救', name: '手搖發電收音機與手電筒',
            status: Object.fromEntries(chars.map(c => [c, { state: c === '家庭儲備' || c === '爸爸' || c === '媽媽' ? 'ready' : 'missing', qty: '1台', exp: '', spec: '', updated: '2026-11-15 12:00', note: '🎒背包內' }]))
          }
        ]
      };
      const tplMembers = {};
      chars.forEach((c, idx) => {
        tplMembers[c] = {
          avatar: c.endsWith('+') ? '⚡' : (c === '家庭儲備' ? '🏠' : (idx === 0 ? '👨' : (idx === 2 ? '👩' : (isElder ? '👵' : '👧')))),
          buddy: ['🦉', '🦊', '🐱', '🐰', '🐻'][idx % 5],
          memberType: c.endsWith('+') ? 'light' : (c === '家庭儲備' ? 'base' : 'main'),
          mobility: (isElder && c === '長輩') ? 'assist' : 'self',
          blood: 'O型', cpr: idx <= 2, bousai: idx === 0, medical: '無特殊過敏', rally: ''
        };
      });
      globalData = tplInv;
      membersMap = tplMembers;
      myChar = chars[0];
      currentChar = chars[0];
      localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData));
      localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap));
      localStorage.setItem(STORAGE_KEYS.MY_CHAR, myChar);
      renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
      switchTab('inventory');
      showToast('🏕️ 已啟用獨立家庭本機範本！免開 Google 試算表即可直接使用', 'success');
      try { localStorage.setItem(STORAGE_KEYS.SAMPLE_SIG, familyDataSig()); } catch (e) {}
      ensurePersist();
      renderDataKeep();
    }


    // ===== #22 避免手機自動清掉家庭資料（D-05）=====
    // 三態：granted（手機同意保留）／denied（可能清掉）／unknown（不支援或還沒查到）；不寫「安全」（D-01）
    let persistState = 'unknown';
    let persistRequested = false;
    let deferredInstallPrompt = null;
    const BACKUP_REMIND_DAYS = 30;
    const BACKUP_NUDGE_GAP_DAYS = 7;
    function familyDataSig() {
      const str = JSON.stringify([globalData, membersMap, locationsData, contactsData]);
      let h = 5381;
      for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
      return str.length + ':' + (h >>> 0).toString(36);
    }
    function hasFamilyData() {
      return Object.keys(membersMap || {}).length > 0 || (locationsData || []).length > 0;
    }
    // 範本原樣不算家人自己的資料，不提醒備份假資料（使用者顧問 #22）
    function hasOwnFamilyData() {
      if (!hasFamilyData()) return false;
      let sig = null;
      try { sig = localStorage.getItem(STORAGE_KEYS.SAMPLE_SIG); } catch (e) {}
      return !sig || sig !== familyDataSig();
    }
    function getLastBackupAt() {
      let v = NaN;
      try { v = Number(localStorage.getItem(STORAGE_KEYS.LAST_BACKUP)); } catch (e) {}
      // 讀到無效值（不是數字、未來時間）一律當成從沒匯出過（工程顧問）
      if (!Number.isFinite(v) || v <= 0 || v > Date.now() + 86400000) return null;
      return v;
    }
    function backupAgeDays(ts) { return Math.floor((Date.now() - ts) / 86400000); }
    function isStandaloneApp() {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
    }
    function isIOSDevice() {
      return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }
    // 只在本機已有家庭資料時才要求；Firefox 會跳詢問，不能一開頁就擋住首屏（工程顧問、U-05）
    function ensurePersist() {
      if (isEmergencyMode) return; // Firefox 的權限詢問不可蓋住緊急頁（工程顧問 PR 49 必改）
      if (persistRequested || persistState === 'granted') return;
      if (!navigator.storage || typeof navigator.storage.persist !== 'function') return;
      if (!hasFamilyData()) return;
      persistRequested = true;
      navigator.storage.persist()
        .then(ok => { persistState = ok ? 'granted' : 'denied'; renderDataKeep(); })
        .catch(() => {});
    }
    function initDataKeep() {
      if (navigator.storage && typeof navigator.storage.persisted === 'function') {
        navigator.storage.persisted()
          .then(p => { persistState = p ? 'granted' : 'denied'; renderDataKeep(); ensurePersist(); })
          .catch(() => { renderDataKeep(); });
      }
      window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstallPrompt = e; renderDataKeep(); });
      window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; persistRequested = false; ensurePersist(); renderDataKeep(); });
      renderDataKeep();
      maybeNudgeBackup();
    }
    function promptInstallApp() {
      if (!deferredInstallPrompt) return;
      const ev = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try { ev.prompt(); } catch (e) {}
      renderDataKeep();
    }
    function fmtMD(ts) { const d = new Date(ts); return `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, '0')}`; }
    function renderDataKeep() {
      const wrap = document.getElementById('data-keep-lines');
      const box = document.getElementById('data-keep-box');
      if (!wrap || !box) return;
      // 每一項：{ warn: 需要處理, text, steps? }；最急的一行才加 ⚠️
      const items = [];
      const own = hasOwnFamilyData();
      const last = getLastBackupAt();
      const exportBtn = document.getElementById('data-keep-export-btn');
      if (exportBtn) exportBtn.hidden = !hasFamilyData();
      if (own) {
        if (last === null) items.push({ warn: true, text: '還沒有匯出過備份。' });
        else if (backupAgeDays(last) > BACKUP_REMIND_DAYS) items.push({ warn: true, text: `已經 ${backupAgeDays(last)} 天沒有匯出備份（上次是 ${fmtMD(last)}）。` });
        else items.push({ warn: false, ok: true, text: `上次匯出備份是 ${fmtMD(last)}。` });
      }
      if (persistState === 'granted') items.push({ warn: false, ok: true, text: '✅ 手機已同意保留這份資料，仍建議定期匯出備份。' });
      else if (persistState === 'denied') items.push({ warn: true, text: '手機空間不夠時，可能會清掉這份資料。請把 App 加到主畫面，並且定期匯出備份。' });
      else items.push({ warn: true, text: '不確定手機會不會保留這份資料。請把 App 加到主畫面，並且定期匯出備份。' });
      const installBtn = document.getElementById('data-keep-install-btn');
      if (installBtn) installBtn.hidden = !(deferredInstallPrompt && !isStandaloneApp());
      if (!isStandaloneApp()) {
        const why = '加到主畫面後，手機比較不會清掉資料，也比較快打開。';
        if (isIOSDevice()) items.push({ warn: false, text: why + '如果是從 LINE 打開的，請先按右上角的「⋯」，選「用預設瀏覽器開啟」或「用 Safari 開啟」。', steps: [
          '用 Safari 開啟這個網頁後，按螢幕下方的「分享」圖示（方框加向上箭頭）。',
          '往下找，按「加入主畫面」。'
        ] });
        else if (deferredInstallPrompt) items.push({ warn: false, text: why + '請按下面的「加到主畫面」。' });
        else items.push({ warn: false, text: why + '請按瀏覽器右上角的三個點，選「安裝應用程式」或「加到主畫面」。' });
      }
      wrap.textContent = '';
      let leadDone = false;
      items.forEach(it => {
        const line = document.createElement('div');
        line.className = 'data-keep-line';
        if (it.warn && !leadDone) { line.classList.add('is-lead'); line.textContent = '⚠️ ' + it.text; leadDone = true; }
        else { line.textContent = it.text; if (it.ok) line.classList.add('is-ok'); }
        if (it.warn && line.classList.contains('is-lead')) wrap.insertBefore(line, wrap.firstChild); else wrap.appendChild(line);
        if (it.steps) {
          const ol = document.createElement('ol');
          ol.className = 'data-keep-steps';
          it.steps.forEach(t => { const li = document.createElement('li'); li.textContent = t; ol.appendChild(li); });
          wrap.appendChild(ol);
        }
      });
      box.classList.toggle('need-action', leadDone);
    }
    // 進 App 時的備份提醒：平時模式、家人自己的資料、超過 30 天或從沒匯出，7 天最多一次（使用者顧問）
    function maybeNudgeBackup() {
      if (isEmergencyMode || !hasOwnFamilyData()) return;
      // 本機模式第一次開啟時會跳「還沒連接雲端」，浮動提示一次只留一則，備份提醒會被蓋掉看不到；
      // 這次先不跳、也不記時間，下次開 App 再提醒（PR 49 與 PR 51 合併後的整合修正）
      if (!getGasUrl()) {
        let noticed = false;
        try { noticed = localStorage.getItem(STORAGE_KEYS.LOCAL_NOTICE) === '1'; } catch (e) {}
        if (!noticed) return;
      }
      const last = getLastBackupAt();
      if (last !== null && backupAgeDays(last) <= BACKUP_REMIND_DAYS) return;
      let lastNudge = NaN;
      try { lastNudge = Number(localStorage.getItem(STORAGE_KEYS.BACKUP_NUDGE_DAY)); } catch (e) {}
      if (Number.isFinite(lastNudge) && lastNudge > 0 && Date.now() - lastNudge < BACKUP_NUDGE_GAP_DAYS * 86400000) return;
      try { localStorage.setItem(STORAGE_KEYS.BACKUP_NUDGE_DAY, String(Date.now())); } catch (e) {}
      const msg = last === null ? '家庭資料還沒有備份，請到「營地」的「說明與系統」匯出。' : `家庭資料已經 ${backupAgeDays(last)} 天沒有備份，請到「營地」的「說明與系統」匯出。`;
      showToast(msg); // 一般 .toast，例行提醒不用警示色（美術顧問）
    }


    // 讀本機的失聯匯合計畫；讀不到或格式不對時回傳空物件
    function readReunifyPlan() {
      try {
        const v = JSON.parse(localStorage.getItem(STORAGE_KEYS.REUNIFY) || '{}');
        return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
      } catch (e) { return {}; }
    }

    // 計畫裡至少有一欄填了字才算「有內容」。v2.9.23.1 以前匯出的備份，這段一直是空的 {}
    function reunifyHasContent(o) {
      return !!o && typeof o === 'object' && !Array.isArray(o) &&
        Object.keys(o).some(k => typeof o[k] === 'string' && o[k].trim() !== '');
    }

    // 從備份檔還原失聯匯合計畫。
    // 備份裡有內容：只收文字欄位，合併進本機原有的計畫（本機有、備份沒有的欄位保留）。
    // 備份裡是空的（舊版備份）：不動本機的計畫，回傳要顯示的提示。
    function restoreReunifyFromBackup(pkgReunify) {
      const prev = readReunifyPlan();
      if (reunifyHasContent(pkgReunify)) {
        const clean = {};
        Object.keys(pkgReunify).forEach(k => {
          if (k !== '__proto__' && typeof pkgReunify[k] === 'string') clean[k] = pkgReunify[k];
        });
        localStorage.setItem(STORAGE_KEYS.REUNIFY, JSON.stringify({ ...prev, ...clean }));
        return '';
      }
      // 字句：使用者顧問定稿（reviews/reunify-restore-toast-user.md）
      return reunifyHasContent(prev)
        ? '⚠️ 備份已匯入，但這份舊備份裡沒有「失聯匯合計畫」。手機上原本的計畫還在，沒有被改掉。請到「營地」的「說明與系統」按「現在匯出」，存一份新的備份。'
        : '⚠️ 備份已匯入，但這份舊備份裡沒有「失聯匯合計畫」（家人約定在哪裡會合的計畫）。請到「情報」的「應變計畫與防災卡」重新填寫，再到「營地」的「說明與系統」按「現在匯出」，存一份新的備份。';
    }

    function exportFamilyBackupJson() {
      const pkg = {
        version: 'v2.8',
        exportedAt: new Date().toISOString(),
        inventory: globalData,
        members: membersMap,
        locations: locationsData,
        places: placesData,               // 地點照片不放進備份檔
        contacts: contactsData,
        reunify: readReunifyPlan()
      };
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `family-camp-backup-${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      try { localStorage.setItem(STORAGE_KEYS.LAST_BACKUP, String(Date.now())); } catch (e) {}
      renderDataKeep();
      // 匯出後告訴家人下一步（使用者顧問 #22）
      showToast('✅ 已匯出備份檔。請把它傳到自己的 LINE 或存到雲端硬碟，換手機或資料不見時才找得回來。檔案裡有家人的健康資料，請只傳給自己或家人。', 'success', { sticky: true });
    }


    function importFamilyBackupJson(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const pkg = JSON.parse(e.target.result);
          if (pkg.inventory) { globalData = pkg.inventory; localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(globalData)); }
          if (pkg.members) { membersMap = pkg.members; localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(membersMap)); }
          if (pkg.locations) { locationsData = pkg.locations; localStorage.setItem(STORAGE_KEYS.LOCATIONS, JSON.stringify(locationsData)); }
          if (pkg.contacts) { contactsData = pkg.contacts; localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contactsData)); }
          setPlacesData(pkg.places);
          const reunifyNote = restoreReunifyFromBackup(pkg.reunify);
          selectInitialCharacter();
          renderParty(); renderInventory(); renderCampTab(); renderPlanTab();
          if (reunifyNote) showToast(reunifyNote, 'warn', { sticky: true });
          else showToast('✅ 已成功匯入家庭備份檔！', 'success');
          ensurePersist();
          renderDataKeep();
        } catch (err) {
          showToast('❌ 備份檔格式錯誤：' + err.message, 'error');
        }
      };
      reader.readAsText(file);
    }




