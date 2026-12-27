#!/usr/bin/env python3
"""CUTPRESS サイトを組み立てるスクリプト。

使い方:  python3 build.py
  template/index.html   … トップページのひな形
  template/layout.html  … トップ以外のページの共通の枠（ヘッダー・フッター）
  content/pages/*.html  … 各ページの本文（先頭に title / description）
  content/journal/*.md  … 読みもの（1記事1ファイル）
  data/events.json      … 音楽イベントの日程（毎日自動更新）
  data/wear.json        … Printstar・glimmer（TOMS）のウェア一覧（詳細ページを自動で作る）
  data/pricing.json     … SUZURI・Printify の料金と納期の目安（毎日自動更新）
  → dist/ に公開用ファイル一式ができます。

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
BUILD_ID = datetime.now(JST).strftime("%Y%m%d%H%M%S")  # 古いファイルを読み込まないための目印
GRAY = "#55524B"
LINE = "#D9D5CA"


def esc(s):
    return html.escape(str(s or ""), quote=True)


def front_matter(text):
    meta, body = {}, text
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", text, re.S)
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = m.group(2)
    return meta, body


# ---------- Markdown（読みもの用の最小限） ----------
def inline(s, prefix=""):
    s = esc(s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)

    def link(m):
        text, url = m.group(1), m.group(2)
        if not re.match(r"^(https?:|mailto:|#|/)", url):
            url = prefix + url
        if url.startswith("http"):
            return f'<a href="{url}" target="_blank" rel="noopener">{text}</a>'
        return f'<a href="{url}">{text}</a>'

    return re.sub(r"\[(.+?)\]\(([^)\s]+)\)", link, s)


def _src(url, prefix):
    """画像の場所。ファイル名だけなら assets/img/ の中とみなす"""
    if re.match(r"^(https?:|/)", url):
        return url
    return prefix + ("assets/img/" + url if "/" not in url else url)


def embed_html(kind, arg, prefix):
    """[[youtube:ID]] [[game:slug]] [[affiliate:名前|URL|説明|画像]] [[gallery]]"""
    parts = [x.strip() for x in arg.split("|")]
    if kind == "youtube":
        vid = re.sub(r"^.*(?:v=|youtu\.be/|shorts/)", "", parts[0]).split("&")[0]
        return (f'<figure class="embed"><div class="embed-16x9"><iframe src="https://www.youtube-nocookie.com/embed/{esc(vid)}" '
                f'title="YouTube" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>'
                + (f'<figcaption>{inline(parts[1], prefix)}</figcaption>' if len(parts) > 1 else "") + '</figure>')
    if kind == "game":
        g = next((x for x in _load("games.json") if x["slug"] == parts[0]), None)
        if not g:
            return ""
        return (f'<a class="game-card" href="{prefix}games/{esc(g["slug"])}.html">'
                f'<img src="{prefix}games/{esc(g["slug"])}/{esc(g.get("thumb", "thumb.jpg"))}" alt="" loading="lazy">'
                f'<span><small>ブラウザで遊べるゲーム</small><strong>{esc(g["title"])}</strong><span class="muted">{esc(g.get("summary", ""))}</span>'
                f'<span class="game-play">▶ 遊ぶ</span></span></a>')
    if kind == "affiliate":
        name, url = parts[0], parts[1] if len(parts) > 1 else ""
        note = parts[2] if len(parts) > 2 else ""
        img = parts[3] if len(parts) > 3 else ""
        if not url.startswith("http"):
            return ""
        return (f'<aside class="aff"><span class="aff-pr">PR</span>'
                + (f'<img src="{esc(_src(img, prefix))}" alt="" loading="lazy">' if img else "")
                + f'<span class="aff-body"><strong>{esc(name)}</strong>'
                + (f'<span class="muted">{inline(note, prefix)}</span>' if note else "")
                + f'<a class="btn btn-primary btn-sm" href="{esc(url)}" target="_blank" rel="sponsored noopener">詳しく見る</a></span></aside>')
    if kind == "gallery":
        n = int(parts[0]) if parts[0].isdigit() else 6
        items = []
        for a in sorted(_load("art.json"), key=lambda a: a["no"], reverse=True)[:n]:
            items.append(f'<a href="{prefix}gallery.html"><img src="{prefix}assets/img/{esc(a["image"])}" alt="{esc(a["title"])}" loading="lazy"></a>')
        return f'<div class="post-strip">{"".join(items)}</div>'
    return ""


def md_to_html(md, prefix=""):
    out, para, items, quote = [], [], [], []

    def flush():
        if para:
            out.append(f"<p>{inline(' '.join(para), prefix)}</p>")
            para.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{inline(i, prefix)}</li>" for i in items) + "</ul>")
            items.clear()
        if quote:
            out.append(f"<blockquote><p>{inline(' '.join(quote), prefix)}</p></blockquote>")
            quote.clear()

    raw = None
    for line in md.splitlines():
        t = line.strip()
        if raw is not None:  # [[ad]] 〜 [[/ad]] の間は、ASPの広告コードをそのまま貼る
            if t == "[[/ad]]":
                out.append('<aside class="aff aff-raw"><span class="aff-pr">PR</span><div>' + "\n".join(raw) + "</div></aside>")
                raw = None
            else:
                raw.append(line)
            continue
        if t == "[[ad]]":
            flush(); raw = []
            continue
        m_img = re.match(r"^!\[(.*?)\]\(([^)\s]+)\)$", t)
        m_emb = re.match(r"^\[\[(youtube|game|affiliate|gallery)(?::(.*))?\]\]$", t)
        if not t:
            flush()
        elif m_img:
            flush()
            alt = m_img.group(1)
            out.append(f'<figure><img src="{esc(_src(m_img.group(2), prefix))}" alt="{esc(alt)}" loading="lazy">'
                       + (f"<figcaption>{inline(alt, prefix)}</figcaption>" if alt else "") + "</figure>")
        elif m_emb:
            flush(); out.append(embed_html(m_emb.group(1), m_emb.group(2) or "", prefix))
        elif t == "---":
            flush(); out.append("<hr>")
        elif t.startswith("> "):
            if para or items:
                flush()
            quote.append(t[2:])
        elif t.startswith("### "):
            flush(); out.append(f"<h3>{inline(t[4:], prefix)}</h3>")
        elif t.startswith("## "):
            flush(); out.append(f"<h2>{inline(t[3:], prefix)}</h2>")
        elif t.startswith("- "):
            if para:
                out.append(f"<p>{inline(' '.join(para), prefix)}</p>"); para.clear()
            items.append(t[2:])
        else:
            if items or quote:
                flush()
            para.append(t)
    flush()
    return "\n".join(out)


# ---------- 共通の枠 ----------
LAYOUT = (ROOT / "template" / "layout.html").read_text(encoding="utf-8")


def page(title, desc, body, prefix=""):
    return (LAYOUT.replace("{{TITLE}}", esc(title)).replace("{{DESC}}", esc(desc))
            .replace("{{BODY}}", body).replace("{{UPDATED}}", f"{TODAY:%Y.%m.%d} 更新")
            .replace("{{P}}", prefix).replace("{{V}}", BUILD_ID))


# ---------- 読みもの ----------
def load_articles():
    arts = []
    for p in sorted((ROOT / "content" / "journal").glob("*.md")):
        meta, body = front_matter(p.read_text(encoding="utf-8"))
        if meta.get("draft", "").lower() == "true":
            continue
        meta["slug"], meta["body"] = p.stem, body.strip()
        meta["pr"] = meta.get("pr", "").lower() == "true" or "[[affiliate:" in body or "[[ad]]" in body
        arts.append(meta)
    arts.sort(key=lambda a: (a.get("date", ""), a["slug"]), reverse=True)
    return arts


def article_href(a, prefix=""):
    url = a.get("url")
    if url:
        return url if url.startswith("http") else prefix + url
    return f"{prefix}journal/{a['slug']}.html"


BLOG_CATS = ["Tシャツ", "音楽", "アート", "ゲーム", "プリント", "AI", "ウェア"]


def reading_min(a):
    n = len(re.sub(r"\s|[#>*\-\[\]()!|]", "", a.get("body", "")))
    return max(1, round(n / 500))


def journal_cards(arts, prefix="", filt=False):
    cards = []
    for a in arts:
        date = a.get("date", "").replace("-", ".")
        pr = '<span class="chip-pr">PR</span>' if a.get("pr") else ""
        cards.append(
            f'<a class="post-card" data-kind="{esc(a.get("category", ""))}" href="{esc(article_href(a, prefix))}">'
            f'<span class="post-thumb"><img src="{_src("assets/img/" + (a.get("image") or "note-print.jpg"), prefix) if not (a.get("image") or "").startswith(("http", "/")) else esc(a["image"])}" alt="" loading="lazy"></span>'
            f'<span class="post-meta"><span class="chip">{esc(a.get("category"))}</span>{pr}{esc(date)}</span>'
            f'<span class="post-title">{esc(a.get("title"))}</span>'
            f'<span class="post-sum">{esc(a.get("summary"))}</span></a>')
    return f'<div class="post-grid">{"".join(cards)}</div>'


def blog_index_html(arts, prefix=""):
    if not arts:
        return ""
    f = arts[0]
    img = f.get("image") or "note-print.jpg"
    feat = (f'<a class="post-feature" href="{esc(article_href(f, prefix))}">'
            f'<img src="{esc(img if img.startswith(("http", "/")) else prefix + "assets/img/" + img)}" alt="">'
            f'<span class="post-feature-body"><span class="post-meta"><span class="chip">{esc(f.get("category"))}</span>最新　{esc(f.get("date", "").replace("-", "."))}</span>'
            f'<span class="post-title">{esc(f.get("title"))}</span><span class="post-sum">{esc(f.get("summary"))}</span>'
            f'<span class="post-more">読む →</span></span></a>')
    cats = [c for c in BLOG_CATS if any(a.get("category") == c for a in arts)]
    others = sorted({a.get("category", "") for a in arts} - set(cats) - {""})
    btns = '<button type="button" data-value="all" aria-pressed="true">すべて</button>' + "".join(
        f'<button type="button" data-value="{esc(c)}" aria-pressed="false">{esc(c)}</button>' for c in cats + others)
    return (feat + f'<div class="filters" data-filters=".post-grid .post-card" role="group" aria-label="カテゴリで絞り込む">{btns}</div>'
            + journal_cards(arts[1:], prefix))


def games_html(prefix="", kind="game"):
    gs = [g for g in _load("games.json") if g.get("kind", "game") == kind]
    if not gs:
        return '<p class="muted">準備中です。</p>'
    cards = "".join(
        f'<a class="post-card" href="{prefix}games/{esc(g["slug"])}.html"><span class="post-thumb">'
        f'<img src="{prefix}games/{esc(g["slug"])}/{esc(g.get("thumb", "thumb.jpg"))}" alt="" loading="lazy"></span>'
        f'<span class="post-meta"><span class="chip">{esc(g.get("genre", "ゲーム"))}</span>{esc(g.get("date", "").replace("-", "."))}</span>'
        f'<span class="post-title">{esc(g["title"])}</span><span class="post-sum">{esc(g.get("summary", ""))}</span></a>' for g in gs)
    return f'<div class="post-grid">{cards}</div>'


def game_page(g):
    slug = esc(g["slug"])
    video = g.get("kind") == "video"
    back = ("../animations.html#theater", "ショート動画") if video else ("../games.html", "ゲーム")
    body = (f'<section class="page-hero"><div class="wrap"><p class="eyebrow"><a href="{back[0]}">{back[1]}</a>　/　{esc(g.get("genre", ""))}</p>'
            f'<h1>{esc(g["title"])}</h1><p class="lead">{esc(g.get("summary", ""))}</p></div></section>'
            f'<section class="section"><div class="wrap">'
            f'<div class="game-frame{" game-frame-tall" if video else ""}"><iframe id="game" src="{slug}/index.html" title="{esc(g["title"])}" allow="fullscreen; autoplay; gamepad"></iframe></div>'
            f'<div class="actions"><a class="btn btn-primary" href="{slug}/index.html" target="_blank" rel="noopener">{"全画面で見る" if video else "全画面で遊ぶ"}</a>'
            f'<a href="{back[0]}">{"ほかの動画" if video else "ほかのゲーム"}</a></div>'
            + (f'<div class="prose">{md_to_html(g["about"], "../")}</div>' if g.get("about") else "")
            + ('<p class="muted small">Duststudio が AI（Claude）と一緒に作った、ブラウザで見られるショート動画です。音が出ます。</p>' if video else
               '<p class="muted small">Duststudio が AI（Claude）と一緒に作った、ブラウザで遊べるゲームです。スマホでも遊べます。音が出るものがあります。</p>')
            + '</div></section>')
    return page(g["title"], g.get("summary", ""), body, prefix="../")


# ---------- シェーダー ----------
def shaders_list():
    return sorted([d for d in _load("shaders.json") if (ROOT / "assets" / "img" / d["thumb"]).exists()],
                  key=lambda d: d["no"], reverse=True)


def shader_tile(d, prefix=""):
    return (f'<a class="g-tile sh-tile" data-kind="シェーダー" href="{prefix}shaders/{d["no"]:03d}.html">'
            f'<img src="{prefix}assets/img/{esc(d["thumb"])}" alt="{esc(d["title"])}（GLSLシェーダー）" loading="lazy">'
            f'<span class="g-type">シェーダー</span><span class="g-cap">{esc(d["title"])}</span></a>')


def shaders_html():
    sh = shaders_list()
    if not sh:
        return '<p class="muted">シェーダーは毎日1つずつ増えていきます。</p>'
    top = sh[0]
    feat = (f'<div class="sh-feature"><div class="sh-stage"><canvas class="sh-live" data-src="assets/shaders/{esc(top["file"])}"></canvas>'
            f'<img class="sh-fallback" src="assets/img/{esc(top["thumb"])}" alt=""></div>'
            f'<div class="sh-meta"><p class="eyebrow">最新　No.{top["no"]:03d}　{esc(top.get("kind", ""))}</p>'
            f'<h2>{esc(top["title"])}</h2><p class="muted">{esc(top.get("note", ""))}</p>'
            f'<a class="btn btn-primary" href="shaders/{top["no"]:03d}.html">コードを見る・全画面</a></div></div>')
    kinds = []
    for d in sh:
        if d.get("kind") and d["kind"] not in kinds:
            kinds.append(d["kind"])
    tiles = "".join(f'<a class="g-tile" data-kind="{esc(d.get("kind", ""))}" href="shaders/{d["no"]:03d}.html">'
                    f'<img src="assets/img/{esc(d["thumb"])}" alt="{esc(d["title"])}" loading="lazy">'
                    f'<span class="g-type">No.{d["no"]:03d}</span><span class="g-cap">{esc(d["title"])}</span></a>' for d in sh)
    flt = ('<div class="filters" data-filters="#sh-grid .g-tile" role="group" aria-label="種類で絞り込む">'
           f'<button type="button" data-value="all" aria-pressed="true">すべて <span class="muted">{len(sh)}</span></button>'
           + "".join(f'<button type="button" data-value="{esc(k)}" aria-pressed="false">{esc(k)}</button>' for k in kinds) + '</div>')
    return feat + flt + f'<div class="gallery" id="sh-grid">{tiles}</div>'


def shader_page(d, nxt=None, prv=None):
    code = (ROOT / "assets" / "shaders" / d["file"]).read_text(encoding="utf-8")
    nav = "".join(x for x in (
        f'<a href="{prv["no"]:03d}.html">← No.{prv["no"]:03d} {esc(prv["title"])}</a>' if prv else "",
        f'<a href="{nxt["no"]:03d}.html">No.{nxt["no"]:03d} {esc(nxt["title"])} →</a>' if nxt else ""))
    body = (f'<section class="page-hero"><div class="wrap"><p class="eyebrow"><a href="../shaders.html">シェーダー</a>　/　No.{d["no"]:03d}　{esc(d.get("kind", ""))}</p>'
            f'<h1>{esc(d["title"])}</h1><p class="lead">{esc(d.get("note", ""))}</p></div></section>'
            f'<section class="section"><div class="wrap">'
            f'<div class="sh-stage sh-big"><canvas class="sh-live" data-src="../assets/shaders/{esc(d["file"])}"></canvas>'
            f'<img class="sh-fallback" src="../assets/img/{esc(d["thumb"])}" alt=""></div>'
            '<p class="muted small">画面をドラッグすると動きが変わるものもあります（iMouse）。</p>'
            '<div class="actions"><button class="btn btn-primary" type="button" data-copy="#sh-code">コードをコピー</button>'
            '<a class="btn btn-line" href="https://www.shadertoy.com/new" target="_blank" rel="noopener">Shadertoy で開く</a></div>'
            '<p class="small muted">Shadertoy では「New」のコードを全部消して、コピーしたコードを貼り付け、▶（Compile）を押すとそのまま動きます。</p>'
            f'<pre class="sh-code"><code id="sh-code">{esc(code)}</code></pre>'
            f'<nav class="sh-nav">{nav}</nav></div></section>'
            '<link rel="stylesheet" href="../assets/gallery.css"><script src="../assets/shader-player.js"></script><script src="../assets/shaders.js"></script>')
    return page(f'{d["title"]}（シェーダー No.{d["no"]:03d}）', d.get("note", ""), body, prefix="../")


# ---------- イベント ----------
EVENTS_DATA = json.loads((ROOT / "data" / "events.json").read_text(encoding="utf-8"))


def upcoming_events():
    ups = []
    for e in EVENTS_DATA.get("events", []):
        try:
            d = datetime.strptime(e["date"], "%Y-%m-%d").date()
        except (KeyError, ValueError):
            continue
        if d >= TODAY:
            ups.append((d, e))
    ups.sort(key=lambda x: x[0])
    return ups


def events_html(limit=4):
    ups = upcoming_events()
    if limit:
        ups = ups[:limit]
    src = esc(EVENTS_DATA.get("source", "https://fourthfloor.jp/2nd/"))
    if not ups:
        return (f'<p style="margin: 0; padding: 24px 0; border-top: 1px solid {LINE}; border-bottom: 1px solid {LINE}; color: {GRAY}">'
                f'近日の予定は <a href="{src}">fourth floor II の公式サイト</a> でご確認ください。</p>')
    rows = []
    for d, e in ups:
        sub = "　".join(x for x in [e.get("genre"), e.get("time"), e.get("price")] if x)
        rows.append(
            f'<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 28px; padding: 24px 0; border-bottom: 1px solid {LINE}">\n'
            f'<span style="flex: 0 0 96px; font-size: 17px; font-weight: 700">{d.month}月{d.day}日</span>\n'
            f'<span style="flex: 1 1 280px; min-width: 0"><span style="display: block; font-weight: 700">{esc(e.get("title"))}</span>'
            f'<span style="display: block; font-size: 14px; color: {GRAY}">{esc(sub)}</span></span>\n'
            f'<a href="{esc(e.get("url") or src)}" style="flex: 0 0 auto; font-size: 14px">公式サイトで見る</a>\n</div>'
        )
    return f'<div style="border-top: 1px solid {LINE}">\n' + "\n".join(rows) + "\n</div>"


# ---------- ウェア ----------
WEAR = json.loads((ROOT / "data" / "wear.json").read_text(encoding="utf-8"))


SPECS = json.loads((ROOT / "data" / "wear_specs.json").read_text(encoding="utf-8")) if (ROOT / "data" / "wear_specs.json").exists() else {}
COLOR_HEX = json.loads((ROOT / "data" / "color_hex.json").read_text(encoding="utf-8")) if (ROOT / "data" / "color_hex.json").exists() else {}

INK = "#171819"
ACC = "#B4472A"


def _arrow(x1, y1, x2, y2, label, lx, ly):
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{ACC}" stroke-width="2" marker-start="url(#a)" marker-end="url(#a)"/>'
            f'<text x="{lx}" y="{ly}" font-size="15" fill="{ACC}" font-weight="700" text-anchor="middle">{label}</text>')


def measure_svg(w):
    """種類ごとの「どこを測るか」の図。"""
    kind = w.get("kind")
    head = ('<svg viewBox="0 0 360 300" role="img" aria-label="採寸の位置" style="width:100%;max-width:360px;height:auto">'
            f'<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">'
            f'<path d="M0,0 L10,5 L0,10 z" fill="{ACC}"/></marker></defs>')
    st = f'fill="#FFFFFF" stroke="{INK}" stroke-width="2" stroke-linejoin="round"'
    if kind == "パンツ":
        body = (f'<path d="M120,40 L240,40 L252,270 L196,270 L180,120 L164,270 L108,270 Z" {st}/>'
                + _arrow(90, 40, 90, 270, "総丈", 62, 160) + _arrow(120, 28, 240, 28, "ウエスト", 180, 20)
                + _arrow(270, 120, 270, 270, "股下", 302, 200))
    elif kind == "バッグ":
        body = (f'<path d="M90,110 L270,110 L270,270 L90,270 Z" {st}/>'
                f'<path d="M130,110 C130,40 170,40 170,110 M190,110 C190,40 230,40 230,110" fill="none" stroke="{INK}" stroke-width="2"/>'
                + _arrow(90, 288, 270, 288, "幅", 180, 284 - 16) + _arrow(290, 110, 290, 270, "高さ", 322, 195))
    elif kind in ("長袖", "スウェット", "パーカー") or "長袖" in w.get("name", ""):
        body = (f'<path d="M140,40 Q180,62 220,40 L270,58 L330,230 L300,240 L255,120 L255,270 L105,270 L105,120 L60,240 L30,230 L90,58 Z" {st}/>'
                + _arrow(180, 52, 180, 270, "身丈", 207, 110) + _arrow(105, 210, 255, 210, "身幅", 140, 202)
                + _arrow(90, 50, 270, 50, "肩幅", 180, 28) + _arrow(272, 64, 326, 222, "袖丈", 326, 140))
    elif kind == "ノースリーブ":
        body = (f'<path d="M140,40 Q180,70 220,40 L245,48 Q250,110 270,120 L270,270 L90,270 L90,120 Q110,110 115,48 Z" {st}/>'
                + _arrow(180, 60, 180, 270, "身丈", 207, 120) + _arrow(90, 210, 270, 210, "身幅", 140, 202))
    elif kind == "ベスト":
        body = (f'<path d="M135,40 L165,40 L180,150 L195,40 L225,40 L240,52 Q245,110 265,120 L265,270 L95,270 L95,120 Q115,110 120,52 Z" {st}/>'
                + _arrow(80, 45, 80, 270, "着丈", 52, 160) + _arrow(95, 200, 265, 200, "身幅", 180, 192))
    else:
        body = (f'<path d="M140,40 Q180,62 220,40 L280,62 L320,130 L280,150 L262,118 L262,270 L98,270 L98,118 L80,150 L40,130 L80,62 Z" {st}/>'
                + _arrow(180, 52, 180, 270, "身丈", 207, 110) + _arrow(98, 210, 262, 210, "身幅", 140, 202)
                + _arrow(80, 50, 280, 50, "肩幅", 180, 28) + _arrow(282, 66, 318, 128, "袖丈", 322, 88))
    return head + body + "</svg>"


def size_section(w):
    s = SPECS.get(w["code"])
    if not s:
        return ('<section class="section"><div class="wrap"><h2>サイズ</h2>'
                f'<p>展開サイズ：{esc(w.get("sizes", ""))}</p>'
                '<p class="note">サイズごとの寸法は、メーカーのカタログで確認してください。気になるときは、ご相談のときにお伝えします。</p>'
                '</div></section>')
    sizes = s["sizes"]
    head = "".join(f"<th>{esc(z)}</th>" for z in sizes)
    rows = "".join(f'<tr><th scope="row">{esc(k)}</th>' + "".join(f"<td>{esc(v)}</td>" for v in vals) + "</tr>"
                   for k, vals in s["table"].items())
    return ('<section class="section"><div class="wrap"><h2>サイズ</h2>'
            '<div class="size-wrap"><div class="size-fig">' + measure_svg(w) +
            '<p class="muted small">平らに置いて測った寸法です（単位：cm）。手持ちの服を同じように測って比べると、サイズを選びやすくなります。</p></div>'
            '<div class="table-scroll"><table class="size-table"><thead><tr><th>サイズ</th>' + head + '</tr></thead><tbody>' + rows +
            '</tbody></table></div></div>'
            '<p class="note">寸法には数センチの誤差があります。最新の寸法はメーカーのカタログで確認してください。<a href="guide-sizes.html">サイズの選び方</a></p>'
            '</div></section>')


def color_section(w):
    s = SPECS.get(w["code"])
    if not s:
        return ""
    chips = "".join(
        f'<li><span class="wchip" style="background:{COLOR_HEX.get(name, "#CCCCCC")}"></span>'
        f'<span class="wname">{esc(name)}</span><span class="wnum">{esc(num)}</span></li>'
        for num, name in s["colors"])
    return ('<section class="section"><div class="wrap"><h2>ボディの色見本　<span class="muted" style="font-size:16px;font-weight:400">全'
            + str(len(s["colors"])) + '色</span></h2><ul class="wear-swatches">' + chips + '</ul>'
            '<p class="note">画面の色は目安です。実物の色はメーカーのカラー見本で確認してください。番号はメーカーのカラー番号です。'
            'シートの色は<a href="colors.html">123プレミアム色見本</a>から選べます。</p></div></section>')


def press_fit(w):
    """素材から、カッティング圧着との相性を書く。"""
    m = w.get("material", "")
    if "T/C" in m:
        return "○", "ポリエステル混の生地です。温度と時間を生地に合わせて圧着します。"
    if "ナイロン" in m or w.get("kind") == "ベスト":
        return "△", "熱に弱い素材です。対応できるシートと条件を確認してからお受けします。まずはご相談ください。"
    if m.startswith("ポリエステル"):
        return "○", "ポリエステルのドライ素材です。低い温度で貼れるシートを使い、生地の色がシートに移らないか確かめてから作ります。濃い色の生地はご相談ください。"
    if "キャンバス" in m or w.get("kind") == "バッグ":
        return "◎", "平らで張りのある布地なので、シートがきれいに乗ります。"
    if w.get("kind") in ("スウェット", "パーカー", "パンツ"):
        return "○", "裏毛の厚みがあるので、しっかり圧着できます。ファスナーや縫い目にかかる位置は避けます。"
    return "◎", "綿の平らな生地で、カッティング圧着の定番です。"


def colors_text(w):
    if w["code"] in SPECS:
        return f"全{len(SPECS[w['code']]['colors'])}色（下の色見本を見てください）"
    names = "、".join(w.get("colors", []))
    n = w.get("color_count")
    if names and n and n > len(w.get("colors", [])):
        return f"{names} ほか（全{n}色）"
    if names:
        return names
    return f"全{n}色" if n else "メーカーカタログで確認"


def wear_page(w):
    code = w["code"]
    img = w.get("image") or "step-body.jpg"
    colors = colors_text(w)
    fit, fit_note = press_fit(w)
    body = f"""
<section class="page-hero"><div class="wrap hero-split">
<div>
<p class="eyebrow"><a href="wear.html">ウェア一覧</a>　/　{esc(w.get('brand', 'Printstar'))} {esc(code)}</p>
<h1>{esc(w['name'])}</h1>
<p class="lead">{esc(w['copy'])}</p>
<p class="wear-price">ウェア代 <b>{jyen(body_price(w))}〜</b>（税込・目安）　＋　プリント代 <a href="catalog.html#prices">1枚 {jyen(min(min(r) for r in print_prices()))}〜</a></p>
<div class="actions"><a class="btn btn-primary" href="contact.html?wear={esc(code)}">このウェアで相談する</a><a href="estimate.html?wear={esc(code)}">このウェアで見積もる</a><a href="studio.html?wear={esc(code)}">合成スタジオで重ねてみる</a></div>
</div>
<img src="assets/img/{esc(img)}" alt="{esc(w.get('alt', ''))}">
</div></section>
<section class="section"><div class="wrap">
<h2>仕様</h2>
<table class="spec">
<tr><th>ブランド</th><td>{esc(w.get('brand', 'Printstar'))}（TOMS）</td></tr>
<tr><th>メーカー品番</th><td>{esc(code)}</td></tr>
<tr><th>種類</th><td>{esc(w['kind'])}</td></tr>
<tr><th>生地の厚さ</th><td>{esc(w['oz'])}</td></tr>
<tr><th>サイズ</th><td>{esc(w['sizes'])}</td></tr>
<tr><th>素材</th><td>{esc(w['material'])}</td></tr>
<tr><th>色</th><td>{esc(colors)}</td></tr>
<tr><th>カッティング圧着</th><td><strong>{fit}</strong>　{esc(fit_note)}</td></tr>
</table>
<p class="note">写真はAIで作ったイメージです。カラー、サイズ、取り扱い状況は <a href="{esc(w.get('source', 'https://tomsj.com/products/printstar/'))}">メーカーの公式カタログ</a> で確認してください。</p>
</div></section>
{color_section(w)}{size_section(w)}
<section class="section"><div class="wrap">
<h2>次にできること</h2>
<div class="rows">
<a class="row" href="colors.html"><span class="row-main"><strong>シートの色を選ぶ</strong><span class="muted">123プレミアムの31色から選べます。</span></span></a>
<a class="row" href="guide-sizes.html"><span class="row-main"><strong>サイズの考え方を知る</strong><span class="muted">オンスとサイズ選びの基本。</span></span></a>
<a class="row" href="contact.html?wear={esc(code)}"><span class="row-main"><strong>制作を相談する</strong><span class="muted">枚数と用途だけで相談文が作れます。</span></span></a>
</div>
</div></section>"""
    return page(f"{w['name']}（{w.get('brand', 'Printstar')} {code}）", w["copy"], body)


def wear_list_html():
    PL = _price_list()
    cards = []
    for w in WEAR:
        img = w.get("image") or "step-body.jpg"
        brand = w.get("brand", "Printstar")
        chips = [w.get("oz", "")]
        if w.get("color_count"):
            chips.append(f'{w["color_count"]}色')
        cards.append(
            f'<a class="wear-row wear-card" data-kind="{esc(w["kind"])} {esc(brand)}" href="wear-{esc(w["code"].lower())}.html">'
            f'<span class="wc-img"><img src="assets/img/{esc(img)}" alt="{esc(w["name"])}" loading="lazy">'
            f'<span class="wc-tag">{esc(w["tag"])}</span></span>'
            f'<span class="wc-body"><span class="wc-code">{esc(brand)}　{esc(w["code"])}</span>'
            f'<span class="wc-name">{esc(w["name"])}</span>'
            f'<span class="wc-copy">{esc(w["copy"])}</span>'
            f'<span class="wc-chips">{"".join(f"<i>{esc(c)}</i>" for c in chips if c)}<i>{esc(w["kind"])}</i></span>'
            f'<span class="wc-price">ウェア代 <b>{jyen(body_price(w, PL))}</b>〜</span></span></a>')
    return '<div class="wear-grid">\n' + "\n".join(cards) + "\n</div>"


def wear_options():
    return "\n".join(f'<option value="{esc(w["code"])}">{esc(w["code"])} / {esc(w["name"])}</option>' for w in WEAR)


# ---------- 組み立て ----------
def load_pricing():
    f = ROOT / "data" / "pricing.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}


def yen(v):
    return f"¥{v:,}" if isinstance(v, (int, float)) else "確認中"


def days_text(a, b, extra=None):
    if a is None and b is None:
        return "確認中"
    if extra:
        return f"{a}〜{b}日＋{extra}" if a != b else f"{a}日＋{extra}"
    return f"{a}〜{b}日" if b is not None and a != b else f"{a if a is not None else b}日"


def pricing_html():
    pr = load_pricing()
    blocks = []
    for key in ("suzuri", "printify"):
        s = pr.get(key)
        if not s or not s.get("items"):
            name = "SUZURI" if key == "suzuri" else "Printify"
            blocks.append(f'<div class="price-svc"><h3>{name}</h3><p class="muted">準備中です。'
                          '取り扱う商品が決まりしだい、ここに目安を載せます。</p></div>')
            continue
        cats = sorted({i.get("category") or "その他" for i in s["items"]})
        slug = f"price-{key}"
        filt = (f'<div class="filters" data-filters=".{slug}" role="group" aria-label="種類で絞り込む">'
                '<button type="button" data-value="all" aria-pressed="true">すべて</button>'
                + "".join(f'<button type="button" data-value="{esc(c)}" aria-pressed="false">{esc(c)}</button>' for c in cats)
                + '</div>') if len(cats) > 1 else ""
        rows = []
        for i in s["items"]:
            if key == "suzuri":
                d = days_text(s.get("days_min"), s.get("days_max"))
            else:
                prod = days_text(s.get("prod_days_min"), s.get("prod_days_max"))
                ship = days_text(s.get("intl_days_min"), s.get("intl_days_max"))
                d = f"製作 {prod}＋国際配送 {ship}（営業日）"
            rows.append(f'<tr class="{slug}" data-kind="{esc(i.get("category") or "その他")}">'
                        f'<td>{esc(i.get("name"))}</td><td>{esc(i.get("category") or "")}</td>'
                        f'<td class="num">{yen(i.get("price_yen"))}</td><td>{esc(d)}</td></tr>')
        note = (f'<p class="muted small">ドル建ての原価は 1ドル＝{s.get("usd_jpy")}円（{esc(s.get("usd_jpy_source",""))}）で換算。'
                '日本までの送料（1点目）を含みます。アメリカなど海外の工場で作って届くため、日数は長めです。</p>') if key == "printify" else (
                f'<p class="muted small">送料は1回のご注文につき {yen(s.get("shipping_yen"))} です。日数は、注文から発送まで数営業日〜9営業日、発送から1〜3日でお届けの目安です。</p>'
                if s.get("shipping_yen") is not None else "")
        blocks.append(
            f'<div class="price-svc"><h3>{esc(s["name"])}</h3>'
            f'<p class="muted">{esc(s.get("method",""))}　・　{esc(s.get("updated",""))} 時点</p>{filt}'
            '<div class="table-scroll"><table class="price-table"><thead><tr><th>商品</th><th>種類</th>'
            '<th class="num">目安価格（税込）</th><th>届くまで</th></tr></thead><tbody>'
            + "".join(rows) + f'</tbody></table></div>{note}</div>')
    return "\n".join(blocks)


def _load(name):
    f = ROOT / "data" / name
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else []


DESIGN_MOODS = ["幾何", "シュール", "実験"]


def design_feature(d, heading="h2"):
    return (f'<article class="feature"><a class="feature-media" href="assets/img/{esc(d["image"])}" data-lb>'
            f'<img src="assets/img/{esc(d["image"])}" alt="{esc(d["title"])}のデザイン案（AI生成）"></a>'
            f'<div class="feature-body"><p class="design-meta"><span class="badge-ai">AIで生成中</span>最新　No.{d["no"]:03d}　{esc(d["date"].replace("-", "."))}</p>'
            f'<{heading}>{esc(d["title"])}</{heading}><p class="muted">{esc(d["note"])}</p>'
            f'<dl class="feature-spec"><dt>シート</dt><dd>{esc(d["sheet"])}</dd><dt>ボディ</dt><dd>{esc(d["body"])}</dd>'
            f'<dt>カット</dt><dd>{esc(d["cut"])}</dd><dt>雰囲気</dt><dd>{esc(d["mood"])}</dd></dl>'
            f'<a class="btn btn-primary" href="contact.html?design={d["no"]:03d}">このデザインで相談する</a></div></article>')


def designs_html(limit=0):
    ds = sorted([d for d in _load("designs.json") if not d.get("archived")], key=lambda d: d["no"], reverse=True)
    if not ds:
        return ""
    if limit:  # トップページ：最新1点を大きく、ほかは小さな画像だけ
        thumbs = "".join(f'<a href="designs.html#d{d["no"]:03d}"><img src="assets/img/{esc(d["image"])}" alt="{esc(d["title"])}" loading="lazy"></a>'
                         for d in ds[1:limit + 1])
        return design_feature(ds[0], "h3") + (f'<div class="thumb-strip">{thumbs}</div>' if thumbs else "")
    tiles = []
    for d in ds[1:]:
        tiles.append(
            f'<a class="g-tile design-card" id="d{d["no"]:03d}" data-kind="{esc(d["mood"])}" href="assets/img/{esc(d["image"])}" data-lb '
            f'data-title="No.{d["no"]:03d}　{esc(d["title"])}" data-note="{esc(d["note"])}" data-link="contact.html?design={d["no"]:03d}" data-link-text="このデザインで相談する">'
            f'<img src="assets/img/{esc(d["image"])}" alt="{esc(d["title"])}のデザイン案（AI生成）" loading="lazy">'
            f'<span class="g-cap">No.{d["no"]:03d}　{esc(d["title"])}</span></a>')
    return (design_feature(ds[0]) + f'<h2 class="gallery-title">これまでのデザイン案 <span class="muted small">{len(ds) - 1}点</span></h2>'
            '<div class="filters" data-filters=".design-card" role="group" aria-label="雰囲気で絞り込む">'
            '<button type="button" data-value="all" aria-pressed="true">すべて</button>'
            + "".join(f'<button type="button" data-value="{m}" aria-pressed="false">{m}</button>' for m in DESIGN_MOODS) + '</div>'
            f'<div class="gallery">{"".join(tiles)}</div>')


def anim_feature(a, heading="h2"):
    return (f'<article class="feature"><div class="feature-media"><video src="assets/anim/{esc(a["video"])}" poster="assets/anim/{esc(a["poster"])}" '
            f'autoplay muted loop playsinline preload="metadata" aria-label="{esc(a["title"])}"></video></div>'
            f'<div class="feature-body"><p class="design-meta"><span class="badge-ai">Remotionで制作</span>最新　No.{a["no"]:03d}　{esc(a["date"].replace("-", "."))}</p>'
            f'<{heading}>{esc(a["title"])}</{heading}><p class="muted">{esc(a["note"])}</p>'
            f'<a href="animations.html">アニメーションをすべて見る</a></div></article>')


def anims_html(limit=0):
    al = sorted([a for a in _load("animations.json") if (ROOT / "assets" / "anim" / a["video"]).exists()],
                key=lambda a: a["no"], reverse=True)
    if not al:
        return '<p class="muted">最初のアニメーションを準備中です。</p>'
    if limit:
        return anim_feature(al[0], "h3")
    tiles = "".join(
        f'<a class="g-tile" href="assets/anim/{esc(a["video"])}" data-lb data-video data-title="No.{a["no"]:03d}　{esc(a["title"])}" data-note="{esc(a["note"])}">'
        f'<video src="assets/anim/{esc(a["video"])}" poster="assets/anim/{esc(a["poster"])}" muted loop playsinline preload="none"></video>'
        f'<span class="g-cap">No.{a["no"]:03d}　{esc(a["title"])}</span></a>' for a in al[1:])
    return (anim_feature(al[0]).replace('<a href="animations.html">アニメーションをすべて見る</a>', '')
            + f'<h2 class="gallery-title">これまでのアニメーション <span class="muted small">{len(al) - 1}本</span></h2>'
            + f'<div class="gallery">{tiles}</div>')


SCHEDULE = [  # (名前, 曜日 None=毎日 / 6=日曜, 時, 分, ページ, 説明)
    ("イベント日程", None, 5, 47, "events.html", "fourth floor II の公式日程から書き写します"),
    ("料金の目安", None, 6, 13, "pricing.html", "SUZURI・Printify の価格を読み直します"),
    ("LINEスタンプ", None, 6, 43, "duststudio.html#line", "新しいスタンプを一覧に足します"),
    ("シェーダー", None, 10, 37, "shaders.html", "新しいシェーダー（GLSL）を1つ書いて足します"),
    ("新着（YouTube・BOOTH・Gumroad・本）", None, 6, 53, "duststudio.html#new", "全チャンネルの新しい動画と、新しく出した商品・本を集めます（夕方18:53にもう一度）"),
    ("トップのバナー", None, 7, 7, "index.html", "新しいバナーを1枚足します"),
    ("Tシャツ案", None, 7, 37, "designs.html", "カッティング向けのデザイン案を1つ足します"),
    ("アニメーション", None, 8, 23, "animations.html", "Remotion で作った動画を1本足します"),
    ("AIアート", None, 9, 53, "gallery.html", "AIアートを1枚足します"),
    ("ブログ", 6, 20, 13, "journal/index.html", "毎週日曜に下書きを作り、確認してから公開します"),
]


def next_run(day, h, m, now):
    t = now.replace(hour=h, minute=m, second=0, microsecond=0)
    while t <= now or (day is not None and t.weekday() != day):
        t += timedelta(days=1)
    return t


def updates_html():
    """お知らせページ：更新の予定と、自動更新の記録"""
    now = datetime.now(JST)
    wd = "月火水木金土日"
    rows = []
    for name, day, h, m, href, note in SCHEDULE:
        nx = next_run(day, h, m, now)
        when = ("毎週日曜" if day == 6 else "毎日") + f" {h}:{m:02d}"
        rows.append(f'<a class="row sched" href="{href}" data-day="{"" if day is None else day}" data-h="{h}" data-m="{m}">'
                    f'<span class="row-key">{when}</span><span class="row-main"><strong>{name}</strong><span class="muted">{note}</span></span>'
                    f'<span class="row-side">次回 <b class="next">{nx.month}/{nx.day}（{wd[nx.weekday()]}）{h}:{m:02d}</b></span></a>')
    # 自動更新の記録（日付ごと）
    log = {}
    def add(d, text):
        log.setdefault(d, []).append(text)
    for d in [x for x in _load("designs.json") if not x.get("archived")]:
        add(d["date"], f'Tシャツ案 No.{d["no"]:03d}「{esc(d["title"])}」')
    for a in _load("animations.json"):
        if (ROOT / "assets" / "anim" / a["video"]).exists():
            add(a["date"], f'アニメーション No.{a["no"]:03d}「{esc(a["title"])}」')
    for a in _load("art.json"):
        if (ROOT / "assets" / "img" / a["image"]).exists():
            add(a["date"], f'AIアート No.{a["no"]:03d}「{esc(a["title"])}」')
    bn = [b for b in _load("banners.json") if (ROOT / "assets" / "img" / b["image"]).exists()]
    for d in sorted({b["date"] for b in bn}):
        n = sum(1 for b in bn if b["date"] == d)
        add(d, f"トップのバナーを{n}枚追加")
    for a in load_articles():
        if a.get("date") and not a.get("url"):
            add(a["date"], f'ブログ「{esc(a.get("title", ""))}」')
    md = _media()
    for key, label in (("youtube", "動画"), ("booth", "BOOTH"), ("gumroad", "Gumroad"), ("kindle", "本")):
        for x in md.get(key, []):
            d = x.get("date") or x.get("seen")
            if d:
                add(d, f'{label}「{esc(x.get("title", ""))}」')
    days = sorted(log, reverse=True)[:14]
    items = []
    for d in days:
        es = log[d]
        shown = "、".join(es[:6]) + (f" ほか{len(es) - 6}件" if len(es) > 6 else "")
        items.append(f'<div class="row"><span class="row-key">{d.replace("-", ".")}</span>'
                     f'<span class="row-main"><strong>{len(es)}件を追加</strong><span class="muted">{shown}</span></span></div>')
    return ('<h2>次の更新</h2><p class="muted">サイトの一部は、決まった時間に自動で更新しています（日本時間）。</p>'
            f'<div class="rows">{"".join(rows)}</div>'
            '<h2 style="margin-top:56px">自動更新の記録</h2><p class="muted">直近14日分です。作品はすべて <a href="gallery.html">ギャラリー</a> で見られます。</p>'
            f'<div class="rows">{"".join(items)}</div>')


def _price_list():
    return json.loads((ROOT / "data" / "price_list.json").read_text(encoding="utf-8"))


def jyen(n):
    return f"{int(n):,}円"


def _r10(x, step=10):
    return int(-(-x // step) * step)


def body_cost(w, PL=None):
    PL = PL or _price_list()
    return PL["body_cost_by_code"].get(w["code"]) or PL["body_cost_by_kind"].get(w["kind"], 1000)


def body_price(w, PL=None):
    """ウェア代 ＝ 仕入れ値 ×（1＋上乗せ）＋ 手配料 を10円単位で切り上げ"""
    PL = PL or _price_list()
    r = PL["body_rule"]
    return _r10(body_cost(w, PL) * (1 + r["markup"]) + r["handling"], r.get("round", 10))


def print_prices(PL=None):
    """料金表のプリント代。原価の (1+min_print_margin) 倍を下回らないように引き上げる"""
    PL = PL or _price_list()
    C = json.loads((ROOT / "data" / "estimate_config.json").read_text(encoding="utf-8"))
    out = []
    for i, z in enumerate(PL["sizes"]):
        cz = C["print_sizes"][i]
        floor = _r10((cz["sheet"] + cz["labor"]) * (1 + PL.get("min_print_margin", 0.5)))
        out.append([max(p, floor) for p in z["prices"]])
    return out


def print_price_html():
    """カッティング圧着のプリント代（目安）の表"""
    PL = _price_list()
    head = "".join(f"<th>{esc(t['label'])}</th>" for t in PL["tiers"])
    PP = print_prices(PL)
    rows = "".join(
        f"<tr><th><b>{esc(z['label'])}</b><small>{esc(z['area'])}<br>{esc(z['use'])}</small></th>"
        + "".join(f"<td>{jyen(p)}</td>" for p in PP[i]) + "</tr>" for i, z in enumerate(PL["sizes"]))
    ask = "".join(f"<li>{esc(a)}</li>" for a in PL["ask"])
    ship = "、".join(("それ以上はお見積もり" if x.get("ask") else f"{x['max']}枚まで {jyen(x['yen'])}") for x in PL["shipping"])
    return (f'<div class="table-wrap"><table class="price-table"><caption>プリント代（1色・1か所・1枚あたり・税込の目安）</caption>'
            f'<thead><tr><th>大きさ</th>{head}</tr></thead><tbody>{rows}</tbody></table></div>'
            f'<ul class="price-notes"><li>同じデザインをまとめて作るほど、1枚あたりが安くなります。</li>'
            f'<li>2色目からは、1色ごとに上の金額の{int(PL["extra_color_rate"] * 100)}%を足します。</li>'
            f'<li>ラメ・ホログラム・蓄光などの特殊シートは、プリント代が{int(PL["special_rate"] * 100)}%増しになります。</li>'
            f'<li>ウェア代は別です（カタログをご覧ください）。XXL以上は1枚 {jyen(PL["big_size_add"])} 増しです。</li>'
            f'<li>送料：{ship}。</li><li>{esc(PL["days"])}。</li></ul>'
            f'<div class="ask-box"><p><span class="ask-tag">ASK</span>次のものはデザインを見てからお見積もりします。</p><ul>{ask}</ul></div>')


def catalog_html():
    """ウェアカタログ（ウェア代つき）"""
    PL = _price_list()
    W = json.loads((ROOT / "data" / "wear.json").read_text(encoding="utf-8"))
    order = ["半袖", "長袖", "ノースリーブ", "ポロ", "スウェット", "パーカー", "パンツ", "ベスト", "バッグ"]
    by = {}
    for w in W:
        by.setdefault(w["kind"], []).append(w)
    out = []
    for k in order + sorted(set(by) - set(order)):
        if k not in by:
            continue
        cards = []
        for w in by[k]:
            cards.append(
                f'<a class="cat-item" href="wear-{esc(w["code"].lower())}.html">'
                f'<img src="assets/img/{esc(w["image"])}" alt="{esc(w["name"])}" loading="lazy">'
                f'<span class="cat-code">{esc(w["brand"])}　{esc(w["code"])}</span>'
                f'<span class="cat-name">{esc(w["name"])}</span>'
                f'<span class="cat-meta">{esc(w.get("sizes", ""))}　{w.get("color_count") or ""}{"色" if w.get("color_count") else ""}</span>'
                f'<span class="cat-price">ウェア代 {jyen(body_price(w, PL))}〜</span></a>')
        out.append(f'<section class="cat-group"><h2>{esc(k)}</h2><div class="cat-grid">{"".join(cards)}</div></section>')
    return "".join(out)


def dust_shop_html():
    """Duststudio の販売先。URLが入っているものだけ出す（data/owner_links.json）"""
    f = ROOT / "data" / "owner_links.json"
    L = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    rows = []
    if L.get("booth"):
        rows.append(f'<a class="row" href="{esc(L["booth"])}" target="_blank" rel="noopener"><span class="row-key">BOOTH</span>'
                    '<span class="row-main"><strong>Duststudio の BOOTH ショップ</strong><span class="muted">Webアプリやデジタル商品を、買い切りで販売しています。</span></span>'
                    '<span class="row-side">duststudio.booth.pm</span></a>')
    if L.get("kindle"):
        rows.append(f'<a class="row" href="{esc(L["kindle"])}" target="_blank" rel="noopener"><span class="row-key">Kindle</span>'
                    '<span class="row-main"><strong>Big Cleaning Trucks（ぬり絵の本）</strong><span class="muted">Dust Studio の名前で Amazon で販売しているぬり絵の本です。</span></span>'
                    '<span class="row-side">Amazon</span></a>')
    if L.get("bet_lab"):
        rows.append(f'<a class="row" href="{esc(L["bet_lab"])}" target="_blank" rel="noopener"><span class="row-key">YouTube</span>'
                    '<span class="row-main"><strong>ベット法検証ラボ</strong><span class="muted">いろいろなベット法（賭け方）を、データとシミュレーションで検証するチャンネルです。</span></span>'
                    '<span class="row-side">@ベット法検証ラボ</span></a>')
    if L.get("substack"):
        rows.append(f'<a class="row" href="{esc(L["substack"])}" target="_blank" rel="noopener"><span class="row-key">Substack</span>'
                    '<span class="row-main"><strong>ダストのニュースレター</strong><span class="muted">AIで作った競馬予想の実際の結果や、CUTPRESSの今週の作品をお届けします。</span></span>'
                    '<span class="row-side">@dustai</span></a>')
    return '<div class="rows">' + "".join(rows) + '</div>' if rows else ""


def _media():
    f = ROOT / "data" / "media.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}


def _shop_cards(items, kind, local=True, n=8):
    out = []
    for x in items[:n]:
        t = x.get("thumb", "")
        src = (f"assets/img/media/{t}" if local else t) if t else ""
        img = f'<img src="{esc(src)}" alt="{esc(x["title"])}" loading="lazy">' if src else '<span class="mc-noimg">NO IMAGE</span>'
        price = x.get("price")
        if isinstance(price, int):
            price = f"¥{price:,}"
        side = " ／ ".join(v for v in (x.get("category", ""), price or "") if v)
        out.append(f'<a class="mc" href="{esc(x["url"])}" target="_blank" rel="noopener"><span class="mc-img">{img}'
                   f'<span class="mc-kind">{kind}</span></span><span class="mc-t">{esc(x["title"])}</span>'
                   + (f'<span class="mc-s">{esc(side)}</span>' if side else "") + '</a>')
    return '<div class="mc-grid">' + "".join(out) + '</div>'


def media_youtube_html(n=12):
    vs = _media().get("youtube", [])
    if not vs:
        return '<p class="muted small">新着動画は毎朝6:53に自動で集めます。</p>'
    chans = []
    for v in vs:
        if v["channel"] not in chans:
            chans.append(v["channel"])
    chips = ('<div class="filters" data-filters="#yt .mc" role="group" aria-label="チャンネルで絞り込む">'
             '<button type="button" data-value="all" aria-pressed="true">すべて</button>' + "".join(
        f'<button type="button" data-value="{esc(c)}" aria-pressed="false">{esc(c)}</button>' for c in chans) + '</div>')
    cards = []
    for v in vs[:40]:
        cards.append(f'<a class="mc yt" data-kind="{esc(v["channel"])}" href="{esc(v["url"])}" target="_blank" rel="noopener">'
                     f'<span class="mc-img wide"><img src="{esc(v["thumb"])}" alt="{esc(v["title"])}" loading="lazy">'
                     f'<span class="mc-kind">{"Shorts" if v.get("short") else "YouTube"}{"　NEW" if v.get("date", "") >= (TODAY - timedelta(days=7)).isoformat() else ""}</span></span>'
                     f'<span class="mc-t">{esc(v["title"])}</span><span class="mc-s">{esc(v["channel"])}　{v["date"].replace("-", ".")}</span></a>')
    more = (f'<button type="button" class="btn more-btn" data-more="#yt">もっと見る（全{len(cards)}本）</button>' if len(cards) > 8 else "")
    return chips + '<div class="mc-grid yt-grid limit" id="yt">' + "".join(cards) + '</div>' + more


def media_new_html():
    md = _media()
    parts = []
    if md.get("booth"):
        parts.append('<h3>BOOTH の新作</h3>' + _shop_cards(md["booth"], "BOOTH"))
    L = _load("owner_links.json") if (ROOT / "data" / "owner_links.json").exists() else {}
    if md.get("kindle"):
        parts.append('<h3>Kindle・Amazon の本（絵本・ぬり絵）</h3>' + _shop_cards(md["kindle"], "本", local=False))
    elif L.get("kindle"):
        parts.append('<h3>Kindle・Amazon の本（絵本・ぬり絵）</h3>'
                     f'<div class="rows"><a class="row" href="{esc(L["kindle"])}" target="_blank" rel="noopener">'
                     '<span class="row-key">Amazon</span><span class="row-main"><strong>Dust Studio の本の一覧</strong>'
                     '<span class="muted">ぬり絵の本「Big Cleaning Trucks」など。Amazon で見る</span></span></a></div>')
    if md.get("updated"):
        parts.append(f'<p class="muted small">最終更新 {esc(md["updated"])}（毎日 6:53 と 18:53 に自動更新）</p>')
    return "".join(parts)


def python_music_html():
    tracks = [
        ("DEEP RELAY", "124 BPM", "Deep Techno / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/46243095-5209-4004-8273-16354ffa396c.mp3"),
        ("GHOST SOCKET", "126 BPM", "Minimal Techno / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/f0f62578-7051-4199-a1d1-6f4ce5e7386b.mp3"),
        ("DUB MATRIX", "122 BPM", "Dub Techno / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/6ee5fbef-8ff7-45a7-ad0f-9ca4f498d4e7.mp3"),
        ("MOTION INDEX", "128 BPM", "Tech House / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/fd43aed5-71ed-4395-880a-a699fd7d5c51.mp3"),
        ("SUBLEVEL", "130 BPM", "Underground Techno / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/ae38c356-92d5-4bd9-9ed9-eeac5f2c6bc8.mp3"),
        ("AFTER HOURS", "125 BPM", "Deep Minimal / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/d17c1a41-44c3-4aca-bb3d-8e018eb7914e.mp3"),
        ("PHASE LOCK", "136 BPM", "Electro Techno / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/d3915d1c-c077-48b1-bc1b-8bd47d29533d.mp3"),
        ("CHROME RITUAL", "142 BPM", "Industrial Techno / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/5a04c71e-391c-4b78-8518-79dce252742f.mp3"),
        ("BODY SIGNAL", "150 BPM", "Hardgroove / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/fca57eb5-96bf-4295-b345-7bac51b45b0f.mp3"),
        ("FRACTAL ROOM", "134 BPM", "Electronica / IDM / UNDERGROUND SESSIONS VOL.01", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/e715217a-b931-4331-9d8e-790e3981e4cc.mp3"),
        ("NULL VECTOR", "128 BPM", "Dark Electro / IDM / 3:05", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/8051e142-e291-4846-ac32-a73dcaa2a50b.mp3"),
        ("SUBTERRANEAN SIGNAL", "Python", "Underground electronic music", "https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/9b54bb29-db38-42ad-a382-e9ea82e9adc5.mp3"),
    ]
    rows = []
    for title, bpm, note, url in tracks:
        rows.append(f'<div class="row strudel-track"><span class="row-key">{esc(bpm)}</span><span class="row-main"><strong>{esc(title)}</strong><span class="muted">{esc(note)}</span></span><div class="st-player"><audio controls preload="none" src="{esc(url)}"></audio></div></div>')
    return '<h3 id="python-music">Pythonで作った曲</h3><p class="muted">デジタル音声合成によるオリジナル作品。全12曲マスタリング版（約−10 LUFS）。UNDERGROUND SESSIONS VOL.01（10曲）の <a href="https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/7a865d6a-6943-466a-9d2e-e51f006a2a02.py" target="_blank" rel="noopener">Python制作コード</a> を公開。</p><div class="rows">' + "".join(rows) + '</div>'


def strudel_html():
    """Strudel で作った曲（data/strudel.json）。URLがあるものだけ出す"""
    tr = _load("strudel.json")
    if not tr:
        return ""
    import base64 as _b64, urllib.parse as _up
    for t in tr:  # コードをリポジトリに置いた曲は、その場で Strudel のリンクを作る（長くても切れない）
        cf = ROOT / "data" / t.get("code", "_none_")
        if t.get("code") and cf.exists():
            t["url"] = "https://strudel.cc/#" + _up.quote(_b64.b64encode(cf.read_text(encoding="utf-8").encode()).decode(), safe="")
    def row(t):
        inner = (f'<span class="row-key">{esc(t.get("bpm", ""))}</span><span class="row-main"><strong>{esc(t["title"])}</strong>'
                 f'<span class="muted">{esc(t.get("note", ""))}</span></span>')
        if t.get("audio") and (ROOT / "assets" / "audio" / t["audio"]).exists():
            link = (f'<a class="play-btn" href="{esc(t["url"])}" target="_blank" rel="noopener">Strudel でコードを見る</a>' if t.get("url") else "")
            return (f'<div class="row strudel-track">{inner}<div class="st-player">'
                    f'<audio controls preload="none" src="assets/audio/{esc(t["audio"])}"></audio>{link}</div></div>')
        if t.get("url"):
            return (f'<a class="row strudel-row" href="{esc(t["url"])}" target="_blank" rel="noopener">{inner}'
                    '<span class="row-side"><span class="play-btn">▶ 聴く</span></span></a>')
        return f'<div class="row">{inner}<span class="row-side">まもなく公開</span></div>'
    rows = "".join(row(t) for t in sorted(tr, key=lambda t: t.get("date", ""), reverse=True))
    return python_music_html() + "<h3 id=\"session-extra\">SESSION EXTRA — ABLETON LIVE 11 DRUM SAMPLES</h3><p class=\"muted\">shyko-ne / Ableton Live 11 Suite × Python</p><div class=\"rows\"><div class=\"row strudel-track\"><span class=\"row-key\">132 BPM</span><span class=\"row-main\"><strong>WAREHOUSE PRESSURE</strong><span class=\"muted\">Minimal / Hypnotic Techno</span></span><div class=\"st-player\"><audio controls preload=\"none\" src=\"https://d2ol7oe51mr4n9.cloudfront.net/user_2yCQzeyfU7SUjIQUaUNY3TRLUYB/7459116f-e0f8-409d-beed-04f2afb8e2a5.mp3\"></audio></div></div></div>" + ('<h3 id="strudel">Strudel アーカイブ</h3><p class="muted">ブラウザで動く音楽ツール Strudel で、コードを書いて作った曲です。'
            '▶ を押すと、このページでそのまま聴けます。「Strudel でコードを見る」を押すと、曲のコードを Strudel で開けます。</p>'
            f'<div class="rows">{rows}</div>')


def media_gumroad_html():
    md, L = _media(), json.loads((ROOT / "data" / "owner_links.json").read_text(encoding="utf-8"))
    url = L.get("gumroad", "")
    head = ('<h3 id="gumroad">Gumroad の音素材・プリセット</h3>'
            '<p class="muted">Shyko-ne の制作から生まれた、テクノ・IDM 向けのループやワンショット、ベースのプリセットなどを Gumroad で販売しています。</p>')
    if md.get("gumroad"):
        def tidy(x):
            x = dict(x)
            name, _, rest = x.get("title", "").partition(" — ")
            x["title"] = name.strip() or x.get("title", "")
            pr = str(x.get("price") or "")
            m = re.match(r"USD\s*([\d.]+)", pr)
            pr = (f"${float(m.group(1)):g}" if m else pr)
            rest = rest.strip()
            if len(rest) > 40:
                rest = rest[:39] + "…"
            x["category"] = rest
            x["price"] = pr
            return x
        return head + _shop_cards([tidy(x) for x in md["gumroad"]], "Gumroad", n=12) + (f'<p><a class="btn" href="{esc(url)}" target="_blank" rel="noopener">Gumroad のショップを見る</a></p>' if url else "")
    if url:
        return head + f'<div class="rows"><a class="row" href="{esc(url)}" target="_blank" rel="noopener"><span class="row-key">Gumroad</span><span class="row-main"><strong>Shyko-ne の Gumroad ショップ</strong><span class="muted">ループ・ワンショット・プリセット</span></span><span class="row-side">Gumroad</span></a></div>'
    return ""


def gallery_html():
    """デザイン案・アニメーション・AIアートをまとめたギャラリー"""
    ds = sorted([d for d in _load("designs.json") if not d.get("archived")], key=lambda d: d["no"], reverse=True)
    al = sorted([a for a in _load("animations.json") if (ROOT / "assets" / "anim" / a["video"]).exists()],
                key=lambda a: a["no"], reverse=True)
    ar = sorted([a for a in _load("art.json") if (ROOT / "assets" / "img" / a["image"]).exists()],
                key=lambda a: a["no"], reverse=True)
    items = []
    for d in ds:
        items.append((d["date"], 0, d["no"],
            f'<a class="g-tile" data-kind="Tシャツ案" href="assets/img/{esc(d["image"])}" data-lb '
            f'data-title="Tシャツ案 No.{d["no"]:03d}　{esc(d["title"])}" data-note="{esc(d["note"])}" '
            f'data-link="contact.html?design={d["no"]:03d}" data-link-text="このデザインで相談する">'
            f'<img src="assets/img/{esc(d["image"])}" alt="{esc(d["title"])}（AI生成のTシャツ案）" loading="lazy">'
            f'<span class="g-type">Tシャツ案</span><span class="g-cap">{esc(d["title"])}</span></a>'))
    for a in al:
        items.append((a["date"], 1, a["no"],
            f'<a class="g-tile" data-kind="アニメーション" href="assets/anim/{esc(a["video"])}" data-lb data-video '
            f'data-title="アニメーション No.{a["no"]:03d}　{esc(a["title"])}" data-note="{esc(a["note"])}">'
            f'<video src="assets/anim/{esc(a["video"])}" poster="assets/anim/{esc(a["poster"])}" muted loop playsinline preload="none"></video>'
            f'<span class="g-type">動画</span><span class="g-cap">{esc(a["title"])}</span></a>'))
    for a in ar:
        items.append((a["date"], 2, a["no"],
            f'<a class="g-tile" data-kind="AIアート" href="assets/img/{esc(a["image"])}" data-lb '
            f'data-title="AIアート No.{a["no"]:03d}　{esc(a["title"])}" data-note="{esc(a["note"])}">'
            f'<img src="assets/img/{esc(a["image"])}" alt="{esc(a["title"])}（AIアート）" loading="lazy">'
            f'<span class="g-type">AIアート</span><span class="g-cap">{esc(a["title"])}</span></a>'))
    sh = shaders_list()
    for d in sh:
        items.append((d["date"], 3, d["no"], shader_tile(d)))
    items.sort(key=lambda t: (t[0], t[2], -t[1]), reverse=True)
    counts = {"Tシャツ案": len(ds), "アニメーション": len(al), "AIアート": len(ar), "シェーダー": len(sh)}
    btns = f'<button type="button" data-value="all" aria-pressed="true">すべて <span class="muted">{len(items)}</span></button>' + "".join(
        f'<button type="button" data-value="{k}" aria-pressed="false">{k} <span class="muted">{v}</span></button>' for k, v in counts.items())
    return (f'<div class="filters" data-filters=".gallery-all .g-tile" role="group" aria-label="種類で絞り込む">{btns}</div>'
            f'<div class="gallery gallery-all">{"".join(t[3] for t in items)}</div>')


def library_items():
    """ライブラリに並べる作品。各データから自動で作るので、作品を足せばここにも増える。
    slot は組み合わせの枠（shape=形 / style=画風 / motion=動き・模様）"""
    out = []

    def add(key, kind, slot, d, style, img, **kw):
        out.append(dict({"id": f"{key}-{d['no']:03d}", "kind": kind, "slot": slot, "no": d["no"], "date": d.get("date", ""),
                         "title": d["title"], "note": d.get("note", ""), "style": style, "img": img}, **kw))

    for d in _load("designs.json"):
        if not d.get("archived") and (ROOT / "assets" / "img" / d["image"]).exists():
            add("tee", "Tシャツ案", "shape", d, d.get("mood", ""), "assets/img/" + d["image"],
                spec=[["シート", d.get("sheet", "")], ["ボディ", d.get("body", "")], ["切りやすさ", d.get("cut", "")]],
                tags=[x for x in (d.get("sheet"), d.get("body")) if x],
                link=f"contact?design={d['no']:03d}", linkText="このデザインで相談する")
    for d in _load("art.json"):
        if (ROOT / "assets" / "img" / d["image"]).exists():
            add("art", "AIアート", "style", d, d.get("series", ""), "assets/img/" + d["image"], tags=[])
    for d in _load("animations.json"):
        if (ROOT / "assets" / "anim" / d["video"]).exists():
            add("anim", "アニメーション", "motion", d, "", "assets/anim/" + d["poster"],
                video="assets/anim/" + d["video"], tags=["動画"])
    for d in shaders_list():
        add("shader", "シェーダー", "motion", d, d.get("kind", ""), "assets/img/" + d["thumb"], tags=["GLSL"],
            link=f"shaders/{d['no']:03d}", linkText="動かす・コードを見る")
    out.sort(key=lambda x: (x["date"], x["no"]), reverse=True)
    return out


def library_html():
    items = library_items()
    data = json.dumps(items, ensure_ascii=False).replace("<", "\\u003c")
    links = "".join(f'<li><a href="{esc(x["img"])}">{esc(x["kind"])}　{esc(x["title"])}</a></li>' for x in items)
    return (f'<div id="library"></div><noscript><ul>{links}</ul></noscript>'
            f'<script type="application/json" id="library-data">{data}</script>'
            f'<link rel="stylesheet" href="assets/library.css?v={BUILD_ID}">'
            f'<script src="assets/library.js?v={BUILD_ID}" defer></script>')


def line_html():
    f = ROOT / "data" / "line_stickers.json"
    sets = json.loads(f.read_text(encoding="utf-8")).get("sets", []) if f.exists() else []
    if not sets:
        return ('<div class="rows"><div class="row"><span class="row-key">発売中</span><span class="row-main">'
                '<strong>しごとネコの敬語と確認40</strong><span class="muted">仕事のやりとりで使える、ネコの敬語スタンプ。'
                'LINE STOREで「Duststudio」と検索してください。</span></span></div></div>')
    out = []
    for s in sets:
        stickers = "".join(f'<li><img src="assets/img/{esc(p)}" alt="" loading="lazy"></li>' for p in s.get("stickers", []))
        out.append(
            f'<article class="line-set">'
            f'<a class="line-img" href="{esc(s["line_url"])}" target="_blank" rel="noopener">'
            f'<img class="line-main" src="assets/img/{esc(s["main"])}" alt="{esc(s["title"])}" loading="lazy"></a>'
            f'<h3>{esc(s["title"])}</h3><p class="line-desc">{esc(s.get("description", ""))}</p>'
            f'<a class="btn btn-primary line-buy" href="{esc(s["line_url"])}" target="_blank" rel="noopener">LINEで買う</a>'
            f'<div class="line-sub"><a href="{esc(s["store_url"])}" target="_blank" rel="noopener">STOREで見る</a>'
            + (f'<details class="line-all"><summary>全部見る（{len(s.get("stickers", []))}）</summary>'
               f'<ul class="line-grid">{stickers}</ul></details>' if stickers else "")
            + '</div>'
            f'<figure class="line-qr"><img src="assets/img/{esc(s["qr"])}" alt="{esc(s["title"])}のQRコード" loading="lazy">'
            f'<figcaption>スマホで読むとLINEで開きます</figcaption></figure>'
            '</article>')
    return '<div class="line-sets">' + "".join(out) + '</div>'


# ---------- 音楽ショップ（data/shop.json） ----------
def shop_data():
    f = ROOT / "data" / "shop.json"
    d = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    if d.get("open") and not d.get("tracks"):
        raise ValueError("shop.json: open ですが曲がありません")
    seen = set()
    for t in d.get("tracks", []):
        if not re.fullmatch(r"[a-z0-9-]+", t["slug"]) or t["slug"] == "all" or t["slug"] in seen:
            raise ValueError(f"shop.json: slug が使えないか重複しています: {t['slug']}")
        if not isinstance(t.get("price_yen"), int) or t["price_yen"] < 50:
            raise ValueError(f"shop.json: 価格は50円以上の整数にしてください: {t['slug']}")
        for sub, ext in (("cover", "png"), ("preview", "mp3")):
            if not (ROOT / "assets" / "shop" / sub / f"{t['slug']}.{ext}").exists():
                raise ValueError(f"shop.json: {sub} がありません: {t['slug']}")
        seen.add(t["slug"])
    return d


def shop_meta(t):
    return " ／ ".join(str(v) for v in (t.get("genre"), f"{t['bpm']} BPM" if t.get("bpm") else "", t.get("key"),
                                        f"{t['seconds'] // 60}:{t['seconds'] % 60:02d}" if t.get("seconds") else "") if v)


def shop_card(t, p="", heading="h3", link=True):
    name = f'<a href="{p}shop/{t["slug"]}.html">{esc(t["title"])}</a>' if link else esc(t["title"])
    return (f'<article class="sh-card" data-kind="{esc(t.get("genre", ""))}" data-slug="{t["slug"]}">'
            f'<button type="button" class="sh-play" data-src="{p}assets/shop/preview/{t["slug"]}.mp3" aria-pressed="false" aria-label="{esc(t["title"])} を試聴">'
            f'<img src="{p}assets/shop/cover/{t["slug"]}.png" alt="" width="600" height="600" loading="lazy"><span class="sh-ico" aria-hidden="true"></span><span class="sh-bar"></span></button>'
            f'<{heading} class="sh-t">{name}</{heading}><p class="sh-m">{esc(t["artist"])}<br>{esc(shop_meta(t))}</p>'
            f'<button type="button" class="sh-add" data-add="{t["slug"]}" data-title="{esc(t["title"])}" data-price="{t["price_yen"]}" aria-pressed="false">'
            f'<b>{jyen(t["price_yen"])}</b><span>カートに入れる</span></button></article>')


def shop_cart_html(d, p=""):
    return (f'<div class="sh-cart" id="sh-cart" hidden><div class="wrap"><p id="sh-sum" role="status"></p>'
            f'<button type="button" class="sh-clear" id="sh-clear">空にする</button><button type="button" class="btn btn-primary" id="sh-buy">支払いへ進む</button>'
            f'</div><p class="wrap" id="sh-err" role="alert"></p></div><script src="{p}assets/shop/shop.js?v={BUILD_ID}" defer></script>')


def shop_html(d):
    ts = d["tracks"]
    kinds = list(dict.fromkeys(t.get("genre", "") for t in ts if t.get("genre")))
    btns = ('<div class="filters" data-filters=".sh-card" role="group" aria-label="ジャンルで絞り込む"><button type="button" data-value="all" aria-pressed="true">すべて</button>'
            + "".join(f'<button type="button" data-value="{esc(k)}" aria-pressed="false">{esc(k)}</button>' for k in kinds) + '</div>') if len(kinds) > 1 else ""
    b = d.get("bundle")
    bundle = (f'<div class="sh-bundle"><div><h2>{esc(b["title"])}</h2><p>全{len(ts)}曲。1曲ずつ買うと{jyen(sum(t["price_yen"] for t in ts))}。</p></div>'
              f'<button type="button" class="sh-add" data-add="all" data-title="{esc(b["title"])}" data-price="{b["price_yen"]}" aria-pressed="false">'
              f'<b>{jyen(b["price_yen"])}</b><span>カートに入れる</span></button></div>') if b else ""
    return bundle + btns + '<div class="sh-grid">' + "".join(shop_card(t) for t in ts) + '</div>' + shop_cart_html(d)


def shop_pages(d):
    out = DIST / "shop"
    out.mkdir()
    for t in d["tracks"]:
        more = [x for x in d["tracks"] if x is not t and x.get("genre") == t.get("genre")][:4]
        body = ('<link rel="stylesheet" href="../assets/shop/shop.css?v=' + BUILD_ID + '"><section class="section sh"><div class="wrap">'
                '<p class="eyebrow"><a href="../shop.html">ショップ</a></p><div class="sh-one">' + shop_card(t, "../", "h1", False)
                + (f'<p class="lead">{esc(t["note"])}</p>' if t.get("note") else "") + '</div>'
                + ('<h2>近い曲</h2><div class="sh-grid">' + "".join(shop_card(x, "../") for x in more) + '</div>' if more else "")
                + shop_cart_html(d, "../") + '</div></section>')
        h = page(f'{t["title"]} — {t["artist"]}', f'{shop_meta(t)}。試聴とダウンロード購入。', body, prefix="../")
        h = h.replace("https://cutpress.net/assets/brand/og.jpg", f'{SITE}/assets/shop/cover/{t["slug"]}.png')
        (out / f'{t["slug"]}.html').write_text(h, encoding="utf-8")


def fill_tokens(text, arts):
    def ev(m):
        n = m.group(1)
        return events_html(int(n) if n else 0)
    text = re.sub(r"<!--EVENTS(?::(\d+))?-->", ev, text)
    text = text.replace("<!--JOURNAL_ALL-->", journal_cards(arts))
    text = text.replace("<!--WEAR_LIST-->", wear_list_html())
    text = text.replace("<!--WEAR_OPTIONS-->", wear_options())
    text = text.replace("<!--DESIGNS-->", designs_html())
    if "<!--PRINT_PRICES-->" in text:
        text = text.replace("<!--PRINT_PRICES-->", print_price_html())
    if "<!--CATALOG-->" in text:
        text = text.replace("<!--CATALOG-->", catalog_html())
    if "<!--CAT_" in text:
        cj = json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))
        cover = cj.get("cover") if (ROOT / "assets" / "img" / (cj.get("cover") or "x")).exists() else "banner-002.jpg"
        arch = "".join(f'<li><a href="{esc(a["pdf"])}" download>{esc(a["label"])}版</a></li>' for a in cj.get("archive", []))
        text = (text.replace("<!--CAT_LABEL-->", esc(cj["label"])).replace("<!--CAT_EN-->", esc(cj["en"]))
                .replace("<!--CAT_PERIOD-->", esc(cj["period"])).replace("<!--CAT_PDF-->", esc(cj["pdf"]))
                .replace("<!--CAT_COVER-->", "assets/img/" + esc(cover))
                .replace("<!--CAT_ARCHIVE-->", f'<div class="no-print"><h3>これまでのカタログ</h3><ul>{arch}</ul></div>' if arch else ""))
    if "<!--UPDATES-->" in text:
        text = text.replace("<!--UPDATES-->", updates_html())
    if "<!--DUST_SHOP-->" in text:
        text = text.replace("<!--DUST_SHOP-->", dust_shop_html())
    if "<!--GAMES-->" in text:
        text = text.replace("<!--GAMES-->", games_html())
    if "<!--THEATER-->" in text:
        text = text.replace("<!--THEATER-->", games_html(kind="video"))
    if "<!--GALLERY-->" in text:
        text = text.replace("<!--GALLERY-->", gallery_html())
    if "<!--LIBRARY-->" in text:
        text = text.replace("<!--LIBRARY-->", library_html())
    if "<!--ANIMS-->" in text:
        text = text.replace("<!--ANIMS-->", anims_html())
    for tok, fn in (("<!--MEDIA_YT-->", media_youtube_html), ("<!--MEDIA_NEW-->", media_new_html), ("<!--MEDIA_GUMROAD-->", media_gumroad_html), ("<!--STRUDEL-->", strudel_html)):
        if tok in text:
            text = text.replace(tok, fn())
    if "<!--SHADERS-->" in text:
        text = text.replace("<!--SHADERS-->", shaders_html())
    if "<!--LINE_STICKERS-->" in text:
        text = text.replace("<!--LINE_STICKERS-->", line_html())
    if "<!--PRICING-->" in text:
        text = text.replace("<!--PRICING-->", pricing_html())
    if "<!--SHOP-->" in text:
        text = text.replace("<!--SHOP-->", shop_html(shop_data())).replace("{{V}}", BUILD_ID)
    text = text.replace("<!--EVENTS_UPDATED-->", esc(EVENTS_DATA.get("updated", "")))
    return text


SITE = "https://cutpress.net"


def pretty(rel):
    """ファイルの場所 → 公開URLの道（.html を付けない。index.html はフォルダの道）"""
    if rel == "index.html":
        return ""
    if rel.endswith("/index.html"):
        return rel[: -len("index.html")]
    return rel[:-5] if rel.endswith(".html") else rel


_HREF = re.compile(r'(href|action)="(?!https?:|//|#|mailto:|tel:|data:|javascript:)([^"#?]*?)\.html((?:[#?][^"]*)?)"')


def _fix_links(html):
    def rep(m):
        path = m.group(2)
        if path == "index" or path.endswith("/index"):
            path = path[:-5] or "./"
        return f'{m.group(1)}="{path}{m.group(3)}"'
    return _HREF.sub(rep, html)


def seo_files():
    """各ページに正式なURL（canonical）を入れ、sitemap.xml と robots.txt を作る。
    Cloudflare は /xxx.html を /xxx へ転送するので、URL は .html なしにそろえる（Google の「リダイレクトあり」「正規ページ違い」対策）"""
    urls = []
    files = list(DIST.glob("*.html")) + list((DIST / "journal").glob("*.html")) + list((DIST / "shaders").glob("*.html")) + list((DIST / "shop").glob("*.html"))
    for f in sorted(files):
        rel = f.relative_to(DIST).as_posix()
        html = f.read_text(encoding="utf-8")
        html = _fix_links(html)
        loc = SITE + "/" + pretty(rel)
        stub = 'http-equiv="refresh"' in html or 'name="robots" content="noindex' in html
        html = re.sub(r'<link rel="canonical"[^>]*>\n?', "", html)
        html = re.sub(r'<meta property="og:url"[^>]*>\n?', "", html)
        if not stub:
            html = html.replace("</head>", f'<link rel="canonical" href="{loc}">\n<meta property="og:url" content="{loc}">\n</head>', 1)
        f.write_text(html, encoding="utf-8")
        if stub:
            continue
        pri = "1.0" if rel == "index.html" else "0.8" if "/" not in rel else "0.6"
        urls.append(f"<url><loc>{loc}</loc><lastmod>{TODAY:%Y-%m-%d}</lastmod><priority>{pri}</priority></url>")
    (DIST / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + "\n".join(urls) + "\n</urlset>\n", encoding="utf-8")
    (DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /img/\n\nSitemap: {SITE}/sitemap.xml\n", encoding="utf-8")



def substack_feed():
    """Substack に取り込む用の RSS（dist/substack.xml）。作品1点＝1記事。毎日のビルドで新しい作品が足される"""
    from email.utils import format_datetime
    U = "utm_source=substack&utm_medium=email&utm_campaign=archive"

    def link(path, frag=""):
        return f"{SITE}/{path}?{U}" + (f"#{frag}" if frag else "")

    def pub(d):
        try:
            y, m, dd = (int(x) for x in d[:10].split("-"))
            return format_datetime(datetime(y, m, dd, 12, 0, tzinfo=JST))
        except Exception:
            return format_datetime(datetime.now(JST))

    def body(img, alt, text, url, label, ai=""):
        h = f'<p><img src="{SITE}/{img}" alt="{esc(alt)}"></p>' if img else ""
        if ai:
            h += f"<p><em>{esc(ai)}</em></p>"
        return h + f"<p>{esc(text)}</p>" + f'<p><a href="{esc(url)}">{esc(label)}</a></p>'

    items = []
    for d in [x for x in _load("designs.json") if not x.get("archived")]:
        if not (ROOT / "assets" / "img" / d["image"]).exists():
            continue
        url = link("designs", f'd{d["no"]:03d}')
        spec = f'シート：{d.get("sheet", "")}　ボディ：{d.get("body", "")}　雰囲気：{d.get("mood", "")}'
        items.append((d["date"], f'design-{d["no"]:03d}', f'Tシャツ案 No.{d["no"]:03d}「{d["title"]}」', url,
                      body(f'assets/img/{d["image"]}', d["title"], d.get("note", "") + "　" + spec, url,
                           "CUTPRESS でこのデザインを見る・相談する", "このデザイン案は AI（Higgsfield）で作りました。")))
    for a in _load("animations.json"):
        if not (ROOT / "assets" / "anim" / a["video"]).exists():
            continue
        url = link("animations")
        items.append((a["date"], f'anim-{a["no"]:03d}', f'アニメーション No.{a["no"]:03d}「{a["title"]}」', url,
                      body(f'assets/anim/{a["poster"]}', a["title"], a.get("note", ""), url, "CUTPRESS で動画を見る")))
    for a in _load("art.json"):
        if not (ROOT / "assets" / "img" / a["image"]).exists():
            continue
        url = link("gallery")
        items.append((a["date"], f'art-{a["no"]:03d}', f'AIアート No.{a["no"]:03d}「{a["title"]}」', url,
                      body(f'assets/img/{a["image"]}', a["title"], a.get("note", ""), url, "CUTPRESS のギャラリーで見る",
                           "この作品は AI で作りました。")))
    for s in shaders_list():
        url = link(f'shaders/{s["no"]:03d}')
        items.append((s["date"], f'shader-{s["no"]:03d}', f'シェーダー No.{s["no"]:03d}「{s["title"]}」', url,
                      body(f'assets/img/{s["thumb"]}', s["title"], s.get("note", ""), url, "CUTPRESS で動く絵を見る")))
    for t in _load("strudel.json"):
        url = link("duststudio", "strudel")
        items.append((t.get("date", ""), f'strudel-{t.get("slug") or t["title"]}', f'曲「{t["title"]}」（Strudel）', url,
                      body("", "", f'{t.get("bpm", "")}　{t.get("note", "")}', url, "CUTPRESS で曲を聴く")))
    for a in load_articles():
        href = article_href(a)
        path = href if not href.startswith("http") else ""
        url = link(path[:-5] if path.endswith(".html") else path) if path else href
        img = a.get("image") or ""
        img = f"assets/img/{img}" if img and not img.startswith(("http", "/")) else ""
        items.append((a.get("date", ""), f'journal-{a["slug"]}', a.get("title", a["slug"]), url,
                      body(img, a.get("title", ""), a.get("summary", ""), url, "CUTPRESS のブログで続きを読む")))
    items.sort(key=lambda x: (x[0], x[1]), reverse=True)
    out = []
    for date, gid, title, url, html in items:
        out.append(f"<item><title>{esc(title)}</title><link>{esc(url)}</link>"
                   f'<guid isPermaLink="false">cutpress-{esc(gid)}</guid><pubDate>{pub(date)}</pubDate>'
                   f"<content:encoded><![CDATA[{html}]]></content:encoded></item>")
    (DIST / "substack.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">'
        f"<channel><title>CUTPRESS</title><link>{SITE}/</link><description>CUTPRESS の作品（Tシャツ案・アニメーション・AIアート・シェーダー・曲・ブログ）</description>"
        f"<language>ja</language>\n" + "\n".join(out) + "\n</channel></rss>\n", encoding="utf-8")
    return len(out)


def ticker_html(days=7, limit=24):
    """トップのバナー下に流す「更新情報」。毎日増えるデータから、最近の更新を新しい順に集める。"""
    from datetime import timedelta
    since = (TODAY - timedelta(days=days)).isoformat()
    today = TODAY.isoformat()
    items = []  # (date, 並び順, 区分, 本文, リンク)

    def add(date, order, tag, text, href):
        d = (date or "")[:10]
        if d and since <= d <= today and text:
            items.append((d, order, tag, text, href))

    def lst(name):
        try:
            v = _load(name)
        except Exception:
            return []
        return v if isinstance(v, list) else []

    for a in lst("art.json"):
        add(a.get("date"), 1, "ギャラリー", f"AIアート「{a.get('title', '')}」を追加", "/gallery")
    for d in lst("designs.json"):
        if not d.get("archived"):
            add(d.get("date"), 2, "ギャラリー", f"Tシャツ案「{d.get('title', '')}」を追加", "/designs")
    for a in lst("animations.json"):
        add(a.get("date"), 3, "ギャラリー", f"アニメーション「{a.get('title', '')}」を追加", "/animations")
    for x in lst("shaders.json"):
        add(x.get("date"), 4, "ギャラリー", f"シェーダー「{x.get('title', '')}」を追加", "/shaders")
    for b in lst("banners.json"):
        add(b.get("date"), 5, "トップ", f"今日のバナー（No.{b.get('no')}）を公開", "/")
    for m in lst("strudel.json"):
        add(m.get("date"), 6, "音楽", f"新曲「{m.get('title', '')}」を公開", "/music")
    for g in lst("games.json"):
        add(g.get("date"), 7, "Dust Studio", f"ゲーム「{g.get('title', '')}」を公開", "/games")
    try:
        media = _load("media.json")
    except Exception:
        media = {}
    for y in media.get("youtube", []) if isinstance(media, dict) else []:
        add(y.get("date"), 8, "Dust Studio", f"{y.get('channel', 'YouTube')}：{y.get('title', '')}", "/duststudio#new")
    for b in media.get("booth", []) if isinstance(media, dict) else []:
        add(b.get("date"), 9, "Dust Studio", f"BOOTHに新商品「{b.get('title', '')}」", "/duststudio#new")
    try:
        ev = _load("events.json")
        add((ev.get("updated") or "")[:10], 10, "イベント", "fourth floor II などのイベント日程を更新", "/events")
    except Exception:
        pass
    for a in load_articles():
        add(str(a.get("date", "")), 0, "ブログ", f"記事「{a.get('title', '')}」を公開", f"/journal/{a['slug']}")

    items.sort(key=lambda t: (t[0], -t[1]), reverse=True)
    items = items[:limit]
    if not items:
        return ""
    n_today = sum(1 for t in items if t[0] == today)
    head = f"今日 {n_today}件 更新" if n_today else "毎日更新中"

    def one(t):
        d, _, tag, text, href = t
        label = "今日" if d == today else f"{int(d[5:7])}/{int(d[8:10])}"
        cls = " is-ds" if tag == "Dust Studio" else ""
        text = text if len(text) <= 48 else text[:47] + "…"
        return (f'<a class="tk-item" href="{esc(href)}"><span class="tk-date">{label}</span>'
                f'<span class="tk-tag{cls}">{esc(tag)}</span>{esc(text)}</a>')

    row = "".join(one(t) for t in items)
    # 同じ並びを2回つなげて、右から左へ切れ目なく流す（2つ目は読み上げない）
    secs = max(30, len(items) * 6)
    return (f'<section class="ticker" aria-label="更新情報"><p class="tk-head"><span class="tk-dot"></span>毎日更新<b>{head}</b></p>'
            f'<div class="tk-view"><div class="tk-track" style="--tk-dur:{secs}s"><div class="tk-row">{row}</div>'
            f'<div class="tk-row" aria-hidden="true">{row.replace("<a ", "<a tabindex=\"-1\" ")}</div></div></div></section>')

def build():
    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "journal").mkdir(parents=True)
    shutil.copytree(ROOT / "assets", DIST / "assets")
    # Assemble the original full-length MP3s from binary parts.
    import hashlib
    audio_dir = DIST / "assets" / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    for name, digest in {
        "INK_CURRENT": "1c9237a13f3b2ef24ef9e4e1deac85019702776a61aaa12b3e13ec4cdf23482a",
        "AFTERPRINT": "b39b26426efa01cc79d059dd880eca1e7c03252416fcc6071a43af6bef47f767",
        "AFTERPRINT_Offset": "6a8b5f4590e6f6eebc3b5600b2b86c1bf19d58f3d20c8efc518e58f8e44624dc",
    }.items():
        parts = sorted((ROOT / "content" / "audio").glob(name + ".mp3.??"))
        data = b"".join(part.read_bytes() for part in parts)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"Incomplete audio: {name}")
        (audio_dir / (name + ".mp3")).write_bytes(data)

    for name in ("favicon.ico", "site.webmanifest"):
        src = ROOT / "assets" / "brand" / name if name == "favicon.ico" else ROOT / name
        if src.exists():
            shutil.copy(src, DIST / name)
    # 注文ページが読むデータ
    (DIST / "data").mkdir()
    for name in ("pricing.json", "printify_variants.json", "estimate_config.json", "wear.json", "price_list.json", "shop.json"):
        if (ROOT / "data" / name).exists():
            shutil.copy(ROOT / "data" / name, DIST / "data" / name)

    arts = load_articles()

    # トップページ
    top = (ROOT / "template" / "index.html").read_text(encoding="utf-8")
    top = top.replace("<!--EVENTS-->", events_html(4))
    top = top.replace("<!--JOURNAL-->", journal_cards(arts[:3]))
    top = top.replace("<!--DESIGNS3-->", designs_html(6)).replace("<!--ANIM1-->", anims_html(1))
    top = top.replace("{{V}}", BUILD_ID)
    bf = ROOT / "data" / "banners.json"
    banners = [b for b in (json.loads(bf.read_text(encoding="utf-8")) if bf.exists() else []) if (ROOT / "assets" / "img" / b["image"]).exists()]
    banners.sort(key=lambda b: b["no"], reverse=True)
    top = top.replace("<!--BANNER_FIRST-->", banners[0]["image"] if banners else "hero.jpg")
    top = top.replace("<!--BANNERS_JSON-->", json.dumps([{"image": b["image"]} for b in banners]))
    top = top.replace("<!--TICKER-->", ticker_html())
    top = top.replace("<!--UPDATED-->", f"{TODAY:%Y.%m.%d} 更新")
    (DIST / "index.html").write_text(top, encoding="utf-8")

    # 各ページ（ショップは data/shop.json の open が true のときだけ出す）
    count = 0
    shop = shop_data()
    for p in sorted((ROOT / "content" / "pages").glob("*.html")):
        if p.stem in ("shop", "shop-thanks") and not shop.get("open"):
            continue
        meta, body = front_matter(p.read_text(encoding="utf-8"))
        body = fill_tokens(body, arts)
        (DIST / f"{p.stem}.html").write_text(page(meta.get("title", p.stem), meta.get("description", ""), body), encoding="utf-8")
        count += 1

    # ウェア詳細
    for w in WEAR:
        (DIST / f"wear-{w['code'].lower()}.html").write_text(wear_page(w), encoding="utf-8")

    # ブログ（読みもの）
    for i, a in enumerate(arts):
        if a.get("url"):
            continue
        date = a.get("date", "").replace("-", ".")
        img = a.get("image") or "note-print.jpg"
        img = img if img.startswith(("http", "/")) else "../assets/img/" + img
        body_html = md_to_html(a["body"], prefix="../")
        has_pr = a.get("pr") or 'class="aff"' in body_html or 'rel="sponsored' in body_html
        related = [r for r in arts if r is not a and r.get("category") == a.get("category") and not r.get("url")][:3]
        if len(related) < 3:
            related += [r for r in arts if r is not a and r not in related and not r.get("url")][:3 - len(related)]
        newer = next((r for r in reversed(arts[:i]) if not r.get("url")), None)
        older = next((r for r in arts[i + 1:] if not r.get("url")), None)
        nav = '<nav class="post-nav">' + (
            f'<a href="{esc(older["slug"])}.html"><small>← 前の記事</small>{esc(older.get("title"))}</a>' if older else "<span></span>") + (
            f'<a class="next" href="{esc(newer["slug"])}.html"><small>次の記事 →</small>{esc(newer.get("title"))}</a>' if newer else "<span></span>") + '</nav>'
        content = (f'<article class="post"><header class="post-head"><div class="wrap narrow">'
                   f'<p class="post-meta"><a href="index.html">ブログ</a>　<span class="chip">{esc(a.get("category"))}</span>'
                   + ('<span class="chip-pr">PR</span>' if has_pr else "")
                   + f'{esc(date)}　約{reading_min(a)}分で読めます</p>'
                   f'<h1>{esc(a.get("title"))}</h1><p class="lead">{esc(a.get("summary"))}</p></div></header>'
                   f'<div class="wrap"><img class="post-hero" src="{esc(img)}" alt=""></div>'
                   f'<section class="section"><div class="wrap"><div class="prose post-body">'
                   + ('<p class="pr-note">この記事には広告（アフィリエイトリンク）が含まれます。リンクから購入されると、カットプレスに紹介料が入ることがあります。</p>' if has_pr else "")
                   + body_html
                   + '\n<div class="actions"><a class="btn btn-primary" href="../contact.html">制作について相談する</a>'
                     '<a href="../gallery.html">ギャラリーを見る</a></div>'
                   + nav + '</div>'
                   + ('<h2 class="related-title">関連する記事</h2>' + journal_cards(related, prefix="../") if related else "")
                   + '</div></section></article>')
        (DIST / "journal" / f"{a['slug']}.html").write_text(
            page(a.get("title"), a.get("summary"), content, prefix="../"), encoding="utf-8")

    listing = ('<section class="page-hero"><div class="wrap"><p class="eyebrow">ブログ</p>'
               '<h1>もっと知ると、もっと楽しい。</h1>'
               '<p class="lead">Tシャツの楽しみ方、テクノやエレクトロ、IDMとイベントの話、イラストやアート、ゲームまで。CUTPRESS と Duststudio のブログです。</p></div></section>\n'
               '<section class="section"><div class="wrap">' + blog_index_html(arts, prefix="../") + '</div></section>')
    (DIST / "journal" / "index.html").write_text(
        page("ブログ", "CUTPRESSのブログ。Tシャツ、音楽、アート、ゲームの記事。", listing, prefix="../"), encoding="utf-8")
    # 旧URL（journal.html）からも開けるようにする
    (DIST / "journal.html").write_text(
        '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=journal/index.html">'
        '<a href="journal/index.html">ブログへ</a>', encoding="utf-8")

    # ゲーム
    gdir = ROOT / "games"
    if gdir.exists():
        shutil.copytree(gdir, DIST / "games", dirs_exist_ok=True)
        for g in _load("games.json"):
            (DIST / "games" / f"{g['slug']}.html").write_text(game_page(g), encoding="utf-8")

    # シェーダー
    sh = sorted(shaders_list(), key=lambda d: d["no"])
    if sh:
        (DIST / "shaders").mkdir(exist_ok=True)
        for i, d in enumerate(sh):
            (DIST / "shaders" / f'{d["no"]:03d}.html').write_text(
                shader_page(d, sh[i + 1] if i + 1 < len(sh) else None, sh[i - 1] if i > 0 else None), encoding="utf-8")

    if shop.get("open"):
        shop_pages(shop)
    # メニューの「ショップ」も、開店しているときだけ出す
    for f in DIST.rglob("*.html"):
        h = f.read_text(encoding="utf-8")
        if "<!--SHOP_NAV-->" in h:
            pre = "../" * (len(f.relative_to(DIST).parts) - 1)
            f.write_text(h.replace("<!--SHOP_NAV-->", f'<a href="{pre}shop.html" style="text-decoration:none;font-weight:700">ショップ</a>' if shop.get("open") else ""), encoding="utf-8")

    substack_feed()
    seo_files()
    print(f"built: dist/ ({TODAY}) pages={count} wear={len(WEAR)} articles={len(arts)}")


if __name__ == "__main__":
    build()
