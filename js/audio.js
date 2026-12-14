/* ==========================================================================
   음성 플레이어 — mp3 + 문장 타임스탬프(글씨 따라가기)
   --------------------------------------------------------------------------
   큐티는 한 파일 안에서 단계(말씀/해설/…)마다 구간(bounds)이 있고,
   성경은 장마다 파일이 따로 있습니다. 둘 다 같은 플레이어를 씁니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var RATE_KEY = 'cq_rate';
  var active = null;

  var audio = null;
  function sharedAudio() {
    if (audio) return audio;
    audio = document.getElementById('cqAudio');
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'cqAudio';
      audio.preload = 'metadata';
      document.body.appendChild(audio);
    }
    return audio;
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
    var au = sharedAudio();

    var state = {
      src: '',
      key: '',
      bounds: null,     // [시작초, 끝초] 또는 null
      cues: [],
      ready: false,
      error: false,
      rate: parseFloat(CQ.storeGet(RATE_KEY, 1)) || 1,
      lastCue: null,
      scrubbing: false
    };

    function boundsOf() {
      if (state.bounds) return { start: state.bounds[0], end: state.bounds[1] };
      var dur = isFinite(au.duration) ? au.duration : 0;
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

    function setPlaying(on) {
      playBtn.innerHTML = on ? PAUSE_ICON : PLAY_ICON;
      playBtn.setAttribute('aria-label', on ? '일시정지' : '재생');
      playBtn.classList.toggle('on', on);
    }

    function remember() {
      if (!state.key) return;
      CQ.storeSet('cq_pos_' + state.key, Math.floor(au.currentTime));
    }

    function emitCue(force) {
      if (!state.cues.length) return;
      var b = boundsOf();
      var t = Math.min(Math.max(au.currentTime, b.start), b.end) - b.start;
      // 큐의 s/e는 파일 전체 기준 초
      var cue = findCue(state.cues, au.currentTime);
      var key = cueKey(cue);
      if (!force && key === state.lastCue) return;
      state.lastCue = key;
      if (typeof options.onCue === 'function') options.onCue(key, cue);
      void t;
    }

    function clearCue() {
      if (state.lastCue === null) return;
      state.lastCue = null;
      if (typeof options.onCue === 'function') options.onCue(null, null);
    }

    /* ---- 오디오 이벤트 ---- */
    function onTime() {
      paintTime();
      if (!au.paused) emitCue(false);
      var b = boundsOf();
      if (state.bounds && au.currentTime >= b.end - 0.05 && !au.paused) {
        au.pause();
        au.currentTime = b.end;
        if (typeof options.onChapterEnd === 'function') options.onChapterEnd();
      }
    }

    function onLoaded() {
      if (!state.src) return;
      state.ready = true;
      state.error = false;
      au.playbackRate = state.rate;
      var b = boundsOf();
      var saved = state.key ? (CQ.storeGet('cq_pos_' + state.key, 0) || 0) : 0;
      if (saved > b.start + 3 && saved < b.end - 8) {
        au.currentTime = saved;
        setNote('이어 듣기');
      } else {
        au.currentTime = b.start;
      }
      paintTime();
      if (!state.cues.length) setNote('');
      if (typeof options.onReady === 'function') options.onReady();
      playBtn.disabled = false;
    }

    au.addEventListener('timeupdate', onTime);
    au.addEventListener('loadedmetadata', onLoaded);
    au.addEventListener('seeked', function () { paintTime(); emitCue(false); });
    au.addEventListener('play', function () { setPlaying(true); if (active && active !== api) active.pause(); active = api; });
    au.addEventListener('pause', function () { setPlaying(false); remember(); });
    au.addEventListener('ended', function () {
      setPlaying(false);
      if (state.key) CQ.storeDel('cq_pos_' + state.key);
      clearCue();
      if (typeof options.onEnded === 'function') options.onEnded();
    });

    /* ---- 조작 ---- */
    playBtn.addEventListener('click', function () {
      if (state.error) return;
      if (au.paused) {
        if (state.src && au.src.indexOf(state.src) < 0) load(state.src);
        au.playbackRate = state.rate;
        au.play().catch(function () {
          setNote('재생을 시작하지 못했어요. 다시 눌러 주세요.');
        });
      } else {
        au.pause();
      }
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
      try { au.currentTime = target; } catch (err) { /* 무시 */ }
      state.scrubbing = false;
      paintTime();
      emitCue(true);
    });

    speeds.addEventListener('click', function (event) {
      var btn = event.target.closest('.speed');
      if (!btn) return;
      state.rate = parseFloat(btn.dataset.rate) || 1;
      CQ.storeSet(RATE_KEY, state.rate);
      au.playbackRate = state.rate;
      paintRate();
    });

    /* ---- 공개 API ---- */
    var api = {
      el: el,
      load: function (options2) {
        var o = options2 || {};
        if (active && active !== api) active.pause();
        var sameTrack = o.src === state.src;
        state.src = o.src || '';
        state.bounds = o.bounds || null;
        state.cues = o.cues || [];
        state.key = o.resumeKey || '';
        state.ready = false;
        state.error = false;
        state.lastCue = null;
        playBtn.disabled = true;
        setNote(o.note || '음성 확인 중…');
        setPlaying(false);
        if (!sameTrack) {
          try { au.pause(); } catch (err) { /* 무시 */ }
          au.removeAttribute('src');
          au.load();
          au.src = state.src;
          au.load();
        } else {
          onLoaded();
        }
        return api;
      },
      setNote: setNote,
      pause: function () { try { au.pause(); } catch (err) { /* 무시 */ } },
      play: function () { return au.play(); },
      isPlaying: function () { return !au.paused && active === api; },
      jumpTo: function (key) {
        var cue = (state.cues || []).find(function (c) { return cueKey(c) === key; });
        if (!cue) return false;
        var wasPlaying = !au.paused && active === api;
        try { au.currentTime = Math.max(0, cue.s + 0.05); } catch (err) { return false; }
        state.lastCue = key;
        if (typeof options.onCue === 'function') options.onCue(key, cue);
        if (!wasPlaying) {
          au.playbackRate = state.rate;
          au.play().catch(function () { /* 사용자가 다시 누르면 됨 */ });
        }
        return true;
      },
      fail: function (message) {
        state.error = true;
        playBtn.disabled = true;
        setPlaying(false);
        setNote(message || '이 날짜는 음성이 아직 없어요');
      },
      destroy: function () { try { au.pause(); } catch (err) { /* 무시 */ } }
    };

    paintRate();
    return api;
  };
})(window.CQ);
