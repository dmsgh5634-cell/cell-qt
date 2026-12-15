/* ==========================================================================
   탭 3 — 나눔
   위: 이번 주(주일~토) 구역 현황표 (성경 장수 · 큐티 일수 · 가정예배)
   아래: 묵상 작성 · 피드 (prayers.kind = 'meditation' 만)
   --------------------------------------------------------------------------
   주일예배 출석(1부·2부·저녁)은 `출석` 탭이 맡습니다 — 이 표에서는 뺐습니다.
   기도제목은 `기도제목` 탭이 맡습니다 (같은 prayers 표의 kind = 'prayer').
   ========================================================================== */
(function (CQ) {
  'use strict';

  var st = {
    el: null,
    feed: null
  };

  /* 가정예배 목표 — 이번 주(주일~토)에 이만큼 드린 구역원을 '함께 걸어간 사람'으로 센다.
     요약은 (총 횟수)/(구역원×7) 이 아니라 '목표를 채운 인원 / 구역 총원' 으로 보여 준다. */
  var WORSHIP_GOAL = 3;

  function members() { return CQ.state.members; }
  function me() { return CQ.state.me; }

  /* ------------------------------------------------------------ 현황 집계 */
  function weekRows() {
    var days = CQ.weekDays(CQ.state.weekStart);
    var today = CQ.today();
    return members().map(function (m) {
      var rows = CQ.state.checks.filter(function (c) { return c.member_id === m.id; });
      var chapters = 0;
      var worship = 0;
      var qtDays = 0;
      var todayRow = null;
      rows.forEach(function (r) {
        // 가정예배 5장(read_mask 비트) + '오늘 따로 읽은 성경'(extra_chapters)을 함께 센다
        chapters += bitCount(r.read_mask || 0) + (Number(r.extra_chapters) || 0);
        if (r.worship_done) worship++;
        if (r.qt_done) qtDays++;
        if (r.day === today) todayRow = r;
      });
      return {
        member: m,
        chapters: chapters,
        worship: worship,
        qtDays: qtDays,
        todayDone: Boolean(todayRow && todayRow.qt_done),
        isMe: m.id === me()
      };
    }).sort(function (a, b) {
      if (b.chapters !== a.chapters) return b.chapters - a.chapters;
      if (b.qtDays !== a.qtDays) return b.qtDays - a.qtDays;
      return String(a.member.name).localeCompare(String(b.member.name), 'ko');
    });
  }

  function bitCount(mask) {
    var n = 0;
    for (var i = 0; i < 5; i++) if ((mask >> i) & 1) n++;
    return n;
  }

  /* --------------------------------------------------------------- 그리기 */
  function render(container) {
    st.el = container;
    container.innerHTML =
      '<div class="card">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="kicker" id="cmWeekLabel">이번 주</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">구역 현황</h2>' +
          '</div>' +
          '<button class="btn btn-sm" id="cmAddMember" type="button">＋ 구역원</button>' +
        '</div>' +
        '<div class="week-strip" id="cmWeekStrip"></div>' +
        '<div id="cmTable"></div>' +
        '<div class="summary-bar" id="cmSummary"></div>' +
      '</div>' +
      CQ.Feed.html({
        id: 'cm',
        kicker: '나눔',
        title: '묵상',
        placeholder: '오늘 붙든 말씀 한 줄을 적어 주세요.',
        emptyIcon: '🌱',
        emptyText: '첫 묵상을 남겨 보세요',
        doneToast: '묵상을 올렸어요 🌿'
      }) +
      '<div class="card hidden" id="cmModeNote"></div>';

    container.querySelector('#cmAddMember').addEventListener('click', function () {
      if (CQ.openMemberSheet) CQ.openMemberSheet();
    });

    st.feed = CQ.Feed.mount(container, {
      id: 'cm',
      kind: 'meditation',
      emptyIcon: '🌱',
      emptyText: '첫 묵상을 남겨 보세요',
      doneToast: '묵상을 올렸어요 🌿'
    });

    paint();
  }

  function paint() {
    if (!st.el) return;
    paintWeek();
    if (st.feed) st.feed.paint();
    paintModeNote();
  }

  /* 데모 모드일 때만 맨 아래에 조용히 남기는 안내 (실서버에서는 나오지 않습니다) */
  function paintModeNote() {
    var host = st.el.querySelector('#cmModeNote');
    if (!host) return;
    if (CQ.DB.mode === 'supabase') { host.classList.add('hidden'); return; }
    host.classList.remove('hidden');
    host.innerHTML = '<div class="row" style="gap:8px;align-items:flex-start">' +
      '<span class="badge-demo" style="flex:none">데모 모드</span>' +
      '<span class="tiny muted">지금은 이 브라우저에만 저장돼요. ' +
      '<button class="btn btn-ghost btn-sm" id="cmReset" type="button" style="padding:0 4px;font-size:12px">처음 상태로</button>' +
      '</span></div>';
    var reset = host.querySelector('#cmReset');
    if (reset) {
      reset.addEventListener('click', async function () {
        var ok = await CQ.confirmSheet({
          title: '처음 상태로 되돌리기',
          message: '이 브라우저에 쌓인 데모 기록(구역원·체크·나눔)을 지우고 샘플로 다시 시작합니다.',
          okText: '되돌리기'
        });
        if (ok) CQ.DB.resetDemo();
      });
    }
  }

  function paintWeek() {
    var today = CQ.today();
    var days = CQ.weekDays(CQ.state.weekStart);
    st.el.querySelector('#cmWeekLabel').textContent =
      '이번 주 · ' + CQ.weekRangeLabel(CQ.state.weekStart);
    st.el.querySelector('#cmWeekStrip').innerHTML = days.map(function (d) {
      var wd = ['일', '월', '화', '수', '목', '금', '토'][CQ.parseYmd(d).getDay()];
      return '<div class="week-day' + (d === today ? ' today' : '') + '">' +
        '<span class="wd">' + wd + '</span>' +
        '<span class="wn">' + CQ.parseYmd(d).getDate() + '</span></div>';
    }).join('');

    var rows = weekRows();
    var html = '<table class="tbl"><thead><tr>' +
      '<th>구역원</th><th>성경</th><th>큐티</th><th>가정예배</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr' + (r.isMe ? ' class="me"' : '') + '>' +
        '<td><span class="who-cell">' + CQ.avatarHtml(r.member) +
        '<span class="nm">' + CQ.esc(r.member.name) + (r.isMe ? ' <span class="tiny faint">나</span>' : '') + '</span></span></td>' +
        '<td class="num-cell">' + r.chapters + '<small>장</small></td>' +
        '<td class="num-cell' + (r.todayDone ? ' on' : '') + '">' + r.qtDays + '<small>/7</small></td>' +
        '<td class="num-cell">' + r.worship + '<small>/7</small></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    if (!rows.length) {
      html = '<div class="empty"><span class="big">👥</span>아직 구역원이 없어요<br>오른쪽 위 <b>＋ 구역원</b>으로 추가해 주세요</div>';
    }
    var tableHost = st.el.querySelector('#cmTable');
    tableHost.innerHTML = html;

    var totalCh = rows.reduce(function (s, r) { return s + r.chapters; }, 0);
    var totalQt = rows.reduce(function (s, r) { return s + r.qtDays; }, 0);
    // 가정예배는 '이번 주 3회 이상 드린 구역원 수 / 구역 총원' 으로 센다
    var worshipMembers = rows.filter(function (r) { return r.worship >= WORSHIP_GOAL; }).length;
    var totalMembers = rows.length;
    st.el.querySelector('#cmSummary').innerHTML =
      '<span>이번 주 성경 <b>' + totalCh + '</b>장</span>' +
      '<span>큐티 <b>' + totalQt + '</b>일</span>' +
      '<span title="이번 주 가정예배를 ' + WORSHIP_GOAL + '회 이상 드린 구역원">가정예배 <b>' +
        worshipMembers + '</b>/' + totalMembers + '명</span>';
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.community = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); }
  };
})(window.CQ);
