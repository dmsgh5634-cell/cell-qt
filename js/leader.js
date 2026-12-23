/* ==========================================================================
   구역장 모드 (태블릿 가로 화면 전용)
   --------------------------------------------------------------------------
   · 헤더의 '구역장 모드' 버튼으로 켜고 끕니다. 상태는 이 기기에 기억합니다
     (localStorage, 기본값 OFF — 켜지 않으면 일반 모드는 예전 그대로입니다).
   · 켜면 왼쪽에 세로 사이드바(모임·큐티·성경·나눔·출석 + 기도제목)가 생기고
     하단 탭바는 숨겨집니다. 모임 탭은 좌우 2열(모임 편집 / 기도제목)로 바뀝니다.
   · 화면 모습·배치는 styles.css 의 body.leader-mode 규칙이 맡습니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var KEY = 'cq_leader_mode_v1';
  var MAIN_TABS = ['meeting', 'qt', 'bible', 'community', 'attendance'];

  var st = {
    on: false,
    week: null,
    tab: 'qt',
    listeners: []
  };

  function currentWeek() { return CQ.weekStartOf(CQ.today()); }

  /* '이번 주' / '지난주' / '다음 주' / '지난 2주' / '11월 4주' */
  function weekName(week) {
    var cur = currentWeek();
    var diff = Math.round((CQ.parseYmd(cur) - CQ.parseYmd(week)) / (7 * 86400000));
    if (diff === 0) return '이번 주';
    if (diff === 1) return '지난주';
    if (diff === -1) return '다음 주';
    if (diff > 1 && diff <= 4) return '지난 ' + diff + '주';
    if (diff < -1 && diff >= -4) return Math.abs(diff) + '주 뒤';
    var d = CQ.parseYmd(week);
    return (d.getMonth() + 1) + '월 ' + Math.ceil(d.getDate() / 7) + '주';
  }

  function notify() {
    st.listeners.forEach(function (cb) {
      try { cb(st.week); } catch (err) { /* 무시 */ }
    });
    paintSidebarWeek();
  }

  function paintSidebarWeek() {
    var el = document.getElementById('leaderWeekLabel');
    if (!el) return;
    var wk = CQ.Leader.week();
    el.innerHTML = '<b>' + CQ.esc(weekName(wk)) + '</b>' + CQ.esc(CQ.weekRangeLabel(wk));
  }

  function syncActive(tab) {
    if (tab) st.tab = tab;
    var sb = document.getElementById('leaderSidebar');
    if (!sb) return;
    sb.querySelectorAll('.ls-tab').forEach(function (b) {
      var on = b.dataset.tab === st.tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
  }

  function buildSidebar() {
    var el = document.getElementById('leaderSidebar');
    if (!el) return;
    var tabs = CQ.TABS || [];
    var byId = {};
    tabs.forEach(function (t) { byId[t.id] = t; });

    function item(id, extra) {
      var t = byId[id];
      if (!t) return '';
      return '<button class="ls-tab' + (extra || '') + '" type="button" data-tab="' + id + '" aria-label="' + t.label + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        t.icon + '</svg>' +
        '<span>' + t.label + '</span></button>';
    }

    el.innerHTML =
      '<div class="ls-head"><span class="ls-badge">구역장 모드</span></div>' +
      '<nav class="ls-tabs" aria-label="구역장 모드 탭">' +
        MAIN_TABS.map(function (id) { return item(id); }).join('') +
        '<div class="ls-sep" aria-hidden="true"></div>' +
        item('prayer', ' ls-sub') +
      '</nav>' +
      '<div class="ls-foot">' +
        '<div class="ls-week" id="leaderWeekLabel"></div>' +
        '<button class="ls-exit" id="leaderExitBtn" type="button">일반 모드로</button>' +
      '</div>';

    el.addEventListener('click', function (event) {
      var tabBtn = event.target.closest('.ls-tab[data-tab]');
      if (tabBtn) {
        if (CQ.showTab) CQ.showTab(tabBtn.dataset.tab);
        return;
      }
      if (event.target.closest('#leaderExitBtn')) CQ.Leader.set(false);
    });
  }

  function apply(on) {
    st.on = Boolean(on);
    document.body.classList.toggle('leader-mode', st.on);
    var sb = document.getElementById('leaderSidebar');
    if (sb) sb.classList.toggle('hidden', !st.on);
    var btn = document.getElementById('leaderToggle');
    if (btn) {
      btn.classList.toggle('on', st.on);
      btn.setAttribute('aria-pressed', st.on ? 'true' : 'false');
    }
    paintSidebarWeek();
    syncActive(st.tab);
  }

  /* 켜기/끄기 — 모임 탭을 이 모드의 배치(2열) 또는 일반 배치로 다시 그립니다 */
  function set(on) {
    var next = Boolean(on);
    if (next === st.on) return;
    if (next) {
      st.week = currentWeek();
    }
    apply(next);
    CQ.storeSet(KEY, st.on);
    if (next) {
      notify();
      if (CQ.forceRender) CQ.forceRender('meeting');
      if (CQ.showTab) CQ.showTab('meeting');
      CQ.toast('구역장 모드로 바꿨어요');
    } else {
      if (CQ.forceRender) CQ.forceRender('meeting');
      if (CQ.showTab && st.tab && st.tab !== 'meeting') CQ.showTab(st.tab);
      CQ.toast('일반 모드로 돌아왔어요');
    }
  }

  CQ.Leader = {
    isOn: function () { return st.on; },
    week: function () { return st.week || currentWeek(); },
    setWeek: function (week) {
      if (!week || week === st.week) return;
      st.week = week;
      notify();
    },
    weekName: weekName,
    onChange: function (cb) { if (typeof cb === 'function') st.listeners.push(cb); },
    syncActive: syncActive,
    init: function () {
      st.week = currentWeek();
      st.on = CQ.storeGet(KEY, false) === true;
      buildSidebar();
      apply(st.on);
      var btn = document.getElementById('leaderToggle');
      if (btn) btn.addEventListener('click', function () { CQ.Leader.set(!st.on); });
    },
    set: set,
    toggle: function () { set(!st.on); }
  };
})(window.CQ);
