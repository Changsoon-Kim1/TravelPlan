/* 여행 안내(가이드): 산티아고 프랑스길 같은 장거리 길의 개요·구간·주요 기점을 지도와 패널로 보여 준다.
   여행에 guide 값이 있을 때만 켜진다. 경로선은 기점을 이은 "대략 경로"다. */
(function () {
  'use strict';
  const { $, $$, esc, links } = TPUtil;
  let layer = null, guide = null, tips = [], syncTipsRef = function () {};
  let route = null, grade = null, routeKey = '', routeSrc = '', cum = [], hubIdx = {}, gpts = [], ptsLayer = null, ptsOn = false;
  // 구글 폴리라인 방식(위도·경도·고도 3개 값)으로 압축된 실제 경로를 푼다
  function decodeRoute(enc) {
    const out = []; let i = 0, a = 0, b = 0, c = 0;
    const next = () => { let r = 0, sh = 0, x; do { x = enc.charCodeAt(i++) - 63; r |= (x & 0x1f) << sh; sh += 5; } while (x >= 0x20); return (r & 1) ? ~(r >> 1) : (r >> 1); };
    while (i < enc.length) { a += next(); b += next(); c += next(); out.push([a / 1e5, b / 1e5, c]); }
    return out;
  }
  // 실제 경로 위에서 각 기점에 가장 가까운 점과 누적 거리
  function indexRoute() {
    cum = [0]; hubIdx = {};
    for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + TPCore.haversineKm(route[i - 1], route[i]));
    let last = 0;
    guide.hubs.forEach((h) => {
      let best = last, bd = Infinity;
      for (let i = last; i < route.length; i++) { const d = TPCore.haversineKm([h.lat, h.lng], route[i]); if (d < bd) { bd = d; best = i; } }
      hubIdx[h.id] = best; last = best;
    });
  }
  const gpsKm = (a, b) => (route ? Math.abs(cum[hubIdx[b.id]] - cum[hubIdx[a.id]]) : null);
  const secSlice = (s) => {
    const hs = guide.hubs.filter((h) => h.section === s.id), next = guide.hubs[guide.hubs.indexOf(hs[hs.length - 1]) + 1];
    return route.slice(hubIdx[hs[0].id], (next ? hubIdx[next.id] : route.length - 1) + 1);
  };

  const extLink = (url, label) => '<a class="lnk" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + ' ↗</a>';
  const sectionOf = (id) => guide.sections.find((s) => s.id === id);
  const hubOf = (id) => guide.hubs.find((h) => h.id === id);
  const fromStart = (h) => guide.total - h.toS;

  // ---- 사진: 위키미디어 공용(Wikimedia Commons)의 자유 이용 사진을 검색해 보여 준다 (출처·저작자·라이선스 표시) ----
  const photoMem = {};
  const stripTags = (h) => String(h || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  // 위키백과(스페인어→영어) 문서 대표 사진: 공용 검색이 안 될 때 대신 쓴다
  async function wikiPhotos(q) {
    for (const lang of ['es', 'en']) {
      const r = await fetch('https://' + lang + '.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=4&gsrsearch=' +
        encodeURIComponent(q) + '&prop=pageimages&piprop=thumbnail|name&pithumbsize=900');
      if (!r.ok) continue;
      const j = await r.json();
      const list = Object.values((j.query && j.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0))
        .filter((pg) => pg.thumbnail && /\.jpe?g$/i.test(pg.pageimage || '')).map((pg) => ({
          src: pg.thumbnail.source, page: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(pg.pageimage),
          author: '위키백과 「' + pg.title + '」 대표 사진', license: '저작자·라이선스는 사진을 눌러 확인' }));
      if (list.length) return list;
    }
    return [];
  }
  async function photosFor(q) {
    if (photoMem[q] && photoMem[q].length) return photoMem[q];
    const key = 'tp_ph:' + q;
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && c.list && c.list.length && Date.now() - c.t < 30 * 86400000) return (photoMem[q] = c.list); } catch (e) { /* noop */ }
    let list = [];
    try { list = await commonsPhotos(q); } catch (e) { list = []; }
    if (!list.length) list = await wikiPhotos(q.split(' ').slice(0, 3).join(' '));
    photoMem[q] = list;
    if (list.length) { try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), list })); } catch (e) { /* noop */ } }
    return list;
  }
  async function commonsPhotos(q) {
    const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=12' +
      '&gsrsearch=' + encodeURIComponent(q + ' filetype:bitmap') + '&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=900';
    const r = await fetch(url);
    if (!r.ok) throw new Error('photo ' + r.status);
    const j = await r.json();
    const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    const list = pages.map((pg) => {
      const ii = (pg.imageinfo || [])[0]; if (!ii || ii.mime !== 'image/jpeg' || !ii.thumburl) return null;
      const m = ii.extmetadata || {};
      if (ii.thumbwidth && ii.thumbheight && ii.thumbwidth < ii.thumbheight * 0.6) return null; // 너무 길쭉한 것 제외
      return { src: ii.thumburl, page: ii.descriptionurl, author: stripTags(m.Artist && m.Artist.value).slice(0, 60) || '작성자 미상',
        license: stripTags(m.LicenseShortName && m.LicenseShortName.value) || '라이선스 확인' };
    }).filter(Boolean).slice(0, 5);
    return list;
  }
  async function fillPhotos(el, q) {
    if (!el || !q) return;
    try {
      const list = await photosFor(q);
      if (!el.isConnected) return;
      if (!list.length) { el.innerHTML = '<p class="muted sm">사진을 찾지 못했어요.</p>'; return; }
      el.innerHTML = '<div class="gd-photos">' + list.map((p) =>
        '<figure><a href="' + esc(p.page) + '" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="' + esc(p.src) + '" alt="' + esc(q) + ' 사진"></a>' +
        '<figcaption>' + esc(p.author) + ' · ' + esc(p.license) + '</figcaption></figure>').join('') + '</div>' +
        '<p class="muted sm">사진: Wikimedia Commons (사진을 누르면 원본·저작자 정보). 검색으로 고른 사진이라 다른 장소가 섞일 수 있어요.</p>';
    } catch (e) { if (el.isConnected) el.innerHTML = '<p class="muted sm">사진을 불러오지 못했어요 (' + esc((e && (e.message || e.name)) || '오류') + ').</p>'; }
  }

  function head(code, title, color) {
    return '<div class="panel-head" style="border-top-color:' + color + '">' +
      '<button class="close" id="panelClose" aria-label="닫기">✕</button>' +
      '<div class="code">' + code + '</div><h2>' + esc(title) + '</h2></div>';
  }
  function show(html) {
    const panel = $('#panel');
    panel.innerHTML = html; panel.hidden = false; panel.scrollTop = 0;
    $('#panelClose', panel).addEventListener('click', () => { panel.hidden = true; });
    panel.onclick = (e) => {
      const h = e.target.closest('[data-hub]'); if (h) { TPGuide.openHub(h.dataset.hub, true); return; }
      const s = e.target.closest('[data-sec]'); if (s) { TPGuide.openSection(s.dataset.sec, true); return; }
      const o = e.target.closest('[data-ov]'); if (o) { TPGuide.openOverview(); return; }
      const a = e.target.closest('[data-addev]'); if (a) addEvent(hubOf(a.dataset.addev));
    };
  }
  function addEvent(h) {
    if (!h) return;
    TPDialogs.openEventModal({ defaults: { kind: 'other', title: h.name + ' (순례길)', place: h.name + ' · ' + h.orig, lat: h.lat, lng: h.lng } });
  }
  // 구간 막대: 출발~산티아고 사이에서 이 기점/구간이 어디쯤인지
  function bar(fromKm, toKm) {
    const W = guide.total, a = Math.max(0, fromKm) / W * 100, b = Math.min(W, toKm) / W * 100;
    return '<div class="gd-bar">' + guide.sections.map((s) => {
      const hs = guide.hubs.filter((h) => h.section === s.id);
      const s0 = fromStart(hs[0]), next = guide.hubs[guide.hubs.indexOf(hs[hs.length - 1]) + 1], s1 = next ? fromStart(next) : W;
      return '<span style="left:' + (s0 / W * 100) + '%;width:' + ((s1 - s0) / W * 100) + '%;background:' + s.color + '"></span>';
    }).join('') + '<i style="left:' + a + '%;width:' + Math.max(0.8, b - a) + '%"></i></div>' +
      '<div class="gd-bar-l"><span>생장</span><span>산티아고</span></div>';
  }

  function overviewHTML() {
    const o = guide.overview;
    let h = head('📖 순례길 안내 · 개요', guide.title, guide.color) + '<div class="panel-body">';
    h += '<section><p>' + esc(o.lead) + '</p><div class="gd-facts">' +
      o.facts.map((f) => '<div><small>' + esc(f[0]) + '</small><b>' + esc(f[1]) + '</b></div>').join('') + '</div></section>';
    if (route) {
      const prof = TPCore.elevationProfile(route);
      if (prof) h += '<section><h3>⛰ 전체 고도 (실제 경로 GPX · 약 ' + Math.round(cum[cum.length - 1]) + 'km)</h3>' + TPPanel.elevSVG(prof, guide.color) +
        '<p class="muted sm">왼쪽 생장 → 오른쪽 산티아고. 첫날 피레네, 메세타 고원(800~900m), 철 십자가, 오 세브레이로가 높은 곳이에요.</p></section>';
    }
    h += '<section><h3>🗺 7개 지역 구간 <small class="muted">(누르면 자세히)</small></h3>' + bar(0, 0).replace(/<i [^>]*><\/i>/, '') +
      '<ol class="gd-secs">' + guide.sections.map((s) =>
        '<li data-sec="' + s.id + '"><span class="dot" style="background:' + s.color + '"></span><b>' + esc(s.name) + '</b> ' +
        '<small class="muted">' + esc(s.range) + ' · 약 ' + s.km + 'km · ' + esc(s.days) + '</small><div class="sm">' + esc(s.text) + '</div></li>').join('') + '</ol></section>';
    h += '<section><h3>📍 주요 지점 ' + guide.hubs.length + '곳 <small class="muted">(누르면 사진·자세히 · 지도에도 표시)</small></h3><ol class="gd-hubs gd-allhubs">' +
      guide.hubs.map((x, i) => '<li data-hub="' + x.id + '"><span class="gd-no" style="background:' + sectionOf(x.section).color + '">' + (i + 1) + '</span><b>' + esc(x.name) + '</b> ' +
        '<small class="muted">' + (x.toS ? '산티아고까지 약 ' + x.toS + 'km' : '도착점') + '</small><div class="sm">' + esc(x.desc.split('. ')[0].replace(/\.$/, '')) + '.</div></li>').join('') + '</ol></section>';
    h += '<section><h3>🚶 7일 걷기 후보 <small class="muted">(같이 좁혀 갈 초안)</small></h3>' +
      o.seven.map((x) => '<div class="gd-opt"><b>' + esc(x[0]) + '</b><div class="sm">' + esc(x[1]) + '</div></div>').join('') + '</section>';
    h += '<section><h3>📜 완주 증명서 (콤포스텔라)</h3><ul class="gd-ul">' + o.compostela.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></section>';
    h += '<section><h3>🌸 봄에 걸을 때</h3><ul class="gd-ul">' + o.spring.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></section>';
    h += '<section><h3>🚆 오가는 길 · 남는 3일</h3><ul class="gd-ul">' + o.access.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></section>';
    h += '<section><h3>🔗 더 찾아보기</h3><div class="link-grid">' + o.links.map((l) => extLink(l[1], l[0])).join('') + '</div>' +
      '<p class="muted sm">거리·규정은 안내서와 연도에 따라 다를 수 있어요. 지도 선은 주요 기점을 이은 대략 경로예요.</p></section>';
    return h + '</div>';
  }

  function sectionHTML(s) {
    const hs = guide.hubs.filter((h) => h.section === s.id);
    const next = guide.hubs[guide.hubs.indexOf(hs[hs.length - 1]) + 1];
    let h = head('<span class="dot" style="background:' + s.color + '"></span>📖 지역 구간 · ' + esc(s.region), s.name + ' (' + s.range + ')', s.color) + '<div class="panel-body">';
    h += '<div class="stats"><div><small>거리</small><b>약 ' + s.km + 'km</b></div><div><small>보통 걸리는 날</small><b>' + esc(s.days) + '</b></div><div><small>지방</small><b>' + esc(s.region) + '</b></div></div>';
    h += '<section>' + bar(fromStart(hs[0]), next ? fromStart(next) : guide.total) + '<p>' + esc(s.text) + '</p><p class="sm">🍽 ' + esc(s.food) + '</p></section>';
    if (route) {
      const sl = secSlice(s), prof = TPCore.elevationProfile(sl);
      if (prof) h += '<section><h3>⛰ 고도 (실제 경로 GPX)</h3>' + TPPanel.elevSVG(prof, s.color) +
        '<div class="elev-stats"><span>거리 <b>' + prof.total.toFixed(1) + 'km</b></span><span>↑ 오르막 <b>' + Math.round(prof.up) + 'm</b></span><span>↓ 내리막 <b>' + Math.round(prof.down) + 'm</b></span>' +
        '<span>최고 <b>' + Math.round(prof.max) + 'm</b></span></div><p class="muted sm">GPS 기록 고도라 실제보다 수십 m 높게 나올 수 있어요.</p></section>';
    }
    h += '<section><h3>📍 이 구간의 주요 기점</h3><ul class="gd-hubs">' + hs.map((x) =>
      '<li data-hub="' + x.id + '"><b>' + esc(x.name) + '</b> <small class="muted">산티아고까지 약 ' + x.toS + 'km · 해발 약 ' + x.alt + 'm</small><div class="sm">' + esc(x.desc) + '</div></li>').join('') + '</ul></section>';
    h += '<section><button type="button" class="btn" data-ov="1">📖 전체 개요로</button></section>';
    return h + '</div>';
  }

  function hubHTML(x) {
    const s = sectionOf(x.section), i = guide.hubs.indexOf(x), prev = guide.hubs[i - 1], next = guide.hubs[i + 1];
    let h = head('<span class="dot" style="background:' + s.color + '"></span>📍 ' + esc(s.name) + ' · ' + esc(s.region), x.name, s.color) + '<div class="panel-body">';
    h += '<p class="muted sm" style="margin-top:8px">' + esc(x.orig) + '</p><div id="gdPhotos" class="gd-photo-slot"><p class="muted sm">📷 사진 불러오는 중…</p></div>';
    h += '<div class="stats"><div><small>산티아고까지</small><b>약 ' + x.toS + 'km</b></div><div><small>출발점(생장)부터</small><b>약 ' + fromStart(x) + 'km</b></div><div><small>해발</small><b>약 ' + x.alt + 'm</b></div></div>';
    h += '<section>' + bar(fromStart(x), fromStart(x)) + '<p>' + esc(x.desc) + '</p>' +
      (x.points && x.points.length ? '<ul class="gd-ul">' + x.points.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') + '</section>';
    h += '<section><h3>↔ 앞뒤 기점</h3><div class="gd-nav">' +
      (prev ? '<button type="button" class="btn" data-hub="' + prev.id + '">← ' + esc(prev.name) + ' <small>(약 ' + (prev.toS - x.toS) + 'km 전' + (route ? ' · GPX ' + gpsKm(prev, x).toFixed(1) + 'km' : '') + ')</small></button>' : '<span></span>') +
      (next ? '<button type="button" class="btn" data-hub="' + next.id + '">' + esc(next.name) + ' <small>(약 ' + (x.toS - next.toS) + 'km' + (route ? ' · GPX ' + gpsKm(x, next).toFixed(1) + 'km' : '') + ')</small> →</button>' : '<span></span>') + '</div>' +
      '<p class="muted sm">기점 사이에도 작은 마을이 많아요. 하루 걷는 구간은 보통 20~25km예요.</p></section>';
    if (TPData.canEdit()) h += '<section><button type="button" class="btn primary" data-addev="' + x.id + '">📅 이 기점으로 일정 추가</button></section>';
    h += '<section><h3>🔗 찾아보기</h3><div class="link-grid">' +
      extLink(links.googleMap(x.orig + ', Spain'), '구글 지도') +
      extLink('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(x.orig + ' camino'), '📷 사진') +
      extLink(links.naverBlog('산티아고 순례길 ' + x.name), '다녀온 후기 (블로그)') +
      extLink('https://www.gronze.com/buscar?search_api_fulltext=' + encodeURIComponent(x.orig.split(' / ')[0]), '숙소·거리 (Gronze)') +
      '</div><button type="button" class="btn" data-sec="' + s.id + '" style="margin-top:10px">🗺 ' + esc(s.name) + ' 구간 보기</button> ' +
      '<button type="button" class="btn" data-ov="1" style="margin-top:10px">📖 전체 개요</button></section>';
    return h + '</div>';
  }

  const PT = { bed: ['🛏', '숙소(알베르게)'], church: ['⛪', '성당·수도원'], water: ['💧', '샘·물'], transit: ['🚉', '역·터미널·공항'] };
  function drawPts() {
    const map = TPMap.leaflet();
    if (ptsLayer) { ptsLayer.remove(); ptsLayer = null; }
    if (!map || !ptsOn || !guide || !gpts.length) return;
    ptsLayer = L.layerGroup().addTo(map);
    gpts.forEach((p) => {
      const t = PT[p[3]] || ['📌', '지점'];
      L.marker([p[0], p[1]], { icon: L.divIcon({ className: 'gd-pt', html: t[0], iconSize: [20, 20] }), zIndexOffset: 300 })
        .bindPopup('<b>' + esc(p[2]) + '</b><br><small>' + t[1] + ' · GPX 파일 표시 지점(오래된 자료라 지금은 없을 수 있음)</small>' +
          '<br><a href="' + esc(links.googleMap(p[0] + ',' + p[1])) + '" target="_blank" rel="noopener noreferrer">구글 지도 ↗</a>').addTo(ptsLayer);
    });
  }

  function draw(fit) {
    const map = TPMap.leaflet();
    if (!map) return;
    if (layer) { layer.remove(); layer = null; }
    if (!guide) { if (route && route.length > 1) drawPlain(map, fit); return; }
    layer = L.layerGroup().addTo(map);
    guide.sections.forEach((s) => {
      const hs = guide.hubs.filter((h) => h.section === s.id), next = guide.hubs[guide.hubs.indexOf(hs[hs.length - 1]) + 1];
      const pts = route ? secSlice(s).map((p) => [p[0], p[1]]) : hs.concat(next ? [next] : []).map((h) => [h.lat, h.lng]);
      L.polyline(pts, { color: '#fff', weight: 7, opacity: 0.85 }).addTo(layer);
      L.polyline(pts, route ? { color: s.color, weight: 4, opacity: 0.95 } : { color: s.color, weight: 4.5, opacity: 0.95, dashArray: '10 7' })
        .on('click', () => TPGuide.openSection(s.id)).bindTooltip(s.name + ' · ' + s.range, { sticky: true }).addTo(layer);
    });
    tips = [];
    guide.hubs.forEach((h, i) => {
      const big = h.kind === 'city' || h.kind === 'start' || h.kind === 'end', s = sectionOf(h.section);
      const icon = L.divIcon({ className: 'gd-pin-wrap', iconSize: null,
        html: '<div class="gd-pin' + (big ? ' big' : '') + (h.kind === 'mark' ? ' mark' : '') + '" style="--c:' + s.color + '">' +
          (h.kind === 'end' ? '⛪' : h.kind === 'start' ? '🚩' : h.kind === 'mark' ? '★' : (i + 1)) + '</div>' });
      const m = L.marker([h.lat, h.lng], { icon, riseOnHover: true, zIndexOffset: big ? 600 : 500, title: h.name }).addTo(layer);
      m.bindTooltip(h.name + (h.toS ? ' · ' + h.toS + 'km' : ''), { permanent: true, direction: 'top', offset: [0, -12], className: 'gd-tip' + (big ? ' big' : '') });
      tips.push({ m, always: big || h.kind === 'mark' });
      m.on('click', () => TPGuide.openHub(h.id));
    });
    const syncTips = () => { const z = map.getZoom(); tips.forEach((t) => { if (t.always || z >= 9) t.m.openTooltip(); else t.m.closeTooltip(); }); };
    map.off('zoomend', syncTipsRef); syncTipsRef = syncTips; map.on('zoomend', syncTips); syncTips();
    drawPts();
    if (fit) map.fitBounds(L.latLngBounds(guide.hubs.map((h) => [h.lat, h.lng])), { padding: [30, 30], animate: false });
  }

  // 안내(guide)가 없는 여행에 전체 경로 GPX만 있을 때: 경로선과 출발·도착 표시만 그린다 (예: John Muir Trail)
  // 경사 색 (GPX Tracker와 같은 기준): 앞뒤 100m 지점의 고도차 ÷ 거리
  const GRADE_STEPS = [[30, '#000000', '30% 이상'], [20, '#7f1d1d', '20~30%'], [10, '#f97316', '10~20%'], [0, '#3b82f6', '10% 미만']];
  const gradeColor = (g) => { const a = Math.abs(g); for (const s of GRADE_STEPS) if (a >= s[0]) return s[1]; return GRADE_STEPS[3][1]; };
  function grades(r, c) {
    const n = r.length, out = new Array(n).fill(0); let pa = 0, fb = 0;
    for (let i = 0; i < n; i++) {
      while (pa + 1 <= i && c[i] - c[pa + 1] >= 0.1) pa++;
      const past = c[i] - c[pa] >= 0.1 ? pa : i;
      if (fb < i) fb = i;
      while (fb < n - 1 && c[fb] - c[i] < 0.1) fb++;
      const fut = c[fb] - c[i] >= 0.1 ? fb : i;
      const d = (c[fut] - c[past]) * 1000, e0 = r[past][2], e1 = r[fut][2];
      out[i] = d > 0 && isFinite(e0) && isFinite(e1) ? (e1 - e0) / d * 100 : 0;
    }
    return out;
  }
  function drawPlain(map, fit) {
    const pts = route.map((p) => [p[0], p[1]]);
    layer = L.layerGroup().addTo(map);
    L.polyline(pts, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(layer);
    const g = grade || [];
    let run = [pts[0]], col = gradeColor(g[0] || 0);
    for (let i = 1; i < pts.length; i++) {
      const c = gradeColor(g[i] || 0); run.push(pts[i]);
      if (c !== col || i === pts.length - 1) { L.polyline(run, { color: col, weight: 4.5, opacity: 1, interactive: false }).addTo(layer); run = [pts[i]]; col = c; }
    }
    [[pts[0], '🚩', '출발'], [pts[pts.length - 1], '🏁', '도착']].forEach((x) => {
      L.marker(x[0], { icon: L.divIcon({ className: 'gd-pin-wrap', iconSize: null, html: '<div class="gd-pin big" style="--c:#c2410c">' + x[1] + '</div>' }), zIndexOffset: 600, title: x[2] })
        .bindTooltip(x[2], { direction: 'top', offset: [0, -12], className: 'gd-tip big' }).addTo(layer);
    });
    tips = [];
    if (fit) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], animate: false });
  }


  window.TPGuide = {
    // 여행이 바뀔 때 호출. fit=true 면 지도를 길 전체에 맞춘다
    set(trip, fit) {
      const g = trip && trip.guide && window.TP_GUIDES && window.TP_GUIDES[trip.guide] || null;
      const enc = (trip && trip.guide_route && trip.guide_route.enc) || '';
      const rk = enc ? enc.length + ':' + enc.slice(0, 40) : '';
      routeSrc = (trip && trip.guide_route && trip.guide_route.src) || '';
      const changed = g !== guide || rk !== routeKey;
      if (changed && rk && !routeKey) fit = true; // 경로가 처음 생기면 경로 전체가 보이게
      guide = g; routeKey = rk;
      if (changed) {
        route = null; gpts = (g && Array.isArray(trip.guide_points)) ? trip.guide_points : [];
        if (rk) { try { route = decodeRoute(enc); if (g) indexRoute(); } catch (e) { route = null; } }
        grade = null;
        if (route && !g) { cum = [0]; for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + TPCore.haversineKm(route[i - 1], route[i])); grade = grades(route, cum); }
      }
      const bar = $('#guideBar');
      if (bar) {
        bar.hidden = !guide; // 안내가 없고 경로만 있으면 아래 TPStages가 막대를 채운다
        bar.innerHTML = guide ? '<button type="button" data-ov="1">📖 ' + esc(guide.short) + ' 개요</button>' +
          (gpts.length ? '<button type="button" data-pts="1" class="' + (ptsOn ? 'on' : '') + '">📌 GPX 지점 ' + gpts.length + '</button>' : '') +
          guide.sections.map((s) => '<button type="button" data-sec="' + s.id + '"><span class="dot" style="background:' + s.color + '"></span>' + esc(s.name) + '</button>').join('') : '';
      }
      if (changed || fit) draw(!!fit);
      if (window.TPStages) TPStages.onTrip(trip, !guide && route ? { pts: route, cum, grade, trip } : null);
    },
    active: () => !!guide,
    GRADE_STEPS, gradeColor,
    openOverview() { if (guide) show(overviewHTML()); },
    openSection(id, fly) {
      const s = guide && sectionOf(id); if (!s) return;
      show(sectionHTML(s));
      const hs = guide.hubs.filter((h) => h.section === id), next = guide.hubs[guide.hubs.indexOf(hs[hs.length - 1]) + 1];
      const map = TPMap.leaflet();
      if (map) map.fitBounds(L.latLngBounds(hs.concat(next ? [next] : []).map((h) => [h.lat, h.lng])), { padding: [40, 40], maxZoom: 11 });
    },
    openHub(id, fly) {
      const x = guide && hubOf(id); if (!x) return;
      show(hubHTML(x));
      fillPhotos($('#gdPhotos'), x.photo || x.orig);
      const map = TPMap.leaflet();
      if (map && fly) map.setView([x.lat, x.lng], Math.max(map.getZoom(), 10));
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const bar = $('#guideBar');
    if (bar) bar.addEventListener('click', (e) => {
      const o = e.target.closest('[data-ov]'); if (o) { TPGuide.openOverview(); return; }
      const pb = e.target.closest('[data-pts]'); if (pb) { ptsOn = !ptsOn; pb.classList.toggle('on', ptsOn); drawPts(); return; }
      const s = e.target.closest('[data-sec]'); if (s) TPGuide.openSection(s.dataset.sec);
    });
  });
})();
