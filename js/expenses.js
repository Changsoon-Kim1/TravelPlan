/* 여행 경비: 일정마다(또는 일정 없이) 지출·예상 비용을 적고 합계를 본다.
   서버 표 trip_expenses (공유 링크 사용자는 shared_expense_save/delete 로 고친다). */
(function () {
  'use strict';
  const { $, $$, esc, toast, openModal, closeModal, fmtDay } = TPUtil;
  const C = TPCore;

  const CATS = {
    food: ['🍽', '식사'], transport: ['🚕', '교통 (차량)'], flight: ['✈️', '교통 (비행기)'], stay: ['🏨', '숙소'],
    ticket: ['🎟', '입장·예약'], shopping: ['🛍', '쇼핑'], other: ['📌', '기타']
  };
  const CURS = ['KRW', 'USD', 'EUR', 'JPY', 'CNY', 'GBP', 'TWD', 'THB', 'VND', 'AUD', 'CAD'];
  const KIND_CAT = { flight: 'flight', train: 'transport', stay: 'stay', meal: 'food' };

  function fmt(amount, cur) {
    const n = Number(amount) || 0;
    if (cur === 'KRW') return Math.round(n).toLocaleString('ko-KR') + '원';
    try { return new Intl.NumberFormat('ko-KR', { style: 'currency', currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); }
    catch (e) { return cur + ' ' + n.toLocaleString('ko-KR'); }
  }
  // 통화별 합계 → "32,000원 + US$120"
  function fmtSums(sums) {
    const ks = Object.keys(sums).filter((k) => sums[k] > 0).sort((a, b) => (a === 'KRW' ? -1 : b === 'KRW' ? 1 : a.localeCompare(b)));
    return ks.length ? ks.map((k) => fmt(sums[k], k)).join(' + ') : '0원';
  }
  function add(sums, x) { sums[x.currency] = (sums[x.currency] || 0) + Number(x.amount || 0); return sums; }

  const st = () => window.S;
  const list = () => (st() && st().expenses) || [];
  const events = () => (st() && st().events) || [];
  // 연결된 일정이 지워졌으면 일정 없는 지출로 본다
  const evOf = (x) => (x.event_id ? events().find((e) => e.id === x.event_id) : null) || null;
  const dayOf = (x) => { const e = evOf(x); return x.day || (e && e.day) || null; };

  function defaultCur() {
    const t = st() && st().trip; if (!t) return 'KRW';
    try { const v = localStorage.getItem('tp_cur:' + t.id); if (v && /^[A-Z]{3}$/.test(v)) return v; } catch (e) { /* 없음 */ }
    const last = list().slice(-1)[0];
    return last ? last.currency : 'KRW';
  }

  // ---------- 함께 가는 사람·정산 ----------
  const members = () => { const m = st().trip && st().trip.members; return Array.isArray(m) ? m.filter((x) => typeof x === 'string' && x) : []; };
  function lastPayer() {
    const ms = members(); let v = null;
    try { v = localStorage.getItem('tp_payer:' + st().trip.id); } catch (e) { /* 없음 */ }
    return ms.indexOf(v) >= 0 ? v : ms[0] || null;
  }
  const shareOf = (x) => { const ms = members(); const sp = Array.isArray(x.split) ? x.split.filter((n) => ms.indexOf(n) >= 0) : []; return sp.length ? sp : ms; };
  // 통화별로: 사람마다 낸 돈·자기 몫·차액, 그리고 누가 누구에게 얼마
  function settle(items) {
    const ms = members(), out = {}, unknown = [];
    items.filter((x) => x.status !== 'plan').forEach((x) => {
      if (!x.paid_by || ms.indexOf(x.paid_by) < 0) { unknown.push(x); return; }
      const c = out[x.currency] = out[x.currency] || { paid: {}, owe: {} };
      const amt = Number(x.amount) || 0, sh = shareOf(x);
      c.paid[x.paid_by] = (c.paid[x.paid_by] || 0) + amt;
      sh.forEach((n) => { c.owe[n] = (c.owe[n] || 0) + amt / sh.length; });
    });
    Object.keys(out).forEach((cur) => {
      const c = out[cur], bal = ms.map((n) => ({ n, v: (c.paid[n] || 0) - (c.owe[n] || 0) }));
      const eps = cur === 'KRW' ? 0.5 : 0.005, cred = bal.filter((b) => b.v > eps).sort((a, b) => b.v - a.v), debt = bal.filter((b) => b.v < -eps).sort((a, b) => a.v - b.v);
      c.bal = bal; c.moves = [];
      let i = 0, j = 0;
      while (i < debt.length && j < cred.length) {
        const m = Math.min(-debt[i].v, cred[j].v);
        c.moves.push({ from: debt[i].n, to: cred[j].n, amt: m });
        debt[i].v += m; cred[j].v -= m;
        if (-debt[i].v <= eps) i++; if (cred[j].v <= eps) j++;
      }
    });
    return { cur: out, unknown };
  }
  function settleHTML(all) {
    const ms = members(); if (ms.length < 2) return '';
    const r = settle(all), curs = Object.keys(r.cur);
    let h = '<section class="xp-settle"><h3>👥 정산 <small class="muted">(실제 지출만)</small></h3>';
    if (!curs.length) h += '<p class="muted sm">아직 정산할 실제 지출이 없어요. 비용마다 "누가 냈나요"를 고르면 여기서 나눠 계산해요.</p>';
    curs.forEach((cur) => {
      const c = r.cur[cur];
      h += '<table class="xp-st-t"><tr><th></th><th>낸 돈</th><th>자기 몫</th><th>차액</th></tr>' + ms.map((n) => {
        const b = (c.paid[n] || 0) - (c.owe[n] || 0);
        return '<tr><td><b>' + esc(n) + '</b></td><td>' + esc(fmt(c.paid[n] || 0, cur)) + '</td><td>' + esc(fmt(c.owe[n] || 0, cur)) + '</td><td class="' + (b > 0.5 ? 'plus' : b < -0.5 ? 'minus' : '') + '">' + (b > 0 ? '+' : b < 0 ? '−' : '') + esc(fmt(Math.abs(b), cur)) + '</td></tr>';
      }).join('') + '</table>';
      h += c.moves.length ? '<p class="xp-move">' + c.moves.map((m) => '💸 <b>' + esc(m.from) + '</b> → <b>' + esc(m.to) + '</b> ' + esc(fmt(cur === 'KRW' ? Math.round(m.amt) : Math.round(m.amt * 100) / 100, cur))).join('<br>') + '</p>' : '<p class="xp-move">✅ 정산할 돈이 없어요</p>';
    });
    if (r.unknown.length) h += '<p class="muted sm">⚠ 누가 냈는지 안 고른 실제 지출 ' + r.unknown.length + '건(' + esc(fmtSums(totals(r.unknown).all)) + ')은 정산에서 빠졌어요.</p>';
    const plan = all.filter((x) => x.status === 'plan');
    if (plan.length) h += '<p class="muted sm">예상 비용 ' + esc(fmtSums(totals(plan).all)) + '은 정산에 넣지 않아요. 쓰고 나면 "실제 지출"로 바꿔 주세요.</p>';
    return h + '</section>';
  }
  function byPayerHTML(all) {
    const ms = members(); if (ms.length < 2) return '';
    return '<div class="xp-cat-sum xp-who-sum">' + ms.map((n) => '<span>👤 ' + esc(n) + ' <b>' + esc(fmtSums(totals(all.filter((x) => x.paid_by === n)).all)) + '</b></span>').join('') + '</div>';
  }
  async function editMembers() {
    const ms = members();
    const v = prompt('함께 가는 사람 이름을 쉼표로 적어 주세요 (예: 창순, 민수)\n이름을 바꾸면 순서대로 기존 비용의 "낸 사람"도 바뀌어요.', ms.join(', '));
    if (v == null) return;
    const nm = Array.from(new Set(v.split(/[,，]/).map((x) => x.trim().slice(0, 40)).filter(Boolean))).slice(0, 20);
    try {
      await TPData.updateTrip({ members: nm.length ? nm : null });
      S.trip = TPData.trip();
      // 같은 자리의 이름이 바뀌었으면 비용의 낸 사람·몫도 바꾼다
      const ren = {}; ms.forEach((o, i) => { if (nm[i] && nm[i] !== o && nm.indexOf(o) < 0) ren[o] = nm[i]; });
      if (Object.keys(ren).length) {
        for (const x of list()) {
          const np = ren[x.paid_by] || x.paid_by, ns = Array.isArray(x.split) ? x.split.map((n) => ren[n] || n) : x.split;
          if (np !== x.paid_by || JSON.stringify(ns) !== JSON.stringify(x.split)) {
            const sv = await TPData.saveExpense(Object.assign({}, x, { paid_by: np, split: ns }));
            Object.assign(x, sv);
          }
        }
      }
      App.afterEventsChanged(); toast('함께 가는 사람: ' + (nm.join(', ') || '없음'));
    } catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
    open();
  }

  // ---------- 계산 (달력·리포트에서 씀) ----------
  function forEvent(id) { return list().filter((x) => x.event_id === id); }
  function loose(iso) { return list().filter((x) => !evOf(x) && dayOf(x) === iso); }
  function onDay(iso) { return list().filter((x) => dayOf(x) === iso); }
  function totals(items) {
    const r = { paid: {}, plan: {}, all: {} };
    items.forEach((x) => { add(r[x.status === 'plan' ? 'plan' : 'paid'], x); add(r.all, x); });
    return r;
  }
  function badgeHTML(items) {
    if (!items.length) return '';
    const t = totals(items), planOnly = !Object.keys(t.paid).length;
    return '<span class="xp-badge' + (planOnly ? ' plan' : '') + '">💰 ' + esc(fmtSums(t.all)) + (planOnly ? ' (예상)' : '') + '</span>';
  }

  // ---------- 입력 창 ----------
  // o: { expense } 또는 { event } 또는 { day }; after: 저장·삭제 뒤 할 일
  function openEditor(o, after) {
    const x = o.expense || null, ev = x ? evOf(x) : (o.event || null);
    const canEdit = TPData.canEdit();
    const d = x || {
      title: ev ? ev.title : '', amount: '', currency: defaultCur(), status: 'plan',
      category: ev ? (KIND_CAT[ev.kind] || 'other') : 'other', day: ev ? ev.day : (o.day || (st().selectedDay || '')), note: ''
    };
    const evOpts = '<option value="">(일정과 연결 안 함)</option>' + events().map((e) =>
      '<option value="' + esc(e.id) + '"' + (ev && ev.id === e.id ? ' selected' : '') + '>' + esc(fmtDay(e.day) + ' ' + (e.start_time ? e.start_time + ' ' : '') + e.title).slice(0, 80) + '</option>').join('');
    const curs = CURS.indexOf(d.currency) < 0 ? CURS.concat([d.currency]) : CURS;
    const m = openModal('<h2>' + (x ? '비용 수정' : '비용 추가') + '</h2><form id="xpForm" novalidate>' +
      '<div class="seg xp-st"><button type="button" data-xst="plan" class="' + (d.status === 'plan' ? 'on' : '') + '">예상</button><button type="button" data-xst="paid" class="' + (d.status !== 'plan' ? 'on' : '') + '">실제 지출</button></div>' +
      '<label>내용<input id="xTitle" maxlength="200" value="' + esc(d.title) + '" placeholder="예: 택시, 저녁 식사, 숙박비"></label>' +
      '<div class="two"><label>금액<input id="xAmt" type="number" inputmode="decimal" min="0" step="any" value="' + esc(d.amount === '' ? '' : String(d.amount)) + '" placeholder="0"></label>' +
      '<label>통화<select id="xCur">' + curs.map((c) => '<option' + (c === d.currency ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></label></div>' +
      '<div class="xp-cats">' + Object.keys(CATS).map((k) => '<button type="button" data-xcat="' + k + '" class="' + (k === d.category ? 'on' : '') + '">' + CATS[k][0] + ' ' + CATS[k][1] + '</button>').join('') + '</div>' +
      (members().length >= 2 ? '<div class="lbl">누가 냈나요</div><div class="xp-cats xp-payer">' + members().map((n) => '<button type="button" data-xpay="' + esc(n) + '" class="' + (n === (x ? x.paid_by : lastPayer()) ? 'on' : '') + '">👤 ' + esc(n) + '</button>').join('') + '</div>' +
        '<div class="lbl">누구 몫인가요 <small class="muted">(나눠 낼 사람)</small></div><div class="xp-cats xp-split">' + members().map((n) => '<button type="button" data-xsp="' + esc(n) + '" class="' + (shareOf(d).indexOf(n) >= 0 ? 'on' : '') + '">' + esc(n) + '</button>').join('') + '</div>' : '') +
      '<label>일정 <small class="muted">(연결하면 그 일정 아래에 보여요)</small><select id="xEv">' + evOpts + '</select></label>' +
      '<label>날짜 <small class="muted">(일정 없이 적을 때. 비우면 "날짜 없음")</small><input type="date" id="xDay" value="' + esc(d.day || '') + '"></label>' +
      '<label>메모<textarea id="xNote" rows="2" maxlength="2000">' + esc(d.note || '') + '</textarea></label>' +
      '<p class="form-err" id="xErr" role="alert" hidden></p>' +
      '<div class="modal-actions">' + (x && canEdit ? '<button type="button" class="btn danger-outline" id="xDel">삭제</button>' : '') +
      '<button type="button" class="btn" id="xCancel">취소</button>' + (canEdit ? '<button type="submit" class="btn primary" id="xSave">저장</button>' : '') + '</div></form>');
    const f = (id) => $('#' + id, m);
    let status = d.status === 'plan' ? 'plan' : 'paid', cat = d.category in CATS ? d.category : 'other';
    $$('[data-xst]', m).forEach((b) => b.addEventListener('click', () => { status = b.dataset.xst; $$('[data-xst]', m).forEach((y) => y.classList.toggle('on', y === b)); }));
    $$('[data-xcat]', m).forEach((b) => b.addEventListener('click', () => { cat = b.dataset.xcat; $$('[data-xcat]', m).forEach((y) => y.classList.toggle('on', y === b)); }));
    let payer = x ? x.paid_by : lastPayer();
    $$('[data-xpay]', m).forEach((b) => b.addEventListener('click', () => { payer = b.dataset.xpay; $$('[data-xpay]', m).forEach((y) => y.classList.toggle('on', y.dataset.xpay === payer)); }));
    $$('[data-xsp]', m).forEach((b) => b.addEventListener('click', () => { b.classList.toggle('on'); }));
    f('xEv').addEventListener('change', () => {
      const e = events().find((y) => y.id === f('xEv').value); if (!e) return;
      f('xDay').value = e.day;
      if (!f('xTitle').value.trim()) f('xTitle').value = e.title;
    });
    f('xCancel').addEventListener('click', () => { closeModal(); if (after) after(); });
    const err = (t) => { f('xErr').textContent = t; f('xErr').hidden = !t; };
    if (!canEdit) { $$('input,select,textarea', m).forEach((i) => { i.disabled = true; }); return; }
    if (!x) setTimeout(() => f(d.title ? 'xAmt' : 'xTitle').focus(), 50);
    $('#xpForm', m).addEventListener('submit', async (e) => {
      e.preventDefault();
      const amt = Number(String(f('xAmt').value).replace(/,/g, ''));
      const item = {
        id: x ? x.id : null, event_id: f('xEv').value || null, day: f('xDay').value || null,
        title: f('xTitle').value.trim(), amount: amt, currency: f('xCur').value, status, category: cat, note: f('xNote').value.trim(),
        paid_by: members().length >= 2 ? payer : (x ? x.paid_by : null), split: x ? x.split : null
      };
      if (members().length >= 2) {
        const sp = $$('[data-xsp].on', m).map((b) => b.dataset.xsp);
        if (!sp.length) return err('누구 몫인지 한 사람 이상 골라 주세요.');
        item.split = sp.length === members().length ? null : sp;
      }
      if (!item.title) return err('내용을 입력해 주세요.');
      if (!isFinite(amt) || amt < 0 || f('xAmt').value === '') return err('금액을 숫자로 입력해 주세요.');
      err('');
      const btn = f('xSave'); btn.disabled = true; btn.textContent = '저장 중…';
      try {
        const saved = await TPData.saveExpense(item);
        const arr = list(), i = arr.findIndex((y) => y.id === saved.id);
        if (i >= 0) arr[i] = saved; else arr.push(saved);
        try { localStorage.setItem('tp_cur:' + st().trip.id, saved.currency); if (saved.paid_by) localStorage.setItem('tp_payer:' + st().trip.id, saved.paid_by); } catch (e2) { /* 무시 */ }
        closeModal(); App.afterEventsChanged();
        toast(x ? '비용을 고쳤어요' : '비용을 적었어요 (' + fmt(saved.amount, saved.currency) + ')');
        if (after) after();
      } catch (ex) { btn.disabled = false; btn.textContent = '저장'; err(ex.message || '저장하지 못했어요'); }
    });
    const del = f('xDel');
    if (del) del.addEventListener('click', async () => {
      if (!confirm('이 비용을 지울까요?')) return;
      try {
        await TPData.deleteExpense(x.id);
        const arr = list(), i = arr.findIndex((y) => y.id === x.id); if (i >= 0) arr.splice(i, 1);
        closeModal(); App.afterEventsChanged(); toast('비용을 지웠어요');
        if (after) after();
      } catch (ex) { err(ex.message || '지우지 못했어요'); }
    });
  }

  // ---------- 한 일정의 비용 ----------
  function openForEvent(id) {
    const ev = events().find((e) => e.id === id); if (!ev) return;
    const items = forEvent(id);
    if (!items.length && TPData.canEdit()) { openEditor({ event: ev }); return; }
    const again = () => openForEvent(id);
    const t = totals(items);
    const m = openModal('<h2>💰 ' + esc(ev.title) + '</h2><p class="muted sm">' + esc(fmtDay(ev.day)) + (ev.start_time ? ' ' + esc(ev.start_time) : '') + '</p>' +
      itemsHTML(items, false) + totalHTML(t) +
      '<div class="modal-actions">' + (TPData.canEdit() ? '<button type="button" class="btn primary" id="xAdd">＋ 비용 추가</button>' : '') + '<button type="button" class="btn" id="xClose">닫기</button></div>');
    bindItems(m, again);
    $('#xClose', m).addEventListener('click', closeModal);
    const a = $('#xAdd', m); if (a) a.addEventListener('click', () => openEditor({ event: ev }, again));
  }

  function itemsHTML(items, showEv) {
    return '<ul class="xp-list">' + items.map((x) => {
      const c = CATS[x.category] || CATS.other, e = showEv ? evOf(x) : null;
      const who = members().length >= 2 ? (x.paid_by ? '👤 ' + x.paid_by + ' 냄' + (Array.isArray(x.split) && x.split.length && x.split.length < members().length ? ' (' + x.split.join('·') + ' 몫)' : '') : '👤 낸 사람 미정') : '';
      const sub = [who, e ? '🗓 ' + e.title : '', (x.note || '').split('\n')[0].slice(0, 40)].filter(Boolean).join(' · ');
      return '<li><button type="button" data-xid="' + esc(x.id) + '"><span class="xp-i">' + c[0] + '</span><span class="xp-n"><b>' + esc(x.title) + '</b>' +
        (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
        '<span class="xp-a' + (x.status === 'plan' ? ' plan' : '') + '">' + esc(fmt(x.amount, x.currency)) + (x.status === 'plan' ? '<small>예상</small>' : '') + '</span></button></li>';
    }).join('') + '</ul>';
  }
  function totalHTML(t) {
    return '<div class="xp-tot"><div><small>실제 지출</small><b>' + esc(fmtSums(t.paid)) + '</b></div><div><small>예상</small><b>' + esc(fmtSums(t.plan)) + '</b></div><div><small>합계</small><b>' + esc(fmtSums(t.all)) + '</b></div></div>';
  }
  function bindItems(m, again) {
    $$('[data-xid]', m).forEach((b) => b.addEventListener('click', () => { const x = list().find((y) => y.id === b.dataset.xid); if (x) openEditor({ expense: x }, again); }));
  }

  // ---------- 전체 경비 ----------
  function open() {
    const trip = st().trip; if (!trip) return;
    const po = paidOnly();
    const all = list().filter((x) => !po || x.status !== 'plan');
    const t = totals(all);
    const byCat = {}; all.forEach((x) => { const k = x.category in CATS ? x.category : 'other'; byCat[k] = add(byCat[k] || {}, x); });
    const days = {}; all.forEach((x) => { const k = dayOf(x) || ''; (days[k] = days[k] || []).push(x); });
    const keys = Object.keys(days).sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
    let h = '<h2>💰 여행 경비 · ' + esc(trip.title) + '</h2>' +
      '<div class="xp-mem">👥 ' + (members().length ? members().map(esc).join(', ') : '<span class="muted">혼자 (함께 가는 사람을 넣으면 정산해 줘요)</span>') +
      (TPData.isOwner() ? ' <button type="button" class="btn small" id="xMem">사람 편집</button>' : '') + '</div>' + toggleHTML('xTg') +
      (po ? '<div class="xp-tot"><div style="grid-column:1/-1"><small>실제 지출</small><b>' + esc(fmtSums(t.paid)) + '</b></div></div>' : totalHTML(t));
    if (all.length) {
      h += settleHTML(all) + byPayerHTML(all);
      h += '<div class="xp-cat-sum">' + Object.keys(CATS).filter((k) => byCat[k]).map((k) => '<span>' + CATS[k][0] + ' ' + CATS[k][1] + ' <b>' + esc(fmtSums(byCat[k])) + '</b></span>').join('') + '</div>';
      keys.forEach((k) => {
        const items = days[k].sort((a, b) => { const ea = evOf(a), eb = evOf(b); return C.compareEvents(ea || { day: k, start_time: null, title: '' }, eb || { day: k, start_time: null, title: '' }); });
        h += '<section class="xp-day"><div class="xp-dh"><h3>' + (k ? esc(fmtDay(k)) + (k < trip.start_date || k > trip.end_date ? ' <small class="muted">(여행 기간 밖)</small>' : '') : '날짜 없음') + '</h3><span>' + esc(fmtSums(totals(items).all)) + '</span></div>' + itemsHTML(items, true) + '</section>';
      });
    } else if (po && list().length) h += '<p class="muted">아직 실제로 쓴 비용이 없어요. 「예상 포함」을 누르면 예상 비용도 보여요.</p>';
    else h += '<p class="muted">아직 적은 비용이 없어요. 일정의 💰 버튼이나 아래 버튼으로 예상 비용·실제 지출을 적어 보세요.</p>';
    h += '<p class="muted sm">통화가 다르면 따로 더해요. 예상은 아직 쓰지 않은 돈, 실제 지출은 이미 쓴 돈이에요.</p>' +
      '<div class="modal-actions">' + (TPData.canEdit() ? '<button type="button" class="btn primary" id="xAdd">＋ 비용 추가</button>' : '') + '<button type="button" class="btn" id="xClose">닫기</button></div>';
    const m = openModal(h, { wide: true });
    bindItems(m, open);
    $('#xClose', m).addEventListener('click', closeModal);
    const a = $('#xAdd', m); if (a) a.addEventListener('click', () => openEditor({ day: st().selectedDay || '' }, open));
    const mb = $('#xMem', m); if (mb) mb.addEventListener('click', editMembers);
    bindToggle(m, open);
  }

  // 실제 지출만 보기 (이 기기에 기억)
  function paidOnly() { try { return localStorage.getItem('tp_xp_paidonly') === '1'; } catch (e) { return false; } }
  function setPaidOnly(v) { try { localStorage.setItem('tp_xp_paidonly', v ? '1' : '0'); } catch (e) { /* 무시 */ } }
  function toggleHTML(id) {
    const po = paidOnly();
    return '<div class="seg xp-tg noprint" id="' + id + '"><button type="button" data-po="0" class="' + (po ? '' : 'on') + '">예상 포함</button><button type="button" data-po="1" class="' + (po ? 'on' : '') + '">실제 지출만</button></div>';
  }
  function bindToggle(root, again) {
    root.querySelectorAll('[data-po]').forEach((b) => b.addEventListener('click', () => { setPaidOnly(b.dataset.po === '1'); again(); }));
  }
  // ---------- 리포트 부록: 분류별 예상·실제 ----------
  function appendixHTML() {
    if (!list().length) return '';
    const po = paidOnly();
    const all = list().filter((x) => !po || x.status !== 'plan');
    const GROUPS = [['food', ['food']], ['transport', ['transport']], ['flight', ['flight']], ['stay', ['stay']], ['etc', ['ticket', 'shopping', 'other']]];
    const gname = (g) => g === 'etc' ? ['📌', '기타 (입장·쇼핑 등)'] : CATS[g];
    const cell = (items) => { const t = {}; items.forEach((x) => add(t, x)); return Object.keys(t).length ? esc(fmtSums(t)) : '–'; };
    const ord = (a, b) => (dayOf(a) || '9999').localeCompare(dayOf(b) || '9999') || String(a.title).localeCompare(String(b.title));
    const cols = (plan, paid, items) => po ? '<td><b>' + cell(paid) + '</b></td>' : '<td>' + cell(plan) + '</td><td>' + cell(paid) + '</td><td><b>' + cell(items) + '</b></td>';
    let sum = '', body = '';
    GROUPS.forEach(([g, cats]) => {
      const items = all.filter((x) => cats.indexOf(x.category in CATS ? x.category : 'other') >= 0).sort(ord);
      const plan = items.filter((x) => x.status === 'plan'), paid = items.filter((x) => x.status !== 'plan');
      const nm = gname(g);
      sum += '<tr><td>' + nm[0] + ' ' + esc(nm[1]) + '</td>' + cols(plan, paid, items) + '</tr>';
      if (!items.length) return;
      body += '<h3>' + nm[0] + ' ' + esc(nm[1]) + '</h3><table class="rp-xp"><thead><tr><th>날짜</th><th>내용</th>' + (po ? '<th>실제</th>' : '<th>예상</th><th>실제</th>') + '</tr></thead><tbody>' +
        items.map((x) => {
          const d = dayOf(x), who = members().length >= 2 && x.paid_by ? ' <small>(' + esc(x.paid_by) + ')</small>' : '';
          const amt = esc(fmt(x.amount, x.currency));
          return '<tr><td>' + (d ? esc(d.slice(5).replace('-', '/')) : '–') + '</td><td>' + esc(x.title) + who + '</td>' + (po ? '' : '<td>' + (x.status === 'plan' ? amt : '') + '</td>') + '<td>' + (x.status !== 'plan' ? amt : '') + '</td></tr>';
        }).join('') +
        '<tr class="sub"><td></td><td>소계</td>' + (po ? '<td>' + cell(paid) + '</td>' : '<td>' + cell(plan) + '</td><td>' + cell(paid) + '</td>') + '</tr></tbody></table>';
    });
    const plan = all.filter((x) => x.status === 'plan'), paid = all.filter((x) => x.status !== 'plan');
    let h = '<section class="rp-sec rp-appx" id="rpAppx"><h2>부록 · 여행 경비' + (po ? ' (실제 지출)' : '') + '</h2>' + toggleHTML('rpXpTg') +
      '<table class="rp-xp rp-xp-sum"><thead><tr><th>분류</th>' + (po ? '<th>실제</th>' : '<th>예상</th><th>실제</th><th>합계</th>') + '</tr></thead><tbody>' + sum +
      '<tr class="sub"><td>총계</td>' + cols(plan, paid, all) + '</tr></tbody></table>' + body;
    if (members().length >= 2) {
      const r = settle(all), mv = [];
      Object.keys(r.cur).forEach((cur) => r.cur[cur].moves.forEach((m) => mv.push(esc(m.from) + ' → ' + esc(m.to) + ' ' + esc(fmt(cur === 'KRW' ? Math.round(m.amt) : Math.round(m.amt * 100) / 100, cur)))));
      h += '<h3>👥 정산 (실제 지출 기준)</h3><p>' + (mv.length ? mv.join('<br>') : '정산할 돈이 없어요.') + '</p>';
    }
    return h + '<p class="rp-note">' + (po ? '실제로 쓴 돈만 보여요. 예상 금액은 빠졌어요.' : '예상은 아직 쓰지 않은 돈, 실제는 이미 쓴 돈이에요.') + ' 통화가 다르면 따로 더해요.</p></section>';
  }
  // 리포트 안 부록만 다시 그린다
  function bindAppendix() {
    const box = document.getElementById('rpAppx'); if (!box) return;
    bindToggle(box, () => { const b = document.getElementById('rpAppx'); if (!b) return; b.outerHTML = appendixHTML(); bindAppendix(); });
  }
  const catOfKind = (k) => KIND_CAT[k] || 'other';
  function rememberCur(c) { try { localStorage.setItem('tp_cur:' + st().trip.id, c); } catch (e) { /* 무시 */ } }
  window.TPExpenses = { appendixHTML, bindAppendix, paidOnly, members, lastPayer, settle, CURS, defaultCur, catOfKind, rememberCur, open, openEditor, openForEvent, forEvent, loose, onDay, totals, fmt, fmtSums, badgeHTML, itemsHTML, CATS };
})();
