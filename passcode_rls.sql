-- ===========================================================================
--  우리 구역 — 구역 비밀번호(4자리) 잠금을 DB에도 걸기 (RLS 교체)
--  ---------------------------------------------------------------------------
--  앱 화면의 잠금(passcode)만으로는, 주소를 아는 사람이 브라우저 개발자 도구나
--  curl로 Supabase REST API를 직접 찌르면 구역 자료를 그대로 받아 갈 수 있습니다.
--  이 파일은 그 길까지 막습니다 — `x-cell-code: 1004` 헤더가 있는 요청만 통과.
--
--  ▶ 언제 실행하나요
--    원하실 때 Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여 넣고 Run.
--    ** 실행하기 전에 ** 아래 두 가지가 먼저 배포되어 있어야 합니다.
--      1) 이 앱(cell-qt) v12 이상 — 구역 비밀번호를 넣으면 모든 요청에
--         x-cell-code 헤더를 실어 보냅니다.
--      2) '오늘의 큐티' 미니앱의 app.py — Supabase 요청에 같은 헤더를 싣습니다.
--    둘 중 하나라도 옛 버전이면 그 화면은 '권한 없음'이 됩니다.
--
--  ▶ 되돌리려면
--    schema.sql 을 다시 실행하면 이전 정책(헤더 없이 모두 허용)으로 돌아갑니다.
--    (이 파일은 정책만 갈아 끼우고 표·자료는 건드리지 않습니다.)
--
--  ▶ 비밀번호를 바꾸려면
--    아래 함수 안의 '1004' 를 새 번호로 바꾸고, 이 파일과
--    js/config.js 의 CELL_PASSCODE 도 같이 바꿔 배포하세요.
--
--  ※ 여러 번 실행해도 안전합니다 (create or replace / drop policy if exists).
--  ※ 표는 schema.sql 로 이미 만들어져 있어야 합니다.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------- 검사 함수
-- PostgREST가 요청 헤더를 담아 두는 설정값(request.headers)을 읽습니다.
-- 헤더가 없거나 값이 다르면 false → RLS 정책이 그 요청을 막습니다.
create or replace function public.cell_code_ok()
returns boolean
language sql
stable
as $$
  select coalesce(
           nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-cell-code',
           ''
         ) = '1004'
$$;

grant execute on function public.cell_code_ok() to anon, authenticated;

-- ===========================================================================
--  정책 교체 — schema.sql 의 '모두 허용' 정책을 지우고, 번호 확인 정책으로
-- ===========================================================================
alter table public.members       enable row level security;
alter table public.daily_checks  enable row level security;
alter table public.prayers       enable row level security;
alter table public.prayer_amens  enable row level security;
alter table public.cell_meeting  enable row level security;

-- members ------------------------------------------------------------------
drop policy if exists members_read   on public.members;
drop policy if exists members_insert on public.members;
create policy members_read on public.members
  for select to anon, authenticated
  using (public.cell_code_ok());
create policy members_insert on public.members
  for insert to anon, authenticated
  with check (public.cell_code_ok() and char_length(btrim(name)) between 1 and 12);

-- daily_checks -------------------------------------------------------------
drop policy if exists checks_read   on public.daily_checks;
drop policy if exists checks_write  on public.daily_checks;
drop policy if exists checks_update on public.daily_checks;
create policy checks_read on public.daily_checks
  for select to anon, authenticated
  using (public.cell_code_ok());
create policy checks_write on public.daily_checks
  for insert to anon, authenticated
  with check (public.cell_code_ok());
create policy checks_update on public.daily_checks
  for update to anon, authenticated
  using (public.cell_code_ok()) with check (public.cell_code_ok());

-- prayers ------------------------------------------------------------------
drop policy if exists prayers_read   on public.prayers;
drop policy if exists prayers_insert on public.prayers;
drop policy if exists prayers_delete on public.prayers;
create policy prayers_read on public.prayers
  for select to anon, authenticated
  using (public.cell_code_ok());
create policy prayers_insert on public.prayers
  for insert to anon, authenticated
  with check (public.cell_code_ok() and char_length(btrim(body)) between 1 and 400);
create policy prayers_delete on public.prayers
  for delete to anon, authenticated
  using (public.cell_code_ok());

-- prayer_amens -------------------------------------------------------------
drop policy if exists amens_read   on public.prayer_amens;
drop policy if exists amens_insert on public.prayer_amens;
drop policy if exists amens_delete on public.prayer_amens;
create policy amens_read on public.prayer_amens
  for select to anon, authenticated
  using (public.cell_code_ok());
create policy amens_insert on public.prayer_amens
  for insert to anon, authenticated
  with check (public.cell_code_ok());
create policy amens_delete on public.prayer_amens
  for delete to anon, authenticated
  using (public.cell_code_ok());

-- cell_meeting -------------------------------------------------------------
drop policy if exists meeting_read   on public.cell_meeting;
drop policy if exists meeting_insert on public.cell_meeting;
drop policy if exists meeting_update on public.cell_meeting;
create policy meeting_read on public.cell_meeting
  for select to anon, authenticated
  using (public.cell_code_ok());
create policy meeting_insert on public.cell_meeting
  for insert to anon, authenticated
  with check (public.cell_code_ok());
create policy meeting_update on public.cell_meeting
  for update to anon, authenticated
  using (public.cell_code_ok()) with check (public.cell_code_ok());

-- ===========================================================================
--  표별 권한 (schema.sql 과 같은 내용 — 이미 있으면 그대로)
--  RLS 정책과 별개로 GRANT 가 있어야 anon 키가 표에 닿을 수 있습니다.
-- ===========================================================================
grant select, insert              on public.members       to anon, authenticated;
grant select, insert, update      on public.daily_checks  to anon, authenticated;
grant select, insert, delete      on public.prayers       to anon, authenticated;
grant select, insert, delete      on public.prayer_amens  to anon, authenticated;
grant select, insert, update      on public.cell_meeting  to anon, authenticated;

commit;

-- ===========================================================================
--  실행 뒤 확인 (필요할 때만 아래를 하나씩 실행해 보세요)
-- ===========================================================================
-- 1) 검사 함수가 헤더에 따라 true/false 로 바뀌는지
--    begin;
--    set local request.headers = '{"x-cell-code":"1004"}';
--    select public.cell_code_ok();          -- true
--    rollback;
--    begin;
--    set local request.headers = '{}';
--    select public.cell_code_ok();          -- false
--    rollback;
--
-- 2) 실제 REST API 가 헤더 없이 막히는지 (터미널에서)
--    curl -s -o /dev/null -w '%{http_code}\n' \
--      "https://uvnytxxzkwptwgvstbwp.supabase.co/rest/v1/members?select=id" \
--      -H "apikey: <publishable 키>"                     # → 200 이지만 [] (0건)
--    같은 주소에 -H "x-cell-code: 1004" 를 더하면 구역원이 보입니다.
--    쓰기(POST)는 헤더가 없으면 401/403 으로 거절됩니다.
--
-- 3) 앱 확인: 휴대폰에서 앱을 새로 열어 1004 를 넣고, 큐티·성경·나눔·모임이
--    그대로 보이고 체크가 저장되는지 보세요. 하나라도 '권한 없음'이 뜨면
--    앱·미니앱이 헤더를 싣는지(배포 버전) 먼저 확인하고, 급하면 위 1)의
--    되돌리기(schema.sql 재실행)로 원래대로 돌릴 수 있습니다.
