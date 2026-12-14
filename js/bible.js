/* ==========================================================================
   탭 2 — 오늘 성경 (하루 5장)
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};

  var st = {
    data: null,
    date: null,
    idx: 0,
    trans: CQ.storeGet('cq_bib_trans', 'modern') || 'modern',
    cues: null,
    player: null,
    el: null,
    loading: false,
    error: null,
    lastScrollAt: 0
  };

  ['touchmove', 'wheel'].forEach(function (evt) {
    window.addEventListener(evt, function () { st.lastScrollAt = Date.now(); }, { passive: true });
  });

  function me() { return CQ.state.me; }
  function checkRow() {
    return CQ.state.checkFor(me(), st.date) || {
      member_id: me(), day: st.date, qt_done: false, read_mask: 0, worship_done: false, extra_chapters: 0
    };
  }
  function isRead(i) { return Boolean((checkRow().read_mask >> i) & 1); }
  function readCount() {
    var mask = checkRow().read_mask || 0;
    var n = 0;
    for (var i = 0; i < 5; i++) if ((mask >> i) & 1) n++;
    return n;
  }

  /* 오늘 따로 읽은 성경(+/-)
     ------------------------------------------------------------------
     누르면 화면 숫자가 먼저 바뀌고(extraTarget), 저장은 뒤따라갑니다.
     저장이 끝나면 서버 값(extraRow().extra_chapters)을 그대로 바라봅니다.
     저장에 실패하면 숫자는 저장된 값으로 돌아갑니다.
     날짜는 화면에 뜬 성경 날짜(st.date)에 붙이되, 그 날짜가 이번 주 밖이면
     (월요일 새벽처럼 아직 오늘 자료가 없을 때) 오늘 날짜에 붙입니다.
     그래야 나눔 탭 주간 현황에서 빠지지 않습니다. */
  var extraTarget = null;      // 저장을 기다리는 표시값. null이면 서버 값을 그대로 보여 준다
  var extraSaving = false;
  var extraWarned = false;

  function extraDay() {
    var ws = CQ.state.weekStart;
    var we = CQ.weekEndOf(ws);
    return (st.date && st.date >= ws && st.date <= we) ? st.date : CQ.today();
  }
  function extraRow() {
    var day = extraDay();
    return CQ.state.checkFor(me(), day) || {
      member_id: me(), day: day, qt_done: false, read_mask: 0, worship_done: false, extra_chapters: 0
    };
  }
  function serverExtra() { return Number(extraRow().extra_chapters) || 0; }
  function extraCount() { return extraTarget === null ? serverExtra() : extraTarget; }
  // 가정예배 5장 진도는 화면에 뜬 날짜의 것 — 날짜가 다르면 합계에서 빼고 따로 읽은 장만 센다
  function planReadCount() { return st.date === extraDay() ? readCount() : 0; }
  function totalCount() { return planReadCount() + extraCount(); }

  async function loadData() {
    if (st.loading) return;
    st.loading = true;
    st.error = null;
    try {
      var base = (cfg.DATA_BASE || 'data') + '/bible/';
      var index = null;
      try { index = await CQ.fetchJSON(base + 'index.json'); } catch (err) { index = null; }
      var dates = (index && index.dates) || [];
      var today = CQ.today();
      var candidates = [];
      if (dates.indexOf(today) >= 0) candidates.push(today);
      dates.forEach(function (d) { if (candidates.indexOf(d) < 0) candidates.push(d); });
      if (!candidates.length) candidates = [today];

      var entry = null;
      for (var i = 0; i < candidates.length && i < 4; i++) {
        try {
          entry = await CQ.fetchJSON(base + candidates[i] + '.json');
          st.date = candidates[i];
          break;
        } catch (err) { entry = null; }
      }
      if (!entry) throw new Error('성경 본문을 찾지 못했어요');
      extraTarget = null;                      // 날짜·자료가 새로 잡히면 서버 값부터 다시 본다
      st.data = entry;
      st.idx = 0;
      st.cues = null;
      try {
        st.cues = await CQ.fetchJSON((cfg.AUDIO_BASE || 'audio') + '/bible-' + st.date + '.cues.json');
      } catch (err) { st.cues = null; }
    } catch (err) {
      st.error = err && err.message ? err.message : '자료를 불러오지 못했어요';
    } finally {
      st.loading = false;
      paint();
    }
  }

  function render(container) {
    st.el = container;
    container.innerHTML =
      '<div class="card">' +
        '<div class="kicker" id="bbDate">불러오는 중…</div>' +
        '<h2 class="card-title" id="bbTitle">오늘 성경</h2>' +
        '<div class="qt-tools">' +
          '<div class="seg" id="bbTrans">' +
            '<button type="button" data-v="modern">현대어</button>' +
            '<button type="button" data-v="legacy">개역한글</button>' +
          '</div>' +
          '<span class="chip" id="bbProgress">0/5장</span>' +
          '<span class="chip gold hidden" id="bbStale">최근 자료</span>' +
        '</div>' +
        '<div class="divider"></div>' +
        '<div class="spread">' +
          '<div>' +
            '<div class="tiny muted">오늘 가정예배</div>' +
            '<div class="tiny faint" id="bbWorshipWho"></div>' +
          '</div>' +
          '<button class="btn btn-sm" id="bbWorship" type="button" role="switch" aria-checked="false">' +
            '함께 드렸어요</button>' +
        '</div>' +
        '<div class="divider"></div>' +
        '<div class="spread">' +
          '<div style="min-width:0">' +
            '<div class="tiny muted">오늘 따로 읽은 성경</div>' +
            '<div class="tiny faint" id="bbExtraHint">가정예배 5장과 따로 더 읽은 장</div>' +
          '</div>' +
          '<div class="stepper">' +
            '<button class="step-btn" id="bbExtraMinus" type="button" aria-label="따로 읽은 장 줄이기">−</button>' +
            '<span class="step-val" id="bbExtraVal">0장</span>' +
            '<button class="step-btn" id="bbExtraPlus" type="button" aria-label="따로 읽은 장 늘리기">+</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="card" style="padding:12px 10px 8px">' +
        '<div class="bible-chips" id="bbChips"></div>' +
        '<div id="bbPlayer" style="margin-top:8px"></div>' +
      '</div>' +
      '<div class="card" id="bbBody"></div>';

    st.player = CQ.Player(container.querySelector('#bbPlayer'), {
      onCue: function (key) { highlight(key); },
      onEnded: function () { onChapterAudioEnd(); }
    });

    container.querySelector('#bbTrans').addEventListener('click', function (event) {
      var btn = event.target.closest('button[data-v]');
      if (!btn) return;
      st.trans = btn.dataset.v;
      CQ.storeSet('cq_bib_trans', st.trans);
      syncTrans();
      paintBody();
    });

    container.querySelector('#bbChips').addEventListener('click', function (event) {
      var btn = event.target.closest('.bchip');
      if (!btn) return;
      setChapter(Number(btn.dataset.i));
    });

    container.querySelector('#bbWorship').addEventListener('click', toggleWorship);
    container.querySelector('#bbExtraMinus').addEventListener('click', function () { bumpExtra(-1); });
    container.querySelector('#bbExtraPlus').addEventListener('click', function () { bumpExtra(1); });

    paint();
  }

  function syncTrans() {
    if (!st.el) return;
    st.el.querySelectorAll('#bbTrans button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.v === st.trans);
    });
  }

  function paint() {
    if (!st.el) return;
    syncTrans();
    var dateEl = st.el.querySelector('#bbDate');
    var titleEl = st.el.querySelector('#bbTitle');
    if (st.error) {
      dateEl.textContent = '자료 없음';
      titleEl.textContent = '성경 본문을 불러오지 못했어요';
      st.el.querySelector('#bbBody').innerHTML = '<div class="empty"><span class="big">📭</span>' +
        CQ.esc(st.error) + '<br><br><button class="btn btn-sm" id="bbRetry" type="button">다시 불러오기</button></div>';
      var retry = st.el.querySelector('#bbRetry');
      if (retry) retry.addEventListener('click', loadData);
      st.el.querySelector('#bbPlayer').classList.add('hidden');
      return;
    }
    if (!st.data) { dateEl.textContent = '불러오는 중…'; return; }

    dateEl.textContent = CQ.koDate(st.date) + (st.date === CQ.today() ? ' · 오늘' : '');
    titleEl.textContent = st.data.label || '오늘 성경';
    st.el.querySelector('#bbStale').classList.toggle('hidden', st.date === CQ.today());
    paintChips();
    paintWorship();
    paintExtra();
    paintBody();
  }

  function paintExtra() {
    if (!st.el) return;
    var val = st.el.querySelector('#bbExtraVal');
    if (!val) return;
    var n = extraCount();
    val.textContent = n + '장';
    val.classList.toggle('on', n > 0);
    var minus = st.el.querySelector('#bbExtraMinus');
    var plus = st.el.querySelector('#bbExtraPlus');
    if (minus) minus.disabled = n <= 0;
    if (plus) plus.disabled = n >= 150;
    var hint = st.el.querySelector('#bbExtraHint');
    if (hint) {
      var total = (st.data && st.data.chapters ? st.data.chapters.length : 5);
      hint.textContent = n > 0
        ? (st.date === extraDay()
            ? '오늘 성경 ' + planReadCount() + '/' + total + ' + 따로 ' + n + ' = 총 ' + totalCount() + '장'
            : '따로 ' + n + '장 · 오늘 합계 ' + totalCount() + '장')
        : '가정예배 ' + total + '장과 따로 더 읽은 장';
    }
  }

  function paintChips() {
    var host = st.el.querySelector('#bbChips');
    var chapters = st.data.chapters || [];
    host.innerHTML = chapters.map(function (ch, i) {
      var read = isRead(i);
      var cls = 'bchip' + (i === st.idx ? ' on' : '') + (read ? ' read' : '');
      return '<button class="' + cls + '" type="button" data-i="' + i + '">' +
        (read ? '<span class="tick">✓</span>' : '') +
        CQ.esc(ch.book + ' ' + ch.chapter) + '</button>';
    }).join('');
    var progress = st.el.querySelector('#bbProgress');
    var extra = extraCount();
    progress.textContent = extra > 0
      ? '총 ' + totalCount() + '장'
      : readCount() + '/' + chapters.length + '장';
    progress.title = '오늘 성경 ' + readCount() + '/' + chapters.length + '장' +
      (extra > 0 ? ' + 따로 ' + extra + '장' : '');
    progress.classList.toggle('on', totalCount() >= chapters.length);
  }

  function paintWorship() {
    var btn = st.el.querySelector('#bbWorship');
    var who = st.el.querySelector('#bbWorshipWho');
    var row = checkRow();
    var on = Boolean(row.worship_done);
    btn.className = 'btn btn-sm' + (on ? ' done' : '');
    btn.textContent = on ? '✓ 오늘 드렸어요' : '함께 드렸어요';
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    var total = CQ.state.members.length;
    var count = CQ.state.checks.filter(function (c) { return c.day === st.date && c.worship_done; }).length;
    who.textContent = total ? count + '/' + total + '명' : '';
  }

  function paintBody(autoplay) {
    var host = st.el.querySelector('#bbBody');
    var chapters = st.data.chapters || [];
    var ch = chapters[st.idx];
    if (!ch) { host.innerHTML = ''; return; }
    var read = isRead(st.idx);
    var html = '<div class="card-head" style="margin-bottom:8px">' +
      '<div class="reader-title" style="margin:0"><span class="num">' + (st.idx + 1) + '장</span>' +
      CQ.esc(ch.book + ' ' + ch.chapter + '장') + '</div>' +
      '<button class="btn btn-sm' + (read ? ' done' : '') + '" id="bbReadToggle" type="button" style="padding:5px 10px;font-size:12px">' +
      (read ? '✓ 읽음' : '읽음 체크') + '</button></div>';
    html += '<div class="bible-body">' + (ch.verses || []).map(function (v) {
      var text = st.trans === 'modern' && v.m ? v.m : v.t;
      return '<p class="bible-verse" data-cue="v' + v.v + '"><span class="vnum">' + v.v + '</span>' +
        CQ.esc(text) + '</p>';
    }).join('') + '</div>';
    html += '<div class="foot-nav" style="margin-top:14px">' +
      '<button class="btn" id="bbPrevCh" type="button"' + (st.idx === 0 ? ' disabled' : '') + '>⏮ 이전 장</button>' +
      '<button class="btn" id="bbNextCh" type="button"' + (st.idx >= chapters.length - 1 ? ' disabled' : '') + '>다음 장 ⏭</button>' +
      '</div>';
    host.innerHTML = html;

    host.querySelector('#bbReadToggle').addEventListener('click', function () { toggleChapter(st.idx); });
    host.querySelector('#bbPrevCh').addEventListener('click', function () { setChapter(st.idx - 1); });
    host.querySelector('#bbNextCh').addEventListener('click', function () { setChapter(st.idx + 1); });

    wireCues(host);
    setupAudio(Boolean(autoplay));
  }

  function wireCues(host) {
    var hasCues = st.cues && st.cues.cues && st.cues.cues[st.idx];
    host.querySelectorAll('.bible-verse[data-cue]').forEach(function (el) {
      if (!hasCues) return;
      el.classList.add('cue-tap');
      el.addEventListener('click', function () { st.player.jumpTo(el.dataset.cue); });
    });
  }

  function setChapter(i, opts) {
    var chapters = st.data.chapters || [];
    if (i < 0 || i >= chapters.length || i === st.idx) return;
    st.idx = i;
    paintChips();
    paintBody(Boolean(opts && opts.autoplay));
    var chips = st.el.querySelector('#bbChips');
    if (chips) chips.scrollTop = 0;
    // 장이 바뀌면 그 장 처음부터 보이게 — 재생 줄(칩+플레이어)이 화면 밖이면 끌어온다
    var playerCard = st.el.querySelector('#bbPlayer');
    if (playerCard) {
      var box = playerCard.getBoundingClientRect();
      if (box.top < 0 || box.top > window.innerHeight - 120) {
        playerCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function setupAudio(autoplay) {
    if (!st.player || !st.date) return;
    var files = (st.cues && st.cues.files) || [];
    var name = files[st.idx];
    if (!name) {
      st.player.load({ src: '', cues: [], resumeKey: '', note: '이 장은 음성이 아직 없어요' });
      st.player.fail('이 장은 음성이 아직 없어요');
      return;
    }
    var src = (cfg.AUDIO_BASE || 'audio') + '/' + name;
    var cues = (st.cues.cues && st.cues.cues[st.idx]) || [];
    var ch = st.data.chapters[st.idx];
    st.player.load({
      src: src,
      bounds: null,
      cues: cues,
      // 아이폰 Safari는 mp3 길이를 어림잡아 6:01처럼 짧게 보여 줄 때가 있다 —
      // 자막 타임스탬프의 마지막 끝을 실제 길이로 알려 준다
      duration: cues.length ? cues[cues.length - 1].e : 0,
      resumeKey: 'bible-' + st.date + '-' + st.idx,
      autoplay: Boolean(autoplay),
      note: (ch ? ch.book + ' ' + ch.chapter + '장' : '') + ' · 글씨를 눌러 그 절부터 들을 수 있어요'
    });
  }

  function highlight(key) {
    if (!st.el) return;
    var body = st.el.querySelector('#bbBody');
    if (!body) return;
    var cur = body.querySelector('.cue-active');
    if (cur) cur.classList.remove('cue-active');
    if (!key) return;
    var el = body.querySelector('[data-cue="' + key + '"]');
    if (!el) return;
    el.classList.add('cue-active');
    if (Date.now() - st.lastScrollAt < 4000) return;
    var r = el.getBoundingClientRect();
    if (r.top >= 130 && r.bottom <= window.innerHeight - 120) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function saveRow(patch) {
    var row = Object.assign({
      member_id: me(), day: st.date, qt_done: false, read_mask: 0, worship_done: false, extra_chapters: 0
    }, checkRow(), patch);
    await CQ.DB.saveCheck(row);
    await CQ.refresh();
    return row;
  }

  /* − / + : 먼저 화면에 반영하고 저장은 이어서 (연타해도 값이 사라지지 않게 한 줄로 세운다) */
  async function saveExtra(value) {
    var day = extraDay();
    var row = Object.assign({
      member_id: me(), day: day, qt_done: false, read_mask: 0, worship_done: false, extra_chapters: 0
    }, CQ.state.checkFor(me(), day) || {}, { extra_chapters: value });
    await CQ.DB.saveCheck(row);
    await CQ.refresh();
    return row;
  }

  function bumpExtra(delta) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    if (CQ.DB.supportsExtra && !CQ.DB.supportsExtra()) {
      if (!extraWarned) {
        extraWarned = true;
        CQ.toast('따로 읽은 장수는 Supabase에 칸을 만들면 저장돼요');
      }
      return;
    }
    var base = extraCount();
    var next = Math.max(0, Math.min(150, base + delta));
    if (next === base) return;
    extraTarget = next;
    paintExtra();
    paintChips();
    flushExtra();
  }

  async function flushExtra() {
    if (extraSaving) return;
    extraSaving = true;
    try {
      while (extraTarget !== null) {
        var value = extraTarget;
        try {
          await saveExtra(value);
        } catch (err) {
          extraTarget = null;
          paintExtra();
          paintChips();
          if (CQ.DB.supportsExtra && !CQ.DB.supportsExtra()) {
            extraWarned = true;
            CQ.toast('따로 읽은 장수는 칸이 없어 저장하지 못했어요');
          } else {
            CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
          }
          return;
        }
        // 저장하는 사이에 더 눌렀으면 그 값으로 한 번 더 저장한다
        if (extraTarget === value) extraTarget = null;
        paintExtra();
        paintChips();
      }
    } finally {
      extraSaving = false;
    }
  }

  async function toggleChapter(i) {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var mask = checkRow().read_mask || 0;
    var next = (mask >> i) & 1 ? mask & ~(1 << i) : mask | (1 << i);
    try {
      await saveRow({ read_mask: next });
      paintChips();
      paintBody();
      var ch = st.data.chapters[i];
      if ((next >> i) & 1) CQ.toast(ch.book + ' ' + ch.chapter + '장 읽음 ✓');
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
    }
  }

  async function toggleWorship() {
    if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    var on = !checkRow().worship_done;
    try {
      await saveRow({ worship_done: on });
      paintWorship();
      CQ.toast(on ? '오늘 가정예배 체크 ✓' : '가정예배 체크를 취소했어요');
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
    }
  }

  /* 한 장을 끝까지 들었을 때 — 읽음 체크하고, 다음 장이 있으면 이어서 자동 재생 */
  var autoAdvancing = false;

  async function onChapterAudioEnd() {
    if (!st.date || !st.data || autoAdvancing) return;
    var chapters = st.data.chapters || [];
    var done = st.idx;                       // 넘어가기 전에 지금 장을 붙잡아 둔다
    var ch = chapters[done];
    var label = ch ? ch.book + ' ' + ch.chapter + '장' : '이 장';
    autoAdvancing = true;
    try {
      // 1) 지금 장은 끝까지 들었으니 읽음 체크 (이미 체크돼 있으면 건드리지 않는다)
      if (me() && !isRead(done)) {
        try {
          var mask = checkRow().read_mask || 0;
          await saveRow({ read_mask: mask | (1 << done) });
        } catch (err) { /* 저장에 실패해도 듣던 흐름은 끊지 않는다 */ }
      }
      if (!st.data) return;                  // 기다리는 사이 자료가 비워졌으면 여기서 멈춘다
      paintChips();
      paintBody();

      // 2) 마지막 장이면 여기서 끝 — 다음 장 없이 멈춘다
      var next = done + 1;
      if (next >= chapters.length) {
        CQ.toast(label + '까지 다 들었어요 · 읽음 체크 ✓ · 오늘 ' + chapters.length + '장 완료 🎉');
        return;
      }

      var files = (st.cues && st.cues.files) || [];
      var nextCh = chapters[next];
      var nextLabel = nextCh ? nextCh.book + ' ' + nextCh.chapter + '장' : '다음 장';
      if (!files[next]) {
        setChapter(next);
        CQ.toast(label + '을 다 들었어요 · 읽음 체크 ✓ · ' + nextLabel + '은 음성이 아직 없어요');
        return;
      }

      // 3) 다음 장으로 넘기고 바로 이어서 재생 — 재생은 방금 사용자가 누른 재생의 연장이라
      //    아이폰 사파리에서도 이어서 틀린다. 처음부터 듣도록 기억된 위치는 지운다.
      CQ.storeDel('cq_pos_bible-' + st.date + '-' + next);
      setChapter(next, { autoplay: true });
      CQ.toast(label + '을 다 들었어요 · 읽음 체크 ✓ · ' + nextLabel + ' 이어서 재생 ▶');
    } finally {
      autoAdvancing = false;
    }
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.bible = {
    render: render,
    async onShow() { if (!st.data) await loadData(); },
    async refresh() {
      if (!st.data) { await loadData(); return; }
      paint();
    },
    reset: function () { st.data = null; st.date = null; }
  };
})(window.CQ);
