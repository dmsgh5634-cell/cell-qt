#!/usr/bin/env python3
"""data/ 안의 자료가 앱이 기대하는 모양인지 검사한다 (CI·배포 전 확인용).

사용법:
    python3 scripts/check_data.py            # 있는 날짜 전부 검사
    python3 scripts/check_data.py --days 3   # 최근 3일만

검사 항목
  - data/qt/<날짜>.json   : date, title, verses[].num/text, quiz 3문제, commentary/prayer 존재
  - data/bible/<날짜>.json: date, chapters 5개, chapters[].verses[] (t 또는 m)
  - audio/qt-<날짜>.cues.json 이 있으면 chapters/cues 키가 숫자 문자열인지
문제가 있으면 종료 코드 1.
"""
import argparse
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(BASE, "data")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

errors = []
warnings = []


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dates_in(sub):
    folder = os.path.join(DATA, sub)
    if not os.path.isdir(folder):
        return []
    return sorted(n[:-5] for n in os.listdir(folder) if n.endswith(".json") and DATE_RE.match(n[:-5]))


def check_qt(date):
    path = os.path.join(DATA, "qt", f"{date}.json")
    try:
        entry = load(path)
    except Exception as e:
        err(f"qt/{date}.json 읽기 실패: {e}")
        return
    if entry.get("date") != date:
        err(f"qt/{date}.json: date 값이 파일 이름과 다릅니다 ({entry.get('date')})")
    if not entry.get("title"):
        err(f"qt/{date}.json: title이 비었습니다")
    if not entry.get("reference"):
        warn(f"qt/{date}.json: reference가 비었습니다")
    verses = entry.get("verses") or []
    if not verses:
        err(f"qt/{date}.json: verses가 없습니다")
    for v in verses:
        if not v.get("num") or not v.get("text"):
            err(f"qt/{date}.json: 절 정보가 불완전합니다 ({v})")
            break
    quiz = entry.get("quiz") or []
    if len(quiz) != 3:
        warn(f"qt/{date}.json: 퀴즈가 {len(quiz)}문제입니다 (보통 3문제)")
    for i, q in enumerate(quiz):
        if not q.get("question") or len(q.get("options") or []) != 4:
            err(f"qt/{date}.json: 퀴즈 {i + 1}번 형식이 이상합니다")
        elif not (0 <= q.get("answer", -1) < 4):
            err(f"qt/{date}.json: 퀴즈 {i + 1}번 정답 번호가 0~3이 아닙니다")
    if not entry.get("commentary"):
        err(f"qt/{date}.json: commentary가 없습니다")
    if not entry.get("prayer"):
        err(f"qt/{date}.json: prayer가 없습니다")

    cues = os.path.join(BASE, "audio", f"qt-{date}.cues.json")
    if os.path.exists(cues):
        try:
            payload = load(cues)
            for k in (payload.get("cues") or {}):
                if not re.match(r"^\d+$", str(k)):
                    err(f"audio/qt-{date}.cues.json: cues 키 '{k}'가 단계 번호가 아닙니다")
        except Exception as e:
            err(f"audio/qt-{date}.cues.json 읽기 실패: {e}")


def check_bible(date):
    path = os.path.join(DATA, "bible", f"{date}.json")
    try:
        entry = load(path)
    except Exception as e:
        err(f"bible/{date}.json 읽기 실패: {e}")
        return
    if entry.get("date") != date:
        err(f"bible/{date}.json: date 값이 파일 이름과 다릅니다")
    chapters = entry.get("chapters") or []
    if len(chapters) != 5:
        err(f"bible/{date}.json: 장이 {len(chapters)}개입니다 (5장이어야 합니다)")
    modern = 0
    total = 0
    for ch in chapters:
        if not ch.get("book") or not ch.get("chapter"):
            err(f"bible/{date}.json: 책/장 정보가 없습니다")
            continue
        verses = ch.get("verses") or []
        if not verses:
            err(f"bible/{date}.json: {ch.get('book')} {ch.get('chapter')}장에 절이 없습니다")
        for v in verses:
            total += 1
            if not v.get("t"):
                err(f"bible/{date}.json: {ch.get('book')} {ch.get('chapter')}:{v.get('v')} 개역 본문 없음")
            if v.get("m"):
                modern += 1
    if total and modern < total:
        warn(f"bible/{date}.json: 현대어 본문이 {total - modern}절 빠졌습니다 (앱은 개역으로 대신 보여 줌)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=0, help="최근 N일만 검사")
    args = ap.parse_args()

    qt_dates = dates_in("qt")
    bible_dates = dates_in("bible")
    if args.days:
        qt_dates = qt_dates[-args.days:]
        bible_dates = bible_dates[-args.days:]

    if not qt_dates:
        warn("data/qt에 날짜별 큐티가 없습니다")
    if not bible_dates:
        warn("data/bible에 날짜별 성경이 없습니다")

    for d in qt_dates:
        check_qt(d)
    for d in bible_dates:
        check_bible(d)

    for w in warnings:
        print("주의:", w)
    for e in errors:
        print("오류:", e)

    print(f"검사한 큐티 {len(qt_dates)}일 · 성경 {len(bible_dates)}일 · 오류 {len(errors)}건")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
