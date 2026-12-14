#!/usr/bin/env python3
"""`오늘의 큐티`(미니앱)에서 만든 하루치 자료를 이 앱의 정적 파일로 옮겨 온다.

옮기는 것
  - 큐티 본문 JSON            -> data/qt/<날짜>.json   (절마다 현대어 `modern` 채움)
  - 큐티 음성 mp3             -> audio/qt-<날짜>.mp3
  - 큐티 단계·문장 타임스탬프    -> audio/qt-<날짜>.cues.json
  - 성경 음성 mp3 (5장)        -> audio/bible-<날짜>-<n>.mp3
  - 성경 절 타임스탬프          -> audio/bible-<날짜>.cues.json

음성/타임스탬프는 이미 `generate_qt_audio.py`·`generate_bible_audio.py`가 만든 것을 그대로 쓴다.
(음성을 다시 만들지 않으므로 edge-tts·네트워크 없이도 몇 초 만에 끝난다.)

사용법:
    python3 scripts/import_from_daily_qt.py --date 2026-12-14 \
        --qt-json ../../qt-audio/qt_20261214.json \
        --audio-src ../../../mini-apps/daily-qt/audio

  --qt-json   큐티 한 건의 JSON (미니앱 `qt_entry_<날짜>` 값을 파일로 받아 둔 것)
  --audio-src 기존 오늘의 큐티 미니앱의 audio 폴더 (chapters.js·bible_audio.js 가 있는 곳)
  --no-audio  음성은 옮기지 않고 본문만
"""
import argparse
import json
import os
import re
import shutil
import sys
import urllib.parse
import urllib.request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.dirname(os.path.dirname(BASE_DIR))          # 작업 공간 루트
DATA_QT = os.path.join(BASE_DIR, "data", "qt")
DATA_BIBLE = os.path.join(BASE_DIR, "data", "bible")
AUDIO_DIR = os.path.join(BASE_DIR, "audio")
PLAYX_RAW = "https://raw.githubusercontent.com/PLAYX1/playx-bible/main/books"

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
    "베드로후서": "벧후", "요한일서": "요일", "요한이서": "요이", "요한삼서": "요삼",
    "유다서": "유", "요한계시록": "계",
}
ALIAS = dict(BOOK_ABBR)
ALIAS.update({
    "요한1서": "요일", "요1서": "요일", "요일": "요일", "요한전서": "요일",
    "요한2서": "요이", "요2서": "요이", "요이": "요이",
    "요한3서": "요삼", "요3서": "요삼", "요삼": "요삼",
    "시": "시", "시편": "시", "요": "요", "마": "마", "막": "막", "눅": "눅",
})


def log(msg):
    print(msg, file=sys.stderr)


def read_js_object(path, var_name):
    """`window.X = { ... };` 형태의 .js 파일에서 객체만 뽑아 JSON으로 읽는다."""
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    m = re.search(rf"{re.escape(var_name)}\s*=\s*", src)
    if not m:
        return None
    depth, start, in_str, esc = 0, None, False, False
    for i in range(m.end(), len(src)):
        ch = src[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and start is not None:
                return json.loads(src[start:i + 1])
    return None


def playx_for(reference):
    """`요한일서 3:19-24` 같은 표기에서 (약칭, {키: 본문})을 얻는다."""
    ref = reference.replace("–", "-").replace("~", "-")
    m = re.match(r"\s*([1-3]?\s*[가-힣]+)\s*(\d+)", ref)
    if not m:
        return ""
    book = m.group(1).replace(" ", "")
    abbr = ALIAS.get(book)
    if not abbr:
        log(f"현대어: 책 이름을 몰라 건너뜁니다 ({book})")
        return ""
    cache = os.path.join(BASE_DIR, ".cache", "bible", f"playx_{abbr}.json")
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    if not os.path.exists(cache):
        url = f"{PLAYX_RAW}/{urllib.parse.quote(abbr)}.json"
        with urllib.request.urlopen(url, timeout=30) as res, open(cache, "wb") as f:
            f.write(res.read())
    with open(cache, encoding="utf-8") as f:
        return {abbr: json.load(f)}


def fill_modern(entry):
    """`verses[].num`(예: `19`, `2:28`)에 현대어 `modern`을 붙인다."""
    found = playx_for(entry.get("reference", ""))
    if not found:
        return 0
    abbr, table = next(iter(found.items()))
    chapter_hint = None
    m = re.search(r":\s*(\d+)", entry.get("reference", ""))
    if m:
        chapter_hint = entry["reference"].split(":")[0].strip().split()[-1]
    added = 0
    for v in entry.get("verses", []):
        num = str(v.get("num", ""))
        key = f"{abbr}{num}" if ":" in num else f"{abbr}{chapter_hint}:{num}"
        modern = table.get(key)
        if modern:
            v["modern"] = modern
            added += 1
    log(f"현대어 {added}절 채움")
    return added


def write_qt(date_str, entry):
    path = os.path.join(DATA_QT, f"{date_str}.json")
    os.makedirs(DATA_QT, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(entry, f, ensure_ascii=False, indent=1)
        f.write("\n")
    return path


def update_qt_index():
    dates = sorted(
        (n[:-5] for n in os.listdir(DATA_QT) if n.endswith(".json") and n[:4].isdigit()),
        reverse=True,
    )
    with open(os.path.join(DATA_QT, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"dates": dates}, f, ensure_ascii=False, indent=1)
        f.write("\n")


def copy_audio(date_str, src_dir, with_audio=True):
    os.makedirs(AUDIO_DIR, exist_ok=True)
    made = {}

    if with_audio:
        qt_mp3 = os.path.join(src_dir, f"qt-{date_str}.mp3")
        if os.path.exists(qt_mp3):
            shutil.copy2(qt_mp3, os.path.join(AUDIO_DIR, f"qt-{date_str}.mp3"))
            made["qt"] = f"audio/qt-{date_str}.mp3"
        else:
            log(f"큐티 음성 없음: {qt_mp3}")

    chapters_path = os.path.join(src_dir, "chapters.js")
    if os.path.exists(chapters_path):
        bounds = read_js_object(chapters_path, "window.QT_AUDIO_CHAPTERS") or {}
        cues = read_js_object(chapters_path, "window.QT_AUDIO_CUES") or {}
        payload = {"date": date_str, "chapters": bounds.get(date_str, {}), "cues": cues.get(date_str, {})}
        with open(os.path.join(AUDIO_DIR, f"qt-{date_str}.cues.json"), "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=1)
            f.write("\n")
        made["qt_cues"] = f"audio/qt-{date_str}.cues.json"

    bible_audio_js = os.path.join(src_dir, "bible_audio.js")
    if os.path.exists(bible_audio_js) and with_audio:
        files = (read_js_object(bible_audio_js, "window.BIBLE_AUDIO_FILES") or {}).get(date_str, [])
        cues = (read_js_object(bible_audio_js, "window.BIBLE_AUDIO_CUES") or {}).get(date_str, [])
        copied = []
        for name in files:
            src = os.path.join(src_dir, name)
            if not os.path.exists(src):
                continue
            new_name = name.replace(f"bible-{date_str}-", f"bible-{date_str}-")
            shutil.copy2(src, os.path.join(AUDIO_DIR, new_name))
            copied.append(new_name)
        if copied:
            payload = {"date": date_str, "files": copied, "cues": cues}
            with open(os.path.join(AUDIO_DIR, f"bible-{date_str}.cues.json"), "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=1)
                f.write("\n")
            made["bible_audio"] = copied
    return made


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--qt-json", help="큐티 한 건의 JSON 파일")
    ap.add_argument("--audio-src", default=os.path.join(WORK, "mini-apps", "daily-qt", "audio"))
    ap.add_argument("--no-audio", action="store_true")
    ap.add_argument("--no-audio-bible", action="store_true")
    args = ap.parse_args()

    date_str = args.date
    if args.qt_json:
        with open(args.qt_json, encoding="utf-8") as f:
            entry = json.load(f)
        entry["date"] = entry.get("date") or date_str
        fill_modern(entry)
        path = write_qt(date_str, entry)
        log(f"큐티 저장: {path}")
        update_qt_index()

    made = copy_audio(date_str, args.audio_src, with_audio=not args.no_audio)
    if args.no_audio_bible and "bible_audio" in made:
        for name in made.pop("bible_audio"):
            os.remove(os.path.join(AUDIO_DIR, name))
    log("음성: " + json.dumps(made, ensure_ascii=False))


if __name__ == "__main__":
    main()
