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

# ---- 配色（與 style.css tokens 對應）----
BG_TOP    = (253, 246, 240)
BG_BOT    = (240, 226, 214)
ROOF_TOP  = (201, 112, 63)
ROOF_BOT  = (163, 81, 44)
HOUSE_BG  = (255, 248, 241)
STROKE    = (143, 74, 43)
DOOR      = (143, 74, 43)
WINDOW    = (191, 227, 247)
SUN       = (255, 179, 0)
HEART     = (229, 115, 115)
LEAF1     = (76, 175, 80)
LEAF2     = (102, 187, 106)
GOLD      = (255, 213, 79)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(size, maskable=False, pad_ratio=0.0):
    """pad_ratio > 0 時縮小內容（maskable 需保留安全區）。"""
    S = size * 4  # 超取樣後縮小，邊緣更平滑
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # ---- 背景圓角方形 ----
    if maskable:
        # maskable：滿版背景，內容縮到 80% 安全區內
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
        """把 0..512 設計座標映射到當前圖層（含 maskable 縮放/位移）。"""
        return (offset + x / 512 * S * scale, offset + y / 512 * S * scale)

    def W(px):
        return max(1, px / 512 * S * scale)

    # ---- 太陽（含光芒）----
    c = P(404, 112)
    r = 30 / 512 * S * scale
    for ang in (0, 45, 90, 135):
        a = math.radians(ang)
        x1 = (c[0] + math.cos(a) * r * 1.65, c[1] + math.sin(a) * r * 1.65)
        x2 = (c[0] + math.cos(a) * r * 2.25, c[1] + math.sin(a) * r * 2.25)
        d.line([x1, x2], fill=SUN, width=int(W(9)))
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=SUN)

    # ---- 屋頂（梯形 + 頂點）----
    apex = P(256, 150)
    left = P(150, 246)
    right = P(362, 246)
    d.polygon([left, apex, right], fill=ROOF_TOP)
    d.polygon([P(256, 150), P(362, 246), P(256, 246)], fill=ROOF_BOT)

    # ---- 屋身 ----
    bl = P(168, 244)
    br = P(344, 244)
    bt = P(344, 400)
    bb = P(168, 400)
    rad = W(14)
    d.rounded_rectangle([bl[0], bl[1], br[0], bt[1]], radius=rad, fill=HOUSE_BG)
    d.rounded_rectangle([bl[0], bl[1], br[0], bt[1]], radius=rad, outline=STROKE, width=int(W(11)))
    d.rectangle([bl[0], bl[1], bl[0] + rad, bt[1]], fill=HOUSE_BG)
    d.rectangle([br[0] - rad, bl[1], br[0], bt[1]], fill=HOUSE_BG)

    # ---- 窗 ----
    for wx in (192, 272):
        a = P(wx, 274)
        b = P(wx + 48, 322)
        d.rounded_rectangle([a[0], a[1], b[0], b[1]], radius=W(8), fill=WINDOW,
                            outline=STROKE, width=int(W(8)))

    # ---- 門 ----
    a = P(236, 336)
    b = P(276, 400)
    d.rounded_rectangle([a[0], a[1], b[0], b[1]], radius=W(9), fill=DOOR)
    k = P(267, 370)
    kr = W(5)
    d.ellipse([k[0] - kr, k[1] - kr, k[0] + kr, k[1] + kr], fill=GOLD)

    # ---- 心（下方置中偏左）----
    hb = P(196, 440)
    hr = W(19)
    d.ellipse([hb[0], hb[1] - hr * 2, hb[0] + hr * 2.4, hb[1]], fill=HEART)
    d.ellipse([hb[0] + hr * 2.6, hb[1] - hr * 2, hb[0] + hr * 5, hb[1]], fill=HEART)
    d.polygon([(hb[0], hb[1] - hr), (hb[0] + hr * 5, hb[1] - hr), (hb[0] + hr * 2.5, hb[1] + hr * 2.2)],
              fill=HEART)

    # ---- 草（心旁邊）----
    d.polygon([P(258, 446), P(276, 414), P(268, 446)], fill=LEAF1)
    d.polygon([P(276, 446), P(288, 418), P(300, 446)], fill=LEAF2)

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