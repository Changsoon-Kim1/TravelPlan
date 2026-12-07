/* 일반 여행에 "전체 경로 GPX" 올리기 (장거리 트레킹 일자별 계획용)
   GPX의 트랙을 파일 순서대로 이어 하나의 경로로 만들고, 줄여서(10m 오차) 여행(trips.guide_route)에 저장한다.
   웨이포인트는 후보 지점(guide_points)으로 저장한다: 이름에 camp·night·hut·야영 등이 있으면 야영지(⛺). 소유자만. */
(function () {
  'use strict';
  const { $, esc, toast, openModal, closeModal } = TPUtil;
  const C = TPCore;

  function open() {
    if (!TPData.isOwner() || !S.trip) return;
    const t = S.trip, has = !!(t.guide_route && t.guide_route.enc), nStage = S.events.filter((e) => e.course_id === 'stage').length;
    const m = openModal('<h2>🧭 전체 경로 GPX 올리기</h2>' +
      '<p class="muted">장거리 길 전체가 담긴 GPX 하나를 고르세요. 트랙이 여러 개면 파일에 적힌 순서대로 이어 붙여요. 올리면 지도에 경사 색으로 그리고 📅 일자별 계획을 쓸 수 있어요.</p>' +
      (has ? '<div class="warn-box">지금 경로(' + esc(t.guide_route.src || 'GPX') + ')를 바꿔요.' + (nStage ? ' 일자별 계획 ' + nStage + '일은 그대로 두고, 도착 지점을 새 경로에서 가장 가까운 곳으로 다시 맞춰요.' : '') + '</div>' : '') +
      '<input type="file" id="rgFile" accept=".gpx,application/gpx+xml,text/xml,application/xml">' +
      '<div id="rgInfo"></div><p class="form-err" id="rgErr" role="alert" hidden></p>' +
      '<div class="modal-actions">' + (has ? '<button class="btn danger-outline" id="rgDel" style="margin-right:auto">경로 지우기</button>' : '') +
      '<button class="btn" id="rgCancel">취소</button><button class="btn primary" id="rgSave" disabled>저장</button></div>');
    let parsed = null, fileName = '';
    const err = (msg) => { const e = $('#rgErr', m); e.textContent = msg || ''; e.hidden = !msg; };
    $('#rgCancel', m).addEventListener('click', closeModal);
    $('#rgFile', m).addEventListener('change', async (e) => {
      err(''); parsed = null; $('#rgSave', m).disabled = true; $('#rgInfo', m).innerHTML = '';
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (f.size > 40 * 1024 * 1024) { err('파일이 너무 커요 (40MB까지).'); return; }
      fileName = f.name.slice(0, 120);
      try {
        const r = C.parseRouteGpx(await f.text());
        if (r.pts.length < 2) { err('GPX에서 경로(트랙) 점을 찾지 못했어요.'); return; }
        parsed = r;
        const km = C.pathLengthKm(r.pts), camps = r.wpts.filter((w) => w[3] === 'camp').length;
        const ele = r.pts.filter((p) => p.length > 2).length > r.pts.length * 0.8;
        $('#rgInfo', m).innerHTML = '<div class="gd-facts" style="margin-top:12px"><div><small>거리</small><b>약 ' + Math.round(km).toLocaleString('ko-KR') + ' km</b></div>' +
          '<div><small>점</small><b>' + r.pts.length.toLocaleString('ko-KR') + '개</b></div><div><small>고도</small><b>' + (ele ? '있음' : '없음 (경사 색·고도 그래프 안 나옴)') + '</b></div>' +
          '<div><small>웨이포인트</small><b>' + r.wpts.length + '개' + (camps ? ' (야영지 ' + camps + ')' : '') + '</b></div></div>' +
          '<label class="st-f">출발 지점 이름 <input type="text" id="rgStart" maxlength="60" value="' + esc(r.startName) + '" placeholder="예: Happy Isles"></label>' +
          '<label class="st-f">도착 지점 이름 <input type="text" id="rgEnd" maxlength="60" value="' + esc(r.endName) + '" placeholder="예: Mount Whitney"></label>' +
          '<label class="st-chk"><input type="checkbox" id="rgRev"> 방향 뒤집기 (GPX와 반대 방향으로 걷기)</label>';
        $('#rgRev', m).addEventListener('change', () => { const a = $('#rgStart', m), b = $('#rgEnd', m), x = a.value; a.value = b.value; b.value = x; });
        $('#rgSave', m).disabled = false;
      } catch (ex) { err('GPX를 읽지 못했어요: ' + (ex.message || ex)); }
    });
    $('#rgSave', m).addEventListener('click', async () => {
      if (!parsed) return;
      const btn = $('#rgSave', m); btn.disabled = true; btn.textContent = '저장 중…';
      try {
        const pts = $('#rgRev', m).checked ? parsed.pts.slice().reverse() : parsed.pts;
        const r = C.encodeRoute(pts);
        const gr = { enc: r.enc, src: fileName, start: $('#rgStart', m).value.trim() || '출발점', end: $('#rgEnd', m).value.trim() || '도착점' };
        await TPData.updateTrip({ guide_route: gr, guide_points: parsed.wpts.length ? parsed.wpts.slice(0, 500) : null });
        closeModal();
        await App.switchTrip(S.trip.id);
        toast('경로를 저장했어요 (' + r.count.toLocaleString('ko-KR') + '점' + (r.count < pts.length ? ', 원본 ' + pts.length.toLocaleString('ko-KR') + '점에서 줄임' : ', 원본 그대로') + '). 📅 계획에서 날짜별로 나눠 보세요');
      } catch (ex) { btn.disabled = false; btn.textContent = '저장'; err(ex.message || '저장하지 못했어요'); }
    });
    if (has) $('#rgDel', m).addEventListener('click', async () => {
      if (!confirm('이 여행의 전체 경로를 지울까요?' + (nStage ? '\n일자별 계획 ' + nStage + '일은 일정으로 남아요.' : ''))) return;
      try { await TPData.updateTrip({ guide_route: null, guide_points: null }); closeModal(); await App.switchTrip(S.trip.id); toast('경로를 지웠어요'); }
      catch (ex) { err(ex.message || '지우지 못했어요'); }
    });
  }

  window.TPRouteGpx = { open };
})();
