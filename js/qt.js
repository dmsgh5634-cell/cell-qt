/* ==========================================================================
   탭 1 — 오늘의 큐티
   1.말씀 · 2.퀴즈 · 3.해설 · 4.교훈 · 5.적용 · 6.기도 — 아이폰 375px에서도 한 줄에 다 들어오게
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};
  var STEPS = [
    { n: 1, key: 'word', label: '말씀' },
    { n: 2, key: 'quiz', label: '퀴즈' },
    { n: 3, key: 'note', label: '해설' },
    { n: 4, key: 'lesson', label: '교훈' },
    { n: 5, key: 'act', label: '적용' },
    { n: 6, key: 'pray', label: '기도' }
  ];

  var st = {
    data: null,
    date: null,
    step: 0,
    trans: CQ.storeGet('cq_qt_trans', 'modern') || 'modern',
    quiz: {},        // 문항별로 정답을 맞힌 보기 (qi → oi)
    quizWrong: {},   // 문항별로 이미 골랐던 오답 보기 (qi → [oi, …])
    applyChecks: {},
    cues: null,
    player: null,
    el: null,
    loading: false,
    error: null,
    lastScrollAt: 0
  };

  // 2.퀴즈·5.적용은 들을 음성이 없다 — 이 단계에서는 듣기 플레이어를 감춘다
  var NO_AUDIO_STEPS = [1, 4];
  function stepHasAudio(i) { return NO_AUDIO_STEPS.indexOf(i) < 0; }

  ['touchmove', 'wheel'].forEach(function (evt) {
    window.addEventListener(evt, function () { st.lastScrollAt = Date.now(); }, { passive: true });
  });

  function memberId() { return CQ.state.me; }
  // 완료 기록은 '화면에 띄워 둔 큐티 자료의 날짜'에 남긴다.
  // 새벽 4시를 넘겼는데 그날 큐티가 아직 안 올라와 어제 자료를 보고 있어도
  // 누르는 순간 날짜가 어긋나지 않게 하려는 것입니다.
  function qtDay() { return st.date || CQ.today(); }
  function checkRow() { return CQ.state.checkFor(memberId(), qtDay()); }
  function amDone() { var row = checkRow(); return Boolean(row && row.qt_done); }

  /* ---------------------------------------------------------------- 데이터 */
  async function loadData() {
    if (st.loading) return;
    st.loading = true;
    st.error = null;
    try {
      var base = (cfg.DATA_BASE || 'data') + '/qt/';
      var index = null;
      try { index = await CQ.fetchJSON(base + 'index.json'); } catch (err) { index = null; }
      var dates = (index && index.dates) || [];
      var today = CQ.today();
      var candidates = [];
      if (dates.indexOf(today) >= 0) candidates.push(today);
      dates.forEach(function (d) { if (candidates.indexOf(d) < 0) candidates.push(d); });
      if (!candidates.length) candidates = [today, CQ.ymd(CQ.addDays(CQ.parseYmd(today), -1))];

      var entry = null;
      for (var i = 0; i < candidates.length && i < 4; i++) {
        try {
          entry = await CQ.fetchJSON(base + candidates[i] + '.json');
          st.date = candidates[i];
          break;
        } catch (err) { entry = null; }
      }
      if (!entry) throw new Error('큐티 자료를 찾지 못했어요');
      st.data = entry;
      st.quiz = loadQuiz();
      st.applyChecks = loadApply();
      st.cues = null;
      await loadCues();
    } catch (err) {
      st.error = err && err.message ? err.message : '자료를 불러오지 못했어요';
    } finally {
      st.loading = false;
      paint();
    }
  }

  async function loadCues() {
    if (!st.date) return;
    try {
      st.cues = await CQ.fetchJSON((cfg.AUDIO_BASE || 'audio') + '/qt-' + st.date + '.cues.json');
    } catch (err) {
      st.cues = null;
    }
  }

  function quizStoreKey() { return 'cq_quiz_' + st.date + '_' + memberId(); }
  function quizWrongKey() { return 'cq_quizwrong_' + st.date + '_' + memberId(); }

  /* 정답을 맞힌 보기는 st.quiz(qi → oi), 이미 골랐던 오답은 st.quizWrong(qi → [oi…])에
     나눠 담습니다. 오답은 해설을 보여 주지 않고 "틀렸습니다"만 띄운 뒤 다시 고를 수 있게 두고,
     정답을 맞힌 문항만 잠가 해설을 보여 줍니다. (예전 저장값은 오답도 st.quiz 에 있었으므로
     읽을 때 오답 목록으로 옮겨 줍니다.) */
  function loadQuiz() {
    st.quiz = CQ.storeGet(quizStoreKey(), {}) || {};
    st.quizWrong = CQ.storeGet(quizWrongKey(), {}) || {};
    quizList().forEach(function (q, i) {
      var picked = st.quiz[i];
      if (typeof picked === 'number' && picked !== q.answer) {
        var list = st.quizWrong[i] || [];
        if (list.indexOf(picked) < 0) list.push(picked);
        st.quizWrong[i] = list;
        delete st.quiz[i];
      }
    });
    saveQuiz();
    return st.quiz;
  }
  function saveQuiz() {
    CQ.storeSet(quizStoreKey(), st.quiz);
    CQ.storeSet(quizWrongKey(), st.quizWrong);
  }
  function quizList() { return (st.data && st.data.quiz) || []; }
  // 퀴즈를 다 맞혔는지 — 문항이 하나도 없는 날은 통과로 봅니다
  function quizAllRight() {
    return quizList().every(function (q, i) { return st.quiz[i] === q.answer; });
  }

  /* 5.적용 체크 — 날짜·구역원마다 이 기기에 저장한다 (cq_apply_<날짜>_<이름>) */
  function applyStoreKey() {
    return 'cq_apply_' + st.date + '_' + memberId();
  }
  function loadApply() {
    var saved = CQ.storeGet(applyStoreKey(), null);
    return (saved && typeof saved === 'object') ? saved : {};
  }
  function saveApply() {
    CQ.storeSet(applyStoreKey(), st.applyChecks);
  }

  /* ---------------------------------------------------------------- 그리기 */
  function render(container) {
    st.el = container;
    container.innerHTML =
      // 스텝 바는 큐티 탭 맨 위에 둔다 (01 말씀 … 06 기도)
      '<div class="steps" id="qtSteps"></div>' +
      '<div class="card qt-head">' +
        '<div class="qt-meta">' +
          '<span class="kicker" id="qtDate">불러오는 중…</span>' +
          '<span class="qt-done-line">' +
            '<span class="chip on hidden" id="qtDoneBadge">✓ 오늘 큐티 완료</span>' +
            '<span class="tiny faint" id="qtDoneWho"></span>' +
          '</span>' +
        '</div>' +
        '<h2 class="title" id="qtTitle">&nbsp;</h2>' +
        '<div class="qt-tools">' +
          '<div class="seg" id="qtTrans">' +
            '<button type="button" data-v="modern">현대어</button>' +
            '<button type="button" data-v="legacy">개역개정</button>' +
          '</div>' +
          '<span class="chip" id="qtRef">–</span>' +
          '<span class="chip gold hidden" id="qtStale">최근 자료</span>' +
        '</div>' +
        // 위 카드는 플레이어에서 깔끔하게 끝난다 — 완료 버튼·안내 줄은 06 기도 맨 아래에만 둔다
        '<div id="qtPlayer" style="margin-top:12px"></div>' +
      '</div>' +
      '<div class="card reader" id="qtReader"></div>' +
      '<div class="foot-nav">' +
        '<button class="btn" id="qtPrev" type="button">← 이전</button>' +
        '<button class="btn btn-primary" id="qtNext" type="button">다음 →</button>' +
        // 마지막 단계(06 기도)에서는 '다음 →' 자리에 이 버튼이 들어온다
        '<button class="btn qt-done-btn hidden" id="qtFinish" type="button">✓ 오늘 큐티 완료</button>' +
      '</div>' +
      '<p class="tiny foot-hint hidden" id="qtNextHint">퀴즈를 모두 맞히면 다음으로 넘어갈 수 있어요</p>';

    st.player = CQ.Player(container.querySelector('#qtPlayer'), {
      onCue: function (key) { highlight(key); },
      onChapterEnd: function () { st.player.setNote('이 단계를 다 들었어요'); }
    });

    container.querySelector('#qtTrans').addEventListener('click', function (event) {
      var btn = event.target.closest('button[data-v]');
      if (!btn) return;
      st.trans = btn.dataset.v;
      CQ.storeSet('cq_qt_trans', st.trans);
      syncTrans();
      if (st.step === 0) paintReader();
    });

    // 완료 버튼은 06 기도 맨 아래 한 곳뿐이지만, 본문을 다시 그려도 살아 있도록 위임으로 받는다
    container.addEventListener('click', function (event) {
      if (event.target.closest('.qt-done-btn')) toggleDone();
      var applyBtn = event.target.closest('.apply-item');
      if (applyBtn) toggleApply(Number(applyBtn.dataset.apply));
    });
    container.querySelector('#qtPrev').addEventListener('click', function () { setStep(st.step - 1); });
    container.querySelector('#qtNext').addEventListener('click', function () {
      // 02 퀴즈는 모두 맞히기 전까지 다음 단계로 넘어가지 못한다
      if (st.step === 1 && !quizAllRight()) {
        CQ.toast('퀴즈를 모두 맞히면 다음으로 넘어갈 수 있어요');
        return;
      }
      setStep(st.step + 1);
    });

    container.querySelector('#qtSteps').addEventListener('click', function (event) {
      var btn = event.target.closest('.step');
      if (!btn) return;
      setStep(Number(btn.dataset.i));
    });

    paintSteps();   // 자료를 불러오기 전에도 스텝 바가 맨 위에 바로 보이게
    paint();
  }

  function syncTrans() {
    if (!st.el) return;
    st.el.querySelectorAll('#qtTrans button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.v === st.trans);
    });
  }

  function paint() {
    if (!st.el) return;
    syncTrans();
    var dateEl = st.el.querySelector('#qtDate');
    var titleEl = st.el.querySelector('#qtTitle');
    var refEl = st.el.querySelector('#qtRef');
    var staleEl = st.el.querySelector('#qtStale');

    if (st.error) {
      dateEl.textContent = '자료 없음';
      titleEl.textContent = '큐티를 불러오지 못했어요';
      refEl.textContent = '–';
      st.el.querySelector('#qtReader').innerHTML = '<div class="empty"><span class="big">📭</span>' +
        CQ.esc(st.error) + '<br><br><button class="btn btn-sm" id="qtRetry" type="button">다시 불러오기</button></div>';
      var retry = st.el.querySelector('#qtRetry');
      if (retry) retry.addEventListener('click', loadData);
      st.el.querySelector('#qtPlayer').classList.add('hidden');
      var noState = st.el.querySelector('.qt-done-line');
      if (noState) noState.classList.add('hidden');
      return;
    }
    if (!st.data) {
      dateEl.textContent = '불러오는 중…';
      titleEl.textContent = '오늘의 큐티';
      return;
    }

    var d = st.data;
    dateEl.textContent = CQ.koDate(st.date) + (st.date === CQ.today() ? ' · 오늘' : '');
    titleEl.textContent = d.title || '오늘의 큐티';
    refEl.textContent = d.reference || '';
    staleEl.classList.toggle('hidden', st.date === CQ.today());

    paintDone();
    paintSteps();
    paintReader();
    setupAudio();
  }

  function paintDone() {
    if (!st.el) return;
    var done = amDone();
    var total = CQ.state.members.length;
    var count = CQ.state.checks.filter(function (c) { return c.day === qtDay() && c.qt_done; }).length;
    // 06 기도 맨 아래(다음 → 자리)의 완료 버튼이 상태·문구를 보여 준다
    st.el.querySelectorAll('.qt-done-btn').forEach(function (btn) {
      btn.textContent = done ? '✓ 오늘 큐티 완료됨' : '✓ 오늘 큐티 완료';
      btn.classList.toggle('done', done);
      btn.classList.toggle('btn-primary', !done);
      btn.setAttribute('aria-pressed', done ? 'true' : 'false');
    });
    // 날짜 줄 맨 오른쪽: 완료했으면 작은 배지 + 인원, 아니면 함께 완료 인원만
    var line = st.el.querySelector('.qt-done-line');
    if (line) line.classList.remove('hidden');
    var badge = st.el.querySelector('#qtDoneBadge');
    if (badge) {
      badge.classList.toggle('hidden', !done);
      badge.textContent = '✓ 오늘 큐티 완료';
    }
    var headWho = st.el.querySelector('#qtDoneWho');
    if (headWho) {
      headWho.textContent = total ? (done ? '· ' + count + '/' + total + '명' : '함께 완료 ' + count + '/' + total + '명') : '';
    }
    // 06 기도 맨 아래 버튼 옆 인원
    st.el.querySelectorAll('.qt-done-who').forEach(function (who) {
      who.textContent = total ? '함께 완료 ' + count + '/' + total + '명' : '';
    });
  }

  function paintSteps() {
    var host = st.el.querySelector('#qtSteps');
    host.innerHTML = STEPS.map(function (s, i) {
      var cls = 'step' + (i === st.step ? ' on' : '');
      // 1.말씀 처럼 번호와 이름을 붙여 쓴다 — 6개가 한 줄에 들어가야 해서 사이를 띄우지 않는다
      return '<button class="' + cls + '" type="button" data-i="' + i + '" aria-label="' +
        s.n + '. ' + s.label + '">' +
        '<b>' + s.n + '.</b>' + s.label + '</button>';
    }).join('');
  }

  function setStep(i) {
    var next = Math.max(0, Math.min(STEPS.length - 1, i));
    if (next === st.step) return;
    // 위 단계 막대를 눌러 건너뛰더라도 02 퀴즈를 다 맞히기 전에는 앞으로 못 간다
    if (st.step === 1 && next > 1 && !quizAllRight()) {
      CQ.toast('퀴즈를 모두 맞히면 다음으로 넘어갈 수 있어요');
      return;
    }
    st.step = next;
    paintSteps();
    paintReader();
    setupAudio();
    var reader = st.el.querySelector('#qtReader');
    if (reader) {
      var top = reader.getBoundingClientRect().top + window.scrollY - 78;
      window.scrollTo({ top: top, behavior: 'smooth' });
    }
  }

  /* ---------------------------------------------------------------- 본문 */
  function verseText(v) {
    if (st.trans === 'modern' && v.modern) return v.modern;
    return v.text || '';
  }

  function paintReader() {
    var host = st.el.querySelector('#qtReader');
    var d = st.data;
    if (!host || !d) return;
    var html = '';

    if (st.step === 0) {
      html += '<div class="reader-title"><span class="num">01</span>말씀 <span class="faint tiny">' +
        CQ.esc(d.reference || '') + '</span></div>';
      html += (d.verses || []).map(function (v) {
        return '<p class="verse-line" data-cue="v' + CQ.esc(v.num) + '"><span class="vnum">' +
          CQ.esc(v.num) + '</span>' + CQ.esc(verseText(v)) + '</p>';
      }).join('');
      if (st.trans === 'modern' && !(d.verses || []).some(function (v) { return v.modern; })) {
        html += '<p class="tiny faint" style="margin-top:10px">이 날은 현대어 본문이 없어 개역개정으로 보입니다.</p>';
      }
    } else if (st.step === 1) {
      html += '<div class="reader-title"><span class="num">02</span>퀴즈 <span class="faint tiny">본문을 떠올리며 골라 보세요</span></div>';
      html += '<div id="quizBox">' + quizHtml() + '</div>';
    } else if (st.step === 2) {
      html += '<div class="reader-title"><span class="num">03</span>해설</div><div class="prose">' + proseHtml(d.commentary) + '</div>';
    } else if (st.step === 3) {
      html += '<div class="reader-title"><span class="num">04</span>교훈</div>';
      if (d.lesson_core) html += '<div class="callout" data-cue="c">' + CQ.esc(d.lesson_core) + '</div>';
      html += '<div class="prose">' + lessonHtml(d.lesson) + '</div>';
    } else if (st.step === 4) {
      html += '<div class="reader-title"><span class="num">05</span>적용 <span class="faint tiny">실천한 항목을 눌러 체크해 두세요</span></div>';
      html += '<div id="applyBox">' + actionsHtml(d.actions) + '</div>';
    } else {
      // 마지막 단계 — 본문에는 '함께 완료 M/N명'만 두고, 완료 버튼은 발밑 줄 '다음 →' 자리에 있다
      html += '<div class="reader-title"><span class="num">06</span>기도</div>';
      html += '<div class="prayer-text">' + proseHtml(d.prayer) + '</div>';
      html += '<div class="divider"></div>' +
        '<p class="tiny faint qt-done-who qt-done-end" style="margin:0">함께 완료 0/0명</p>' +
        '<p class="tiny faint" style="margin:8px 0 0">오늘 큐티를 다 마치셨으면 아래 완료 버튼을 눌러 주세요.</p>';
    }

    host.innerHTML = html;
    wireReader(host);
    paintDone(); // 마지막 단계 맨 아래 완료 버튼도 본문을 그린 뒤에 상태를 맞춘다
    paintFoot();  // 단계에 따라 '다음 →' / 완료 버튼 자리를 정리한다
    // 재생 중이면 현재 위치의 문장을 다시 칠한다
    if (st.player && st.player.isPlaying()) {
      highlight(st.lastCueKey || null, true);
    }
  }

  /* 발밑 이동 줄 — 마지막 단계에서는 '다음 →' 대신 '✓ 오늘 큐티 완료' 버튼,
     02 퀴즈에서는 모든 문항을 맞히기 전까지 '다음 →'을 잠그고 이유를 아래에 보여 준다. */
  function paintFoot() {
    if (!st.el) return;
    var last = st.step === STEPS.length - 1;
    var canNext = !(st.step === 1 && !quizAllRight());
    var nextBtn = st.el.querySelector('#qtNext');
    var doneBtn = st.el.querySelector('#qtFinish');
    var hint = st.el.querySelector('#qtNextHint');
    if (nextBtn) {
      nextBtn.classList.toggle('hidden', last);
      nextBtn.classList.toggle('is-locked', !canNext);
      nextBtn.setAttribute('aria-disabled', canNext ? 'false' : 'true');
    }
    if (doneBtn) doneBtn.classList.toggle('hidden', !(last && Boolean(st.data)));
    if (hint) hint.classList.toggle('hidden', last || canNext);
  }

  function proseHtml(text) {
    var blocks = CQ.splitBlocks(text);
    if (!blocks.length) return '<p class="faint">내용이 없습니다.</p>';
    return blocks.map(function (block, pi) {
      var sents = CQ.splitSentences(block);
      if (!sents.length) return '';
      var inner = sents.map(function (sent, si) {
        return '<span class="sent" data-cue="p' + pi + 's' + si + '">' + CQ.esc(sent) + '</span> ';
      }).join('');
      return '<p>' + inner + '</p>';
    }).join('');
  }

  function lessonHtml(text) {
    var lines = String(text || '').replace(/\\n/g, '\n').split('\n');
    var out = [];
    lines.forEach(function (line, li) {
      if (!line.trim()) return;
      if (li === 0 && /복있는사람/.test(line)) {
        out.push('<p class="tiny faint" style="margin-bottom:10px">' + CQ.esc(line) + '</p>');
        return;
      }
      var sents = CQ.splitSentences(line);
      var inner = sents.map(function (sent, si) {
        return '<span data-cue="q' + li + 's' + si + '">' + CQ.esc(sent) + '</span>';
      }).join(' ');
      out.push('<p class="qline"><span class="qm">·</span><span>' + inner + '</span></p>');
    });
    return out.join('');
  }

  /* 5.적용 — 항목을 누르면 ☐ ↔ ☑ 로 바뀌고 이 기기에 저장된다 (음성이 없는 단계라 ▶ 버튼은 없다) */
  function actionsHtml(actions) {
    if (!actions || !actions.length) return '<p class="faint">적용 항목이 없습니다.</p>';
    var list = actions.map(function (act, i) {
      var on = Boolean(st.applyChecks[i]);
      return '<button class="apply-item' + (on ? ' on' : '') + '" type="button" data-apply="' + i + '"' +
        ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="apply-box" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
        '<span class="apply-text">' + CQ.esc(act) + '</span>' +
        '</button>';
    }).join('');
    var count = actions.filter(function (_, i) { return Boolean(st.applyChecks[i]); }).length;
    return '<div class="apply-list">' + list + '</div>' +
      (count
        ? '<p class="tiny faint apply-sum">오늘 <b>' + count + '</b>개 실천 중이에요</p>'
        : '<p class="tiny faint apply-sum">눌러서 체크해 두면 이 기기에 기억해 둘게요</p>');
  }

  function toggleApply(i) {
    if (!st.data) return;
    if (st.applyChecks[i]) delete st.applyChecks[i];
    else st.applyChecks[i] = true;
    saveApply();
    // 목록만 다시 그린다 — 스크롤 위치와 읽던 자리를 지키기 위해 본문 전체는 그리지 않는다
    var box = st.el && st.el.querySelector('#applyBox');
    if (box) box.innerHTML = actionsHtml(st.data.actions);
  }

  /* ---------------------------------------------------------------- 퀴즈 */
  function quizHtml() {
    var quiz = quizList();
    if (!quiz.length) return '<p class="faint">이 날은 퀴즈가 없습니다.</p>';
    var html = quiz.map(function (q, qi) {
      var picked = st.quiz[qi];
      var solved = picked === q.answer;      // 정답을 맞힌 문항만 해설을 보여 주고 잠근다
      var wrongs = st.quizWrong[qi] || [];
      var opts = (q.options || []).map(function (opt, oi) {
        var cls = 'opt';
        var dis = false;
        if (solved) {
          if (oi === q.answer) cls += ' right';
          dis = true;
        } else if (wrongs.indexOf(oi) >= 0) {
          cls += ' wrong';                     // 틀린 보기에만 오답 표시 — 해설은 달지 않는다
          dis = true;
        }
        return '<button class="' + cls + '" type="button" data-q="' + qi + '" data-o="' + oi + '"' +
          (dis ? ' disabled' : '') + '>' +
          '<span class="mark">' + String.fromCharCode(65 + oi) + '</span>' +
          '<span>' + CQ.esc(opt) + '</span></button>';
      }).join('');
      var exp = solved
        ? '<div class="quiz-exp"><b>정답이에요. </b>' + CQ.esc(q.explanation || '') + '</div>'
        : (wrongs.length ? '<p class="quiz-fail" role="status">✗ 틀렸습니다. 다른 보기를 골라 보세요.</p>' : '');
      return '<div class="quiz-q"><p class="quiz-stem"><span class="qn">Q' + (qi + 1) + '</span>' +
        CQ.esc(q.question) + '</p>' + opts + exp + '</div>';
    }).join('');
    if (quizAllRight()) {
      html += '<button class="btn btn-sm" id="quizReset" type="button" style="margin-top:6px">↻ 다시 풀기</button>';
    }
    return html;
  }

  function drawQuiz(host) {
    var box = host.querySelector('#quizBox');
    if (box) {
      box.innerHTML = quizHtml();
      wireQuiz(host);
    }
    paintFoot();
  }

  function wireQuiz(host) {
    host.querySelectorAll('.opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var qi = Number(btn.dataset.q);
        var oi = Number(btn.dataset.o);
        var q = quizList()[qi];
        if (!q) return;
        if (st.quiz[qi] === q.answer) return;                    // 이미 맞힌 문항은 잠김
        if ((st.quizWrong[qi] || []).indexOf(oi) >= 0) return;    // 이미 틀렸던 보기

        var before = quizAllRight();
        if (oi === q.answer) {
          st.quiz[qi] = oi;                                      // 정답 — 해설이 보인다
        } else {
          var list = st.quizWrong[qi] || [];
          list.push(oi);
          st.quizWrong[qi] = list;                               // 오답 — "틀렸습니다"만
        }
        saveQuiz();
        drawQuiz(host);
        if (!before && quizAllRight()) CQ.toast('퀴즈를 모두 맞혔어요! 다음으로 넘어갈 수 있어요');
      });
    });
    var reset = host.querySelector('#quizReset');
    if (reset) {
      reset.addEventListener('click', function () {
        st.quiz = {};
        st.quizWrong = {};
        saveQuiz();
        drawQuiz(host);
      });
    }
  }

  /* ---------------------------------------------------------------- 음성 */
  function setupAudio() {
    if (!st.player || !st.date) return;
    var box = st.el && st.el.querySelector('#qtPlayer');
    var on = stepHasAudio(st.step);
    if (box) box.classList.toggle('hidden', !on);   // 2.퀴즈·5.적용은 듣기 바를 감춘다
    if (!on) {
      // 버튼이 사라지면 멈출 수도 없으니 재생은 멈춘다 — 돌아오면 그 자리에서 '이어 듣기'로 이어진다
      if (st.player.isPlaying()) st.player.pause();
      return;
    }
    var src = (cfg.AUDIO_BASE || 'audio') + '/qt-' + st.date + '.mp3';
    var stepKey = String(st.step);
    var bounds = st.cues && st.cues.chapters ? st.cues.chapters[stepKey] : null;
    var cues = st.cues && st.cues.cues ? (st.cues.cues[stepKey] || []) : [];
    var hasAudio = Boolean(st.cues);
    st.player.load({
      src: src,
      bounds: bounds,
      cues: cues,
      resumeKey: 'qt-' + st.date + '-s' + stepKey,
      note: STEPS[st.step].label + ' 구간' + (hasAudio ? '' : ' · 음성 준비 중')
    });
  }

  /* ---------------------------------------------------------------- 강조 */
  function highlight(key, force) {
    if (!st.el) return;
    var reader = st.el.querySelector('#qtReader');
    if (!reader) return;
    var current = reader.querySelector('.cue-active');
    if (current) current.classList.remove('cue-active');
    st.lastCueKey = key;
    if (!key) return;
    var el = reader.querySelector('[data-cue="' + key + '"]');
    if (!el) return;
    el.classList.add('cue-active');
    if (Date.now() - st.lastScrollAt < 4000) return;
    var r = el.getBoundingClientRect();
    if (r.top >= 120 && r.bottom <= window.innerHeight - 120) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    void force;
  }

  function wireReader(host) {
    wireQuiz(host);
    var canJump = Boolean(st.cues && st.cues.cues && st.cues.cues[String(st.step)]);
    host.querySelectorAll('[data-cue]').forEach(function (el) {
      if (canJump) {
        el.classList.add('cue-tap');
        el.addEventListener('click', function () {
          if (st.player) st.player.jumpTo(el.dataset.cue);
        });
      }
    });
    host.querySelectorAll('[data-jump]').forEach(function (el) {
      el.addEventListener('click', function (event) {
        event.stopPropagation();
        if (st.player) st.player.jumpTo(el.dataset.jump);
      });
    });
  }

  /* ---------------------------------------------------------------- 완료 */
  var saving = false;
  async function toggleDone() {
    if (saving) return;
    var me = memberId();
    if (!me) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
    saving = true;
    var day = qtDay();
    var row = CQ.state.checkFor(me, day) || { member_id: me, day: day, qt_done: false, read_mask: 0, worship_done: false };
    var next = !row.qt_done;
    row.qt_done = next;
    try {
      await CQ.DB.saveCheck(row);
      await CQ.refresh();
      CQ.toast(next ? '오늘 큐티 완료! 함께 기도할게요 🙏' : '완료를 취소했어요');
      paintDone();
    } catch (err) {
      CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
    } finally {
      saving = false;
    }
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.qt = {
    render: render,
    async onShow() { if (!st.data) await loadData(); },
    async refresh() { await loadData(); },
    reset: function () { st.data = null; st.date = null; }
  };
})(window.CQ);
