    // js/emergency.js（v3.0 拆檔 PR D）：緊急模式的全部程式，緊接在 js/core.js 後面載入。
    // 這個檔只能用到 js/core.js 和自己宣告的名稱（CI 檢查）；要用平時功能一律經過 callOptional()，
    // 所以其他檔沒載入或出錯時，緊急模式照樣能進入、能用、能結束（D-05，災防顧問 v3.0 諮詢第 3 點）。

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
    let tqResetArmedUntil = 0;
 // 重置第一次按下後，5 秒內再按才清掉
    let tqStartMs = parseInt(readStored('camp_tq_start_ms', '0'), 10) || 0;
    let sosFlashTimer = null;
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


        let isEmergencyMode = readStored('camp_emergency_mode') === '1';


    function applyEmergencyModeUI( navigateNow = false ) {
      const btn = document.getElementById('btn-emergency-mode');
      document.body.classList.toggle('emergency-mode', isEmergencyMode);
      privacyEmergencyShowAll = isEmergencyMode; // 緊急模式不遮醫療資料和電話（B14）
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
      try { localStorage.setItem('camp_emergency_mode', isEmergencyMode ? '1' : '0'); } catch (e) {} // 手機空間滿了也要能進出緊急模式
      applyEmergencyModeUI(true);
      if (!isEmergencyMode) privacyRevealed = false; // 平時已解鎖的狀態不延續（B14）
      try { renderPlanTab(); } catch (e) { console.warn('[toggleEmergencyMode] renderPlanTab', e); } // 資料壞掉也不能擋住進出緊急模式（D-05，災防顧問）。醫療卡與電話依緊急模式重畫：進入全部顯示，結束又遮住
      if (isEmergencyMode) {
        setEmStatus();
      } else {
        setGuideSubMode('live'); // 退出緊急模式時重設情報子分頁回「即時情報」
        switchTab('inventory');
        showToast('已結束應變，回到平時模式。想緩一緩，可以到「營地」的營火靜心。', 'success');
        if (navigator.onLine && getGasUrl()) callOptional('syncWithServer', false);
        callOptional('ensurePersist'); // 緊急模式中不要求保留資料，離開時補做（工程顧問 PR 49）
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


    function toggleInfoSection(secId) {
      const body = document.getElementById(secId);
      const arrow = document.getElementById(secId + '-arrow');
      const isHidden = body.style.display === 'none';
      body.style.display = isHidden ? 'block' : 'none';
      if (arrow) arrow.innerText = isHidden ? '▼' : '▶';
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


    function switchTab(tab) {
      currentTab = tab;
      updateEmAway();
      ['inventory', 'map', 'guide', 'camp'].forEach(t => {
        document.getElementById('tab-' + t).style.display = (t === tab) ? 'block' : 'none';
        document.getElementById('nav-' + t).classList.toggle('active', t === tab);
      });
      document.getElementById('fab-group').style.display = (tab === 'inventory') ? 'flex' : 'none';
      if (tab === 'map' && !callOptional('initMapIfNeeded')) { emNotify('地圖暫時打不開，請依清單上的方向和距離前往。', 'error'); } // 地圖程式庫或 js/map.js 沒載入時不困住人（工程顧問）
      if (tab === 'guide') callOptional('initGuideTab');
      if (tab === 'camp') callOptional('renderCampTab');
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


    
    // ================= 黃金 4 分鐘急救處置卡 + 110BPM CPR 節拍器 =================
    let cprMetroTimer = null;


    function setFirstAidTab(tab) {
      ['cpr', 'bleed', 'choke'].forEach(k => {
        const p = document.getElementById('fa-pane-' + k);
        if (p) p.style.display = (k === tab) ? 'block' : 'none';
        const src = document.getElementById('fa-src-' + k); // 出處在步驟外面，朗讀不會唸到（工程顧問）
        if (src) src.hidden = (k !== tab);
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
      const prev = userPos;
      let ts = Number(pos && pos.timestamp);
      if (ts > Date.now() + 60000) ts = Date.now(); // 少數手機回傳的時間比現在晚很多，改用手機時間（工程顧問）
      userPos = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        acc: isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        ts: ts > 0 ? ts : null,
        time: new Date(ts > 0 ? ts : Date.now()).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      };
      // 第一次定到位，或移動超過 20 公尺：AED 清單用新位置重算距離（工項 78）
      if (!prev || calcDistanceMeters(prev.lat, prev.lng, userPos.lat, userPos.lng) > 20) {
        try { renderSosInlineAeds(); } catch (e) {}
        callOptional('renderAedLocations');
      }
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

    const SOS_POS_STALE_MS = 5 * 60 * 1000;
    // 超過 5 分鐘就寫「這是 N 分鐘前的位置」（災防顧問定）
    const SOS_POS_REFRESH_MS = 2 * 60 * 1000;
  // 超過 2 分鐘，按複製時先重新定位
    const SOS_ACC_POOR_M = 100;
                // 誤差超過 100 公尺寫「誤差較大」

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


    // AED 清單的參考點（工項 78，D-01）：有定位用定位；沒有就用第一個集合點（Plan A／B），但不顯示距離與方向；
    // 兩者都沒有就不排序、不查詢。不再用寫死的座標。說明文字依災防顧問 2026-12-23 定稿。
    function aedReference() {
      if (userPos) return { lat: userPos.lat, lng: userPos.lng, gps: true };
      const loc = (locationsData || []).find(l => /集合點/.test(String(l.type || '')) && isFinite(l.lat) && isFinite(l.lng));
      return loc ? { lat: Number(loc.lat), lng: Number(loc.lng), gps: false, name: loc.name } : null;
    }
    function aedNoGpsText(ref) {
      return ref ? `還沒取得位置。下面是「${ref.name}」附近的 AED；如果你不在那裡，請開啟定位再按更新。` : '還沒取得位置，無法排出最近的 AED。請開啟定位再按更新。';
    }


    function renderSosInlineAeds() {
      const box = document.getElementById('sos-inline-aed-box');
      if (!box) return;
      const ref = aedReference();
      const pool = (aedsData && aedsData.length > 0) ? aedsData : Object.values(aedsByLocCache || {}).flat();
      if (!pool || pool.length === 0) {
        box.innerHTML = '<div class="aed-empty-note">尚無快取之 AED 資料，請點右上角「🔁 更新」或平時先到地圖整備預載各地點附近的 AED。</div>';
        return;
      }
      const list = ref
        ? pool.map(a => ({ ...a, d: Math.round(calcDistanceMeters(ref.lat, ref.lng, a.lat, a.lng)), brng: calcBearingText(ref.lat, ref.lng, a.lat, a.lng) })).sort((x, y) => x.d - y.d).slice(0, 3)
        : pool.slice(0, 3);
      const note = (ref && ref.gps) ? '' : `<div class="em-aed-nogps">${escapeHtml(aedNoGpsText(ref))}</div>`;


      box.innerHTML = note + list.map((a, idx) => `
        <div class="em-aed-item">
          <div class="em-aed-name"><strong>${idx + 1}. ${escapeHtml(a.name)}</strong> <span class="em-aed-place">(${escapeHtml(a.place || '現場標示')})</span></div>
          <div class="em-aed-row2">
            ${(ref && ref.gps) ? `<span class="em-aed-dir">${escapeHtml(a.brng)} ${Number(a.d)}m</span>` : ''}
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
        callOptional('renderTimelineChecklist');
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


    const PRIVACY_EM_ALL_SHOWN_MSG = '緊急模式：醫療資料和電話已全部顯示，結束應變後會再遮住。'; // 災防顧問定稿
    const DECISION_UNAVAILABLE_MSG = '⚠️ 判定結果暫時無法顯示。上面紅線任一項成立，就立即撤離；不確定時，請聽從消防人員、里長或廣播的指示。';
    function renderPlanTab() {
      const stEl = document.getElementById('privacy-status-text');
      const btnEl = document.getElementById('btn-toggle-privacy');
      if (stEl && btnEl) {
        const hasPin = !!getUiPin();
        if (!hasPin) {
          stEl.innerText = '尚未設定畫面 PIN 碼（可至「🏕️ 營地」設定 4 位數防窺鎖）';
          btnEl.style.display = 'none';
        } else if (isEmergencyMode) {
          stEl.innerText = PRIVACY_EM_ALL_SHOWN_MSG; // 緊急模式不遮，解鎖鈕沒有作用就收起來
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
      // 避難判定結果由 js/plan.js 畫；那個檔沒載入或出錯時結果區不可空白（災防顧問 PR 95 必改，D-01）
      if (!callOptional('loadDecisionAndReunify') || typeof window.renderDecisionResult !== 'function') {
        const decBox = document.getElementById('decision-result-box');
        if (decBox && !decBox.textContent.trim()) { decBox.className = 'decision-result warn'; decBox.textContent = DECISION_UNAVAILABLE_MSG; }
      }
      callOptional('renderDrillStatus');
    }


    // 醫療卡、聯絡人、集合點卡片上的 data-act 按鈕（編輯成員、移出、編輯／刪除聯絡人、地圖查看）由 js/alerts.js 的 DATA_ACTIONS 處理，
    // 屬平時功能：那個檔壞掉時只有這些按鈕沒反應，卡片內容和撥號連結照樣能用（工程顧問 PR 95 建議）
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
      const tplNote = mainChars.some(n => isTemplateHealth(getMemberVisual(n))) ? `<div class="tpl-health-note">⚠️ ${TEMPLATE_HEALTH_NOTE}</div>` : '';
      box.innerHTML = tplNote + mainChars.map(name => {
        const m = getMemberVisual(name);
        // 讀不出來時明說不代表沒有過敏；沒填寫「過敏未填」，不用灰色（工項 80，災防顧問）
        const bloodShow = m.bloodUnreadable ? HEALTH_UNREADABLE_BLOOD : (m.blood ? escapeHtml(maskText(m.blood)) : '血型未填');
        const medShow = m.medicalUnreadable ? `<span class="health-unreadable">${escapeHtml(HEALTH_UNREADABLE_MED)}</span>` : (m.medical ? escapeHtml(maskText(m.medical)) : '過敏未填');
        const noteShow = m.rallyNoteUnreadable ? '<span class="health-unreadable">⚠️ 讀不出來</span>' : (m.rallyNote ? escapeHtml(maskText(m.rallyNote)) : '<span class="id-card-empty">未填寫</span>');
        return `
          <div class="id-card">
            <div class="id-card-header">
              <div class="id-card-name-line">
                <span>${renderAvatarHTML(m.avatar, false)}</span>
                <span>${escapeHtml(name)}</span>
                ${bloodShow ? `<span style="background:#F7E3DC; color:var(--danger); padding:1px 7px; border-radius:10px; font-size:0.74rem;">🩸 ${bloodShow}</span>` : ''}
                <span class="badge-pill badge-mob">${mobLabels[m.mobility] || '🚶 自行行動'}</span>
                ${(m.firstAidSkill || '').includes('cpr') ? '<span class="badge-pill badge-cpr">💓 會CPR</span>' : ''}${(m.firstAidSkill || '').includes('bousai') ? '<span class="badge-pill badge-mob">🦺 防災士</span>' : ''}
              </div>
              <div class="id-card-actions">
                <button class="btn btn-muted id-card-btn" data-act="edit-member" data-name="${escapeHtml(name)}">✏️ 編輯</button>
                <button class="btn btn-warn id-card-btn" data-act="hide-member" data-name="${escapeHtml(name)}" title="標記為備用背包（保留物資紀錄但不列防災卡）">🚫 移出</button>
              </div>
            </div>
            <div>${m.medicalUnreadable ? medShow : `<strong>💊 過敏／常用藥：</strong>${medShow}`}</div>
            <div style="margin-top:2px;"><strong>🩺 醫療與照顧備註：</strong>${noteShow}</div>
          </div>
        `;
      }).join('');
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
      try { // 手機空間滿了也要先開始計時、顯示時間
        localStorage.setItem('camp_tq_start_ms', String(tqStartMs));
        localStorage.removeItem('camp_tq_last_reset');
      } catch (e) {}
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
    function closeModal(id) { document.getElementById(id).classList.remove('open'); }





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
        return { name: n, blood: m.bloodUnreadable ? HEALTH_UNREADABLE_BLOOD : (m.blood || '血型未填'), medical: m.medicalUnreadable ? HEALTH_UNREADABLE_MED : (m.medical || '過敏未填') }; // 沒填不等於沒有過敏（D-01，災防顧問）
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
        body: '避難是「避開危險」，不一定要離開家。若大樓耐震良好且未出現柱牆 45 度 X 型裂縫或門框變形，在宅留守往往比去擁擠的避難所更安全。淹水時，政府勸告撤離就照指示撤離；只有來不及撤離、房子是鋼筋混凝土又不在水岸邊時，才往 2 樓以上暫時避難（淹水部分依內政部 2025-10-01 說明）。土石流潛勢區一律以提早撤離為主。'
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

    // 網路狀態改變時更新緊急頁的狀態列（原本寫在共用的 online／offline 處理裡，v3.0 PR D 搬來這裡）
    window.addEventListener('online', () => { if (isEmergencyMode && emStatusIdle) setEmStatus(); });
    window.addEventListener('offline', () => { if (isEmergencyMode && emStatusIdle) setEmStatus(); });

    // 緊急模式的資料只讀手機裡的快取：醫療卡、集合點、平安 QR 要用（原本在 js/app.js 的開頁流程裡，v3.0 PR D 搬來這裡）
    function loadCachedFamilyData() {
      const cachedInv = readStored(STORAGE_KEYS.DATA) || readStored('camp_inventory_cache_v18');
      const cachedMem = readStored(STORAGE_KEYS.MEMBERS) || readStored('camp_members_cache_v18');
      const cachedLoc = readStored(STORAGE_KEYS.LOCATIONS) || readStored('camp_locations_cache_v18');
      if (!cachedInv) return;
      globalData = JSON.parse(cachedInv);
      if (cachedMem) membersMap = JSON.parse(cachedMem);
      if (cachedLoc) locationsData = JSON.parse(cachedLoc);
    }

    // 緊急模式自己的開頁流程（v3.0 PR D）：比平時的開頁流程（js/app.js 的 window.onload）先跑，也不依賴它。
    // 每一步各自包 try，一步出錯不影響下一步；平時功能的檔沒載入時，緊急模式照樣能進入和結束（D-05）
    window.addEventListener('load', () => {
      const steps = [
        () => applyEmergencyModeUI(false),
        loadCachedFamilyData,
        setupEmEndButton,
        () => { if (isEmergencyMode) setEmStatus(); },
        () => { if (isEmergencyMode) { switchTab('guide'); setGuideSubMode('sop'); } }
      ];
      steps.forEach(step => { try { step(); } catch (e) { console.warn('[緊急模式開頁]', e); } });
    });
