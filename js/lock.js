/* ==========================================================================
   구역 전용 비밀번호 잠금 (4자리)
   --------------------------------------------------------------------------
   앱을 열면 이 화면이 먼저 뜨고, 번호가 맞아야 그 뒤의 구역 자료를 그립니다.
   자료 요청(CQ.DB)은 잠금이 풀린 뒤에만 시작되므로, 잠긴 동안에는 이름·성경
   장수·기도제목·모임 내용이 이 화면 뒤로 한 줄도 실려 나가지 않습니다.

   통과하면 localStorage('cell_qt_pass_ok_v1')에 번호를 남겨 다음 방문부터는
   묻지 않습니다.

   ?demo=1           → 예전처럼 잠금 없이 (화면 확인·테스트용)
   ?demo=1&lock=1    → 데모인데 잠금 화면부터 (잠금 화면 테스트용)
   ?lock=1           → 실서버 모드에서도 이번 방문은 무조건 잠금 화면부터
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};
  var KEY = 'cell_qt_pass_ok_v1';
  var CODE = String(cfg.CELL_PASSCODE || '1004');

  var qs = String(location.search || '');
  var DEMO = /(^|[?&])demo=1(&|$)/.test(qs);
  var FORCE = /(^|[?&])lock=1(&|$)/.test(qs);

  function readStored() {
    try { return localStorage.getItem(KEY); } catch (err) { return null; }
  }
  function writeStored(value) {
    try { localStorage.setItem(KEY, value); return true; } catch (err) { return false; }
  }

  var passed = readStored() === CODE;
  var state = {
    locked: FORCE ? true : (DEMO ? false : !passed),
    code: passed ? CODE : ''
  };
  var opened = false;          // 잠금이 풀린 뒤 앱을 이미 띄웠는지
  var dom = null;

  function setLocked(on) {
    state.locked = on;
    document.documentElement.classList.toggle('is-locked', on);
  }

  function digits(value) {
    return String(value || '').replace(/[^0-9]/g, '').slice(0, 4);
  }

  function showError(message) {
    if (!dom) return;
    dom.msg.textContent = message;
    dom.card.classList.remove('shake');
    // 같은 동작을 다시 트릭해도 흔들림이 다시 보이도록 강제로 다시 읽힌다
    void dom.card.offsetWidth;
    dom.card.classList.add('shake');
    dom.input.setAttribute('aria-invalid', 'true');
  }

  function clearError() {
    if (!dom) return;
    dom.msg.textContent = '';
    dom.input.removeAttribute('aria-invalid');
  }

  function unlock(onUnlocked) {
    var value = digits(dom ? dom.input.value : '');
    if (value.length < 4) {
      showError('4자리를 모두 입력해 주세요.');
      return;
    }
    if (value !== CODE) {
      showError('비밀번호가 맞지 않아요. 다시 확인해 주세요.');
      if (dom) {
        dom.input.value = '';
        dom.input.focus();
      }
      return;
    }

    writeStored(CODE);
    state.code = CODE;
    clearError();
    if (dom) dom.input.blur();
    setLocked(false);
    start(onUnlocked);
  }

  function start(onUnlocked) {
    if (opened) return;
    opened = true;
    if (dom && dom.screen) dom.screen.setAttribute('hidden', '');
    try {
      onUnlocked();
    } catch (err) {
      console.error('[cell-qt] lock unlock', err);
    }
  }

  function bind(onUnlocked) {
    var input = dom.input;
    input.addEventListener('input', function () {
      var clean = digits(input.value);
      if (clean !== input.value) input.value = clean;
      clearError();
      if (clean.length === 4) unlock(onUnlocked);      // 4자리가 차면 바로 확인
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        unlock(onUnlocked);
      }
    });
    // 숫자 키패드에서 '완료'를 누른 경우
    input.addEventListener('change', function () { unlock(onUnlocked); });
    if (dom.btn) dom.btn.addEventListener('click', function () { unlock(onUnlocked); });
    dom.form.addEventListener('submit', function (event) {
      event.preventDefault();
      unlock(onUnlocked);
    });
  }

  CQ.Lock = {
    passcode: CODE,
    storageKey: KEY,

    isLocked: function () { return state.locked; },

    /* Supabase 요청 헤더('x-cell-code')에 실을 값 — 잠금이 풀리기 전에는 빈 값 */
    code: function () { return state.locked ? '' : state.code; },

    /* 잠겨 있으면 잠금 화면을 띄우고, 풀리면 onUnlocked를 한 번 부른다 */
    gate: function (onUnlocked) {
      var done = function () { start(onUnlocked); };
      var screen = document.getElementById('lockScreen');
      if (!screen) {                       // 잠금 화면이 없으면 그냥 연다
        setLocked(false);
        done();
        return;
      }
      dom = {
        screen: screen,
        card: screen.querySelector('.lock-card'),
        form: screen.querySelector('#lockForm'),
        input: screen.querySelector('#lockInput'),
        btn: screen.querySelector('#lockBtn'),
        msg: screen.querySelector('#lockMsg')
      };
      if (!state.locked) {
        setLocked(false);
        done();
        return;
      }
      setLocked(true);
      bind(onUnlocked);
      if (dom.input) {
        dom.input.value = '';
        setTimeout(function () { try { dom.input.focus(); } catch (err) { /* 무시 */ } }, 80);
      }
    },

    /* 이 기기의 기억을 지우고 잠근다 (다음에 열 때 다시 묻는다) */
    lockAgain: function () {
      try { localStorage.removeItem(KEY); } catch (err) { /* 무시 */ }
      state.code = '';
      setLocked(true);
    }
  };
})(window.CQ);
