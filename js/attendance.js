/* ==========================================================================
   탭 6 — 출석
   --------------------------------------------------------------------------
   위: 내 이번 주 주일예배 참석 (1부 · 2부 · 저녁, 여러 개 체크 가능)
   아래: 구역원 주일예배 출석 현황 (누가 어느 예배에 왔는지 한눈에)

   저장은 성경 탭과 같은 daily_checks 한 줄입니다 — 그 주 주일(weekStart) 줄의
   sunday_mask (1 = 1부, 2 = 2부, 4 = 저녁). 예전 성경 탭에서 남긴 체크도
   그대로 같은 칸이라 이 탭에 그대로 보입니다.

   저장할 때는 sunday_mask 만 보냅니다. 그래야 다른 탭이 같은 줄에 방금 적은
   장수·가정예배·큐티 체크를 옛 값으로 덮어쓰지 않습니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var BITS = [
    { bit: 1, label: '1부' },
    { bit: 2, label: '2부' },
    { bit: 4, label: '저녁' }
  ];
  var BUTTONS = BITS.map(function (b) {
    return '<button class="sd-btn" type="button" data-sd="' + b.bit + '" aria-pressed="false"' +
      ' aria-label="주일예배 ' + b.label + '">' +
      '<span class="sd-tick" aria-hidden="true"></span>' +
      '<span class="sd-lb">' + b.label + '</span></button>';
  }).join('');

  var st = {
    el: null,
    saving: false,
    warned: false
  };

  var pending = null;     // 화면에 먼저 보여 줄 값 (저장 전)

  function me() { return CQ.state.me; }
  function sundayDay() { return CQ.state.weekStart; }

  function rowOf(day, memberId) {
    var found = CQ.state.checks.find(function (c) {
      return c.member_id === (memberId || me()) && c.day === day;
    });
    return found || null;
  }
  function savedMask(memberId) {
    var row = rowOf(sundayDay(), memberId);
    return row ? (Number(row.sunday_mask) || 0) & 7 : 0;
  }
  function myMask() {
    return pending === null ? savedMask(me()) : pending;
  }
  function countOf(mask) {
    return BITS.filter(function (b) { return mask & b.bit; }).length;
  }

  /* --------------------------------------------------------------- 그리기 */
  function render(container) {
    st.el = container;
    container.innerHTML =
      '<div class="card">' +
        '<div class="card-head">' +
          '<div style="min-width:0">' +
            '<div class="kicker plain" id="atKicker">이번 주 주일예배</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">내 주일예배 참석</h2>' +
          '</div>' +
          '<span class="chip" id="atChip">0/3</span>' +
        '</div>' +
        '<div class="sunday-grid" id="atGrid">' + BUTTONS + '</div>' +
        '<div class="read-note" id="atNote"></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="kicker plain" id="atTableKicker">이번 주</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">구역원 출석</h2>' +
          '</div>' +
          '<span class="chip" id="atTotal">0/0</span>' +
        '</div>' +
        '<div class="summary-bar" id="atSummary"></div>' +
        '<div id="atTable"></div>' +
      '</div>';

    container.querySelector('#atGrid').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-sd]');
      if (!btn) return;
      toggle(Number(btn.dataset.sd));
    });

    paint();
  }

  function el(sel) { return st.el ? st.el.querySelector(sel) : null; }

  function paint() {
    if (!st.el) return;
    paintMine();
    paintTable();
  }

  function paintMine() {
    var mask = myMask();
    var on = countOf(mask);
    el('#atKicker').textContent = '이번 주 · ' + CQ.mdKo(sundayDay()) + ' 주일';
    el('#atChip').textContent = on + '/3';
    el('#atChip').classList.toggle('on', on > 0);

    st.el.querySelectorAll('#atGrid .sd-btn').forEach(function (btn) {
      var bit = Number(btn.dataset.sd);
      var pressed = Boolean(mask & bit);
      var label = btn.querySelector('.sd-lb').textContent;
      btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      btn.setAttribute('aria-label', '주일예배 ' + label + (pressed ? ' · 참석 체크됨' : ' · 참석 안 함'));
    });

    var note = el('#atNote');
    if (!me()) {
      note.textContent = '먼저 오른쪽 위에서 내 이름을 골라 주세요';
    } else if (CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
      note.textContent = '아직 저장할 칸이 없어요 — Supabase에서 SQL 한 줄을 실행해 주세요';
    } else if (on === 0) {
      note.textContent = '참석한 예배를 눌러 주세요 (여러 개도 됩니다)';
    } else {
      note.textContent = BITS.filter(function (b) { return mask & b.bit; })
        .map(function (b) { return b.label; }).join(' · ') + ' 참석으로 남겼어요';
    }
  }

  function paintTable() {
    var host = el('#atTable');
    if (!host) return;
    var members = CQ.state.members || [];

    var counts = BITS.map(function (b) {
      return members.filter(function (m) { return savedMask(m.id) & b.bit; }).length;
    });
    var attended = members.filter(function (m) { return savedMask(m.id) !== 0; }).length;

    el('#atTableKicker').textContent = '이번 주 · ' + CQ.weekRangeLabel(CQ.state.weekStart);
    el('#atTotal').textContent = attended + '/' + members.length;
    el('#atTotal').classList.toggle('on', attended > 0);

    if (!members.length) {
      host.innerHTML = '<div class="empty"><span class="big">👥</span>아직 구역원이 없어요</div>';
      el('#atSummary').innerHTML = '';
      return;
    }

    var html = '<table class="tbl att-tbl"><thead><tr>' +
      '<th>구역원</th>' +
      BITS.map(function (b) { return '<th class="att-th">' + b.label + '</th>'; }).join('') +
      '</tr></thead><tbody>';
    members.forEach(function (m) {
      var mask = savedMask(m.id);
      var mine = m.id === me();
      html += '<tr' + (mine ? ' class="me"' : '') + '>' +
        '<td><span class="who-cell">' + CQ.avatarHtml(m) +
        '<span class="nm">' + CQ.esc(m.name) + (mine ? ' <span class="tiny faint">나</span>' : '') + '</span></span></td>' +
        BITS.map(function (b) {
          var on = Boolean(mask & b.bit);
          return '<td class="att-td"><span class="att-dot' + (on ? ' on' : '') + '"' +
            (on ? ' title="' + CQ.esc(m.name + ' · ' + b.label + ' 참석') + '"' : '') + '>' +
            (on ? '✓' : '–') + '</span></td>';
        }).join('') +
        '</tr>';
    });
    html += '</tbody></table>';
    host.innerHTML = html;

    el('#atSummary').innerHTML = BITS.map(function (b, i) {
      return '<span>' + b.label + ' <b>' + counts[i] + '</b>명</span>';
    }).join('') +
      '<span>참석 <b>' + attended + '</b>/' + members.length + '명</span>';
  }

  /* --------------------------------------------------------------- 동작 */
  function toggle(bit) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    if (CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
      if (!st.warned) {
        st.warned = true;
        CQ.toast('주일예배는 Supabase에 칸을 만들면 저장돼요');
      }
      paint();
      return;
    }
    pending = (myMask() ^ bit) & 7;
    paintMine();
    flush();
  }

  /* 누른 값을 먼저 보여 주고, 저장은 하나씩 줄 세워 보낸다.
     연타해도 마지막 값이 남고, 실패하면 화면은 저장된 값으로 돌아간다. */
  async function flush() {
    if (st.saving) return;
    st.saving = true;
    try {
      while (pending !== null) {
        var want = pending;
        if (want === savedMask(me())) { pending = null; paint(); break; }
        try {
          await CQ.DB.saveCheck({ member_id: me(), day: sundayDay(), sunday_mask: want });
          await CQ.refresh();
        } catch (err) {
          pending = null;
          paint();
          if (CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
            CQ.toast('주일예배는 칸이 없어 저장하지 못했어요');
          } else {
            CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
          }
          return;
        }
        if (pending === want) pending = null;   // 저장하는 사이 더 눌렀으면 새 값으로 한 번 더
        paint();
      }
    } finally {
      st.saving = false;
    }
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.attendance = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); }
  };
})(window.CQ);
