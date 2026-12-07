/* 화면과 무관한 순수 로직 (브라우저/노드 공용, tests/ 에서 테스트) */
(function (root) {
  'use strict';

  // ---------- 코스 색상: 인접한 코스는 서로 다른 색 ----------
  // 채도를 낮춘 차분한 톤(흰 글씨 대비 4.5:1 이상): 청록, 인디고, 라즈베리, 황토, 이끼, 하늘
  const PALETTE = ['#0f766e', '#4f46e5', '#be185d', '#b45309', '#4d7c0f', '#0369a1'];

  function mainNum(id) { return parseInt(id, 10); }

  function areAdjacent(a, b) {
    if (a.id === b.id) return false;
    const ma = mainNum(a.id), mb = mainNum(b.id);
    if (ma === mb) return true;
    const d = Math.abs(ma - mb);
    return d === 1 || d === 20; // 1~21코스는 섬을 한 바퀴 도는 고리 (21 ↔ 1)
  }

  function assignColors(courses, palette) {
    palette = palette || PALETTE;
    const sorted = courses.slice().sort((x, y) => (x.id < y.id ? -1 : 1));
    const colorOf = {};
    for (const c of sorted) {
      const used = new Set();
      for (const o of sorted) {
        if (colorOf[o.id] !== undefined && areAdjacent(c, o)) used.add(colorOf[o.id]);
      }
      let k = 0;
      while (used.has(k)) k++;
      colorOf[c.id] = k % palette.length;
    }
    const out = {};
    for (const id in colorOf) out[id] = palette[colorOf[id]];
    return out;
  }

  // ---------- 날짜/시간 (타임존 영향 없이 문자열로만 계산) ----------
  function pad2(n) { return String(n).padStart(2, '0'); }
  function toMin(hhmm) {
    if (!hhmm) return null;
    const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  }
  function fromMin(min) { return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60); }
  function normTime(t) { return t ? String(t).slice(0, 5) : null; }

  function parseISO(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return { y, m, d };
  }
  function toISO(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }
  function addDays(iso, n) {
    const { y, m, d } = parseISO(iso);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  function daysBetween(a, b) { const x = parseISO(a), y = parseISO(b); return Math.round((Date.UTC(y.y, y.m - 1, y.d) - Date.UTC(x.y, x.m - 1, x.d)) / 864e5); }
  function weekday(iso) { // 0=일
    const { y, m, d } = parseISO(iso);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }
  function dateRange(startISO, endISO) {
    const out = [];
    for (let d = startISO; d <= endISO; d = addDays(d, 1)) out.push(d);
    return out;
  }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  // 시작 시각 + 코스 최대 소요시간 → 기본 종료 시각 (예: 10:00 + 5h = 15:00)
  function defaultEnd(startHHMM, maxHours) {
    const s = toMin(startHHMM);
    if (s === null) return null;
    return fromMin(Math.min(s + Math.round(maxHours * 60), 23 * 60 + 59));
  }

  // ---------- 일정 ----------
  function eventCoversDay(ev, iso) {
    const last = ev.end_day || ev.day;
    return iso >= ev.day && iso <= last;
  }
  function compareEvents(a, b) {
    if (a.day !== b.day) return a.day < b.day ? -1 : 1;
    const sa = toMin(a.start_time), sb = toMin(b.start_time);
    if (sa === null && sb !== null) return -1;
    if (sa !== null && sb === null) return 1;
    if (sa !== sb) return sa - sb;
    return (a.title || '').localeCompare(b.title || '');
  }
  // 시간이 있는 일정끼리만 겹침 판단. 종료 시각이 없는 일정(항공편 등)은 60분으로 본다.
  function timedSpan(ev) {
    const s = toMin(ev.start_time);
    if (s === null) return null;
    const e = toMin(ev.end_time);
    return [s, e !== null && e > s ? e : s + 60];
  }
  function findOverlaps(candidate, events, ignoreId) {
    const c = timedSpan(candidate);
    if (!c) return [];
    return events.filter((ev) => {
      if (ev.id === ignoreId || ev.day !== candidate.day) return false;
      const o = timedSpan(ev);
      return o && c[0] < o[1] && o[0] < c[1];
    });
  }

  // ---------- GPX ----------
  function haversineKm(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function pathLengthKm(path) {
    let s = 0;
    for (let i = 1; i < path.length; i++) s += haversineKm(path[i - 1], path[i]);
    return s;
  }
  function parseGpx(text) {
    const pts = [];
    // 점 하나씩 잘라서 읽는다. 고도(<ele>)가 있으면 [위도, 경도, 고도m]로 함께 담는다.
    const chunks = String(text).split(/<(?:trkpt|rtept)\b/i);
    for (let i = 1; i < chunks.length; i++) {
      const ch = chunks[i];
      const gt = ch.indexOf('>');
      if (gt < 0) continue;
      const attrs = ch.slice(0, gt);
      const lat = /\blat\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs);
      const lon = /\blon\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs);
      if (!lat || !lon) continue;
      const la = parseFloat(lat[1]), lo = parseFloat(lon[1]);
      if (!(isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180)) continue;
      let ele = NaN;
      if (attrs.slice(-1) !== '/') {
        const body = ch.slice(gt + 1);
        const end = body.search(/<\/(?:trkpt|rtept)>/i);
        const em = /<ele>\s*([-\d.eE+]+)\s*<\/ele>/i.exec(end >= 0 ? body.slice(0, end) : body.slice(0, 400));
        if (em) ele = parseFloat(em[1]);
      }
      pts.push(isFinite(ele) ? [la, lo, ele] : [la, lo]);
    }
    return pts;
  }
  // 반복형 Douglas-Peucker (점이 많아도 재귀 깊이 문제 없음)
  function simplifyPath(points, tolMeters) {
    if (points.length <= 2) return points.slice();
    const lat0 = points[0][0] * Math.PI / 180;
    const kx = 111320 * Math.cos(lat0), ky = 110574;
    const P = points.map((p) => [p[1] * kx, p[0] * ky]);
    const keep = new Uint8Array(points.length);
    keep[0] = keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let maxD = 0, idx = -1;
      const ax = P[a][0], ay = P[a][1], bx = P[b][0], by = P[b][1];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      for (let i = a + 1; i < b; i++) {
        let d;
        if (len2 === 0) d = Math.hypot(P[i][0] - ax, P[i][1] - ay);
        else {
          let t = ((P[i][0] - ax) * dx + (P[i][1] - ay) * dy) / len2;
          t = Math.max(0, Math.min(1, t));
          d = Math.hypot(P[i][0] - (ax + t * dx), P[i][1] - (ay + t * dy));
        }
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > tolMeters && idx > 0) {
        keep[idx] = 1;
        stack.push([a, idx], [idx, b]);
      }
    }
    return points.filter((_, i) => keep[i]);
  }
  function compactPath(points, maxPoints) {
    let tol = 5, out = simplifyPath(points, tol);
    while (out.length > (maxPoints || 1500) && tol < 200) { tol *= 1.6; out = simplifyPath(points, tol); }
    return out.map((p) => {
      const q = [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
      if (p.length > 2 && isFinite(p[2])) q.push(Math.round(p[2]));
      return q;
    });
  }
  // 고도 프로필: 점의 80% 이상에 고도가 있어야 만든다. 누적 오르막/내리막은 3m 미만 흔들림을 무시.
  function elevationProfile(path) {
    if (!path || path.length < 5) return null;
    if (path.filter((p) => p.length > 2 && isFinite(p[2])).length < path.length * 0.8) return null;
    const d = [0], raw = [];
    let last = path.find((p) => p.length > 2 && isFinite(p[2]))[2];
    for (let i = 0; i < path.length; i++) {
      if (i > 0) d.push(d[i - 1] + haversineKm(path[i - 1], path[i]));
      if (path[i].length > 2 && isFinite(path[i][2])) last = path[i][2];
      raw.push(last);
    }
    const e = raw.map((_, i) => {
      let sum = 0, n = 0;
      for (let k = Math.max(0, i - 2); k <= Math.min(raw.length - 1, i + 2); k++) { sum += raw[k]; n++; }
      return sum / n;
    });
    let up = 0, down = 0, ref = e[0];
    for (let i = 1; i < e.length; i++) {
      const diff = e[i] - ref;
      if (Math.abs(diff) >= 3) { if (diff > 0) up += diff; else down -= diff; ref = e[i]; }
    }
    return { d, e, min: Math.min(...e), max: Math.max(...e), up, down, total: d[d.length - 1] };
  }
  // ---------- 장거리 경로 GPX (일자별 계획용) ----------
  // 트랙(여러 개면 파일 순서대로 이어 붙임) + 웨이포인트 + 출발·도착 이름 추측
  function parseRouteGpx(text) {
    text = String(text);
    const raw = parseGpx(text), pts = [];
    raw.forEach((p) => { if (!pts.length || haversineKm(pts[pts.length - 1], p) > 0.002) pts.push(p); });
    const wpts = [];
    const re = /<wpt\b([^>]*)>([\s\S]*?)<\/wpt>/gi; let m;
    const tag = (body, t) => { const x = new RegExp('<' + t + '>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</' + t + '>', 'i').exec(body); return x ? x[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim() : ''; };
    while ((m = re.exec(text))) {
      const la = /\blat\s*=\s*["']([-\d.eE+]+)["']/.exec(m[1]), lo = /\blon\s*=\s*["']([-\d.eE+]+)["']/.exec(m[1]);
      if (!la || !lo) continue;
      const name = tag(m[2], 'name'), sym = tag(m[2], 'sym'), type = tag(m[2], 'type');
      const isCamp = /camp|night|tent|야영|캠프|비박|bivouac|shelter|hut|lodge|albergue|refug/i.test(name + ' ' + sym + ' ' + type);
      wpts.push([Math.round(parseFloat(la[1]) * 1e5) / 1e5, Math.round(parseFloat(lo[1]) * 1e5) / 1e5, (name.replace(/^(night|day)\s*\d+\s*[:.\-]\s*/i, '') || sym || '지점').slice(0, 80), isCamp ? 'camp' : 'wpt']);
    }
    const names = []; const nr = /<(?:trk|rte|metadata)\b[^>]*>\s*(?:<[^>]+>\s*)*?<name>\s*(?:<!\[CDATA\[)?([^<\]]*)/gi;
    while ((m = nr.exec(text))) names.push(m[1].trim());
    return { pts, wpts, ...guessEnds(names) };
  }
  // "A to B", "A - B", "A → B", "A~B" 형태의 이름에서 출발·도착 이름을 찾는다
  function guessEnds(names) {
    const split = (n) => { const x = /^(?:.*?:\s*)?(.+?)\s+(?:to|→|->|–|-|~|에서)\s+(.+?)(?:,.*)?$/i.exec(n || ''); return x ? [x[1].trim(), x[2].trim()] : null; };
    const first = names.map(split).find(Boolean), last = names.map(split).filter(Boolean).pop();
    return { startName: first ? first[0] : '', endName: last ? last[1] : '' };
  }
  // 경로 → 구글 폴리라인 방식(위도·경도·고도) 문자열. 점이 많으면 허용 오차를 키워 maxPts 이하로
  function encodeRoute(points, maxPts) {
    // 원본 점을 그대로 보존 (정확한 경로). 6만 점을 넘을 때만 아주 작은 오차(1m~)부터 줄임
    const lim = maxPts || 60000;
    let tol = 0, sp = points;
    if (points.length > lim) { tol = 1; sp = simplifyPath(points, tol); while (sp.length > lim && tol < 200) { tol *= 1.5; sp = simplifyPath(points, tol); } }
    const enc = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let o = ''; while (v >= 0x20) { o += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return o + String.fromCharCode(v + 63); };
    let out = '', pa = 0, pb = 0, pc = 0, lastE = 0;
    sp.forEach((p) => {
      const a = Math.round(p[0] * 1e5), b = Math.round(p[1] * 1e5);
      const c = p.length > 2 && isFinite(p[2]) ? Math.round(p[2]) : lastE; lastE = c;
      out += enc(a - pa) + enc(b - pb) + enc(c - pc); pa = a; pb = b; pc = c;
    });
    return { enc: out, count: sp.length, tol, hasEle: points.filter((p) => p.length > 2 && isFinite(p[2])).length > points.length * 0.8 };
  }
  function decodeRoute(enc) {
    const out = []; let i = 0, a = 0, b = 0, c = 0;
    const next = () => { let r = 0, sh = 0, x; do { x = enc.charCodeAt(i++) - 63; r |= (x & 0x1f) << sh; sh += 5; } while (x >= 0x20); return (r & 1) ? ~(r >> 1) : (r >> 1); };
    while (i < enc.length) { a += next(); b += next(); c += next(); out.push([a / 1e5, b / 1e5, c]); }
    return out;
  }

  // ---------- 시간이 있는 GPX 기록 (사진 앨범용) ----------
  // [{lat, lon, ele, t(ms)}] — 시간이 없는 점은 건너뛴다
  function parseGpxTrack(text) {
    const out = [];
    const chunks = String(text).split(/<(?:trkpt|rtept)\b/i);
    for (let i = 1; i < chunks.length; i++) {
      const ch = chunks[i];
      const gt = ch.indexOf('>');
      if (gt < 0 || ch.slice(gt - 1, gt) === '/') continue;
      const attrs = ch.slice(0, gt);
      const lat = /\blat\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs), lon = /\blon\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs);
      if (!lat || !lon) continue;
      const end = ch.search(/<\/(?:trkpt|rtept)>/i);
      const body = end >= 0 ? ch.slice(gt + 1, end) : ch.slice(gt + 1, gt + 400);
      const tm = /<time>\s*([^<\s]+)\s*<\/time>/i.exec(body);
      const t = tm ? Date.parse(tm[1]) : NaN;
      const la = parseFloat(lat[1]), lo = parseFloat(lon[1]);
      if (!isFinite(t) || !(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) continue;
      const em = /<ele>\s*([-\d.eE+]+)\s*<\/ele>/i.exec(body);
      out.push({ lat: la, lon: lo, ele: em ? parseFloat(em[1]) : null, t });
    }
    out.sort((a, b) => a.t - b.t);
    return out;
  }
  // 파일 이름 속 촬영 시각: 20261122_141814 / 2026-11-22 14.18.14 등 → UTC ms (이름의 시각은 현지 시각이라 tzMin(분, 한국 540)을 뺀다)
  function nameTime(name, tzMin) {
    const m = /(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])[-_. T]?([01]\d|2[0-3])[-_.:]?([0-5]\d)[-_.:]?([0-5]\d)/.exec(String(name));
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - (tzMin == null ? 540 : tzMin) * 60000;
  }
  // 기록에서 시각 t(ms)의 위치. 기록 안이면 앞뒤 점을 이어 계산, 밖이면 가장 가까운 끝점(maxGapSec 이내만).
  // 반환: { lat, lon, ele, gapSec(기록 밖이면 끝점까지 초), inside, approx(앞뒤 점 간격이 2분 넘음) } 또는 null
  function locateOnTrack(track, t, maxGapSec) {
    if (!track || !track.length || !isFinite(t)) return null;
    maxGapSec = maxGapSec == null ? 600 : maxGapSec;
    const first = track[0], last = track[track.length - 1];
    if (t < first.t || t > last.t) {
      const e = t < first.t ? first : last, gap = Math.abs(t - e.t) / 1000;
      return gap <= maxGapSec ? { lat: e.lat, lon: e.lon, ele: e.ele, gapSec: gap, inside: false, approx: true } : null;
    }
    let lo = 0, hi = track.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (track[mid].t <= t) lo = mid; else hi = mid; }
    const a = track[lo], b = track[hi], span = b.t - a.t;
    const f = span > 0 ? (t - a.t) / span : 0;
    return {
      lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f,
      ele: a.ele != null && b.ele != null ? a.ele + (b.ele - a.ele) * f : (a.ele != null ? a.ele : b.ele),
      gapSec: 0, inside: true, approx: span > 120000
    };
  }
  // 기록 요약: 거리·시간·누적 오르막/내리막(3m 미만 흔들림 무시)·최고/최저 고도
  function trackStats(track) {
    if (!track || track.length < 2) return null;
    let dist = 0, moving = 0, up = 0, down = 0, ref = null, min = Infinity, max = -Infinity;
    for (let i = 0; i < track.length; i++) {
      const p = track[i];
      if (p.ele != null) {
        min = Math.min(min, p.ele); max = Math.max(max, p.ele);
        if (ref === null) ref = p.ele;
        else if (Math.abs(p.ele - ref) >= 3) { if (p.ele > ref) up += p.ele - ref; else down += ref - p.ele; ref = p.ele; }
      }
      if (i > 0) {
        const q = track[i - 1], d = haversineKm([q.lat, q.lon], [p.lat, p.lon]), dt = (p.t - q.t) / 1000;
        dist += d;
        if (dt > 0 && dt <= 120 && d * 1000 / dt > 0.3) moving += dt;
      }
    }
    const f = track[0], l = track[track.length - 1];
    return { km: dist, start: f.t, end: l.t, totalSec: (l.t - f.t) / 1000, movingSec: moving, up, down, min: min === Infinity ? null : min, max: max === -Infinity ? null : max };
  }
  // 웹 메르카토르 세계 좌표(0~1, y는 아래로): 타일 지도와 정확히 겹치게 그리기 위해 사용
  const mercX = (lon) => (lon + 180) / 360;
  const mercY = (lat) => { const sn = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI); };
  // 머문 곳 찾기: 한 점에서 radiusM 안에 minSec 이상 머물면 하나의 '머묾'. [{i0,i1,t0,t1,sec,lat,lon}]
  function findStays(track, radiusM, minSec) {
    radiusM = radiusM || 60; minSec = minSec || 300;
    const out = [], n = track ? track.length : 0;
    let i = 0;
    while (i < n - 1) {
      let j = i + 1;
      while (j < n && haversineKm([track[i].lat, track[i].lon], [track[j].lat, track[j].lon]) * 1000 <= radiusM) j++;
      const e = j - 1;
      if (e > i && track[e].t - track[i].t >= minSec * 1000) {
        let la = 0, lo = 0;
        for (let k = i; k <= e; k++) { la += track[k].lat; lo += track[k].lon; }
        out.push({ i0: i, i1: e, t0: track[i].t, t1: track[e].t, sec: (track[e].t - track[i].t) / 1000, lat: la / (e - i + 1), lon: lo / (e - i + 1) });
        i = j;
      } else i++;
    }
    // 바로 이어지는 머묾(조금씩 움직이며 쉰 경우)은 하나로 합친다
    const merged = [];
    out.forEach((st) => {
      const prev = merged[merged.length - 1];
      if (prev && st.t0 - prev.t1 <= 120000 && haversineKm([prev.lat, prev.lon], [st.lat, st.lon]) * 1000 <= 150) {
        const w1 = prev.i1 - prev.i0 + 1, w2 = st.i1 - st.i0 + 1;
        prev.lat = (prev.lat * w1 + st.lat * w2) / (w1 + w2); prev.lon = (prev.lon * w1 + st.lon * w2) / (w1 + w2);
        prev.i1 = st.i1; prev.t1 = st.t1; prev.sec = (prev.t1 - prev.t0) / 1000;
      } else merged.push(st);
    });
    return merged;
  }
  // 파일 이름에서 코스 번호 추측: "올레 10코스.gpx", "olle_03-A", "7-1코스" ...
  function guessCourseId(filename, validIds) {
    const name = String(filename).replace(/\.[^.]+$/, '');
    const m = /(\d{1,2})\s*[-_ ]?\s*([1-2]|[aAbB])?\s*(?:코스|course|$|[^0-9a-zA-Z])/i.exec(name);
    if (!m) return null;
    const num = pad2(parseInt(m[1], 10));
    const suf = m[2] ? (/[ab]/i.test(m[2]) ? m[2].toUpperCase() : m[2]) : '';
    const exact = suf ? num + '-' + suf : num;
    return validIds.includes(exact) ? exact : null;
  }

  // ---------- 근사 경로 (임시 대략선) ----------
  function approxPath(spec, anchors, hallasan) {
    hallasan = hallasan || [33.3617, 126.5330];
    if (spec.loop) {
      const { center, rLat, rLon } = spec.loop, out = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * 2 * Math.PI;
        out.push([center[0] + rLat * Math.sin(a), center[1] + rLon * Math.cos(a)]);
      }
      return out;
    }
    const pts = spec.pts.map((n) => anchors[n]);
    if (!spec.bow || pts.length !== 2) return pts;
    const [a, b] = pts;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let vx = hallasan[0] - mid[0], vy = hallasan[1] - mid[1];
    const n = Math.hypot(vx, vy) || 1;
    vx /= n; vy /= n;
    const ctrl = [mid[0] + vx * spec.bow * 2, mid[1] + vy * spec.bow * 2];
    const out = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0], u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1]]);
    }
    return out;
  }

  // ---------- 장소 검색어 만들기 ----------
  // 식당·구경거리 이름이 "제주해녀박물관 인근 식당"처럼 설명이면 그대로는 검색이 안 되므로,
  // 앞에서부터 후보를 만든다: 원래 이름 → 설명어(인근·식당가 등) 앞의 장소 → 단어를 하나씩 줄인 것 → 위치 설명(spot)
  const GENERIC = /(인근|일대|주변|근처|식당가|카페거리|먹거리|향토|로컬|오션뷰|브런치|해산물)/;
  function searchTerms(name, spot) {
    const out = [];
    const add = (t) => {
      t = (t || '').replace(/\s+/g, ' ').trim();
      if (t.length >= 2 && !out.includes(t)) out.push(t);
    };
    const base = String(name || '').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
    const p1 = base.split(/\s*\/\s*/)[0].split(/\s+등(?:\s|$)/)[0].trim();
    const m = GENERIC.exec(p1);
    if (!m) add(p1);
    else {
      const before = p1.slice(0, m.index).trim();
      add(before);
      add(before.split(/[·\s]/)[0]);
    }
    const toks = (m ? p1.slice(0, m.index).trim() : p1).split(/\s+/);
    for (let n = toks.length - 1; n >= 1; n--) add(toks.slice(0, n).join(' '));
    add(toks[0]);
    base.split(/\s*\/\s*/).slice(1).forEach((seg) => add(seg.split(/\s+등(?:\s|$)/)[0]));
    const sp = String(spot || '').replace(/^(시점|종점|중간|초반|후반)\s*/, '').replace(/\s*(인근|일대|경유지|구간)$/, '').trim();
    if (sp.length >= 3 && !/^(해안|시내|경유지)/.test(sp)) add(sp);
    return out;
  }

  const api = {
    parseRouteGpx, guessEnds, encodeRoute, decodeRoute,
    searchTerms, elevationProfile, mercX, mercY, findStays, parseGpxTrack, nameTime, locateOnTrack, trackStats,
    PALETTE, mainNum, areAdjacent, assignColors,
    pad2, toMin, fromMin, normTime, parseISO, toISO, addDays, daysBetween, weekday, dateRange, daysInMonth, defaultEnd,
    eventCoversDay, compareEvents, findOverlaps,
    haversineKm, pathLengthKm, parseGpx, simplifyPath, compactPath, guessCourseId, approxPath
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TPCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
