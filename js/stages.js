/* 일자별 구간 계획 (John Muir Trail 같은 장거리 트레킹)
   안내(guide) 없이 전체 경로(guide_route)만 있는 여행에서 켜진다.
   하루 계획 = 일정 1개 (kind 'walk', course_id 'stage'). 도착 지점(lat/lng)만 저장하고,
   출발은 항상 전날 도착이다. 그래서 한 날의 도착을 옮기면 다음 날 출발도 저절로 따라간다.
   도착을 옮겨도 뒤 날들의 도착 지점은 그대로 둔다(날짜를 넣거나 지울 때만 뒤 날짜가 하루씩 밀리거나 당겨진다). */
(function () {
  'use strict';
  const { $, esc, toast, fmtDay, openModal, closeModal } = TPUtil;
  const C = TPCore;
  const COLORS = ['#2563eb', '#db2777', '#16a34a', '#9333ea', '#ea580c', '#0891b2'];
  const BRAND = '#c2410c';
  const LS_PACE = 'tp_pace';
  const SNAP_CAMP_KM = 0.6; // 도착 지점에서 이만큼 안에 야영지가 있으면 그 이름을 쓴다

  let R = null;        // { tripId, pts, cum, e, upCum, camps, startName, endName }
  let routeKey = '';
  let layer = null, campLayer = null, campsOn = true, tips = [], zoomRef = null, clickBound = null;
  let sel = null;      // 선택한 날(일정 id)
  let pickFor = null;  // 지도에서 도착지를 고르는 중인 날(일정 id)
  let busy = false;

  const pace = () => { const v = Number(localStorage.getItem(LS_PACE)); return v >= 1.5 && v <= 8 ? v : 4; };
  const canEdit = () => TPData.canEdit();
  const isStage = (e) => e.course_id === 'stage' && e.lat != null && e.lng != null;
  const stageEvents = () => S.events.filter(isStage).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const kmTxt = (k) => (k >= 100 ? Math.round(k) : Math.round(k * 10) / 10).toLocaleString('ko-KR');
  const mTxt = (m) => Math.round(m).toLocaleString('ko-KR');
  const hTxt = (h) => { const t = Math.max(0, Math.round(h * 6)) * 10; const hh = Math.floor(t / 60), mm = t % 60; return '약 ' + (hh ? hh + '시간' : '') + (mm ? (hh ? ' ' : '') + mm + '분' : (hh ? '' : '0분')); };

  // ---------- 경로 계산 ----------
  function setRoute(info) {
    const pts = info.pts, cum = info.cum;
    const prof = C.elevationProfile(pts);
    const e = prof ? prof.e : pts.map(() => 0);
    const upCum = [0]; let up = 0, ref = e[0];
    for (let i = 1; i < e.length; i++) { const d = e[i] - ref; if (Math.abs(d) >= 3) { if (d > 0) up += d; ref = e[i]; } upCum.push(up); }
    const t = info.trip, gr = t.guide_route || {};
    const camps = (Array.isArray(t.guide_points) ? t.guide_points : []).filter((p) => p && p[3] === 'camp' && isFinite(p[0]) && isFinite(p[1]));
    R = { tripId: t.id, pts, cum, e, upCum, grade: info.grade || pts.map(() => 0), hasEle: !!prof, camps, startName: gr.start || '출발점', endName: gr.end || '도착점', total: cum[cum.length - 1] };
  }
  function nearestIdx(lat, lng, lo, hi) {
    let best = lo, bd = Infinity; const k = Math.cos(lat * Math.PI / 180);
    for (let i = lo; i <= hi; i++) { const p = R.pts[i]; const dx = (p[1] - lng) * k, dy = p[0] - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    return best;
  }
  const idxAtKm = (km) => { km = Math.max(0, Math.min(R.total, km)); let lo = 0, hi = R.cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (R.cum[m] < km) lo = m + 1; else hi = m; } return lo; };
  // 일정마다 경로 위 위치(앞날보다 뒤에서만 찾는다: 길이 겹쳐 지나가도 순서가 꼬이지 않게)
  function computed() {
    let prev = 0;
    return stageEvents().map((ev, k) => { const b = nearestIdx(ev.lat, ev.lng, prev, R.pts.length - 1); const o = { ev, a: prev, b, n: k + 1, color: COLORS[k % COLORS.length] }; prev = b; return o; });
  }
  function segStats(a, b) {
    const e = R.e; let up = 0, down = 0, ref = e[a], mx = e[a];
    for (let i = a + 1; i <= b; i++) { if (e[i] > mx) mx = e[i]; const d = e[i] - ref; if (Math.abs(d) >= 3) { if (d > 0) up += d; else down -= d; ref = e[i]; } }
    const km = R.cum[b] - R.cum[a];
    let gmax = 0, steep = 0;
    for (let i = a + 1; i <= b; i++) { const g = R.grade[i]; if (Math.abs(g) > Math.abs(gmax)) gmax = g; if (Math.abs(g) >= 20) steep += R.cum[i] - R.cum[i - 1]; }
    return { km, up, down, max: mx, h: km / pace() + up / 600, gmax, steep };
  }
  const effort = (i) => R.cum[i] / pace() + R.upCum[i] / 600;
  function campNear(i, maxKm) {
    let best = null, bd = maxKm;
    R.camps.forEach((c) => { const d = C.haversineKm([c[0], c[1]], R.pts[i]); if (d < bd) { bd = d; best = c; } });
    return best;
  }
  function nameAt(i) {
    if (i >= R.pts.length - 1) return R.endName;
    if (i === 0) return R.startName;
    const c = campNear(i, SNAP_CAMP_KM);
    if (c) return c[2];
    const o = window.TPTrailPoi && TPTrailPoi.nameNear(R.pts[i], 0.8);
    return o || kmTxt(R.cum[i]) + ' km 지점';
  }
  // 알려진 야영지(TrailSplits 야영지 + OpenStreetMap 야영지·대피소) 목록과 경로 위 위치
  let kcMemo = null, kcKey = '';
  function knownCamps() {
    const kk = R.tripId + ':' + R.pts.length + ':' + (window.TPTrailPoi ? TPTrailPoi.status().count : 0);
    if (kcMemo && kcKey === kk) return kcMemo;
    kcKey = kk; kcMemo = knownCampsRaw(); return kcMemo;
  }
  function knownCampsRaw() {
    const all = R.camps.map((c) => [c[0], c[1], c[2]]).concat(window.TPTrailPoi ? TPTrailPoi.camps() : []);
    const out = [];
    all.forEach((c) => { const i = nearestIdx(c[0], c[1], 0, R.pts.length - 1); if (C.haversineKm([c[0], c[1]], R.pts[i]) <= 1) out.push({ i, name: c[2], lat: c[0], lng: c[1] }); });
    return out.sort((a, b) => a.i - b.i);
  }
  function campAt(i, km) { const p = R.pts[i]; return knownCamps().find((c) => C.haversineKm([c.lat, c.lng], p) <= (km || 0.3)) || null; }
  const rulesAt = (i) => (window.TPCampRules ? TPCampRules.check(R, i) : []);
  // 도착지 야영 상태: 'no' 금지 구역 / 'warn' 주의 또는 등록 안 된 곳 / 'ok' 알려진 야영지
  function campState(i) {
    if (i >= R.pts.length - 1) return { lv: 'end', rules: [] };
    const rs = rulesAt(i), c = campAt(i);
    if (rs.some((r) => r.lv === 'no')) return { lv: 'no', rules: rs, camp: c };
    if (!c || rs.some((r) => r.lv === 'warn')) return { lv: 'warn', rules: rs, camp: c };
    return { lv: 'ok', rules: rs, camp: c };
  }
  const CAMP_ICON = { no: '⛔', warn: '⚠', ok: '⛺', end: '🏁' };
  const startNameOf = (list, k) => (k > 0 ? list[k - 1].ev.place || nameAt(list[k - 1].b) : R.startName);

  // ---------- 해 뜨고 지는 시각 (NOAA 근사식) ----------
  function sunTimes(lat, lng, iso) {
    const { y, m, d } = C.parseISO(iso);
    const N = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5), rad = Math.PI / 180, g = 2 * Math.PI / 365 * (N - 1);
    const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const cosH = (Math.cos(90.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
    if (cosH > 1 || cosH < -1) return null;
    const H = Math.acos(cosH) / rad, base = Date.UTC(y, m - 1, d);
    return { rise: new Date(base + (720 - 4 * (lng + H) - eqt) * 6e4), set: new Date(base + (720 - 4 * (lng - H) - eqt) * 6e4) };
  }
  function tzOf(lat, lng) {
    if (lng > -125 && lng < -114 && lat > 32 && lat < 49.5) return 'America/Los_Angeles';
    if (lng > -10 && lng < 4.5 && lat > 35.5 && lat < 44) return 'Europe/Madrid';
    if (lng > 124 && lng < 132 && lat > 33 && lat < 39) return 'Asia/Seoul';
    return null;
  }
  function sunText(lat, lng, iso) {
    const s = sunTimes(lat, lng, iso); if (!s) return '';
    const tz = tzOf(lat, lng);
    const f = (dt) => {
      if (tz) return new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(dt);
      const off = Math.round(lng / 15), t = new Date(dt.getTime() + off * 3600e3); return C.pad2(t.getUTCHours()) + ':' + C.pad2(t.getUTCMinutes());
    };
    return '해 뜸 ' + f(s.rise) + ' · 해 짐 ' + f(s.set) + (tz ? '' : ' (경도로 추정한 현지 시각)');
  }

  // ---------- 저장 ----------
  async function saveEv(ev) {
    const saved = await TPData.saveEvent(ev);
    const i = S.events.findIndex((x) => x.id === saved.id);
    if (i >= 0) S.events[i] = saved; else S.events.push(saved);
    return saved;
  }
  async function delEv(id) {
    await TPData.deleteEvent(id);
    S.events = S.events.filter((x) => x.id !== id);
  }
  function endFields(i) { const p = R.pts[i]; return { lat: Math.round(p[0] * 1e6) / 1e6, lng: Math.round(p[1] * 1e6) / 1e6, place: nameAt(i) }; }
  // 제목은 비울 수 없다(DB 제약: 1~200자). 만들 때부터 "출발 → 도착"으로 넣는다
  function newStage(day, i, from) {
    const f = endFields(i);
    return Object.assign({ kind: 'walk', course_id: 'stage', day, end_day: null, start_time: null, end_time: null, note: '', title: ((from || R.startName) + ' → ' + f.place).slice(0, 200) }, f);
  }
  // 제목을 "출발 → 도착"으로 맞춘다 (바뀐 것만 저장)
  async function retitle() {
    const list = computed(), jobs = [];
    list.forEach((s, k) => { const t = startNameOf(list, k) + ' → ' + (s.ev.place || nameAt(s.b)); if (s.ev.title !== t) jobs.push(Object.assign({}, s.ev, { title: t })); });
    await runAll(jobs.map((ev) => () => saveEv(ev)));
  }
  async function runAll(tasks) { for (let i = 0; i < tasks.length; i += 4) await Promise.all(tasks.slice(i, i + 4).map((f) => f())); }
  // 계획이 여행 기간 밖으로 나가면 여행 기간을 맞춘다 (소유자만: 공유 링크로는 여행 정보를 못 바꿈)
  // shift: 계획 전체를 옮긴 날수 → 여행 기간도 같이 옮김
  async function fitTrip(shift) {
    if (!TPData.isOwner() || !S.trip) return '';
    const st = S.events.filter((e) => e.course_id === 'stage').map((e) => e.day).sort();
    if (!st.length) return '';
    let s1 = S.trip.start_date, e1 = S.trip.end_date;
    if (shift) { s1 = C.addDays(s1, shift); e1 = C.addDays(e1, shift); }
    if (st[0] < s1) s1 = st[0];
    if (st[st.length - 1] > e1) e1 = st[st.length - 1];
    if (s1 === S.trip.start_date && e1 === S.trip.end_date) return '';
    const t = await TPData.updateTrip({ start_date: s1, end_date: e1 });
    S.trip = Object.assign({}, S.trip, { start_date: t.start_date, end_date: t.end_date });
    App.refresh(true);
    return ' · 여행 기간도 ' + fmtDay(s1) + '~' + fmtDay(e1) + '로 맞췄어요';
  }
  async function commit(label, fn, opts) {
    if (busy) return; if (!canEdit()) { toast('보기 전용 링크라 바꿀 수 없어요', 'err'); return; }
    busy = true;
    try {
      await fn(); if (R) await retitle(); App.afterEventsChanged();
      let more = ''; if (!(opts && opts.noFit)) { try { more = await fitTrip(opts && opts.shift); } catch (e) { more = ' (여행 기간은 못 바꿨어요)'; } }
      if (label) toast(label + more);
    }
    catch (err) { toast(err.message || '저장하지 못했어요', 'err'); App.afterEventsChanged(); }
    finally { busy = false; }
  }
  const shiftDates = (list, n) => list.map((s) => () => saveEv(Object.assign({}, s.ev, { day: C.addDays(s.ev.day, n) })));

  // ---------- 편집 동작 ----------
  function rangeOf(list, k) { const lo = k > 0 ? list[k - 1].b + 1 : 1, hi = k < list.length - 1 ? list[k + 1].b - 1 : R.pts.length - 1; return [lo, hi]; }
  function setEnd(id, i) {
    const list = computed(), k = list.findIndex((s) => s.ev.id === id); if (k < 0) return;
    const [lo, hi] = rangeOf(list, k);
    if (i < lo || i > hi) { toast('앞날 도착과 다음 날 도착 사이에서만 고를 수 있어요', 'err'); draw(); return; }
    commit('도착지를 ' + nameAt(i) + '(으)로 바꿨어요', () => saveEv(Object.assign({}, list[k].ev, endFields(i))));
  }
  function addNext() {
    const list = computed(), last = list[list.length - 1];
    const from = last ? last.b : 0;
    if (from >= R.pts.length - 1) { toast('이미 도착점까지 계획했어요'); return; }
    const avg = list.length ? (R.cum[from] / list.length) : 20;
    const i = Math.max(from + 1, idxAtKm(R.cum[from] + Math.max(8, Math.min(30, avg))));
    const day = last ? C.addDays(last.ev.day, 1) : S.trip.start_date;
    const fromName = last ? (last.ev.place || nameAt(last.b)) : R.startName;
    commit(fmtDay(day) + ' 하루를 추가했어요', async () => { const s = await saveEv(newStage(day, i, fromName)); sel = s.id; });
  }
  function insertAfter(id) {
    const list = computed(), k = list.findIndex((s) => s.ev.id === id); if (k < 0) return;
    if (k === list.length - 1) { addNext(); return; }
    const cur = list[k], next = list[k + 1];
    const i = idxAtKm((R.cum[cur.b] + R.cum[next.b]) / 2);
    if (i <= cur.b || i >= next.b) { toast('사이가 너무 짧아 하루를 넣을 수 없어요', 'err'); return; }
    const day = C.addDays(cur.ev.day, 1);
    commit('하루를 넣고 뒤 날짜를 하루씩 미뤘어요', async () => { await runAll(shiftDates(list.slice(k + 1).reverse(), 1)); const s = await saveEv(newStage(day, i, cur.ev.place || nameAt(cur.b))); sel = s.id; });
  }
  function restAfter(id) {
    const list = computed(), k = list.findIndex((s) => s.ev.id === id); if (k < 0) return;
    if (k === list.length - 1) { toast('마지막 날 뒤에는 쉬는 날을 넣을 필요가 없어요'); return; }
    commit('쉬는 날을 넣고 뒤 날짜를 하루씩 미뤘어요', () => runAll(shiftDates(list.slice(k + 1).reverse(), 1)));
  }
  function removeDay(id) {
    const list = computed(), k = list.findIndex((s) => s.ev.id === id); if (k < 0) return;
    if (!confirm(fmtDay(list[k].ev.day) + ' 계획을 지울까요?\n다음 날은 그 전날 도착지에서 출발하고, 뒤 날짜는 하루씩 당겨져요.')) return;
    sel = list[k + 1] ? list[k + 1].ev.id : (list[k - 1] ? list[k - 1].ev.id : null);
    commit('하루를 지웠어요', async () => { await delEv(list[k].ev.id); await runAll(shiftDates(list.slice(k + 1), -1)); });
  }
  // 계획 전체를 새 도착 지점 목록으로 바꾼다
  function replaceAll(ends, label) {
    const old = stageEvents();
    if (old.length && !confirm('지금 계획 ' + old.length + '일을 지우고 새 계획 ' + ends.length + '일로 바꿀까요?')) return;
    sel = null;
    commit(label, async () => {
      await runAll(old.map((ev) => () => delEv(ev.id)));
      await runAll(ends.map((i, k) => () => saveEv(newStage(C.addDays(S.trip.start_date, k), i, k ? nameAt(ends[k - 1]) : R.startName))));
    });
  }
  function importCamps() {
    if (!R.camps.length) return;
    const ends = []; let prev = 0;
    R.camps.forEach((c) => { const i = nearestIdx(c[0], c[1], prev + 1, R.pts.length - 2); ends.push(i); prev = i; });
    ends.push(R.pts.length - 1);
    replaceAll(ends, '야영지 ' + R.camps.length + '곳으로 ' + ends.length + '일 계획을 만들었어요');
  }
  function autoSplit(days, basis, snap) {
    const last = R.pts.length - 1, ends = [];
    const val = basis === 'km' ? (i) => R.cum[i] : effort, T = val(last);
    const ok = (i) => !window.TPCampRules || TPCampRules.allowed(R, i);
    const camps = snap === 'only' ? knownCamps().filter((c) => c.i > 0 && c.i < last && ok(c.i)) : [];
    let prev = 0;
    for (let k = 1; k < days; k++) {
      let i = prev + 1; while (i < last && val(i) < T * k / days) i++;
      const maxI = last - (days - k);
      if (snap === 'only') {
        let best = null, bd = Infinity; // 금지 구역이 아닌 알려진 야영지 중 목표에 가장 가까운 곳
        camps.forEach((c) => { if (c.i <= prev || c.i > maxI) return; const d = Math.abs(val(c.i) - val(i)); if (d < bd) { bd = d; best = c.i; } });
        if (best != null) i = best;
      } else if (snap && R.camps.length) {
        let best = null, bd = 2.5; // 경로상 2.5km 안의 야영지에 맞춘다
        R.camps.forEach((c) => { const j = nearestIdx(c[0], c[1], prev + 1, last - 1); const d = Math.abs(R.cum[j] - R.cum[i]); if (d < bd && C.haversineKm([c[0], c[1]], R.pts[j]) < 1) { bd = d; best = j; } });
        if (best != null) i = best;
      }
      i = Math.min(Math.max(i, prev + 1), maxI);
      if (!ok(i)) { let j = i; while (j < maxI && !ok(j)) j++; if (ok(j)) i = j; } // 금지 구역이면 앞으로 밀기
      ends.push(i); prev = i;
    }
    ends.push(last);
    replaceAll(ends, days + '일로 나눴어요');
  }
  function openAutoModal() {
    const n = Math.max(stageEvents().length, C.dateRange(S.trip.start_date, S.trip.end_date).length);
    const m = openModal('<h2>⚡ 자동으로 나누기</h2><p class="muted">출발 날짜는 여행 시작일(' + fmtDay(S.trip.start_date) + ')부터 하루씩이에요. 지금 계획은 지워져요.</p>' +
      '<label class="st-f">며칠로 나눌까요? <input type="number" id="stDays" min="1" max="60" value="' + n + '"></label>' +
      '<label class="st-f">기준 <select id="stBasis"><option value="time">걷는 시간 (오르막 반영)</option><option value="km">거리만</option></select></label>' +
      '<label class="st-f">야영지 맞추기 <select id="stSnap"><option value="only">알려진 야영지에만 (금지 구역 제외)</option><option value="near">2.5km 안에 야영지가 있으면</option><option value="">맞추지 않음 (금지 구역만 피함)</option></select></label>' +
      '<p class="muted sm">알려진 야영지 = TrailSplits 야영지 + OpenStreetMap 야영지·대피소. 야영지 간격 때문에 하루 거리가 고르지 않을 수 있어요.</p>' +
      '<div class="modal-actions"><button class="btn" id="stCancel">취소</button><button class="btn primary" id="stGo">나누기</button></div>');
    $('#stCancel', m).addEventListener('click', closeModal);
    $('#stGo', m).addEventListener('click', () => {
      const d = Math.round(Number($('#stDays', m).value));
      if (!(d >= 1 && d <= 60) || d > R.pts.length - 1) { toast('1~60 사이 숫자를 넣어 주세요', 'err'); return; }
      const basis = $('#stBasis', m).value, snap = $('#stSnap', m).value;
      closeModal(); autoSplit(d, basis, snap);
    });
  }
  function openPaceModal() {
    const m = openModal('<h2>🥾 걷는 속도</h2><p class="muted">예상 시간 = 거리 ÷ 속도 + 오르막 600m마다 1시간. 이 기기에만 저장돼요.</p>' +
      '<label class="st-f">평지 속도 (km/시) <input type="number" id="stPace" min="1.5" max="8" step="0.1" value="' + pace() + '"></label>' +
      '<div class="modal-actions"><button class="btn" id="stCancel">취소</button><button class="btn primary" id="stGo">저장</button></div>');
    $('#stCancel', m).addEventListener('click', closeModal);
    $('#stGo', m).addEventListener('click', () => {
      const v = Number($('#stPace', m).value);
      if (!(v >= 1.5 && v <= 8)) { toast('1.5~8 사이로 넣어 주세요', 'err'); return; }
      localStorage.setItem(LS_PACE, String(v)); closeModal(); rerenderPanel();
    });
  }

  // ---------- 지도에서 도착지 고르기 ----------
  function startPick(id) {
    if (!canEdit()) return;
    pickFor = id; sel = id;
    const list = computed(), s = list.find((x) => x.ev.id === id);
    let el = $('#stPick');
    if (!el) { el = document.createElement('div'); el.id = 'stPick'; el.className = 'st-pick'; $('#mapOverlay').appendChild(el); }
    el.innerHTML = '<span>📍 ' + esc(s ? s.n + '일차 ' : '') + '도착지: 지도에서 경로·⛺·지명을 누르세요</span><button type="button" class="btn small" id="stPickX">취소</button>';
    el.hidden = false;
    $('#stPickX', el).onclick = () => cancelPick();
    if (window.matchMedia('(max-width: 899px)').matches) $('#panel').hidden = true; // 폰에서는 지도를 보이게
    draw();
  }
  function cancelPick() {
    if (!pickFor) return false;
    pickFor = null; const el = $('#stPick'); if (el) el.hidden = true;
    draw(); return true;
  }
  function pickAt(lat, lng) {
    const id = pickFor; if (!id) return;
    const list = computed(), k = list.findIndex((s) => s.ev.id === id);
    cancelPick();
    if (k < 0) return;
    const [lo, hi] = rangeOf(list, k);
    if (lo > hi) { toast('앞뒤 날 사이가 너무 짧아요', 'err'); return; }
    const i = nearestIdx(lat, lng, lo, hi);
    if (C.haversineKm([lat, lng], R.pts[i]) > 3) toast('누른 곳에서 가장 가까운 경로 위 지점으로 맞췄어요');
    setEnd(id, i);
    openDay(id);
  }

  // ---------- 지도 그리기 ----------
  function draw() {
    const map = TPMap.leaflet();
    if (!map) return;
    if (layer) { layer.remove(); layer = null; }
    if (campLayer) { campLayer.remove(); campLayer = null; }
    tips = [];
    if (!R) return;
    if (clickBound !== map) { map.on('click', (e) => { if (pickFor && R) pickAt(e.latlng.lat, e.latlng.lng); }); clickBound = map; }
    if (!map.getPane('stHalo')) { map.createPane('stHalo'); map.getPane('stHalo').style.zIndex = 390; map.getPane('stHalo').style.pointerEvents = 'none'; }
    layer = L.layerGroup().addTo(map);
    const list = computed();
    list.forEach((s, k) => {
      const on = s.ev.id === sel, pts = R.pts.slice(s.a, s.b + 1).map((p) => [p[0], p[1]]);
      if (pts.length > 1) {
        // 경로 색은 경사(guide.js). 날짜 구분은 번호 표시와, 고른 날 아래에 깔리는 띠로 한다
        if (on) L.polyline(pts, { color: s.color, weight: 16, opacity: 0.45, interactive: false, pane: 'stHalo' }).addTo(layer);
        L.polyline(pts, { color: '#000', weight: 18, opacity: 0, className: 'st-hit' })
          .on('click', (e) => { if (pickFor) return; L.DomEvent.stop(e); openDay(s.ev.id); })
          .bindTooltip(s.n + '일차 · ' + fmtDay(s.ev.day) + ' · ' + kmTxt(R.cum[s.b] - R.cum[s.a]) + 'km', { sticky: true }).addTo(layer);
      }
      const drag = on && canEdit() && !pickFor;
      const icon = L.divIcon({ className: 'gd-pin-wrap', iconSize: null, html: '<div class="gd-pin' + (on ? ' big' : '') + (drag ? ' st-drag' : '') + '" style="--c:' + s.color + '">' + s.n + '</div>' });
      const mk = L.marker(R.pts[s.b].slice(0, 2), { icon, draggable: drag, zIndexOffset: on ? 900 : 700, title: s.n + '일차 도착 · ' + (s.ev.place || '') }).addTo(layer);
      const pl = s.ev.place || nameAt(s.b), isCamp = R.camps.some((c) => c[2] === pl) || /camp/i.test(pl);
      mk.bindTooltip(s.n + '일차 · ' + (isCamp ? '⛺ ' : '') + esc(pl), { permanent: true, direction: 'top', offset: [0, -14], className: 'gd-tip' + (on ? ' big' : '') });
      tips.push({ m: mk, always: on });
      mk.on('click', () => { if (pickFor) { pickAt(mk.getLatLng().lat, mk.getLatLng().lng); return; } openDay(s.ev.id); });
      if (drag) mk.on('dragend', () => { const ll = mk.getLatLng(); const [lo, hi] = rangeOf(computed(), k); if (lo > hi) { draw(); return; } setEnd(s.ev.id, nearestIdx(ll.lat, ll.lng, lo, hi)); });
    });
    if (campsOn && R.camps.length) {
      campLayer = L.layerGroup().addTo(map);
      R.camps.forEach((c) => {
        L.marker([c[0], c[1]], { icon: L.divIcon({ className: 'gd-pt', html: '⛺', iconSize: [20, 20] }), zIndexOffset: 300, title: c[2] })
          .bindTooltip('⛺ ' + esc(c[2]) + ' (TrailSplits 20일 계획 야영지)', { direction: 'top' })
          .on('click', () => { if (pickFor) pickAt(c[0], c[1]); else if (window.TPTrailPoi) TPTrailPoi.openDetail({ lat: c[0], lng: c[1], type: 'camp', name: c[2], src: 'trailsplits' }); })
          .addTo(campLayer);
      });
    }
    if (window.TPTrailPoi) TPTrailPoi.redraw();
    const syncTips = () => { const z = map.getZoom(); tips.forEach((t) => { if (t.always || z >= 10) t.m.openTooltip(); else t.m.closeTooltip(); }); };
    if (zoomRef) map.off('zoomend', zoomRef);
    zoomRef = syncTips; map.on('zoomend', syncTips); syncTips();
  }

  // ---------- 고도 그래프 (날짜 경계선 + 선택한 날 강조) ----------
  function profileSVG(a, b, marks, hl, opt) {
    if (!R.hasEle || b - a < 2) return '';
    const W = 320, H = 120, Lp = 34, Rp = 8, Tp = 8, Bp = 18, k0 = R.cum[a], span = Math.max(R.cum[b] - k0, 0.1);
    let lo = Infinity, hi = -Infinity; for (let i = a; i <= b; i++) { lo = Math.min(lo, R.e[i]); hi = Math.max(hi, R.e[i]); }
    const pad = Math.max(hi - lo, 20) * 0.08; lo -= pad; hi += pad;
    const X = (i) => Lp + (R.cum[i] - k0) / span * (W - Lp - Rp), Y = (v) => Tp + (1 - (v - lo) / (hi - lo)) * (H - Tp - Bp);
    const step = Math.max(1, Math.floor((b - a) / 160));
    const poly = (s, t) => { let o = ''; for (let i = s; i <= t; i += step) o += X(i).toFixed(1) + ',' + Y(R.e[i]).toFixed(1) + ' '; return o + X(t).toFixed(1) + ',' + Y(R.e[t]).toFixed(1); };
    const area = (s, t, c, op) => '<polygon points="' + poly(s, t) + ' ' + X(t).toFixed(1) + ',' + (H - Bp) + ' ' + X(s).toFixed(1) + ',' + (H - Bp) + '" fill="' + c + '" fill-opacity="' + op + '"/>';
    let h = '<svg class="elev-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="고도 그래프">' + area(a, b, BRAND, 0.12);
    if (hl) h += area(hl.a, hl.b, hl.color, 0.35);
    if (opt && opt.graded && window.TPGuide && TPGuide.gradeColor) {
      // 경사별 색: 같은 색이 이어지는 구간마다 면·선을 그 색으로 (지도 경로 색과 같은 기준)
      const col = (i) => TPGuide.gradeColor(R.grade[i] || 0);
      const seg = (s0, t0) => { let o = X(s0).toFixed(1) + ',' + Y(R.e[s0]).toFixed(1) + ' '; for (let i = s0 + 1; i < t0; i++) if ((i - s0) % step === 0) o += X(i).toFixed(1) + ',' + Y(R.e[i]).toFixed(1) + ' '; return o + X(t0).toFixed(1) + ',' + Y(R.e[t0]).toFixed(1); };
      const runs = []; let s0 = a, c0 = col(a + 1);
      for (let i = a + 2; i <= b; i++) { const c = col(i); if (c !== c0) { runs.push([s0, i - 1, c0]); s0 = i - 1; c0 = c; } }
      runs.push([s0, b, c0]);
      let fills = '', lines = '';
      runs.forEach(([r0, r1, c]) => {
        const pts = seg(r0, r1);
        fills += '<polygon points="' + pts + ' ' + X(r1).toFixed(1) + ',' + (H - Bp) + ' ' + X(r0).toFixed(1) + ',' + (H - Bp) + '" fill="' + c + '" fill-opacity="0.22"/>';
        lines += '<polyline points="' + pts + '" fill="none" stroke="' + c + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
      });
      h = h.replace(/<polygon[^>]*fill-opacity="0.12"\/>/, '') + fills + lines;
    } else h += '<polyline points="' + poly(a, b) + '" fill="none" stroke="#475569" stroke-width="1.6" stroke-linejoin="round"/>';
    (marks || []).forEach((m) => { if (m.i > a && m.i < b) h += '<line x1="' + X(m.i).toFixed(1) + '" y1="' + Tp + '" x2="' + X(m.i).toFixed(1) + '" y2="' + (H - Bp) + '" stroke="' + m.color + '" stroke-width="1" stroke-dasharray="2 2"/>'; });
    const tickKm = span > 200 ? 50 : span > 80 ? 20 : span > 30 ? 10 : span > 10 ? 2 : 1;
    for (let km = Math.ceil(k0 / tickKm) * tickKm; km <= k0 + span + 0.01; km += tickKm) { const x = Lp + (km - k0) / span * (W - Lp - Rp); h += '<text x="' + x.toFixed(1) + '" y="' + (H - 4) + '" font-size="9" text-anchor="middle" fill="#64748b">' + km + 'km</text>'; }
    h += '<text x="' + (Lp - 3) + '" y="' + (Y(hi - pad) + 3).toFixed(1) + '" font-size="9" text-anchor="end" fill="#64748b">' + mTxt(hi - pad) + 'm</text>' +
      '<text x="' + (Lp - 3) + '" y="' + (Y(lo + pad) + 3).toFixed(1) + '" font-size="9" text-anchor="end" fill="#64748b">' + mTxt(lo + pad) + 'm</text></svg>';
    return h;
  }

  function legendHTML() {
    const st = (window.TPGuide && TPGuide.GRADE_STEPS) || [];
    return '<div class="st-legend">경사 ' + st.slice().reverse().map((x) => '<span><i style="background:' + x[1] + '"></i>' + x[2] + '</span>').join('') + '</div>';
  }
  // ---------- 패널 ----------
  function head(code, title, color) {
    return '<div class="panel-head" id="stPanel" style="border-top-color:' + color + '"><button class="close" id="panelClose" aria-label="닫기">✕</button>' +
      '<div class="code">' + code + '</div><h2>' + esc(title) + '</h2></div>';
  }
  let current = null; // 'list' 또는 일정 id
  function show(html) {
    const panel = $('#panel');
    panel.innerHTML = html; panel.hidden = false; panel.scrollTop = 0;
    $('#panelClose', panel).addEventListener('click', () => { panel.hidden = true; current = null; sel = null; draw(); });
    panel.onclick = onPanelClick;
  }
  function onPanelClick(e) {
    const t = e.target.closest('[data-st]'); if (!t) return;
    const a = t.dataset.st, id = t.dataset.id;
    if (a === 'day') openDay(id, true);
    else if (a === 'list') openList();
    else if (a === 'add') addNext();
    else if (a === 'auto') openAutoModal();
    else if (a === 'camps') importCamps();
    else if (a === 'pace') openPaceModal();
    else if (a === 'pick') startPick(id);
    else if (a === 'ins') insertAfter(id);
    else if (a === 'rest') restAfter(id);
    else if (a === 'del') removeDay(id);
    else if ((a === 'poi' || a === 'campinfo') && current && current !== 'list') { backTo = { id: current, top: $('#panel').scrollTop }; }
    if (a === 'poi') { const q = alongList[Number(t.dataset.i)]; if (q && window.TPTrailPoi) TPTrailPoi.openDetail({ lat: q.lat, lng: q.lng, type: q.type, name: q.name, ele: q.ele, osm: q.osm, tags: q.tags || {}, src: q.ts ? 'trailsplits' : 'osm' }); if (q) centerOn(q.lat, q.lng); addBackBtn(); }
    else if (a === 'campinfo') { const sx = computed().find((x) => x.ev.id === id), c = sx && campAt(sx.b); if (c && window.TPTrailPoi) TPTrailPoi.openDetail({ lat: c.lat, lng: c.lng, type: 'camp', name: c.name, src: R.camps.some((k) => k[2] === c.name) ? 'trailsplits' : 'osm' });  addBackBtn(); }
    else if (a === 'memo') { const ev = S.events.find((x) => x.id === id); if (ev) TPDialogs.openEventModal({ event: ev }); }
    else if (a === 'km') {
      const inp = $('#stKm'); const v = Number(inp && inp.value);
      if (!isFinite(v) || v <= 0) { toast('출발점에서 몇 km인지 숫자로 넣어 주세요', 'err'); return; }
      setEnd(id, idxAtKm(v));
    }
  }
  function listHTML() {
    const list = computed(), t = S.trip, ed = canEdit();
    const lastB = list.length ? list[list.length - 1].b : 0, remain = R.total - R.cum[lastB];
    let h = head('📅 일자별 계획 · ' + esc(t.title), R.startName + ' → ' + R.endName + ' · 약 ' + kmTxt(R.total) + 'km', BRAND) + '<div class="panel-body">';
    h += '<section><div class="gd-facts">' +
      '<div><small>계획한 날</small><b>' + list.length + '일</b></div>' +
      '<div><small>계획한 거리</small><b>' + kmTxt(R.cum[lastB]) + ' km</b></div>' +
      '<div><small>남은 거리</small><b>' + (remain > 0.05 ? kmTxt(remain) + ' km' : '없음 ✓') + '</b></div>' +
      '<div><small>예상 시간 기준</small><b>' + pace() + 'km/시 + 600m/시간</b> <button type="button" class="lnkbtn" data-st="pace">바꾸기</button></div></div>';
    h += profileSVG(0, R.pts.length - 1, list.map((s) => ({ i: s.b, color: s.color })), null) + legendHTML();
    if (ed) h += '<div class="st-actions"><button type="button" class="btn small primary" data-st="add">＋ 다음 날 추가</button>' +
      '<button type="button" class="btn small" data-st="auto">⚡ 자동으로 나누기</button>' +
      (R.camps.length ? '<button type="button" class="btn small" data-st="camps">⛺ 야영지 ' + R.camps.length + '곳으로 ' + (R.camps.length + 1) + '일 계획</button>' : '') + '</div>';
    h += '</section>' + climateSection() + '<section><h3>날짜별</h3>';
    if (!list.length) h += '<p class="muted">아직 계획이 없어요. ' + (ed ? '위에서 하루씩 추가하거나, 자동으로 나누거나, 야영지 계획을 불러오세요.' : '') + '</p>';
    else {
      h += '<ol class="st-list">';
      const byDay = {}; list.forEach((s) => { byDay[s.ev.day] = s; });
      C.dateRange(list[0].ev.day, list[list.length - 1].ev.day).forEach((d) => {
        const s = byDay[d];
        if (!s) { h += '<li class="st-rest"><b>' + fmtDay(d) + '</b> 😴 쉬는 날</li>'; return; }
        const st = segStats(s.a, s.b), k = s.n - 1, cs = campState(s.b);
        h += '<li data-st="day" data-id="' + esc(s.ev.id) + '"' + (s.ev.id === sel ? ' class="on"' : '') + '><span class="gd-no" style="background:' + s.color + '">' + s.n + '</span>' +
          '<div><b>' + fmtDay(d) + '</b> ' + esc(startNameOf(list, k)) + ' → <span class="st-cs ' + cs.lv + '" title="야영">' + CAMP_ICON[cs.lv] + '</span>' + esc(s.ev.place || nameAt(s.b)) +
          '<div class="muted sm">' + kmTxt(st.km) + ' km' + (R.hasEle ? ' · ↑' + mTxt(st.up) + ' ↓' + mTxt(st.down) + ' m' : '') + ' · ' + hTxt(st.h) + '</div></div></li>';
      });
      h += '</ol>';
      if (remain > 0.05) h += '<p class="muted sm">남은 구간: ' + esc(list[list.length - 1].ev.place || '') + ' → ' + esc(R.endName) + ' ' + kmTxt(remain) + ' km</p>';
      if (list[list.length - 1].ev.day > t.end_date) h += '<p class="warn-box">⚠ 마지막 계획일(' + fmtDay(list[list.length - 1].ev.day) + ')이 여행 기간(' + fmtDay(t.end_date) + '까지)을 넘어요. 여행 날짜를 늘리거나 계획을 줄여 주세요.</p>';
    }
    if (list.length) {
      const bad = list.filter((s) => campState(s.b).lv === 'no').length, unk = list.filter((s) => campState(s.b).lv === 'warn').length;
      h += '<p class="sm">' + (bad ? '⛔ 야영 금지 구역 ' + bad + '일 · ' : '') + (unk ? '⚠ 등록된 야영지가 아니거나 주의할 곳 ' + unk + '일 · ' : '') + '⛺ 알려진 야영지 ' + list.filter((s) => campState(s.b).lv === 'ok').length + '일</p>';
    }
    h += '</section>';
    if (window.TPCampRules && TPCampRules.isJMT(R)) {
      const S2 = TPCampRules.SRC;
      h += '<section><h3>⛺ 야영 규정</h3><p class="sm">JMT는 지정 야영장이 아닌 곳에서도 규정만 지키면 야영할 수 있어요(분산 야영). 단 아래 구역은 금지·제한돼요.</p><ul class="gd-ul">' +
        '<li>요세미티 밸리~Half Dome 갈림길: Little Yosemite Valley 야영장만</li><li>투올러미 메도 앞뒤 4마일(6.4km): 백패커 야영장 1박만</li>' +
        '<li>Thousand Island·Garnet Lake 출구 400m 안, Shadow Lake, Timberline Lake: 금지</li><li>Woods Creek~Vidette Meadow, Crabtree·Guitar Lake: 2박까지</li></ul>' +
        '<p class="sm">어디서나: ' + TPCampRules.general.map(esc).join(' · ') + '</p>' +
        '<p class="muted sm">출처: ' + Object.keys(S2).map((k) => '<a class="lnk" href="' + S2[k][1] + '" target="_blank" rel="noopener noreferrer">' + esc(S2[k][0]) + ' ↗</a>').join(' · ') + '. 앱은 위치로 판단할 수 있는 것만 확인하고(호수 출구 등은 대략), 현장 표지와 허가 조건이 우선이에요.</p></section>';
    }
    h += '<p class="muted sm">⛺는 TrailSplits 20일 계획의 야영지예요. 예상 시간은 쉬는 시간을 뺀 걷는 시간이고, 고도는 GPX 기준 대략값이에요.</p></div>';
    return h;
  }
  // ---------- 예년 날씨 (전체 계획에만) ----------
  function climSpots() {
    const list = computed(), p0 = R.pts[0], pN = R.pts[R.pts.length - 1];
    if (!R.hasEle) return [{ name: R.startName, lat: p0[0], lng: p0[1], ele: null }, { name: R.endName, lat: pN[0], lng: pN[1], ele: null }];
    const out = [{ name: '출발점 ' + R.startName, lat: p0[0], lng: p0[1], ele: R.e[0] }];
    if (list.length) {
      const ends = list.map((s) => s.b).sort((x, y) => R.e[x] - R.e[y]), m = ends[Math.floor(ends.length / 2)];
      out.push({ name: '야영지 보통 고도 (' + (list.find((s) => s.b === m).ev.place || nameAt(m)) + ')', lat: R.pts[m][0], lng: R.pts[m][1], ele: R.e[m] });
    }
    let hi = 0; R.e.forEach((v, i) => { if (v > R.e[hi]) hi = i; });
    out.push({ name: '가장 높은 곳 (' + (hi === R.pts.length - 1 ? R.endName : nameAt(hi)) + ')', lat: R.pts[hi][0], lng: R.pts[hi][1], ele: R.e[hi] });
    return out;
  }
  function climRange() {
    const list = computed();
    return list.length ? [list[0].ev.day, list[list.length - 1].ev.day] : [S.trip.start_date, S.trip.end_date];
  }
  const tC = (v) => (Math.round(v * 10) / 10).toLocaleString('ko-KR') + '°';
  function climTable(res) {
    const ok = res.spots.filter((x) => x.st);
    if (!ok.length) return '<p class="muted sm">이 기간의 기록이 없어요.</p>';
    const d = ok[0].st.days;
    let h = '<div class="st-clim">' + ok.map((x) => { const t = x.st; return '<div class="st-clim-c"><div class="st-clim-h"><b>' + esc(x.name) + '</b>' + (x.ele != null ? '<small>' + mTxt(x.ele) + ' m</small>' : '') + '</div>' +
      '<div class="st-clim-t"><span class="hi">' + tC(t.hi) + '</span> / <span class="lo">' + tC(t.lo) + '</span></div>' +
      '<ul><li>가장 추웠던 밤 <b>' + tC(t.minLo) + '</b> · 가장 더웠던 낮 <b>' + tC(t.maxHi) + '</b></li>' +
      '<li>영하로 떨어지는 밤 <b>' + Math.round(t.frostDays) + '일</b> / ' + d + '일</li>' +
      '<li>비·눈 온 날(1mm↑) <b>' + t.rainDays.toFixed(1) + '일</b> · 강수량 합 <b>' + Math.round(t.precip) + 'mm</b></li>' +
      (t.snowDays >= 0.1 ? '<li>눈 온 날(1cm↑) <b>' + t.snowDays.toFixed(1) + '일</b></li>' : '') + '</ul></div>'; }).join('') + '</div>';
    h += '<p class="muted sm">' + res.years[0] + '~' + res.years[1] + '년 같은 기간(' + d + '일) 기록의 평균이에요. 낮 최고 / 밤 최저 기온이고, 날짜·횟수는 한 해 기준 평균이에요. ' +
      'Open-Meteo 과거 기록(ERA5 재분석, 약 25km 격자)을 지점 고도에 맞춰 보정한 값이라 실제 산 날씨와 차이가 있을 수 있어요.</p>';
    return h;
  }
  function climateSection() {
    if (!window.TPClimate) return '';
    return '<section><h3>🌤 예년 날씨 · ' + fmtDay(climRange()[0]) + ' ~ ' + fmtDay(climRange()[1]) + '</h3><div id="stClim"><p class="muted sm">지난 10년 기록을 불러오는 중이에요…</p></div></section>';
  }
  let climReq = 0;
  function fillClimate() {
    const box = document.getElementById('stClim'); if (!box || !window.TPClimate) return;
    const spots = climSpots(), [a, b] = climRange(); if (!a || !b) { box.innerHTML = '<p class="muted sm">여행 날짜가 없어요.</p>'; return; }
    const c = TPClimate.cached(spots, a, b); if (c) { box.innerHTML = climTable(c); return; }
    const my = ++climReq;
    TPClimate.load(spots, a, b).then((r) => { if (my !== climReq) return; const bx = document.getElementById('stClim'); if (bx) bx.innerHTML = climTable(r); })
      .catch((e) => { if (my !== climReq) return; const bx = document.getElementById('stClim'); if (bx) bx.innerHTML = '<p class="muted sm">날씨 기록을 불러오지 못했어요 (' + esc((e && (e.name === 'AbortError' ? '시간 초과' : e.message)) || '오류') + '). 전체 계획을 다시 열면 다시 시도해요.</p>'; });
  }
  // 상세(지점·야영지)에서 뒤로 가기 → 보던 일차 화면으로
  let backTo = null;
  function addBackBtn() {
    const head = $('#poiPanel'); if (!head || !backTo) return;
    const n = (computed().find((x) => x.ev.id === backTo.id) || {}).n;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small st-back'; b.textContent = '◀ ' + (n ? n + '일차' : '돌아가기');
    b.addEventListener('click', (e) => { e.stopPropagation(); back(); });
    head.insertBefore(b, head.firstChild.nextSibling);
  }
  function back() {
    const panel = $('#panel');
    if (!backTo || panel.hidden || !$('#poiPanel', panel)) { backTo = null; return false; }
    const r = backTo; backTo = null;
    if (!computed().some((x) => x.ev.id === r.id)) return false;
    openDay(r.id, false); panel.scrollTop = r.top;
    return true;
  }
  // 지도에서 패널에 가리지 않는 부분의 가운데로 이동
  let flash = null;
  function centerOn(lat, lng) {
    const map = TPMap.leaflet(); if (!map || !map.project) return;
    const z = Math.max(map.getZoom(), 13), size = map.getSize(), panel = $('#panel');
    let w = size.x, hgt = size.y;
    if (panel && !panel.hidden) {
      const mr = map.getContainer().getBoundingClientRect(), pr = panel.getBoundingClientRect();
      if (pr.width >= mr.width * 0.8 && pr.top > mr.top + 60) hgt = Math.max(120, pr.top - mr.top);
      else if (pr.left > mr.left + 60) w = Math.max(120, pr.left - mr.left);
    }
    const pp = map.project([lat, lng], z), c = map.unproject(L.point(pp.x + size.x / 2 - w / 2, pp.y + size.y / 2 - hgt / 2), z);
    map.setView(c, z, { animate: true });
    if (flash) flash.remove();
    flash = L.circleMarker([lat, lng], { radius: 16, color: '#e11d48', weight: 3, fill: false, interactive: false }).addTo(map);
    const f = flash; setTimeout(() => { if (flash === f) { f.remove(); flash = null; } }, 4000);
  }
  // ---------- 이 날 지나가는 주요 지점·구간 설명 ----------
  let alongList = [];
  const KIND = { pass: ['⛰', '고개'], lake: ['🏞', '호수'], peak: ['▲', '봉우리'], fall: ['💦', '폭포'], meadow: ['🌾', '초원'], camp: ['⛺', '야영지'], hut: ['🛖', '대피소'], ranger: ['🏠', '레인저 스테이션'], trailhead: ['🚏', '트레일헤드'] };
  const KEEP_PRIO = { pass: 0, lake: 1, camp: 2, hut: 2, ranger: 3, trailhead: 3, fall: 4, meadow: 5, peak: 6 };
  function alongPoints(a, b) {
    const lo = R.cum[a], hi = R.cum[b], out = [];
    if (window.TPTrailPoi) TPTrailPoi.along(lo, hi).forEach((p) => out.push(p));
    // TrailSplits 추천 야영지(여행에 저장된 지점): 경로 400m 안이면 포함, 같은 자리 OSM 야영지가 있으면 이름만 합침
    R.camps.forEach((c) => {
      const i = nearestIdx(c[0], c[1], a, b), d = C.haversineKm([c[0], c[1]], R.pts[i]); if (d > 0.4) return;
      const dup = out.find((p) => (p.type === 'camp' || p.type === 'hut') && C.haversineKm([p.lat, p.lng], [c[0], c[1]]) < 0.3);
      if (dup) { dup.ts = c[2]; return; }
      out.push({ lat: c[0], lng: c[1], type: 'camp', name: c[2], ele: R.hasEle ? Math.round(R.e[i]) : null, km: R.cum[i], off: d, ts: c[2] });
    });
    out.sort((x, y) => x.km - y.km);
    // 너무 많으면 덜 중요한 것부터 뺀다 (최대 16곳)
    while (out.length > 16) { let w = -1, wi = -1; out.forEach((p, i) => { const pr = KEEP_PRIO[p.type]; if (pr >= w) { w = pr; wi = i; } }); out.splice(wi, 1); }
    return out;
  }
  function routeSummary(s, st, pts) {
    const names = (t) => pts.filter((p) => p.type === t && p.name);
    const nm = (p) => p.name + (p.ele != null && (p.type === 'pass' || p.type === 'peak') ? '(' + mTxt(p.ele) + 'm)' : '');
    const parts = [];
    const ps = names('pass'), lk = names('lake'), fl = names('fall');
    if (ps.length) parts.push(ps.map(nm).join(', ') + ' ' + (ps.length > 1 ? '고개들을 넘고' : '고개를 넘고'));
    if (lk.length) parts.push(lk.slice(0, 4).map(nm).join(', ') + (lk.length > 4 ? ' 외 ' + (lk.length - 4) + '곳' : '') + ' 호수 옆을 지나고');
    if (fl.length) parts.push(fl.slice(0, 2).map(nm).join(', ') + ' 폭포를 보고');
    let t = s.n + '일차는 ' + kmTxt(st.km) + 'km를 걷는 날이에요. ';
    if (R.hasEle) {
      const kind = st.up > st.down * 1.5 ? '오르막이 중심인 날' : st.down > st.up * 1.5 ? '내리막이 중심인 날' : '오르내림이 섞인 날';
      t += kind + '(오르막 ' + mTxt(st.up) + 'm, 내리막 ' + mTxt(st.down) + 'm)이고 가장 높은 곳은 ' + mTxt(st.max) + 'm예요. ';
      if (st.steep >= 0.5) t += '20% 넘는 급경사가 ' + kmTxt(st.steep) + 'km 있어요. ';
    }
    if (parts.length) t += parts.join(' ') + ' ' + (s.ev.place || nameAt(s.b)) + '에 도착해요.';
    return t;
  }
  function alongHTML(s, st) {
    if (!window.TPTrailPoi) return '';
    const pts = alongPoints(s.a, s.b); alongList = pts;
    const stt = TPTrailPoi.status();
    if (!pts.length) return '<section><h3>지나가는 주요 지점</h3><p class="muted sm">' + (stt.state === 'loading' ? '주변 지명을 불러오는 중이에요…' : stt.state === 'error' ? '주변 지명을 불러오지 못했어요. 지도 위 🏷 버튼으로 다시 시도해 주세요.' : '이 구간에서 표시할 만한 지점을 찾지 못했어요.') + '</p></section>';
    const lo = R.cum[s.a];
    return '<section><h3>지나가는 주요 지점</h3><p class="sm st-sum">' + esc(routeSummary(s, st, pts)) + '</p><ul class="st-along">' + pts.map((p, i) => {
      const k = KIND[p.type] || ['•', ''];
      return '<li><button type="button" class="st-al" data-st="poi" data-i="' + i + '"><span class="st-al-i">' + k[0] + '</span><span class="st-al-n"><b>' + esc(p.name || k[1]) + '</b><small>' + k[1] + (p.ele != null ? ' · ' + mTxt(p.ele) + 'm' : '') + (p.ts ? ' · TrailSplits 추천' : '') + '</small></span><span class="st-al-k">' + kmTxt(p.km - lo) + 'km</span></button></li>';
    }).join('') + '</ul><p class="muted sm">출발점에서의 거리예요. OpenStreetMap과 저장된 TrailSplits 야영지 기준이고, 누르면 자세히·사진이 나와요.</p></section>';
  }
  function dayHTML(id) {
    const list = computed(), k = list.findIndex((s) => s.ev.id === id); if (k < 0) return null;
    const s = list[k], st = segStats(s.a, s.b), ed = canEdit(), p = R.pts[s.b];
    const prev = list[k - 1], next = list[k + 1];
    let h = head('<span class="dot" style="background:' + s.color + '"></span>' + s.n + '일차 · ' + fmtDay(s.ev.day), startNameOf(list, k) + ' → ' + (s.ev.place || nameAt(s.b)), s.color) + '<div class="panel-body"><section>';
    h += '<div class="gd-facts">' +
      '<div><small>거리</small><b>' + kmTxt(st.km) + ' km</b></div>' +
      '<div><small>예상 걷는 시간</small><b>' + hTxt(st.h) + '</b></div>' +
      (R.hasEle ? '<div><small>오르막 / 내리막</small><b>↑' + mTxt(st.up) + ' / ↓' + mTxt(st.down) + ' m</b></div><div><small>최고 고도</small><b>' + mTxt(st.max) + ' m</b></div>' : '') +
      '<div><small>위치 (출발점에서)</small><b>' + kmTxt(R.cum[s.a]) + ' → ' + kmTxt(R.cum[s.b]) + ' km</b></div>' +
      '<div><small>도착지 고도</small><b>' + (R.hasEle ? mTxt(R.e[s.b]) + ' m' : '-') + '</b></div>' +
      (R.hasEle ? '<div><small>가장 가파른 곳</small><b>' + (st.gmax > 0 ? '+' : '') + st.gmax.toFixed(0) + '%</b></div><div><small>급경사(20%↑) 구간</small><b>' + kmTxt(st.steep) + ' km</b></div>' : '') + '</div>';
    const sun = sunText(p[0], p[1], s.ev.day); if (sun) h += '<p class="sm">🌅 도착지 ' + esc(sun) + '</p>';
    h += profileSVG(s.a, s.b, [], null, { graded: true }) + legendHTML();
    h += '</section>' + alongHTML(s, st) + '<section>';
    const cs = campState(s.b);
    if (cs.lv !== 'end') {
      h += '<div class="st-rules">' + (cs.camp ? '<div class="st-rule ok">⛺ 알려진 야영지: ' + esc(cs.camp.name) + ' <button type="button" class="lnkbtn" data-st="campinfo" data-id="' + esc(id) + '">자세히·사진</button></div>' :
        '<div class="st-rule warn">⚠ 도착지 300m 안에 알려진 야영지가 없어요. 규정상 분산 야영은 되지만, 물·길에서 30m 떨어진 이미 쓰던 자리가 있는지 현장 확인이 필요해요.</div>') +
        cs.rules.map((r) => '<div class="st-rule ' + r.lv + '">' + (r.lv === 'no' ? '⛔ ' : r.lv === 'warn' ? '⚠ ' : 'ℹ ') + esc(r.t) + '</div>').join('') + '</div>';
    }
    if (s.ev.note) h += '<p class="sm">📝 ' + TPUtil.noteHTML(s.ev.note) + '</p>';
    h += '</section>';
    if (ed) {
      h += '<section><h3>도착지 바꾸기</h3><div class="st-actions"><button type="button" class="btn small primary" data-st="pick" data-id="' + esc(id) + '">📍 지도에서 고르기</button></div>' +
        '<p class="muted sm">지도의 ' + s.n + '번 표시를 경로를 따라 끌어도 돼요. 다음 날은 바뀐 도착지에서 출발하고, 그 뒤 날들의 도착지는 그대로예요.</p>' +
        '<div class="st-km">출발점에서 <input type="number" id="stKm" min="0" step="0.1" value="' + R.cum[s.b].toFixed(1) + '"> km <button type="button" class="btn small" data-st="km" data-id="' + esc(id) + '">적용</button></div></section>';
      h += '<section><div class="st-actions">' +
        '<button type="button" class="btn small" data-st="ins" data-id="' + esc(id) + '">＋ 다음에 하루 넣기</button>' +
        '<button type="button" class="btn small" data-st="rest" data-id="' + esc(id) + '">😴 다음에 쉬는 날</button>' +
        '<button type="button" class="btn small" data-st="memo" data-id="' + esc(id) + '">✏ 메모·시간</button>' +
        '<button type="button" class="btn small danger-outline" data-st="del" data-id="' + esc(id) + '">🗑 이 날 지우기</button></div></section>';
    }
    h += '<section class="st-nav">' + (prev ? '<button type="button" class="btn small" data-st="day" data-id="' + esc(prev.ev.id) + '">◀ ' + prev.n + '일차</button>' : '<span></span>') +
      '<button type="button" class="btn small" data-st="list">📅 전체 계획</button>' +
      (next ? '<button type="button" class="btn small" data-st="day" data-id="' + esc(next.ev.id) + '">' + next.n + '일차 ▶</button>' : '<span></span>') + '</section></div>';
    return h;
  }
  function openList() {
    if (!R) return;
    if (TPPanel.current()) TPPanel.close();
    current = 'list'; show(listHTML()); fillClimate();
  }
  function openDay(id, fly) {
    if (!R) return;
    const h = dayHTML(id); if (!h) { openList(); return; }
    if (TPPanel.current()) TPPanel.close();
    current = id; sel = id; show(h); draw();
    const s = computed().find((x) => x.ev.id === id), map = TPMap.leaflet();
    if (fly && s && map) map.fitBounds(L.latLngBounds(R.pts.slice(s.a, s.b + 1).map((p) => [p[0], p[1]])), { padding: [40, 40], maxZoom: 13 });
  }
  function rerenderPanel() {
    const panel = $('#panel');
    if (!current || panel.hidden || !$('#stPanel', panel)) { current = null; return; }
    const top = panel.scrollTop;
    if (current === 'list') { show(listHTML()); fillClimate(); }
    else { const h = dayHTML(current); if (h) show(h); else { current = 'list'; show(listHTML()); } }
    panel.scrollTop = top;
  }
  function renderBar() {
    const bar = $('#guideBar'); if (!bar) return;
    if (!R) { if (bar.dataset.st) { bar.hidden = true; bar.innerHTML = ''; delete bar.dataset.st; } return; }
    const n = stageEvents().length;
    bar.dataset.st = '1'; bar.hidden = false;
    const ps = window.TPTrailPoi ? TPTrailPoi.status() : { state: 'off', count: 0, camps: 0, namesOn: false };
    const campN = R.camps.length + ps.camps;
    const badge = (t, cls) => t ? '<span class="mi-b' + (cls ? ' ' + cls : '') + '">' + t + '</span>' : '';
    const nameBadge = ps.state === 'loading' ? badge('…') : ps.state === 'error' ? badge('!', 'err') : badge(ps.count > 999 ? Math.round(ps.count / 100) / 10 + 'k' : ps.count);
    const nameTitle = ps.state === 'loading' ? '지명 받는 중…' : ps.state === 'error' ? '지명 재시도 (' + (ps.error || '') + ')' : '지명 ' + ps.count + '곳 켜기/끄기';
    bar.innerHTML = '<button type="button" class="map-ico" data-stb="list" title="일자별 계획' + (n ? ' ' + n + '일' : '') + '">📅<span class="sr">계획 ' + (n ? n + '일' : '') + '</span>' + badge(n ? n + '일' : '') + '</button>' +
      '<button type="button" class="map-ico' + (ps.namesOn && ps.state === 'ready' ? ' on' : '') + '" data-stb="names" title="' + esc(nameTitle) + '">🏷<span class="sr">지명 ' + (ps.state === 'ready' ? ps.count : '') + '</span>' + nameBadge + '</button>' +
      '<button type="button" class="map-ico' + (campsOn ? ' on' : '') + '" data-stb="camps" title="야영지 ' + campN + '곳 켜기/끄기">⛺<span class="sr">야영지 ' + campN + '</span>' + badge(campN || '') + '</button>';
  }

  window.TPStages = {
    // TPGuide.set 이 부른다. info 가 null 이면 끈다
    onTrip(trip, info) {
      const key = info ? trip.id + ':' + info.pts.length + ':' + (trip.guide_route.enc || '').slice(-16) + ':' + JSON.stringify(trip.guide_points || []).length : '';
      if (key !== routeKey) {
        routeKey = key; sel = null; cancelPick();
        if (info) setRoute(info); else R = null;
        if (current && $('#stPanel')) { $('#panel').hidden = true; } current = null;
        if (window.TPTrailPoi) TPTrailPoi.setRoute(R, key, () => { renderBar(); rerenderPanel(); });
      }
      renderBar(); draw();
    },
    back,
    refresh() { if (!R) return; renderBar(); draw(); rerenderPanel(); },
    cancelPick,
    picking: () => !!pickFor,
    // 이 지점을 도착지로 정할 수 있는 날들 (앞날 도착과 다음 날 도착 사이)
    endOptionsAt(lat, lng) {
      if (!R || !canEdit()) return [];
      const list = computed(), i = nearestIdx(lat, lng, 1, R.pts.length - 1);
      return list.filter((s, k) => { const [lo, hi] = rangeOf(list, k); return i >= lo && i <= hi && i !== s.b; }).map((s) => ({ id: s.ev.id, n: s.n, i }));
    },
    setEndAt(id, i) { setEnd(id, i); openDay(id); },
    // fromDay(포함) 이후의 계획 날짜를 delta일 옮긴다. 여행 시작일을 바꾸거나, 일정 창에서 계획 하루의 날짜를 바꿨을 때
    // opts.noFit: 여행 기간은 이미 바꿨음(여행 시작일 변경)
    async shiftFrom(fromDay, delta, exceptId, opts) {
      if (!delta) return;
      const all = S.events.filter((e) => e.course_id === 'stage' && e.id !== exceptId);
      const list = all.filter((e) => e.day >= fromDay).sort((x, y) => (x.day < y.day ? -1 : 1));
      const whole = !all.some((e) => e.day < fromDay); // 첫날부터 전부 옮김 → 여행 기간도 같이 옮김
      if (!list.length && !whole) return;
      if (delta > 0) list.reverse();
      await commit((list.length ? '뒤 계획 ' + list.length + '일도 ' + Math.abs(delta) + '일 ' + (delta > 0 ? '뒤로' : '앞으로') + ' 옮겼어요' : '날짜를 옮겼어요'),
        () => runAll(list.map((e) => () => saveEv(Object.assign({}, e, { day: C.addDays(e.day, delta) })))),
        { noFit: opts && opts.noFit, shift: whole ? delta : 0 });
    },
    pickAt,
    openList
  };

  document.addEventListener('DOMContentLoaded', () => {
    const bar = $('#guideBar');
    if (bar) bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-stb]'); if (!b || !R) return;
      if (b.dataset.stb === 'list') openList();
      else if (b.dataset.stb === 'camps') { campsOn = !campsOn; b.classList.toggle('on', campsOn); if (window.TPTrailPoi) TPTrailPoi.toggleCamps(campsOn); draw(); }
      else if (b.dataset.stb === 'names' && window.TPTrailPoi) TPTrailPoi.toggleNames();
    });
  });
})();
