/* ==========================================================================
   데이터 레이어
   --------------------------------------------------------------------------
   supabase 모드 : Supabase REST(PostgREST)를 fetch로 직접 호출 (SDK 없음 → 오프라인에도 안전)
   demo 모드     : config에 주소가 비어 있으면 이 브라우저의 localStorage에 저장

   두 모드는 같은 메서드 모양을 가지므로 화면 코드는 모드를 몰라도 됩니다.
   ========================================================================== */
(function (CQ) {
  'use strict';

  var cfg = window.CELL_CONFIG || {};
  // ?demo=1 을 붙이면 Supabase 주소가 있어도 이 브라우저에서만 저장하는 데모로 뜽니다.
  var FORCE_DEMO = /(^|[?&])demo=1(&|$)/.test(String(location.search || ''));
  var ONLINE = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) && !FORCE_DEMO;
  var REST = ONLINE ? String(cfg.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1' : '';

  var K = {
    seeded: 'cq_seed_v1',
    members: 'cq_members',
    checks: 'cq_checks',
    prayers: 'cq_prayers',
    amens: 'cq_amens',
    meetings: 'cq_meetings'
  };

  function nowIso() { return new Date().toISOString(); }
  function fail(message) { var err = new Error(message); err.friendly = true; throw err; }

  /* daily_checks 의 '나중에 생긴 칸' 두 개
     ------------------------------------------------------------------
       extra_chapters : 그날 따로 읽은 성경 장수
       sunday_mask    : 그 주 주일예배 참석 (1 = 1부, 2 = 2부, 4 = 저녁 / 중복 가능)

     둘 다 나중에 더한 칸이라, Supabase에서 alter table을 아직 안 돌렸으면
     서버가 42703(칸 없음)으로 되돌려 줍니다. 그때는 앱이 죽지 않고
     '이 칸은 없는 셈'으로 조용히 넘어가고, 나머지 체크는 그대로 저장합니다. */
  var extraOk = true;                       // false가 되면 extra_chapters 없이 주고받는다
  var sundayOk = true;                      // false가 되면 sunday_mask 없이 주고받는다
  var meetingOk = true;                     // false가 되면 meeting_done 없이 주고받는다
  var CHECK_COLUMNS = 'member_id,day,qt_done,read_mask,worship_done';

  /* 나중에 더한 칸 두 개 — 아직 alter table 전인 프로젝트에서도 앱이 죽지 않게
       prayers.answered_at   : 값이 있으면 '응답됨', null이면 '기도 중'
       cell_meeting.photos   : 구역공과 사진(data:image/jpeg;base64 문자열 배열)
     서버가 42703(칸 없음)으로 되돌려 주면 그 칸만 빼고 다시 주고받습니다. */
  var answeredOk = true;                    // false가 되면 answered_at 없이 읽는다
  var photosOk = true;                      // false가 되면 photos 없이 저장한다
  var colorOk = true;                       // false가 되면 members.color 없이 읽고 쓴다
  var sortOk = true;                        // false가 되면 members.sort_order 없이 읽고 쓴다
  var yearPrayerOk = true;                  // false가 되면 members.year_prayer 없이 읽고 쓴다

  // 한 해 기도제목 길이 제한 — 화면(input maxlength)과 저장이 같은 값을 씁니다.
  var YEAR_PRAYER_MAX = 200;

  function isMissingColumn(err, column) {
    if (!err) return false;
    var code = String(err.code || '');
    var msg = String(err.detail || '') + ' ' + String(err.serverMessage || '') + ' ' + String(err.message || '');
    return code === '42703' || (column && msg.indexOf(column) >= 0 && /does not exist|없/.test(msg));
  }

  function checkColumns() {
    return CHECK_COLUMNS +
      (extraOk ? ',extra_chapters' : '') +
      (sundayOk ? ',sunday_mask' : '') +
      (meetingOk ? ',meeting_done' : '');
  }

  function errText(err) {
    if (!err) return '';
    return String(err.detail || '') + ' ' + String(err.serverMessage || '') + ' ' + String(err.message || '');
  }

  // '응답됨' 칸이 아직 없을 때 — 앱을 멈추지 않고 무엇을 하면 되는지 알려 줍니다.
  function answeredSetupError() {
    var err = new Error('‘응답됨’ 표시를 저장하지 못했어요 — Supabase에서 schema.sql을 한 번 실행해 주세요');
    err.friendly = true;
    err.detail = 'prayers 표에 answered_at 칸(또는 update 권한)이 아직 없습니다. schema.sql을 SQL Editor에서 실행하면 생깁니다.';
    return err;
  }

  // 프로필 색깔(members.color) 칸이 아직 없을 때 — 앱을 멈추지 않고 무엇을 하면 되는지 알려 줍니다.
  function colorSetupError() {
    var err = new Error('색깔을 저장하지 못했어요 — schema.sql을 한 번 실행해 주세요');
    err.friendly = true;
    err.detail = 'members 표에 color 칸(그리고 members_update 정책·update 권한)이 아직 없습니다. schema.sql을 SQL Editor에서 실행하면 생깁니다.';
    return err;
  }

  // 구역원 순서(members.sort_order) 칸이 아직 없을 때 — 같은 방식으로 알려 줍니다.
  function sortSetupError() {
    var err = new Error('순서를 저장하지 못했어요 — schema.sql을 한 번 실행해 주세요');
    err.friendly = true;
    err.detail = 'members 표에 sort_order 칸(또는 update 권한)이 아직 없습니다. SQL Editor에서 alter table public.members add column if not exists sort_order integer; 를 실행하면 생깁니다.';
    return err;
  }

  // 한 해 기도제목(members.year_prayer) 칸이 아직 없을 때 — 같은 방식으로 알려 줍니다.
  function yearPrayerSetupError() {
    var err = new Error('한 해 기도제목을 저장하지 못했어요 — schema.sql을 한 번 실행해 주세요');
    err.friendly = true;
    err.detail = 'members 표에 year_prayer 칸(또는 update 권한)이 아직 없습니다. SQL Editor에서 alter table public.members add column if not exists year_prayer text; 를 실행하면 생깁니다.';
    return err;
  }

  /* 42703을 받았을 때 어느 칸이 없는지 가려내 그 칸만 끈다.
     메시지에 칸 이름이 있으면 그 칸, 없으면 있는 칸부터 하나씩 줄여 본다.
     (칸 문제가 아닌 오류면 false — 부르는 쪽이 그대로 알린다) */
  function dropMissingColumn(err) {
    var text = errText(err);
    if (meetingOk && text.indexOf('meeting_done') >= 0) { meetingOk = false; return true; }
    if (sundayOk && text.indexOf('sunday_mask') >= 0) { sundayOk = false; return true; }
    if (extraOk && text.indexOf('extra_chapters') >= 0) { extraOk = false; return true; }
    if (isMissingColumn(err)) {
      if (meetingOk) { meetingOk = false; return true; }
      if (sundayOk) { sundayOk = false; return true; }
      if (extraOk) { extraOk = false; return true; }
    }
    return false;
  }

  /* 모임 자료에는 악보 사진(base64, 수백 KB)이 들어갈 수 있습니다.
     화면이 30초마다 자료를 다시 받기 때문에, 통째로 매번 받으면 데이터를 많이 씁니다.
     그래서 updated_at만 먼저 물어보고 바뀐 게 없으면 갖고 있던 값을 그대로 씁니다. */
  var meetingCache = {};   // week_start → { stamp, row }

  /* ------------------------------------------------------------------ 원격 */
  function headers(extra) {
    // Supabase의 새 publishable 키(sb_publishable_…)는 apikey 헤더로만 보냅니다.
    // 예전 anon JWT(eyJ…)일 때만 Authorization에도 같이 실어 보냅니다.
    var key = cfg.SUPABASE_ANON_KEY;
    var base = {
      apikey: key,
      'Content-Type': 'application/json'
    };
    if (/^eyJ/.test(String(key))) base.Authorization = 'Bearer ' + key;
    // 구역 비밀번호 — 잠금이 풀린 뒤에만, 사용자가 넣은 번호를 그대로 싣습니다.
    // passcode_rls.sql(Supabase RLS)을 켜 두면 이 헤더가 없는 요청은 DB에서 막힙니다.
    var cellCode = (CQ.Lock && typeof CQ.Lock.code === 'function') ? CQ.Lock.code() : '';
    if (cellCode) base['x-cell-code'] = String(cellCode);
    if (extra) Object.keys(extra).forEach(function (k) { base[k] = extra[k]; });
    return base;
  }

  async function rq(path, options) {
    var opts = options || {};
    var res;
    try {
      res = await fetch(REST + path, {
        method: opts.method || 'GET',
        headers: headers(opts.headers),
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    } catch (err) {
      fail('연결이 안 됩니다. 인터넷을 확인하고 잠시 뒤 다시 시도해 주세요.');
    }
    if (!res.ok) {
      var detail = '';
      var info = null;
      try {
        detail = await res.text();
        info = JSON.parse(detail);
      } catch (err) { detail = detail || ''; }
      console.warn('[cell-qt] REST', res.status, path, detail);

      var err = new Error('저장하지 못했어요 (' + res.status + ')');
      err.status = res.status;
      if (info && info.code) err.code = info.code;
      if (info && info.message) err.serverMessage = info.message;
      if (info && (info.code === 'PGRST205' || info.code === '42P01' || res.status === 404)) {
        err.message = 'Supabase에 표가 아직 없습니다';
        err.setup = true;
        err.detail = 'schema.sql을 SQL Editor에서 한 번 실행해 주세요.';
      } else if (info && info.code === '42501') {
        err.message = 'Supabase가 표 접근을 막았습니다 (권한 없음)';
        err.setup = true;
        err.detail = 'schema.sql을 한 번 더 실행해 주세요. 표는 있는데 anon 권한(GRANT)이 없어서 생기는 오류입니다.';
      } else if (res.status === 401 || res.status === 403) {
        err.message = 'Supabase가 이 요청을 막았습니다';
        err.setup = true;
        err.detail = 'schema.sql의 GRANT(권한) 구문과 RLS 정책을 실행했는지 확인해 주세요. 표를 이미 만들었다면 schema.sql을 한 번 더 실행하면 됩니다.';
      } else if (res.status === 400 && info && info.code === '23505') {
        err.friendly = true;
        err.message = '이미 있는 이름이에요.';
      }
      throw err;
    }
    if (opts.method === 'DELETE' || res.status === 204) return null;
    var text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text); } catch (err) { return null; }
  }

  var remote = {
    /* 구역원 목록 — sort_order(사용자가 정한 순서) → created_at(만든 순서) 차례.
       sort_order·color 는 나중에 더한 칸이라, 아직 alter table 전이면(42703)
       그 칸만 빼고 다시 받습니다 (앱은 멈추지 않습니다). */
    members: async function () {
      var rows = null;
      // 칸이 한꺼번에 둘 이상 없을 수 있어(color·sort_order·year_prayer) 넉넉히 돌립니다
      for (var attempt = 0; attempt < 5; attempt++) {
        var cols = ['id', 'name'];
        if (colorOk) cols.push('color');
        if (sortOk) cols.push('sort_order');
        if (yearPrayerOk) cols.push('year_prayer');
        cols.push('created_at');
        try {
          rows = await rq('/members?select=' + cols.join(',') +
            '&order=' + (sortOk ? 'sort_order.asc.nullslast,created_at.asc' : 'created_at.asc'));
          break;
        } catch (err) {
          /* 42703이면 어느 칸이 없는지부터 가립니다. 서버 메시지에는 칸 이름이 들어 있어
             정확히 그 칸만 빼고 다시 받습니다. 이름을 알 수 없는 42703이면 나중에 더한
             칸(year_prayer → sort_order → color)부터 하나씩 빼 봅니다. */
          var text = errText(err);
          if (yearPrayerOk && text.indexOf('year_prayer') >= 0) { yearPrayerOk = false; continue; }
          if (sortOk && text.indexOf('sort_order') >= 0) { sortOk = false; continue; }
          if (colorOk && text.indexOf('color') >= 0) { colorOk = false; continue; }
          if (isMissingColumn(err)) {
            if (yearPrayerOk) { yearPrayerOk = false; continue; }
            if (sortOk) { sortOk = false; continue; }
            if (colorOk) { colorOk = false; continue; }
          }
          throw err;
        }
      }
      return (rows || []).map(function (r) {
        r.color = r.color && CQ.isAvatarColor(r.color) ? String(r.color).toLowerCase() : null;
        r.sort_order = (r.sort_order === null || r.sort_order === undefined || r.sort_order === '')
          ? null : Number(r.sort_order);
        // 칸이 아직 없으면 화면이 '아직 없어요'를 그릴 수 있게 빈 문자열로 맞춰 둡니다
        r.year_prayer = typeof r.year_prayer === 'string' ? r.year_prayer : '';
        return r;
      });
    },
    addMember: async function (name) {
      var rows = await rq('/members?select=id,name,created_at', {
        method: 'POST',
        body: { name: name },
        headers: { Prefer: 'return=representation' }
      });
      return rows && rows[0];
    },
    removeMember: async function (id) {
      await rq('/members?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    },
    // 프로필 색깔 — members 한 줄의 color 칸만 바꿉니다.
    updateMemberColor: async function (id, color) {
      var value = color && CQ.isAvatarColor(color) ? String(color).toLowerCase() : null;
      if (color && !value) fail('이 색은 쓸 수 없어요');
      try {
        await rq('/members?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH',
          body: { color: value },
          headers: { Prefer: 'return=minimal' }
        });
      } catch (err) {
        if (isMissingColumn(err, 'color')) { colorOk = false; throw colorSetupError(); }
        if (err && (err.status === 401 || err.status === 403 || err.code === '42501')) {
          var denied = new Error('색깔을 저장할 권한이 없어요 — schema.sql을 한 번 더 실행해 주세요');
          denied.friendly = true;
          throw denied;
        }
        throw err;
      }
      colorOk = true;
      return true;
    },
    /* 구역원 순서 저장 — 받은 id 순서대로 sort_order 0,1,2… 를 넣습니다.
       PostgREST는 줄마다 다른 값을 한 번에 넣을 수 없어 순서대로 PATCH 합니다
       (구역원 10명이면 요청 10번, 한 번 옮길 때만 나갑니다). */
    updateMemberOrders: async function (orderedIds) {
      if (!sortOk) throw sortSetupError();
      var ids = (orderedIds || []).slice();
      try {
        for (var i = 0; i < ids.length; i++) {
          await rq('/members?id=eq.' + encodeURIComponent(ids[i]), {
            method: 'PATCH',
            body: { sort_order: i },
            headers: { Prefer: 'return=minimal' }
          });
        }
      } catch (err) {
        if (isMissingColumn(err, 'sort_order')) { sortOk = false; throw sortSetupError(); }
        if (err && (err.status === 401 || err.status === 403 || err.code === '42501')) {
          var denied = new Error('순서를 저장할 권한이 없어요 — schema.sql을 한 번 더 실행해 주세요');
          denied.friendly = true;
          throw denied;
        }
        throw err;
      }
      sortOk = true;
      return true;
    },
    /* 한 해 기도제목 — members 한 줄의 year_prayer 칸만 바꿉니다.
       빈 값이면 null 로 지우고, 저장한 값을 그대로 돌려줍니다(화면이 그 값을 씁니다). */
    updateMemberYearPrayer: async function (id, text) {
      if (!yearPrayerOk) throw yearPrayerSetupError();
      var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, YEAR_PRAYER_MAX);
      try {
        await rq('/members?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH',
          body: { year_prayer: value || null },
          headers: { Prefer: 'return=minimal' }
        });
      } catch (err) {
        if (isMissingColumn(err, 'year_prayer')) { yearPrayerOk = false; throw yearPrayerSetupError(); }
        if (err && (err.status === 401 || err.status === 403 || err.code === '42501')) {
          var denied = new Error('한 해 기도제목을 저장할 권한이 없어요 — schema.sql을 한 번 더 실행해 주세요');
          denied.friendly = true;
          throw denied;
        }
        throw err;
      }
      yearPrayerOk = true;
      return value;
    },
    /* 날짜 범위로 daily_checks 를 받습니다.
       나눔·출석 탭은 이번 주(일~토)만, 성경 탭 달력은 보는 달 한 달치를
       (이번 주가 그 달에 걸치지 않으면 이번 주까지 함께) 요청합니다.
       구역원 10명 × 31일 ≈ 310줄이라 한 번에 받아도 가볍습니다. */
    checks: async function (weekStart, weekEnd) {
      var tail = '&day=gte.' + weekStart + '&day=lte.' + weekEnd + '&order=day.asc&limit=2000';
      var rows = null;
      var tries = 0;
      while (rows === null) {
        try {
          rows = await rq('/daily_checks?select=' + checkColumns() + tail);
        } catch (err) {
          // 아직 alter table 전인 칸이 있으면 그 칸만 빼고 다시 (최대 세 번)
          if (tries++ >= 3 || !dropMissingColumn(err)) throw err;
        }
      }
      return (rows || []).map(function (r) {
        r.extra_chapters = Number(r.extra_chapters) || 0;
        r.sunday_mask = Number(r.sunday_mask) || 0;
        r.meeting_done = Boolean(r.meeting_done);
        return r;
      });
    },
    saveCheck: async function (row) {
      async function put(body) {
        await rq('/daily_checks?on_conflict=member_id,day', {
          method: 'POST',
          body: [body],
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }
        });
      }
      for (var attempt = 0; attempt < 4; attempt++) {
        var body = Object.assign({}, row);
        if (!extraOk) delete body.extra_chapters;
        if (!sundayOk) delete body.sunday_mask;
        if (!meetingOk) delete body.meeting_done;
        try {
          await put(body);
          return row;                    // 없는 칸만 빼고 나머지 체크는 저장됐다
        } catch (err) {
          if (!dropMissingColumn(err)) throw err;
        }
      }
      throw new Error('저장하지 못했어요');
    },
    // kind 를 주면 그 종류(meditation · prayer)만 받는다 — 나눔 탭과 기도제목 탭이
    // 서로의 글에 밀리지 않고 각자의 최근 글을 그대로 보여 주기 위해서다.
    prayers: async function (limit, kind) {
      var tail = '&order=created_at.desc&limit=' + (limit || 60) +
        (kind ? '&kind=eq.' + encodeURIComponent(kind) : '');
      // select=* 로 받으면 아직 없는 칸(answered_at)도 오류 없이 빠져서 옵니다.
      // 서답에 그 칸이 아예 없으면 = alter table 전 → '응답됨' 저장 전에 미리 알고 있도록.
      var rows = await rq('/prayers?select=*,prayer_amens(member_id)' + tail);
      if (rows && rows.length && !Object.prototype.hasOwnProperty.call(rows[0], 'answered_at')) {
        answeredOk = false;
      }
      return (rows || []).map(function (r) {
        return {
          id: r.id,
          member_id: r.member_id,
          kind: r.kind,
          body: r.body,
          day: r.day,
          created_at: r.created_at,
          answered_at: r.answered_at || null,
          amen_by: (r.prayer_amens || []).map(function (a) { return a.member_id; })
        };
      });
    },
    /* 한 주(일~토) 기도제목 — 구역장 모드의 '한 주 기도제목'이 주차마다 새로
       읽는 목록입니다. kind='prayer' 이고 day 가 그 주 범위 안인 줄만 받습니다
       (day === week_start 인 줄이 그 주의 대표 줄). 표·칸은 그대로 prayers 입니다. */
    prayersWeek: async function (weekStart, weekEnd) {
      var rows = await rq('/prayers?select=id,member_id,kind,body,day,created_at' +
        '&kind=eq.prayer&day=gte.' + weekStart + '&day=lte.' + weekEnd +
        '&order=created_at.asc&limit=500');
      return (rows || []).map(function (r) {
        return {
          id: r.id,
          member_id: r.member_id,
          kind: r.kind,
          body: r.body,
          day: r.day,
          created_at: r.created_at
        };
      });
    },
    // '응답됨' 체크 — answered_at 에 시각을 넣고, 해제하면 null 로 되돌립니다.
    setPrayerAnswered: async function (id, answered) {
      if (!answeredOk) throw answeredSetupError();
      try {
        await rq('/prayers?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH',
          body: { answered_at: answered ? nowIso() : null },
          headers: { Prefer: 'return=minimal' }
        });
      } catch (err) {
        if (isMissingColumn(err, 'answered_at')) { answeredOk = false; throw answeredSetupError(); }
        if (err && (err.status === 401 || err.status === 403 || err.code === '42501')) {
          var denied = new Error('‘응답됨’ 표시를 저장할 권한이 없어요 — schema.sql의 prayers_update 정책과 grant update를 실행해 주세요');
          denied.friendly = true;
          throw denied;
        }
        throw err;
      }
      return true;
    },
    addPrayer: async function (row) {
      var rows = await rq('/prayers?select=id,member_id,kind,body,day,created_at', {
        method: 'POST',
        body: { member_id: row.member_id, kind: row.kind, body: row.body, day: row.day },
        headers: { Prefer: 'return=representation' }
      });
      return rows && rows[0];
    },
    updatePrayer: async function (id, body) {
      await rq('/prayers?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH',
        body: { body: body },
        headers: { Prefer: 'return=minimal' }
      });
      return true;
    },
    deletePrayer: async function (id) {
      await rq('/prayers?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    },
    setAmen: async function (prayerId, memberId, on) {
      if (on) {
        await rq('/prayer_amens?on_conflict=prayer_id,member_id', {
          method: 'POST',
          body: [{ prayer_id: prayerId, member_id: memberId }],
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }
        });
      } else {
        await rq('/prayer_amens?prayer_id=eq.' + encodeURIComponent(prayerId) +
          '&member_id=eq.' + encodeURIComponent(memberId), { method: 'DELETE' });
      }
    },
    meeting: async function (weekStart) {
      var cached = meetingCache[weekStart];
      if (cached) {
        try {
          var head = await rq('/cell_meeting?week_start=eq.' + weekStart + '&select=updated_at');
          var stamp = head && head[0] ? head[0].updated_at : null;
          if (stamp && stamp === cached.stamp) return cached.row;
        } catch (err) {
          // 바뀐 때만 확인하다가 실패하면(오프라인 등) 그냥 아래에서 통째로 받습니다
        }
      }
      var rows = await rq('/cell_meeting?week_start=eq.' + weekStart + '&select=*');
      var row = rows && rows[0] ? rows[0] : null;
      if (row) meetingCache[weekStart] = { stamp: row.updated_at, row: row };
      else delete meetingCache[weekStart];
      return row;
    },
    saveMeeting: async function (weekStart, data) {
      var photos = Array.isArray(data.photos) ? data.photos : [];
      var body = {
        week_start: weekStart,
        title: data.title || '',
        reference: data.reference || '',
        passage: data.passage || '',
        questions: data.questions || [],
        songs: data.songs || [],
        updated_at: nowIso(),
        updated_by: data.updated_by || null
      };
      if (photosOk) body.photos = photos;

      var rows = null;
      try {
        rows = await rq('/cell_meeting?on_conflict=week_start&select=*', {
          method: 'POST',
          body: body,
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' }
        });
      } catch (err) {
        // photos 칸이 아직 없으면(alter table 전) 사진만 빼고 나머지를 저장한다
        if (photosOk && isMissingColumn(err, 'photos')) {
          photosOk = false;
          delete body.photos;
          rows = await rq('/cell_meeting?on_conflict=week_start&select=*', {
            method: 'POST',
            body: body,
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' }
          });
          var partial = rows && rows[0];
          if (partial) meetingCache[weekStart] = { stamp: partial.updated_at, row: partial };
          if (partial) partial.photosDropped = true;   // 화면이 '사진은 저장 안 됨'을 알린다
          return partial;
        }
        throw err;
      }
      var saved = rows && rows[0];
      if (saved) meetingCache[weekStart] = { stamp: saved.updated_at, row: saved };
      return saved;
    }
  };

  /* ------------------------------------------------------------------ 데모 */
  function readList(key) { return CQ.storeGet(key, []); }

  var demo = {
    /* 저장된 순서(sort_order) → 만든 순서(created_at) 차례.
       sort_order 가 비어 있는 구역원은 맨 끝으로 보냅니다(서버의 nullslast 와 같습니다). */
    members: async function () {
      var list = readList(K.members);
      return list.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) {
        var sa = (a.m.sort_order === null || a.m.sort_order === undefined || a.m.sort_order === '') ? Infinity : Number(a.m.sort_order);
        var sb = (b.m.sort_order === null || b.m.sort_order === undefined || b.m.sort_order === '') ? Infinity : Number(b.m.sort_order);
        if (sa !== sb) return sa - sb;
        var ca = String(a.m.created_at || '');
        var cb = String(b.m.created_at || '');
        if (ca !== cb) return ca < cb ? -1 : 1;
        return a.i - b.i;                 // 같은 시각이면 넣어 둔 차례 그대로
      }).map(function (x) {
        // 칸이 아직 없는 예전 저장값도 화면이 그대로 그릴 수 있게 빈 문자열로 맞춥니다
        x.m.year_prayer = typeof x.m.year_prayer === 'string' ? x.m.year_prayer : '';
        return x.m;
      });
    },
    addMember: async function (name) {
      var list = readList(K.members);
      var row = { id: CQ.uid(), name: name, created_at: nowIso() };
      list.push(row);
      CQ.storeSet(K.members, list);
      return row;
    },
    removeMember: async function (id) {
      CQ.storeSet(K.members, readList(K.members).filter(function (m) { return m.id !== id; }));
      CQ.storeSet(K.checks, readList(K.checks).filter(function (c) { return c.member_id !== id; }));
    },
    // 데모 저장소의 구역원 줄에 color 를 넣습니다 (null 이면 원래 해시 색으로 돌아감)
    updateMemberColor: async function (id, color) {
      var value = color && CQ.isAvatarColor(color) ? String(color).toLowerCase() : null;
      if (color && !value) fail('이 색은 쓸 수 없어요');
      var list = readList(K.members);
      var hit = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) { hit = list[i]; break; }
      }
      if (!hit) fail('구역원을 찾지 못했어요 — 새로고침한 뒤 다시 해 주세요');
      hit.color = value;
      if (!CQ.storeSet(K.members, list)) fail('이 브라우저에 저장하지 못했어요 — 저장 공간이 가득 찼는지 확인해 주세요');
      return true;
    },
    // 한 해 기도제목 — 데모 저장소의 그 구역원 줄에 year_prayer 를 넣습니다(빈 값이면 지움)
    updateMemberYearPrayer: async function (id, text) {
      var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, YEAR_PRAYER_MAX);
      var list = readList(K.members);
      var hit = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) { hit = list[i]; break; }
      }
      if (!hit) fail('구역원을 찾지 못했어요 — 새로고침한 뒤 다시 해 주세요');
      hit.year_prayer = value;
      if (!CQ.storeSet(K.members, list)) fail('이 브라우저에 저장하지 못했어요 — 저장 공간이 가득 찼는지 확인해 주세요');
      return value;
    },
    // 데모 저장소의 구역원 줄에 sort_order(0,1,2…)를 받은 순서대로 넣습니다
    updateMemberOrders: async function (orderedIds) {
      var list = readList(K.members);
      var order = {};
      (orderedIds || []).forEach(function (id, i) { order[id] = i; });
      list.forEach(function (m) {
        if (Object.prototype.hasOwnProperty.call(order, m.id)) m.sort_order = order[m.id];
      });
      if (!CQ.storeSet(K.members, list)) fail('이 브라우저에 저장하지 못했어요 — 저장 공간이 가득 찼는지 확인해 주세요');
      return true;
    },
    checks: async function (weekStart, weekEnd) {
      return readList(K.checks).filter(function (c) {
        return c.day >= weekStart && c.day <= weekEnd;
      }).map(function (c) {
        return Object.assign({}, c, {
          extra_chapters: Number(c.extra_chapters) || 0,
          sunday_mask: Number(c.sunday_mask) || 0,
          meeting_done: Boolean(c.meeting_done)
        });
      });
    },
    saveCheck: async function (row) {
      var list = readList(K.checks);
      var idx = -1;
      for (var i = 0; i < list.length; i++) {
        if (list[i].member_id === row.member_id && list[i].day === row.day) { idx = i; break; }
      }
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], row);
      else list.push(Object.assign({ updated_at: nowIso() }, row));
      CQ.storeSet(K.checks, list);
      return row;
    },
    prayers: async function (limit, kind) {
      var amens = CQ.storeGet(K.amens, {});
      var list = readList(K.prayers).slice();
      if (kind) list = list.filter(function (p) { return p.kind === kind; });
      list.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
      return list.slice(0, limit || 60).map(function (p) {
        return Object.assign({}, p, { amen_by: amens[p.id] || [] });
      });
    },
    prayersWeek: async function (weekStart, weekEnd) {
      return readList(K.prayers).filter(function (p) {
        return p.kind === 'prayer' && p.day >= weekStart && p.day <= weekEnd;
      }).map(function (p) { return Object.assign({}, p); })
        .sort(function (a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); });
    },
    addPrayer: async function (row) {
      var list = readList(K.prayers);
      var full = {
        id: CQ.uid(),
        member_id: row.member_id,
        kind: row.kind,
        body: row.body,
        day: row.day,
        created_at: nowIso(),
        answered_at: null
      };
      list.push(full);
      CQ.storeSet(K.prayers, list);
      return full;
    },
    updatePrayer: async function (id, body) {
      var list = readList(K.prayers);
      var hit = list.find(function (p) { return p.id === id; });
      if (!hit) return false;
      hit.body = body;
      if (!CQ.storeSet(K.prayers, list)) throw new Error('이 브라우저에 저장하지 못했어요');
      return true;
    },
    deletePrayer: async function (id) {
      CQ.storeSet(K.prayers, readList(K.prayers).filter(function (p) { return p.id !== id; }));
      var amens = CQ.storeGet(K.amens, {});
      delete amens[id];
      CQ.storeSet(K.amens, amens);
    },
    // '응답됨' 체크 — cq_prayers 의 그 줄에 answered_at 을 넣거나(null) 지웁니다
    setPrayerAnswered: async function (id, answered) {
      var list = readList(K.prayers);
      var hit = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) { hit = list[i]; break; }
      }
      if (!hit) return false;
      hit.answered_at = answered ? nowIso() : null;
      if (!CQ.storeSet(K.prayers, list)) {
        var err = new Error('이 브라우저에 저장하지 못했어요 — 저장 공간이 가득 찼는지 확인해 주세요');
        err.friendly = true;
        throw err;
      }
      return true;
    },
    setAmen: async function (prayerId, memberId, on) {
      var amens = CQ.storeGet(K.amens, {});
      var list = amens[prayerId] || [];
      if (on) {
        if (list.indexOf(memberId) < 0) list.push(memberId);
      } else {
        list = list.filter(function (id) { return id !== memberId; });
      }
      amens[prayerId] = list;
      CQ.storeSet(K.amens, amens);
    },
    meeting: async function (weekStart) {
      var all = CQ.storeGet(K.meetings, {});
      return all[weekStart] || null;
    },
    saveMeeting: async function (weekStart, data) {
      var all = CQ.storeGet(K.meetings, {});
      all[weekStart] = {
        week_start: weekStart,
        title: data.title || '',
        reference: data.reference || '',
        passage: data.passage || '',
        questions: data.questions || [],
        songs: data.songs || [],
        photos: Array.isArray(data.photos) ? data.photos : [],
        updated_at: nowIso(),
        updated_by: data.updated_by || null
      };
      if (!CQ.storeSet(K.meetings, all)) {
        var err = new Error('사진이 많아 이 브라우저에 저장하지 못했어요 — 사진 수를 줄이고 다시 저장해 주세요');
        err.friendly = true;
        throw err;
      }
      return all[weekStart];
    }
  };

  var impl = ONLINE ? remote : demo;

  /* -------------------------------------------------------------- 처음 씨앗 */
  async function seedIfEmpty() {
    // 함께 쓰는 모드(Supabase)에서는 샘플 이름을 넣지 않습니다 — 실제 구역원 이름은 앱에서 직접 추가합니다.
    if (ONLINE) return;

    var members = await impl.members();
    if (members.length) return;

    var seed = null;
    try {
      var res = await fetch((cfg.DATA_BASE || 'data') + '/seed.json', { cache: 'no-cache' });
      if (res.ok) seed = await res.json();
    } catch (err) { seed = null; }

    // 데모: seed.json의 구역원·기록·나눔을 그대로 깔아 첫 화면을 채운다
    var names = (seed && seed.members) || cfg.SEED_MEMBERS || [];
    var list = names.map(function (name, i) {
      return { id: 'm' + (i + 1), name: name, created_at: nowIso() };
    });
    CQ.storeSet(K.members, list);
    if (seed) {
      if (seed.checks) CQ.storeSet(K.checks, seed.checks);
      if (seed.prayers) CQ.storeSet(K.prayers, seed.prayers);
      if (seed.amens) CQ.storeSet(K.amens, seed.amens);
      if (seed.meetings) CQ.storeSet(K.meetings, seed.meetings);
    }
    CQ.storeSet(K.seeded, true);
  }

  /* ------------------------------------------------------------------ 공개 */
  var listeners = [];
  var pollTimer = null;

  CQ.DB = {
    mode: ONLINE ? 'supabase' : 'demo',
    online: ONLINE,

    async init() {
      await seedIfEmpty();
      if (ONLINE) {
        if (cfg.POLL_SECONDS) {
          pollTimer = setInterval(function () {
            if (document.visibilityState !== 'visible') return;
            listeners.forEach(function (cb) { try { cb('poll'); } catch (err) { /* 무시 */ } });
          }, cfg.POLL_SECONDS * 1000);
        }
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState !== 'visible') return;
          listeners.forEach(function (cb) { try { cb('visibility'); } catch (err) { /* 무시 */ } });
        });
      }
      // 데모 모드에서 다른 탭/창이 값을 바꾸면 바로 반영
      window.addEventListener('storage', function (event) {
        if (!ONLINE && event.key && event.key.indexOf('cq_') === 0) {
          listeners.forEach(function (cb) { try { cb('storage'); } catch (err) { /* 무시 */ } });
        }
      });
      return CQ.DB;
    },

    members: function () { return impl.members(); },
    addMember: function (name) { return impl.addMember(name); },
    removeMember: function (id) { return impl.removeMember(id); },
    updateMemberColor: function (id, color) { return impl.updateMemberColor(id, color); },
    updateMemberOrders: function (orderedIds) { return impl.updateMemberOrders(orderedIds); },
    updateMemberYearPrayer: function (id, text) { return impl.updateMemberYearPrayer(id, text); },
    // 한 해 기도제목 길이 — 화면 input maxlength 와 같은 값
    YEAR_PRAYER_MAX: YEAR_PRAYER_MAX,
    checks: function (weekStart, weekEnd) { return impl.checks(weekStart, weekEnd); },
    saveCheck: function (row) { return impl.saveCheck(row); },
    prayers: function (limit, kind) { return impl.prayers(limit, kind); },
    prayersWeek: function (weekStart, weekEnd) { return impl.prayersWeek(weekStart, weekEnd); },
    addPrayer: function (row) { return impl.addPrayer(row); },
    updatePrayer: function (id, body) { return impl.updatePrayer(id, body); },
    deletePrayer: function (id) { return impl.deletePrayer(id); },
    setAmen: function (prayerId, memberId, on) { return impl.setAmen(prayerId, memberId, on); },
    setPrayerAnswered: function (id, answered) { return impl.setPrayerAnswered(id, answered); },
    meeting: function (weekStart) { return impl.meeting(weekStart); },
    saveMeeting: function (weekStart, data) { return impl.saveMeeting(weekStart, data); },

    // '오늘 따로 읽은 장수' 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsExtra: function () { return extraOk; },
    // '주일예배(1부·2부·저녁)' 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsSunday: function () { return sundayOk; },
    // '구역모임 참석' 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsMeeting: function () { return meetingOk; },
    // prayers.answered_at 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsAnswered: function () { return answeredOk; },
    // cell_meeting.photos 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsPhotos: function () { return photosOk; },
    // members.color 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsColor: function () { return colorOk; },
    // members.sort_order 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsSort: function () { return sortOk; },
    // members.year_prayer 칸을 서버가 받아 주는지 (alter table 전이면 false)
    supportsYearPrayer: function () { return yearPrayerOk; },

    onChange: function (cb) { listeners.push(cb); },

    // 데모 모드에서 '처음 상태로 되돌리기' (README에 적어 둔 확인용)
    resetDemo: function () {
      [K.seeded, K.members, K.checks, K.prayers, K.amens, K.meetings].forEach(function (k) {
        CQ.storeDel(k);
      });
      window.location.reload();
    },

    stopPolling: function () { if (pollTimer) clearInterval(pollTimer); }
  };
})(window.CQ);
