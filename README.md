# 우리 구역 — 큐티·성경·나눔

신복교회 구역모임을 위한 작은 웹앱입니다. 휴대폰 브라우저에서 열고 **홈 화면에 추가**하면
앱처럼 전체 화면으로 뜹니다. (아이폰 Safari · 안드로이드 Chrome 모두)

- 주소: https://dmsgh5634-cell.github.io/cell-qt/
- 데모(이 브라우저에만 저장): https://dmsgh5634-cell.github.io/cell-qt/?demo=1

## 무엇이 있나요

| 탭 | 내용 |
| --- | --- |
| **큐티** | 오늘의 큐티 — 말씀 · 퀴즈 · 해설 · 교훈 · 적용 · 기도. 현대어/개역개정 전환, 음성 재생과 글씨 따라가기, `오늘 큐티 완료` 체크 |
| **성경** | 내 읽기 기록 — `오늘의 큐티` 달력 화면과 같은 **월간 달력**(월 제목 ‹ › 이동 · 큐티 점 · 🏠 가정예배 · 읽은 장수 · 이번 주/이번 달 통계) 아래에 고른 날의 체크 카드(−/+ · 🏠 가정예배 · 이번 주 총 장수). 내 기록만 보이고 고칩니다. 본문·음성은 `오늘의 큐티` 미니앱에서 봅니다 |
| **나눔** | 이번 주(주일~토) 구역 현황표(성경 장수 · 큐티 일수 · 가정예배)와 **묵상** 작성·피드, `함께 기도해요 🙏` |
| **기도제목** | 기도제목 작성·피드·아멘 — 예전 나눔 탭의 기도제목 글(`prayers.kind = 'prayer'`)이 그대로 이어집니다. 카드의 **☐ 응답됨**을 누르면 `🙌 응답됨` 칸으로 내려가고, 다시 누르면 되돌아옵니다 |
| **출석** | 내 이번 주 **주일예배(1부 · 2부 · 저녁)** 체크(여러 개 가능)와 **구역원 주일예배 출석 현황**(누가 어느 예배에 왔는지 표·요약). 저장은 그 주 주일 줄의 `daily_checks.sunday_mask`(1 = 1부, 2 = 2부, 4 = 저녁) |
| **모임** | 이번 주 구역 모임 말씀·나눔 질문·찬양 2곡과 **구역공과 사진**. 오른쪽 위 `✏️ 편집`으로 인도자가 그 자리에서 고칩니다. 찬양은 가사 대신 **📷 악보 사진**을 올려 두고 탭해서 크게 볼 수 있습니다 |

### 큐티 단계 탭

큐티 맨 위 `1.말씀 · 2.퀴즈 · 3.해설 · 4.교훈 · 5.적용 · 6.기도` — 여섯 개가 아이폰 375px에서도
가로 스크롤 없이 한 줄에 들어옵니다(`.steps` 를 6등분 grid로).
**2.퀴즈 · 5.적용** 은 들을 음성이 없어서 듣기 플레이어를 감추고(재생 중이었다면 멈춤),
**5.적용** 의 항목은 `☐` 카드를 누르면 `☑` 로 바뀝니다 — 날짜·이름별로 이 기기(localStorage, `cq_apply_<날짜>_<이름>`)에 기억합니다.

### 찬양 악보 사진

모임 **✏️ 편집** → 곡마다 **📷 악보 사진 올리기**로 폰 앨범의 악보를 고르면,
긴 쪽 1400px · JPEG 품질 0.82로 자동으로 줄여 `data:image/jpeg;base64,…` 문자열로 만들어
`songs` 항목의 `sheet`에 넣습니다(가사는 비워도 됩니다). 표는 `jsonb`라 `schema.sql`은 그대로입니다.
저장된 사진은 모임 카드에 바로 보이고, 탭하면 화면 가득 열려 확대·스크롤해 볼 수 있습니다(✕ 또는 바깥을 눌러 닫기).
사진은 화면에 넣기 전에 `data:image/(jpeg|jpg|png|webp|gif);base64,…` 모양인지 확인하므로 다른 주소는 그리지 않습니다.

> 사진을 넣으면 30초마다 도는 새로고침이 그 사진까지 매번 받지 않도록,
> `cell_meeting`은 `updated_at`만 먼저 확인하고 바뀐 게 없으면 갖고 있던 값을 씁니다(`js/db.js`).

악보 사진에서 곡 제목을 비워 두면 `(제목 없음)` 대신 **머리줄 없이 악보 사진만** 보여 줍니다
(제목을 넣은 곡만 번호 + 제목이 붙습니다).

### 구역공과 사진

모임 **✏️ 편집** → **＋ 구역공과 사진 추가**로 이번 주 구역공과 사진을 **한 번에 여러 장** 고를 수 있습니다(최대 10장).
악보와 같은 방식으로 줄여 `cell_meeting.photos`(jsonb 배열)에 담고, 카드 맨 위에 두 칸 격자로 보이다가
탭하면 화면 가득 열립니다(✕ · 바깥 · Esc 로 닫기). 편집 창에서 사진마다 `✕`로 지울 수 있고,
사진만 올리고 제목·본문·질문을 비워 두어도 카드가 '아직 채우지 않았어요' 대신 사진을 그대로 보여 줍니다.

### 기도제목 '응답됨'

기도제목 카드의 **☐ 응답됨**을 누르면 `prayers.answered_at`에 시각이 들어가고, 그 글이 피드 아래
**🙌 응답됨 (n건)** 칸으로 내려갑니다(위 칸은 **🙏 기도 중**). 응답됨 칸에서 **☑ 응답됨**을 다시 누르면
`answered_at`이 `null`이 되어 기도 중으로 돌아옵니다. 나눔(묵상) 글에는 이 버튼이 없습니다.

처음 열면 오른쪽 위 **이름 고르기**에서 내 이름을 고릅니다(한 번 고르면 그 기기에 기억됩니다).
구역원은 **＋ 구역원** 또는 이름 고르기 창에서 바로 추가할 수 있습니다.

## 자료는 어떻게 채워지나요

- `data/qt/<날짜>.json`, `audio/qt-<날짜>.mp3` — 오늘의 큐티 본문과 음성
- 앱은 `index.json`에 있는 날짜 중 가장 최근 자료를 보여 주고, 오늘 자료가 없으면 `최근 자료` 표시를 답니다.
- 하루가 바뀌는 시각은 **새벽 4시**입니다. 자정을 넘겨 00:00~03:59에 큐티를 마치거나 성경을 읽어도
  아직 **어제 날짜**로 기록됩니다(야간 근무·늦은 취침 뒤에 기록이 두 줄로 갈라지지 않게).
  이때 큐티 완료는 화면에 떠 있는 그 자료의 날짜로 저장됩니다.
- 성경 탭은 내려받는 자료가 없습니다. 장수·가정예배는 Supabase `daily_checks` 한 줄에만 남습니다.
  달력은 보는 달 한 달치(이번 주가 그 달에 걸치지 않으면 이번 주까지)를 한 번에 받아 옵니다 —
  구역원 10명 × 31일 ≈ 310줄이라 가볍고, 한 번 받은 기간은 1분 동안 다시 묻지 않습니다.
  (2026-12-15 이전에 만들어진 `data/bible/`·`audio/bible-*` 파일은 옛 자료로, 앱이 더 이상 읽지 않습니다.)

큐티 본문·음성은 매일 새벽 4:15 `📖-매일-큐티랜드-채우기` 작업이 만들어 이 저장소에 커밋합니다
(성경 5장 본문·음성은 `오늘의 큐티` 미니앱에만 들어갑니다).

## 함께 쓰기 (Supabase)

`js/config.js`의 `SUPABASE_URL` · `SUPABASE_ANON_KEY`로 연결되어 있어, 구역원이 각자
휴대폰에서 체크하고 나눈 내용이 서로에게 바로 보입니다. 자료는 Supabase의 다섯 표에 들어갑니다.

| 표 | 내용 |
| --- | --- |
| `members` | 구역원 이름 |
| `daily_checks` | 구역원 × 날짜 — 큐티 완료, 읽은 장(비트 `read_mask`), 가정예배, 따로 읽은 장(`extra_chapters`), 주일예배 참석(`sunday_mask`: 1=1부·2=2부·4=저녁). 성경 탭의 −/+ 가 장수 두 칸을, 출석 탭이 `sunday_mask` 를 씁니다(총 장수 = `popcount(read_mask) + extra_chapters`) |
| `prayers` | 묵상 / 기도제목 나눔, `answered_at`(값이 있으면 응답됨) |
| `prayer_amens` | `함께 기도해요`를 누른 사람 |
| `cell_meeting` | 주별 모임 말씀·나눔 질문·찬양(`songs`), 구역공과 사진(`photos`) |

처음 한 번은 Supabase 대시보드 → **SQL Editor**에서 [`schema.sql`](schema.sql) 전체를 붙여 넣고
**Run**을 누르면 됩니다. 여러 번 실행해도 안전합니다.

> 이미 쓰던 프로젝트에 `extra_chapters`(오늘 따로 읽은 성경) 칸만 더하려면 이 한 줄이면 됩니다.
> ```sql
> alter table public.daily_checks add column if not exists extra_chapters integer not null default 0 check (extra_chapters between 0 and 150);
> ```
> 칸을 아직 안 만들었으면 앱은 나머지 기능을 그대로 쓰고, `＋`를 누를 때 안내만 띄웁니다.
>
> 주일예배(1부·2부·저녁) 칸도 같은 방식입니다. **출석** 탭의 주일예배 체크를 쓰려면 이 한 줄을 실행하세요.
> ```sql
> alter table public.daily_checks add column if not exists sunday_mask integer not null default 0 check (sunday_mask between 0 and 7);
> ```
>
> 기도제목의 **응답됨** 체크는 `prayers` 표를 고치는 일이라 칸 + update 권한이 함께 필요합니다.
> ```sql
> alter table public.prayers add column if not exists answered_at timestamptz;
> grant update on public.prayers to anon, authenticated;
> drop policy if exists prayers_update on public.prayers;
> create policy prayers_update on public.prayers for update to anon, authenticated
>   using (true) with check (char_length(btrim(body)) between 1 and 400);
> ```
> 칸이 없으면 앱은 피드를 그대로 보여 주고, `☐ 응답됨`을 누를 때 'schema.sql을 한 번 실행해 주세요' 안내만 띄웁니다.
>
> 구역공과 사진은 `cell_meeting`에 이 한 줄을 더하면 됩니다.
> ```sql
> alter table public.cell_meeting add column if not exists photos jsonb not null default '[]'::jsonb;
> ```
> 칸이 없으면 말씀·질문·찬양은 그대로 저장되고 사진만 빠진 채 저장됩니다(화면에 그 사실을 알려 줍니다).

### 구역 비밀번호 잠금

앱을 열면 **구역 전용 비밀번호 4자리**를 먼저 묻습니다(`js/config.js`의 `CELL_PASSCODE`, 지금은 `1004`).
맞으면 그 기기에 기억해(`localStorage` `cell_qt_pass_ok_v1`) 다음 방문부터는 묻지 않고, 틀리면 카드가
살짝 흔들리며 "비밀번호가 맞지 않아요. 다시 확인해 주세요."가 뜹니다. 잠긴 동안에는 앱 본문(`.app`)을
아예 그리지 않고 Supabase로 자료도 요청하지 않아서, 구역원 이름·성경 장수·기도제목·모임 내용이
화면에 비치지 않습니다.

| 주소 | 동작 |
| --- | --- |
| `?demo=1` | 예전처럼 잠금 없이 데모 |
| `?demo=1&lock=1` · `?lock=1` | 잠금 화면부터 (확인·테스트용) |

앱이 보내는 모든 Supabase 요청에는 `x-cell-code: 1004` 헤더가 붙습니다(`js/db.js`).

> 화면 잠금은 **파일을 열어 보면 번호가 보이는** 수준입니다. 주소를 아는 사람이 REST API를 직접
> 찌르는 것까지 막으려면 [`passcode_rls.sql`](passcode_rls.sql)을 Supabase SQL Editor에서 한 번
> 실행하세요 — `x-cell-code` 헤더가 `1004`인 요청만 통과합니다. 되돌릴 때는 `schema.sql` 재실행.
> 실행 전에 앱(v12 이상)과 '오늘의 큐티' 미니앱 `app.py`가 이 헤더를 싣는 배포본인지 먼저 확인하세요.

### 공개 범위 — 꼭 알아 두세요

이 앱에는 로그인이 없습니다. 브라우저에 실려 나가는 `anon`(publishable) 키 하나로 읽고 쓰며,
보호는 `schema.sql`의 RLS 정책이 합니다. 그래서

- **이 주소를 아는 사람은 누구나** 구역 현황을 읽고, 자기 이름으로 체크하고, 나눔을 남길 수 있습니다.
- 나눔 글은 쓴 사람만 화면에서 지울 수 있지만, 표 자체는 익명 쓰기를 허용합니다.
- 그래서 링크는 구역원에게만 나눠 주세요. `index.html`에는 검색 노출을 막는 `noindex`가 들어 있습니다.
- 구역 이름·교회 이름은 `js/config.js`의 `CELL_NAME` · `CHURCH_NAME` · `TAGLINE`에서 바꿉니다.

## 직접 고치거나 다시 올릴 때

```bash
git clone https://github.com/dmsgh5634-cell/cell-qt.git
cd cell-qt
python3 -m http.server 8099      # http://localhost:8099/index.html?demo=1
python3 scripts/check_data.py --days 3   # 자료 모양 검사
```

`main` 브랜치에 푸시하면 `.github/workflows/pages.yml`이 자료를 검사한 뒤 GitHub Pages에 올립니다.

## 저작권

- 개역한글 성경 — 공용 도메인
- PLAY X 현대어역 — CC BY 4.0 (번역 김무송)
- 큐티 본문 — 복있는사람 「매일성경」 큐티랜드 (구역 나눔용으로만 사용)
- 화면 서체 — Pretendard, Hahmlet (각 오픈소스 라이선스)
