/* ==========================================================================
   공용 도우미 — 날짜, 안전한 렌더링, 시트, 토스트
   ========================================================================== */
window.CQ = window.CQ || {};

(function (CQ) {
  'use strict';

  var WEEK_KO = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------- 문자열 ---------- */
  // 화면에 넣는 모든 사용자 입력은 이 함수를 거칩니다 (XSS 방지).
  CQ.esc = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };

  CQ.nl2br = function (value) {
    return CQ.esc(value).replace(/\n/g, '<br>');
  };

  /* ---------- 날짜 ---------- */
  CQ.pad = function (n) { return String(n).padStart(2, '0'); };

  CQ.ymd = function (date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + CQ.pad(d.getMonth() + 1) + '-' + CQ.pad(d.getDate());
  };

  CQ.parseYmd = function (s) {
    var p = String(s || '').split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
  };

  /* 하루가 바뀌는 시각 — 자정(00:00).
     웹앱은 자정이 지나면 그날 기준으로 바뀝니다. */
  CQ.today = function () { return CQ.ymd(new Date()); };

  CQ.addDays = function (date, n) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + n);
    return d;
  };

  // 한 주는 주일 시작 — 주일(일) · 월 · 화 · 수 · 목 · 금 · 토요일
  // getDay()가 일=0 … 토=6 이므로 그 값만큼 앞으로 물리면 그 주의 주일이 됩니다.
  CQ.weekStartOf = function (dateOrYmd) {
    var d = typeof dateOrYmd === 'string' ? CQ.parseYmd(dateOrYmd) : new Date(dateOrYmd);
    var sunday = d.getDay();
    return CQ.ymd(CQ.addDays(d, -sunday));
  };

  CQ.weekDays = function (weekStart) {
    var start = CQ.parseYmd(weekStart);
    return Array.from({ length: 7 }, function (_, i) { return CQ.ymd(CQ.addDays(start, i)); });
  };

  CQ.weekEndOf = function (weekStart) {
    return CQ.ymd(CQ.addDays(CQ.parseYmd(weekStart), 6));
  };

  CQ.koDate = function (ymd) {
    var d = CQ.parseYmd(ymd);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WEEK_KO[d.getDay()] + '요일';
  };

  CQ.mdKo = function (ymd) {
    var d = CQ.parseYmd(ymd);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  };

  CQ.slashMd = function (ymd) {
    var d = CQ.parseYmd(ymd);
    return (d.getMonth() + 1) + '/' + d.getDate();
  };

  CQ.weekRangeLabel = function (weekStart) {
    return CQ.slashMd(weekStart) + ' – ' + CQ.slashMd(CQ.weekEndOf(weekStart));
  };

  CQ.relativeDay = function (ymd) {
    var today = CQ.today();
    if (ymd === today) return '오늘';
    if (ymd === CQ.ymd(CQ.addDays(CQ.parseYmd(today), -1))) return '어제';
    var d = CQ.parseYmd(ymd);
    var t = CQ.parseYmd(today);
    var diff = Math.round((t - d) / 86400000);
    if (diff > 1 && diff < 7) return diff + '일 전';
    return CQ.slashMd(ymd);
  };

  CQ.timeKo = function (iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var h = d.getHours();
    var ampm = h < 12 ? '오전' : '오후';
    var hh = h % 12 === 0 ? 12 : h % 12;
    return ampm + ' ' + hh + ':' + CQ.pad(d.getMinutes());
  };

  /* ---------- 사람 ---------- */
  // 프로필 색깔 10가지 — 구역원이 직접 고를 수 있는 팔레트입니다.
  // 고른 색이 없으면 예전처럼 이름/아이디 해시로 색을 정합니다(기존 색 그대로 유지).
  var COLORS = ['#3f6b52', '#3c6788', '#ad5540', '#7d5a94', '#a97c37', '#4a7a6e', '#a3546a', '#5f6b3a', '#7a6446', '#3f5d7a'];
  CQ.AVATAR_COLORS = COLORS.slice();

  // 저장된 색이 팔레트 안의 값일 때만 인정합니다 (직접 넣은 값·오타 방지).
  CQ.isAvatarColor = function (color) {
    return typeof color === 'string' && COLORS.indexOf(String(color).toLowerCase()) >= 0;
  };

  CQ.memberColor = function (member) {
    if (!member) return COLORS[0];
    if (member.color && CQ.isAvatarColor(member.color)) return String(member.color).toLowerCase();
    var key = String(member.id || member.name || '');
    var sum = 0;
    for (var i = 0; i < key.length; i++) sum = (sum + key.charCodeAt(i) * (i + 1)) % 9973;
    return COLORS[sum % COLORS.length];
  };

  CQ.initial = function (name) {
    var s = String(name || '?').trim();
    return s ? s.slice(0, 1) : '?';
  };

  CQ.avatarHtml = function (member, size) {
    var color = CQ.memberColor(member);
    var cls = size === 'lg' ? 'avatar lg' : 'avatar';
    return '<span class="' + cls + '" style="background:' + color + '" aria-hidden="true">' +
      CQ.esc(CQ.initial(member && member.name)) + '</span>';
  };

  /* ---------- 저장소 ---------- */
  CQ.storeGet = function (key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  };

  CQ.storeSet = function (key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (err) { return false; }
  };

  CQ.storeDel = function (key) {
    try { localStorage.removeItem(key); } catch (err) { /* 무시 */ }
  };

  /* ---------- 화면 ---------- */
  var toastTimer = null;
  CQ.toast = function (message) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  };

  var sheetState = { onClose: null };

  // 간단한 바텀 시트: html을 그대로 받되, 호출하는 쪽에서 esc()를 거친 값을 넘깁니다.
  CQ.openSheet = function (opts) {
    var wrap = document.getElementById('sheet');
    var body = document.getElementById('sheetBody');
    var title = document.getElementById('sheetTitle');
    if (!wrap || !body || !title) return null;
    title.textContent = opts.title || '';
    body.innerHTML = opts.html || '';
    wrap.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    sheetState.onClose = opts.onClose || null;
    if (typeof opts.onMount === 'function') opts.onMount(body);
    var closeBtn = document.getElementById('sheetCloseBtn');
    if (closeBtn) closeBtn.focus();
    return body;
  };

  CQ.closeSheet = function () {
    var wrap = document.getElementById('sheet');
    if (!wrap) return;
    wrap.classList.add('hidden');
    document.body.style.overflow = '';
    var body = document.getElementById('sheetBody');
    if (body) body.innerHTML = '';
    var cb = sheetState.onClose;
    sheetState.onClose = null;
    if (typeof cb === 'function') cb();
  };

  CQ.confirmSheet = function (opts) {
    return new Promise(function (resolve) {
      var body = CQ.openSheet({
        title: opts.title || '확인',
        html: '<p class="muted" style="margin:0 0 16px">' + CQ.esc(opts.message || '') + '</p>' +
          '<div class="row" style="gap:8px">' +
          '<button class="btn btn-block" id="cfCancel" type="button">취소</button>' +
          '<button class="btn btn-primary btn-block" id="cfOk" type="button">' + CQ.esc(opts.okText || '확인') + '</button>' +
          '</div>',
        onClose: function () { resolve(false); },
        onMount: function (root) {
          root.querySelector('#cfCancel').addEventListener('click', function () { CQ.closeSheet(); });
          root.querySelector('#cfOk').addEventListener('click', function () {
            sheetState.onClose = null;
            CQ.closeSheet();
            resolve(true);
          });
        }
      });
      if (!body) resolve(false);
    });
  };

  /* ---------- 기타 ---------- */
  CQ.debounce = function (fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      var self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait || 200);
    };
  };

  CQ.uid = function () {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  };

  /* ---------- 문단·문장 나누기 (음성 타임스탬프와 1:1로 맞춰야 함) ---------- */
  CQ.splitBlocks = function (text) {
    var t = String(text == null ? '' : text).replace(/\\n/g, '\n').trim();
    if (!t) return [];
    return t.split(/\n\s*\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  };

  CQ.splitSentences = function (text) {
    var out = [];
    var buf = '';
    var i = 0;
    var n = text.length;
    var enders = '.!?…';
    while (i < n) {
      var ch = text[i];
      buf += ch;
      if (enders.indexOf(ch) >= 0) {
        var j = i + 1;
        while (j < n && enders.indexOf(text[j]) >= 0) { buf += text[j]; j++; }
        if (j >= n || /\s/.test(text[j])) {
          var s = buf.trim();
          if (s) out.push(s);
          buf = '';
        }
        i = j;
        continue;
      }
      i++;
    }
    var tail = buf.trim();
    if (tail) out.push(tail);
    return out;
  };
})(window.CQ);
