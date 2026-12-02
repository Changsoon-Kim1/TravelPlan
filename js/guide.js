/* 여행 안내(가이드): 산티아고 프랑스길 같은 장거리 길의 개요·구간·주요 기점을 지도와 패널로 보여 준다.
   여행에 guide 값이 있을 때만 켜진다. 경로선은 기점을 이은 "대략 경로"다. */
(function () {
  'use strict';
  const { $, $$, esc, links } = TPUtil;
  let layer = null, guide = null;

  const extLink = (url, label) => '<a class="lnk" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + ' ↗</a>';
  const sectionOf = (id) => guide.sections.find((s) => s.id === id);
  const hubOf = (id) => guide.hubs.find((h) => h.id === id);
  const fromStart = (h) => guide.total - h.toS;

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
    h += '<section><h3>🗺 7개 지역 구간 <small class="muted">(누르면 자세히)</small></h3>' + bar(0, 0).replace(/<i [^>]*><\/i>/, '') +
      '<ol class="gd-secs">' + guide.sections.map((s) =>
        '<li data-sec="' + s.id + '"><span class="dot" style="background:' + s.color + '"></span><b>' + esc(s.name) + '</b> ' +
        '<small class="muted">' + esc(s.range) + ' · 약 ' + s.km + 'km · ' + esc(s.days) + '</small><div class="sm">' + esc(s.text) + '</div></li>').join('') + '</ol></section>';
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
    h += '<section><h3>📍 이 구간의 주요 기점</h3><ul class="gd-hubs">' + hs.map((x) =>
      '<li data-hub="' + x.id + '"><b>' + esc(x.name) + '</b> <small class="muted">산티아고까지 약 ' + x.toS + 'km · 해발 약 ' + x.alt + 'm</small><div class="sm">' + esc(x.desc) + '</div></li>').join('') + '</ul></section>';
    h += '<section><button type="button" class="btn" data-ov="1">📖 전체 개요로</button></section>';
    return h + '</div>';
  }

  function hubHTML(x) {
    const s = sectionOf(x.section), i = guide.hubs.indexOf(x), prev = guide.hubs[i - 1], next = guide.hubs[i + 1];
    let h = head('<span class="dot" style="background:' + s.color + '"></span>📍 ' + esc(s.name) + ' · ' + esc(s.region), x.name, s.color) + '<div class="panel-body">';
    h += '<p class="muted sm" style="margin-top:8px">' + esc(x.orig) + '</p>';
    h += '<div class="stats"><div><small>산티아고까지</small><b>약 ' + x.toS + 'km</b></div><div><small>출발점(생장)부터</small><b>약 ' + fromStart(x) + 'km</b></div><div><small>해발</small><b>약 ' + x.alt + 'm</b></div></div>';
    h += '<section>' + bar(fromStart(x), fromStart(x)) + '<p>' + esc(x.desc) + '</p>' +
      (x.points && x.points.length ? '<ul class="gd-ul">' + x.points.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') + '</section>';
    h += '<section><h3>↔ 앞뒤 기점</h3><div class="gd-nav">' +
      (prev ? '<button type="button" class="btn" data-hub="' + prev.id + '">← ' + esc(prev.name) + ' <small>(약 ' + (prev.toS - x.toS) + 'km 전)</small></button>' : '<span></span>') +
      (next ? '<button type="button" class="btn" data-hub="' + next.id + '">' + esc(next.name) + ' <small>(약 ' + (x.toS - next.toS) + 'km)</small> →</button>' : '<span></span>') + '</div>' +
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

  function draw(fit) {
    const map = TPMap.leaflet();
    if (!map) return;
    if (layer) { layer.remove(); layer = null; }
    if (!guide) return;
    layer = L.layerGroup().addTo(map);
    guide.sections.forEach((s) => {
      const hs = guide.hubs.filter((h) => h.section === s.id), next = guide.hubs[guide.hubs.indexOf(hs[hs.length - 1]) + 1];
      const pts = hs.concat(next ? [next] : []).map((h) => [h.lat, h.lng]);
      L.polyline(pts, { color: '#fff', weight: 8, opacity: 0.85 }).addTo(layer);
      L.polyline(pts, { color: s.color, weight: 4.5, opacity: 0.95, dashArray: '10 7' })
        .on('click', () => TPGuide.openSection(s.id)).bindTooltip(s.name + ' · ' + s.range, { sticky: true }).addTo(layer);
    });
    guide.hubs.forEach((h) => {
      const big = h.kind === 'city' || h.kind === 'start' || h.kind === 'end', s = sectionOf(h.section);
      const m = L.circleMarker([h.lat, h.lng], {
        radius: big ? 8 : h.kind === 'mark' ? 6 : 5, color: h.kind === 'mark' ? s.color : '#fff', weight: 2.5,
        fillColor: h.kind === 'mark' ? '#fff' : s.color, fillOpacity: 1
      }).addTo(layer);
      m.bindTooltip((h.kind === 'end' ? '⛪ ' : h.kind === 'start' ? '🚩 ' : h.kind === 'mark' ? '★ ' : '') + h.name +
        (h.toS ? ' · ' + h.toS + 'km' : ''), { permanent: big || h.kind === 'mark', direction: 'top', offset: [0, -6], className: 'gd-tip' + (big ? ' big' : '') });
      m.on('click', () => TPGuide.openHub(h.id));
    });
    if (fit) map.fitBounds(L.latLngBounds(guide.hubs.map((h) => [h.lat, h.lng])), { padding: [30, 30] });
  }

  window.TPGuide = {
    // 여행이 바뀔 때 호출. fit=true 면 지도를 길 전체에 맞춘다
    set(trip, fit) {
      const g = trip && trip.guide && window.TP_GUIDES && window.TP_GUIDES[trip.guide] || null;
      const changed = g !== guide;
      guide = g;
      const bar = $('#guideBar');
      if (bar) {
        bar.hidden = !guide;
        bar.innerHTML = guide ? '<button type="button" data-ov="1">📖 ' + esc(guide.short) + ' 개요</button>' +
          guide.sections.map((s) => '<button type="button" data-sec="' + s.id + '"><span class="dot" style="background:' + s.color + '"></span>' + esc(s.name) + '</button>').join('') : '';
      }
      if (changed || fit) draw(fit && !!guide);
    },
    active: () => !!guide,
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
      const map = TPMap.leaflet();
      if (map && fly) map.setView([x.lat, x.lng], Math.max(map.getZoom(), 10));
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const bar = $('#guideBar');
    if (bar) bar.addEventListener('click', (e) => {
      const o = e.target.closest('[data-ov]'); if (o) { TPGuide.openOverview(); return; }
      const s = e.target.closest('[data-sec]'); if (s) TPGuide.openSection(s.dataset.sec);
    });
  });
})();
