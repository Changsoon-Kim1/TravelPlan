/* 경로 주변 지명·야영지 (OpenStreetMap, Overpass API)
   전체 경로만 있는 여행(John Muir Trail 등)에서 경로 3km 안의 야영지·대피소·식수·고개·봉우리·호수·초원·지명을
   한 번 받아 이 기기에 30일 저장하고, 지도 축척에 맞게 보여 준다. 서버(Supabase)에는 저장하지 않는다. */
(function () {
  'use strict';
  const { esc, toast, links } = TPUtil;
  const C = TPCore;
  const RADIUS_M = 3000;
  const TTL = 30 * 864e5;
  const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
  // z: 이 축척부터 표시, lz: 이 축척부터 이름도 표시
  const TYPES = {
    camp: { icon: '⛺', label: '야영지', z: 11, lz: 13 },
    hut: { icon: '🛖', label: '대피소·산장', z: 10, lz: 12 },
    ranger: { icon: '🏠', label: '레인저 스테이션', z: 10, lz: 12 },
    water: { icon: '💧', label: '식수·샘', z: 12, lz: 14 },
    pass: { icon: '⛰', label: '고개', z: 8, lz: 9 },
    peak: { icon: '▲', label: '봉우리', z: 10, lz: 11 },
    lake: { icon: '', label: '호수', z: 10, lz: 10 },
    meadow: { icon: '', label: '초원(메도)', z: 11, lz: 11 },
    place: { icon: '•', label: '지명', z: 10, lz: 10 },
    trailhead: { icon: '🚏', label: '트레일헤드', z: 10, lz: 12 },
    fall: { icon: '💦', label: '폭포', z: 11, lz: 12 }
  };
  // 도착지 이름을 붙일 때 우선순위 (작을수록 먼저)
  const NAME_RANK = { camp: 0, lake: 1, meadow: 2, pass: 3, hut: 4, ranger: 5, place: 6, trailhead: 7, fall: 8, peak: 9 };

  let R = null, list = [], state = 'off', key = '', layer = null, campsOn = true, namesOn = true, bound = null, onState = function () {};

  function classify(t) {
    if (t.tourism === 'camp_site') return 'camp';
    if (t.tourism === 'wilderness_hut' || t.tourism === 'alpine_hut' || t.amenity === 'shelter') return 'hut';
    if (t.amenity === 'ranger_station') return 'ranger';
    if (t.amenity === 'drinking_water' || t.natural === 'spring') return 'water';
    if (t.mountain_pass === 'yes' || t.natural === 'saddle') return 'pass';
    if (t.natural === 'peak') return 'peak';
    if (t.natural === 'water') return 'lake';
    if (t.landuse === 'meadow' || t.natural === 'grassland') return 'meadow';
    if (t.highway === 'trailhead') return 'trailhead';
    if (t.waterway === 'waterfall') return 'fall';
    if (t.place) return 'place';
    return null;
  }
  // 경로를 1.5km 간격 정도로 줄여 "경로 주변" 검색선으로 쓴다
  function corridor() {
    const out = [R.pts[0]]; let last = 0;
    for (let i = 1; i < R.pts.length; i++) if (R.cum[i] - R.cum[last] >= 1.5 || i === R.pts.length - 1) { out.push(R.pts[i]); last = i; }
    return out.map((p) => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(',');
  }
  function query() {
    const a = '(around:' + RADIUS_M + ',' + corridor() + ')';
    return '[out:json][timeout:150];(' +
      'nwr["tourism"~"^(camp_site|wilderness_hut|alpine_hut)$"]' + a + ';' +
      'nwr["amenity"~"^(shelter|ranger_station|drinking_water)$"]' + a + ';' +
      'node["natural"~"^(peak|saddle)$"]["name"]' + a + ';' +
      'node["natural"="spring"]' + a + ';' +
      'node["mountain_pass"="yes"]' + a + ';' +
      'nwr["natural"="water"]["name"]' + a + ';' +
      'nwr["landuse"="meadow"]["name"]' + a + ';' +
      'nwr["natural"="grassland"]["name"]' + a + ';' +
      'node["place"]["name"]' + a + ';' +
      'node["highway"="trailhead"]' + a + ';' +
      'node["waterway"="waterfall"]' + a + ';' +
      ');out center tags qt;';
  }
  function nearest(lat, lng) {
    let best = 0, bd = Infinity; const k = Math.cos(lat * Math.PI / 180);
    for (let i = 0; i < R.pts.length; i++) { const p = R.pts[i], dx = (p[1] - lng) * k, dy = p[0] - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    return best;
  }
  // Overpass 결과 → [lat, lng, type, name, ele, km, off]
  function parse(json) {
    const out = [];
    (json.elements || []).forEach((el) => {
      const t = el.tags || {}, type = classify(t); if (!type) return;
      const lat = el.lat != null ? el.lat : el.center && el.center.lat, lng = el.lon != null ? el.lon : el.center && el.center.lon;
      if (lat == null || lng == null) return;
      const name = String(t.name || t['name:en'] || '').slice(0, 80);
      const ele = parseFloat(String(t.ele || '').replace(',', '.'));
      const i = nearest(lat, lng), off = C.haversineKm([lat, lng], R.pts[i]);
      if (off > RADIUS_M / 1000 + 1.5 && type !== 'lake' && type !== 'meadow') return;
      if (out.some((o) => o[2] === type && o[3] === name && C.haversineKm([o[0], o[1]], [lat, lng]) < 0.3)) return; // 겹침 제거
      out.push([Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5, type, name, isFinite(ele) ? Math.round(ele) : null, Math.round(R.cum[i] * 10) / 10, Math.round(off * 100) / 100]);
    });
    return out.sort((a, b) => a[5] - b[5]);
  }
  async function fetchAll() {
    const body = 'data=' + encodeURIComponent(query());
    let lastErr = null;
    for (const url of ENDPOINTS) {
      try {
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 170000);
        const r = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        clearTimeout(timer);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('불러오지 못함');
  }
  function setState(s) { state = s; onState(); }
  async function load(force) {
    const myKey = key;
    if (!force) {
      try { const c = JSON.parse(localStorage.getItem('tp_poi:' + myKey) || 'null'); if (c && Array.isArray(c.list) && Date.now() - c.t < TTL) { list = c.list; setState('ready'); draw(); return; } } catch (e) { /* 아래에서 새로 받음 */ }
    }
    setState('loading');
    try {
      const json = await fetchAll();
      if (myKey !== key) return;
      list = parse(json);
      try { localStorage.setItem('tp_poi:' + myKey, JSON.stringify({ t: Date.now(), list })); } catch (e) { /* 저장 공간 부족: 이번에만 표시 */ }
      setState('ready'); draw();
      toast('경로 주변 지명 ' + list.length + '곳을 불러왔어요 (야영지 ' + list.filter((p) => p[2] === 'camp').length + ')');
    } catch (e) {
      if (myKey !== key) return;
      setState('error');
      toast('주변 지명을 불러오지 못했어요 (OpenStreetMap 서버 응답 없음). 위쪽 🏷 버튼을 눌러 다시 시도해 주세요.', 'err');
    }
  }

  function draw() {
    const map = TPMap.leaflet();
    if (!map) return;
    if (layer) { layer.remove(); layer = null; }
    if (!R || state !== 'ready' || (!campsOn && !namesOn)) return;
    if (bound !== map) { map.on('zoomend moveend', () => { if (R) draw(); }); bound = map; }
    const z = map.getZoom(), b = map.getBounds && map.getBounds();
    const inView = (p) => !b || !b.pad || b.pad(0.2).contains([p[0], p[1]]);
    layer = L.layerGroup().addTo(map);
    let n = 0;
    list.forEach((p) => {
      const ty = TYPES[p[2]]; if (!ty) return;
      const isCamp = p[2] === 'camp' || p[2] === 'hut';
      if (isCamp ? !campsOn : !namesOn) return;
      if (z < ty.z || n > 600 || !inView(p)) return;
      n++;
      const showName = z >= ty.lz && (p[3] || p[2] === 'camp');
      const label = (p[3] || ty.label) + (p[4] != null && (p[2] === 'pass' || p[2] === 'peak') ? ' ' + p[4].toLocaleString('ko-KR') + 'm' : '');
      const html = '<div class="poi poi-' + p[2] + '">' + (ty.icon ? '<span class="poi-i">' + ty.icon + '</span>' : '') + (showName || !ty.icon ? '<span class="poi-t">' + esc(label) + '</span>' : '') + '</div>';
      const mk = L.marker([p[0], p[1]], { icon: L.divIcon({ className: 'poi-wrap', html, iconSize: null }), zIndexOffset: isCamp ? 250 : 150, keyboard: false, title: label });
      mk.on('click', (e) => {
        if (window.TPStages && TPStages.picking()) { TPStages.pickAt(p[0], p[1]); return; }
        L.popup({ offset: [0, -6] }).setLatLng([p[0], p[1]]).setContent('<b>' + esc(label) + '</b><br><small>' + ty.label + ' · 경로 ' + p[5] + 'km 지점' + (p[6] >= 0.05 ? '에서 ' + p[6] + 'km 떨어짐' : '') + '</small>' +
          '<br><a href="' + esc(links.googleMap(p[0] + ',' + p[1])) + '" target="_blank" rel="noopener noreferrer">구글 지도 ↗</a>').openOn(map);
      });
      mk.addTo(layer);
    });
  }

  window.TPTrailPoi = {
    // TPStages 가 부른다. r 이 null 이면 끈다
    setRoute(r, routeKey, cb) {
      onState = cb || onState;
      if (!r) { R = null; key = ''; list = []; state = 'off'; draw(); return; }
      if (routeKey === key && R) { R = r; draw(); return; }
      R = r; key = routeKey; list = []; draw(); load(false);
    },
    redraw: draw,
    status: () => ({ state, count: list.length, camps: list.filter((p) => p[2] === 'camp').length, campsOn, namesOn }),
    toggleCamps(v) { campsOn = v; draw(); },
    toggleNames() { if (state === 'error' || state === 'off') { load(true); return; } namesOn = !namesOn; draw(); onState(); },
    reload: () => load(true),
    // 경로 위 i번째 점 근처(maxKm 안)에서 가장 알맞은 이름
    nameNear(pt, maxKm) {
      let best = null, bs = Infinity;
      list.forEach((p) => {
        if (!p[3] || NAME_RANK[p[2]] == null) return;
        const d = C.haversineKm([p[0], p[1]], pt); if (d > maxKm) return;
        const score = NAME_RANK[p[2]] + d / maxKm; if (score < bs) { bs = score; best = p; }
      });
      return best ? best[3] : null;
    },
    TYPES
  };
})();
