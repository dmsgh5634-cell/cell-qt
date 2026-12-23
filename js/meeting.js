/* ==========================================================================
   탭 4 — 구역 모임
   이번 주 함께 볼 말씀·나눔 질문·찬양 2곡. 인도자가 그 자리에서 고칠 수 있습니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};
  var st = { el: null, expanded: {}, viewer: null, editing: null };

  /* ------------------------------------------------------------ 구역장 모드
     태블릿 가로 화면(body.leader-mode)에서만 쓰는 상태입니다.
       lm.week   : 지금 보고 있는 주(주일 시작) — 왼쪽 모임과 오른쪽 '한 주 기도제목'이 함께 씁니다
       lm.mRow   : 이번 주가 아닌 주의 모임 자료(이번 주는 CQ.state.meeting)
       lm.wpData : 그 주 prayers(kind='prayer', 일~토)를 구역원별로 정리한 것
                   { owned: day===week_start 인 대표 줄, other: 같은 주 다른 날짜 글 }
       lm.wpEdits: 아직 저장하지 않은 '한 주 기도제목' 입력값(구역원 번호 → 글)
       lm.ypEdits: 아직 저장하지 않은 '한 해 기도제목' 입력값(구역원 id → 글) */
  var lm = {
    week: null,
    mWeek: null, mRow: null, mLoading: false, mSeq: 0, mError: '',
    wpWeek: null, wpSeq: 0, wpLoading: false, wpError: '',
    wpData: {}, wpEdits: {}, wpCleared: {}, wpSaving: false, wpSavedNote: '',
    ypEdits: {}, ypSaving: false,
    hooked: false
  };

  function isLeader() {
    return Boolean(CQ.Leader && CQ.Leader.isOn && CQ.Leader.isOn());
  }
  function shownWeek() {
    return isLeader() ? CQ.Leader.week() : CQ.state.weekStart;
  }
  function normText(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }
  function leaderWeekName(week) {
    return (CQ.Leader && CQ.Leader.weekName) ? CQ.Leader.weekName(week) : '';
  }

  /* 악보 사진 ------------------------------------------------------------
     사진은 폰에서 고르면 Canvas로 줄여서 data:image/jpeg;base64 문자열로 저장합니다.
     저장된 값은 화면에 넣기 전에 반드시 아래 모양인지 확인합니다(이상한 주소가
     <img src>로 들어가지 않도록). songs는 jsonb라 schema.sql은 그대로입니다. */
  var SHEET_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
  var SHEET_MAX = 1400;      // 긴 쪽 최대 길이(px)
  var SHEET_Q = 0.82;        // JPEG 품질
  var SHEET_BIG = 1200000;   // 이보다 길면 한 번 더 줄입니다(글자 수 기준 ≈ 0.9MB)

  function sheetUrl(song) {
    var s = String((song && song.sheet) || '');
    return SHEET_RE.test(s) ? s : '';
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('사진을 읽지 못했어요. 다른 사진으로 해 보세요'));
      };
      img.src = url;
    });
  }

  function drawScaled(img, maxDim, quality) {
    var w = img.naturalWidth || img.width || 1;
    var h = img.naturalHeight || img.height || 1;
    var scale = Math.min(1, maxDim / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale));
    var ch = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';   // 투명 PNG를 JPEG로 바꿀 때 검게 죽지 않게
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    return canvas.toDataURL('image/jpeg', quality);
  }

  // 사진 → 가볍게 줄인 data:image/jpeg;base64
  async function shrinkSheet(file) {
    var loaded = await loadImage(file);
    try {
      var out = drawScaled(loaded.img, SHEET_MAX, SHEET_Q);
      if (out.length > SHEET_BIG) out = drawScaled(loaded.img, 1100, 0.72);
      if (!SHEET_RE.test(out)) throw new Error('사진을 바꾸지 못했어요');
      return out;
    } finally {
      URL.revokeObjectURL(loaded.url);
    }
  }

  /* 구역공과 사진 --------------------------------------------------------
     악보와 같은 방식으로 Canvas에서 줄인 data:image/jpeg;base64 문자열 배열을
     cell_meeting.photos 에 담습니다. 화면에 넣기 전에 모양을 확인합니다. */
  var PHOTO_MAX = 10;        // 한 주에 올릴 수 있는 사진 수

  function photoUrls(list) {
    return (Array.isArray(list) ? list : [])
      .map(function (src) { return String(src || ''); })
      .filter(function (src) { return SHEET_RE.test(src); })
      .slice(0, PHOTO_MAX);
  }

  function meeting() {
    var row = CQ.state.meeting;
    if (isLeader()) {
      var wk = CQ.Leader.week();
      row = (wk === CQ.state.weekStart) ? CQ.state.meeting : ((lm.mWeek === wk) ? lm.mRow : null);
    }
    var base = cfg.DEFAULT_MEETING || {};
    if (!row) {
      return {
        title: base.title || '',
        reference: base.reference || '',
        passage: base.passage || '',
        questions: (base.questions || []).slice(),
        songs: (base.songs || []).slice(),
        photos: [],
        empty: true
      };
    }
    var photos = photoUrls(row.photos);
    var songs = Array.isArray(row.songs) ? row.songs : [];
    var questions = Array.isArray(row.questions) ? row.questions : [];
    return {
      title: row.title || '',
      reference: row.reference || '',
      passage: row.passage || '',
      questions: questions,
      songs: songs,
      photos: photos,
      updated_at: row.updated_at,
      // 구역공과 사진만 있어도 '비어 있는 카드'가 아닙니다.
      empty: !(row.title || row.reference || row.passage || questions.length || songs.length || photos.length)
    };
  }

  function ytUrl(song) {
    var link = String(song.youtube || '').trim();
    if (link) return link;
    var q = [song.title, '찬양'].filter(Boolean).join(' ');
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
  }

  // 구역공과 사진 — 카드 안에서 두 칸 격자로 보여 주고, 탭하면 화면 가득 열립니다.
  function photosHtml(photos) {
    var one = photos.length === 1 ? ' single' : '';
    return '<div class="mt-photos-block">' +
        '<div class="mt-photos-head">' +
          '<span class="kicker plain">구역공과</span>' +
          '<span class="tiny faint">사진 ' + photos.length + '장</span>' +
        '</div>' +
        '<div class="mt-photos' + one + '">' +
          photos.map(function (src, i) {
            return '<button class="mt-photo" type="button" data-mt-photo="' + i + '" ' +
                'aria-label="구역공과 사진 ' + (i + 1) + ' 크게 보기">' +
                '<img src="' + src + '" alt="구역공과 사진 ' + (i + 1) + '" loading="lazy">' +
                '<span class="mt-photo-zoom" aria-hidden="true">🔍</span>' +
              '</button>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  function render(container) {
    st.el = container;
    if (isLeader()) { renderLeader(container); return; }
    container.classList.remove('leader-pane');
    container.innerHTML =
      yearCardHtml() +
      '<div class="card">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="kicker" id="mtWeek">이번 주</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">구역 모임</h2>' +
          '</div>' +
          '<button class="btn btn-sm" id="mtEdit" type="button">✏️ 편집</button>' +
        '</div>' +
        '<div id="mtBody"></div>' +
      '</div>' +
      '<div class="card" id="mtFoot"></div>';

    container.querySelector('#mtEdit').addEventListener('click', openEditor);
    paint();
  }

  /* ==================================================== 구역장 모드 (태블릿 가로)
     모임 탭이 좌우 2열이 됩니다.
       왼쪽  : 구역모임 편집/보기 (주간 이동 ‹ › + 오늘로, 제목·본문·질문·사진·찬양)
       오른쪽: 위 — 한 해 기도제목 (이름 + 입력 칸, 인라인 수정·전체 저장)
               아래 — 한 주 기도제목 (이름 목록 + 입력 칸, 주차마다 새로, 전체 저장)
     응답됨·아멘 같은 버튼은 두지 않습니다 — 이름과 입력 칸만 있습니다. */
  function renderLeader(container) {
    container.classList.add('leader-pane');
    lm.week = CQ.Leader.week();
    container.innerHTML =
      '<div class="lm-grid">' +
        '<section class="lm-left" aria-label="구역 모임 편집">' +
          '<div class="card lm-meet-card" id="lmMeetCard">' +
            '<div class="lm-meet-head">' +
              '<div style="min-width:0">' +
                '<div class="kicker" id="mtWeek"></div>' +
                '<h2 class="card-title" style="margin:2px 0 0">구역 모임</h2>' +
              '</div>' +
              '<button class="btn btn-sm" id="mtEdit" type="button">✏️ 편집</button>' +
            '</div>' +
            '<div class="lm-weekbar">' +
              '<button class="lm-wnav" type="button" data-lw="-1" aria-label="지난주">‹</button>' +
              '<span class="lm-weeklabel" id="lmWeekLabel"></span>' +
              '<button class="lm-wnav" type="button" data-lw="1" aria-label="다음 주">›</button>' +
              '<button class="btn btn-sm btn-ghost lm-today" type="button" data-lw="0">오늘로</button>' +
            '</div>' +
            '<div id="mtBody"></div>' +
          '</div>' +
          '<div class="card lm-foot-card" id="mtFoot"></div>' +
        '</section>' +
        '<section class="lm-right" aria-label="기도제목">' +
          '<div class="card yp-card lm-year" id="ypCard">' +
            '<div class="card-head">' +
              '<div>' +
                '<div class="kicker plain" id="ypKicker">올해</div>' +
                '<h2 class="card-title" style="margin:2px 0 0">🙏 한 해 기도제목</h2>' +
              '</div>' +
              '<span class="tiny faint" id="ypCount"></span>' +
            '</div>' +
            '<div class="lw-list yp-inline" id="ypList"></div>' +
            '<div class="lm-savebar">' +
              '<span class="lm-status" id="ypStatus"></span>' +
              '<button class="btn btn-primary btn-sm" id="ypSaveAll" type="button" disabled>전체 저장</button>' +
            '</div>' +
          '</div>' +
          '<div class="card lm-weekprayer" id="lwCard">' +
            '<div class="card-head">' +
              '<div>' +
                '<div class="kicker plain" id="lwKicker">이번 주</div>' +
                '<h2 class="card-title" style="margin:2px 0 0">🙏 한 주 기도제목</h2>' +
              '</div>' +
              '<div class="lw-nav">' +
                '<button class="lm-wnav" type="button" data-lw="-1" aria-label="지난주">‹</button>' +
                '<span class="lw-weeklabel" id="lwWeekLabel"></span>' +
                '<button class="lm-wnav" type="button" data-lw="1" aria-label="다음 주">›</button>' +
              '</div>' +
            '</div>' +
            '<div class="lw-list" id="lwList"></div>' +
            '<div class="lm-savebar">' +
              '<span class="lm-status" id="lwStatus"></span>' +
              '<button class="btn btn-primary btn-sm" id="lwSaveAll" type="button" disabled>전체 저장</button>' +
            '</div>' +
          '</div>' +
        '</section>' +
      '</div>';

    container.querySelector('#mtEdit').addEventListener('click', openEditor);
    container.querySelectorAll('[data-lw]').forEach(function (btn) {
      btn.addEventListener('click', function () { shiftLeaderWeek(Number(btn.dataset.lw)); });
    });

    var ypList = container.querySelector('#ypList');
    ypList.addEventListener('input', function (event) {
      var input = event.target.closest('[data-ypi]');
      if (!input) return;
      var m = (CQ.state.members || [])[Number(input.dataset.ypi)];
      if (!m) return;
      lm.ypEdits[m.id] = input.value;
      paintYearLeader();
    });
    ypList.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;
      var input = event.target.closest('[data-ypi]');
      if (!input) return;
      event.preventDefault();
      var inputs = Array.prototype.slice.call(ypList.querySelectorAll('[data-ypi]'));
      var i = inputs.indexOf(input);
      if (i >= 0 && i < inputs.length - 1) inputs[i + 1].focus();
      else saveYearAll();
    });
    container.querySelector('#ypSaveAll').addEventListener('click', saveYearAll);

    var lwList = container.querySelector('#lwList');
    lwList.addEventListener('input', function (event) {
      var input = event.target.closest('[data-lwi]');
      if (!input) return;
      lm.wpEdits[Number(input.dataset.lwi)] = input.value;
      lm.wpSavedNote = '';
      paintWeekPrayer();
    });
    lwList.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;
      var input = event.target.closest('[data-lwi]');
      if (!input) return;
      event.preventDefault();
      var inputs = Array.prototype.slice.call(lwList.querySelectorAll('[data-lwi]'));
      var i = inputs.indexOf(input);
      if (i >= 0 && i < inputs.length - 1) inputs[i + 1].focus();
      else saveWeekAll();
    });
    container.querySelector('#lwSaveAll').addEventListener('click', saveWeekAll);

    // 주를 바꾸면 왼쪽 모임 자료와 오른쪽 한 주 기도제목을 함께 새로 불러옵니다
    if (!lm.hooked) {
      lm.hooked = true;
      CQ.Leader.onChange(function () {
        if (!isLeader() || !st.el || !st.el.classList.contains('leader-pane')) return;
        lm.week = CQ.Leader.week();
        loadLeaderMeeting(lm.week);
        loadWeekPrayer(lm.week);
        paint();
      });
    }
    lm.week = CQ.Leader.week();
    paint();
    loadLeaderMeeting(lm.week);
    loadWeekPrayer(lm.week);
  }

  function shiftLeaderWeek(delta) {
    var cur = lm.week || CQ.Leader.week();
    var next = delta === 0
      ? CQ.weekStartOf(CQ.today())
      : CQ.ymd(CQ.addDays(CQ.parseYmd(cur), delta * 7));
    CQ.Leader.setWeek(next);
  }

  // 왼쪽 모임 자료 — 이번 주는 CQ.state.meeting, 다른 주는 그 주를 받아 둡니다
  function loadLeaderMeeting(wk) {
    if (wk === CQ.state.weekStart) {
      lm.mWeek = wk; lm.mRow = CQ.state.meeting; lm.mLoading = false; lm.mError = '';
      return;
    }
    var seq = ++lm.mSeq;
    lm.mWeek = wk; lm.mLoading = true; lm.mRow = null; lm.mError = '';
    paint();
    CQ.DB.meeting(wk).then(function (row) {
      if (seq !== lm.mSeq || lm.week !== wk) return;
      lm.mRow = row || null;
      lm.mLoading = false;
      paint();
    }).catch(function (err) {
      if (seq !== lm.mSeq || lm.week !== wk) return;
      lm.mLoading = false;
      lm.mError = err && err.message ? err.message : '모임 자료를 불러오지 못했어요';
      paint();
    });
  }

  /* ------------------------------------------------------------ 한 해 기도제목 (구역장 모드)
     이름 + 입력 칸만. 바꾼 줄은 '변경' 표시, 아래 '전체 저장'으로 한 번에 저장합니다. */
  function paintYearLeader() {
    var list = st.el && st.el.querySelector('#ypList');
    if (!list) return;
    var members = CQ.state.members || [];
    var kicker = st.el.querySelector('#ypKicker');
    if (kicker) kicker.textContent = new Date().getFullYear() + '년 · 한 줄 기도제목';
    var countEl = st.el.querySelector('#ypCount');
    var status = st.el.querySelector('#ypStatus');
    var btn = st.el.querySelector('#ypSaveAll');

    if (!members.length) {
      list.innerHTML = '<div class="empty" style="padding:14px 6px">' +
        '<span class="big">🫶</span>구역원을 먼저 추가해 주세요</div>';
      if (countEl) countEl.textContent = '';
      if (status) status.textContent = '';
      if (btn) btn.disabled = true;
      return;
    }

    var sig = members.map(function (m) { return m.id; }).join(',');
    if (list.dataset.sig !== sig) {
      list.dataset.sig = sig;
      list.innerHTML = members.map(function (m, i) {
        return '<div class="lw-row" data-yprow="' + i + '">' +
            '<span class="lw-name">' + CQ.esc(m.name) + '</span>' +
            '<input class="lw-input" data-ypi="' + i + '" type="text" maxlength="' + YP_MAX + '" ' +
              'placeholder="한 해 기도제목" autocomplete="off" aria-label="' + CQ.esc(m.name) + ' 한 해 기도제목">' +
            '<span class="lw-mark" aria-hidden="true">변경</span>' +
          '</div>';
      }).join('');
      var ids = {};
      members.forEach(function (m) { ids[m.id] = true; });
      Object.keys(lm.ypEdits).forEach(function (id) { if (!ids[id]) delete lm.ypEdits[id]; });
    }

    var inputs = list.querySelectorAll('[data-ypi]');
    var dirty = 0;
    var filled = 0;
    members.forEach(function (m, i) {
      var base = yearPrayer(m);
      if (base) filled++;
      var hasEdit = Object.prototype.hasOwnProperty.call(lm.ypEdits, m.id);
      var cur = hasEdit ? lm.ypEdits[m.id] : base;
      var input = inputs[i];
      if (!input) return;
      input.disabled = lm.ypSaving;
      if (document.activeElement !== input && input.value !== cur) input.value = cur;
      var isDirty = normText(cur) !== normText(base);
      var row = input.closest('.lw-row');
      if (row) row.classList.toggle('dirty', isDirty);
      if (isDirty) dirty++;
    });

    if (countEl) countEl.textContent = filled + '/' + members.length + '명 적었어요';
    if (status) status.textContent = lm.ypSaving ? '저장하는 중…' : (dirty ? dirty + '명 변경됨' : '');
    if (btn) {
      btn.disabled = lm.ypSaving || dirty === 0;
      btn.textContent = lm.ypSaving ? '저장 중…' : (dirty ? '전체 저장 (' + dirty + ')' : '전체 저장');
    }
  }

  async function saveYearAll() {
    if (lm.ypSaving) return;
    var members = CQ.state.members || [];
    var todo = [];
    members.forEach(function (m) {
      if (!Object.prototype.hasOwnProperty.call(lm.ypEdits, m.id)) return;
      var base = yearPrayer(m);
      var val = normText(lm.ypEdits[m.id]).slice(0, YP_MAX);
      if (val === normText(base)) { delete lm.ypEdits[m.id]; return; }
      todo.push({ id: m.id, val: val });
    });
    if (!todo.length) { paintYearLeader(); return; }
    lm.ypSaving = true;
    paintYearLeader();
    var ok = 0;
    var msg = '';
    for (var i = 0; i < todo.length; i++) {
      var t = todo[i];
      try {
        var saved = await CQ.DB.updateMemberYearPrayer(t.id, t.val || null);
        var cur = CQ.state.memberById ? CQ.state.memberById(t.id) : null;
        if (cur) cur.year_prayer = (typeof saved === 'string' ? saved : t.val) || '';
        delete lm.ypEdits[t.id];
        ok++;
      } catch (err) {
        msg = err && err.message ? err.message : '저장하지 못했어요';
        break;
      }
    }
    lm.ypSaving = false;
    paintYearLeader();
    if (ok) CQ.toast(ok + '명의 한 해 기도제목을 저장했어요');
    if (msg) CQ.toast(msg);
  }

  /* ------------------------------------------------------------ 한 주 기도제목 (구역장 모드)
     prayers 표(kind='prayer')를 그대로 씁니다 — schema.sql 은 바꾸지 않습니다.
       · 그 주(일~토)의 기도제목을 구역원별로 모아 보여 줍니다.
       · day === week_start 인 줄이 그 주의 '대표 줄' — 있으면 UPDATE, 없으면 INSERT.
       · 같은 주 다른 날짜(기도제목 탭에서 쓴 글)는 건드리지 않습니다.
         대표 줄이 아직 없으면 그 글을 미리 보여 주고, 바꾸지 않고 저장하면 새 줄을
         만들지 않습니다(같은 내용 중복 방지). 내용을 고쳐 저장하면 day=week_start
         대표 줄을 새로 만듭니다.
       · 입력 칸을 비우고 저장하면 대표 줄을 지우고(DELETE) 그 주는 빈 칸이 됩니다.
       · 본인 여부(me)와 상관없이 누구 줄이든 입력·수정할 수 있습니다. */
  function wpBase(memberId) {
    var d = lm.wpData[memberId];
    if (!d) return '';
    if (d.owned) return d.owned.body || '';
    if (lm.wpCleared[memberId] === lm.wpWeek) return '';
    if (d.other) return d.other.body || '';
    return '';
  }

  function loadWeekPrayer(wk) {
    var seq = ++lm.wpSeq;
    lm.wpWeek = wk;
    lm.wpLoading = true;
    lm.wpError = '';
    lm.wpSavedNote = '';
    lm.wpData = {};
    lm.wpEdits = {};
    paintWeekPrayer();
    CQ.DB.prayersWeek(wk, CQ.weekEndOf(wk)).then(function (rows) {
      if (seq !== lm.wpSeq || lm.wpWeek !== wk) return;
      var end = CQ.weekEndOf(wk);
      var data = {};
      (rows || []).forEach(function (r) {
        if (!r || r.kind !== 'prayer' || !r.member_id) return;
        if (!r.day || r.day < wk || r.day > end) return;
        var d = data[r.member_id] || (data[r.member_id] = { owned: [], other: [] });
        if (r.day === wk) d.owned.push(r); else d.other.push(r);
      });
      Object.keys(data).forEach(function (mid) {
        var d = data[mid];
        d.owned.sort(function (a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); });
        d.other.sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
        data[mid] = { owned: d.owned[0] || null, other: d.other[0] || null };
      });
      lm.wpData = data;
      lm.wpLoading = false;
      paintWeekPrayer();
    }).catch(function (err) {
      if (seq !== lm.wpSeq || lm.wpWeek !== wk) return;
      lm.wpLoading = false;
      lm.wpError = err && err.message ? err.message : '기도제목을 불러오지 못했어요';
      paintWeekPrayer();
    });
  }

  function paintWeekPrayer() {
    var list = st.el && st.el.querySelector('#lwList');
    if (!list) return;
    var wk = lm.wpWeek || lm.week;
    var members = CQ.state.members || [];
    var sig = wk + '|' + members.map(function (m) { return m.id; }).join(',');

    if (list.dataset.sig !== sig) {
      list.dataset.sig = sig;
      list.innerHTML = members.map(function (m, i) {
        return '<div class="lw-row" data-lwrow="' + i + '">' +
            '<span class="lw-name">' + CQ.esc(m.name) + '</span>' +
            '<input class="lw-input" data-lwi="' + i + '" type="text" maxlength="400" ' +
              'placeholder="한 주 기도제목" autocomplete="off" aria-label="' + CQ.esc(m.name) + ' 한 주 기도제목">' +
            '<span class="lw-mark" aria-hidden="true">변경</span>' +
          '</div>';
      }).join('') || '<p class="tiny faint" style="margin:8px 0">구역원을 먼저 추가해 주세요</p>';
    }

    var inputs = list.querySelectorAll('[data-lwi]');
    var dirty = 0;
    members.forEach(function (m, i) {
      var base = wpBase(m.id);
      var hasEdit = Object.prototype.hasOwnProperty.call(lm.wpEdits, i);
      var cur = hasEdit ? lm.wpEdits[i] : base;
      var input = inputs[i];
      if (!input) return;
      input.disabled = lm.wpLoading || lm.wpSaving;
      if (document.activeElement !== input && input.value !== cur) input.value = cur;
      var isDirty = !lm.wpLoading && normText(cur) !== normText(base);
      var row = input.closest('.lw-row');
      if (row) row.classList.toggle('dirty', isDirty);
      if (isDirty) dirty++;
    });

    var status = st.el.querySelector('#lwStatus');
    var btn = st.el.querySelector('#lwSaveAll');
    if (status) {
      if (lm.wpLoading) status.textContent = '불러오는 중…';
      else if (lm.wpError) status.textContent = lm.wpError;
      else if (lm.wpSaving) status.textContent = '저장하는 중…';
      else if (dirty) status.textContent = dirty + '명 변경됨';
      else status.textContent = lm.wpSavedNote || '';
    }
    if (btn) {
      btn.disabled = lm.wpLoading || lm.wpSaving || Boolean(lm.wpError) || dirty === 0;
      btn.textContent = lm.wpSaving ? '저장 중…' : (dirty ? '전체 저장 (' + dirty + ')' : '전체 저장');
    }
  }

  async function saveWeekAll() {
    if (lm.wpSaving || lm.wpLoading) return;
    var wk = lm.wpWeek;
    var members = CQ.state.members || [];
    var todo = [];
    members.forEach(function (m, i) {
      if (!Object.prototype.hasOwnProperty.call(lm.wpEdits, i)) return;
      var base = wpBase(m.id);
      var val = normText(lm.wpEdits[i]).slice(0, 400);
      if (val === normText(base)) { delete lm.wpEdits[i]; return; }
      todo.push({ i: i, mid: m.id, val: val });
    });
    if (!todo.length) { paintWeekPrayer(); return; }

    lm.wpSaving = true;
    lm.wpSavedNote = '';
    paintWeekPrayer();
    var ok = 0;
    var del = 0;
    var msg = '';
    for (var k = 0; k < todo.length; k++) {
      var t = todo[k];
      try {
        var d = lm.wpData[t.mid] || (lm.wpData[t.mid] = { owned: null, other: null });
        if (!t.val) {
          if (d.owned) { await CQ.DB.deletePrayer(d.owned.id); d.owned = null; del++; }
          lm.wpCleared[t.mid] = wk;
        } else if (d.owned) {
          await CQ.DB.updatePrayer(d.owned.id, t.val);
          d.owned.body = t.val;
        } else {
          var row = await CQ.DB.addPrayer({ member_id: t.mid, kind: 'prayer', body: t.val, day: wk });
          d.owned = {
            id: (row && row.id) ? row.id : ('tmp-' + Date.now() + '-' + k),
            member_id: (row && row.member_id) || t.mid,
            kind: 'prayer',
            body: (row && row.body) || t.val,
            day: (row && row.day) || wk,
            created_at: (row && row.created_at) || new Date().toISOString()
          };
          delete lm.wpCleared[t.mid];
        }
        delete lm.wpEdits[t.i];
        ok++;
      } catch (err) {
        msg = err && err.message ? err.message : '저장하지 못했어요';
        break;
      }
    }
    lm.wpSaving = false;
    if (ok) lm.wpSavedNote = ok + '명 저장됨 ✓';
    paintWeekPrayer();
    if (ok) {
      CQ.toast(del && del < ok
        ? (ok - del) + '명 저장 · ' + del + '명 지웠어요'
        : (del === ok ? del + '명의 한 주 기도제목을 지웠어요' : ok + '명의 한 주 기도제목을 저장했어요'));
      CQ.refresh();          // 기도제목 탭 피드도 새 내용으로 맞춥니다
    }
    if (msg) CQ.toast(msg);
  }

  function paintLeader() {
    if (!st.el) return;
    var wk = lm.week;
    var m = meeting();
    var weekEl = st.el.querySelector('#mtWeek');
    if (weekEl) weekEl.textContent = leaderWeekName(wk);
    var wl = st.el.querySelector('#lmWeekLabel');
    if (wl) wl.textContent = CQ.weekRangeLabel(wk);
    var lk = st.el.querySelector('#lwKicker');
    if (lk) lk.textContent = leaderWeekName(wk);
    var lwl = st.el.querySelector('#lwWeekLabel');
    if (lwl) lwl.textContent = CQ.weekRangeLabel(wk);

    if (wk !== CQ.state.weekStart && lm.mLoading) {
      st.el.querySelector('#mtBody').innerHTML = '<div class="empty" style="padding:22px 8px">불러오는 중…</div>';
      st.el.querySelector('#mtFoot').innerHTML = '';
    } else if (wk !== CQ.state.weekStart && lm.mError) {
      st.el.querySelector('#mtBody').innerHTML = '<div class="empty" style="padding:22px 8px">' + CQ.esc(lm.mError) + '</div>';
      st.el.querySelector('#mtFoot').innerHTML = '';
    } else {
      paintMeetingBody(m);
    }
    paintYearLeader();
    paintWeekPrayer();
  }

  /* -------------------------------------------------- 한 해 기도제목 (탭 맨 위)
     구역원 한 명당 한 줄. 줄을 누르면 그 자리에서 입력창으로 바뀌고 저장됩니다.
     본인 줄은 은은하게 강조해 바로 찾을 수 있게 했습니다. (members.year_prayer) */
  var YP_MAX = (CQ.DB && CQ.DB.YEAR_PRAYER_MAX) || 80;

  function yearPrayer(m) {
    return String((m && m.year_prayer) || '').trim();
  }

  function yearCardHtml() {
    return '<div class="card yp-card" id="ypCard">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="kicker plain" id="ypKicker">올해</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">🙏 한 해 기도제목</h2>' +
          '</div>' +
          '<span class="tiny faint" id="ypCount"></span>' +
        '</div>' +
        '<div class="yp-list" id="ypList"></div>' +
      '</div>';
  }

  function paintYear() {
    var list = st.el && st.el.querySelector('#ypList');
    if (!list) return;

    var kicker = st.el.querySelector('#ypKicker');
    if (kicker) kicker.textContent = new Date().getFullYear() + '년 · 한 줄 기도제목';

    var members = CQ.state.members || [];
    var countEl = st.el.querySelector('#ypCount');
    var editing = st.editing || null;

    if (!members.length) {
      if (countEl) countEl.textContent = '';
      list.innerHTML = '<div class="empty" style="padding:14px 6px">' +
        '<span class="big">🫶</span>구역원을 먼저 추가해 주세요</div>';
      return;
    }

    var filled = members.filter(function (m) { return yearPrayer(m); }).length;
    if (countEl) countEl.textContent = filled + '/' + members.length + '명 적았어요';

    list.innerHTML = members.map(function (m) {
      var text = yearPrayer(m);
      var isMe = m.id === CQ.state.me;
      var name = CQ.esc(m.name);

      // 지금 고치는 줄 — 그 자리에서 입력창·저장·취소
      if (editing && editing.id === m.id) {
        return '<div class="yp-row editing' + (isMe ? ' me' : '') + '">' +
            '<div class="yp-edit-top">' +
              CQ.avatarHtml(m) +
              '<span class="yp-name">' + name + '</span>' +
              (isMe ? '<span class="yp-me">나</span>' : '') +
            '</div>' +
            '<input class="input yp-input" id="ypInput" type="text" maxlength="' + YP_MAX + '" ' +
              'value="' + CQ.esc(editing.text || '') + '" ' +
              'placeholder="예: 올해는 가정예배를 매주 지키기" enterkeyhint="done" ' +
              'autocomplete="off" aria-label="' + name + ' 한 해 기도제목">' +
            '<div class="yp-actions">' +
              '<button class="btn btn-ghost btn-sm" type="button" data-yp-cancel="' + CQ.esc(m.id) + '">취소</button>' +
              '<button class="btn btn-primary btn-sm" type="button" data-yp-save="' + CQ.esc(m.id) + '">저장</button>' +
            '</div>' +
          '</div>';
      }

      return '<button class="yp-row' + (isMe ? ' me' : '') + '" type="button" data-yp="' + CQ.esc(m.id) + '" ' +
          'aria-label="' + name + ' 한 해 기도제목 ' + (text ? '수정' : '입력') + '">' +
          CQ.avatarHtml(m) +
          '<span class="yp-name">' + name + '</span>' +
          (text
            ? '<span class="yp-text">' + CQ.esc(text) + '</span>'
            : '<span class="yp-text none">아직 없어요</span>') +
          '<span class="yp-tag">' + (text ? '수정' : '입력') + '</span>' +
        '</button>';
    }).join('');

    list.querySelectorAll('[data-yp]').forEach(function (btn) {
      btn.addEventListener('click', function () { startYearEdit(btn.dataset.yp); });
    });
    list.querySelectorAll('[data-yp-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function () { st.editing = null; paint(); });
    });
    list.querySelectorAll('[data-yp-save]').forEach(function (btn) {
      btn.addEventListener('click', function () { saveYearPrayer(btn.dataset.ypSave, btn); });
    });
    var input = list.querySelector('#ypInput');
    if (input && editing) {
      input.addEventListener('input', function () {
        if (st.editing) st.editing.text = input.value;
      });
      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          saveYearPrayer(editing.id, null);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          st.editing = null;
          paint();
        }
      });
    }
  }

  function startYearEdit(id) {
    var m = CQ.state.memberById ? CQ.state.memberById(id) : null;
    if (!m) return;
    st.editing = { id: id, text: yearPrayer(m) };
    paint();
    var input = st.el && st.el.querySelector('#ypInput');
    if (!input) return;
    input.focus();
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) { /* 무시 */ }
    // 폰에서 키보드가 올라와도 입력창이 가려지지 않게
    try { input.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) { /* 무시 */ }
  }

  async function saveYearPrayer(id, btn) {
    var editing = st.editing;
    var text = editing && editing.id === id ? editing.text : '';
    var value = String(text || '').replace(/\s+/g, ' ').trim().slice(0, YP_MAX);
    if (btn) btn.disabled = true;
    try {
      var saved = await CQ.DB.updateMemberYearPrayer(id, value || null);
      var cur = CQ.state.memberById ? CQ.state.memberById(id) : null;
      if (cur) cur.year_prayer = (typeof saved === 'string' ? saved : value) || '';
      st.editing = null;
      paint();
      CQ.toast(value ? '한 해 기도제목을 저장했어요' : '한 해 기도제목을 지웠어요');
    } catch (err) {
      if (btn) btn.disabled = false;            // 글이 날아가지 않게 입력창은 그대로 둡니다
      CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
    }
  }

  function paint() {
    if (!st.el) return;
    if (isLeader() && st.el.classList.contains('leader-pane')) { paintLeader(); return; }
    var prevInput = st.el.querySelector('#ypInput');
    var keepFocus = Boolean(prevInput) && document.activeElement === prevInput;
    var caret = keepFocus ? prevInput.selectionStart : 0;

    st.el.querySelector('#mtWeek').textContent =
      CQ.weekRangeLabel(CQ.state.weekStart) + ' · ' + cfg.LEADER_NOTE;

    paintYear();                                 // 30초마다 새로 받아도 고치던 글은 그대로
    if (keepFocus && st.editing) {
      var input = st.el.querySelector('#ypInput');
      if (input) {
        input.focus();
        try { input.setSelectionRange(caret, caret); } catch (err) { /* 무시 */ }
      }
    }

    paintMeetingBody(meeting());
  }

  /* 구역 모임 카드의 본문(#mtBody)·찬양·아래 안내(#mtFoot) — 일반·구역장 모드가 함께 씁니다 */
  function paintMeetingBody(m) {
    var html = '';
    // 제목·본문·질문이 비어 있어도 구역공과 사진이 있으면 빈 상태 안내를 숨깁니다(m.empty).
    if (m.empty) {
      var thisWord = (isLeader() && shownWeek() !== CQ.weekStartOf(CQ.today())) ? '이 주' : '이번 주';
      html += '<div class="empty"><span class="big">🕊️</span>' + thisWord + ' 말씀을 아직 채우지 않았어요<br>' +
        '오른쪽 위 <b>✏️ 편집</b>으로 제목·본문·나눔 질문·구역공과 사진을 넣어 주세요</div>';
    } else {
      if (m.title) html += '<h2 class="card-title" style="margin-top:0">' + CQ.esc(m.title) + '</h2>';
      // 말씀 자료(제목·본문)가 있을 때만 '이번 주 말씀' 줄을 그립니다
      if (m.title || m.reference || m.passage) {
        html += '<div class="row wrap" style="gap:6px;margin-bottom:10px">' +
          (m.reference ? '<span class="chip gold">' + CQ.esc(m.reference) + '</span>' : '') +
          '<span class="chip">이번 주 말씀</span></div>';
      }
      if (m.photos.length) html += photosHtml(m.photos);
      if (m.passage) html += '<div class="mt-verse">' + CQ.esc(m.passage) + '</div>';

      if (m.questions.length) {
        html += '<div class="divider"></div><h3 class="title-sm">나눔 질문</h3>';
        m.questions.forEach(function (q, i) {
          if (!String(q || '').trim()) return;
          html += '<div class="meeting-q"><span class="n">' + (i + 1) + '</span><span>' + CQ.esc(q) + '</span></div>';
        });
      }
    }
    st.el.querySelector('#mtBody').innerHTML = html;
    st.el.querySelectorAll('[data-mt-photo]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var src = m.photos[Number(btn.dataset.mtPhoto)];
        openViewer(src, '구역공과 사진 ' + (Number(btn.dataset.mtPhoto) + 1));
      });
    });

    // 찬양
    if (m.songs.length) {
      var songsHtml = '<div class="card-head"><div><div class="kicker plain">찬양</div>' +
        '<h2 class="card-title" style="margin:2px 0 0">이번 주 찬양 ' + m.songs.length + '곡</h2></div></div>';
      m.songs.forEach(function (song, i) {
        var open = Boolean(st.expanded[i]);
        var sheet = sheetUrl(song);
        var title = String(song.title || '').trim();
        var alt = (title || '찬양') + ' 악보';
        songsHtml += '<div class="song">' +
          // 제목을 비워 둔 곡은 '(제목 없음)' 대신 머리줄 없이 악보·가사·유튜브만 보여 줍니다
          (title
            ? '<div class="song-head">' +
                '<span class="song-num">' + (i + 1) + '</span>' +
                '<div style="flex:1;min-width:0">' +
                  '<h3 class="song-title">' + CQ.esc(title) + '</h3>' +
                  (song.key ? '<div class="tiny faint" style="margin-top:2px">' + CQ.esc(song.key) + '</div>' : '') +
                '</div>' +
              '</div>'
            : '') +
          (sheet
            ? '<button class="sheet-card" type="button" data-sheet-view="' + i + '" aria-label="악보 크게 보기">' +
                '<img src="' + sheet + '" alt="' + CQ.esc(alt) + '" loading="lazy">' +
                '<span class="sheet-zoom">🔍 탭해서 크게 보기</span>' +
              '</button>'
            : '') +
          (song.lyrics
            ? '<div class="lyrics' + (open ? '' : ' clamped') + '">' + CQ.esc(song.lyrics) + '</div>' +
              '<button class="more-btn" type="button" data-more="' + i + '">' + (open ? '접기' : '가사 전체 보기') + '</button>'
            : (sheet || !title ? '' : '<p class="tiny faint" style="margin:8px 0 0">가사는 편집에서 붙여 넣을 수 있어요</p>')) +
          '<div style="margin-top:10px"><a class="btn btn-sm" href="' + CQ.esc(ytUrl(song)) + '" target="_blank" rel="noopener noreferrer">▶ 유튜브에서 듣기</a></div>' +
          '</div>';
      });
      st.el.querySelector('#mtBody').insertAdjacentHTML('beforeend', songsHtml);
      st.el.querySelectorAll('[data-more]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var i = btn.dataset.more;
          st.expanded[i] = !st.expanded[i];
          paint();
        });
      });
      st.el.querySelectorAll('[data-sheet-view]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var song = m.songs[Number(btn.dataset.sheetView)];
          var title = String((song && song.title) || '').trim();
          openViewer(sheetUrl(song), (title || '찬양') + ' 악보');
        });
      });
    }

    // 아래 안내
    var foot = st.el.querySelector('#mtFoot');
    var updated = m.updated_at ? ' · ' + CQ.esc(CQ.relativeDay(CQ.ymd(new Date(m.updated_at)))) + ' 고침' : '';
    foot.innerHTML = '<div class="row" style="gap:8px;align-items:flex-start">' +
      '<span class="chip" style="flex:none">모임 순서</span>' +
      '<span class="tiny muted">찬양 → 말씀 읽기 → 나눔 질문 → 함께 기도. 편집한 내용은 구역원 모두에게 바로 보입니다' + updated + '.</span></div>';
  }

  /* ------------------------------------------------------ 사진 크게 보기 */
  function onViewerKey(event) {
    if (event.key === 'Escape') closeViewer();
  }

  function closeViewer() {
    if (st.viewer && st.viewer.parentNode) st.viewer.parentNode.removeChild(st.viewer);
    st.viewer = null;
    document.body.classList.remove('sheet-open');
    document.removeEventListener('keydown', onViewerKey);
  }

  // 악보·구역공과 사진을 화면 가득 띄웁니다. ✕ , 바깥(어두운 곳), Esc 로 닫힙니다.
  function openViewer(src, alt) {
    if (!SHEET_RE.test(String(src || ''))) return;
    closeViewer();

    var wrap = document.createElement('div');
    wrap.className = 'sheet-view';
    wrap.id = 'sheetView';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', '사진 크게 보기');
    wrap.innerHTML =
      '<button class="sheet-view-close" type="button" aria-label="닫기">✕</button>' +
      '<div class="sheet-view-scroll">' +
        '<img src="' + src + '" alt="' + CQ.esc(String(alt || '사진')) + '">' +
      '</div>';
    document.body.appendChild(wrap);
    document.body.classList.add('sheet-open');
    st.viewer = wrap;

    wrap.querySelector('.sheet-view-close').addEventListener('click', closeViewer);
    wrap.addEventListener('click', function (event) {
      // 사진(또는 사진이 든 스크롤 영역 바깥)을 누르면 닫습니다. 사진 자체를 누를 때는 그대로 둡니다.
      if (event.target === wrap || event.target.classList.contains('sheet-view-scroll')) closeViewer();
    });
    document.addEventListener('keydown', onViewerKey);
    var closeBtn = wrap.querySelector('.sheet-view-close');
    if (closeBtn) closeBtn.focus();
  }

  /* ---------------------------------------------------------------- 편집 */
  function openEditor() {
    var wk = shownWeek();
    var m = meeting();
    var questions = (m.questions || []).slice();
    while (questions.length < 3) questions.push('');
    var songs = (m.songs || []).slice();
    while (songs.length < 2) songs.push({ title: '', lyrics: '', youtube: '', sheet: '' });
    var photos = (m.photos || []).slice();

    CQ.openSheet({
      title: '구역 모임 자료 수정',
      html:
        (isLeader() ? '<p class="tiny faint" style="margin:0 0 10px">' + CQ.esc(CQ.weekRangeLabel(wk)) +
          ' (' + CQ.esc(leaderWeekName(wk)) + ') 구역 모임 자료</p>' : '') +
        '<div class="field" id="edPhotosField"><label>구역공과 사진</label><div id="edPhotos"></div>' +
          '<div class="row wrap" style="gap:6px;margin-top:6px">' +
            '<button class="btn btn-sm" id="edPhotoAdd" type="button">＋ 구역공과 사진 추가</button>' +
            '<input class="sheet-input" type="file" accept="image/*" multiple id="edPhotoInput" aria-label="구역공과 사진 선택">' +
            '<span class="tiny faint" id="edPhotoNote">여러 장을 한 번에 고를 수 있어요 · 최대 ' + PHOTO_MAX + '장</span>' +
          '</div></div>' +
        '<div class="field"><label for="edTitle">말씀 제목</label>' +
          '<input id="edTitle" maxlength="80" placeholder="예: 마음보다 크신 사랑" value="' + CQ.esc(m.title || '') + '"></div>' +
        '<div class="field"><label for="edRef">본문</label>' +
          '<input id="edRef" maxlength="60" placeholder="예: 요한일서 3:19-24" value="' + CQ.esc(m.reference || '') + '"></div>' +
        '<div class="field"><label for="edPassage">본문 구절 (함께 읽을 부분)</label>' +
          '<textarea id="edPassage" placeholder="모임에서 함께 읽을 구절을 붙여 넣어 주세요">' + CQ.esc(m.passage || '') + '</textarea></div>' +
        '<div class="field"><label>나눔 질문</label><div id="edQs"></div>' +
          '<button class="btn btn-sm" id="edAddQ" type="button" style="margin-top:6px">＋ 질문 추가</button></div>' +
        '<div class="field"><label>찬양</label><div id="edSongs"></div>' +
          '<button class="btn btn-sm" id="edAddSong" type="button">＋ 곡 추가</button></div>' +
        '<div class="row" style="gap:8px;margin-top:16px">' +
          '<button class="btn btn-block" id="edCancel" type="button">취소</button>' +
          '<button class="btn btn-primary btn-block" id="edSave" type="button">저장</button>' +
        '</div>',
      onMount: function (root) {
        var qBox = root.querySelector('#edQs');
        var sBox = root.querySelector('#edSongs');

        function drawQs() {
          qBox.innerHTML = questions.map(function (q, i) {
            return '<div class="row" style="gap:6px;margin-bottom:6px">' +
              '<input data-q="' + i + '" maxlength="120" value="' + CQ.esc(q) + '" placeholder="질문 ' + (i + 1) + '">' +
              '<button class="btn btn-ghost btn-sm" type="button" data-rmq="' + i + '" aria-label="질문 삭제">✕</button>' +
              '</div>';
          }).join('');
          qBox.querySelectorAll('input[data-q]').forEach(function (input) {
            input.addEventListener('input', function () { questions[Number(input.dataset.q)] = input.value; });
          });
          qBox.querySelectorAll('[data-rmq]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              questions.splice(Number(btn.dataset.rmq), 1);
              if (!questions.length) questions.push('');
              drawQs();
            });
          });
        }

        function drawSongs() {
          sBox.innerHTML = songs.map(function (s, i) {
            var sheet = sheetUrl(s);
            return '<div style="border:1px solid var(--line);border-radius:12px;padding:10px;margin-bottom:8px">' +
              '<div class="row" style="gap:6px;margin-bottom:6px">' +
                '<input data-st="' + i + '" maxlength="80" value="' + CQ.esc(s.title || '') + '" placeholder="곡 제목 (비워도 돼요)">' +
                '<button class="btn btn-ghost btn-sm" type="button" data-rms="' + i + '" aria-label="곡 삭제">✕</button>' +
              '</div>' +
              '<input data-su="' + i + '" maxlength="200" value="' + CQ.esc(s.youtube || '') + '" placeholder="유튜브 링크 (비우면 검색으로 연결)">' +
              '<textarea data-sl="' + i + '" placeholder="가사 (선택 — 악보 사진을 올리면 비워도 됩니다)" style="margin-top:6px;min-height:96px">' + CQ.esc(s.lyrics || '') + '</textarea>' +
              '<div class="song-sheet-edit">' +
                '<div class="row wrap" style="gap:6px">' +
                  '<button class="btn btn-sm" type="button" data-sheet-pickbtn="' + i + '">📷 악보 사진 올리기</button>' +
                  '<input class="sheet-input" type="file" accept="image/*" data-sheet-pick="' + i + '" aria-label="악보 사진 선택">' +
                  (sheet ? '<button class="btn btn-sm btn-ghost" type="button" data-sheet-clear="' + i + '">삭제</button>' : '') +
                  '<span class="tiny faint" data-sheet-note="' + i + '">' +
                    (sheet ? '악보 사진 저장됨 · 탭해서 크게 볼 수 있어요' : '가사 없이 사진만 올려도 돼요') +
                  '</span>' +
                '</div>' +
                (sheet ? '<div class="sheet-prev" data-sheet-prev="' + i + '"><img src="' + sheet + '" alt="악보 미리보기"></div>' : '') +
              '</div>' +
              '</div>';
          }).join('');
          sBox.querySelectorAll('[data-st]').forEach(function (input) {
            input.addEventListener('input', function () { songs[Number(input.dataset.st)].title = input.value; });
          });
          sBox.querySelectorAll('[data-su]').forEach(function (input) {
            input.addEventListener('input', function () { songs[Number(input.dataset.su)].youtube = input.value; });
          });
          sBox.querySelectorAll('[data-sl]').forEach(function (input) {
            input.addEventListener('input', function () { songs[Number(input.dataset.sl)].lyrics = input.value; });
          });
          sBox.querySelectorAll('[data-rms]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              songs.splice(Number(btn.dataset.rms), 1);
              if (!songs.length) songs.push({ title: '', lyrics: '', youtube: '', sheet: '' });
              drawSongs();
            });
          });

          // 📷 악보 사진 올리기 — 고른 사진을 줄여서 songs[i].sheet 에 담습니다
          sBox.querySelectorAll('[data-sheet-pickbtn]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              var input = sBox.querySelector('[data-sheet-pick="' + btn.dataset.sheetPickbtn + '"]');
              if (input) input.click();
            });
          });
          sBox.querySelectorAll('[data-sheet-pick]').forEach(function (input) {
            input.addEventListener('change', async function () {
              var i = Number(input.dataset.sheetPick);
              var file = input.files && input.files[0];
              if (!file) return;
              if (!/^image\//.test(String(file.type || ''))) {
                CQ.toast('사진 파일만 올릴 수 있어요');
                return;
              }
              var note = sBox.querySelector('[data-sheet-note="' + i + '"]');
              if (note) note.textContent = '사진 줄이는 중…';
              try {
                songs[i].sheet = await shrinkSheet(file);
                drawSongs();
                CQ.toast('악보 사진을 넣었어요 — 저장을 눌러 주세요');
              } catch (err) {
                if (note) note.textContent = '사진을 넣지 못했어요';
                CQ.toast(err && err.message ? err.message : '사진을 넣지 못했어요');
              }
            });
          });
          sBox.querySelectorAll('[data-sheet-clear]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              songs[Number(btn.dataset.sheetClear)].sheet = '';
              drawSongs();
              CQ.toast('악보 사진을 뺐어요 — 저장을 눌러 주세요');
            });
          });
        }

        function drawPhotos() {
          var box = root.querySelector('#edPhotos');
          if (!box) return;
          if (!photos.length) {
            box.innerHTML = '<p class="tiny faint" style="margin:0">아직 올린 사진이 없어요</p>';
            return;
          }
          box.innerHTML = '<div class="photo-edit-grid">' + photos.map(function (src, i) {
            return '<div class="photo-edit-item">' +
                '<img src="' + src + '" alt="구역공과 사진 ' + (i + 1) + '">' +
                '<button class="photo-edit-rm" type="button" data-photo-rm="' + i + '" aria-label="구역공과 사진 ' + (i + 1) + ' 삭제">✕</button>' +
              '</div>';
          }).join('') + '</div>';
          box.querySelectorAll('[data-photo-rm]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              photos.splice(Number(btn.dataset.photoRm), 1);
              drawPhotos();
              CQ.toast('구역공과 사진을 뺐어요 — 저장을 눌러 주세요');
            });
          });
        }

        function bindPhotos() {
          var input = root.querySelector('#edPhotoInput');
          var addBtn = root.querySelector('#edPhotoAdd');
          var note = root.querySelector('#edPhotoNote');
          if (addBtn && input) addBtn.addEventListener('click', function () { input.click(); });
          if (!input) return;
          input.addEventListener('change', async function () {
            var files = Array.prototype.slice.call(input.files || []);
            input.value = '';
            if (!files.length) return;
            var room = PHOTO_MAX - photos.length;
            if (room <= 0) { CQ.toast('구역공과 사진은 ' + PHOTO_MAX + '장까지 올릴 수 있어요'); return; }
            var take = files.slice(0, room);
            if (note) note.textContent = '사진 줄이는 중… (' + take.length + '장)';
            var added = 0;
            for (var i = 0; i < take.length; i++) {
              if (!/^image\//.test(String(take[i].type || ''))) continue;
              try {
                photos.push(await shrinkSheet(take[i]));
                added++;
              } catch (err) { /* 못 읽은 사진은 건너뜁니다 */ }
            }
            drawPhotos();
            if (note) note.textContent = '여러 장을 한 번에 고를 수 있어요 · 최대 ' + PHOTO_MAX + '장';
            if (!added) { CQ.toast('사진을 넣지 못했어요. 다른 사진으로 해 보세요'); return; }
            if (files.length > room) {
              CQ.toast('사진은 ' + PHOTO_MAX + '장까지예요 — ' + added + '장만 넣었어요');
            } else {
              CQ.toast('구역공과 사진 ' + added + '장을 넣었어요 — 저장을 눌러 주세요');
            }
          });
        }

        drawQs();
        drawSongs();
        drawPhotos();
        bindPhotos();

        root.querySelector('#edAddQ').addEventListener('click', function () {
          questions.push('');
          drawQs();
        });
        root.querySelector('#edAddSong').addEventListener('click', function () {
          songs.push({ title: '', lyrics: '', youtube: '', sheet: '' });
          drawSongs();
        });
        root.querySelector('#edCancel').addEventListener('click', function () { CQ.closeSheet(); });
        root.querySelector('#edSave').addEventListener('click', async function () {
          var btn = root.querySelector('#edSave');
          var wk = shownWeek();
          btn.disabled = true;
          try {
            var saved = await CQ.DB.saveMeeting(wk, {
              title: root.querySelector('#edTitle').value.trim(),
              reference: root.querySelector('#edRef').value.trim(),
              passage: root.querySelector('#edPassage').value.trim(),
              questions: questions.map(function (q) { return String(q || '').trim(); }).filter(Boolean),
              songs: songs.filter(function (s) {
                return String((s.title || '') + (s.lyrics || '') + (s.youtube || '') + sheetUrl(s)).trim();
              }).map(function (s) {
                var song = { title: String(s.title || '').trim(), lyrics: String(s.lyrics || ''), youtube: String(s.youtube || '').trim() };
                var sheet = sheetUrl(s);
                if (sheet) song.sheet = sheet;   // 확인된 data:image/... 만 저장합니다
                return song;
              }),
              photos: photos.slice(),
              updated_by: CQ.state.me
            });
            if (isLeader() && wk !== CQ.state.weekStart) { lm.mRow = saved || null; lm.mWeek = wk; }
            await CQ.refresh();
            CQ.closeSheet();
            paint();
            if (saved && saved.photosDropped) {
              CQ.toast('말씀·질문은 저장했어요 — 구역공과 사진은 아직 저장되지 않았어요(schema.sql 실행 필요)');
            } else {
              CQ.toast('모임 자료를 저장했어요');
            }
          } catch (err) {
            CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
          } finally {
            btn.disabled = false;
          }
        });
      }
    });
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.meeting = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); }
  };
})(window.CQ);
