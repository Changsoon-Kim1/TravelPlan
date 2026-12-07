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
  // z: 이 레벨부터 표시, lz: 이 레벨부터 이름도 표시, near: 이 레벨 아래에서는 경로 1km 안만 (prio 작을수록 먼저 자리 차지)
  const TYPES = {
    pass: { icon: '⛰', label: '고개', z: 13, lz: 13, prio: 0 },
    camp: { icon: '⛺', label: '야영지', z: 11, lz: 12, prio: 1 },
    hut: { icon: '🛖', label: '대피소·산장', z: 12, lz: 12, prio: 2 },
    ranger: { icon: '🏠', label: '레인저 스테이션', z: 12, lz: 12, prio: 3 },
    lake: { icon: '', label: '호수', z: 12, lz: 12, near: 14, prio: 4 },
    place: { icon: '•', label: '지명', z: 12, lz: 12, prio: 5 },
    peak: { icon: '▲', label: '봉우리', z: 12, lz: 13, near: 14, prio: 6 },
    trailhead: { icon: '🚏', label: '트레일헤드', z: 12, lz: 12, prio: 7 },
    meadow: { icon: '', label: '초원(메도)', z: 13, lz: 13, near: 15, prio: 8 },
    water: { icon: '💧', label: '식수·샘', z: 13, lz: 13, prio: 9 },
    fall: { icon: '💦', label: '폭포', z: 13, lz: 13, prio: 10 }
  };
  // 도착지 이름을 붙일 때 우선순위 (작을수록 먼저)
  const NAME_RANK = { camp: 0, lake: 1, meadow: 2, pass: 3, hut: 4, ranger: 5, place: 6, trailhead: 7, fall: 8, peak: 9 };

  let lastError = '', drawn = 0;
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
  // 경로를 약 25km씩 나눠 구간마다 사각형(경로 + 3km 여유)으로 찾는다.
  // (경로선 주변 검색 around 는 긴 경로에서 서버 시간 초과가 나서 바꿈) 결과는 parse 에서 경로 거리로 다시 거른다
  function boxes() {
    const out = []; let s0 = 0;
    for (let i = 1; i < R.pts.length; i++) {
      if (R.cum[i] - R.cum[s0] >= 25 || i === R.pts.length - 1) {
        let s = 90, w = 180, n = -90, e = -180;
        for (let k = s0; k <= i; k++) { const p = R.pts[k]; s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); }
        const dLat = RADIUS_M / 111000, dLng = RADIUS_M / (111000 * Math.cos((s + n) / 2 * Math.PI / 180));
        out.push([s - dLat, w - dLng, n + dLat, e + dLng].map((v) => v.toFixed(4)).join(','));
        s0 = i;
      }
    }
    return out;
  }
  const FILTERS = [
    'nwr["tourism"~"^(camp_site|wilderness_hut|alpine_hut)$"]', 'nwr["amenity"~"^(shelter|ranger_station|drinking_water)$"]',
    'node["natural"~"^(peak|saddle)$"]["name"]', 'node["natural"="spring"]', 'node["mountain_pass"="yes"]',
    'nwr["natural"="water"]["name"]', 'nwr["landuse"="meadow"]["name"]', 'nwr["natural"="grassland"]["name"]',
    'node["place"]["name"]', 'node["highway"="trailhead"]', 'node["waterway"="waterfall"]'
  ];
  function query() {
    const bb = boxes();
    return '[out:json][timeout:120];(' + bb.map((b) => FILTERS.map((f) => f + '(' + b + ');').join('')).join('') + ');out center tags qt;';
  }
  function nearest(lat, lng) {
    let best = 0, bd = Infinity; const k = Math.cos(lat * Math.PI / 180);
    for (let i = 0; i < R.pts.length; i++) { const p = R.pts[i], dx = (p[1] - lng) * k, dy = p[0] - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    return best;
  }
  const KEEP = ['description', 'note', 'fee', 'capacity', 'tents', 'toilets', 'drinking_water', 'openfire', 'fireplace', 'reservation', 'operator', 'website', 'url', 'opening_hours', 'seasonal', 'backcountry', 'wikipedia', 'wikidata', 'wikimedia_commons', 'image', 'shelter_type', 'bear_box', 'water_source', 'natural', 'intermittent'];
  // Overpass 결과 → [lat, lng, type, name, ele, km, off, osmId, tags]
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
      const kt = {}; KEEP.forEach((k) => { if (t[k] != null) kt[k] = String(t[k]).slice(0, 300); });
      out.push([Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5, type, name, isFinite(ele) ? Math.round(ele) : null, Math.round(R.cum[i] * 10) / 10, Math.round(off * 100) / 100, el.type + '/' + el.id, kt]);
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
        if (!r.ok) throw new Error(url.split('/')[2] + ' HTTP ' + r.status);
        const j = await r.json();
        if (j.remark && /error|timed out/i.test(j.remark) && !(j.elements || []).length) throw new Error(url.split('/')[2] + ': ' + j.remark.slice(0, 80));
        return j;
      } catch (e) { lastErr = e; if (window.console) console.warn('지명 불러오기 실패', url, e && e.message); }
    }
    throw lastErr || new Error('불러오지 못함');
  }
  function setState(s) { state = s; onState(); }
  async function load(force) {
    const myKey = key;
    if (!force) {
      try { const c = JSON.parse(localStorage.getItem('tp_poi2:' + myKey) || 'null'); if (c && Array.isArray(c.list) && Date.now() - c.t < TTL) { list = c.list; setState('ready'); draw(); return; } } catch (e) { /* 아래에서 새로 받음 */ }
    }
    setState('loading');
    try {
      const json = await fetchAll();
      if (myKey !== key) return;
      list = parse(json);
      try { localStorage.setItem('tp_poi2:' + myKey, JSON.stringify({ t: Date.now(), list })); } catch (e) { /* 저장 공간 부족: 이번에만 표시 */ }
      setState('ready'); draw();
      toast('경로 주변 지명 ' + list.length + '곳을 불러왔어요 (야영지 ' + list.filter((p) => p[2] === 'camp').length + ')');
    } catch (e) {
      if (myKey !== key) return;
      lastError = (e && (e.name === 'AbortError' ? '시간 초과' : e.message)) || '알 수 없는 오류';
      setState('error');
      toast('주변 지명을 불러오지 못했어요 (' + lastError + '). 위쪽 🏷 버튼을 눌러 다시 시도해 주세요.', 'err');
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
    // 겹침 줄이기: 화면을 칸으로 나눠, 중요한 것부터 자리를 잡고 겹치는 이름은 숨긴다(아이콘만, 이름만 있는 것은 생략)
    const taken = new Set(), CW = 22, CH = 16;
    const cellsOf = (x, y, w) => { const out = []; for (let cx = Math.floor((x - 9) / CW); cx <= Math.floor((x + w) / CW); cx++) for (let cy = Math.floor((y - 8) / CH); cy <= Math.floor((y + 8) / CH); cy++) out.push(cx + ':' + cy); return out; };
    const free = (cells) => cells.every((c) => !taken.has(c));
    const cand = list.filter((p) => {
      const ty = TYPES[p[2]]; if (!ty) return false;
      const isCamp = p[2] === 'camp' || p[2] === 'hut';
      if (isCamp ? !campsOn : !namesOn) return false;
      if (p[2] === 'pass' && p[6] <= 1) return inView(p);   // 지나가는 고개는 항상
      if (z < ty.z || (ty.near && z < ty.near && p[6] > 1)) return false;
      return inView(p);
    }).sort((a, c) => TYPES[a[2]].prio - TYPES[c[2]].prio);
    let n = 0;
    cand.forEach((p) => {
      const ty = TYPES[p[2]], isCamp = p[2] === 'camp' || p[2] === 'hut';
      if (n > 400) return;
      const onPass = p[2] === 'pass' && p[6] <= 1;   // 경로가 지나가는 고개
      let showName = (onPass || z >= ty.lz) && (p[3] || p[2] === 'camp');
      const pt = map.latLngToContainerPoint ? map.latLngToContainerPoint([p[0], p[1]]) : null;
      if (pt && isFinite(pt.x) && isFinite(pt.y)) {
        const labelW = showName ? Math.min(160, 7 * ((p[3] || ty.label).length + (p[4] != null ? 6 : 0))) : 0;
        const iconCells = cellsOf(pt.x, pt.y, ty.icon ? 10 : labelW);
        const always = onPass;                       // 지나가는 고개는 겹침 무시
        if (!always && !free(iconCells)) return;    // 아이콘 자리도 없으면 생략
        const nameCells = showName ? cellsOf(pt.x, pt.y, (ty.icon ? 12 : 0) + labelW) : [];
        if (showName && !always && !free(nameCells)) { if (!ty.icon) return; showName = false; }
        (showName ? nameCells : iconCells).forEach((c) => taken.add(c));
      }
      n++;
      const label = (p[3] || ty.label) + (p[4] != null && (p[2] === 'pass' || p[2] === 'peak') ? ' ' + p[4].toLocaleString('ko-KR') + 'm' : '');
      const html = '<div class="poi poi-' + p[2] + '">' + (ty.icon ? '<span class="poi-i">' + ty.icon + '</span>' : '') + (showName || !ty.icon ? '<span class="poi-t">' + esc(label) + '</span>' : '') + '</div>';
      const mk = L.marker([p[0], p[1]], { icon: L.divIcon({ className: 'poi-wrap', html, iconSize: null }), zIndexOffset: isCamp ? 250 : 150, keyboard: false, title: label });
      mk.on('click', () => {
        if (window.TPStages && TPStages.picking()) { TPStages.pickAt(p[0], p[1]); return; }
        openDetail({ lat: p[0], lng: p[1], type: p[2], name: p[3], ele: p[4], osm: p[7], tags: p[8] || {}, src: 'osm' });
      });
      mk.addTo(layer);
    });
    drawn = n;
  }

  // ---------- 상세 정보 + 근처 사진 (위키미디어 공용 위치 검색) ----------
  const TAG_KO = {
    fee: ['요금', { yes: '있음', no: '없음' }], capacity: ['정원'], tents: ['텐트 자리'], toilets: ['화장실', { yes: '있음', no: '없음' }],
    drinking_water: ['식수', { yes: '있음', no: '없음' }], openfire: ['모닥불', { yes: '가능', no: '금지' }], fireplace: ['화덕', { yes: '있음', no: '없음' }],
    reservation: ['예약', { yes: '필요', no: '없음', required: '필수', recommended: '권장' }], operator: ['운영'], opening_hours: ['운영 시간'], seasonal: ['계절 운영'],
    backcountry: ['오지 야영지', { yes: '예', no: '아니오' }], bear_box: ['곰 보관함', { yes: '있음', no: '없음' }], shelter_type: ['대피소 종류'], water_source: ['물 종류'], intermittent: ['마르는 때 있음', { yes: '예', no: '아니오' }]
  };
  const photoMem = {};
  async function nearPhotos(lat, lng) {
    const k = lat.toFixed(4) + ',' + lng.toFixed(4);
    if (photoMem[k]) return photoMem[k];
    for (const r of [800, 2500]) {
      const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=geosearch&ggscoord=' + lat + '%7C' + lng +
        '&ggsradius=' + r + '&ggsnamespace=6&ggslimit=12&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime&iiurlwidth=640';
      const j = await (await fetch(u)).json();
      const list = Object.values((j.query && j.query.pages) || {}).map((pg) => {
        const ii = (pg.imageinfo || [])[0]; if (!ii || !/jpe?g/i.test(ii.mime || '')) return null;
        const md = ii.extmetadata || {}, strip = (h) => String(h || '').replace(/<[^>]*>/g, '').trim();
        return { src: ii.thumburl || ii.url, page: ii.descriptionurl, author: strip(md.Artist && md.Artist.value) || '작성자 미상', license: strip(md.LicenseShortName && md.LicenseShortName.value) || '' , d: pg.index || 0 };
      }).filter(Boolean).sort((a, b) => a.d - b.d).slice(0, 8);
      if (list.length) return (photoMem[k] = { list, r });
    }
    return (photoMem[k] = { list: [], r: 2500 });
  }
  function openDetail(o) {
    const ty = TYPES[o.type] || TYPES.camp, i = R ? nearest(o.lat, o.lng) : 0;
    const kmAt = R ? R.cum[i] : 0, off = R ? C.haversineKm([o.lat, o.lng], R.pts[i]) : 0, ele = o.ele != null ? o.ele : (R ? Math.round(R.pts[i][2]) : null);
    const title = o.name || ty.label;
    let h = '<div class="panel-head" id="poiPanel" style="border-top-color:#166534"><button class="close" id="panelClose" aria-label="닫기">✕</button>' +
      '<div class="code">' + (ty.icon || '📍') + ' ' + ty.label + (o.src === 'trailsplits' ? ' · TrailSplits 20일 계획' : o.osm ? ' · OpenStreetMap' : '') + '</div><h2>' + esc(title) + '</h2></div><div class="panel-body"><section>';
    h += '<div class="gd-facts"><div><small>경로 위치</small><b>출발점에서 ' + kmAt.toFixed(1) + ' km</b></div>' +
      '<div><small>경로에서</small><b>' + (off < 0.05 ? '경로 위' : off.toFixed(2) + ' km 떨어짐') + '</b></div>' +
      (ele != null ? '<div><small>고도</small><b>' + ele.toLocaleString('ko-KR') + ' m' + (o.ele == null ? ' (경로 기준)' : '') + '</b></div>' : '') + '</div>';
    const tags = o.tags || {}, rows = [];
    Object.keys(TAG_KO).forEach((k) => { if (tags[k] == null) return; const d = TAG_KO[k]; rows.push('<li><b>' + d[0] + '</b> ' + esc((d[1] && d[1][tags[k]]) || tags[k]) + '</li>'); });
    if (tags.description || tags.note) h += '<p class="sm">' + esc(tags.description || tags.note) + '</p>';
    if (rows.length) h += '<ul class="gd-ul">' + rows.join('') + '</ul>';
    else if (o.src === 'osm') h += '<p class="muted sm">OpenStreetMap에 등록된 자세한 정보(요금·화장실·물 등)는 없어요.</p>';
    // 야영 규정
    if (R && (o.type === 'camp' || o.type === 'hut') && window.TPCampRules) {
      const rs = TPCampRules.check(R, i);
      h += '<div class="st-rules">' + (rs.length ? rs.map((r) => '<div class="st-rule ' + r.lv + '">' + (r.lv === 'no' ? '⛔ ' : r.lv === 'warn' ? '⚠ ' : 'ℹ ') + esc(r.t) + '</div>').join('') :
        '<div class="st-rule ok">✓ 위치로 확인한 야영 금지 구역은 아니에요. 물·길에서 30m 이상 떨어진, 이미 쓰던 자리에 야영하세요.</div>') + '</div>';
    }
    // 도착지로 정하기
    const opts = window.TPStages ? TPStages.endOptionsAt(o.lat, o.lng) : [];
    if (opts.length) h += '<div class="st-actions">' + opts.map((x) => '<button type="button" class="btn small primary" data-poi-end="' + esc(x.id) + '" data-i="' + x.i + '">📍 ' + x.n + '일차 도착지로</button>').join('') + '</div>';
    h += '</section><section><h3>📷 근처 사진</h3><div id="poiPhotos" class="muted sm">사진을 찾는 중…</div></section>';
    const links2 = [['구글 지도', links.googleMap(o.lat + ',' + o.lng)]];
    if (o.osm) links2.push(['OpenStreetMap', 'https://www.openstreetmap.org/' + o.osm]);
    if (tags.website || tags.url) links2.push(['홈페이지', tags.website || tags.url]);
    if (tags.wikipedia) { const w = tags.wikipedia.split(':'); links2.push(['위키백과', 'https://' + (w.length > 1 ? w[0] : 'en') + '.wikipedia.org/wiki/' + encodeURIComponent(w.slice(-1)[0])]); }
    if (o.name) links2.push(['구글 검색', 'https://www.google.com/search?q=' + encodeURIComponent(o.name + ' ' + ((S.trip && S.trip.title) || '') + (o.type === 'camp' ? ' camp' : ''))]);
    h += '<section class="sm">' + links2.map((l) => '<a class="lnk" href="' + esc(l[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(l[0]) + ' ↗</a>').join(' · ') + '</section></div>';
    const panel = document.getElementById('panel');
    if (window.TPPanel && TPPanel.current()) TPPanel.close();
    panel.innerHTML = h; panel.hidden = false; panel.scrollTop = 0;
    document.getElementById('panelClose').onclick = () => { panel.hidden = true; };
    panel.onclick = (e) => { const b = e.target.closest('[data-poi-end]'); if (b && window.TPStages) TPStages.setEndAt(b.dataset.poiEnd, Number(b.dataset.i)); };
    const box = document.getElementById('poiPhotos');
    nearPhotos(o.lat, o.lng).then((res) => {
      if (!box.isConnected) return;
      if (!res.list.length) { box.textContent = '반경 2.5km 안에 위키미디어 공용에 올라온 사진이 없어요. 위 구글 검색을 이용해 보세요.'; return; }
      box.className = '';
      box.innerHTML = '<div class="gd-photos">' + res.list.map((x) => '<figure><a href="' + esc(x.page) + '" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="' + esc(x.src) + '" alt="근처 사진"></a><figcaption>' + esc(x.author) + (x.license ? ' · ' + esc(x.license) : '') + '</figcaption></figure>').join('') + '</div>' +
        '<p class="muted sm">위키미디어 공용에서 이 지점 반경 ' + (res.r >= 1000 ? res.r / 1000 + 'km' : res.r + 'm') + ' 안에서 찍힌 사진이에요(가까운 순). 야영지 자체가 아닌 주변 풍경일 수 있어요.</p>';
    }).catch(() => { if (box.isConnected) box.textContent = '사진을 불러오지 못했어요.'; });
  }

  window.TPTrailPoi = {
    openDetail,
    find(re, type) { return list.find((p) => (!type || p[2] === type) && re.test(p[3])) || null; },
    // 이름 있는/없는 야영지·대피소 [lat, lng, name]
    camps: () => list.filter((p) => p[2] === 'camp' || p[2] === 'hut').map((p) => [p[0], p[1], p[3] || (p[2] === 'camp' ? '야영지' : '대피소')]),
    // TPStages 가 부른다. r 이 null 이면 끈다
    setRoute(r, routeKey, cb) {
      onState = cb || onState;
      if (!r) { R = null; key = ''; list = []; state = 'off'; draw(); return; }
      if (routeKey === key && R) { R = r; draw(); return; }
      R = r; key = routeKey; list = []; draw(); load(false);
    },
    redraw: draw,
    status: () => ({ state, drawn, error: lastError, count: list.length, camps: list.filter((p) => p[2] === 'camp').length, campsOn, namesOn }),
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
    // 경로 kmA~kmB 구간에서 지나가는 주요 지점 (고개·호수·봉우리·폭포·초원·야영지·대피소 등), 경로 순서대로
    along(kmA, kmB) {
      const MAXOFF = { pass: 1, lake: 0.8, peak: 0.6, fall: 0.5, meadow: 0.4, camp: 0.5, hut: 0.5, ranger: 0.5, trailhead: 0.5 };
      return list.filter((p) => MAXOFF[p[2]] != null && p[6] <= MAXOFF[p[2]] && p[5] >= kmA && p[5] <= kmB && (p[3] || p[2] === 'camp' || p[2] === 'hut'))
        .map((p) => ({ lat: p[0], lng: p[1], type: p[2], name: p[3], ele: p[4], km: p[5], off: p[6], osm: p[7], tags: p[8] || {} }))
        .sort((a, b) => a.km - b.km);
    },
    TYPES
  };
})();
