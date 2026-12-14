/* ==========================================================================
   음성 플레이어 — mp3 + 문장 타임스탬프(글씨 따라가기)
   --------------------------------------------------------------------------
   큐티는 한 파일 안에서 단계(말씀/해설/…)마다 구간(bounds)이 있고,
   성경은 장마다 파일이 따로 있습니다. 둘 다 같은 플레이어를 씁니다.

   ★ 소리(<audio>)는 앱 전체에 하나뿐이라, 큐티 플레이어와 성경 플레이어가
     그것을 나눠 씁니다. 예전에는 플레이어마다 <audio>에 play 리스너를 달아
     '다른 플레이어를 끄는' 코드가 같은 엘리먼트를 꺼 버렸습니다 —
     그래서 성경 탭에서 재생을 누르면 0.05초 만에 스스로 멈췄습니다(아이폰·
     안드로이드·데스크톱 모두). 이제는 소리의 주인(hub.current)을 하나만 두고,
     <audio> 이벤트는 그 주인에게만 전달합니다. 끌 때도 남의 것을 끄지 않습니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var RATE_KEY = 'cq_rate';

  /* 공용 <audio> 한 개 + 지금 소리를 내는 플레이어(주인) 하나 */
  var hub = { au: null, current: null, players: [] };

  function owner() { return hub.current; }

  function each(fn) {
    for (var i = 0; i < hub.players.length; i++) fn(hub.players[i]);
  }

  function audioEl() {
    if (hub.au) return hub.au;
    var el = document.getElementById('cqAudio');
    if (!el) {
      el = document.createElement('audio');
      el.id = 'cqAudio';
      document.body.appendChild(el);
    }
    el.preload = 'metadata';
    el.setAttribute('playsinline', '');          // 아이폰: 전체 화면 말고 그대로 재생
    el.setAttribute('webkit-playsinline', '');
    hub.au = el;
    bind(el);
    return el;
  }

  /* <audio> 이벤트는 한 번만 달고, 주인 플레이어에게만 넘긴다 */
  function bind(au) {
    function to(fn) {
      var p = owner();
      if (p) fn(p);
    }
    au.addEventListener('loadedmetadata', function () { to(function (p) { p._loaded(); }); });
    au.addEventListener('canplay', function () { to(function (p) { p._canplay(); }); });
    au.addEventListener('timeupdate', function () { to(function (p) { p._time(); }); });
    au.addEventListener('seeked', function () { to(function (p) { p._seeked(); }); });
    au.addEventListener('play', function () {
      var p = owner();
      each(function (q) { q._paint(q === p); });
      if (p) p._started();
    });
    au.addEventListener('playing', function () {
      to(function (p) { p._canplay(); });
    });
    au.addEventListener('pause', function () {
      each(function (q) { q._paint(false); });
      to(function (p) { p._paused(); });
    });
    au.addEventListener('ended', function () {
      each(function (q) { q._paint(false); });
      to(function (p) { p._ended(); });
    });
    au.addEventListener('error', function () {
      to(function (p) { p._error(); });
    });
  }

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var total = Math.floor(sec);
    return Math.floor(total / 60) + ':' + CQ.pad(total % 60);
  }

  function findCue(cues, t) {
    if (!cues || !cues.length) return null;
    var lo = 0;
    var hi = cues.length - 1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var c = cues[mid];
      if (t < c.s) hi = mid - 1;
      else if (t >= c.e) lo = mid + 1;
      else return c;
    }
    return null;
  }

  // 큐티는 {k:'v19'}, 성경은 {v:19} 모양으로 타임스탬프를 준다 — 화면의 data-cue와 맞출 키로 바꾼다
  function cueKey(cue) {
    if (!cue) return null;
    if (cue.k != null) return String(cue.k);
    if (cue.v != null) return 'v' + cue.v;
    return null;
  }

  var PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z"/></svg>';
  var PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.4"/><rect x="13.5" y="5" width="4" height="14" rx="1.4"/></svg>';

  CQ.Player = function (root, opts) {
    var options = opts || {};
    var el = typeof root === 'string' ? document.getElementById(root) : root;
    if (!el) return null;

    el.className = 'player';
    el.innerHTML =
      '<div class="player-row">' +
        '<button class="play-btn" type="button" aria-label="재생">' + PLAY_ICON + '</button>' +
        '<input class="seek" type="range" min="0" max="1000" value="0" step="1" aria-label="재생 위치">' +
        '<span class="time">0:00</span>' +
      '</div>' +
      '<div class="player-foot">' +
        '<span class="player-note"></span>' +
        '<div class="speeds">' +
          [0.75, 1, 1.25, 1.5, 2].map(function (r) {
            return '<button class="speed" type="button" data-rate="' + r + '">' + r + '×</button>';
          }).join('') +
        '</div>' +
      '</div>';

    var playBtn = el.querySelector('.play-btn');
    var seek = el.querySelector('.seek');
    var timeEl = el.querySelector('.time');
    var noteEl = el.querySelector('.player-note');
    var speeds = el.querySelector('.speeds');
    var au = audioEl();

    var state = {
      src: '',
      key: '',
      bounds: null,     // [시작초, 끝초] 또는 null
      cues: [],
      duration: 0,      // 자료가 알려 주는 실제 길이(초) — 아이폰이 어림잡은 duration보다 믿는다
      ready: false,
      error: false,
      rate: parseFloat(CQ.storeGet(RATE_KEY, 1)) || 1,
      lastCue: null,
      scrubbing: false,
      pendingSeek: null,   // 메타데이터가 오기 전에 누른 절의 위치
      pendingPlay: false,
      triedOnce: false
    };

    var api = {};

    /* ---- 그리기 ---- */
    function boundsOf() {
      if (state.bounds) return { start: state.bounds[0], end: state.bounds[1] };
      var dur = state.duration > 0
        ? state.duration
        : (isFinite(au.duration) && au.duration > 0 ? au.duration : 0);
      return { start: 0, end: dur };
    }

    function paintRate() {
      speeds.querySelectorAll('.speed').forEach(function (b) {
        b.classList.toggle('on', parseFloat(b.dataset.rate) === state.rate);
      });
    }

    function setNote(text) {
      noteEl.textContent = text || '';
    }

    function paintTime() {
      var b = boundsOf();
      var span = Math.max(0, b.end - b.start);
      var cur = Math.min(Math.max(0, au.currentTime - b.start), span);
      timeEl.textContent = fmt(cur) + ' / ' + fmt(span);
      if (!state.scrubbing) {
        var pct = span > 0 ? (cur / span) * 100 : 0;
        seek.value = String(Math.round(pct * 10));
        seek.style.setProperty('--pct', pct.toFixed(2) + '%');
      }
    }

    var playing = false;
    function setPlaying(on) {
      on = Boolean(on);
      if (on === playing) return;          // 같은 상태면 그릴 필요 없다
      playing = on;
      playBtn.innerHTML = on ? PAUSE_ICON : PLAY_ICON;
      playBtn.setAttribute('aria-label', on ? '일시정지' : '재생');
      playBtn.classList.toggle('on', on);
    }

    /* ---- 위치 기억 ---- */
    function remember() {
      if (!state.key) return;
      if (!isFinite(au.currentTime)) return;
      CQ.storeSet('cq_pos_' + state.key, Math.floor(au.currentTime));
    }

    function emitCue(force) {
      if (!state.cues.length) return;
      var cue = findCue(state.cues, au.currentTime);
      var key = cueKey(cue);
      if (!force && key === state.lastCue) return;
      state.lastCue = key;
      if (typeof options.onCue === 'function') options.onCue(key, cue);
    }

    function clearCue() {
      if (state.lastCue === null) return;
      state.lastCue = null;
      if (typeof options.onCue === 'function') options.onCue(null, null);
    }

    /* ---- <audio> 상태 ---- */
    function applyRate() {
      // 아이폰은 메타데이터가 오기 전에 건 배속을 잊는다 — 준비될 때마다 다시 건다
      try { au.playbackRate = state.rate; } catch (err) { /* 무시 */ }
    }

    function hasTrack() {
      return Boolean(state.src) && Boolean(au.src) && au.src.indexOf(state.src) >= 0;
    }

    function loadTrack() {
      hub.current = api;
      state.ready = false;
      try {
        au.src = state.src;
        au.load();
      } catch (err) { /* 무시 */ }
    }

    function seekTo(t) {
      try { au.currentTime = t; } catch (err) { state.pendingSeek = t; }
    }

    function loaded(keepPosition) {
      if (!state.src) return;
      state.ready = true;
      state.error = false;
      applyRate();
      playBtn.disabled = false;

      var b = boundsOf();
      if (state.pendingSeek != null) {
        var want = state.pendingSeek;
        state.pendingSeek = null;
        seekTo(want);
      } else if (!keepPosition) {
        var saved = state.key ? (CQ.storeGet('cq_pos_' + state.key, 0) || 0) : 0;
        if (saved > b.start + 3 && saved < b.end - 8) {
          seekTo(saved);
          setNote('이어 듣기');
        } else {
          seekTo(b.start);
        }
      }

      paintTime();
      // 구간을 옮겨도 재생이 계속되는 경우엔 play 이벤트가 다시 오지 않는다 — 상태를 직접 맞춘다
      setPlaying(hub.current === api && !au.paused);
      if (state.pendingPlay) {
        state.pendingPlay = false;
        start();
      }
      if (typeof options.onReady === 'function') options.onReady();
    }

    function start() {
      if (state.error || !state.src) return;
      hub.current = api;
      if (!hasTrack()) loadTrack();     // 다른 플레이어가 파일을 바꿔 놓은 경우
      applyRate();
      var p = au.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) {
          if (err && err.name === 'AbortError') return;    // 파일이 바뀌는 중
          // 아직 준비가 안 된 상태에서 실패했으면, 준비된 뒤(loaded) 한 번만 다시 시도한다
          if (au.readyState === 0 && !state.triedOnce) {
            state.triedOnce = true;
            state.pendingPlay = true;
            return;
          }
          setPlaying(false);
          setNote('재생을 시작하지 못했어요. 재생 버튼을 다시 눌러 주세요.');
        });
      }
    }

    /* ---- <audio> 이벤트 (허브가 주인에게만 전달) ---- */
    api._loaded = function () { loaded(false); };
    api._canplay = function () { applyRate(); };
    api._error = function () {
      var code = au.error ? au.error.code : 0;
      state.error = true;
      setPlaying(false);
      setNote(code === 4 ? '이 음성 파일을 찾지 못했어요' : '음성을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    };
    api._started = function () { applyRate(); };
    api._paused = function () { remember(); };
    api._paint = function (on) { setPlaying(on); };
    api._seeked = function () { paintTime(); emitCue(false); };
    api._time = function () {
      paintTime();
      if (!au.paused) {
        setPlaying(true);
        emitCue(false);
      }
      var b = boundsOf();
      if (state.bounds && au.currentTime >= b.end - 0.05 && !au.paused) {
        au.pause();
        seekTo(b.end);
        if (typeof options.onChapterEnd === 'function') options.onChapterEnd();
      }
    };
    api._ended = function () {
      if (state.key) CQ.storeDel('cq_pos_' + state.key);
      clearCue();
      paintTime();
      if (typeof options.onEnded === 'function') options.onEnded();
    };

    /* ---- 조작 ---- */
    playBtn.addEventListener('click', function () {
      if (state.error || !state.src) return;
      // 이 플레이어가 소리를 내고 있을 때만 멈춘다 — 다른 탭이 재생 중이면 내 것을 새로 튼다
      if (api.isPlaying()) au.pause();
      else start();
    });

    seek.addEventListener('input', function () {
      state.scrubbing = true;
      var b = boundsOf();
      var span = Math.max(0, b.end - b.start);
      var pct = Number(seek.value) / 1000;
      timeEl.textContent = fmt(span * pct) + ' / ' + fmt(span);
      seek.style.setProperty('--pct', (pct * 100).toFixed(2) + '%');
    });
    seek.addEventListener('change', function () {
      var b = boundsOf();
      var span = Math.max(0, b.end - b.start);
      var target = b.start + span * (Number(seek.value) / 1000);
      hub.current = api;
      if (!hasTrack()) { state.pendingSeek = target; loadTrack(); state.scrubbing = false; return; }
      seekTo(target);
      state.scrubbing = false;
      paintTime();
      emitCue(true);
    });

    speeds.addEventListener('click', function (event) {
      var btn = event.target.closest('.speed');
      if (!btn) return;
      state.rate = parseFloat(btn.dataset.rate) || 1;
      CQ.storeSet(RATE_KEY, state.rate);
      applyRate();
      paintRate();
    });

    /* ---- 공개 API ---- */
    api.el = el;

    api.load = function (options2) {
      var o = options2 || {};
      var src = o.src || '';
      var sameTrack = src !== '' && src === state.src;
      var wasCurrent = hub.current === api;
      var sameKey = wasCurrent && sameTrack && (o.resumeKey || '') === state.key;

      if (wasCurrent && !sameTrack) {
        // 다른 파일로 넘어간다 — 재생을 멈추고 이전 파일의 위치를 이전 키로 저장해 둔다
        if (!au.paused) { try { au.pause(); } catch (err) { /* 무시 */ } }
        remember();
      }

      state.src = src;
      state.bounds = o.bounds || null;
      state.cues = o.cues || [];
      state.key = o.resumeKey || '';
      state.duration = Number(o.duration) > 0 ? Number(o.duration) : 0;
      state.ready = false;
      state.error = false;
      state.lastCue = null;
      state.pendingSeek = null;
      state.pendingPlay = false;
      state.triedOnce = false;
      setPlaying(false);
      // 아이폰은 누르기 전에는 메타데이터를 읽지 않는다 — 버튼을 잠그면 영영 못 누르므로,
      // 음성 주소가 있는지만 보고 누를 수 있게 둔다 (누르면 그때 받아 온다)
      playBtn.disabled = !src;
      setNote(o.note || '음성 확인 중…');

      if (!src) {
        if (wasCurrent) { try { au.pause(); } catch (err) { /* 무시 */ } }
        return api;
      }

      if (sameKey) {
        // 같은 파일·같은 구간이 이미 실려 있다 — 위치는 건드리지 않는다
        if (au.readyState >= 1) loaded(true);
        if (o.autoplay) start();
        return api;
      }

      if (wasCurrent && sameTrack) {
        // 같은 파일이지만 다른 구간(큐티 단계 이동) — 그 구간의 시작이나 기억한 위치로 옮긴다.
        // 듣던 중이면 끊지 않고 새 구간부터 이어 들을 수 있게 그대로 재생을 계속한다
        if (au.readyState >= 1) loaded(false);
        else if (!au.paused || o.autoplay) state.pendingPlay = true;
        return api;
      }

      loadTrack();
      // 메타데이터가 오자마자 재생 — 파일을 바꾸고 바로 play()를 부르면
      // 아이폰·크롬에서 AbortError로 취소되는 경우가 있어 준비된 뒤에 시작한다
      if (o.autoplay) state.pendingPlay = true;
      return api;
    };

    api.setNote = setNote;
    api.pause = function () {
      if (hub.current === api) { try { au.pause(); } catch (err) { /* 무시 */ } }
    };
    api.play = function () { start(); };
    api.isPlaying = function () { return hub.current === api && !au.paused; };

    api.jumpTo = function (key) {
      var cue = (state.cues || []).find(function (c) { return cueKey(c) === key; });
      if (!cue) return false;
      var wasPlaying = hub.current === api && !au.paused;
      hub.current = api;
      if (!hasTrack()) loadTrack();
      var target = Math.max(0, cue.s + 0.05);
      if (au.readyState === 0) state.pendingSeek = target;
      else seekTo(target);
      state.lastCue = key;
      if (typeof options.onCue === 'function') options.onCue(key, cue);
      if (!wasPlaying) start();
      return true;
    };

    api.fail = function (message) {
      state.error = true;
      playBtn.disabled = true;
      setPlaying(false);
      setNote(message || '이 날짜는 음성이 아직 없어요');
    };

    api.destroy = function () {
      api.pause();
      var i = hub.players.indexOf(api);
      if (i >= 0) hub.players.splice(i, 1);
      if (hub.current === api) hub.current = null;
    };

    hub.players.push(api);
    paintRate();
    paintTime();
    return api;
  };
})(window.CQ);
