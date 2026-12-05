#!/usr/bin/env python3
"""CUTPRESS サイトを組み立てるスクリプト。

使い方:  python3 build.py
  template/index.html  … トップページのひな形
  data/events.json     … 音楽イベントの日程（自動更新）
  content/journal/*.md … 読みもの（1記事1ファイル）
  → dist/ に公開用ファイル一式ができます。dist/ の中身をサーバーに上げるだけで公開できます。

Python 3.9 以上の標準機能だけで動きます（追加インストール不要）。
"""
import html
import json
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
JST = timezone(timedelta(hours=9))
TODAY = datetime.now(JST).date()
GRAY = "#55524B"
LINE = "#D9D5CA"


def esc(s):
    return html.escape(str(s or ""), quote=True)


# ---------- 読みもの（Markdown） ----------
def parse_md(path):
    text = path.read_text(encoding="utf-8")
    meta, body = {}, text
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", text, re.S)
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = m.group(2)
    meta["slug"] = path.stem
    meta["body"] = body.strip()
    return meta


def inline(s):
    s = esc(s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"\[(.+?)\]\((https?://[^)\s]+)\)", r'<a href="\2">\1</a>', s)
    return s


def md_to_html(md):
    out, para, items = [], [], []

    def flush():
        if para:
            out.append(f"<p>{inline(' '.join(para))}</p>")
            para.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{inline(i)}</li>" for i in items) + "</ul>")
            items.clear()

    for line in md.splitlines():
        t = line.strip()
        if not t:
            flush()
        elif t.startswith("### "):
            flush(); out.append(f"<h3>{inline(t[4:])}</h3>")
        elif t.startswith("## "):
            flush(); out.append(f"<h2>{inline(t[3:])}</h2>")
        elif t.startswith("- "):
            if para:
                out.append(f"<p>{inline(' '.join(para))}</p>"); para.clear()
            items.append(t[2:])
        else:
            if items:
                flush()
            para.append(t)
    flush()
    return "\n".join(out)


def load_articles():
    arts = []
    for p in sorted((ROOT / "content" / "journal").glob("*.md")):
        a = parse_md(p)
        if a.get("draft", "").lower() == "true":
            continue
        arts.append(a)
    arts.sort(key=lambda a: (a.get("date", ""), a["slug"]), reverse=True)
    return arts


def article_href(a, prefix=""):
    return a["url"] if a.get("url") else f"{prefix}journal/{a['slug']}.html"


def journal_cards(arts, prefix=""):
    cards = []
    for a in arts:
        date = a.get("date", "").replace("-", ".")
        cards.append(
            f'<a href="{esc(article_href(a, prefix))}" style="text-decoration: none; display: block">\n'
            f'<img src="{prefix}assets/img/{esc(a.get("image") or "note-print.jpg")}" alt="" '
            f'style="display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 4px; margin: 0 0 20px">\n'
            f'<span style="display: block; font-size: 13px; color: {GRAY}; margin: 0 0 12px">{esc(a.get("category"))}　{esc(date)}</span>\n'
            f'<span style="display: block; font-size: 19px; font-weight: 700; line-height: 1.6; margin: 0 0 8px">{esc(a.get("title"))}</span>\n'
            f'<span style="display: block; color: {GRAY}">{esc(a.get("summary"))}</span>\n</a>'
        )
    return ('<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 40px 48px">\n'
            + "\n".join(cards) + "\n</div>")


# ---------- イベント ----------
def events_html():
    data = json.loads((ROOT / "data" / "events.json").read_text(encoding="utf-8"))
    upcoming = []
    for e in data.get("events", []):
        try:
            d = datetime.strptime(e["date"], "%Y-%m-%d").date()
        except (KeyError, ValueError):
            continue
        if d >= TODAY:
            upcoming.append((d, e))
    upcoming.sort(key=lambda x: x[0])
    upcoming = upcoming[:4]
    if not upcoming:
        return (f'<p style="margin: 0; padding: 24px 0; border-top: 1px solid {LINE}; border-bottom: 1px solid {LINE}; color: {GRAY}">'
                f'近日の予定は <a href="{esc(data.get("source", "https://fourthfloor.jp/2nd/"))}">fourth floor II の公式サイト</a> でご確認ください。</p>')
    rows = []
    for d, e in upcoming:
        sub = "　".join(x for x in [e.get("genre"), e.get("time"), e.get("price")] if x)
        rows.append(
            f'<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 28px; padding: 24px 0; border-bottom: 1px solid {LINE}">\n'
            f'<span style="flex: 0 0 96px; font-size: 17px; font-weight: 700">{d.month}月{d.day}日</span>\n'
            f'<span style="flex: 1 1 280px; min-width: 0"><span style="display: block; font-weight: 700">{esc(e.get("title"))}</span>'
            f'<span style="display: block; font-size: 14px; color: {GRAY}">{esc(sub)}</span></span>\n'
            f'<a href="{esc(e.get("url") or data.get("source"))}" style="flex: 0 0 auto; font-size: 14px">公式サイトで見る</a>\n</div>'
        )
    return f'<div style="border-top: 1px solid {LINE}">\n' + "\n".join(rows) + "\n</div>"


# ---------- 記事ページ ----------
PAGE = """<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}｜CUTPRESS カットプレス</title>
<meta name="description" content="{summary}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&amp;display=swap">
<style>
body{{margin:0;background:#F5F3ED;color:#171819;font-family:'Noto Sans JP',sans-serif;font-size:16px;line-height:1.9}}
a{{color:#171819;text-underline-offset:4px}} a:hover{{color:#55524B}}
h1,h2,h3,p{{word-break:auto-phrase;line-break:strict;text-wrap:pretty}}
.wrap{{max-width:760px;margin:0 auto;padding:0 clamp(20px,5vw,40px)}}
header{{border-bottom:1px solid #D9D5CA}} header .wrap{{display:flex;justify-content:space-between;align-items:center;min-height:72px;gap:16px;flex-wrap:wrap}}
.logo{{text-decoration:none;font-size:20px;font-weight:700}}
.btn{{display:inline-flex;align-items:center;min-height:52px;padding:0 28px;background:#B4472A;color:#fff;border-radius:4px;font-weight:700;text-decoration:none}}
.btn:hover{{color:#fff}}
main h1{{font-size:clamp(28px,4vw,40px);line-height:1.4;margin:0 0 16px}}
main h2{{font-size:22px;margin:48px 0 12px}} main h3{{font-size:18px;margin:32px 0 8px}}
.meta{{color:#55524B;font-size:14px;margin:0 0 32px}}
.hero{{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:4px;margin:0 0 40px}}
footer{{border-top:1px solid #D9D5CA;margin-top:96px;padding:40px 0;color:#55524B;font-size:14px}}
</style>
</head>
<body>
<header><div class="wrap"><a class="logo" href="{prefix}index.html">CUTPRESS</a><a class="btn" href="https://cutpress-tokyo.higgsfield.app/site/contact.html">制作を相談する</a></div></header>
<main class="wrap" style="padding-top:56px">
{content}
</main>
<footer><div class="wrap">© CUTPRESS　<a href="{prefix}index.html">トップへ戻る</a>　<a href="{prefix}journal/index.html">読みもの一覧</a></div></footer>
</body>
</html>
"""


def build():
    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "journal").mkdir(parents=True)
    shutil.copytree(ROOT / "assets", DIST / "assets")

    arts = load_articles()

    top = (ROOT / "template" / "index.html").read_text(encoding="utf-8")
    top = top.replace("<!--EVENTS-->", events_html())
    top = top.replace("<!--JOURNAL-->", journal_cards(arts[:3]))
    top = top.replace("<!--UPDATED-->", f"{TODAY:%Y.%m.%d} 更新")
    (DIST / "index.html").write_text(top, encoding="utf-8")

    for a in arts:
        if a.get("url"):
            continue
        content = (f'<p class="meta">{esc(a.get("category"))}　{esc(a.get("date", "").replace("-", "."))}</p>\n'
                   f'<h1>{esc(a.get("title"))}</h1>\n'
                   f'<img class="hero" src="../assets/img/{esc(a.get("image") or "note-print.jpg")}" alt="">\n'
                   + md_to_html(a["body"])
                   + '\n<p style="margin-top:56px"><a class="btn" href="https://cutpress-tokyo.higgsfield.app/site/contact.html">制作について相談する</a></p>')
        (DIST / "journal" / f"{a['slug']}.html").write_text(
            PAGE.format(title=esc(a.get("title")), summary=esc(a.get("summary")), prefix="../", content=content),
            encoding="utf-8")

    listing = '<h1>読みもの</h1>\n<p class="meta">プリントの基本から、AIやデザインの考え方まで。</p>\n' + journal_cards(arts, prefix="../")
    (DIST / "journal" / "index.html").write_text(
        PAGE.format(title="読みもの", summary="CUTPRESSの読みもの一覧", prefix="../", content=listing), encoding="utf-8")

    print(f"built: dist/ ({TODAY}) articles={len(arts)}")


if __name__ == "__main__":
    build()
