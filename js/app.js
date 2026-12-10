/* 앱 시작/화면 전환/상태 */
window.S = {
  trip: null, events: [], routes: {}, extras: [], colors: {},
  view: 'map', selectedCourse: null,
  places: [], expenses: [], selectedDay: null, calMonth: '2027-04', calMode: 'grid', filter: 'all'
};

window.App = (function () {
  'use strict';
  const { $, $$, esc, fmtDay, toast } = TPUtil;
  const C = TPCore;
  let chromeReady = false, pollTimer = null;

  // 코스 id → 그 코스의 일정 목록(빠른 날짜순). Map이지만 .has(id)로 집합처럼도 쓴다.
  const scheduledSet = () => {
    const m = new Map();
    S.events.slice().sort(C.compareEvents).forEach((e) => { if (e.course_id) { if (!m.has(e.course_id)) m.set(e.course_id, []); m.get(e.course_id).push(e); } });
    return m;
  };
  const FILTERS = [
    { id: 'all', label: '전체', fn: () => true },
    { id: 'spring', label: '🌸 4월 유채·청보리', fn: (c) => window.OLLE_SPRING_IDS.includes(c.id) },
    { id: 'near', label: '🏨 중문·서귀포 (신라호텔 근처)', fn: (c) => c.region === '서귀포·중문' },
    { id: 'easy', label: '🐣 가벼운 코스', fn: (c) => c.difficulty === '하' },
    { id: 'mount', label: '⛰ 한라산·오름', fn: (c) => !!c.extra },
    { id: 'sched', label: '✓ 내 일정', fn: (c) => scheduledSet().has(c.id) }
  ];
  const currentFilter = () => FILTERS.find((f) => f.id === S.filter) || FILTERS[0];

  // ---------- 화면 틀 (한 번만 설정) ----------
  function setupChrome() {
    if (chromeReady) return;
    chromeReady = true;
    S.colors = C.assignColors(window.OLLE_COURSES);

    $$('#tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
    setupBack();

    $('#filterBar').innerHTML = FILTERS.map((f) => '<button type="button" data-f="' + f.id + '">' + esc(f.label) + '</button>').join('');
    $('#filterBar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      S.filter = b.dataset.f;
      applyFilter();
    });

    const menu = $('#menu');
    $('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      menu.hidden = true;
      const act = b.dataset.act;
      if (act === 'share') TPDialogs.openShareModal();
      else if (act === 'trips') TPTrips.open();
      else if (act === 'expenses') TPExpenses.open();
      else if (act === 'album') window.open('album.html', '_blank', 'noopener');
      else if (act === 'gpx') TPDialogs.openGpxModal();
      else if (act === 'route') TPRouteGpx.open();
      else if (act === 'refresh') refresh(false);
      else if (act === 'login') TPDialogs.openLoginModal();
      else if (act === 'logout') { TPData.logout(); resetState(); boot(); }
    });
    $('#tripSwitch').addEventListener('click', () => { if (TPData.isOwner()) TPTrips.open(); });
    $('#mapNotice').addEventListener('click', (e) => { if (e.target.id === 'noticeGpx') TPDialogs.openGpxModal(); });

    $('#gateForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#gateGo'); btn.disabled = true; btn.textContent = '로그인 중…';
      try { await TPData.login($('#gateEmail').value.trim(), $('#gatePw').value); $('#gatePw').value = ''; await boot(); }
      catch (err) { setGateMsg(err.message, true); }
      btn.disabled = false; btn.textContent = '로그인';
    });
    $('#gateRetry').addEventListener('click', () => boot());

    TPCalendar.init();
    TPMap.init({ onSelect: (id) => TPPanel.open(id), onPickPlace: pickPlace });
    setupPlaceSearch();
    TPData.setAuthLostHandler(() => { resetState(); showGate('로그인이 만료되었어요. 다시 로그인해 주세요.'); });

    document.addEventListener('visibilitychange', () => { if (!document.hidden && S.trip) refresh(true); });
    pollTimer = setInterval(() => { if (!document.hidden && S.trip && !$('#modalRoot').firstChild) refresh(true); }, 60000);
  }

  function resetState() {
    S.trip = null; S.events = []; S.routes = {}; S.places = []; S.expenses = []; S.extras = [];
    TPCourses.setExtras([], {}); S.colors = C.assignColors(window.OLLE_COURSES); TPMap.setCourses();
    if (TPMap.ready()) { TPMap.setMode('olle'); TPMap.setRoutes({}); }
    TPPanel.close();
  }

  // ---------- 접속 화면(gate) ----------
  function setGateMsg(msg, isErr) {
    const el = $('#gateMsg');
    el.textContent = msg || '';
    el.className = isErr ? 'form-err' : 'muted';
    el.hidden = !msg;
  }
  function showGate(msg, opts) {
    $('#gate').hidden = false;
    setGateMsg(msg, !!(opts && opts.error));
    $('#gateRetry').hidden = !(opts && opts.retry);
  }
  function hideGate() { $('#gate').hidden = true; }


  // ---------- 뒤로 가기: 열린 창·패널만 닫고 페이지는 벗어나지 않는다 ----------
  function closeTopLayer() {
    if ($('#modalRoot').firstChild) { TPUtil.closeModal(); return true; }
    if (window.TPStages && TPStages.cancelPick()) return true;
    if (!$('#reportRoot').hidden) { TPReport.close(); return true; }
    if (!$('#menu').hidden) { $('#menu').hidden = true; return true; }
    if (!$('#placeResults').hidden) { $('#placeResults').hidden = true; return true; }
    if (window.TPPhotos && TPPhotos._close) { TPPhotos._close(); return true; }
    if (closeSearch(true)) return true;
    if (TPMap.collapseLayers && TPMap.collapseLayers()) return true;
    const lf = TPMap.leaflet && TPMap.leaflet();
    if (lf && lf._popup && lf._popup.isOpen && lf._popup.isOpen() === true) { lf.closePopup(); return true; }
    if (window.TPStages && TPStages.back()) return true;
    if (!$('#panel').hidden) { if (TPPanel.current()) TPPanel.close(); else $('#panel').hidden = true; return true; }
    if (S.view === 'cal') { showView('map'); return true; }
    return false;
  }
  let exitArmed = 0;
  function setupBack() {
    try { history.replaceState({ tp: 0 }, ''); history.pushState({ tp: 1 }, ''); } catch (e) { return; }
    window.addEventListener('popstate', () => {
      if (closeTopLayer()) { history.pushState({ tp: 1 }, ''); return; }
      // 닫을 창이 없으면: 한 번 더 누르면 나간다
      if (Date.now() - exitArmed < 2000) { history.back(); return; }
      exitArmed = Date.now();
      history.pushState({ tp: 1 }, '');
      TPUtil.toast('한 번 더 누르면 앱을 나갑니다');
    });
  }

  // ---------- 화면 전환 ----------
  function showView(v) {
    S.view = v;
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $('#viewMap').classList.toggle('on', v === 'map');
    $('#viewCal').classList.toggle('on', v === 'cal');
    if (v === 'map') setTimeout(() => TPMap.invalidate(), 30);
    else TPCalendar.render();
  }
  function showCourse(id) { showView('map'); TPPanel.open(id); }
  function showPin(id) { showView('map'); TPPanel.close && TPPanel.close(); setTimeout(() => TPMap.showPin(id), 60); }

  // ---------- 장소 검색 ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let results = [];
  // 후보 검색어를 차례로 시도해 처음 결과가 나온 것으로 보여 준다 (무료 서버 규칙상 시도 사이에 1초 이상 쉰다)
  async function runSearch(terms) {
    const q = $('#placeQ'), list = $('#placeResults'), go = $('#placeGo');
    go.disabled = true; go.textContent = '…';
    try {
      let used = terms[0];
      results = [];
      for (let i = 0; i < Math.min(terms.length, 4); i++) {
        if (i > 0) await sleep(1100);
        used = terms[i];
        results = await TPPlaces.search(used);
        if (results.length) break;
      }
      let note = '';
      if (results.length && used !== terms[0]) { q.value = used; note = '<li class="note">“' + esc(terms[0]) + '” 결과가 없어 “' + esc(used) + '”(으)로 찾았어요</li>'; }
      if (!results.length) list.innerHTML = '<li class="none">검색 결과가 없어요. 이름을 줄이거나 지도를 길게 눌러 위치를 직접 고를 수 있어요.</li>';
      else list.innerHTML = note + results.map((r, i) => '<li><button type="button" data-i="' + i + '"><b>' + esc(r.name) + '</b><small>' + esc(r.addr) + '</small></button></li>').join('');
      list.hidden = false;
    } catch (err) { TPUtil.toast(err.message || '검색하지 못했어요', 'err'); }
    go.disabled = false; go.textContent = '검색';
  }

  function setupPlaceSearch() {
    const form = $('#placeForm'), q = $('#placeQ'), list = $('#placeResults'), tg = $('#searchToggle');
    const hide = () => { list.hidden = true; list.innerHTML = ''; };
    tg.addEventListener('click', () => { if (form.hidden) { openSearch(); q.focus(); } else closeSearch(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = q.value.trim();
      if (!text) { hide(); TPMap.clearFound(); return; }
      runSearch([text]);
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const r = results[Number(b.dataset.i)];
      hide(); q.blur(); closeSearch(true);
      TPPanel.close && TPPanel.close();
      TPMap.showFound(r);
    });
    q.addEventListener('input', () => { if (!q.value) { hide(); TPMap.clearFound(); } });
  }
  // 검색창: 평소엔 🔍 아이콘만, 누르면 입력창이 열린다
  function openSearch() { $('#placeForm').hidden = false; $('#searchToggle').classList.add('on'); $('#searchToggle').setAttribute('aria-expanded', 'true'); }
  function closeSearch(keepFound) {
    const form = $('#placeForm'); if (form.hidden) return false;
    form.hidden = true; $('#placeQ').blur(); $('#placeResults').hidden = true; $('#placeResults').innerHTML = '';
    $('#searchToggle').classList.remove('on'); $('#searchToggle').setAttribute('aria-expanded', 'false');
    return true;
  }
  // 코스 상세의 식당·구경거리 → 앱 지도에서 검색 (패널을 닫고 검색창에 채워 실행). terms: 검색어 후보 목록
  function findOnMap(terms) {
    terms = Array.isArray(terms) ? terms : [terms];
    showView('map');
    TPPanel.close && TPPanel.close();
    openSearch();
    $('#placeQ').value = terms[0];
    $('#placeResults').hidden = true;
    runSearch(terms);
  }

  // 관심 장소로 지도에 ⭐ 표시 (날짜 없음)
  async function markPlace(p) {
    if (!TPData.canEdit()) { toast('읽기 전용 링크라서 수정할 수 없어요', 'err'); return; }
    const dup = S.places.find((x) => Math.abs(x.lat - p.lat) < 0.0002 && Math.abs(x.lng - p.lng) < 0.0002);
    if (dup) { toast('이미 표시한 장소예요'); TPMap.clearFound(); TPMap.showPlace(dup.id); return; }
    try {
      const saved = await TPData.savePlace({ name: p.name, addr: p.addr, lat: p.lat, lng: p.lng });
      S.places.push(saved);
      TPMap.clearFound();
      TPMap.setPlacePins(S.places);
      persist();
      toast('지도에 ⭐ 표시했어요');
    } catch (err) { toast(err.message || '표시하지 못했어요', 'err'); }
  }
  async function unmarkPlace(id) {
    const pl = S.places.find((x) => x.id === id);
    if (!pl || !confirm('"' + pl.name + '" 표시를 해제할까요?')) return;
    try {
      await TPData.deletePlace(id);
      S.places = S.places.filter((x) => x.id !== id);
      TPMap.setPlacePins(S.places);
      persist();
      toast('표시를 해제했어요');
    } catch (err) { toast(err.message || '해제하지 못했어요', 'err'); }
  }
  async function pickPlace(lat, lng) {
    TPUtil.toast('위치 확인 중…');
    const info = await TPPlaces.reverse(lat, lng);
    TPMap.showFound({ name: info.name, addr: info.addr, lat, lng });
  }

  function applyFilter() {
    $$('#filterBar button').forEach((b) => b.classList.toggle('on', b.dataset.f === S.filter));
    TPMap.setFilter(currentFilter().fn);
  }

  function updateNotice() {
    const el = $('#mapNotice');
    if (!TPMap.ready() || !isOlle() || !S.trip) { el.hidden = true; return; }
    const base = TPCourses.base(), total = base.length, n = base.filter((c) => TPMap.isExact(c.id)).length;
    el.hidden = n >= total;
    el.innerHTML = '⚠ 점선은 <b>임시 대략 경로</b>예요 (공식 경로 ' + n + '/' + total + ')' +
      (TPData.isOwner() ? ' <button type="button" id="noticeGpx">GPX 올리기</button>' : '');
  }

  const isOlle = () => !S.trip || S.trip.mode !== 'general';

  function updateChrome() {
    const t = S.trip, mode = TPData.mode();
    $('#tripTitle').textContent = t ? t.title : '여행을 만들어 주세요';
    if (t) {
      const nights = C.dateRange(t.start_date, t.end_date).length - 1;
      $('#tripDates').textContent = fmtDay(t.start_date) + ' ~ ' + fmtDay(t.end_date) + ' · ' + nights + '박 ' + (nights + 1) + '일';
    } else $('#tripDates').textContent = '';
    document.title = (t ? t.title : '여행 계획') + ' · 여행 계획';
    $('#tripSwitch').classList.toggle('can', mode === 'owner');
    $('#tripCaret').hidden = mode !== 'owner';
    const badge = $('#modeBadge');
    if (mode === 'owner') { badge.textContent = '내 계정'; badge.className = 'badge owner'; }
    else { badge.textContent = TPData.canEdit() ? '공유 링크' : '공유 링크 · 보기 전용'; badge.className = 'badge guest'; }
    $$('#menu [data-owner]').forEach((el) => { el.hidden = mode !== 'owner'; });
    $$('#menu [data-guest]').forEach((el) => { el.hidden = mode === 'owner'; });
    $$('#menu [data-olle]').forEach((el) => { if (!isOlle()) el.hidden = true; });
    $$('#menu [data-needtrip]').forEach((el) => { if (!t) el.hidden = true; });
    $$('#menu [data-general]').forEach((el) => { if (!t || t.mode !== 'general' || t.guide) el.hidden = true; });
    $('#menuUser').textContent = mode === 'owner' ? TPData.email() : '';
    $('#menuUser').hidden = mode !== 'owner';
    // 여행 종류에 따른 화면 구성
    const olle = isOlle();
    $('#filterBar').hidden = !olle;
    $('#placeQ').placeholder = olle ? '🔍 장소 검색 (예: 제주 신라호텔)' : '🔍 장소 검색 (예: 호텔·식당·관광지 이름)';
    $('#map').setAttribute('aria-label', olle ? '제주도 올레길 지도' : '여행 지도');
  }

  let photoTrip = null;
  function applyData(data, keepUI) {
    if (!data.trip) { applyEmpty(); return; }
    S.trip = data.trip; S.events = data.events.slice().sort(C.compareEvents); S.routes = data.routes || {}; S.places = data.places || []; S.expenses = data.expenses || [];
    S.extras = data.extras || [];
    if (window.TPPhotos && photoTrip !== S.trip.id) { photoTrip = S.trip.id; TPPhotos.load(photoTrip).then(() => { TPCalendar.render(); }); }
    applyCourses();
    TPMap.setMode(S.trip.mode);
    TPPlaces.setRegion(S.trip);
    if (!keepUI) {
      S.filter = 'all';
      TPMap.goTo(S.trip);
      TPGuide.set(S.trip, true);
      const today = TPUtil.todayISO();
      S.selectedDay = (today >= S.trip.start_date && today <= S.trip.end_date) ? today : S.trip.start_date;
      S.calMonth = S.selectedDay.slice(0, 7);
    }
    else TPGuide.set(S.trip, false); // 서버에서 경로(guide_route)가 새로 오거나 바뀐 경우도 지도에 반영
    TPMap.setRoutes(S.routes);
    TPMap.setScheduled(scheduledSet());
    TPMap.setEventPins(S.events);
    TPMap.setPlacePins(S.places);
    updateChrome();
    updateNotice();
    applyFilter();
    TPCalendar.render();
    if (keepUI) TPPanel.refreshSchedule();
    if (window.TPStages) TPStages.refresh();
  }

  // 올레 + 내가 추가한 코스(한라산·오름) 목록을 다시 만들고 색·지도를 맞춘다
  function applyCourses() {
    TPCourses.setExtras(S.trip && S.trip.mode !== 'general' ? S.extras : [], S.routes);
    S.colors = C.assignColors(window.OLLE_COURSES);
    TPMap.setCourses();
  }

  // GPX 올리기/삭제로 코스 목록이 바뀐 뒤 화면 전체를 맞춘다
  function coursesChanged() {
    applyCourses();
    TPMap.setRoutes(S.routes);
    TPMap.setScheduled(scheduledSet());
    applyFilter();
    TPPanel.rerender();
    updateNotice();
    TPCalendar.render();
  }

  // 여행이 하나도 없을 때의 빈 화면
  function applyEmpty() {
    S.trip = null; S.events = []; S.routes = {}; S.places = []; S.expenses = []; S.filter = 'all';
    TPMap.setMode('olle'); TPPlaces.setRegion(null);
    TPMap.setRoutes({}); TPMap.setScheduled(new Map()); TPMap.setEventPins([]); TPMap.setPlacePins([]); TPMap.goTo(null); TPGuide.set(null);
    TPPanel.close();
    updateChrome(); applyFilter();
    const r = $('#calRoot'); if (r) r.innerHTML = '<p class="muted" style="padding:16px">여행이 없어요. 위쪽 여행 이름을 눌러 새 여행을 만들어 주세요.</p>';
  }

  // 다른 여행으로 전환 (id 가 null 이면 첫 여행/빈 화면)
  async function switchTrip(id) {
    if (id) TPData.selectTrip(id);
    TPPanel.close();
    let cached = null;
    try { cached = id ? await TPData.loadCached() : null; } catch (e) { cached = null; }
    if (cached && cached.trip.id === id) { S.cachedAt = cached.savedAt; applyData(cached, false); showView(S.view); setSync('checking'); }
    else { cached = null; $('#loading').hidden = false; }
    try {
      const data = await TPData.loadAll();
      lastServerAt = Date.now(); setSync('server');
      if (cached) applyIfChanged(data);
      else { applyData(data, false); if (!data.trip) TPTrips.open({ create: true }); showView(S.view); }
    } catch (err) {
      if (cached) setSync('offline', cached.savedAt);
      toast(err.message || '여행을 불러오지 못했어요', 'err');
    }
    finally { $('#loading').hidden = true; }
  }

  function afterEventsChanged() {
    S.events.sort(C.compareEvents);
    TPMap.setScheduled(scheduledSet());
    TPMap.setEventPins(S.events);
    if (S.filter === 'sched') applyFilter();
    TPPanel.refreshSchedule();
    TPCalendar.render();
    if (window.TPStages) TPStages.refresh();
    persist();
  }

  // ---- 서버 확인 상태 (지도 왼쪽 아래 버전 옆) ----
  let VER = '', lastServerAt = 0;
  const hhmm = (t) => {
    const d = new Date(t), n = new Date(), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === n.toDateString()) return hm;
    const y = new Date(n); y.setDate(n.getDate() - 1);
    return (d.toDateString() === y.toDateString() ? '어제 ' : (d.getMonth() + 1) + '/' + d.getDate() + ' ') + hm;
  };
  function setSync(kind, t) {
    const el = $('#appVer'); if (!el) return;
    if (!VER) VER = el.textContent.trim();
    el.classList.toggle('warn', kind === 'offline');
    el.textContent = VER + (kind === 'server' ? '' : kind === 'checking' ? ' · 저장본 표시 · 서버 확인 중…'
      : ' · ⚠ 서버 응답 없음 · ' + (t ? hhmm(t) + ' 저장본' : '저장본'));
  }
  const gsig = (t) => (t.guide_route && t.guide_route.enc ? t.guide_route.enc.length + t.guide_route.enc.slice(-16) : '');
  const routeSig = (r) => Object.keys(r).sort().map((k) => k + ':' + r[k].length + ':' + (r[k][0] || []).join('/')).join(',');
  // 서버에서 받은 내용이 지금 화면과 다르면 반영 (바뀐 게 있으면 true)
  function applyIfChanged(data) {
    if (!data.trip || !S.trip || data.trip.id !== S.trip.id) { applyData(data, false); if (!data.trip) TPTrips.open({ create: true }); return true; }
    const before = JSON.stringify([S.events, S.places, S.expenses, routeSig(S.routes), S.extras, S.trip.title, S.trip.start_date, S.trip.end_date, S.trip.share_enabled, S.trip.share_can_edit, S.trip.can_edit, gsig(S.trip)]);
    const sorted = data.events.slice().sort(C.compareEvents);
    const after = JSON.stringify([sorted, data.places || [], data.expenses || [], routeSig(data.routes || {}), data.extras || [], data.trip.title, data.trip.start_date, data.trip.end_date, data.trip.share_enabled, data.trip.share_can_edit, data.trip.can_edit, gsig(data.trip)]);
    if (before === after) { S.routes = data.routes || S.routes; return false; }
    applyData(data, true);
    return true;
  }

  async function refresh(silent) {
    if (!S.trip) return;
    try {
      const data = await TPData.loadAll();
      lastServerAt = Date.now(); setSync('server');
      const changed = applyIfChanged(data);
      if (!silent) toast(changed ? '최신 내용으로 갱신했어요' : '이미 최신이에요');
    } catch (err) {
      if (TPData.mode() === 'none') return; // 로그인 만료: 접속 화면으로 이미 넘어감
      setSync('offline', lastServerAt || S.cachedAt);
      if (!silent) toast(err.message || '새로고침하지 못했어요', 'err');
    }
  }
  function persist() { TPData.persist(S.events, S.places, S.expenses); }

  // ---------- 시작 ----------
  async function boot() {
    setupChrome();
    try { await bootInner(); } finally { $('#loading').hidden = true; }
  }
  async function bootInner() {
    const mode = await TPData.init();
    if (mode === 'none') { showGate('로그인하거나, 받은 공유 링크로 접속해 주세요.'); return; }
    // 1) 이 기기 저장본이 있으면 서버를 기다리지 않고 바로 보여 준다
    let cached = null;
    try { cached = await TPData.loadCached(); } catch (e) { cached = null; }
    if (cached) {
      S.cachedAt = cached.savedAt;
      applyData(cached, false);
      hideGate(); showView(S.view);
      $('#loading').hidden = true;
      setSync('checking');
    }
    // 2) 서버에서 최신 내용을 받아 다르면 바꾼다
    try {
      const data = await TPData.loadAll();
      lastServerAt = Date.now(); setSync('server');
      if (cached) applyIfChanged(data);
      else {
        applyData(data, false);
        hideGate();
        showView(S.view);
        if (!data.trip) TPTrips.open({ create: true });
      }
    } catch (err) {
      if (TPData.mode() === 'none' && err.raw !== 'invalid_token') return; // 로그인 만료: 접속 화면으로 이미 넘어감
      if (cached && err.raw !== 'invalid_token' && err.status !== 401) {
        setSync('offline', cached.savedAt);
        const old = Date.now() - cached.savedAt > TPCache.PLAN_WARN_MS;
        toast('서버 응답이 없어 이 기기 저장본(' + hhmm(cached.savedAt) + ')으로 보여 줘요' + (old ? ' — 3일 넘게 지난 내용이라 최신이 아닐 수 있어요' : ''), old ? 'err' : undefined);
        return;
      }
      if (cached) resetState();
      if (err.raw === 'invalid_token') {
        TPData.forgetShareToken();
        showGate(err.message + ' 링크를 다시 받아 주세요.', { error: true });
      } else if (err.status === 401) {
        showGate('로그인이 필요합니다.');
      } else {
        showGate(err.message || '불러오지 못했어요.', { error: true, retry: true });
      }
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
  return { boot, switchTrip, showView, showCourse, showPin, findOnMap, markPlace, unmarkPlace, afterEventsChanged, updateNotice, refresh, coursesChanged };
})();
