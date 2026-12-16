-- ===========================================================================
--  우리 구역 — Supabase 스키마
--  ---------------------------------------------------------------------------
--  Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여 넣고 한 번 실행하면 됩니다.
--  (다시 실행해도 안전하도록 if not exists / drop policy if exists 로 작성했습니다)
--
--  표 다섯 개
--    members        구역원 이름
--    daily_checks   구역원 × 날짜 : 큐티 완료 · 읽은 장(비트마스크) · 가정예배 · 주일예배
--    prayers        묵상 / 기도제목 나눔
--    prayer_amens   '함께 기도해요' 누가 눌렀는지
--    cell_meeting   주별 구역 모임 말씀·나눔 질문·찬양 (week_start가 기본키)
--
--  접근 방식
--    이 앱은 로그인이 없습니다. anon key 하나로 읽고 쓰며, 구역원끼리만 링크를 나눕니다.
--    그래서 '누가 썼는지'는 앱이 보내는 member_id로만 구분됩니다.
--    → 링크를 아는 사람은 누구나 읽고 쓸 수 있습니다. README의 '공개 범위'를 꼭 확인하세요.
-- ===========================================================================

-- ---------------------------------------------------------------- 권한
-- 새로 만든 Supabase 프로젝트는 표를 만들어도 anon 역할에 권한을 자동으로 주지 않습니다.
-- RLS 정책만으로는 부족하고, 아래 GRANT가 있어야 앱(anon 키)이 표를 읽고 쓸 수 있습니다.
-- (없으면 앱이 "permission denied for table" 42501 오류를 받습니다.)
grant usage on schema public to anon, authenticated;

alter default privileges in schema public grant all on tables to anon, authenticated;

alter default privileges in schema public grant all on sequences to anon, authenticated;

alter default privileges in schema public grant all on functions to anon, authenticated;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- 구역원
create table if not exists public.members (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 12),
  created_at  timestamptz not null default now()
);

create unique index if not exists members_name_uniq on public.members (btrim(name));

-- 프로필 색깔 — 구역원이 고른 팔레트 색(#3f6b52 같은 값). 비어 있으면 앱이 이름으로 색을 정한다 (2026-12-16)
alter table public.members
  add column if not exists color text;

-- 구역원 순서 — '내 이름 고르기' 창의 ↕ 순서 바꾸기에서 정한 값(작을수록 위).
-- 비어 있으면(NULL) 만든 순서(created_at)를 따르므로, 앱은 이 칸이 없어도 그대로 돈다 (2026-12-16)
alter table public.members
  add column if not exists sort_order integer;

-- 한 해 기도제목 — 구역원마다 한 줄(최대 80자). '모임' 탭 맨 위 카드가 이 칸을 씁니다 (2026-12-16)
alter table public.members
  add column if not exists year_prayer text;

-- ---------------------------------------------------------- 날짜별 체크
create table if not exists public.daily_checks (
  member_id     uuid not null references public.members(id) on delete cascade,
  day           date not null,
  qt_done       boolean not null default false,
  -- 하루 5장을 비트로: 1번째 장 = 1, 2번째 = 2, 3번째 = 4, 4번째 = 8, 5번째 = 16
  read_mask     integer not null default 0 check (read_mask between 0 and 31),
  -- '오늘 따로 읽은 성경' 장수 — 가정예배 5장과 별도로 더 읽은 장 (0~150)
  extra_chapters integer not null default 0 check (extra_chapters between 0 and 150),
  -- 그 주 주일예배 참석 — 1 = 1부, 2 = 2부, 4 = 저녁 (여러 개 체크 가능, 0~7)
  sunday_mask   integer not null default 0 check (sunday_mask between 0 and 7),
  -- 그 주 구역모임 참석 여부 (2026-12-16)
  meeting_done  boolean not null default false,
  worship_done  boolean not null default false,
  updated_at    timestamptz not null default now(),
  primary key (member_id, day)
);

create index if not exists daily_checks_day_idx on public.daily_checks (day);

-- 이미 표를 만들어 둔 프로젝트에도 안전하게 칸을 더한다 (2026-12-15)
alter table public.daily_checks
  add column if not exists extra_chapters integer not null default 0
  check (extra_chapters between 0 and 150);

-- 주일예배(1부·2부·저녁) 칸 — 성경 탭의 주일예배 체크가 이 칸을 씁니다 (2026-12-15)
alter table public.daily_checks
  add column if not exists sunday_mask integer not null default 0
  check (sunday_mask between 0 and 7);

-- 구역모임 참석 칸 — 출석 탭의 구역모임 체크가 이 칸을 씁니다 (2026-12-16)
alter table public.daily_checks
  add column if not exists meeting_done boolean not null default false;

-- ------------------------------------------------------------ 나눔 피드
create table if not exists public.prayers (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.members(id) on delete cascade,
  kind        text not null default 'meditation' check (kind in ('meditation', 'prayer')),
  body        text not null check (char_length(btrim(body)) between 1 and 400),
  day         date not null default ((now() at time zone 'Asia/Seoul')::date),
  -- '응답됨' 체크 — null이면 기도 중, 값이 있으면 응답된 기도제목
  answered_at timestamptz,
  created_at  timestamptz not null default now()
);

-- 이미 표를 만들어 둔 프로젝트에도 안전하게 칸을 더한다 (2026-12-15)
alter table public.prayers
  add column if not exists answered_at timestamptz;

create index if not exists prayers_created_idx on public.prayers (created_at desc);
create index if not exists prayers_day_idx on public.prayers (day desc);

-- ------------------------------------------------------- 함께 기도(아멘)
create table if not exists public.prayer_amens (
  prayer_id   uuid not null references public.prayers(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (prayer_id, member_id)
);

-- ------------------------------------------------------------ 구역 모임
create table if not exists public.cell_meeting (
  week_start  date primary key,                        -- 그 주 주일(일요일)
  title       text not null default '',
  reference   text not null default '',                -- 예: 요한일서 3:19-24
  passage     text not null default '',                -- 함께 읽을 구절
  questions   jsonb not null default '[]'::jsonb,      -- ["질문1", ...]
  songs       jsonb not null default '[]'::jsonb,      -- [{"title","lyrics","youtube","sheet"}, ...]
  photos      jsonb not null default '[]'::jsonb,      -- 구역공과 사진 ["data:image/jpeg;base64,...", ...]
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.members(id) on delete set null
);

-- 구역공과 사진 칸 — 앱이 올린 사진(줄인 data:image/... 문자열)을 배열로 담는다 (2026-12-15)
alter table public.cell_meeting
  add column if not exists photos jsonb not null default '[]'::jsonb;

-- ===========================================================================
--  RLS — 로그인이 없으므로 anon에게 '읽기 + 쓰기'를 열어 둡니다.
--  지우기는 나눔(prayers)만 허용하고, 앱 화면에서는 자기 글에만 삭제 버튼이 보입니다.
-- ===========================================================================
alter table public.members       enable row level security;
alter table public.daily_checks  enable row level security;
alter table public.prayers       enable row level security;
alter table public.prayer_amens  enable row level security;
alter table public.cell_meeting  enable row level security;

-- members
drop policy if exists members_read   on public.members;
drop policy if exists members_insert on public.members;
drop policy if exists members_update on public.members;
create policy members_read   on public.members for select to anon, authenticated using (true);
create policy members_insert on public.members for insert to anon, authenticated
  with check (char_length(btrim(name)) between 1 and 12);
-- 프로필 색깔은 기존 줄을 고치는 일이라 update 정책이 따로 필요합니다 (이름은 그대로 두고 color만 바뀝니다)
create policy members_update on public.members for update to anon, authenticated
  using (true) with check (char_length(btrim(name)) between 1 and 12);

-- daily_checks
drop policy if exists checks_read   on public.daily_checks;
drop policy if exists checks_write  on public.daily_checks;
drop policy if exists checks_update on public.daily_checks;
create policy checks_read   on public.daily_checks for select to anon, authenticated using (true);
create policy checks_write  on public.daily_checks for insert to anon, authenticated with check (true);
create policy checks_update on public.daily_checks for update to anon, authenticated
  using (true) with check (true);

-- prayers
drop policy if exists prayers_read   on public.prayers;
drop policy if exists prayers_insert on public.prayers;
drop policy if exists prayers_delete on public.prayers;
create policy prayers_read   on public.prayers for select to anon, authenticated using (true);
create policy prayers_insert on public.prayers for insert to anon, authenticated
  with check (char_length(btrim(body)) between 1 and 400);
-- '응답됨' 체크는 기존 글 한 줄을 고치는 일이라 update 정책이 따로 필요합니다
drop policy if exists prayers_update on public.prayers;
create policy prayers_update on public.prayers for update to anon, authenticated
  using (true) with check (char_length(btrim(body)) between 1 and 400);
create policy prayers_delete on public.prayers for delete to anon, authenticated using (true);

-- prayer_amens
drop policy if exists amens_read   on public.prayer_amens;
drop policy if exists amens_insert on public.prayer_amens;
drop policy if exists amens_delete on public.prayer_amens;
create policy amens_read   on public.prayer_amens for select to anon, authenticated using (true);
create policy amens_insert on public.prayer_amens for insert to anon, authenticated with check (true);
create policy amens_delete on public.prayer_amens for delete to anon, authenticated using (true);

-- cell_meeting
drop policy if exists meeting_read   on public.cell_meeting;
drop policy if exists meeting_insert on public.cell_meeting;
drop policy if exists meeting_update on public.cell_meeting;
create policy meeting_read   on public.cell_meeting for select to anon, authenticated using (true);
create policy meeting_insert on public.cell_meeting for insert to anon, authenticated with check (true);
create policy meeting_update on public.cell_meeting for update to anon, authenticated
  using (true) with check (true);

-- ===========================================================================
--  표별 권한 (RLS 정책과 별개로 필요)
-- ===========================================================================
grant select, insert on public.members       to anon, authenticated;
grant update on public.members                      to anon, authenticated;   -- 프로필 색깔
grant select, insert, update on public.daily_checks to anon, authenticated;
grant select, insert, delete on public.prayers      to anon, authenticated;
grant update on public.prayers                      to anon, authenticated;   -- '응답됨' 체크
grant select, insert, delete on public.prayer_amens to anon, authenticated;
grant select, insert, update on public.cell_meeting to anon, authenticated;

-- ===========================================================================
--  (선택) 처음 구역원 이름을 표에 넣어 두고 싶을 때 — 아래 주석을 풀고 실행
-- ===========================================================================
-- insert into public.members (name) values
--   ('이은호'), ('김민지'), ('박성호'), ('이정은'), ('최영수'),
--   ('정다은'), ('강현석'), ('윤소망'), ('조은비'), ('한지훈')
-- on conflict do nothing;

-- ===========================================================================
--  확인용
-- ===========================================================================
-- select count(*) from public.members;
-- select * from public.daily_checks order by day desc limit 10;
