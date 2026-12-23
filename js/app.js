/* ==========================================================================
   앱 뼈대 — 시작, 내 이름, 탭 이동, 자료 새로고침
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};
  /* 여섯 탭 — 순서 그대로 하단 바에 놓입니다 (폰 한 줄에 들어가는 순서). */
  var TABS = [
    { id: 'qt', label: '큐티', icon: '<path d="M12 7.2c-1.7-1.2-3.9-1.7-6.3-1.7v12.2c2.4 0 4.6.5 6.3 1.7 1.7-1.2 3.9-1.7 6.3-1.7V5.5c-2.4 0-4.6.5-6.3 1.7Z"/><path d="M12 7.2v12.2"/>' },
    { id: 'bible', label: '성경', icon: '<path d="M6.6 5.2A1.6 1.6 0 0 1 8.2 3.6h9.2v15.1H8.6a2 2 0 0 0-2 2V5.2Z"/><path d="M17.4 18.7v1.7H8.6"/>' },
    { id: 'community', label: '나눔', icon: '<circle cx="9.2" cy="8.4" r="2.8"/><path d="M3.9 19.2c0-2.8 2.4-4.8 5.3-4.8s5.3 2 5.3 4.8"/><circle cx="16.8" cy="9.6" r="2.1"/><path d="M15.9 14.8c2.4.1 4.2 1.8 4.2 4.4"/>' },
    { id: 'prayer', label: '기도제목', icon: '<path d="M12 20.4c-3.3-2.3-6.6-4.7-6.6-8.4A3.7 3.7 0 0 1 12 9.4a3.7 3.7 0 0 1 6.6 2.6c0 3.7-3.3 6.1-6.6 8.4Z"/>' },
    { id: 'meeting', label: '모임', icon: '<path d="M12 3.4c2.5 3.1 4.7 5.4 4.7 8.5a4.7 4.7 0 1 1-9.4 0c0-1.4.5-2.7 1.4-3.9.4 1.2 1 1.9 1.8 2.3-.7-2.5-.2-4.8 1.5-6.9Z"/>' },
    { id: 'attendance', label: '출석', icon: '<rect x="4.2" y="5.4" width="15.6" height="14.4" rx="3"/><path d="M8.4 3.6v3.2M15.6 3.6v3.2"/><path d="M8.7 12.6l2.2 2.2 4.4-4.4"/>' }
  ];
  // 구역장 모드 사이드바(leader.js)가 같은 탭 이름·아이콘을 씁니다
  CQ.TABS = TABS;

  var app = {
    ready: false,
    rendered: {},
    refreshing: false,
    tab: 'qt'
  };

  /* --------------------------------------------------------------- 상태 */
  CQ.state = CQ.state || {};
  CQ.state.members = [];
  CQ.state.checks = [];
  CQ.state.prayers = [];       // 기도제목 피드 (prayers.kind = 'prayer')
  CQ.state.meditations = [];   // 묵상 피드   (prayers.kind = 'meditation')
  CQ.state.meeting = null;
  CQ.state.me = null;
  CQ.state.weekStart = CQ.weekStartOf(CQ.today());
  CQ.state.checkFor = function (memberId, day) {
    if (!memberId || !day) return null;
    return CQ.state.checks.find(function (c) {
      return c.member_id === memberId && c.day === day;
    }) || null;
  };
  CQ.state.memberById = function (id) {
    return CQ.state.members.find(function (m) { return m.id === id; }) || null;
  };
  CQ.state.memberName = function (id) {
    var m = CQ.state.memberById(id);
    return m ? m.name : '';
  };

  /* ------------------------------------------------------------- 자료 받기 */
  CQ.fetchJSON = async function (url) {
    var res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error('자료를 불러오지 못했어요 (' + res.status + ')');
    return res.json();
  };

  CQ.refresh = async function () {
    if (app.refreshing) return;
    app.refreshing = true;
    try {
      var week = CQ.weekStartOf(CQ.today());
      CQ.state.weekStart = week;
      var weekEnd = CQ.weekEndOf(week);
      // 나눔(묵상)과 기도제목은 각 탭이 자기 글만 받는다 — 한 종류가 많아도
      // 다른 종류의 최근 글이 밀려나지 않는다 (저장 표는 그대로 prayers 하나).
      var out = await Promise.all([
        CQ.DB.members(),
        CQ.DB.checks(week, weekEnd),
        CQ.DB.prayers(40, 'meditation'),
        CQ.DB.prayers(40, 'prayer'),
        CQ.DB.meeting(week)
      ]);
      var rawMembers = out[0] || [];
      // 순서는 DB가 준 그대로 씁니다 — 사용자가 '내 이름 고르기 → 순서 바꾸기'로 옮긴
      // sort_order 차례(아직 없으면 만든 순서)이고, 이 순서가 내 이름·나눔·출석 표에 함께 쓰입니다.
      CQ.state.members = rawMembers.slice();
      CQ.state.checks = out[1] || [];
      CQ.state.meditations = out[2] || [];
      CQ.state.prayers = out[3] || [];
      CQ.state.meeting = out[4] || null;
      CQ.setupError = null;

      if (!CQ.state.me) {
        var saved = CQ.storeGet('cq_me', null);
        var found = CQ.state.members.find(function (m) { return m.id === saved; });
        CQ.state.me = found ? found.id : (CQ.state.members[0] ? CQ.state.members[0].id : null);
      } else if (!CQ.state.members.some(function (m) { return m.id === CQ.state.me; })) {
        CQ.state.me = CQ.state.members[0] ? CQ.state.members[0].id : null;
      }
      renderHeader();
      repaintActive();
    } catch (err) {
      console.error('[cell-qt] refresh', err);
      if (err && err.setup) {
        CQ.setupError = err;
        showSetup(err);
      } else {
        CQ.toast(err && err.message ? err.message : '자료를 새로 받지 못했어요');
      }
    } finally {
      app.refreshing = false;
    }
  };

  /* ------------------------------------------------- Supabase 표가 없을 때 */
  function showSetup(err) {
    var view = document.getElementById('setupView');
    if (!view) return;
    view.classList.remove('hidden');
    var msg = view.querySelector('#setupMsg');
    var detail = view.querySelector('#setupDetail');
    if (msg) msg.textContent = (err && err.message) || 'Supabase 설정이 필요합니다';
    if (detail) detail.textContent = (err && err.detail) || '';
  }

  function hideSetup() {
    var view = document.getElementById('setupView');
    if (view) view.classList.add('hidden');
  }

  /* --------------------------------------------------------------- 머리 */
  function renderHeader() {
    var nameEl = document.getElementById('whoName');
    var avatarEl = document.getElementById('whoAvatar');
    var subEl = document.getElementById('brandSub');
    var me = CQ.state.memberById(CQ.state.me);
    if (nameEl) nameEl.textContent = me ? me.name : '이름 고르기';
    if (avatarEl) {
      if (me) {
        avatarEl.style.background = CQ.memberColor(me);
        avatarEl.textContent = CQ.initial(me.name);
      } else {
        avatarEl.style.background = 'var(--surface-3)';
        avatarEl.textContent = '?';
      }
    }
    if (subEl) {
      subEl.textContent = (cfg.CHURCH_NAME ? cfg.CHURCH_NAME + ' · ' : '') + (cfg.TAGLINE || '');
    }
  }

  /* --------------------------------------------------------------- 탭 */
  function buildTabs() {
    var host = document.getElementById('tabbar');
    host.innerHTML = TABS.map(function (t) {
      return '<button class="tab" type="button" data-tab="' + t.id + '" aria-label="' + t.label + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        t.icon + '</svg>' +
        '<span>' + t.label + '</span>' +
        '<span class="tab-dot"></span>' +
        '</button>';
    }).join('');
    host.addEventListener('click', function (event) {
      var btn = event.target.closest('.tab');
      if (!btn) return;
      showTab(btn.dataset.tab);
    });
  }

  function showTab(id) {
    app.tab = id;
    try { sessionStorage.setItem('cq_tab', id); } catch (err) {}
    document.body.setAttribute('data-active-tab', id);   // 구역장 모드 배치 선택에 씁니다
    document.querySelectorAll('.tab').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === id);
    });
    if (CQ.Leader && typeof CQ.Leader.syncActive === 'function') CQ.Leader.syncActive(id);
    document.querySelectorAll('.pane').forEach(function (p) {
      p.classList.toggle('hidden', p.id !== 'pane-' + id);
    });
    var paneEl = document.getElementById('pane-' + id);
    var pane = CQ.panes[id];
    if (!pane || !paneEl) return;
    if (!app.rendered[id]) {
      app.rendered[id] = true;
      pane.render(paneEl);
    }
    if (pane.onShow) pane.onShow();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  CQ.showTab = showTab;

  /* 화면 모습(일반 ↔ 구역장 모드)이 바뀔 때 그 탭을 새로 그리게 합니다 */
  CQ.forceRender = function (id) {
    app.rendered[id] = false;
    if (app.tab === id) showTab(id);
  };

  function repaintActive() {
    var pane = CQ.panes[app.tab];
    if (pane && app.rendered[app.tab] && pane.refresh) pane.refresh();
  }

  /* 프로필 색깔을 바꾼 직후 — 머리 아바타와 구역원 색을 쓰는 탭을 한꺼번에 다시 그립니다.
     큐티 탭은 구역원 색을 쓰지 않고 refresh가 서버를 다시 부르므로 여기서는 건너뜁니다. */
  var COLOR_PANES = ['bible', 'community', 'prayer', 'meeting', 'attendance'];
  function repaintColors() {
    renderHeader();
    COLOR_PANES.forEach(function (id) {
      var pane = CQ.panes[id];
      if (pane && app.rendered[id] && typeof pane.refresh === 'function') {
        try { pane.refresh(); } catch (err) { /* 다음 새로고침에서 맞춰집니다 */ }
      }
    });
  }

  /* 구역원 순서를 바꾼 직후 — 순서대로 그리는 나눔 현황표·출석 표·모임 탭의 한 해 기도제목을
     서버를 다시 부르지 않고 바로 다시 그립니다. */
  var ORDER_PANES = ['community', 'attendance', 'meeting'];
  function repaintOrder() {
    ORDER_PANES.forEach(function (id) {
      var pane = CQ.panes[id];
      if (pane && app.rendered[id] && typeof pane.refresh === 'function') {
        try { pane.refresh(); } catch (err) { /* 다음 새로고침에서 맞춰집니다 */ }
      }
    });
  }

  /* ------------------------------------------------------- 내 이름 시트 */
  CQ.openMemberSheet = function () {
    var flushRef = null;          // 시트를 닫을 때 남은 순서 저장을 바로 보내는 함수
    var body = CQ.openSheet({
      title: '내 이름 고르기',
      html:
        '<p class="tiny muted" style="margin:0 0 12px">체크와 나눔은 이 이름으로 남습니다. 이 기기에 기억해 둘게요.</p>' +
        '<div class="color-block">' +
          '<div class="color-head">' +
            '<span class="color-title">내 프로필 색깔</span>' +
            '<span class="tiny faint">부부는 같은 색으로</span>' +
          '</div>' +
          '<div class="swatch-row" id="msColors" role="group" aria-label="내 프로필 색깔"></div>' +
          '<p class="tiny faint color-hint" id="msColorHint"></p>' +
        '</div>' +
        '<div class="order-head">' +
          '<span class="order-title">구역원 순서</span>' +
          '<button class="order-toggle" id="msOrderToggle" type="button" aria-pressed="false">↕ 순서 바꾸기</button>' +
        '</div>' +
        '<p class="tiny faint order-hint hidden" id="msOrderHint">↑ ↓ 로 옮기면 바로 저장되고, 나눔·출석 표도 같은 순서로 보여요.</p>' +
        '<div class="member-list" id="msList"></div>' +
        '<div class="add-row">' +
          '<input id="msNew" maxlength="12" placeholder="새 구역원 이름" autocomplete="off">' +
          '<button class="btn btn-primary" id="msAdd" type="button">추가</button>' +
        '</div>' +
        '<p class="tiny faint" style="margin:10px 0 0">이름은 12자까지. 구역원이 늘면 여기서 바로 추가하면 됩니다.</p>',
      onMount: function (root) {
        var list = root.querySelector('#msList');
        var colorHost = root.querySelector('#msColors');
        var colorHint = root.querySelector('#msColorHint');
        var toggle = root.querySelector('#msOrderToggle');
        var orderHint = root.querySelector('#msOrderHint');
        var savingColor = false;

        /* 순서 바꾸기 상태 — 켜면 이름 대신 ↑ ↓ 버튼이 나오고, 옮길 때마다 저장합니다. */
        var editing = false;
        var savedIds = CQ.state.members.map(function (m) { return m.id; });   // DB에 들어간(또는 들어간 것으로 아는) 순서
        var saveTimer = null;
        var saving = false;
        var dirty = false;

        function me() { return CQ.state.memberById(CQ.state.me); }

        function currentIds() {
          return CQ.state.members.map(function (m) { return m.id; });
        }

        function renumber() {
          CQ.state.members.forEach(function (m, i) { m.sort_order = i; });
        }

        function draw() {
          if (editing) {
            // 순서 바꾸기 중 — 줄 전체는 누를 수 없고 오른쪽 ↑ ↓ 만 동작합니다.
            // (button 안에 button을 넣을 수 없어 이때만 div 로 그립니다)
            list.innerHTML = CQ.state.members.map(function (m, i) {
              var first = i === 0;
              var last = i === CQ.state.members.length - 1;
              return '<div class="member-row edit" data-m="' + CQ.esc(m.id) + '">' +
                CQ.avatarHtml(m) +
                '<span class="member-name">' + CQ.esc(m.name) + '</span>' +
                '<span class="mv-group">' +
                  '<button class="mv" type="button" data-mv="up" data-m="' + CQ.esc(m.id) + '"' +
                    (first ? ' disabled' : '') +
                    ' aria-label="' + CQ.esc(m.name) + ' 위로">↑</button>' +
                  '<button class="mv" type="button" data-mv="down" data-m="' + CQ.esc(m.id) + '"' +
                    (last ? ' disabled' : '') +
                    ' aria-label="' + CQ.esc(m.name) + ' 아래로">↓</button>' +
                '</span>' +
              '</div>';
            }).join('') || '<p class="tiny faint">아직 구역원이 없어요. 아래에서 추가해 주세요.</p>';
            return;
          }

          list.innerHTML = CQ.state.members.map(function (m) {
            var on = m.id === CQ.state.me;
            return '<button class="member-row' + (on ? ' on' : '') + '" type="button" data-m="' + CQ.esc(m.id) + '">' +
              CQ.avatarHtml(m) + '<span>' + CQ.esc(m.name) + '</span>' +
              (on ? '<span class="tick">✓</span>' : '') + '</button>';
          }).join('') || '<p class="tiny faint">아직 구역원이 없어요. 아래에서 추가해 주세요.</p>';
        }

        /* 한 칸 위/아래로 — 화면과 CQ.state 를 먼저 바꾸고 저장은 잠깐 모아서 보냅니다. */
        function moveMember(id, dir) {
          var arr = CQ.state.members;
          var from = -1;
          for (var i = 0; i < arr.length; i++) {
            if (arr[i].id === id) { from = i; break; }
          }
          if (from < 0) return;
          var to = from + (dir === 'up' ? -1 : 1);
          if (to < 0 || to >= arr.length) return;
          var moved = arr.splice(from, 1)[0];
          arr.splice(to, 0, moved);
          renumber();
          draw();
          repaintOrder();          // 나눔 현황표·출석 표도 바로 같은 순서로
          dirty = true;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(saveOrder, 300);
        }

        async function saveOrder() {
          saveTimer = null;
          if (saving) { dirty = true; return; }   // 저장 중이면 끝난 뒤 한 번 더
          saving = true;
          dirty = false;
          var ids = currentIds();
          try {
            await CQ.DB.updateMemberOrders(ids);
            savedIds = ids.slice();
          } catch (err) {
            dirty = false;
            restoreOrder();        // DB에 들어가 있던 순서로 되돌리고 이유를 알립니다
            CQ.toast(err && err.message ? err.message : '순서를 저장하지 못했어요');
          } finally {
            saving = false;
            if (dirty) { dirty = false; clearTimeout(saveTimer); saveTimer = setTimeout(saveOrder, 120); }
          }
        }

        function restoreOrder() {
          var byId = {};
          CQ.state.members.forEach(function (m) { byId[m.id] = m; });
          var next = savedIds.map(function (id) { return byId[id]; }).filter(Boolean);
          if (next.length === CQ.state.members.length) CQ.state.members = next;
          renumber();
          draw();
          repaintOrder();
        }

        /* 시트를 닫을 때 저장이 남아 있으면 바로 보냅니다. */
        function flushOrder() {
          if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
            saveOrder();
          }
        }
        flushRef = flushOrder;

        toggle.addEventListener('click', function () {
          editing = !editing;
          toggle.classList.toggle('on', editing);
          toggle.setAttribute('aria-pressed', editing ? 'true' : 'false');
          toggle.textContent = editing ? '✓ 순서 바꾸기' : '↕ 순서 바꾸기';
          if (orderHint) orderHint.classList.toggle('hidden', !editing);
          if (editing && !saving && !saveTimer) savedIds = currentIds();
          draw();
        });

        list.addEventListener('click', function (event) {
          var mv = event.target.closest('[data-mv]');
          if (mv) {
            if (mv.disabled) return;
            moveMember(mv.dataset.m, mv.dataset.mv);
            return;
          }
          var row = event.target.closest('[data-m]');
          if (!row) return;
          if (editing) return;          // 순서 바꾸기 중에는 이름을 눌러도 선택하지 않습니다
          selectMember(row.dataset.m);
          CQ.closeSheet();
        });

        /* 색깔 10개 — 지금 내 색에 체크 표시 */
        function drawColors() {
          var m = me();
          if (!m) {
            colorHost.innerHTML = '';
            colorHint.textContent = '이름을 먼저 고르면 색깔을 고를 수 있어요';
            return;
          }
          var now = CQ.memberColor(m);
          colorHost.innerHTML = CQ.AVATAR_COLORS.map(function (c) {
            var on = c === now;
            return '<button class="swatch' + (on ? ' on' : '') + '" type="button" data-c="' + c + '"' +
              ' style="background:' + c + '" aria-label="이 색으로" aria-pressed="' + (on ? 'true' : 'false') + '">' +
              (on ? '<span class="swatch-tick" aria-hidden="true">✓</span>' : '') + '</button>';
          }).join('');

          // 부부·가족이 같은 색을 골랐는지 바로 보이게 — 같은 색을 쓰는 다른 구역원 이름
          var others = CQ.state.members.filter(function (o) {
            return o.id !== m.id && CQ.memberColor(o) === now;
          }).map(function (o) { return o.name; });
          colorHint.textContent = others.length
            ? '지금 ' + others.slice(0, 3).join(', ') +
              (others.length > 3 ? ' 외 ' + (others.length - 3) + '명' : '') + ' 님이 같은 색이에요'
            : '같은 색을 고르면 한 색으로 맞춰 보여요';
        }

        function drawAll() { draw(); drawColors(); }

        colorHost.addEventListener('click', async function (event) {
          var btn = event.target.closest('.swatch');
          if (!btn || savingColor) return;
          var color = btn.dataset.c;
          if (!CQ.isAvatarColor(color)) return;
          var m = me();
          if (!m || CQ.memberColor(m) === color) return;    // 이미 그 색

          var before = m.color || null;
          savingColor = true;
          m.color = color;              // 저장을 기다리지 않고 화면부터 바로 바꿉니다
          drawAll();
          repaintColors();
          try {
            await CQ.DB.updateMemberColor(m.id, color);
            await CQ.refresh();         // 서버에 들어간 값으로 한 번 더 맞춥니다
            drawAll();
            CQ.toast('프로필 색깔을 바꿨어요');
          } catch (err) {
            var now = me();
            if (now) now.color = before;
            drawAll();
            repaintColors();
            CQ.toast(err && err.message ? err.message : '색깔을 저장하지 못했어요');
          } finally {
            savingColor = false;
          }
        });

        async function addMember() {
          var input = root.querySelector('#msNew');
          var name = (input.value || '').trim();
          if (!name) { input.focus(); return; }
          if (CQ.state.members.some(function (m) { return m.name === name; })) {
            CQ.toast('같은 이름이 이미 있어요');
            return;
          }
          var btn = root.querySelector('#msAdd');
          btn.disabled = true;
          try {
            var row = await CQ.DB.addMember(name);
            input.value = '';
            await CQ.refresh();
            drawAll();
            if (row && row.id) {
              selectMember(row.id);
              CQ.closeSheet();
            }
            CQ.toast(name + ' 님을 추가했어요');
          } catch (err) {
            CQ.toast(err && err.message ? err.message : '추가하지 못했어요');
          } finally {
            btn.disabled = false;
          }
        }

        root.querySelector('#msAdd').addEventListener('click', addMember);
        root.querySelector('#msNew').addEventListener('keydown', function (event) {
          if (event.key === 'Enter') { event.preventDefault(); addMember(); }
        });
        drawAll();
      },
      onClose: function () {
        if (typeof flushRef === 'function') flushRef();   // 옮긴 직후 닫아도 순서는 남깁니다
      }
    });
    if (body) {
      var input = body.querySelector('#msNew');
      if (input && window.matchMedia('(pointer: fine)').matches) input.focus();
    }
  };

  function selectMember(id) {
    CQ.state.me = id;
    CQ.storeSet('cq_me', id);
    renderHeader();
    CQ.refresh();
    CQ.toast((CQ.state.memberName(id) || '') + ' 님으로 볼게요');
  }

  /* --------------------------------------------------------------- 시작 */
  async function boot() {
    buildTabs();
    renderHeader();
    // 구역장 모드 상태(이 기기에 기억)를 화면이 그려지기 전에 먼저 맞춥니다
    if (CQ.Leader && typeof CQ.Leader.init === 'function') CQ.Leader.init();

    var startTab = 'qt';
    try {
      var t = new URLSearchParams(location.search).get('tab');
      if (TABS.some(function (x) { return x.id === t; })) {
        startTab = t;
      } else {
        var savedTab = sessionStorage.getItem('cq_tab');
        if (TABS.some(function (x) { return x.id === savedTab; })) startTab = savedTab;
      }
    } catch (err) { startTab = 'qt'; }
    // 구역장 모드가 켜져 있으면 열 때 모임 탭부터 보여 줍니다
    if (CQ.Leader && CQ.Leader.isOn()) startTab = 'meeting';

    var sheetClose = document.getElementById('sheetCloseBtn');
    if (sheetClose) sheetClose.addEventListener('click', CQ.closeSheet);
    var backdrop = document.getElementById('sheetBackdrop');
    if (backdrop) backdrop.addEventListener('click', CQ.closeSheet);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') CQ.closeSheet();
    });
    var whoBtn = document.getElementById('whoBtn');
    if (whoBtn) whoBtn.addEventListener('click', CQ.openMemberSheet);

    try {
      await CQ.DB.init();
    } catch (err) {
      console.error('[cell-qt] init', err);
      CQ.toast('처음 자료를 준비하지 못했어요');
    }
    await CQ.refresh();

    var retry = document.getElementById('setupRetry');
    if (retry) {
      retry.addEventListener('click', async function () {
        retry.disabled = true;
        CQ.setupError = null;
        await CQ.refresh();
        retry.disabled = false;
        if (CQ.setupError) { CQ.toast('아직 표가 보이지 않아요. Run을 눌렀는지 확인해 주세요'); return; }
        hideSetup();
        showTab(startTab);
        CQ.toast('연결됐어요! 이제 구역원을 추가해 보세요');
      });
    }
    var copyBtn = document.getElementById('setupCopy');
    if (copyBtn) {
      copyBtn.addEventListener('click', async function () {
        try {
          var res = await fetch('schema.sql', { cache: 'no-cache' });
          var text = await res.text();
          await navigator.clipboard.writeText(text);
          CQ.toast('schema.sql을 복사했어요. SQL Editor에 붙여넣으세요');
        } catch (err) {
          CQ.toast('schema.sql을 새 창으로 열었어요 — 전체 선택해 복사해 주세요');
          window.open('schema.sql', '_blank', 'noopener');
        }
      });
    }

    if (CQ.setupError) {
      var poll = CQ.DB.stopPolling;
      if (typeof poll === 'function') poll();
      return;
    }
    showTab(startTab);
    app.ready = true;

    CQ.DB.onChange(function () { CQ.refresh(); });

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      // updateViaCache: 'none' — sw.js 자체를 브라우저 캐시에서 읽지 않고 늘 새로 확인한다
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        if (reg && reg.update) reg.update().catch(function () { /* skip */ });
      }).catch(function (err) {
        console.warn('[cell-qt] service worker', err);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  /* 잠금 → 앱 시작
     구역 비밀번호가 맞아야 boot()가 돌기 때문에, 잠긴 동안에는 Supabase로
     자료를 한 번도 요청하지 않습니다. */
  function start() {
    if (CQ.Lock && typeof CQ.Lock.gate === 'function') {
      CQ.Lock.gate(boot);
      return;
    }
    boot();
  }
})(window.CQ);
