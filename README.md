# 우리 구역 — 큐티·성경·나눔

신복교회 구역모임을 위한 작은 웹앱입니다. 휴대폰 브라우저에서 열고 **홈 화면에 추가**하면
앱처럼 전체 화면으로 뜹니다. (아이폰 Safari · 안드로이드 Chrome 모두)

- 주소: https://dmsgh5634-cell.github.io/cell-qt/
- 데모(이 브라우저에만 저장): https://dmsgh5634-cell.github.io/cell-qt/?demo=1

## 무엇이 있나요

| 탭 | 내용 |
| --- | --- |
| **큐티** | 오늘의 큐티 — 말씀 · 퀴즈 · 해설 · 교훈 · 적용 · 기도. 현대어/개역개정 전환, 음성 재생과 글씨 따라가기, `오늘 큐티 완료` 체크 |
| **성경** | 오늘 성경 5장 — 현대어/개역한글, 음성 재생, 한 장을 끝까지 들으면 자동 읽음 체크, `오늘 가정예배` 체크, `오늘 따로 읽은 성경` −/+ |
| **나눔** | 이번 주(주일~토) 구역 현황표(성경 장수 · 가정예배 · 오늘 큐티)와 묵상·기도제목 피드, `함께 기도해요 🙏` |
| **모임** | 이번 주 구역 모임 말씀·나눔 질문·찬양 2곡. 오른쪽 위 `✏️ 편집`으로 인도자가 그 자리에서 고칩니다. 찬양은 가사 대신 **📷 악보 사진**을 올려 두고 탭해서 크게 볼 수 있습니다 |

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

처음 열면 오른쪽 위 **이름 고르기**에서 내 이름을 고릅니다(한 번 고르면 그 기기에 기억됩니다).
구역원은 **＋ 구역원** 또는 이름 고르기 창에서 바로 추가할 수 있습니다.

## 자료는 어떻게 채워지나요

- `data/qt/<날짜>.json`, `audio/qt-<날짜>.mp3` — 오늘의 큐티 본문과 음성
- `data/bible/<날짜>.json`, `audio/bible-<날짜>-N.mp3` — 오늘 성경 5장과 음성
- 앱은 `index.json`에 있는 날짜 중 가장 최근 자료를 보여 주고, 오늘 자료가 없으면 `최근 자료` 표시를 답니다.

`.github/workflows/daily-data.yml`이 **매일 05:00(한국 시간)** 에 성경 5장을 내려받아
`data/bible/`에 커밋합니다. 큐티 본문·음성은 별도로 만들어 커밋합니다.

## 함께 쓰기 (Supabase)

`js/config.js`의 `SUPABASE_URL` · `SUPABASE_ANON_KEY`로 연결되어 있어, 구역원이 각자
휴대폰에서 체크하고 나눈 내용이 서로에게 바로 보입니다. 자료는 Supabase의 다섯 표에 들어갑니다.

| 표 | 내용 |
| --- | --- |
| `members` | 구역원 이름 |
| `daily_checks` | 구역원 × 날짜 — 큐티 완료, 읽은 장(비트), 가정예배, 따로 읽은 장(`extra_chapters`) |
| `prayers` | 묵상 / 기도제목 나눔 |
| `prayer_amens` | `함께 기도해요`를 누른 사람 |
| `cell_meeting` | 주별 모임 말씀·나눔 질문·찬양 |

처음 한 번은 Supabase 대시보드 → **SQL Editor**에서 [`schema.sql`](schema.sql) 전체를 붙여 넣고
**Run**을 누르면 됩니다. 여러 번 실행해도 안전합니다.

> 이미 쓰던 프로젝트에 `extra_chapters`(오늘 따로 읽은 성경) 칸만 더하려면 이 한 줄이면 됩니다.
> ```sql
> alter table public.daily_checks add column if not exists extra_chapters integer not null default 0 check (extra_chapters between 0 and 150);
> ```
> 칸을 아직 안 만들었으면 앱은 나머지 기능을 그대로 쓰고, `＋`를 누를 때 안내만 띄웁니다.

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
