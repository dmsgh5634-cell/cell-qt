/* ==========================================================================
   탭 2 — 성경 (월간 달력 · 오늘 읽은 장수 · 가정예배 기록)
   --------------------------------------------------------------------------
   `오늘의 큐티` 미니앱의 달력 화면과 같은 모양으로 맞췄습니다.
     위 : 이번 달 달력 (날짜마다 큐티 완료 점 · 읽은 장수 · 가정예배 표시) + 콤팩트 통계
     아래: 고른 날의 체크 카드 (− 장 + · 가정예배)

   구역 앱은 사람마다 자기 기록만 다룹니다 — 달력도 체크 카드도 지금 고른
   내 이름(CQ.state.me)의 기록만 보여 주고 고칩니다.
   (구역 전체 가정예배 인원은 아래 카드에 '몇/몇명'으로만 안내합니다)

   저장은 나눔 탭과 같은 daily_checks 한 줄입니다.
     총 장수 = popcount(read_mask) + extra_chapters
   `오늘의 큐티` 미니앱도 같은 두 칸(과 qt_done · worship_done)을 쓰므로 숫자가 늘 같습니다.
     +  : extra_chapters + 1
     −  : extra_chapters 가 있으면 하나 줄이고,
          없으면 read_mask 의 가장 높은 비트를 끈다 (0장까지 막힘없이)
     숫자 직접 입력 : fromTotal(장수, read_mask) — 지금 비트는 되도록 두고,
          모자라면(지금 비트 수보다 적으면) 높은 비트부터 끄고, 남으면 extra_chapters 로.
          어느 경우든 popcount(read_mask) + extra_chapters 가 입력한 장수와 같아집니다.

   날짜 기준: 이 탭의 기록 날짜는 새벽 4시까지 전날로 셉니다(미니앱과 같게).
   웹앱 전체(주 시작·나눔 탭)는 자정 기준 그대로입니다.

   주일예배(1부·2부·저녁) 체크는 `출석` 탭이 맡습니다 — 저장할 때 그 칸(sunday_mask)은
   읽어 둔 값을 그대로 함께 보내 덮어쓰지 않습니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var WEEK_KO = ['일', '월', '화', '수', '목', '금', '토'];
  var FRESH_MS = 60000;      // 달력 자료를 이만큼은 다시 받지 않는다 (30초 새로고침마다 요청하지 않도록)
  var MAX_EXTRA = 150;

  var st = {
    el: null,
    month: null,        // 보고 있는 달 { y, m(0~11) }
    day: null,          // 고친 날 (없으면 안내 카드)
    rows: [],           // 달력 기간에 받아 온 daily_checks (구역원 전부)
    index: {},          // 'member|day' → 그 줄
    range: null,        // { start, end, key } 받아 둔 기간
    loadedAt: 0,
    error: '',
    saving: false,
    warned: false,
    numOpenedAt: 0     // 직접 입력 창을 연 시각 — 여는 두 번째 탭이 바로 닫지 않게
  };

  var pending = {};     // day -> { mask, extra, sunday, worship }  화면에 먼저 보여 주고 저장은 뒤따라
  var queue = [];       // 저장할 날짜 (누른 순서대로 하나씩)
  var inflight = null;  // 달력 자료를 받는 중인 약속

  function me() { return CQ.state.me; }

  /* 성경 장수는 미니앱과 같은 기준 — 새벽 4시까지는 전날로 센다. */
  function today() {
    var d = new Date();
    if (d.getHours() < 4) d.setDate(d.getDate() - 1);
    return CQ.ymd(d);
  }

  /* --------------------------------------------------------------- 날짜 */
  function ymd(y, m, d) { return CQ.ymd(new Date(y, m, d)); }
  function monthOf(day) {
    var d = CQ.parseYmd(day);
    return { y: d.getFullYear(), m: d.getMonth() };
  }
  function sameMonth(a, b) { return a.y === b.y && a.m === b.m; }
  function inMonth(day, mon) { return sameMonth(monthOf(day), mon); }
  function shiftMonths(mon, delta) {
    var d = new Date(mon.y, mon.m + delta, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  }
  function monthFirst(mon) { return ymd(mon.y, mon.m, 1); }
  function monthLast(mon) { return ymd(mon.y, mon.m, new Date(mon.y, mon.m + 1, 0).getDate()); }

  /* 달력에 필요한 기간 — 이번 달 + (이번 달이 걸치지 않으면) 지금 주.
     이번 주 장수 통계와 지난달 말·이번달 초 기록이 비지 않게 함께 받습니다. */
  function rangeFor(mon) {
    var start = monthFirst(mon);
    var end = monthLast(mon);
    var weekStart = CQ.state.weekStart || CQ.weekStartOf(today());
    var weekEnd = CQ.weekEndOf(weekStart);
    if (weekStart < start) start = weekStart;
    if (weekEnd > end) end = weekEnd;
    return { start: start, end: end, key: mon.y + '-' + mon.m };
  }

  /* --------------------------------------------------------------- 값 */
  function blank(day) {
    return {
      member_id: me(), day: day, qt_done: false, read_mask: 0,
      worship_done: false, extra_chapters: 0, sunday_mask: 0
    };
  }
  function rowOf(day, memberId) {
    var id = memberId || me();
    if (!id || !day) return null;
    var hit = st.index[id + '|' + day];
    if (hit) return hit;
    return CQ.state.checkFor(id, day);      // 아직 못 받았으면 이번 주 자료에서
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
  /* 직접 입력한 총 장수 → { mask, extra }
     - read_mask 의 비트는 큐티·부부 앱이 읽은 장 표시로 켜 둔 것이라 되도록 건드리지 않는다.
     - 입력 장수가 지금 비트 수(popcount)보다 적을 때만, 높은 비트부터 끈다(− 버튼과 같은 순서).
     - 남는 장수는 extra_chapters 에 넣는다(+ 버튼과 같은 방식, 0~MAX_EXTRA).
     합이 늘 입력한 장수와 같아진다. */
  function maxTotalFor(mask) { return popcount((Number(mask) || 0) & 31) + MAX_EXTRA; }
  function fromTotal(total, mask) {
    var cur = (Number(mask) || 0) & 31;
    var pop = popcount(cur);
    var t = Math.floor(Number(total) || 0);
    if (t < 0) t = 0;
    if (t > pop + MAX_EXTRA) t = pop + MAX_EXTRA;
    if (t === 0) return { mask: 0, extra: 0 };
    if (t < pop) {
      var keep = 0, left = t;
      for (var i = 0; i < 5 && left > 0; i++) {
        if ((cur >> i) & 1) { keep |= (1 << i); left--; }
      }
      return { mask: keep, extra: 0 };
    }
    return { mask: cur, extra: t - pop };
  }
  function savedOf(row) {
    if (!row) return { mask: 0, extra: 0, sunday: 0, worship: false };
    return {
      mask: (Number(row.read_mask) || 0) & 31,
      extra: Number(row.extra_chapters) || 0,
      sunday: Number(row.sunday_mask) || 0,
      worship: Boolean(row.worship_done)
    };
  }
  function sameValue(a, b) {
    return a.mask === b.mask && a.extra === b.extra &&
      a.sunday === b.sunday && a.worship === b.worship;
  }
  // 화면에 보이는 값 — 저장이 끝나기 전에는 누른 값을 그대로 보여 준다
  function shown(day) { return pending[day] || savedOf(rowOf(day)); }
  function chaptersOf(day) {
    var v = shown(day);
    return popcount(v.mask) + v.extra;
  }
  function qtDoneOf(day) {
    var row = rowOf(day);
    return Boolean(row && row.qt_done);
  }
  function worshipOf(day) { return Boolean(shown(day).worship); }
  function worshipCountOf(day) {
    var n = 0;
    st.rows.forEach(function (r) { if (r.day === day && r.worship_done) n++; });
    return n;
  }
  function weekDays() { return CQ.weekDays(CQ.state.weekStart || CQ.weekStartOf(today())); }
  function weekChapters() {
    return weekDays().reduce(function (sum, d) { return sum + chaptersOf(d); }, 0);
  }
  function covered(day) {
    return Boolean(st.range && st.loadedAt && day >= st.range.start && day <= st.range.end);
  }

  /* ------------------------------------------------------------- 자료 받기 */
  function rebuildIndex() {
    var idx = {};
    st.rows.forEach(function (r) {
      if (r && r.member_id && r.day) idx[r.member_id + '|' + r.day] = r;
    });
    st.index = idx;
  }
  function upsertLocal(row) {
    if (!row || !row.day) return;
    var hit = false;
    for (var i = 0; i < st.rows.length; i++) {
      if (st.rows[i].member_id === row.member_id && st.rows[i].day === row.day) {
        st.rows[i] = Object.assign({}, st.rows[i], row);
        hit = true;
        break;
      }
    }
    if (!hit) st.rows.push(Object.assign({}, row));
    rebuildIndex();
  }

  /* 보고 있는 달(+이번 주)의 기록을 받아 둡니다.
     한 번 받은 기간은 FRESH_MS 동안 다시 묻지 않아 30초 새로고침마다 요청하지 않습니다. */
  function ensureRange(force) {
    if (!st.month) st.month = monthOf(today());
    var rg = rangeFor(st.month);
    if (!force && st.range && st.range.key === rg.key && !st.error &&
        Date.now() - st.loadedAt < FRESH_MS) {
      return Promise.resolve(true);
    }
    if (inflight && inflight.key === rg.key) return inflight.promise;

    var promise = CQ.DB.checks(rg.start, rg.end).then(function (rows) {
      // 받는 사이에 다른 달로 넘어갔으면 그대로 버린다
      var now = rangeFor(st.month);
      if (now.key !== rg.key) return false;
      st.rows = (rows || []).filter(function (r) { return r && r.member_id && r.day; });
      st.range = rg;
      st.loadedAt = Date.now();
      st.error = '';
      rebuildIndex();
      paint();
      return true;
    }).catch(function (err) {
      st.error = (err && err.message) ? err.message : '기록을 불러오지 못했어요';
      paint();
      return false;
    }).then(function (ok) {
      if (inflight && inflight.promise === promise) inflight = null;
      return ok;
    });

    inflight = { key: rg.key, promise: promise };
    return promise;
  }

  /* --------------------------------------------------------------- 그리기 */
  function render(container) {
    st.el = container;
    container.innerHTML =
      '<div class="card mo-card">' +
        '<div class="mo-head">' +
          '<div class="mo-month" id="moMonth">-</div>' +
          '<div class="mo-nav">' +
            '<button class="mo-nav-btn" id="moPrev" type="button" aria-label="이전 달">‹</button>' +
            '<button class="mo-nav-btn" id="moNext" type="button" aria-label="다음 달">›</button>' +
          '</div>' +
        '</div>' +
        '<div class="mo-legend">' +
          '<span class="lg"><i class="dot" aria-hidden="true"></i>큐티</span>' +
          '<span class="lg">🏠 가정예배</span>' +
          '<span class="lg">숫자 말씀(장)</span>' +
        '</div>' +
        '<div class="mo-weekdays" aria-hidden="true">' +
          '<span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span>' +
        '</div>' +
        '<div class="mo-grid" id="moGrid"></div>' +
        '<div class="mo-stats" id="moStats"></div>' +
        '<div class="mo-error hidden" id="moErr"></div>' +
      '</div>' +
      '<div class="card mo-today" id="moToday"></div>' +
      /* 숫자를 누르면 뜨는 직접 입력 창 — paint() 가 건드리지 않게 카드 밖에 둔다 */
      '<div class="num-pop hidden" id="moNumPop" role="dialog" aria-modal="true" aria-labelledby="moNumTitle">' +
        '<div class="num-pop-backdrop" data-num-cancel></div>' +
        '<form class="num-pop-card" id="moNumForm" novalidate>' +
          '<div class="num-pop-head">' +
            '<h3 class="num-pop-title" id="moNumTitle">읽은 장수 입력</h3>' +
            '<div class="num-pop-sub" id="moNumSub"></div>' +
          '</div>' +
          '<div class="num-pop-field">' +
            '<input class="num-pop-input" id="moNumInput" type="text" inputmode="numeric" pattern="[0-9]*"' +
              ' maxlength="3" enterkeyhint="done" autocomplete="off" autocorrect="off"' +
              ' autocapitalize="off" spellcheck="false" aria-label="읽은 장수" aria-describedby="moNumMsg">' +
            '<span class="num-pop-unit" aria-hidden="true">장</span>' +
          '</div>' +
          '<p class="num-pop-msg" id="moNumMsg" role="status" aria-live="polite"></p>' +
          '<div class="num-pop-actions">' +
            '<button class="btn" type="button" data-num-cancel>취소</button>' +
            '<button class="btn btn-primary" type="submit">저장</button>' +
          '</div>' +
        '</form>' +
      '</div>';

    container.addEventListener('click', function (event) {
      if (event.target.closest('#moStepVal')) { openNumInput(); return; }
      if (event.target.closest('[data-num-cancel]')) {
        // 열자마자 0.35초 안에 바깥을 누르는 건 방금 누른 두 번째 탭일 수 있어 그냥 둔다
        if (event.target.closest('.num-pop-backdrop') && Date.now() - st.numOpenedAt < 320) return;
        closeNumInput();
        return;
      }

      var nav = event.target.closest('#moPrev, #moNext');
      if (nav) { shiftMonth(nav.id === 'moNext' ? 1 : -1); return; }

      var cell = event.target.closest('[data-day]');
      if (cell && !cell.disabled) { pickDay(cell.getAttribute('data-day')); return; }

      var step = event.target.closest('[data-bump]');
      if (step) { bump(Number(step.getAttribute('data-bump'))); return; }

      if (event.target.closest('#moWorship')) { toggleWorship(); return; }
      if (event.target.closest('[data-goto-today]')) { goToday(); return; }
    });

    var numForm = container.querySelector('#moNumForm');
    if (numForm) {
      numForm.addEventListener('submit', function (event) {
        event.preventDefault();
        submitNumInput();
      });
    }
    var numInputEl = container.querySelector('#moNumInput');
    if (numInputEl) {
      // 숫자만 남기고 앞의 쓸데없는 0은 지운다 (붙여넣기·자판 대비)
      numInputEl.addEventListener('input', function () {
        var clean = String(numInputEl.value || '').replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '').slice(0, 3);
        if (clean !== numInputEl.value) numInputEl.value = clean;
        setNumMsg('');
      });
    }
    container.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeNumInput();
    });

    st.month = monthOf(today());
    st.day = today();
    paint();
    ensureRange();
  }

  function el(sel) { return st.el ? st.el.querySelector(sel) : null; }

  function paint() {
    if (!st.el) return;
    var t = today();
    var tMon = monthOf(t);
    if (!st.month) st.month = tMon;
    // 오늘이 있는 달로 돌아오면 다시 오늘을 골라 둔다
    if (!st.day && sameMonth(st.month, tMon)) st.day = t;
    if (st.day && !inMonth(st.day, st.month)) st.day = null;

    var monthEl = el('#moMonth');
    if (monthEl) monthEl.textContent = st.month.y + '년 ' + (st.month.m + 1) + '월';

    var nextEl = el('#moNext');
    if (nextEl) {
      var past = st.month.y < tMon.y || (st.month.y === tMon.y && st.month.m < tMon.m);
      nextEl.disabled = !past;
    }

    var grid = el('#moGrid');
    if (grid) grid.innerHTML = gridHtml();
    var stats = el('#moStats');
    if (stats) stats.innerHTML = statsHtml();
    var card = el('#moToday');
    if (card) card.innerHTML = checkHtml();

    var err = el('#moErr');
    if (err) {
      err.classList.toggle('hidden', !st.error);
      err.textContent = st.error ? st.error + ' · 잠시 뒤 다시 열어 주세요' : '';
    }
  }

  function gridHtml() {
    var mon = st.month;
    var first = new Date(mon.y, mon.m, 1).getDay();
    var last = new Date(mon.y, mon.m + 1, 0).getDate();
    var t = today();
    var out = '';
    var i;

    for (i = 0; i < first; i++) out += '<span class="mo-blank" aria-hidden="true"></span>';

    for (var d = 1; d <= last; d++) {
      var day = ymd(mon.y, mon.m, d);
      var dow = new Date(mon.y, mon.m, d).getDay();
      var n = chaptersOf(day);
      var qt = qtDoneOf(day);
      var wh = worshipOf(day);
      var future = day > t;
      var cls = 'mo-day';
      if (dow === 0) cls += ' sun';
      if (dow === 6) cls += ' sat';
      if (n > 0 || qt || wh) cls += ' has';
      if (day === t) cls += ' today';
      if (day === st.day) cls += ' sel';
      if (future) cls += ' future';

      var label = CQ.koDate(day) + (qt ? ', 큐티 완료' : '') +
        (n ? ', 말씀 ' + n + '장' : '') + (wh ? ', 가정예배 드림' : '');

      out += '<button class="' + cls + '" type="button" data-day="' + day + '"' +
        (future ? ' disabled' : '') +
        ' aria-pressed="' + (day === st.day ? 'true' : 'false') + '"' +
        ' aria-label="' + CQ.esc(label) + '">' +
        '<span class="d-num">' + d + '</span>' +
        '<span class="d-mid" aria-hidden="true">' +
          '<span class="d-dot' + (qt ? ' on' : '') + '"></span>' +
          (wh ? '<span class="d-wh">🏠</span>' : '') +
        '</span>' +
        '<span class="d-ch">' + (n > 0 ? n : '') + '</span>' +
      '</button>';
    }
    return out;
  }

  function statsHtml() {
    var mon = st.month;
    var tMon = monthOf(today());
    var same = sameMonth(mon, tMon);
    var word = same ? '이번 달' : (mon.m + 1) + '월';
    var last = new Date(mon.y, mon.m + 1, 0).getDate();
    var qtDays = 0;
    var chTotal = 0;
    var whCount = 0;

    for (var d = 1; d <= last; d++) {
      var day = ymd(mon.y, mon.m, d);
      if (qtDoneOf(day)) qtDays++;
      chTotal += chaptersOf(day);
      if (worshipOf(day)) whCount++;
    }

    var box = function (label, value) {
      return '<div class="mo-stat"><span>' + label + '</span><b>' + value + '</b></div>';
    };
    return box('이번 주', weekChapters() + '장') +
      box(word + ' 큐티', qtDays + '일') +
      box(word + ' 말씀', chTotal + '장') +
      box(word + ' 가정예배', whCount + '회');
  }

  function checkHtml() {
    if (!me()) {
      return '<div class="mo-today-head"><div class="mo-today-label">말씀 읽기 · 가정예배</div></div>' +
        '<div class="mo-today-foot">먼저 오른쪽 위에서 내 이름을 골라 주세요</div>';
    }
    if (!st.day) {
      return '<div class="mo-today-head"><div class="mo-today-label">말씀 읽기 · 가정예배</div>' +
          '<button class="btn btn-sm" data-goto-today type="button">오늘 기록하기</button></div>' +
        '<div class="mo-today-foot">달력에서 날짜를 누르면 그날 기록을 고칠 수 있어요</div>';
    }

    var day = st.day;
    var isToday = day === today();
    var v = shown(day);
    var total = popcount(v.mask) + v.extra;
    var on = v.worship;
    var member = CQ.state.memberById(me());
    var color = CQ.memberColor(member);
    var members = CQ.state.members.length;
    var done = worshipCountOf(day);
    var md = CQ.slashMd(day);

    var title = isToday
      ? '오늘 말씀 읽기 · 가정예배'
      : (CQ.parseYmd(day).getMonth() + 1) + '월 ' + CQ.parseYmd(day).getDate() + '일 (' +
        WEEK_KO[CQ.parseYmd(day).getDay()] + ') 기록';

    return '<div class="mo-today-head">' +
        '<div class="mo-today-label">' + CQ.esc(title) +
          (isToday ? ' <span class="md">(' + md + ')</span>' : '') + '</div>' +
        (isToday ? '' : '<button class="btn btn-sm" data-goto-today type="button">오늘로</button>') +
      '</div>' +
      '<div class="mo-who-row">' +
        '<span class="mo-who"><i style="background:' + color + '" aria-hidden="true"></i>' +
          CQ.esc(member ? member.name : '') + '</span>' +
        '<span class="mo-week-total">이번 주 총 <b>' + weekChapters() + '장</b></span>' +
      '</div>' +
      '<div class="mo-step-row">' +
        '<div class="mo-step">' +
          '<button class="mo-step-btn" type="button" data-bump="-1" aria-label="읽은 장수 줄이기"' +
            (total === 0 ? ' disabled' : '') + '>−</button>' +
          '<button class="mo-step-val' + (total > 0 ? ' on' : '') + '" id="moStepVal" type="button"' +
            ' aria-haspopup="dialog" aria-label="읽은 장수 ' + total + '장, 눌러서 직접 입력" title="눌러서 장수 직접 입력">' +
            total + '<small>장</small></button>' +
          '<button class="mo-step-btn" type="button" data-bump="1" aria-label="읽은 장수 늘리기"' +
            (v.extra >= MAX_EXTRA ? ' disabled' : '') + '>+</button>' +
        '</div>' +
        '<button class="mo-worship" type="button" id="moWorship" role="switch" aria-checked="' +
          (on ? 'true' : 'false') + '">🏠 가정예배' + (on ? ' ✓' : '') + '</button>' +
      '</div>' +
      '<div class="mo-today-foot">' +
        (members ? '우리 구역 가정예배 <b>' + done + '/' + members + '</b>명' : '') +
      '</div>';
  }

  /* ------------------------------------------------ 읽은 장수 직접 입력 창 */
  function setNumMsg(text) {
    var m = el('#moNumMsg');
    if (m) m.textContent = text || '';
  }

  function openNumInput() {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    if (!st.day) return;
    var pop = el('#moNumPop'), input = el('#moNumInput'), sub = el('#moNumSub');
    if (!pop || !input) return;
    var v = shown(st.day);
    var total = popcount(v.mask) + v.extra;
    var max = maxTotalFor(v.mask);
    var p = CQ.parseYmd(st.day);
    var isToday = st.day === today();
    if (sub) {
      sub.textContent = (isToday ? '오늘' : (p.getMonth() + 1) + '월 ' + p.getDate() + '일 (' + WEEK_KO[p.getDay()] + ')') +
        ' · 0~' + max + '장';
    }
    input.value = String(total);
    setNumMsg('');
    st.numOpenedAt = Date.now();
    pop.classList.remove('hidden');
    // 누른 그 순간에 포커스를 줘야 아이폰에서 숫자 키패드가 바로 올라온다
    try { input.focus(); input.select(); } catch (err) { /* ignore */ }
  }

  function closeNumInput() {
    var pop = el('#moNumPop'), input = el('#moNumInput');
    if (pop) pop.classList.add('hidden');
    if (input) { try { input.blur(); } catch (err) { /* ignore */ } }
  }

  async function submitNumInput() {
    if (!me()) { closeNumInput(); CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var day = st.day;
    var input = el('#moNumInput');
    if (!day || !input) return;
    var raw = String(input.value || '').replace(/[^0-9]/g, '');
    if (!raw.length) {
      setNumMsg('장수를 숫자로 입력해 주세요');
      try { input.focus(); } catch (err) { /* ignore */ }
      return;
    }
    var total = parseInt(raw, 10);
    var v = shown(day);
    if (total > maxTotalFor(v.mask)) {
      setNumMsg('한 날 ' + maxTotalFor(v.mask) + '장까지만 입력할 수 있어요');
      try { input.focus(); } catch (err) { /* ignore */ }
      return;
    }

    if (!covered(day)) {
      await ensureRange(true);
      if (!covered(day)) {
        setNumMsg('그날 기록을 불러오지 못했어요. 잠시 뒤 다시 해 주세요');
        return;
      }
      v = shown(day);
      if (total > maxTotalFor(v.mask)) {
        setNumMsg('한 날 ' + maxTotalFor(v.mask) + '장까지만 입력할 수 있어요');
        try { input.focus(); } catch (err) { /* ignore */ }
        return;
      }
    }

    var mapped = fromTotal(total, v.mask);
    var cur = popcount(v.mask) + v.extra;
    closeNumInput();
    if (total === cur && mapped.mask === v.mask && mapped.extra === v.extra) { paint(); return; }

    if (mapped.extra !== v.extra && CQ.DB.supportsExtra && !CQ.DB.supportsExtra()) {
      CQ.toast('따로 읽은 장수는 Supabase에 칸을 만들면 저장돼요');
      return;
    }

    pending[day] = { mask: mapped.mask, extra: mapped.extra, sunday: v.sunday, worship: v.worship };
    if (queue.indexOf(day) < 0) queue.push(day);
    paint();
    CQ.toast(total > 0 ? '읽은 장수를 ' + total + '장으로 저장했어요' : '읽은 장수를 0장으로 비웠어요');
    flush();
  }

  /* --------------------------------------------------------------- 동작 */
  function shiftMonth(delta) {
    var tMon = monthOf(today());
    var next = shiftMonths(st.month, delta);
    if (next.y > tMon.y || (next.y === tMon.y && next.m > tMon.m)) return;   // 앞으로는 가지 않는다
    st.month = next;
    st.day = sameMonth(next, tMon) ? today() : null;
    paint();
    ensureRange();
  }

  function goToday() {
    st.month = monthOf(today());
    st.day = today();
    paint();
    ensureRange();
  }

  function pickDay(day) {
    if (day === st.day) return;
    st.day = day;
    paint();
    var card = el('#moToday');
    if (!card) return;
    var box = card.getBoundingClientRect();
    if (box.bottom > window.innerHeight - 8) {
      card.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }

  async function bump(delta) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var day = st.day;
    if (!day) return;

    if (!covered(day)) {
      await ensureRange(true);
      if (!covered(day)) { CQ.toast('그날 기록을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요'); return; }
    }

    var v = shown(day);
    var next;
    if (delta > 0) {
      if (v.extra >= MAX_EXTRA) { CQ.toast('한 날 ' + MAX_EXTRA + '장까지만 셀 수 있어요'); return; }
      next = { mask: v.mask, extra: v.extra + 1, sunday: v.sunday, worship: v.worship };
    } else if (v.extra > 0) {
      next = { mask: v.mask, extra: v.extra - 1, sunday: v.sunday, worship: v.worship };
    } else if (v.mask) {
      // 가정예배로 읽은 5장 — 높은 장부터 하나씩 끈다
      next = { mask: clearHighest(v.mask), extra: 0, sunday: v.sunday, worship: v.worship };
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

  async function toggleWorship() {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var day = st.day;
    if (!day) return;

    if (!covered(day)) {
      await ensureRange(true);
      if (!covered(day)) { CQ.toast('그날 기록을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요'); return; }
    }

    var v = shown(day);
    var on = !v.worship;
    pending[day] = { mask: v.mask, extra: v.extra, sunday: v.sunday, worship: on };
    if (queue.indexOf(day) < 0) queue.push(day);
    paint();
    CQ.toast(on ? '가정예배 체크 ✓' : '가정예배 체크를 풀었어요');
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

        var row = rowOf(day) || blank(day);
        if (sameValue(savedOf(row), want)) {
          delete pending[day];
          queue.shift();
          paint();
          continue;
        }

        try {
          var body = Object.assign({}, row, {
            read_mask: want.mask,
            extra_chapters: want.extra,
            sunday_mask: want.sunday,
            worship_done: want.worship
          });
          await CQ.DB.saveCheck(body);
          upsertLocal(body);
          await CQ.refresh();
        } catch (err) {
          delete pending[day];
          queue.shift();
          paint();
          if (CQ.DB.supportsExtra && !CQ.DB.supportsExtra()) {
            st.warned = true;
            CQ.toast('따로 읽은 장수는 칸이 없어 저장하지 못했어요');
          } else {
            CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
          }
          return;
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

  CQ.panes = CQ.panes || {};
  CQ.panes.bible = {
    render: render,
    onShow() { paint(); ensureRange(); },
    refresh() { paint(); ensureRange(); },
    reset: function () {
      st.month = monthOf(today());
      st.day = today();
      ensureRange(true);
    }
  };
})(window.CQ);
