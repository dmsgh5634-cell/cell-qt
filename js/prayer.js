/* ==========================================================================
   탭 4 — 기도제목
   --------------------------------------------------------------------------
   예전 '나눔' 탭에 함께 있던 기도제목 피드를 그대로 옮겨 왔습니다.
   저장 표(prayers)와 kind('prayer')가 같아서, 이미 쌓인 기도제목과 아멘이
   한 줄도 사라지지 않고 그대로 보입니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var st = { el: null, feed: null };

  function me() { return CQ.state.me; }

  function render(container) {
    st.el = container;
    container.innerHTML =
      CQ.Feed.html({
        id: 'pg',
        kicker: '함께 기도해요',
        title: '기도제목',
        placeholder: '함께 기도할 제목을 한 줄로 적어 주세요.',
        emptyIcon: '🙏',
        emptyText: '첫 기도제목을 남겨 보세요',
        doneToast: '기도제목을 올렸어요 🙏',
        chipId: 'pgWeekStat',
        foot: '올린 기도제목에는 구역원이 ‘함께 기도해요’로 아멘할 수 있어요. 응답받은 제목은 ☐ 응답됨을 눌러 아래 ‘응답된 기도제목’으로 내려 두세요.'
      });

    st.feed = CQ.Feed.mount(container, {
      id: 'pg',
      kind: 'prayer',
      emptyIcon: '🙏',
      emptyText: '첫 기도제목을 남겨 보세요',
      doneToast: '기도제목을 올렸어요 🙏'
    });

    paint();
  }

  function paint() {
    if (!st.el) return;
    if (st.feed) st.feed.paint();
    var chip = st.el.querySelector('#pgWeekStat');
    if (chip) {
      var list = CQ.Feed.listOf('prayer');
      var amens = list.reduce(function (n, p) { return n + (p.amen_by || []).length; }, 0);
      var answered = list.filter(function (p) { return p.answered_at; }).length;
      var bits = [];
      if (amens) bits.push('아멘 ' + amens);
      if (answered) bits.push('응답 ' + answered);
      chip.textContent = bits.join(' · ');
      chip.classList.toggle('on', bits.length > 0);
    }
  }

  CQ.panes = CQ.panes || {};
  CQ.panes.prayer = {
    render: render,
    onShow() { paint(); },
    refresh() { paint(); }
  };
})(window.CQ);
