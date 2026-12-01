/* 이 기기 저장본 (IndexedDB) — Supabase가 느리거나 응답이 없어도 바로 보이게
   * 여행·일정·장소(계획 데이터): 앱을 열면 저장본을 바로 보여 주고, 매번 뒤에서 서버와 비교한다(그 뒤로 60초마다 확인).
     계획은 아내와 같이 고치고 미래 일정이라 바뀔 수 있으므로 GPX Tracker(하루 1번)보다 짧게 잡았다.
       - 서버 응답이 없을 때 저장본으로 보여 주되, PLAN_WARN_MS(3일) 넘은 저장본은 "최신이 아닐 수 있음" 경고
       - PLAN_MAX_MS(14일) 넘은 저장본은 쓰지 않고 지운다
   * 코스 경로(GPX, 무거움): 만료 없음. 서버의 수정 시각(updated_at)이 바뀐 코스만 다시 받는다.
   * 로그아웃하거나 공유 링크가 무효가 되면 그 사람의 저장본을 지운다. 원본은 항상 서버에 있다. */
(function () {
  'use strict';
  const DB = 'tp_cache', STORE = 'kv';
  const PLAN_WARN_MS = 3 * 24 * 3600 * 1000;
  const PLAN_MAX_MS = 14 * 24 * 3600 * 1000;
  let dbP = null;
  function db() {
    if (!dbP) dbP = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('no idb')); return; }
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => { dbP = null; rej(rq.error); };
    });
    return dbP;
  }
  const req = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  async function get(k) { try { const d = await db(); return await req(d.transaction(STORE).objectStore(STORE).get(k)); } catch (e) { return undefined; } }
  async function set(k, v) { try { const d = await db(); await req(d.transaction(STORE, 'readwrite').objectStore(STORE).put(v, k)); } catch (e) { /* 저장본 없이도 동작 */ } }
  async function del(k) { try { const d = await db(); await req(d.transaction(STORE, 'readwrite').objectStore(STORE).delete(k)); } catch (e) { /* noop */ } }
  async function keys() { try { const d = await db(); return await req(d.transaction(STORE).objectStore(STORE).getAllKeys()); } catch (e) { return []; } }

  window.TPCache = {
    PLAN_WARN_MS, PLAN_MAX_MS, get, set, del,
    async clearScope(scope) { if (!scope) return; (await keys()).forEach((k) => { if (String(k).indexOf(scope + '|') === 0) del(k); }); },
    // 계획 데이터 저장본: 너무 오래된 것은 버린다
    async getPlan(scope, tripId) {
      const v = await get(scope + '|trip:' + (tripId || '_'));
      if (!v) return null;
      if (Date.now() - v.savedAt > PLAN_MAX_MS) { del(scope + '|trip:' + (tripId || '_')); return null; }
      return v;
    },
    setPlan(scope, tripId, v) { return set(scope + '|trip:' + (tripId || '_'), Object.assign({}, v, { savedAt: Date.now() })); },
    getRoutes(scope) { return get(scope + '|routes'); },
    setRoutes(scope, v) { return set(scope + '|routes', v); }
  };
})();
