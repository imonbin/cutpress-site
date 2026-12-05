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
        return f'<a href="{url}">{text}</a>'

    return re.sub(r"\[(.+?)\]\(([^)\s]+)\)", link, s)


def md_to_html(md, prefix=""):
    out, para, items = [], [], []

    def flush():
        if para:
            out.append(f"<p>{inline(' '.join(para), prefix)}</p>")
            para.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{inline(i, prefix)}</li>" for i in items) + "</ul>")
            items.clear()

    for line in md.splitlines():
        t = line.strip()
        if not t:
            flush()
        elif t.startswith("### "):
            flush(); out.append(f"<h3>{inline(t[4:], prefix)}</h3>")
        elif t.startswith("## "):
            flush(); out.append(f"<h2>{inline(t[3:], prefix)}</h2>")
        elif t.startswith("- "):
            if para:
                out.append(f"<p>{inline(' '.join(para), prefix)}</p>"); para.clear()
            items.append(t[2:])
        else:
            if items:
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
        arts.append(meta)
    arts.sort(key=lambda a: (a.get("date", ""), a["slug"]), reverse=True)
    return arts


def article_href(a, prefix=""):
    url = a.get("url")
    if url:
        return url if url.startswith("http") else prefix + url
    return f"{prefix}journal/{a['slug']}.html"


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
<div class="actions"><a class="btn btn-primary" href="contact.html?wear={esc(code)}">このウェアで相談する</a><a href="studio.html?wear={esc(code)}">合成スタジオで重ねてみる</a></div>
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
<p class="note">写真はイメージです。カラー、サイズ、取り扱い状況は <a href="{esc(w.get('source', 'https://tomsj.com/products/printstar/'))}">メーカーの公式カタログ</a> で確認してください。</p>
</div></section>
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
    rows = []
    for w in WEAR:
        img = w.get("image") or "step-body.jpg"
        rows.append(
            f'<a class="row wear-row" data-kind="{esc(w["kind"])} {esc(w.get("brand", "Printstar"))}" href="wear-{esc(w["code"].lower())}.html" style="align-items:center">'
            f'<img src="assets/img/{esc(img)}" alt="" style="flex:0 0 160px;width:160px;aspect-ratio:4/3;object-fit:cover;border-radius:4px">'
            f'<span class="row-key" style="flex:0 0 96px;font-weight:400" >{esc(w["tag"])}</span>'
            f'<span class="row-main"><strong>{esc(w["name"])}</strong><span class="muted">{esc(w["copy"])}</span></span>'
            f'<span class="row-side">{esc(w["code"])}　{esc(w["oz"])}</span></a>')
    return '<div class="rows">\n' + "\n".join(rows) + "\n</div>"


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
                '日本までの送料（1点目）を含みます。アメリカなど海外の工場で作って届くため、日数は長めです。</p>') if key == "printify" else ""
        blocks.append(
            f'<div class="price-svc"><h3>{esc(s["name"])}</h3>'
            f'<p class="muted">{esc(s.get("method",""))}　・　{esc(s.get("updated",""))} 時点</p>{filt}'
            '<div class="table-scroll"><table class="price-table"><thead><tr><th>商品</th><th>種類</th>'
            '<th class="num">目安価格（税込）</th><th>届くまで</th></tr></thead><tbody>'
            + "".join(rows) + f'</tbody></table></div>{note}</div>')
    return "\n".join(blocks)


def fill_tokens(text, arts):
    def ev(m):
        n = m.group(1)
        return events_html(int(n) if n else 0)
    text = re.sub(r"<!--EVENTS(?::(\d+))?-->", ev, text)
    text = text.replace("<!--JOURNAL_ALL-->", journal_cards(arts))
    text = text.replace("<!--WEAR_LIST-->", wear_list_html())
    text = text.replace("<!--WEAR_OPTIONS-->", wear_options())
    if "<!--PRICING-->" in text:
        text = text.replace("<!--PRICING-->", pricing_html())
    text = text.replace("<!--EVENTS_UPDATED-->", esc(EVENTS_DATA.get("updated", "")))
    return text


def build():
    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "journal").mkdir(parents=True)
    shutil.copytree(ROOT / "assets", DIST / "assets")
    # 注文ページが読むデータ
    (DIST / "data").mkdir()
    for name in ("pricing.json", "printify_variants.json"):
        if (ROOT / "data" / name).exists():
            shutil.copy(ROOT / "data" / name, DIST / "data" / name)

    arts = load_articles()

    # トップページ
    top = (ROOT / "template" / "index.html").read_text(encoding="utf-8")
    top = top.replace("<!--EVENTS-->", events_html(4))
    top = top.replace("<!--JOURNAL-->", journal_cards(arts[:3]))
    top = top.replace("<!--UPDATED-->", f"{TODAY:%Y.%m.%d} 更新")
    (DIST / "index.html").write_text(top, encoding="utf-8")

    # 各ページ
    count = 0
    for p in sorted((ROOT / "content" / "pages").glob("*.html")):
        meta, body = front_matter(p.read_text(encoding="utf-8"))
        body = fill_tokens(body, arts)
        (DIST / f"{p.stem}.html").write_text(page(meta.get("title", p.stem), meta.get("description", ""), body), encoding="utf-8")
        count += 1

    # ウェア詳細
    for w in WEAR:
        (DIST / f"wear-{w['code'].lower()}.html").write_text(wear_page(w), encoding="utf-8")

    # 読みもの
    for a in arts:
        if a.get("url"):
            continue
        date = a.get("date", "").replace("-", ".")
        content = (f'<section class="page-hero"><div class="wrap narrow">'
                   f'<p class="eyebrow"><a href="index.html">読みもの</a>　/　{esc(a.get("category"))}　{esc(date)}</p>'
                   f'<h1>{esc(a.get("title"))}</h1><p class="lead">{esc(a.get("summary"))}</p></div></section>\n'
                   f'<section class="section"><div class="wrap"><div class="prose">'
                   f'<img src="../assets/img/{esc(a.get("image") or "note-print.jpg")}" alt="">\n'
                   + md_to_html(a["body"], prefix="../")
                   + '\n<div class="actions"><a class="btn btn-primary" href="../contact.html">制作について相談する</a>'
                     '<a href="../studio.html">合成スタジオで重ねてみる</a></div></div></div></section>')
        (DIST / "journal" / f"{a['slug']}.html").write_text(
            page(a.get("title"), a.get("summary"), content, prefix="../"), encoding="utf-8")

    listing = ('<section class="page-hero"><div class="wrap"><p class="eyebrow">読みもの</p>'
               '<h1>もっと知ると、もっと楽しい。</h1>'
               '<p class="lead">カッティング圧着プリントの基本から、AIやデザイン、音楽の話まで。</p></div></section>\n'
               '<section class="section"><div class="wrap">' + journal_cards(arts, prefix="../") + '</div></section>')
    (DIST / "journal" / "index.html").write_text(
        page("読みもの", "CUTPRESSの読みもの一覧", listing, prefix="../"), encoding="utf-8")
    # 旧URL（journal.html）からも開けるようにする
    (DIST / "journal.html").write_text(
        '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=journal/index.html">'
        '<a href="journal/index.html">読みもの一覧へ</a>', encoding="utf-8")

    print(f"built: dist/ ({TODAY}) pages={count} wear={len(WEAR)} articles={len(arts)}")


if __name__ == "__main__":
    build()
