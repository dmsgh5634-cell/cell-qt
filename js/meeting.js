/* ==========================================================================
   탭 4 — 구역 모임
   이번 주 함께 볼 말씀·나눔 질문·찬양 2곡. 인도자가 그 자리에서 고칠 수 있습니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};
  var st = { el: null, expanded: {} };

  function meeting() {
    var row = CQ.state.meeting;
    var base = cfg.DEFAULT_MEETING || {};
    if (!row) {
      return {
        title: base.title || '',
        reference: base.reference || '',
        passage: base.passage || '',
        questions: (base.questions || []).slice(),
        songs: (base.songs || []).slice(),
        empty: true
      };
    }
    return {
      title: row.title || '',
      reference: row.reference || '',
      passage: row.passage || '',
      questions: Array.isArray(row.questions) ? row.questions : [],
      songs: Array.isArray(row.songs) ? row.songs : [],
      updated_at: row.updated_at,
      empty: !(row.title || row.reference || row.passage || (row.questions || []).length || (row.songs || []).length)
    };
  }

  function ytUrl(song) {
    var link = String(song.youtube || '').trim();
    if (link) return link;
    var q = [song.title, '찬양'].filter(Boolean).join(' ');
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
  }

  function render(container) {
    st.el = container;
    container.innerHTML =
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

  function paint() {
    if (!st.el) return;
    var m = meeting();
    st.el.querySelector('#mtWeek').textContent =
      CQ.weekRangeLabel(CQ.state.weekStart) + ' · ' + cfg.LEADER_NOTE;

    var html = '';
    if (!m.title && !m.reference && !m.passage) {
      html += '<div class="empty"><span class="big">🕊️</span>이번 주 말씀을 아직 채우지 않았어요<br>' +
        '오른쪽 위 <b>✏️ 편집</b>으로 제목·본문·나눔 질문을 넣어 주세요</div>';
    } else {
      if (m.title) html += '<h2 class="card-title" style="margin-top:0">' + CQ.esc(m.title) + '</h2>';
      html += '<div class="row wrap" style="gap:6px;margin-bottom:10px">' +
        (m.reference ? '<span class="chip gold">' + CQ.esc(m.reference) + '</span>' : '') +
        '<span class="chip">이번 주 말씀</span></div>';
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

    // 찬양
    if (m.songs.length) {
      var songsHtml = '<div class="card-head"><div><div class="kicker plain">찬양</div>' +
        '<h2 class="card-title" style="margin:2px 0 0">이번 주 찬양 ' + m.songs.length + '곡</h2></div></div>';
      m.songs.forEach(function (song, i) {
        var open = Boolean(st.expanded[i]);
        songsHtml += '<div class="song">' +
          '<div class="song-head">' +
            '<span class="song-num">' + (i + 1) + '</span>' +
            '<div style="flex:1;min-width:0">' +
              '<h3 class="song-title">' + CQ.esc(song.title || '(제목 없음)') + '</h3>' +
              (song.key ? '<div class="tiny faint" style="margin-top:2px">' + CQ.esc(song.key) + '</div>' : '') +
            '</div>' +
          '</div>' +
          (song.lyrics
            ? '<div class="lyrics' + (open ? '' : ' clamped') + '">' + CQ.esc(song.lyrics) + '</div>' +
              '<button class="more-btn" type="button" data-more="' + i + '">' + (open ? '접기' : '가사 전체 보기') + '</button>'
            : '<p class="tiny faint" style="margin:8px 0 0">가사는 편집에서 붙여 넣을 수 있어요</p>') +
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
    }

    // 아래 안내
    var foot = st.el.querySelector('#mtFoot');
    var updated = m.updated_at ? ' · ' + CQ.esc(CQ.relativeDay(CQ.ymd(new Date(m.updated_at)))) + ' 고침' : '';
    foot.innerHTML = '<div class="row" style="gap:8px;align-items:flex-start">' +
      '<span class="chip" style="flex:none">모임 순서</span>' +
      '<span class="tiny muted">찬양 → 말씀 읽기 → 나눔 질문 → 함께 기도. 편집한 내용은 구역원 모두에게 바로 보입니다' + updated + '.</span></div>';
  }

  /* ---------------------------------------------------------------- 편집 */
  function openEditor() {
    var m = meeting();
    var questions = (m.questions || []).slice();
    while (questions.length < 3) questions.push('');
    var songs = (m.songs || []).slice();
    while (songs.length < 2) songs.push({ title: '', lyrics: '', youtube: '' });

    CQ.openSheet({
      title: '구역 모임 자료 수정',
      html:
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
            return '<div style="border:1px solid var(--line);border-radius:12px;padding:10px;margin-bottom:8px">' +
              '<div class="row" style="gap:6px;margin-bottom:6px">' +
                '<input data-st="' + i + '" maxlength="80" value="' + CQ.esc(s.title || '') + '" placeholder="곡 제목">' +
                '<button class="btn btn-ghost btn-sm" type="button" data-rms="' + i + '" aria-label="곡 삭제">✕</button>' +
              '</div>' +
              '<input data-su="' + i + '" maxlength="200" value="' + CQ.esc(s.youtube || '') + '" placeholder="유튜브 링크 (비우면 검색으로 연결)">' +
              '<textarea data-sl="' + i + '" placeholder="가사" style="margin-top:6px;min-height:96px">' + CQ.esc(s.lyrics || '') + '</textarea>' +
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
              if (!songs.length) songs.push({ title: '', lyrics: '', youtube: '' });
              drawSongs();
            });
          });
        }

        drawQs();
        drawSongs();

        root.querySelector('#edAddQ').addEventListener('click', function () {
          questions.push('');
          drawQs();
        });
        root.querySelector('#edAddSong').addEventListener('click', function () {
          songs.push({ title: '', lyrics: '', youtube: '' });
          drawSongs();
        });
        root.querySelector('#edCancel').addEventListener('click', function () { CQ.closeSheet(); });
        root.querySelector('#edSave').addEventListener('click', async function () {
          var btn = root.querySelector('#edSave');
          btn.disabled = true;
          try {
            await CQ.DB.saveMeeting(CQ.state.weekStart, {
              title: root.querySelector('#edTitle').value.trim(),
              reference: root.querySelector('#edRef').value.trim(),
              passage: root.querySelector('#edPassage').value.trim(),
              questions: questions.map(function (q) { return String(q || '').trim(); }).filter(Boolean),
              songs: songs.filter(function (s) {
                return String((s.title || '') + (s.lyrics || '') + (s.youtube || '')).trim();
              }).map(function (s) {
                return { title: String(s.title || '').trim(), lyrics: String(s.lyrics || ''), youtube: String(s.youtube || '').trim() };
              }),
              updated_by: CQ.state.me
            });
            await CQ.refresh();
            CQ.closeSheet();
            paint();
            CQ.toast('모임 자료를 저장했어요');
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
