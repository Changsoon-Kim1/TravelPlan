/* 지도: Leaflet + OpenStreetMap 계열(키 불필요). 코스를 색으로 구분해 그린다. */
(function () {
  'use strict';
  const { esc } = TPUtil;

  let map = null;
  let ready = false;
  let pinLayer = null, searchLayer = null, favLayer = null;
  const favMarkers = {};
  const pinMarkers = {};      // eventId -> marker
  let onPickPlace = () => {};  // 지도를 길게 눌렀을 때
  let colors = {};
  let olleOn = true;          // 일반 여행에서는 올레 코스를 그리지 않는다
  let routes = {};            // 올린 GPX 경로 { courseId: [[lat,lon],...] }
  let selectedId = null;
  let scheduled = new Set();
  let filterFn = () => true;
  let onSelect = () => {};
  const groups = {};          // courseId -> { group, line, hit, badge, exact }
  const courseById = {};

  function pathFor(c) {
    if (routes[c.id] && routes[c.id].length > 1) return { path: routes[c.id], exact: true };
    if (c.extra || !window.APPROX_COURSES[c.id]) return null; // 내가 추가한 코스는 GPX가 있어야 그린다
    return { path: TPCore.approxPath(window.APPROX_COURSES[c.id], window.APPROX_ANCHORS), exact: false };
  }
  function labelText(c) {
    if (c.extra) return c.icon + ' ' + (c.name.length > 6 ? c.name.slice(0, 6) + '…' : c.name);
    return c.id.replace(/^0/, '') + (window.OLLE_SPRING_IDS.includes(c.id) ? '🌸' : '');
  }
  // 내 일정에 든 코스는 굵고 진하게, 아닌 코스는 가늘고 연하게 (선택하면 둘 다 잠시 강조)
  function lineStyle(c, exact) {
    const sel = selectedId === c.id, sch = scheduled.has(c.id);
    const weight = sch ? (sel ? 7 : 5) : (sel ? 5 : 3);
    const opacity = (sch || sel) ? 1 : 0.62;
    return { color: colors[c.id], weight, opacity, dashArray: exact ? null : (sch ? '12 8' : '8 8'), lineCap: 'round', lineJoin: 'round' };
  }
  // 선 아래에 깔리는 흰 테두리: 일정 코스는 두껍게, 나머지는 얇고 연하게
  function casingStyle(c) {
    const sel = selectedId === c.id, sch = scheduled.has(c.id);
    const weight = sch ? (sel ? 10 : 8) : (sel ? 8 : 5);
    return { color: '#fff', weight, opacity: (sch || sel) ? 0.95 : 0.55, lineCap: 'round', lineJoin: 'round', interactive: false };
  }
  // 일정 코스 꼬리표: "4/12(월) 10:00~15:00" (같은 코스를 여러 번 잡았으면 가장 이른 일정 + 건수)
  function scheduleTag(c) {
    const list = scheduled.get ? scheduled.get(c.id) : null;
    if (!list || !list.length) return '';
    const ev = list[0];
    let t = TPUtil.fmtTag(ev);
    if (list.length > 1) t += ' +' + (list.length - 1);
    return '<span class="course-tag">' + esc(t) + '</span>';
  }
  function badgeIcon(c) {
    const sel = selectedId === c.id, sch = scheduled.has(c.id);
    return L.divIcon({
      className: 'course-badge-wrap',
      html: '<div class="course-badge' + (sel ? ' sel' : '') + (sch ? ' sch' : '') + '" style="background:' + colors[c.id] + ';color:#fff">' +
        esc(labelText(c)) + (sch ? '<i>✓</i>' : '') + (sch ? scheduleTag(c).replace('<span', '<span style="color:' + colors[c.id] + ';border-color:' + colors[c.id] + '"') : '') + '</div>',
      iconSize: null,
      zIndexOffset: 0
    });
  }

  function drawCourse(c) {
    if (groups[c.id]) { groups[c.id].group.remove(); delete groups[c.id]; }
    if (!olleOn) return;
    const pf = pathFor(c);
    if (!pf) return;
    const { path, exact } = pf;
    const pick = () => onSelect(c.id);
    const hit = L.polyline(path, { color: '#000', weight: 22, opacity: 0, bubblingMouseEvents: false }).on('click', pick);
    const casing = L.polyline(path, casingStyle(c)).on('click', pick);
    const line = L.polyline(path, lineStyle(c, exact)).on('click', pick);
    const mid = path[Math.floor((path.length - 1) / 2)];
    const badge = L.marker(mid, { icon: badgeIcon(c), keyboard: false, riseOnHover: true }).on('click', pick);
    const group = L.layerGroup([hit, casing, line, badge]);
    groups[c.id] = { group, line, casing, hit, badge, exact };
    if (filterFn(c)) group.addTo(map);
  }

  function restyle(id) {
    const g = groups[id], c = courseById[id];
    if (!g || !c) return;
    g.casing.setStyle(casingStyle(c));
    g.line.setStyle(lineStyle(c, g.exact));
    g.badge.setIcon(badgeIcon(c));
    if (selectedId === id || scheduled.has(id)) { g.casing.bringToFront(); g.line.bringToFront(); }
    g.badge.setZIndexOffset(scheduled.has(id) ? 800 : (selectedId === id ? 1000 : 0));
  }

  const KIND = TPUtil.KIND;
  // 네이버 지도에서 이 장소 열기 (검색 링크; 휴대폰에선 네이버 지도 앱으로 이어질 수 있음)
  function naverLink(name) {
    const q = String(name || '').trim();
    if (!q) return '';
    return '<a class="btn small naver" target="_blank" rel="noopener" href="' + esc(TPUtil.links.naverMap(olleOn && !/제주/.test(q) ? '제주 ' + q : q)) + '">🗺 네이버 지도</a>';
  }
  function pinPopupHtml(e) {
    const canEdit = TPData.canEdit();
    return '<div class="pin-pop"><b>' + esc((KIND[e.kind] || KIND.other).icon + ' ' + e.title) + '</b>' +
      '<div class="muted sm">' + esc(TPUtil.fmtDay(e.day) + (e.end_day && e.end_day !== e.day ? '~' + TPUtil.fmtDay(e.end_day) : '') + ' ' + (e.end_day && e.end_day !== e.day ? '' : TPUtil.fmtTimeRange(e))) + '</div>' +
      (e.place && e.place !== e.title ? '<div class="muted sm">📍 ' + esc(e.place) + '</div>' : '') +
      '<div class="pin-act">' + naverLink(e.place || e.title) + '</div>' +
      (canEdit ? '<div class="pin-act"><button class="btn small" data-pin-edit="' + esc(e.id) + '">수정</button><button class="btn small danger" data-pin-del="' + esc(e.id) + '">삭제</button></div>' : '') + '</div>';
  }
  function placePopupHtml(pl) {
    return '<div class="pin-pop"><b>⭐ ' + esc(pl.name) + '</b>' + (pl.addr ? '<div class="muted sm">' + esc(pl.addr) + '</div>' : '') +
      '<div class="pin-act">' + naverLink(pl.name) + '</div>' +
      (TPData.canEdit() ? '<div class="pin-act"><button class="btn small primary" data-place-add="' + esc(pl.id) + '">📅 일정에 추가</button>' +
        '<button class="btn small danger" data-place-del="' + esc(pl.id) + '">표시 해제</button></div>' : '') + '</div>';
  }
  let foundPlace = null;
  function foundPopupHtml(p) {
    foundPlace = p;
    return '<div class="pin-pop"><b>' + esc(p.name) + '</b>' + (p.addr ? '<div class="muted sm">' + esc(p.addr) + '</div>' : '') +
      '<div class="pin-act">' + naverLink(p.name) + '</div>' +
      (TPData.canEdit() ? '<div class="pin-act"><button class="btn small" data-found-mark="1">⭐ 지도에 표시</button><button class="btn small primary" data-found-add="1">📅 일정에 추가</button></div>' : '') + '</div>';
  }

  function addBaseLayers() {
    const osmAttr = '© OpenStreetMap contributors';
    document.addEventListener('click', (ev) => {
      const b = ev.target.closest && ev.target.closest('.pin-pop button');
      if (!b) return;
      if (b.dataset.pinEdit) { const e = S.events.find((x) => x.id === b.dataset.pinEdit); map.closePopup(); if (e) TPDialogs.openEventModal({ event: e }); }
      else if (b.dataset.pinDel) { map.closePopup(); TPDialogs.deleteEvent(b.dataset.pinDel); }
      else if (b.dataset.foundMark && foundPlace) { const p = foundPlace; map.closePopup(); App.markPlace(p); }
      else if (b.dataset.placeDel) { map.closePopup(); App.unmarkPlace(b.dataset.placeDel); }
      else if (b.dataset.placeAdd) {
        const pl = S.places.find((x) => x.id === b.dataset.placeAdd); map.closePopup();
        if (pl) TPDialogs.openEventModal({ defaults: { kind: 'other', title: pl.name, place: pl.name, lat: pl.lat, lng: pl.lng } });
      }
      else if (b.dataset.foundAdd && foundPlace) {
        const p = foundPlace; map.closePopup(); searchLayer.clearLayers();
        TPDialogs.openEventModal({ defaults: { kind: 'other', title: p.name, place: p.name, lat: p.lat, lng: p.lng } });
      }
    });
    const bases = {
      'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: osmAttr }),
      'OpenStreetMap (대체 서버)': L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxNativeZoom: 18, maxZoom: 19, attribution: osmAttr }),
      '지형 (OpenTopoMap)': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19,
        attribution: 'Map data: © OpenStreetMap contributors, SRTM | Style: © OpenTopoMap (CC-BY-SA)'
      }),
      '위성 (Esri)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxNativeZoom: 18, maxZoom: 19, attribution: 'Tiles © Esri — Maxar, Earthstar Geographics'
      }),
      '위성 (브이월드)': vwSat(),
      '위성+지명 (브이월드)': L.layerGroup([vwSat(), L.tileLayer(VWORLD_URL('Hybrid', 'png'), Object.assign({}, VW_OPTS, { attribution: '' }))])
    };
    // 브이월드는 국내 지도라 해외에서는 빈 화면: 타일을 하나도 못 받으면 Esri 위성으로 바꾼다
    ['위성 (브이월드)', '위성+지명 (브이월드)'].forEach((nm) => {
      const lay = bases[nm], sat = lay.getLayers ? lay.getLayers()[0] : lay;
      let vok = 0, verr = 0, warned = false;
      sat.on('tileload', () => { vok++; });
      sat.on('tileerror', () => {
        verr++;
        if (!warned && vok === 0 && verr >= 8 && map.hasLayer(lay)) {
          warned = true; map.removeLayer(lay); bases['위성 (Esri)'].addTo(map);
          TPUtil.toast('브이월드 지도를 받을 수 없어 Esri 위성으로 바꿨어요 (브이월드는 국내만 나와요)');
        }
      });
    });
    // 고른 지도 종류를 이 기기에 기억
    map.on('baselayerchange', (e) => { try { localStorage.setItem('tp_base', e.name); } catch (er) { /* 무시 */ } });
    const main = bases['OpenStreetMap'];
    let saved = null; try { saved = localStorage.getItem('tp_base'); } catch (er) { /* 무시 */ }
    if (saved && bases[saved] && saved !== 'OpenStreetMap') bases[saved].addTo(map); else main.addTo(map);
    // 공식 OSM 서버가 막히면(403 등) 자동으로 대체 서버로 전환
    let ok = 0, err = 0, switched = false;
    main.on('tileload', () => { ok++; });
    main.on('tileerror', () => {
      err++;
      if (!switched && ok === 0 && err >= 6) {
        switched = true;
        map.removeLayer(main);
        bases['OpenStreetMap (대체 서버)'].addTo(map);
        TPUtil.toast('기본 지도 서버에 연결할 수 없어 대체 서버로 전환했어요');
      }
    });
    layersCtl = L.control.layers(bases, null, { position: 'topright', collapsed: true }).addTo(map);
    // 손가락 터치로도 열리게: 접힌 버튼을 누르면 직접 펼친다 (마우스는 원래대로 올리면 펼쳐짐)
    const lc = layersCtl, box = lc.getContainer();
    if (box instanceof Element) {
    let lastTap = 0;
    const onToggle = (e) => {
      if (!e.target.closest || !e.target.closest('.leaflet-control-layers-toggle')) return;
      e.preventDefault(); e.stopPropagation();
      if (Date.now() - lastTap < 500) return; lastTap = Date.now();
      lc.expand();
    };
    box.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') onToggle(e); }, true);
    box.addEventListener('touchend', onToggle, true);
    box.addEventListener('click', onToggle, true);
    map.on('baselayerchange', () => setTimeout(() => lc.collapse(), 150));
    }
  }

  let layersCtl = null;
  // 브이월드(국토교통부) 인증키: changsoon-kim1.github.io 에서만 동작하도록 등록된 키 (GPX Tracker와 같은 키)
  const VWORLD_KEY = 'B5C73A21-7CE5-48A6-B61D-3EC9809F5584';
  const VWORLD_URL = (layer, ext) => 'https://api.vworld.kr/req/wmts/1.0.0/' + VWORLD_KEY + '/' + layer + '/{z}/{y}/{x}.' + ext;
  const VW_OPTS = { minZoom: 6, maxNativeZoom: 19, maxZoom: 19, attribution: '© 브이월드(국토교통부)' };
  const vwSat = () => L.tileLayer(VWORLD_URL('Satellite', 'jpeg'), Object.assign({}, VW_OPTS));
  const TPMap = {
    init(opts) {
      onSelect = opts.onSelect;
      const el = document.getElementById('map');
      if (typeof L === 'undefined') {
        el.innerHTML = '<div class="map-fail">지도 라이브러리를 불러오지 못했습니다.<br>인터넷 연결을 확인하고 새로고침해 주세요.</div>';
        return false;
      }
      window.OLLE_COURSES.forEach((c) => { courseById[c.id] = c; });
      colors = TPCore.assignColors(window.OLLE_COURSES);
      map = L.map(el, { zoomControl: false }).setView([33.38, 126.55], 10);
      L.control.zoom({ position: 'bottomright' }).addTo(map);
      // 확대·축소하면 +/- 버튼 옆에 지금 레벨을 1초 보여 준다
      const zb = document.createElement('div'); zb.id = 'zoomBubble'; zb.className = 'zoom-bubble'; zb.hidden = true; el.appendChild(zb);
      let zbTimer = null;
      map.on('zoomend', () => {
        const z = map.getZoom(); if (typeof z !== 'number') return;
        zb.textContent = '레벨 ' + (Math.round(z * 10) / 10); zb.hidden = false;
        clearTimeout(zbTimer); zbTimer = setTimeout(() => { zb.hidden = true; }, 1000);
      });
      map.attributionControl.setPrefix(false);
      pinLayer = L.layerGroup().addTo(map);
      favLayer = L.layerGroup().addTo(map);
      searchLayer = L.layerGroup().addTo(map);
      onPickPlace = opts.onPickPlace || onPickPlace;
      map.on('contextmenu', (e) => onPickPlace(e.latlng.lat, e.latlng.lng)); // 길게 누르기(PC는 우클릭)
      addBaseLayers();
      window.OLLE_COURSES.forEach(drawCourse);
      ready = true;
      return true;
    },
    ready: () => ready,
    leaflet: () => (ready ? map : null),
    // 코스 목록(올레 + 추가 코스)이 바뀌었을 때: 색·목록을 다시 맞추고, 없어진 코스는 지운다
    setCourses() {
      Object.keys(courseById).forEach((k) => delete courseById[k]);
      window.OLLE_COURSES.forEach((c) => { courseById[c.id] = c; });
      colors = TPCore.assignColors(window.OLLE_COURSES);
      if (!ready) return;
      Object.keys(groups).forEach((id) => { if (!courseById[id]) { groups[id].group.remove(); delete groups[id]; } });
      if (selectedId && !courseById[selectedId]) selectedId = null;
    },
    // 여행 종류에 맞게: 올레 여행이면 코스를 그리고, 일반 여행이면 숨긴다
    setMode(mode) {
      const on = mode !== 'general';
      if (on === olleOn) return;
      olleOn = on;
      selectedId = null;
      if (ready) window.OLLE_COURSES.forEach(drawCourse);
    },
    // 여행의 지도 시작 위치로 이동 (올레 여행이면 제주 전체)
    goTo(trip) {
      if (!ready) return;
      map.closePopup(); searchLayer.clearLayers();
      if (trip && trip.mode === 'general') {
        // 애니메이션 없이 바로 옮긴다: 이동 애니메이션 중에 경로 맞춤(fitBounds)이 오면 Leaflet이 그 요청을 무시한다
        if (trip.map_lat != null && trip.map_lng != null) map.setView([trip.map_lat, trip.map_lng], trip.map_zoom || 11, { animate: false });
        else map.setView([36.5, 127.8], 7, { animate: false });
      } else map.setView([33.38, 126.55], 10, { animate: false });
    },
    // 지도 종류 메뉴가 펼쳐져 있으면 접는다 (뒤로 가기)
    collapseLayers() { const b = layersCtl && layersCtl.getContainer(); if (b instanceof Element && b.classList.contains('leaflet-control-layers-expanded') === true) { layersCtl.collapse(); return true; } return false; },
    colorOf: (id) => colors[id],
    isExact: (id) => !!(routes[id] && routes[id].length > 1),
    exactCount: () => Object.keys(routes).filter((id) => routes[id] && routes[id].length > 1).length,

    setRoutes(r) {
      routes = r || {};
      if (!ready) return;
      window.OLLE_COURSES.forEach(drawCourse);
    },
    setScheduled(set) {
      scheduled = set;
      if (!ready) return;
      window.OLLE_COURSES.forEach((c) => restyle(c.id));
    },
    // 일정에 위치가 있는 것들을 핀으로 (날짜·시간 꼬리표 포함)
    setEventPins(events) {
      if (!ready) return;
      pinLayer.clearLayers();
      Object.keys(pinMarkers).forEach((k) => delete pinMarkers[k]);
      events.filter((e) => e.lat != null && e.lng != null && !e.course_id).forEach((e) => {
        const k = KIND[e.kind] || KIND.other;
        const icon = L.divIcon({
          className: 'pin-wrap',
          html: '<div class="pin"><span class="pin-dot">' + k.icon + '</span><span class="pin-tag">' + esc(TPUtil.fmtPinTag(e)) + '</span></div>',
          iconSize: null
        });
        const m = L.marker([e.lat, e.lng], { icon, riseOnHover: true, zIndexOffset: 450 });
        m.bindPopup(() => pinPopupHtml(e), { closeButton: true, minWidth: 190 });
        m.addTo(pinLayer);
        pinMarkers[e.id] = m;
      });
    },
    showPin(id) {
      const m = pinMarkers[id];
      if (!m || !ready) return false;
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 14));
      m.openPopup();
      return true;
    },
    // 관심 장소(날짜 없이 지도에만 ⭐ 표시)
    setPlacePins(places) {
      if (!ready) return;
      favLayer.clearLayers();
      Object.keys(favMarkers).forEach((k) => delete favMarkers[k]);
      places.forEach((pl) => {
        const icon = L.divIcon({
          className: 'pin-wrap',
          html: '<div class="pin fav"><span class="pin-dot">⭐</span><span class="pin-tag">' + esc(pl.name) + '</span></div>',
          iconSize: null
        });
        const m = L.marker([pl.lat, pl.lng], { icon, riseOnHover: true, zIndexOffset: 400 });
        m.bindPopup(() => placePopupHtml(pl), { closeButton: true, minWidth: 190 });
        m.addTo(favLayer);
        favMarkers[pl.id] = m;
      });
    },
    showPlace(id) {
      const m = favMarkers[id];
      if (!m || !ready) return false;
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 15));
      m.openPopup();
      return true;
    },
    // 검색 결과(임시 마커): 일정에 추가하기 전까지만 보인다
    showFound(place) {
      if (!ready) return;
      searchLayer.clearLayers();
      const m = L.marker([place.lat, place.lng], { icon: L.divIcon({ className: 'pin-wrap', html: '<div class="pin found"><span class="pin-dot">📍</span></div>', iconSize: null }), zIndexOffset: 900 });
      m.bindPopup(foundPopupHtml(place), { closeButton: true, minWidth: 190 });
      m.addTo(searchLayer);
      map.setView([place.lat, place.lng], Math.max(map.getZoom(), 15));
      m.openPopup();
    },
    clearFound() { if (searchLayer) searchLayer.clearLayers(); },
    setFilter(fn) {
      filterFn = fn;
      if (!ready) return;
      window.OLLE_COURSES.forEach((c) => {
        const g = groups[c.id];
        if (!g) return;
        if (fn(c)) g.group.addTo(map); else g.group.remove();
      });
    },
    select(id, opts) {
      const prev = selectedId;
      selectedId = id;
      if (!ready) return;
      if (prev && prev !== id) restyle(prev);
      if (id) {
        restyle(id);
        if (!opts || opts.fit !== false) TPMap.fit(id);
      }
    },
    fit(id) {
      if (!ready || !groups[id]) return;
      const wide = window.innerWidth >= 900;
      map.fitBounds(groups[id].line.getBounds(), {
        paddingTopLeft: [30, 70],
        paddingBottomRight: wide ? [450, 30] : [30, Math.round(window.innerHeight * 0.55)],
        maxZoom: 13, animate: true
      });
    },
    invalidate() { if (ready) map.invalidateSize(); }
  };
  window.TPMap = TPMap;
})();
