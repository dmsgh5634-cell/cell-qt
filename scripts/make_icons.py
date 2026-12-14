#!/usr/bin/env python3
"""앱 아이콘을 만든다 (Pillow 필요).

- icons/icon-192.png, icons/icon-512.png          : 안드로이드·일반용
- icons/icon-maskable-512.png                     : 안드로이드 적응형(가장자리 잘림 대비)
- icons/apple-touch-icon-180.png                  : 아이폰 홈 화면
- icons/favicon.svg                               : 브라우저 탭

그림: 짙은 초록 바탕에 크림색 새싹, 줄기 아래 작은 금색 씨앗.
사용법: python3 scripts/make_icons.py
"""
import os
from PIL import Image, ImageDraw

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "icons")
GREEN = (63, 107, 82, 255)
GREEN_DEEP = (46, 84, 63, 255)
CREAM = (246, 242, 233, 255)
GOLD = (201, 164, 106, 255)


def bezier(p0, c, p2, steps=48):
    out = []
    for i in range(steps + 1):
        t = i / steps
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t ** 2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t ** 2 * p2[1]
        out.append((x, y))
    return out


def leaf_polygon(base, tip, width):
    """밑동(base)에서 끝(tip)으로 뻗는 잎 모양의 점 목록."""
    dx, dy = tip[0] - base[0], tip[1] - base[1]
    length = (dx * dx + dy * dy) ** 0.5 or 1
    nx, ny = -dy / length, dx / length
    mid = ((base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2)
    c1 = (mid[0] + nx * width, mid[1] + ny * width)
    c2 = (mid[0] - nx * width, mid[1] - ny * width)
    return bezier(base, c1, tip) + bezier(tip, c2, base)


def draw_icon(px, art_scale=1.0, rounded=True):
    ss = 4  # 슈퍼샘플링
    S = px * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 바탕 (살짝 위→아래 그라데이션)
    bg = Image.new("RGBA", (S, S))
    bd = ImageDraw.Draw(bg)
    for y in range(S):
        t = y / max(1, S - 1)
        bd.line([(0, y), (S, y)], fill=tuple(
            int(GREEN[i] * (1 - t * 0.55) + GREEN_DEEP[i] * (t * 0.55)) for i in range(3)
        ) + (255,))
    if rounded:
        mask = Image.new("L", (S, S), 0)
        md = ImageDraw.Draw(mask)
        md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
        img.paste(bg, (0, 0), mask)
    else:
        img.paste(bg, (0, 0))

    unit = S * art_scale
    ox = (S - unit) / 2
    oy = (S - unit) / 2

    def pt(x, y):
        return (ox + x * unit, oy + y * unit)

    # 왼쪽 잎 · 오른쪽 잎 (줄기 꼭대기에서 갈라져 나감)
    left = leaf_polygon(pt(0.5, 0.47), pt(0.16, 0.14), 0.15 * unit)
    right = leaf_polygon(pt(0.5, 0.43), pt(0.84, 0.19), 0.13 * unit)
    d.polygon(left, fill=CREAM)
    d.polygon(right, fill=CREAM)

    # 줄기
    d.rounded_rectangle(
        [ox + 0.4775 * unit, oy + 0.40 * unit, ox + 0.5225 * unit, oy + 0.795 * unit],
        radius=0.024 * unit, fill=CREAM
    )

    # 씨앗 (금색 점)
    r = 0.036 * unit
    cx, cy = pt(0.5, 0.845)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=GOLD)

    return img.resize((px, px), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    targets = [
        ("icon-192.png", 192, 0.94, True),
        ("icon-512.png", 512, 0.94, True),
        ("apple-touch-icon-180.png", 180, 0.94, False),
        ("icon-maskable-512.png", 512, 0.66, False),
    ]
    for name, px, scale, rounded in targets:
        img = draw_icon(px, art_scale=scale, rounded=rounded)
        img.save(os.path.join(OUT, name))
        print("saved", name, img.size)

    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="우리 구역">
  <rect width="64" height="64" rx="14" fill="#3f6b52"/>
  <g fill="none" stroke="#f6f2e9" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round">
    <path d="M32 50V31.5"/>
    <path d="M32 31.5c-8 0-13.6-5-14.2-12.4 7.9-.5 13.7 4.6 14.2 12.4Z"/>
    <path d="M32 31.5c.5-7.8 6.3-12.9 14.2-12.4-.6 7.4-6.2 12.4-14.2 12.4Z"/>
  </g>
  <circle cx="32" cy="52.6" r="2.4" fill="#c9a46a"/>
</svg>
"""
    with open(os.path.join(OUT, "favicon.svg"), "w", encoding="utf-8") as f:
        f.write(svg)
    print("saved favicon.svg")


if __name__ == "__main__":
    main()
