# -*- coding: utf-8 -*-
"""
tools/make_icons.py — 產生 PWA 需要的 PNG 圖示
用法： python tools/make_icons.py
（在專案根目錄執行；需要 Pillow）
"""
from pathlib import Path
import math
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
OUT.mkdir(parents=True, exist_ok=True)

# ---- 配色（與 css/base.css tokens 對應）----
BG_TOP    = (253, 248, 243)
BG_BOT    = (240, 229, 220)
ROOF_TOP  = (180, 101, 63)
ROOF_BOT  = (143, 74, 43)
HOUSE_BG  = (255, 253, 251)
STROKE    = (143, 74, 43)
WINDOW    = (191, 227, 247)
GOLD      = (255, 213, 79)
HEART     = (229, 115, 115)
LEAF1     = (76, 175, 80)
LEAF2     = (102, 187, 106)
WATER     = (96, 165, 250)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(size, maskable=False):
    """maskable=True 時滿版背景，內容縮到 78% 安全區內。"""
    S = size * 4  # 超取樣後縮小，邊緣更平滑
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    if maskable:
        d = ImageDraw.Draw(img)
        for y in range(S):
            d.line([(0, y), (S, y)], fill=lerp(BG_TOP, BG_BOT, y / S) + (255,))
        scale = 0.78
        offset = S * (1 - scale) / 2
    else:
        radius = S * 0.22
        bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        bd = ImageDraw.Draw(bg)
        for y in range(S):
            bd.line([(0, y), (S, y)], fill=lerp(BG_TOP, BG_BOT, y / S) + (255,))
        mask = Image.new("L", (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)
        img.paste(bg, (0, 0), mask)
        d = ImageDraw.Draw(img)
        scale = 1.0
        offset = 0

    def P(x, y):
        return (offset + x / 512 * S * scale, offset + y / 512 * S * scale)

    def W(px):
        return max(1, px / 512 * S * scale)

    # ---- 太陽 ----
    c = P(400, 118)
    r = 30 / 512 * S * scale
    for ang in (0, 45, 90, 135):
        a = math.radians(ang)
        x1 = (c[0] + math.cos(a) * r * 1.6, c[1] + math.sin(a) * r * 1.6)
        x2 = (c[0] + math.cos(a) * r * 2.2, c[1] + math.sin(a) * r * 2.2)
        d.line([x1, x2], fill=GOLD, width=int(W(9)))
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=GOLD)

    # ---- 左棟房子 ----
    d.polygon([P(120, 300), P(196, 232), P(272, 300)], fill=ROOF_TOP)
    d.polygon([P(196, 232), P(272, 300), P(196, 300)], fill=ROOF_BOT)
    d.rounded_rectangle([P(140, 298)[0], P(140, 298)[1], P(252, 298)[0], P(252, 404)[1]],
                        radius=W(10), fill=HOUSE_BG, outline=STROKE, width=int(W(9)))
    d.rounded_rectangle([P(168, 330)[0], P(168, 330)[1], P(224, 330)[0], P(224, 366)[1]],
                        radius=W(7), fill=WINDOW, outline=STROKE, width=int(W(7)))

    # ---- 右棟房子 ----
    d.polygon([P(272, 296), P(344, 230), P(416, 296)], fill=ROOF_TOP)
    d.polygon([P(344, 230), P(416, 296), P(344, 296)], fill=ROOF_BOT)
    d.rounded_rectangle([P(292, 294)[0], P(292, 294)[1], P(396, 294)[0], P(396, 404)[1]],
                        radius=W(10), fill=HOUSE_BG, outline=STROKE, width=int(W(9)))
    d.rounded_rectangle([P(318, 326)[0], P(318, 326)[1], P(370, 326)[0], P(370, 362)[1]],
                        radius=W(7), fill=WINDOW, outline=STROKE, width=int(W(7)))

    # ---- 水滴（水源）----
    dp = P(430, 330)
    dr = 30 / 512 * S * scale
    d.ellipse([dp[0] - dr, dp[1] - dr * 0.72, dp[0] + dr, dp[1] + dr * 1.05], fill=WATER)
    d.polygon([(dp[0], dp[1] - dr * 1.7), (dp[0] - dr * 0.82, dp[1] - dr * 0.1),
               (dp[0] + dr * 0.82, dp[1] - dr * 0.1)], fill=WATER)

    # ---- 樹（植物園）----
    tx, ty = P(84, 404)
    d.rectangle([tx - W(9), ty - W(58), tx + W(9), ty], fill=STROKE)
    d.ellipse([tx - W(38), ty - W(140), tx + W(38), ty - W(58)], fill=LEAF1)
    d.ellipse([tx - W(22), ty - W(120), tx + W(52), ty - W(52)], fill=LEAF2)

    # ---- 心（生活紀錄）----
    hb = P(196, 446)
    hr = W(19)
    d.ellipse([hb[0] - hr * 2, hb[1] - hr * 2, hb[0] + hr * 2.4, hb[1]], fill=HEART)
    d.ellipse([hb[0] + hr * 2.6, hb[1] - hr * 2, hb[0] + hr * 5, hb[1]], fill=HEART)
    d.polygon([(hb[0], hb[1] - hr), (hb[0] + hr * 5, hb[1] - hr), (hb[0] + hr * 2.5, hb[1] + hr * 2.2)],
              fill=HEART)

    # ---- 草 ----
    d.polygon([P(258, 448), P(276, 416), P(268, 448)], fill=LEAF1)
    d.polygon([P(276, 448), P(288, 420), P(300, 448)], fill=LEAF2)

    return img.resize((size, size), Image.LANCZOS)


def main():
    jobs = [
        ("icon-192.png", 192, False),
        ("icon-512.png", 512, False),
        ("icon-maskable-512.png", 512, True),
        ("icon-1024.png", 1024, False),
    ]
    for name, size, maskable in jobs:
        img = draw_icon(size, maskable=maskable)
        img.save(OUT / name, "PNG", optimize=True)
        tag = ", maskable" if maskable else ""
        print(f"  [OK] {name}  ({size}x{size}{tag})")
    print(f"\nIcons written to: {OUT}")


if __name__ == "__main__":
    main()
