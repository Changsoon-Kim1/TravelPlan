/* 야영 가능 여부 점검 (John Muir Trail)
   공식 규정 중 위치로 판단할 수 있는 것만 넣었다. 나머지(물·길에서 30m, 이미 쓰던 자리 등)는 현장에서 지킬 규칙이라 안내만 한다.
   출처: 요세미티 국립공원 Wilderness Regulations, 인요 국유림 JMT Minimum Impact Regulations, 세쿼이아·킹스캐니언 Minimum Impact Restrictions */
(function () {
  'use strict';
  const C = TPCore;
  const MI = 1.609;
  const SRC = {
    yose: ['요세미티 국립공원 규정', 'https://www.nps.gov/yose/planyourvisit/wildregs.htm'],
    jmt: ['JMT 야영 규정 (미국 산림청)', 'https://www.fs.usda.gov/media/123041'],
    seki: ['세쿼이아·킹스캐니언 규정', 'https://www.nps.gov/seki/planyourvisit/minimum-impact-restrictions.htm']
  };
  // 이 규칙이 맞는 길인지: 경로 출발·도착 이름으로 판단
  const isJMT = (R) => /happy isles/i.test(R.startName) && /whitney/i.test(R.endName);

  function nearestIdx(R, lat, lng) {
    let best = 0, bd = Infinity; const k = Math.cos(lat * Math.PI / 180);
    for (let i = 0; i < R.pts.length; i++) { const p = R.pts[i], dx = (p[1] - lng) * k, dy = p[0] - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    return best;
  }
  const camp = (R, re) => R.camps.find((c) => re.test(c[2]));
  const poi = (re, type) => (window.TPTrailPoi ? TPTrailPoi.find(re, type) : null);
  const near = (pt, p, km) => p && C.haversineKm([p[0], p[1]], pt) <= km;

  // 경로의 i번째 점에서 야영할 때 해당하는 규정 목록 [{lv: 'no'|'warn'|'info', t, src}]
  function check(R, i) {
    if (!R || !isJMT(R)) return [];
    const out = [], pt = R.pts[i], km = R.cum[i];
    // 1) 요세미티 밸리 ~ Half Dome 갈림길: Little Yosemite Valley 야영장에서만
    if (km < 9.6) {
      const lyv = poi(/little yosemite/i, 'camp');
      if (near(pt, lyv, 0.6)) out.push({ lv: 'info', t: 'Little Yosemite Valley 야영장: 이 구간에서 유일하게 야영할 수 있는 곳이에요', src: SRC.yose });
      else out.push({ lv: 'no', t: '요세미티 밸리 ~ Half Dome 갈림길(약 9.6km) 사이는 Little Yosemite Valley 야영장 말고는 야영 금지', src: SRC.yose });
    }
    // 2) 투올러미 메도 앞뒤 4마일: 백패커 야영장(연속 장거리 허가 1박)만
    const tm = camp(R, /^tuolumne meadows/i);
    if (tm) {
      const a = nearestIdx(R, tm[0], tm[1]);
      if (Math.abs(R.cum[a] - km) < 4 * MI) {
        if (C.haversineKm([tm[0], tm[1]], pt) <= 0.6) out.push({ lv: 'info', t: '투올러미 메도 백패커 야영장: 연속 장거리 허가로 1박 가능 (야영장이 닫혀 있으면 4마일 밖에서 야영)', src: SRC.yose });
        else out.push({ lv: 'no', t: '투올러미 메도에서 길 따라 4마일(6.4km) 안은 야영 금지', src: SRC.yose });
      }
    }
    // 3) 호수별 제한 (OpenStreetMap 호수 위치 기준이라 대략적: 현장 표지 확인)
    [[/^thousand island lake$/i, 1.5, 'warn', 'Thousand Island Lake 출구에서 1/4마일(400m) 안은 야영 금지', SRC.jmt],
      [/^garnet lake$/i, 1.2, 'warn', 'Garnet Lake 출구에서 1/4마일(400m) 안은 야영 금지', SRC.jmt],
      [/^shadow lake$/i, 0.8, 'no', 'Shadow Lake: 호숫가, Shadow Creek과 길 사이 야영 금지', SRC.jmt],
      [/^timberline lake$/i, 0.8, 'no', 'Timberline Lake: 야영 금지', SRC.seki],
      [/^guitar lake$/i, 1.0, 'info', 'Guitar Lake: 2박까지. 여기서부터 휘트니 포털까지는 배설물을 봉투에 담아 가져가야 해요', SRC.seki]
    ].forEach(([re, d, lv, t, src]) => { if (near(pt, poi(re, 'lake'), d)) out.push({ lv, t, src }); });
    const cr = camp(R, /^crabtree/i);
    if (cr && C.haversineKm([cr[0], cr[1]], pt) <= 1.5) out.push({ lv: 'info', t: 'Crabtree Meadow·Whitney Creek 일대: 2박까지', src: SRC.seki });
    // 4) Woods Creek ~ Vidette Meadow: 2박까지
    const wc = camp(R, /^woods creek/i), vm = camp(R, /^vidette/i);
    if (wc && vm) { const a = R.cum[nearestIdx(R, wc[0], wc[1])], b = R.cum[nearestIdx(R, vm[0], vm[1])]; if (km >= a - 0.3 && km <= b + 0.3) out.push({ lv: 'info', t: 'Woods Creek 건넘 ~ Vidette Meadow 구간: 같은 곳 2박까지', src: SRC.seki }); }
    return out;
  }
  const allowed = (R, i) => !check(R, i).some((r) => r.lv === 'no');

  window.TPCampRules = {
    check, allowed, isJMT, SRC,
    // 경로 어디서나 지켜야 하는 일반 규칙 (안내용)
    general: ['이미 쓰던 자리(맨땅·모래·바위)에 야영, 새 자리를 만들지 않기', '물과 길에서 30m(100ft) 이상 떨어지기', '초원·풀 위에는 야영하지 않기', '곰통(bear canister) 필수']
  };
})();
