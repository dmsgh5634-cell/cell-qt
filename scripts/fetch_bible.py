#!/usr/bin/env python3
"""구역모임 앱의 '오늘 성경' 5장 데이터를 만든다.

- 개역한글(공용 도메인) : https://raw.githubusercontent.com/yuhwan/Bible-krv/master
- PLAY X 현대어역(CC BY 4.0, 번역 김무송) : https://raw.githubusercontent.com/PLAYX1/playx-bible/main/books

하루 5장씩 요한복음부터 순서대로 읽고, 어디까지 읽었는지는 `data/bible/state.json`에 남긴다.
(기존 `오늘의 큐티` 미니앱의 `work/bible/daily_bible.py`와 같은 읽기 순서·같은 JSON 모양을 쓰되,
 미니앱 상태 대신 정적 JSON 파일을 만든다 — GitHub Pages에 그대로 올릴 수 있게.)

사용법:
    python3 scripts/fetch_bible.py                 # 오늘 날짜
    python3 scripts/fetch_bible.py 2026-12-14      # 특정 날짜
    python3 scripts/fetch_bible.py --date 2026-12-15 --force

결과:
    data/bible/<YYYY-MM-DD>.json
    data/bible/index.json      (있는 날짜 목록, 최신순)
    data/bible/state.json      (다음에 읽을 책·장)
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data", "bible")
CACHE_DIR = os.path.join(BASE_DIR, ".cache", "bible")
STATE_PATH = os.path.join(DATA_DIR, "state.json")
INDEX_PATH = os.path.join(DATA_DIR, "index.json")

RAW_KRV = "https://raw.githubusercontent.com/yuhwan/Bible-krv/master"
RAW_PLAYX = "https://raw.githubusercontent.com/PLAYX1/playx-bible/main/books"
CHAPTERS_PER_DAY = 5
KST = timezone(timedelta(hours=9))

BOOK_ABBR = {
    "창세기": "창", "출애굽기": "출", "레위기": "레", "민수기": "민", "신명기": "신",
    "여호수아": "수", "사사기": "삿", "룻기": "룻", "사무엘상": "삼상", "사무엘하": "삼하",
    "열왕기상": "왕상", "열왕기하": "왕하", "역대상": "대상", "역대하": "대하",
    "에스라": "스", "느헤미야": "느", "에스더": "에", "욥기": "욥", "시편": "시",
    "잠언": "잠", "전도서": "전", "아가": "아", "이사야": "사", "예레미야": "렘",
    "예레미야애가": "애", "에스겔": "겔", "다니엘": "단", "호세아": "호", "요엘": "욜",
    "아모스": "암", "오바댜": "옵", "요나": "욘", "미가": "미", "나훔": "나",
    "하박국": "합", "스바냐": "습", "학개": "학", "스가랴": "슥", "말라기": "말",
    "마태복음": "마", "마가복음": "막", "누가복음": "눅", "요한복음": "요", "사도행전": "행",
    "로마서": "롬", "고린도전서": "고전", "고린도후서": "고후", "갈라디아서": "갈",
    "에베소서": "엡", "빌립보서": "빌", "골로새서": "골", "데살로니가전서": "살전",
    "데살로니가후서": "살후", "디모데전서": "딤전", "디모데후서": "딤후", "디도서": "딛",
    "빌레몬서": "몬", "히브리서": "히", "야고보서": "약", "베드로전서": "벧전",
    "베드로후서": "벧후", "요한1서": "요일", "요한2서": "요이", "요한3서": "요삼",
    "유다서": "유", "요한계시록": "계",
}


def log(msg):
    print(msg, file=sys.stderr)


def fetch_json(url, cache_name, retries=3):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, cache_name)
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "cell-qt/1.0"})
            with urllib.request.urlopen(req, timeout=30) as res:
                raw = res.read().decode("utf-8")
            data = json.loads(raw)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
            return data
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last = err
            time.sleep(1.5 * (attempt + 1))
    raise SystemExit(f"내려받지 못했습니다: {url} ({last})")


def load_books():
    return fetch_json(f"{RAW_KRV}/books.json", "books.json")


def load_krv_book(book_name):
    return fetch_json(f"{RAW_KRV}/{urllib.parse.quote(book_name)}.json", f"krv_{book_name}.json")


def load_playx_book(book_name):
    abbr = BOOK_ABBR.get(book_name)
    if not abbr:
        return {}
    try:
        return fetch_json(f"{RAW_PLAYX}/{urllib.parse.quote(abbr)}.json", f"playx_{abbr}.json")
    except SystemExit:
        log(f"현대어 본문을 못 받았습니다: {book_name} (개역한글만 넣습니다)")
        return {}


def build_reading_order(books):
    """요한복음부터 시작해 요한계시록까지, 그다음 창세기부터 — 기존 큐티 앱과 같은 순서."""
    if "요한복음" in books:
        idx = books.index("요한복음")
        return books[idx:] + books[:idx]
    return books


def load_state():
    if os.path.exists(STATE_PATH):
        with open(STATE_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"order_index": 0, "next_chapter": 1, "filled_dates": {}}


def save_json(path, payload):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
        f.write("\n")


def verses_of(book_name, chapter_num, krv_verses, playx_data):
    abbr = BOOK_ABBR.get(book_name, "")
    out = []
    for v in krv_verses:
        num = v["verse"]
        item = {"v": num, "t": v["text"]}
        modern = playx_data.get(f"{abbr}{chapter_num}:{num}", "") if abbr else ""
        if modern:
            item["m"] = modern
        out.append(item)
    return out


def label_for(chapters):
    groups = []
    for c in chapters:
        if not groups or groups[-1]["book"] != c["book"]:
            groups.append({"book": c["book"], "start": c["chapter"], "end": c["chapter"]})
        else:
            groups[-1]["end"] = c["chapter"]
    parts = []
    for g in groups:
        if g["start"] == g["end"]:
            parts.append(f"{g['book']} {g['start']}장")
        else:
            parts.append(f"{g['book']} {g['start']}~{g['end']}장")
    return " · ".join(parts)


def build_day(date_str, force=False):
    path = os.path.join(DATA_DIR, f"{date_str}.json")
    if os.path.exists(path) and not force:
        log(f"{date_str} 데이터가 이미 있습니다 (--force로 다시 만듭니다)")
        return json.load(open(path, encoding="utf-8"))

    books = load_books()
    order = build_reading_order(books)
    state = load_state()
    saved = state.setdefault("filled_dates", {}).get(date_str)

    if saved and not force:
        picks = [(item["book"], item["chapter"]) for item in saved["items"]]
    else:
        picks, oi, nc = [], state.get("order_index", 0), state.get("next_chapter", 1)
        while len(picks) < CHAPTERS_PER_DAY:
            book_name = order[oi % len(order)]
            bdata = load_krv_book(book_name)
            total = len(bdata["chapters"])
            if nc <= total:
                picks.append((book_name, nc))
                nc += 1
            else:
                oi = (oi + 1) % len(order)
                nc = 1
        state["order_index"], state["next_chapter"] = oi, nc
        state["filled_dates"][date_str] = {
            "items": [{"book": b, "chapter": c} for b, c in picks]
        }

    chapters = []
    for book_name, chapter_num in picks:
        bdata = load_krv_book(book_name)
        pdata = load_playx_book(book_name)
        ch_obj = next(c for c in bdata["chapters"] if c["chapter"] == chapter_num)
        chapters.append({
            "book": book_name,
            "chapter": chapter_num,
            "verses": verses_of(book_name, chapter_num, ch_obj["verses"], pdata),
        })

    label = label_for(chapters)
    state["filled_dates"][date_str]["label"] = label
    payload = {
        "date": date_str,
        "label": label,
        "translation_note": "개역한글(공용 도메인) · 현대어는 PLAY X 역(CC BY 4.0, 김무송)",
        "chapters": chapters,
    }
    save_json(path, payload)
    save_json(STATE_PATH, state)
    update_index()
    log(f"{date_str} · {label} · {len(chapters)}장 저장")
    return payload


def update_index():
    dates = sorted(
        (name[:-5] for name in os.listdir(DATA_DIR) if name.endswith(".json")
         and len(name) == 15 and name[:4].isdigit()),
        reverse=True,
    )
    save_json(INDEX_PATH, {"dates": dates, "updated_at": datetime.now(KST).isoformat(timespec="seconds")})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("date", nargs="?", help="YYYY-MM-DD (기본: 오늘, 한국 시간)")
    ap.add_argument("--date", dest="date_opt")
    ap.add_argument("--force", action="store_true", help="이미 있는 날짜도 다시 만든다")
    ap.add_argument("--days", type=int, default=1, help="오늘부터 며칠치를 미리 만들지")
    args = ap.parse_args()

    date_str = args.date_opt or args.date
    start = datetime.strptime(date_str, "%Y-%m-%d") if date_str else datetime.now(KST)
    for i in range(max(1, args.days)):
        build_day((start + timedelta(days=i)).strftime("%Y-%m-%d"), force=args.force)
    update_index()


if __name__ == "__main__":
    main()
