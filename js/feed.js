/* ==========================================================================
   나눔 피드 한 벌 — 나눔(묵상) 탭과 기도제목 탭이 같은 코드를 씁니다.
   --------------------------------------------------------------------------
   저장 표는 예전 그대로 prayers 하나이고, kind 로만 갈립니다.
     kind = 'meditation' → 나눔 탭 (묵상)
     kind = 'prayer'     → 기도제목 탭
   그래서 예전에 쌓인 글도 한 줄도 옮기지 않고 그대로 이어집니다.

   쓰는 쪽:
     var card = CQ.Feed.html({ id: 'md', kicker: '나눔', title: '묵상', ... });
     host.innerHTML = card;
     var feed = CQ.Feed.mount(host, { kind: 'meditation', id: 'md', ... });
     feed.paint();
   ========================================================================== */
(function (CQ) {
  'use strict';

  function listOf(kind) {
    return kind === 'prayer' ? (CQ.state.prayers || []) : (CQ.state.meditations || []);
  }
  function me() { return CQ.state.me; }
  function memberOf(id) {
    return (CQ.state.members || []).find(function (x) { return x.id === id; }) ||
      { id: id, name: '(알 수 없음)' };
  }
  function nameOf(id) {
    var m = (CQ.state.members || []).find(function (x) { return x.id === id; });
    return m ? m.name : '';
  }

  /* ---------------------------------------------------------------- 그리기 */
  function html(opts) {
    var id = opts.id;
    return '<div class="card">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="kicker plain">' + CQ.esc(opts.kicker || '나눔') + '</div>' +
            '<h2 class="card-title" style="margin:2px 0 0">' + CQ.esc(opts.title || '') + '</h2>' +
          '</div>' +
          '<div class="row" style="gap:6px;align-items:center;flex:none">' +
            (opts.chipId ? '<span class="chip" id="' + opts.chipId + '"></span>' : '') +
            '<span class="tiny faint" id="' + id + 'FeedCount"></span>' +
          '</div>' +
        '</div>' +
        '<div class="composer">' +
          '<textarea id="' + id + 'Text" maxlength="400" placeholder="' +
            CQ.esc(opts.placeholder || '') + '"></textarea>' +
          '<div class="composer-foot">' +
            '<span class="tiny faint" id="' + id + 'Count">0/400</span>' +
            '<button class="btn btn-primary btn-sm" id="' + id + 'Send" type="button">올리기</button>' +
          '</div>' +
        '</div>' +
        '<div id="' + id + 'Feed"></div>' +
        (opts.foot ? '<p class="tiny faint" style="margin:10px 0 0">' + CQ.esc(opts.foot) + '</p>' : '') +
      '</div>';
  }

  function postHtml(p, amenLabel) {
    var m = memberOf(p.member_id);
    var amenBy = p.amen_by || [];
    var iAmen = amenBy.indexOf(me()) >= 0;
    var names = amenBy.map(nameOf).filter(Boolean);
    var namesText = names.length
      ? (names.slice(0, 3).join(' · ') + (names.length > 3 ? ' 외 ' + (names.length - 3) + '명' : ''))
      : '';
    return '<div class="post" data-p="' + CQ.esc(p.id) + '">' +
      '<div class="post-head">' + CQ.avatarHtml(m) +
        '<span class="post-name">' + CQ.esc(m.name) + '</span>' +
        '<span class="post-day">' + CQ.esc(CQ.timeKo(p.created_at)) + '</span>' +
      '</div>' +
      '<div class="post-body">' + CQ.nl2br(p.body) + '</div>' +
      '<div class="post-foot">' +
        '<button class="amen-btn' + (iAmen ? ' on' : '') + '" type="button" data-amen="' + CQ.esc(p.id) + '">' +
          amenLabel + (amenBy.length ? ' ' + amenBy.length : '') +
        '</button>' +
        (namesText ? '<span class="amen-who">' + CQ.esc(namesText) + '</span>' : '') +
        (p.member_id === me() ? '<button class="post-del" type="button" data-del="' + CQ.esc(p.id) + '">삭제</button>' : '') +
      '</div></div>';
  }

  /* ---------------------------------------------------------------- 달기 */
  function mount(root, opts) {
    var kind = opts.kind;
    var id = opts.id;
    var amenLabel = opts.amenLabel || '🙏 함께 기도해요';
    var busy = false;

    var ta = root.querySelector('#' + id + 'Text');
    var sendBtn = root.querySelector('#' + id + 'Send');
    var countEl = root.querySelector('#' + id + 'Count');
    var feedEl = root.querySelector('#' + id + 'Feed');
    var headCount = root.querySelector('#' + id + 'FeedCount');

    function paint() {
      var list = listOf(kind);
      if (headCount) headCount.textContent = list.length ? list.length + '개' : '';
      if (!feedEl) return;
      if (!list.length) {
        feedEl.innerHTML = '<div class="empty"><span class="big">' + (opts.emptyIcon || '🌱') + '</span>' +
          CQ.esc(opts.emptyText || '첫 나눔을 남겨 보세요') + '</div>';
        return;
      }
      var html_ = '';
      var lastDay = null;
      list.forEach(function (p) {
        if (p.day !== lastDay) {
          lastDay = p.day;
          html_ += '<div class="day-sep">' + CQ.esc(CQ.relativeDay(p.day)) + ' · ' + CQ.esc(CQ.mdKo(p.day)) + '</div>';
        }
        html_ += postHtml(p, amenLabel);
      });
      feedEl.innerHTML = html_;
      feedEl.querySelectorAll('[data-amen]').forEach(function (btn) {
        btn.addEventListener('click', function () { toggleAmen(btn.dataset.amen); });
      });
      feedEl.querySelectorAll('[data-del]').forEach(function (btn) {
        btn.addEventListener('click', function () { removePost(btn.dataset.del); });
      });
    }

    function setCount() {
      if (countEl && ta) countEl.textContent = ta.value.length + '/400';
    }

    async function send() {
      if (busy || !ta) return;
      var body = (ta.value || '').trim();
      if (!body) { CQ.toast('나눌 내용을 적어 주세요'); ta.focus(); return; }
      if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
      busy = true;
      if (sendBtn) sendBtn.disabled = true;
      try {
        await CQ.DB.addPrayer({ member_id: me(), kind: kind, body: body, day: CQ.today() });
        ta.value = '';
        setCount();
        await CQ.refresh();
        paint();
        CQ.toast(opts.doneToast || '올렸어요 🌿');
        if (feedEl) feedEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        CQ.toast(err && err.message ? err.message : '올리지 못했어요');
      } finally {
        busy = false;
        if (sendBtn) sendBtn.disabled = false;
      }
    }

    async function toggleAmen(postId) {
      if (!me()) { CQ.toast('먼저 내 이름을 골라 주세요'); return; }
      var post = listOf(kind).find(function (p) { return p.id === postId; });
      if (!post) return;
      var on = (post.amen_by || []).indexOf(me()) < 0;
      try {
        await CQ.DB.setAmen(postId, me(), on);
        await CQ.refresh();
        paint();
        if (on) CQ.toast('함께 기도할게요 🙏');
      } catch (err) {
        CQ.toast(err && err.message ? err.message : '저장하지 못했어요');
      }
    }

    async function removePost(postId) {
      var ok = await CQ.confirmSheet({
        title: '지우기',
        message: '이 글을 지우면 함께 기도 표시도 함께 사라집니다.',
        okText: '지우기'
      });
      if (!ok) return;
      try {
        await CQ.DB.deletePrayer(postId);
        await CQ.refresh();
        paint();
        CQ.toast('지웠어요');
      } catch (err) {
        CQ.toast(err && err.message ? err.message : '지우지 못했어요');
      }
    }

    if (ta) ta.addEventListener('input', setCount);
    if (sendBtn) sendBtn.addEventListener('click', send);
    if (ta) {
      ta.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); send(); }
      });
    }

    return {
      paint: paint,
      draft: function () { return ta ? ta.value : ''; }
    };
  }

  CQ.Feed = { html: html, mount: mount, listOf: listOf };
})(window.CQ);
