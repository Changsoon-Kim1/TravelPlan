/* 예년 날씨: 일정 기간(월·일)의 지난 10년 기록 평균 (Open-Meteo 과거 기록 API, ERA5 재분석)
   경로의 대표 지점 몇 곳(낮은 곳·야영지 고도·가장 높은 곳)을 그 고도에 맞춰 보정해서 받는다.
   이 기기에만 90일 저장하고 서버에는 저장하지 않는다. */
(function () {
  'use strict';
  const TTL = 90 * 864e5, YEARS = 10;
  const mem = {};
  const md = (d) => d.slice(5); // 'MM-DD'
  function inWindow(d, a, b) { const m = md(d); return a <= b ? (m >= a && m <= b) : (m >= a || m <= b); }

  // spots: [{ name, lat, lng, ele }], from/to: 'YYYY-MM-DD'
  function keyOf(spots, from, to) { return 'tp_clim:' + md(from) + '_' + md(to) + ':' + spots.map((s) => s.lat.toFixed(2) + ',' + s.lng.toFixed(2) + ',' + (s.ele == null ? '' : Math.round(s.ele))).join(';'); }
  function cached(spots, from, to) {
    const k = keyOf(spots, from, to);
    if (mem[k]) return mem[k];
    try { const c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && Date.now() - c.t < TTL) { mem[k] = c.r; return c.r; } } catch (e) { /* 새로 받음 */ }
    return null;
  }
  function yearsRange(from, to) {
    // 기록이 다 나온 해까지(오늘 기준 10일 전) 거꾸로 10년
    const today = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
    const a = md(from), b = md(to), wrap = a > b;
    let last = Number(today.slice(0, 4));
    const endOf = (y) => (wrap ? y + 1 : y) + '-' + b;
    while (endOf(last) > today) last--;
    const first = last - YEARS + 1;
    return { first, last, start: first + '-' + a, end: endOf(last) };
  }
  function summarize(daily, a, b, nYears) {
    const t = daily.time || [], hi = daily.temperature_2m_max || [], lo = daily.temperature_2m_min || [], pr = daily.precipitation_sum || [], sn = daily.snowfall_sum || [];
    let n = 0, sHi = 0, sLo = 0, minLo = Infinity, maxHi = -Infinity, rain = 0, snow = 0, sumP = 0, frost = 0;
    for (let i = 0; i < t.length; i++) {
      if (!inWindow(t[i], a, b) || hi[i] == null || lo[i] == null) continue;
      n++; sHi += hi[i]; sLo += lo[i];
      if (lo[i] < minLo) minLo = lo[i]; if (hi[i] > maxHi) maxHi = hi[i];
      if (lo[i] < 0) frost++;
      if ((pr[i] || 0) >= 1) rain++;
      if ((sn[i] || 0) >= 1) snow++;
      sumP += pr[i] || 0;
    }
    if (!n) return null;
    const per = n / nYears; // 한 해 기준 일정 일수
    return { days: Math.round(per), hi: sHi / n, lo: sLo / n, minLo, maxHi, rainDays: rain / nYears, snowDays: snow / nYears, frostDays: frost / nYears, precip: sumP / nYears };
  }
  async function load(spots, from, to) {
    const c = cached(spots, from, to); if (c) return c;
    const y = yearsRange(from, to), a = md(from), b = md(to);
    const q = 'latitude=' + spots.map((s) => s.lat.toFixed(4)).join(',') + '&longitude=' + spots.map((s) => s.lng.toFixed(4)).join(',') +
      (spots.every((s) => s.ele != null) ? '&elevation=' + spots.map((s) => Math.round(s.ele)).join(',') : '') + '&start_date=' + y.start + '&end_date=' + y.end +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&timezone=auto';
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
    let j;
    try {
      const r = await fetch('https://archive-api.open-meteo.com/v1/archive?' + q, { signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      j = await r.json();
    } finally { clearTimeout(timer); }
    const arr = Array.isArray(j) ? j : [j];
    const res = { years: [y.first, y.last], spots: spots.map((s, i) => Object.assign({}, s, { st: arr[i] && arr[i].daily ? summarize(arr[i].daily, a, b, YEARS) : null })) };
    const k = keyOf(spots, from, to); mem[k] = res;
    try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), r: res })); } catch (e) { /* 저장 공간 부족 */ }
    return res;
  }
  window.TPClimate = { load, cached, summarize, yearsRange, inWindow };
})();
