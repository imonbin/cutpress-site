#!/usr/bin/env python3
"""サイトの背景のうすい模様（14種類）。site.js が日本時間の日付で毎日1つ選ぶ。"""
import math
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "assets" / "bg"
INK = "#171819"
RED = "#B4472A"


def svg(w, h, body, op=0.06):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
            f'<g fill="none" stroke="{INK}" stroke-width="1.2" opacity="{op}">{body}</g></svg>')


P = {}
P["dots"] = svg(28, 28, f'<circle cx="14" cy="14" r="1.6" fill="{INK}" stroke="none"/>', .12)
P["diagonal"] = svg(24, 24, '<path d="M-6 6L6 -6M0 24L24 0M18 30L30 18"/>', .07)
P["cross"] = svg(40, 40, '<path d="M20 15v10M15 20h10"/>', .10)
P["circles"] = svg(56, 56, '<circle cx="28" cy="28" r="18"/><circle cx="0" cy="0" r="10"/><circle cx="56" cy="0" r="10"/><circle cx="0" cy="56" r="10"/><circle cx="56" cy="56" r="10"/>', .06)
P["wave"] = svg(80, 24, '<path d="M0 12C10 2 30 2 40 12S70 22 80 12"/>', .08)
P["triangles"] = svg(48, 42, '<path d="M0 42L24 0L48 42M-24 42L0 0M48 0L72 42"/>', .05)
P["hex"] = svg(42, 72, '<path d="M21 0v12L0 24v24l21 12v12M21 12l21 12v24L21 60"/>', .06)
arcs = "".join(f'<path d="M{cx-r} {cy}a{r} {r} 0 0 1 {2*r} 0"/>' for cx, cy in ((24, 24), (0, 12), (48, 12), (0, 36), (48, 36), (24, 48)) for r in (8, 14, 20))
P["seigaiha"] = svg(48, 24, arcs, .06)
P["squares"] = svg(36, 36, '<rect x="6" y="6" width="8" height="8"/><rect x="24" y="24" width="4" height="4"/>', .07)
P["plus"] = svg(60, 60, f'<path d="M15 11v8M11 15h8M45 41v8M41 45h8" stroke="{RED}"/>', .14)
P["zigzag"] = svg(32, 16, '<path d="M0 12L8 4L16 12L24 4L32 12"/>', .07)
P["rings"] = svg(64, 64, '<circle cx="32" cy="32" r="6"/><circle cx="32" cy="32" r="12"/><circle cx="0" cy="0" r="6"/><circle cx="64" cy="64" r="6"/><circle cx="64" cy="0" r="6"/><circle cx="0" cy="64" r="6"/>', .06)
P["diamond"] = svg(32, 32, '<path d="M16 4L28 16L16 28L4 16Z"/>', .05)
dash = "".join(f'<path d="M{x} {y}l{6*math.cos(a):.1f} {6*math.sin(a):.1f}"/>' for x, y, a in
               ((10, 12, .4), (44, 8, 2.1), (70, 30, 1.0), (26, 46, 2.6), (58, 62, .2), (8, 74, 1.6), (80, 78, 2.3), (40, 86, .9)))
P["scatter"] = svg(96, 96, dash, .12)

OUT.mkdir(parents=True, exist_ok=True)
for i, (name, s) in enumerate(P.items()):
    (OUT / f"bg-{i:02d}.svg").write_text(s, encoding="utf-8")
print(len(P), "種類")
