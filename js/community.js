/* ==========================================================================
   탭 3 — 구역 현황 & 나눔
   왼쪽: 이번 주(주일~토) 현황표   ·   아래: 묵상/기도제목 피드
   ========================================================================== */
(function (CQ) {
  'use strict';

  var KINDS = {
    meditation: { label: '묵상', cls: 'chip gold' },
    prayer: { label: '기도제목', cls: 'chip terra' }
  };

  var st = {
    el: null,
    kind: 'meditation',
    draft: '',
    busy: false
  };

  function members() { return CQ.state.members; }
  function me() { return CQ.state.me; }
  function nameOf(id) {
    var m = members().find(function (x) { return x.id === id; });
    return m ? m.name : '(알 수 없음)';
  }
  function memberOf(id) {
    return members().find(function (x) { return x.id === id; }) || { id: id, name: '(알 수 없음)' };
  }

  /* ------------------------------------------------------------ 현황 집계 */
  function sundayMaskOf(rows) {
    var row = rows.find(function (r) { return r.day === CQ.state.weekStart; });
    return row ? (Number(row.sunday_mask) || 0) & 7 : 0;
  }
  /* 이번 주 주일예배 배지 — 참석한 예배만 채워 보이고, 없으면 '–' */
  function sundayBadges(mask) {
    var labels = [];
    if (mask & 1) labels.push('1부');
    if (mask & 2) labels.push('2부');
    if (mask & 4) labels.push('저녁');
    var title = '이번 주 주일예배 ' + (labels.length ? labels.join(' · ') : '기록 없음');
    if (!labels.length) {
      return '<span class="sd-badges" title="' + CQ.esc(title) + '">' +
        '<span class="sd-badge none">–</span></span>';
    }
    return '<span class="sd-badges" title="' + CQ.esc(title) + '">' +
      labels.map(function (t) { return '<span class="sd-badge">' + t + '</span>'; }).join('') +
      '</span>';
  }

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
      var sunday = sundayMaskOf(rows);
      return {
        member: m,
        chapters: chapters,
        worship: worship,
        qtDays: qtDays,
        sunday: sunday,
        todayDone: Boolean(todayRow && todayRow.qt_done),
        isMe: m.id === me(),
        days: days.map(function (d) {
          var row = rows.find(function (r) { return r.day === d; });
          return row && (row.qt_done || (row.read_mask || 0) || Number(row.extra_chapters) ||
            Number(row.sunday_mask) || row.worship_done) ? row : null;
        })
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
      '<div class="card">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="kicker plain">나눔</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">묵상 & 기도제목</h2>' +
          '</div>' +
          '<span class="tiny faint" id="cmFeedCount"></span>' +
        '</div>' +
        '<div class="composer">' +
          '<div class="row" style="margin-bottom:8px">' +
            '<div class="seg" id="cmKind">' +
              '<button type="button" data-k="meditation" class="on">묵상</button>' +
              '<button type="button" data-k="prayer">기도제목</button>' +
            '</div>' +
            '<span class="tiny faint">한 줄이면 충분해요</span>' +
          '</div>' +
          '<textarea id="cmText" maxlength="400" placeholder="오늘 붙든 말씀 한 줄, 혹은 함께 기도할 제목을 적어 주세요."></textarea>' +
          '<div class="composer-foot">' +
            '<span class="tiny faint" id="cmCount">0/400</span>' +
            '<button class="btn btn-primary btn-sm" id="cmSend" type="button">올리기</button>' +
          '</div>' +
        '</div>' +
        '<div id="cmFeed"></div>' +
      '</div>' +
      '<div class="card" id="cmModeNote"></div>';

    container.querySelector('#cmAddMember').addEventListener('click', function () {
      if (CQ.openMemberSheet) CQ.openMemberSheet();
    });

    var ta = container.querySelector('#cmText');
    ta.addEventListener('input', function () {
      st.draft = ta.value;
      container.querySelector('#cmCount').textContent = ta.value.length + '/400';
    });

    container.querySelector('#cmKind').addEventListener('click', function (event) {
      var btn = event.target.closest('button[data-k]');
      if (!btn) return;
      setKind(btn.dataset.k);
    });

    container.querySelector('#cmSend').addEventListener('click', send);

    paint();
  }

  function setKind(kind) {
    st.kind = kind;
    if (!st.el) return;
    st.el.querySelectorAll('#cmKind button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.k === kind);
    });
  }

  function paint() {
    if (!st.el) return;
    paintWeek();
    paintFeed();
    paintModeNote();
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
      '<th>구역원</th><th>성경</th><th>가정예배</th><th>오늘 큐티</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr' + (r.isMe ? ' class="me"' : '') + '>' +
        '<td><span class="who-cell">' + CQ.avatarHtml(r.member) +
        '<span class="nm">' + CQ.esc(r.member.name) + (r.isMe ? ' <span class="tiny faint">나</span>' : '') + '</span></span>' +
        sundayBadges(r.sunday) + '</td>' +
        '<td class="num-cell">' + r.chapters + '<small>장</small></td>' +
        '<td class="num-cell">' + r.worship + '<small>/7</small></td>' +
        '<td>' + (r.todayDone ? '<span class="chip on" style="padding:2px 7px">✓</span>' : '<span class="faint tiny">–</span>') + '</td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    if (!rows.length) {
      html = '<div class="empty"><span class="big">👥</span>아직 구역원이 없어요<br>오른쪽 위 <b>＋ 구역원</b>으로 추가해 주세요</div>';
    }
    var tableHost = st.el.querySelector('#cmTable');
    tableHost.innerHTML = html;
    tableHost.querySelectorAll('.who-cell').forEach(function (cell) {
      // (지금은 이름만 보여 줍니다)
      cell.setAttribute('title', cell.textContent.trim());
    });

    var totalCh = rows.reduce(function (s, r) { return s + r.chapters; }, 0);
    var totalWorship = rows.reduce(function (s, r) { return s + r.worship; }, 0);
    var qtToday = rows.filter(function (r) { return r.todayDone; }).length;
    var sundayCounts = [1, 2, 4].map(function (bit) {
      return rows.filter(function (r) { return r.sunday & bit; }).length;
    });
    st.el.querySelector('#cmSummary').innerHTML =
      '<span>이번 주 성경 <b>' + totalCh + '</b>장</span>' +
      '<span>가정예배 <b>' + totalWorship + '</b>/' + (rows.length * 7) + '</span>' +
      '<span>오늘 큐티 <b>' + qtToday + '</b>/' + rows.length + '</span>' +
      '<span>주일 1부 <b>' + sundayCounts[0] + '</b> · 2부 <b>' + sundayCounts[1] +
      '</b> · 저녁 <b>' + sundayCounts[2] + '</b></span>';
  }

  function paintFeed() {
    var host = st.el.querySelector('#cmFeed');
    var list = CQ.state.prayers || [];
    st.el.querySelector('#cmFeedCount').textContent = list.length ? list.length + '개' : '';

    if (!list.length) {
      host.innerHTML = '<div class="empty"><span class="big">🌱</span>첫 나눔을 남겨 보세요</div>';
      return;
    }

    var html = '';
    var lastDay = null;
    list.forEach(function (p) {
      if (p.day !== lastDay) {
        lastDay = p.day;
        html += '<div class="day-sep">' + CQ.esc(CQ.relativeDay(p.day)) + ' · ' + CQ.esc(CQ.mdKo(p.day)) + '</div>';
      }
      var m = memberOf(p.member_id);
      var kind = KINDS[p.kind] || KINDS.meditation;
      var amenBy = p.amen_by || [];
      var iAmen = amenBy.indexOf(me()) >= 0;
      var names = amenBy.map(nameOf).filter(Boolean);
      var namesText = names.length
        ? (names.slice(0, 3).join(' · ') + (names.length > 3 ? ' 외 ' + (names.length - 3) + '명' : ''))
        : '';
      html += '<div class="post" data-p="' + CQ.esc(p.id) + '">' +
        '<div class="post-head">' + CQ.avatarHtml(m) +
          '<span class="post-name">' + CQ.esc(m.name) + '</span>' +
          '<span class="' + kind.cls + '" style="padding:2px 7px;font-size:11px">' + kind.label + '</span>' +
          '<span class="post-day">' + CQ.esc(CQ.timeKo(p.created_at)) + '</span>' +
        '</div>' +
        '<div class="post-body">' + CQ.esc(p.body) + '</div>' +
        '<div class="post-foot">' +
          '<button class="amen-btn' + (iAmen ? ' on' : '') + '" type="button" data-amen="' + CQ.esc(p.id) + '">' +
            '🙏 함께 기도해요' + (amenBy.length ? ' ' + amenBy.length : '') +
          '</button>' +
          (namesText ? '<span class="amen-who">' + CQ.esc(namesText) + '</span>' : '') +
          (p.member_id === me() ? '<button class="post-del" type="button" data-del="' + CQ.esc(p.id) + '">삭제</button>' : '') +
        '</div></div>';
    });
    host.innerHTML = html;

    host.querySelectorAll('[data-amen]').forEach(function (btn) {
      btn.addEventListener('click', function () { toggleAmen(btn.dataset.amen); });
    });
    host.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { removePost(btn.dataset.del); });
    });
  }

  function paintModeNote() {
    var host = st.el.querySelector('#cmModeNote');
    if (!host) return;
    if (CQ.DB.mode === 'supabase') {
      host.innerHTML = '<div class="row" style="gap:8px;align-items:flex-start">' +
        '<span class="chip on" style="flex:none">연결됨</span>' +
        '<span class="tiny muted">구역원 모두가 같은 내용을 보고 함께 체크합니다.</span></div>';
    } else {
      host.innerHTML = '<div class="row" style="gap:8px;align-items:flex-start">' +
        '<span class="badge-demo" style="flex:none">데모 모드</span>' +
        '<span class="tiny muted">지금은 이 브라우저에만 저장돼요. <b>config.js</b>에 Supabase 주소를 넣으면 ' +
        '구역원 모두가 함께 쓰는 앱이 됩니다. <button class="btn btn-ghost btn-sm" id="cmReset" type="button" style="padding:0 4px;font-size:12px">처음 상태로</button>' +
        '</span></div>';
      var reset = st.el.querySelector('#cmReset');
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
  }

  /* ------------------------------------------------------------- 동작 */
  async function send() {
    if (st.busy) return;
    var ta = st.el.querySelector('#cmText');
    var body = (ta.value || '').trim();
    if (!body) { CQ.toast('나눌 내용을 적어 주세요'); ta.focus(); return; }
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    st.busy = true;
    var btn = st.el.querySelector('#cmSend');
    btn.disabled = true;
    try {
      await CQ.DB.addPrayer({ member_id: me(), kind: st.kind, body: body, day: CQ.today() });
      ta.value = '';
      st.draft = '';
      st.el.querySelector('#cmCount').textContent = '0/400';
      await CQ.refresh();
      paintFeed();
      CQ.toast('나눔을 올렸어요 🌿');
      var feed = st.el.querySelector('#cmFeed');
      if (feed) feed.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '올리지 못했어요');
    } finally {
      st.busy = false;
      btn.disabled = false;
    }
  }

  async function toggleAmen(prayerId) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var post = (CQ.state.prayers || []).find(function (p) { return p.id === prayerId; });
    if (!post) return;
    var on = (post.amen_by || []).indexOf(me()) < 0;
    try {
      await CQ.DB.setAmen(prayerId, me(), on);
      await CQ.refresh();
      paintFeed();
      if (on) CQ.toast('함께 기도할게요 🙏');
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
    }
  }

  async function removePost(prayerId) {
    var ok = await CQ.confirmSheet({
      title: '나눔 지우기',
      message: '이 나눔을 지우면 함께 기도 표시도 함께 사라집니다.',
      okText: '지우기'
    });
    if (!ok) return;
    try {
      await CQ.DB.deletePrayer(prayerId);
      await CQ.refresh();
      paintFeed();
      CQ.toast('지웠어요');
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '지우지 못했어요');
    }
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.community = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); },
    restoreDraft: function (text) {
      if (!st.el || !text) return;
      var ta = st.el.querySelector('#cmText');
      if (ta && !ta.value) { ta.value = text; st.draft = text; st.el.querySelector('#cmCount').textContent = text.length + '/400'; }
    }
  };
})(window.CQ);
