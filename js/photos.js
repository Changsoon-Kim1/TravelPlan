/* 일정 사진: 이 기기(브라우저 IndexedDB)에만 저장한다. 서버에는 올리지 않는다.
   다른 기기·공유 링크 사용자에게는 보이지 않고, 브라우저 데이터를 지우면 사라진다. */
(function () {
  'use strict';
  const DB = 'tp_photos', STORE = 'p', BIG = 1600, THUMB = 360;
  let dbp = null;
  const byEv = {};          // eventId → [{ id, url(썸네일) }]
  let loadedTrip = null;

  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => { const s = rq.result.createObjectStore(STORE, { keyPath: 'id' }); s.createIndex('trip', 'tripId'); s.createIndex('ev', 'eventId'); };
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode), s = t.objectStore(STORE); let out;
      Promise.resolve(fn(s, (v) => { out = v; })).catch(rej);
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  // 사진을 줄여서 JPEG로 (긴 변 max px)
  function shrink(file, max, q) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        cv.toBlob((b) => (b ? res(b) : rej(new Error('사진을 줄이지 못했어요'))), 'image/jpeg', q);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('이 사진 형식은 열 수 없어요')); };
      img.src = url;
    });
  }

  async function load(tripId) {
    Object.keys(byEv).forEach((k) => { byEv[k].forEach((p) => URL.revokeObjectURL(p.url)); delete byEv[k]; });
    loadedTrip = tripId;
    if (!tripId || !window.indexedDB) return;
    try {
      const rows = await tx('readonly', (s, set) => req(s.index('trip').getAll(tripId)).then(set));
      if (loadedTrip !== tripId) return;
      (rows || []).sort((a, b) => a.at - b.at).forEach((r) => { (byEv[r.eventId] = byEv[r.eventId] || []).push({ id: r.id, url: URL.createObjectURL(r.thumb) }); });
    } catch (e) { /* 사진 저장소를 못 열면 사진 없이 */ }
  }
  async function add(tripId, eventId, files) {
    let n = 0;
    for (const f of files) {
      if (!/^image\//.test(f.type || '') && !/\.(jpe?g|png|webp|gif|heic)$/i.test(f.name || '')) continue;
      const [big, thumb] = await Promise.all([shrink(f, BIG, 0.85), shrink(f, THUMB, 0.75)]);
      const id = 'ph_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const at = Date.now() + n;
      await tx('readwrite', (s) => req(s.put({ id, tripId, eventId, big, thumb, at, name: f.name || '' })));
      if (tripId === loadedTrip) (byEv[eventId] = byEv[eventId] || []).push({ id, url: URL.createObjectURL(thumb) });
      n++;
    }
    return n;
  }
  async function remove(id) {
    await tx('readwrite', (s) => req(s.delete(id)));
    Object.keys(byEv).forEach((k) => { byEv[k] = byEv[k].filter((p) => { if (p.id === id) { URL.revokeObjectURL(p.url); return false; } return true; }); });
  }
  async function removeEvent(eventId) {
    const ps = (byEv[eventId] || []).slice();
    for (const p of ps) await remove(p.id);
    try {
      const rest = await tx('readonly', (s, set) => req(s.index('ev').getAllKeys(eventId)).then(set));
      for (const k of rest || []) await remove(k);
    } catch (e) { /* 무시 */ }
  }
  async function big(id) { const r = await tx('readonly', (s, set) => req(s.get(id)).then(set)); return r ? r.big : null; }

  const of = (eventId) => byEv[eventId] || [];
  function stripHTML(eventId, cls) {
    const ps = of(eventId); if (!ps.length) return '';
    return '<div class="ph-strip ' + (cls || '') + '">' + ps.map((p) => '<button type="button" class="ph-th" data-ph="' + p.id + '" data-phev="' + eventId + '"><img src="' + p.url + '" alt="사진" loading="lazy"></button>').join('') + '</div>';
  }

  // 크게 보기 (좌우로 넘기기, 지우기)
  async function view(eventId, id, onChange) {
    const list = of(eventId); let i = Math.max(0, list.findIndex((p) => p.id === id));
    const ov = document.createElement('div'); ov.className = 'ph-view';
    ov.innerHTML = '<img alt="사진"><div class="ph-bar"><button type="button" data-v="prev">◀</button><span></span><button type="button" data-v="next">▶</button>' +
      '<button type="button" data-v="del">🗑 지우기</button><button type="button" data-v="close">✕ 닫기</button></div>';
    document.body.appendChild(ov);
    let cur = null;
    async function show() {
      const p = list[i]; if (!p) { close(); return; }
      ov.querySelector('span').textContent = (i + 1) + ' / ' + list.length;
      ov.querySelector('img').src = p.url;
      const b = await big(p.id); if (!b || list[i] !== p) return;
      if (cur) URL.revokeObjectURL(cur); cur = URL.createObjectURL(b); ov.querySelector('img').src = cur;
    }
    function close() { if (cur) URL.revokeObjectURL(cur); ov.remove(); window.TPPhotos._close = null; }
    window.TPPhotos._close = close;
    ov.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) { if (e.target === ov) close(); return; }
      const v = b.dataset.v;
      if (v === 'close') close();
      else if (v === 'prev') { i = (i - 1 + list.length) % list.length; show(); }
      else if (v === 'next') { i = (i + 1) % list.length; show(); }
      else if (v === 'del' && confirm('이 사진을 지울까요? (이 기기에서 지워지고 되돌릴 수 없어요)')) {
        await remove(list[i].id); list.splice(i, 1); if (i >= list.length) i = list.length - 1;
        if (onChange) onChange();
        if (!list.length) close(); else show();
      }
    });
    show();
  }

  window.TPPhotos = { load, add, remove, removeEvent, of, stripHTML, view, big, _close: null };
})();
