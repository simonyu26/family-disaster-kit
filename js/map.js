    // ================= 離線地圖 + 搜尋 + 雙模路線規劃 =================
    // 地圖程式庫沒載入時，地圖框內顯示白話，清單照常可用（② #28，工程顧問、D-05、U-03）
    const MAP_UNAVAILABLE_TEXT = '地圖暫時打不開。請依下方清單的方向和距離前往。連上網路後重新開啟 App，可以再試一次。';
    function showMapUnavailable() {
      const el = document.getElementById('map');
      if (!el || el.dataset.unavailable === '1') return;
      el.dataset.unavailable = '1';
      el.textContent = '';
      const msg = document.createElement('div');
      msg.className = 'map-unavailable';
      msg.textContent = MAP_UNAVAILABLE_TEXT;
      el.appendChild(msg);
    }

    function initMapIfNeeded() {
      if (typeof L === 'undefined') {
        showMapUnavailable();
      } else if (!mapInitialized) {
        mapInitialized = true;
        const defaultCenter = locationsData.length > 0 ? [locationsData[0].lat, locationsData[0].lng] : [25.0330, 121.5430];
        mapInstance = L.map('map').setView(defaultCenter, 15);
        // 圖磚網址要和「地圖整備」預存的網址一模一樣（不用 a/b/c 子網域），離線時才找得到；crossOrigin 讓 Service Worker 拿到可存的回應，瀏覽過的圖磚也會存進手機
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, crossOrigin: true, attribution: '© OpenStreetMap' }).addTo(mapInstance);
        markersLayer = L.layerGroup().addTo(mapInstance);
        aedLayer = L.layerGroup().addTo(mapInstance);
        routeLayer = L.layerGroup().addTo(mapInstance);
        mapInstance.on('click', (e) => {
          document.getElementById('loc-lat').value = e.latlng.lat.toFixed(6);
          document.getElementById('loc-lng').value = e.latlng.lng.toFixed(6);
          if (pinDropMode) {
            placeOrMoveDroppedPin(e.latlng.lat, e.latlng.lng);
          }
        });
      }
      if (mapInstance) setTimeout(() => { mapInstance.invalidateSize(); }, 150);
      renderMapLocations();
      renderSosInlineAeds(); renderAedLocations(); // 緊急頁清單先畫，地圖程式庫沒載入也看得到
      updateTileCacheCount();
    }


    async function searchMap() {
      const q = document.getElementById('map-search-input').value.trim();
      const box = document.getElementById('map-search-results');
      if (!q) { box.style.display = 'none'; renderMapLocations(); return; }


      if (!navigator.onLine) {
        const matched = locationsData.filter(l => l.name.includes(q) || (l.note || '').includes(q));
        box.style.display = 'block';
        box.innerHTML = matched.length === 0
          ? '<div class="map-search-item">🟠 離線模式：找不到符合的已存點位</div>'
          : matched.map(l => `<div class="map-search-item" data-act="focus-loc" data-lat="${Number(l.lat)}" data-lng="${Number(l.lng)}"><span>📌 ${escapeHtml(l.name)}</span><span>前往</span></div>`).join('');
        return;
      }


      box.style.display = 'block';
      box.innerHTML = '<div class="map-search-item">🔍 搜尋中...</div>';
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=tw&q=${encodeURIComponent(q)}`);
        const items = await res.json();
        if (!items.length) {
          box.innerHTML = '<div class="map-search-item">找不到精確門牌，建議改搜尋「路段名稱」，再點「📌 點擊地圖放圖釘」手動微調位置</div>';
          return;
        }
        box.innerHTML = '';
        items.forEach(place => {
          const lat = Number(parseFloat(place.lat)), lng = Number(parseFloat(place.lon));
          const shortName = String(place.display_name || '').split(',')[0];
          const div = document.createElement('div');
          div.className = 'map-search-item';
          div.innerHTML = `
            <div style="flex:1;" data-act="focus-loc" data-lat="${lat}" data-lng="${lng}">
              <strong>${escapeHtml(shortName)}</strong><br>
              <span style="color:var(--text-muted); font-size:0.75rem;">${escapeHtml(place.display_name)}</span>
            </div>
            <button class="btn btn-muted" style="padding:4px 8px; font-size:0.75rem; white-space:nowrap;" data-act="prefill-loc" data-name="${escapeHtml(shortName)}" data-lat="${lat}" data-lng="${lng}">➕ 存為點位</button>
          `;
          box.appendChild(div);
        });
      } catch (err) {
        box.innerHTML = '<div class="map-search-item">⚠️ 搜尋失敗，請稍後再試</div>';
      }
    }


    function prefillLocation(name, lat, lng) {
      focusLocation(lat, lng);
      document.getElementById('loc-name').value = name;
      document.getElementById('loc-lat').value = lat.toFixed(6);
      document.getElementById('loc-lng').value = lng.toFixed(6);
      document.getElementById('loc-note').value = '';
      document.getElementById('loc-modal').classList.add('open');
    }


    
    function renderAedLocations() {
      if (aedLayer) aedLayer.clearLayers();
      const listEl = document.getElementById('aed-list');
      const countEl = document.getElementById('aed-cache-count');
      if (!listEl) return;
      if (countEl) countEl.innerText = `本機已快取 ${aedsData.length} 台 AED`;


      if (!aedsData || aedsData.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; padding:14px; color:var(--text-muted); font-size:0.82rem;">點擊上方「❤️ 載入周邊 AED」即可抓取並快取目前畫面周邊之 AED 位置。</div>';
        return;
      }


      const aedIcon = (typeof L === 'undefined') ? null : L.divIcon({
        className: '',
        html: '<div class="aed-pin">⚡</div>',
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });


      const activeAeds = (currentAedSourceKey !== 'current' && aedsByLocCache[currentAedSourceKey]) ? aedsByLocCache[currentAedSourceKey] : aedsData;
      const srcLoc = currentAedSourceKey !== 'current' ? locationsData.find(l => l.id === currentAedSourceKey) : null;
      if (countEl) countEl.innerText = `顯示 ${activeAeds.length} 台 AED`;
      if (!activeAeds || activeAeds.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; padding:14px; color:var(--text-muted); font-size:0.82rem;">尚無此點位之 AED 快取，請點「📥 一鍵下載全部避難點離線包」或「⚡❤️ 載入目前周邊 AED」。</div>';
        return;
      }
      listEl.innerHTML = activeAeds.slice(0, 15).map(aed => {
        if (aedLayer) {
          L.marker([aed.lat, aed.lng], { icon: aedIcon })
            .addTo(aedLayer)
            .bindPopup(buildPopupEl([{ tag: 'b', text: `❤️ ${aed.name}` }, { text: aed.place || '' }, { tag: 'small', text: aed.addr || '' }]));
        }
        // 參考點：選了某個地點就用那個地點；選「目前位置」但還沒定位，就不顯示距離（工項 78，不再用寫死的座標）
        const refPos = srcLoc ? { lat: srcLoc.lat, lng: srcLoc.lng } : userPos;
        const distText = refPos ? `${calcBearingText(refPos.lat, refPos.lng, aed.lat, aed.lng)}<br>${Math.round(calcDistanceMeters(refPos.lat, refPos.lng, aed.lat, aed.lng))} 公尺` : '未定位';
        return `
          <div class="loc-card" style="border-color:#F7E3DC;">
            <div style="flex:1; cursor:pointer;" data-act="focus-loc" data-lat="${Number(aed.lat)}" data-lng="${Number(aed.lng)}">
              <div style="font-weight:800; font-size:0.9rem; color:var(--danger);">❤️ ${escapeHtml(aed.name)}</div>
              <div style="font-size:0.76rem; color:var(--text); margin-top:2px;">放置點：${escapeHtml(aed.place || '詳見現場標示')}</div>
              <div style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(aed.addr || '')}</div>
            </div>
            <div class="loc-dist">${distText}</div>
            <button class="btn btn-danger" style="padding:5px 8px; font-size:0.75rem;" data-act="route" data-lat="${Number(aed.lat)}" data-lng="${Number(aed.lng)}" data-name="${escapeHtml(aed.name)}">🚶 路線</button>
          </div>
        `;
      }).join('');
    }


    async function loadNearbyAeds(manual = false) {
      if (!navigator.onLine) {
        if (manual) emNotify('目前沒有網路，下面是之前存下的 AED 位置。', 'warn');
        renderSosInlineAeds(); renderAedLocations(); // 緊急頁清單先畫，地圖程式庫沒載入也看得到
        return;
      }
      // 沒有定位也沒有集合點：不查、不覆蓋已存的 AED（工項 78，D-01）
      const ref = aedReference();
      if (!ref) {
        if (manual) emNotify(aedNoGpsText(null), 'warn');
        renderSosInlineAeds(); renderAedLocations();
        return;
      }
      const center = { lat: roundCoord(ref.lat), lng: roundCoord(ref.lng) };
      if (manual) emNotify(ref.gps ? '正在找附近的 AED…' : `還沒取得位置，正在找「${ref.name}」附近的 AED…`);


      // 優先透過 GAS 代理查詢衛福部全國 AED 開放資料
      const url = getGasUrl();
      if (url) {
        try {
          const res = await fetchGasWithTimeout(`${url}?action=getAeds&lat=${center.lat}&lng=${center.lng}&_t=${Date.now()}`); // 逾時就改查 OSM（D-06）
          const json = await res.json();
          if (json.ok && Array.isArray(json.aeds) && json.aeds.length > 0) {
            aedsData = json.aeds;
            localStorage.setItem('camp_aeds_cache_v20', JSON.stringify(aedsData));
            renderSosInlineAeds(); renderAedLocations(); // 緊急頁清單先畫，地圖程式庫沒載入也看得到
            if (manual) emNotify(`找到附近 ${aedsData.length} 台 AED。`, 'success');
            return;
          }
        } catch (e) {}
      }


      // 備援：直接查詢 OpenStreetMap Overpass API 周邊 2.5km AED
      try {
        const query = `[out:json][timeout:10];node["emergency"="defibrillator"](around:2500,${center.lat},${center.lng});out body 25;`;
        const res = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query));
        const data = await res.json();
        if (data.elements && data.elements.length > 0) {
          aedsData = data.elements.map(el => ({
            name: (el.tags && (el.tags['defibrillator:location'] || el.tags.name || el.tags.operator)) || '公共 AED 點位',
            place: (el.tags && (el.tags['defibrillator:location'] || el.tags.description)) || 'OpenStreetMap 登錄點',
            addr: (el.tags && el.tags['addr:full']) || '',
            lat: el.lat,
            lng: el.lon
          }));
          localStorage.setItem('camp_aeds_cache_v20', JSON.stringify(aedsData));
          renderSosInlineAeds(); renderAedLocations(); // 緊急頁清單先畫，地圖程式庫沒載入也看得到
          if (manual) emNotify(`找到附近 ${aedsData.length} 台 AED。`, 'success');
          return;
        }
        if (manual) emNotify('附近查不到公開的 AED 資料。', 'warn');
      } catch (err) {
        if (manual) emNotify('AED 查詢太久沒有回應，請稍後再按「更新」。', 'warn');
      }
    }


    // 舊版 OSM「附近防空／避難設施」存下的地點沒有記來源：不逐筆加標籤，有存過地點就提醒一次（災防顧問）。
    // 只有那個查詢會用這個預設名稱，所以這個名稱旁加「（請核對）」，只改顯示、不改資料。
    const OSM_SHELTER_DEFAULT_NAME = '緊急避難設施';
    const SHELTER_CHECK_NOTICE_KEY = 'camp_shelter_check_notice_done';
    function updateShelterCheckNotice() {
      const el = document.getElementById('shelter-check-notice');
      if (!el) return;
      el.hidden = !(locationsData && locationsData.length > 0) || localStorage.getItem(SHELTER_CHECK_NOTICE_KEY) === '1';
    }
    function dismissShelterCheckNotice() {
      try { localStorage.setItem(SHELTER_CHECK_NOTICE_KEY, '1'); } catch (e) {}
      updateShelterCheckNotice();
    }


    function renderMapLocations() {
      populateAedLocationSelect();
      if (markersLayer) markersLayer.clearLayers();
      const listEl = document.getElementById('locations-list');
      listEl.innerHTML = '';
      if (!locationsData || locationsData.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">尚未建立任何避難點位</div>';
        return;
      }
      updateShelterCheckNotice();
      locationsData.forEach(loc => {
        if (markersLayer) L.marker([loc.lat, loc.lng]).addTo(markersLayer).bindPopup(buildPopupEl([{ tag: 'b', text: `${locTypeLabel(loc.type)} ${loc.name}` }, { text: loc.note || '' }]));
        let distHTML = '<span style="color:var(--text-muted); font-size:0.75rem;">未定位</span>';
        if (userPos) {
          const d = calcDistanceMeters(userPos.lat, userPos.lng, loc.lat, loc.lng);
          const bearing = calcBearingText(userPos.lat, userPos.lng, loc.lat, loc.lng);
          const distStr = d >= 1000 ? `${(d / 1000).toFixed(2)} 公里` : `${Math.round(d)} 公尺`;
          distHTML = `<div class="loc-dist">${bearing}<br>${distStr}</div>`;
        }
        const card = document.createElement('div');
        card.className = 'loc-card';
        card.innerHTML = `
          <div style="flex:1; cursor:pointer;" data-act="focus-loc" data-lat="${Number(loc.lat)}" data-lng="${Number(loc.lng)}">
            <div style="font-weight:800; font-size:0.95rem;">${escapeHtml(locTypeLabel(loc.type))} ${escapeHtml(loc.name)}${loc.name === OSM_SHELTER_DEFAULT_NAME ? '（請核對）' : ''}</div>
            <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">${escapeHtml(loc.note || '無備註')}・(${Number(loc.lat).toFixed(4)}, ${Number(loc.lng).toFixed(4)})</div>
          </div>
          ${distHTML}
          <button class="btn btn-primary" style="padding:5px 8px; font-size:0.76rem;" data-act="route" data-lat="${Number(loc.lat)}" data-lng="${Number(loc.lng)}" data-name="${escapeHtml(loc.name)}">🚶 路線</button>
          <button class="btn-edit-item" data-act="del-loc" data-id="${escapeHtml(loc.id)}" data-name="${escapeHtml(loc.name)}">🗑️</button>
        `;
        listEl.appendChild(card);
      });
    }


    async function planRouteTo(destLat, destLng, destName) {
      if (!userPos) {
        showToast('🛰️ 先取得目前 GPS 位置以規劃路線...', 'info');
        if (!navigator.geolocation) { showToast('❌ 無法取得 GPS', 'error'); return; }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setUserPos(pos);
            updateUserMarker();
            renderMapLocations();
            planRouteTo(destLat, destLng, destName);
          },
          () => showToast('❌ 請允許 GPS 定位後再規劃路線', 'error'),
          { enableHighAccuracy: true, timeout: 8000 }
        );
        return;
      }


      if (routeLayer) routeLayer.clearLayers();
      // 地圖程式庫沒載入時不畫線，但照常顯示距離、方向與 Google 地圖連結（② #28，工程顧問）
      const mapReady = typeof L !== 'undefined' && !!routeLayer && !!mapInstance;
      const banner = document.getElementById('route-banner');
      const infoText = document.getElementById('route-info-text');
      document.getElementById('gmap-nav-link').href = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=walking`;


      if (navigator.onLine) {
        try {
          const url = `https://router.project-osrm.org/route/v1/foot/${userPos.lng},${userPos.lat};${destLng},${destLat}?overview=full&geometries=geojson`;
          const res = await fetch(url);
          const data = await res.json();
          if (data.routes && data.routes.length > 0) {
            const r = data.routes[0];
            const coords = r.geometry.coordinates.map(c => [c[1], c[0]]);
            if (mapReady) {
              const line = L.polyline(coords, { color: '#2A9D8F', weight: 5, opacity: 0.9 }).addTo(routeLayer);
              mapInstance.fitBounds(line.getBounds(), { padding: [30, 30] });
            }
            const distKm = (r.distance / 1000).toFixed(2);
            const mins = Math.max(1, Math.round(r.duration / 60));
            infoText.innerText = `🚶 前往【${destName}】：步行約 ${distKm} 公里（約 ${mins} 分鐘）`;
            banner.style.display = 'flex';
            return;
          }
        } catch (e) {}
      }


      if (mapReady) {
        const straight = L.polyline([[userPos.lat, userPos.lng], [destLat, destLng]], {
          color: '#E07A5F', weight: 4, dashArray: '8, 8'
        }).addTo(routeLayer);
        mapInstance.fitBounds(straight.getBounds(), { padding: [30, 30] });
      }
      const d = calcDistanceMeters(userPos.lat, userPos.lng, destLat, destLng);
      const bearing = calcBearingText(userPos.lat, userPos.lng, destLat, destLng);
      const distStr = d >= 1000 ? `${(d / 1000).toFixed(2)} 公里` : `${Math.round(d)} 公尺`;
      infoText.innerText = `🟠 離線直線指引至【${destName}】：${bearing}・直線 ${distStr}`;
      banner.style.display = 'flex';
    }


    function clearRoute() {
      if (routeLayer) routeLayer.clearLayers();
      document.getElementById('route-banner').style.display = 'none';
    }


    function focusLocation(lat, lng) { if (mapInstance) mapInstance.setView([lat, lng], 16); }
    function centerOnFirstLocation() {
      if (locationsData.length > 0 && mapInstance) mapInstance.setView([locationsData[0].lat, locationsData[0].lng], 15);
      else showToast('目前沒有已儲存的點位', 'warn');
    }


    function updateUserMarker() {
      if (!mapInstance || !userPos) return;
      mapInstance.setView([userPos.lat, userPos.lng], 16);
      if (userMarker) mapInstance.removeLayer(userMarker);
      userMarker = L.circleMarker([userPos.lat, userPos.lng], {
        radius: 9, fillColor: '#E07A5F', color: '#FFF', weight: 3, fillOpacity: 1
      }).addTo(mapInstance).bindPopup('📍 我的目前位置').openPopup();
    }


    function locateMe() {
      if (!navigator.geolocation) { showToast('❌ 此裝置不支援 GPS', 'error'); return; }
      showToast('🛰️ 讀取 GPS 衛星座標中...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserPos(pos);
          updateUserMarker();
          renderMapLocations();
          showToast('✅ 已更新目前位置與方位距離', 'success');
        },
        (err) => showToast('⚠️ ' + gpsErrorText(err), 'warn'),
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }


    function openAddLocationModal() {
      const center = mapInstance ? mapInstance.getCenter() : { lat: 25.0330, lng: 121.5430 };
      const latInput = document.getElementById('loc-lat'), lngInput = document.getElementById('loc-lng');
      if (!latInput.value) latInput.value = (userPos ? userPos.lat : center.lat).toFixed(6);
      if (!lngInput.value) lngInput.value = (userPos ? userPos.lng : center.lng).toFixed(6);
      document.getElementById('loc-name').value = '';
      document.getElementById('loc-note').value = '';
      document.getElementById('loc-modal').classList.add('open');
    }


    async function saveLocationModal() {
      const name = document.getElementById('loc-name').value.trim();
      const type = document.getElementById('loc-type').value;
      const lat = parseFloat(document.getElementById('loc-lat').value);
      const lng = parseFloat(document.getElementById('loc-lng').value);
      const note = document.getElementById('loc-note').value.trim();
      if (!name || isNaN(lat) || isNaN(lng)) { showToast('請填寫完整名稱與經緯度', 'warn'); return; }


      const newLoc = { id: 'loc_' + Date.now(), name, type, lat, lng, note, creator: myChar || '家人' };
      locationsData.push(newLoc);
      localStorage.setItem(STORAGE_KEYS.LOCATIONS, JSON.stringify(locationsData));
      closeModal('loc-modal');
      renderMapLocations();


      const payload = { action: 'addLocation', location: newLoc };
      if (!navigator.onLine || !getGasUrl()) { enqueueAction(payload); showToast('🟠 已離線儲存點位', 'warn'); return; }
      try { await postToGas(payload); showToast('✅ 已同步避難點位', 'success'); }
      catch (err) { enqueueAction(payload); writeFailToast(err, '🟠 已轉入離線佇列'); }
    }


    async function deleteLocation(id, name) {
      if (!confirm(`確定要刪除點位【${name}】嗎？`)) return;
      locationsData = locationsData.filter(l => l.id !== id);
      localStorage.setItem(STORAGE_KEYS.LOCATIONS, JSON.stringify(locationsData));
      renderMapLocations();
      const payload = { action: 'deleteLocation', id };
      if (!navigator.onLine || !getGasUrl()) { enqueueAction(payload); showToast('🟠 已於本機移除', 'warn'); return; }
      try { await postToGas(payload); showToast('🗑️ 已刪除點位', 'success'); }
      catch (err) { enqueueAction(payload); writeFailToast(err, ''); }
    }


    function lat2tile(lat, zoom) { return Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, zoom)); }
    function lng2tile(lon, zoom) { return Math.floor((lon + 180) / 360 * Math.pow(2, zoom)); }


    async function downloadAreaTiles() {
      if (!navigator.onLine) { showToast('🟠 下載離線地圖需要網路連線', 'warn'); return; }
      if (!mapInstance) return;
      const center = mapInstance.getCenter();
      const minLat = center.lat - 0.014, maxLat = center.lat + 0.014;
      const minLng = center.lng - 0.016, maxLng = center.lng + 0.016;
      const urls = [];
      [13, 14, 15, 16].forEach(z => {
        const x1 = lng2tile(minLng, z), x2 = lng2tile(maxLng, z), y1 = lat2tile(maxLat, z), y2 = lat2tile(minLat, z);
        for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) {
          for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) urls.push(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`);
        }
      });
      const overLimit = (await tileCacheCount()) + urls.length > TILE_CACHE_MAX;
      if (!confirm(`準備下載目前畫面周邊約 2 公里範圍的離線圖磚（共 ${urls.length} 張），是否繼續？` + (overLimit ? `\n\n⚠️ ${TILE_LIMIT_MSG}` : ''))) return;


      const btn = document.getElementById('btn-download-tiles'), progEl = document.getElementById('tile-progress');
      btn.disabled = true; progEl.style.display = 'block';
      const cache = await caches.open('disaster-map-tiles-v1');
      let done = 0, tileFail = 0;
      for (let i = 0; i < urls.length; i += 6) {
        await Promise.all(urls.slice(i, i + 6).map(async (u) => {
          try { if (!(await cache.match(u))) { const res = await fetch(u); if (res.ok) await cache.put(u, res); else tileFail++; } } catch (e) { tileFail++; }
          done++;
        }));
        progEl.innerText = `📥 下載離線地圖中：${done} / ${urls.length} 張 (${Math.round((done / urls.length) * 100)}%)`;
      }
      btn.disabled = false;
      const trimmed = await trimTileCacheToMax();
      updateTileCacheCount();
      if (tileFail) {
        const msg = `⚠️ 有 ${tileFail} 張地圖沒下載到，請在網路穩定時再按一次。` + (trimmed ? TILE_LIMIT_MSG : '');
        progEl.innerText = msg;
        showToast(msg, 'warn', { sticky: true });
      } else {
        progEl.innerText = '✅ 已完成區域離線地圖快取！' + (trimmed ? TILE_LIMIT_MSG : '');
        showToast(trimmed ? '⚠️ ' + TILE_LIMIT_MSG : '✅ 離線地圖下載完成', trimmed ? 'warn' : 'success', trimmed ? { sticky: true } : undefined);
      }
    }


    // 離線圖磚上限：和 sw.js 的 TILE_CACHE_MAX 同一個數字（工項 79，E-10）。超過就刪最早存的，下載前先說清楚，不默默刪（工程顧問）
    const TILE_CACHE_MAX = 3000;
    const TILE_LIMIT_MSG = '離線地圖已達上限，較早下載的地區會被刪掉。';
    async function tileCacheCount() {
      if (!('caches' in window)) return 0;
      return (await (await caches.open('disaster-map-tiles-v1')).keys()).length;
    }
    async function trimTileCacheToMax() {
      if (!('caches' in window)) return 0;
      const cache = await caches.open('disaster-map-tiles-v1');
      const keys = await cache.keys();
      const extra = keys.length - TILE_CACHE_MAX;
      if (extra > 0) await Promise.all(keys.slice(0, extra).map(k => cache.delete(k)));
      return Math.max(0, extra);
    }


    async function updateTileCacheCount() {
      if (!('caches' in window)) return;
      const cache = await caches.open('disaster-map-tiles-v1');
      const keys = await cache.keys();
      document.getElementById('tile-cache-count').innerText = `本機已快取 ${keys.length} 張圖磚`;
    }
