/* ==========================================================================
   탭 3 — 나눔
   위: 구역 현황표 (성경 장수 · 큐티 일수 · 가정예배) — ‹ › 로 주를 넘겨 봅니다
   아래: 묵상 작성 · 피드 (prayers.kind = 'meditation' 만, 고른 주의 글)
   --------------------------------------------------------------------------
   주일예배 출석(1부·2부·저녁)은 `출석` 탭이 맡습니다 — 이 표에서는 뺐습니다.
   기도제목은 `기도제목` 탭이 맡습니다 (같은 prayers 표의 kind = 'prayer').
   ========================================================================== */
(function (CQ) {
  'use strict';

  var st = {
    el: null,
    feed: null,
    offset: 0,           // 이번 주에서 몇 주 옮겼는지 (0 = 이번 주, -1 = 지난주, 1 = 다음 주)
    weekChecks: {},      // 주 시작일 → 그 주 daily_checks (지난주·다음 주를 넘겨 볼 때)
    loading: null,       // 지금 불러오는 중인 주
    seq: 0               // 빠르게 ‹ › 를 누를 때 늦게 온 응답을 버리려고
  };

  /* 가정예배 목표 — 한 주(주일~토)에 이만큼 드린 구역원을 '함께 걸어간 사람'으로 센다.
     요약은 (총 횟수)/(구역원×7) 이 아니라 '목표를 채운 인원 / 구역 총원' 으로 보여 준다. */
  var WORSHIP_GOAL = 3;

  function members() { return CQ.state.members; }
  function me() { return CQ.state.me; }
  function currentWeek() { return CQ.weekStartOf(CQ.today()); }
  // offset 으로 계산하므로 자정이 지나 주가 바뀌어도 '이번 주'를 보던 중이면 함께 따라간다
  function shownWeek() {
    return CQ.ymd(CQ.addDays(CQ.parseYmd(currentWeek()), st.offset * 7));
  }
  function isThisWeek(week) { return week === currentWeek(); }

  /* 고른 주의 체크 줄 — 이번 주는 앱이 계속 새로 받아 두는 CQ.state.checks 를 쓰고,
     지난주·다음 주는 그 주 범위를 따로 받아 둔 것을 쓴다. */
  function checksOfWeek(week) {
    if (isThisWeek(week)) return CQ.state.checks || [];
    return st.weekChecks[week] || [];
  }

  /* '이번 주' / '지난주' / '다음 주' / '지난 2주' / '11월 4주' */
  function weekName(week) {
    var diff = Math.round((CQ.parseYmd(currentWeek()) - CQ.parseYmd(week)) / (7 * 86400000));
    if (diff === 0) return '이번 주';
    if (diff === 1) return '지난주';
    if (diff === -1) return '다음 주';
    if (diff > 1 && diff <= 4) return '지난 ' + diff + '주';
    var d = CQ.parseYmd(week);
    return (d.getMonth() + 1) + '월 ' + Math.ceil(d.getDate() / 7) + '주';
  }

  /* ------------------------------------------------------------ 현황 집계 */
  // 표의 줄 순서는 '내 이름 고르기 → 순서 바꾸기'로 정한 구역원 순서(CQ.state.members)를
  // 그대로 따릅니다 — 장수 순으로 다시 줄 세우지 않습니다.
  function weekRows(week) {
    var rows = checksOfWeek(week);
    return members().map(function (m) {
      var mine = rows.filter(function (c) { return c.member_id === m.id; });
      var chapters = 0;
      var worship = 0;
      var qtDays = 0;
      mine.forEach(function (r) {
        // 가정예배 5장(read_mask 비트) + '오늘 따로 읽은 성경'(extra_chapters)을 함께 센다
        chapters += bitCount(r.read_mask || 0) + (Number(r.extra_chapters) || 0);
        if (r.worship_done) worship++;
        if (r.qt_done) qtDays++;
      });
      return {
        member: m,
        chapters: chapters,
        worship: worship,
        qtDays: qtDays,
        isMe: m.id === me()
      };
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
            '<div class="kicker">나눔</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">구역 현황</h2>' +
          '</div>' +
          '<button class="btn btn-sm" id="cmAddMember" type="button">＋ 구역원</button>' +
        '</div>' +
        // ‹ 이번 주 · 12/13 – 12/19 › — 주를 넘겨 지난주·다음 주 기록을 봅니다
        '<div class="week-nav">' +
          '<button class="wk-arrow" id="cmPrevWeek" type="button" aria-label="지난주 보기">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>' +
          '</button>' +
          '<span class="wk-label" id="cmWeekLabel">이번 주 · ' + CQ.esc(CQ.weekRangeLabel(currentWeek())) + '</span>' +
          '<button class="wk-arrow" id="cmNextWeek" type="button" aria-label="다음 주 보기">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>' +
          '</button>' +
          '<button class="btn btn-ghost btn-sm hidden" id="cmToday" type="button">오늘로</button>' +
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
        emptyText: '이 주에는 묵상이 아직 없어요',
        doneToast: '묵상을 올렸어요 🌿'
      }) +
      '<div class="card hidden" id="cmModeNote"></div>';

    container.querySelector('#cmAddMember').addEventListener('click', function () {
      if (CQ.openMemberSheet) CQ.openMemberSheet();
    });
    container.querySelector('#cmPrevWeek').addEventListener('click', function () { moveWeek(-1); });
    container.querySelector('#cmNextWeek').addEventListener('click', function () { moveWeek(1); });
    container.querySelector('#cmToday').addEventListener('click', function () { setOffset(0); });

    st.feed = CQ.Feed.mount(container, {
      id: 'cm',
      kind: 'meditation',
      emptyIcon: '🌱',
      emptyText: '이 주에는 묵상이 아직 없어요',
      doneToast: '묵상을 올렸어요 🌿',
      // 고른 주(일~토)에 쓴 묵상만 보여 준다
      days: function () { return CQ.weekDays(shownWeek()); },
      // 다른 주를 보다가 묵상을 올리면 그 글이 보이도록 이번 주로 돌아온다
      onPosted: function () {
        if (!isThisWeek(shownWeek())) {
          st.offset = 0;
          paint();
          CQ.toast('올린 묵상은 이번 주에 있어요');
        }
      }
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

  /* ----------------------------------------------------------- 주 넘기기 */
  function moveWeek(delta) { setOffset(st.offset + delta); }

  async function setOffset(offset) {
    st.offset = offset;
    var week = shownWeek();
    paint();                                  // 표·요일 줄·합계를 고른 주로 먼저 바꾼다
    if (isThisWeek(week) || st.weekChecks[week]) return;
    await loadWeek(week);
  }

  async function loadWeek(week) {
    var seq = ++st.seq;
    st.loading = week;
    paint();                                  // '불러오는 중' 표시
    try {
      var rows = await CQ.DB.checks(week, CQ.weekEndOf(week));
      if (seq !== st.seq) return;             // 그 사이 다른 주로 넘어갔으면 버린다
      st.weekChecks[week] = rows || [];
    } catch (err) {
      if (seq !== st.seq) return;
      st.weekChecks[week] = [];               // 빈 표라도 보여 주고 이유를 알린다
      CQ.toast(err && err.message ? err.message : '그 주 기록을 불러오지 못했어요');
    } finally {
      if (seq === st.seq) {
        st.loading = null;
        paint();
      }
    }
  }

  function paintWeek() {
    var week = shownWeek();
    var today = CQ.today();
    var name = weekName(week);
    var days = CQ.weekDays(week);

    st.el.querySelector('#cmWeekLabel').textContent = name + ' · ' + CQ.weekRangeLabel(week);
    st.el.querySelector('#cmToday').classList.toggle('hidden', isThisWeek(week));
    st.el.querySelector('#cmWeekStrip').innerHTML = days.map(function (d) {
      var wd = ['일', '월', '화', '수', '목', '금', '토'][CQ.parseYmd(d).getDay()];
      return '<div class="week-day' + (d === today ? ' today' : '') + '">' +
        '<span class="wd">' + wd + '</span>' +
        '<span class="wn">' + CQ.parseYmd(d).getDate() + '</span></div>';
    }).join('');

    if (st.loading === week && !st.weekChecks[week]) {
      st.el.querySelector('#cmTable').innerHTML =
        '<div class="empty"><span class="big">⏳</span>' + CQ.esc(name) + ' 기록을 불러오는 중…</div>';
      st.el.querySelector('#cmSummary').innerHTML = '';
      return;
    }

    var rows = weekRows(week);
    var html = '<table class="tbl"><thead><tr>' +
      '<th>구역원</th><th>성경</th><th>큐티</th><th>가정예배</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr' + (r.isMe ? ' class="me"' : '') + '>' +
        '<td><span class="who-cell">' + CQ.avatarHtml(r.member) +
        '<span class="nm">' + CQ.esc(r.member.name) + (r.isMe ? ' <span class="tiny faint">나</span>' : '') + '</span></span></td>' +
        '<td class="num-cell">' + r.chapters + '<small>장</small></td>' +
        '<td class="num-cell">' + r.qtDays + '<small>/7</small></td>' +
        '<td class="num-cell">' + r.worship + '<small>/7</small></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    if (!rows.length) {
      html = '<div class="empty"><span class="big">👥</span>아직 구역원이 없어요<br>오른쪽 위 <b>＋ 구역원</b>으로 추가해 주세요</div>';
    }
    st.el.querySelector('#cmTable').innerHTML = html;

    var totalCh = rows.reduce(function (s, r) { return s + r.chapters; }, 0);
    var totalQt = rows.reduce(function (s, r) { return s + r.qtDays; }, 0);
    // 가정예배는 '그 주 3회 이상 드린 구역원 수 / 구역 총원' 으로 센다
    var worshipMembers = rows.filter(function (r) { return r.worship >= WORSHIP_GOAL; }).length;
    var totalMembers = rows.length;
    st.el.querySelector('#cmSummary').innerHTML =
      '<span>' + CQ.esc(name) + ' 성경 <b>' + totalCh + '</b>장</span>' +
      '<span>큐티 <b>' + totalQt + '</b>일</span>' +
      '<span title="' + CQ.esc(name) + ' 가정예배를 ' + WORSHIP_GOAL + '회 이상 드린 구역원">가정예배 <b>' +
        worshipMembers + '</b>/' + totalMembers + '명</span>';
  }

  /* 다른 탭에서 돌아오거나 30초 새로고침이 돌 때 — 보던 주는 그대로 두고,
     이번 주를 보고 있으면 새로 받은 CQ.state.checks 로 다시 그린다. */
  CQ.panes = CQ.panes || {};
  CQ.panes.community = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); },
    reset: function () { st.offset = 0; st.weekChecks = {}; }
  };
})(window.CQ);
