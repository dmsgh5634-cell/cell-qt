/* ==========================================================================
   탭 2 — 성경 (오늘 읽은 장수 · 가정예배 기록)
   --------------------------------------------------------------------------
   본문·음성은 두지 않습니다. 구역원마다 읽는 진도가 달라서, 각자 읽은 만큼
   `− / +` 로 장수만 남기고 가정예배를 체크하는 화면입니다.

   저장은 나눔 탭과 같은 daily_checks 한 줄입니다.
     총 장수 = popcount(read_mask) + extra_chapters
   `오늘의 큐티` 미니앱도 같은 두 칸을 쓰므로 숫자가 늘 같습니다.
     +  : extra_chapters + 1
     −  : extra_chapters 가 있으면 하나 줄이고,
          없으면 read_mask 의 가장 높은 비트를 끈다 (0장까지 막힘없이)

   이번 주 주일예배(1부·2부·저녁)는 그 주 주일(weekStart) 줄의 sunday_mask 에
   비트로 남긴다 (1 = 1부, 2 = 2부, 4 = 저녁). 날짜를 골라도 늘 그 주 주일 줄을 쓴다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var st = {
    el: null,
    day: CQ.today(),      // 지금 기록하는 날 (기본: 오늘)
    saving: false,        // 저장 줄이 도는 중인지
    warned: false,        // '칸이 없다' 안내는 한 번만
    warnedSunday: false
  };

  var pending = {};       // day -> { mask, extra, sunday }  화면에 먼저 보여 주고 저장은 뒤따라
  var queue = [];         // 저장할 날짜 (누른 순서대로 하나씩)

  var SUNDAY_BITS = [
    { bit: 1, label: '1부' },
    { bit: 2, label: '2부' },
    { bit: 4, label: '저녁' }
  ];
  var SD_BUTTONS = SUNDAY_BITS.map(function (b) {
    return '<button class="sd-btn" type="button" data-sd="' + b.bit + '" aria-pressed="false"' +
      ' aria-label="주일예배 ' + b.label + '">' +
      '<span class="sd-tick" aria-hidden="true"></span>' +
      '<span class="sd-lb">' + b.label + '</span></button>';
  }).join('');

  function me() { return CQ.state.me; }
  function today() { return CQ.today(); }
  function blank(day) {
    return { member_id: me(), day: day, qt_done: false, read_mask: 0, worship_done: false, extra_chapters: 0, sunday_mask: 0 };
  }
  function rowOf(day) {
    return Object.assign(blank(day), CQ.state.checkFor(me(), day) || {});
  }

  /* read_mask 는 0~31(5비트) — 나눔 탭의 bitCount 와 같은 셈 */
  function popcount(mask) {
    var n = 0;
    for (var i = 0; i < 5; i++) if ((mask >> i) & 1) n++;
    return n;
  }
  function clearHighest(mask) {
    for (var i = 4; i >= 0; i--) {
      if ((mask >> i) & 1) return mask & ~(1 << i);
    }
    return 0;
  }
  // 화면에 보이는 값 — 저장이 끝나기 전에는 누른 값을 그대로 보여 준다
  function savedOf(row) {
    return {
      mask: (Number(row.read_mask) || 0) & 31,
      extra: Number(row.extra_chapters) || 0,
      sunday: Number(row.sunday_mask) || 0
    };
  }
  function sameValue(a, b) {
    return a.mask === b.mask && a.extra === b.extra && a.sunday === b.sunday;
  }
  function shown(day) {
    return pending[day] || savedOf(rowOf(day));
  }
  function chaptersOf(day) {
    var v = shown(day);
    return popcount(v.mask) + v.extra;
  }
  function weekDays() { return CQ.weekDays(CQ.state.weekStart); }

  // 주일예배는 날짜와 상관없이 그 주 주일 줄에
  function sundayDay() { return CQ.state.weekStart; }
  function sundayMask() { return shown(sundayDay()).sunday & 7; }
  function sundayCount(mask) {
    return SUNDAY_BITS.filter(function (b) { return mask & b.bit; }).length;
  }

  /* --------------------------------------------------------------- 그리기 */
  function render(container) {
    st.el = container;
    container.innerHTML =
      '<div class="card">' +
        '<div class="card-head" style="align-items:flex-start;margin-bottom:2px">' +
          '<div style="min-width:0">' +
            '<div class="kicker" id="rdDate">오늘</div>' +
            '<h2 class="card-title" id="rdTitle" style="margin:3px 0 0">오늘 읽은 성경</h2>' +
          '</div>' +
          '<button class="btn btn-ghost btn-sm hidden" id="rdToday" type="button">오늘로</button>' +
        '</div>' +
        '<div class="read-stepper">' +
          '<button class="read-btn" id="rdMinus" type="button" aria-label="읽은 장수 줄이기">−</button>' +
          '<div class="read-num" id="rdNum"><span id="rdVal">0</span><small>장</small></div>' +
          '<button class="read-btn" id="rdPlus" type="button" aria-label="읽은 장수 늘리기">+</button>' +
        '</div>' +
        '<div class="read-note" id="rdNote"></div>' +
        '<div class="divider"></div>' +
        '<button class="worship-big" id="rdWorship" type="button" role="switch" aria-checked="false">' +
          '<span class="worship-ico" aria-hidden="true">🙏</span>' +
          '<span class="worship-label" id="rdWorshipText">오늘 가정예배</span>' +
          '<span class="worship-box" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="read-note" id="rdWho"></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head" style="margin-bottom:2px">' +
          '<div style="min-width:0">' +
            '<div class="kicker plain" id="sdKicker">이번 주 주일예배</div>' +
            '<h2 class="card-title" style="margin:3px 0 0">주일예배 참석</h2>' +
          '</div>' +
          '<span class="chip" id="sdChip">0/3</span>' +
        '</div>' +
        '<div class="sunday-grid" id="sdGrid">' +
          SD_BUTTONS +
        '</div>' +
        '<div class="read-note" id="sdNote"></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head" style="margin-bottom:10px">' +
          '<div>' +
            '<div class="kicker plain" id="wkRange">이번 주</div>' +
            '<h2 class="card-title" style="margin:3px 0 0">내 기록</h2>' +
          '</div>' +
          '<span class="chip" id="wkTotal">0장</span>' +
        '</div>' +
        '<div class="wk-grid" id="wkGrid"></div>' +
        '<div class="summary-bar" id="wkSummary"></div>' +
        '<div class="read-note" id="wkHint">날짜를 누르면 그날 기록을 고칠 수 있어요</div>' +
      '</div>';

    container.querySelector('#rdMinus').addEventListener('click', function () { bump(-1); });
    container.querySelector('#rdPlus').addEventListener('click', function () { bump(1); });
    container.querySelector('#rdWorship').addEventListener('click', toggleWorship);
    container.querySelector('#rdToday').addEventListener('click', function () { selectDay(today()); });
    container.querySelector('#sdGrid').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-sd]');
      if (!btn) return;
      toggleSunday(Number(btn.dataset.sd));
    });
    container.querySelector('#wkGrid').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-day]');
      if (!btn || btn.disabled) return;
      selectDay(btn.dataset.day);
    });

    paint();
  }

  function el(sel) { return st.el ? st.el.querySelector(sel) : null; }

  function paint() {
    if (!st.el) return;
    // 주가 바뀌었거나 이번 주 밖 날짜가 남아 있으면 오늘로 돌아온다
    if (weekDays().indexOf(st.day) < 0) st.day = today();
    paintRecord();
    paintSunday();
    paintWeek();
  }

  function paintRecord() {
    var day = st.day;
    var isToday = day === today();
    var v = shown(day);
    var total = popcount(v.mask) + v.extra;

    el('#rdDate').textContent = CQ.koDate(day) + (isToday ? ' · 오늘' : '');
    el('#rdTitle').textContent = isToday ? '오늘 읽은 성경' : '읽은 성경';
    el('#rdToday').classList.toggle('hidden', isToday);

    el('#rdVal').textContent = String(total);
    el('#rdNum').classList.toggle('on', total > 0);

    el('#rdMinus').disabled = total === 0;
    el('#rdPlus').disabled = v.extra >= 150;

    var note = el('#rdNote');
    if (!me()) note.textContent = '먼저 오른쪽 위에서 내 이름을 골라 주세요';
    else if (total === 0) note.textContent = '오늘 읽은 만큼 ＋ 를 눌러 주세요';
    else if (v.extra > 0) note.textContent = '가정예배 ' + popcount(v.mask) + '장 + 따로 ' + v.extra + '장';
    else note.textContent = '가정예배 ' + popcount(v.mask) + '장';

    var btn = el('#rdWorship');
    var on = Boolean(rowOf(day).worship_done);
    btn.className = 'worship-big' + (on ? ' on' : '');
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    el('#rdWorshipText').textContent = (isToday ? '오늘 ' : '') + '가정예배' + (on ? ' 드렸어요' : '');

    var members = CQ.state.members.length;
    var done = CQ.state.checks.filter(function (c) { return c.day === day && c.worship_done; }).length;
    el('#rdWho').textContent = members ? '우리 구역 가정예배 ' + done + '/' + members + '명' : '';
  }

  /* 이번 주 주일예배 — 1부 · 2부 · 저녁 (그 주 주일 줄의 sunday_mask) */
  function paintSunday() {
    if (!el('#sdGrid')) return;
    var day = sundayDay();
    var mask = sundayMask();
    var on = sundayCount(mask);

    el('#sdKicker').textContent = '이번 주 · ' + CQ.mdKo(day) + ' 주일';
    el('#sdChip').textContent = on + '/3';
    el('#sdChip').classList.toggle('on', on > 0);

    st.el.querySelectorAll('#sdGrid .sd-btn').forEach(function (btn) {
      var bit = Number(btn.dataset.sd);
      var pressed = Boolean(mask & bit);
      var label = btn.querySelector('.sd-lb').textContent;
      btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      btn.setAttribute('aria-label', '주일예배 ' + label + (pressed ? ' · 참석 체크됨' : ' · 참석 안 함'));
    });

    var note = el('#sdNote');
    if (!me()) {
      note.textContent = '먼저 오른쪽 위에서 내 이름을 골라 주세요';
    } else if (CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
      note.textContent = '아직 저장할 칸이 없어요 — Supabase에서 SQL 한 줄을 실행해 주세요';
    } else if (on === 0) {
      note.textContent = '참석한 예배를 눌러 주세요 (여러 개도 됩니다)';
    } else if (CQ.state.members.length) {
      var counts = SUNDAY_BITS.map(function (b) {
        var n = CQ.state.checks.filter(function (c) {
          return c.day === day && (Number(c.sunday_mask) || 0) & b.bit;
        }).length;
        return b.label + ' ' + n + '명';
      });
      note.textContent = '우리 구역 ' + counts.join(' · ');
    } else {
      note.textContent = SUNDAY_BITS.filter(function (b) { return mask & b.bit; })
        .map(function (b) { return b.label; }).join(' · ') + ' 참석으로 남겼어요';
    }
  }

  function paintWeek() {
    var days = weekDays();
    var todayStr = today();
    var grid = el('#wkGrid');
    var total = 0;
    var readDays = 0;
    var worshipDays = 0;
    var chapters = 0;

    grid.innerHTML = days.map(function (d) {
      var wd = ['일', '월', '화', '수', '목', '금', '토'][CQ.parseYmd(d).getDay()];
      var n = chaptersOf(d);
      var worship = Boolean(rowOf(d).worship_done);
      var future = d > todayStr;
      var cls = 'wk-cell';
      if (d === todayStr) cls += ' today';
      if (d === st.day) cls += ' sel';
      if (future) cls += ' future';
      var label = CQ.koDate(d) + ', ' + (n ? n + '장' : '기록 없음') + (worship ? ', 가정예배 드림' : '');
      chapters += n;
      total += n;
      if (n > 0) readDays++;
      if (worship) worshipDays++;
      return '<button class="' + cls + '" type="button" data-day="' + d + '"' +
        (future ? ' disabled' : '') +
        ' aria-pressed="' + (d === st.day ? 'true' : 'false') + '" aria-label="' + CQ.esc(label) + '">' +
        '<span class="wd">' + wd + '</span>' +
        '<span class="wn">' + CQ.parseYmd(d).getDate() + '</span>' +
        '<span class="wnum">' + (n ? n + '장' : '–') + '</span>' +
        '<span class="wmark' + (worship ? ' on' : '') + '" aria-hidden="true"></span>' +
        '</button>';
    }).join('');

    el('#wkRange').textContent = '이번 주 · ' + CQ.weekRangeLabel(CQ.state.weekStart);
    el('#wkTotal').textContent = total + '장';
    el('#wkTotal').classList.toggle('on', total > 0);
    el('#wkSummary').innerHTML =
      '<span>이번 주 <b>' + readDays + '</b>일</span>' +
      '<span>성경 <b>' + chapters + '</b>장</span>' +
      '<span>가정예배 <b>' + worshipDays + '</b>일</span>';
    el('#wkHint').textContent = me()
      ? '날짜를 누르면 그날 기록을 고칠 수 있어요'
      : '먼저 오른쪽 위에서 내 이름을 골라 주세요';
  }

  /* --------------------------------------------------------------- 동작 */
  function selectDay(day) {
    if (day === st.day) return;
    st.day = day;
    paint();
    var card = st.el.querySelector('.card');
    if (card) {
      var box = card.getBoundingClientRect();
      if (box.top < 0) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function bump(delta) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var day = st.day;
    var v = shown(day);
    var next;
    if (delta > 0) {
      if (v.extra >= 150) { CQ.toast('한 날 150장까지만 셀 수 있어요'); return; }
      next = { mask: v.mask, extra: v.extra + 1, sunday: v.sunday };
    } else if (v.extra > 0) {
      next = { mask: v.mask, extra: v.extra - 1, sunday: v.sunday };
    } else if (v.mask) {
      // 가정예배로 읽은 5장 — 높은 장부터 하나씩 끈다
      next = { mask: clearHighest(v.mask), extra: 0, sunday: v.sunday };
    } else {
      return;
    }
    if (next.extra !== v.extra && CQ.DB.supportsExtra && !CQ.DB.supportsExtra()) {
      if (!st.warned) {
        st.warned = true;
        CQ.toast('따로 읽은 장수는 Supabase에 칸을 만들면 저장돼요');
      }
      return;
    }
    pending[day] = next;
    if (queue.indexOf(day) < 0) queue.push(day);
    paint();
    flush();
  }

  /* 누른 값을 먼저 보여 주고, 저장은 날짜별로 하나씩 줄 세워 보낸다.
     연타해도 마지막 값이 남고, 실패하면 화면은 저장된 값으로 돌아간다. */
  async function flush() {
    if (st.saving) return;
    st.saving = true;
    try {
      while (queue.length) {
        var day = queue[0];
        var want = pending[day];
        if (!want) { queue.shift(); continue; }

        var row = rowOf(day);
        var saved = savedOf(row);
        if (sameValue(saved, want)) {
          delete pending[day];
          queue.shift();
          paint();
          continue;
        }

        try {
          await CQ.DB.saveCheck(Object.assign(row, {
            read_mask: want.mask, extra_chapters: want.extra, sunday_mask: want.sunday
          }));
          await CQ.refresh();
        } catch (err) {
          delete pending[day];
          queue.shift();
          paint();
          if (CQ.DB.supportsExtra && !CQ.DB.supportsExtra()) {
            st.warned = true;
            CQ.toast('따로 읽은 장수는 칸이 없어 저장하지 못했어요');
          } else if (CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
            CQ.toast('주일예배는 칸이 없어 저장하지 못했어요');
          } else {
            CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
          }
          return;
        }

        // 없는 칸만 빼고 저장됐으면 그 사실을 한 번 알려 준다
        if (want.sunday !== saved.sunday && CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
          if (!st.warnedSunday) {
            st.warnedSunday = true;
            CQ.toast('주일예배는 Supabase에 칸을 만들면 저장돼요');
          }
        }

        // 저장하는 사이에 더 눌렀으면 그 값으로 한 번 더 저장한다
        if (pending[day] && sameValue(pending[day], want)) {
          delete pending[day];
          queue.shift();
        }
        paint();
      }
    } finally {
      st.saving = false;
    }
  }

  async function toggleWorship() {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var day = st.day;
    var row = rowOf(day);
    var v = shown(day);                 // 아직 저장 안 된 장수·주일 체크도 함께 지킨다
    var on = !row.worship_done;
    try {
      await CQ.DB.saveCheck(Object.assign(row, {
        read_mask: v.mask, extra_chapters: v.extra, sunday_mask: v.sunday, worship_done: on
      }));
      await CQ.refresh();
      CQ.toast(on ? '가정예배 체크 ✓' : '가정예배 체크를 풀었어요');
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
    }
  }

  /* 주일예배 토글 — 날짜와 상관없이 이번 주 주일 줄에 남긴다 */
  function toggleSunday(bit) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    if (CQ.DB.supportsSunday && !CQ.DB.supportsSunday()) {
      if (!st.warnedSunday) {
        st.warnedSunday = true;
        CQ.toast('주일예배는 Supabase에 칸을 만들면 저장돼요');
      }
      paint();
      return;
    }
    var day = sundayDay();
    var v = shown(day);
    var next = { mask: v.mask, extra: v.extra, sunday: (v.sunday ^ bit) & 7 };
    pending[day] = next;
    if (queue.indexOf(day) < 0) queue.push(day);
    paint();
    flush();
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.bible = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); },
    reset: function () { st.day = CQ.today(); }
  };
})(window.CQ);
