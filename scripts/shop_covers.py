#!/usr/bin/env python3
"""ショップのジャケット（目の柄）を曲ごとに作る。data/shop.json の曲で、まだ絵がないものだけ。
同じ slug からは必ず同じ絵ができる。SoundCloud のジャケットにもそのまま使える。
使い方: python3 scripts/shop_covers.py   （Pillow が必要）"""
import hashlib, json, math, random
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PAL = [("#171819", "#F5F3ED", "#171819"), ("#B4472A", "#F5F3ED", "#171819"), ("#F5F3ED", "#171819", "#F5F3ED"),
       ("#2F6F8F", "#F5F3ED", "#171819"), ("#E0B93B", "#171819", "#F5F3ED"), ("#171819", "#E8623C", "#171819")]


def cover(slug, size=1000):
    r = random.Random(int(hashlib.sha256(slug.encode()).hexdigest(), 16))
    S = size * 2
    bg, white, pupil = r.choice(PAL)
    im = Image.new("RGB", (S, S), bg)
    d = ImageDraw.Draw(im)

    def eye(x, y, R, a, lid=0):
        d.ellipse((x - R, y - R, x + R, y + R), fill=white)
        p = R * .44
        px, py = x + R * .42 * math.cos(a), y + R * .42 * math.sin(a)
        d.ellipse((px - p, py - p, px + p, py + p), fill=pupil)
        if lid:
            d.pieslice((x - R - 2, y - R - 2, x + R + 2, y + R + 2), 180, 360, fill=bg)

    kind = r.choice(["wave", "ring", "stare", "steps", "stack"])
    a0 = r.uniform(0, 6.28)
    if kind == "wave":
        n = r.choice([5, 6, 7, 8]); c = S / n; f, h = r.uniform(.3, 1.1), r.uniform(.3, 1.1)
        for j in range(n):
            for i in range(n):
                eye((i + .5) * c, (j + .5) * c, c * (.12 + .34 * (.5 + .5 * math.sin(i * f + j * h + a0))), a0 + i * f - j * h)
    elif kind == "ring":
        for k in range(3):
            n = 6 + 6 * k; q = S * (.17 + .145 * k)
            for i in range(n):
                a = a0 + 6.283 * i / n
                eye(S / 2 + q * math.cos(a), S / 2 + q * math.sin(a), S * .058, a + (0 if k % 2 else math.pi))
        eye(S / 2, S / 2, S * .085, a0)
    elif kind == "stare":
        R = S * r.uniform(.2, .24)
        eye(S * .27, S * .45, R, a0); eye(S * .73, S * .45, R, a0 + r.choice([0, 0, 1.6, 3.14]))
        d.arc((S * .32, S * .5, S * .68, S * .86), 20, 160, fill=white, width=int(S * .025))
    elif kind == "steps":
        n = 8; c = S / n
        for j in range(n):
            hit = r.sample(range(n), r.choice([2, 3, 4]))
            for i in range(n):
                x, y = (i + .5) * c, (j + .5) * c
                if i in hit:
                    eye(x, y, c * .45, a0 + j * .8)
                else:
                    d.ellipse((x - c * .07, y - c * .07, x + c * .07, y + c * .07), fill=white)
    else:
        n = r.choice([3, 4]); c = S / n
        for j in range(n):
            for i in range(n):
                eye((i + .5) * c, (j + .5) * c, c * .44, a0 + r.choice([0, 1.57, 3.14]), r.random() < .35)
    return im.resize((size, size), Image.LANCZOS).quantize(32)


if __name__ == "__main__":
    out = ROOT / "assets" / "shop" / "cover"
    out.mkdir(parents=True, exist_ok=True)
    for t in json.loads((ROOT / "data" / "shop.json").read_text(encoding="utf-8"))["tracks"]:
        f = out / f'{t["slug"]}.png'
        if not f.exists():
            cover(t["slug"]).save(f)
            print("cover", t["slug"])
