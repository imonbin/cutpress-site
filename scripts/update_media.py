#!/usr/bin/env python3
"""毎朝、オーナーの新着を集めて data/media.json を作る。

・YouTube：全チャンネルの最新動画（公式RSS）
・BOOTH：Duststudio の商品（ショップページ＋商品JSON）
・Gumroad：Ableton / Max for Live の商品（プロフィールページ）
・Kindle：Dust Studio 名義の本（Amazon検索。読めない日は前回の内容を残す）
どれかが読めなくても、ほかは更新する。前回分は消さない。
GitHub Actions（.github/workflows/media.yml）から毎日動かす。
"""
import html
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONF_F = ROOT / "data" / "media_config.json"
CONF = json.loads(CONF_F.read_text(encoding="utf-8"))
OUT = ROOT / "data" / "media.json"
IMG = ROOT / "assets" / "img" / "media"
JST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"


def get(url, binary=False, referer=None):
    h = {"User-Agent": UA, "Accept-Language": "ja,en;q=0.8"}
    if referer:
        h["Referer"] = referer
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
    time.sleep(0.4)
    return data if binary else data.decode("utf-8", "replace")


def save_thumb(url, name, referer=None):
    """画像を 480px 幅のJPEGで保存して、ファイル名を返す（失敗したら空）"""
    IMG.mkdir(parents=True, exist_ok=True)
    dest = IMG / f"{name}.jpg"
    if dest.exists():
        return dest.name
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(get(url, binary=True, referer=referer))).convert("RGB")
        im.thumbnail((480, 480))
        im.save(dest, "JPEG", quality=82)
        return dest.name
    except Exception as e:  # noqa: BLE001
        print("画像を保存できませんでした:", url, e, file=sys.stderr)
        return ""


def meta(page, prop):
    m = re.search(r'<meta[^>]+(?:property|name)=["\']' + re.escape(prop) + r'["\'][^>]+content=["\']([^"\']*)', page)
    if not m:
        m = re.search(r'<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + re.escape(prop) + r'["\']', page)
    return html.unescape(m.group(1)).strip() if m else ""


# ---------- YouTube ----------
def channel_id(ch):
    if ch.get("channel_id"):
        return ch["channel_id"]
    url = "https://www.youtube.com/@" + urllib.parse.quote(ch["handle"])
    page = get(url)
    for pat in (r'<link rel="canonical" href="https://www\.youtube\.com/channel/(UC[\w-]{22})"',
                r'"externalId":"(UC[\w-]{22})"', r'"channelId":"(UC[\w-]{22})"'):
        m = re.search(pat, page)
        if m:
            ch["channel_id"] = m.group(1)
            return m.group(1)
    raise RuntimeError("チャンネルIDが見つかりません")


def youtube():
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015",
          "media": "http://search.yahoo.com/mrss/"}
    out, ok = [], False
    prev = json.loads(OUT.read_text(encoding="utf-8")).get("youtube", []) if OUT.exists() else []
    for ch in CONF["youtube"]:
        root = None
        for attempt in range(4):
            try:
                cid = channel_id(ch)
                root = ET.fromstring(get(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}"))
                break
            except Exception as e:  # noqa: BLE001
                print("YouTubeを読めませんでした:", ch["name"], attempt + 1, "回目", e, file=sys.stderr)
                time.sleep(4 + attempt * 6)
        if root is None:
            # 読めなかったチャンネルは前回の動画を残す（欄から消さない）
            out.extend(v for v in prev if v.get("channel") == ch["name"])
            continue
        ok = True
        for en in root.findall("a:entry", ns)[: CONF.get("per_channel", 6)]:
            vid = en.findtext("yt:videoId", "", ns)
            link = en.find("a:link", ns)
            href = link.get("href") if link is not None else f"https://www.youtube.com/watch?v={vid}"
            out.append({
                "id": vid, "title": en.findtext("a:title", "", ns), "date": en.findtext("a:published", "", ns)[:10],
                "url": href, "short": "/shorts/" in href,
                "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                "channel": ch["name"], "handle": ch["handle"],
            })
    out.sort(key=lambda v: v["date"], reverse=True)
    return out if ok else None


# ---------- BOOTH ----------
def booth():
    shop = CONF.get("booth_shop", "").rstrip("/")
    if not shop:
        return None
    ids = []
    for path in ("/items", ""):
        try:
            for m in re.finditer(r"/items/(\d{5,})", get(shop + path)):
                if m.group(1) not in ids:
                    ids.append(m.group(1))
        except Exception as e:  # noqa: BLE001
            print("BOOTHを読めませんでした:", e, file=sys.stderr)
        if ids:
            break
    if not ids:
        return None
    items = []
    for i in ids[: CONF.get("max_items", 12)]:
        try:
            j = json.loads(get(f"https://booth.pm/ja/items/{i}.json"))
            img = (j.get("images") or [{}])[0].get("original") or (j.get("images") or [{}])[0].get("resized") or ""
            items.append({
                "id": i, "title": (j.get("name") or "").strip(), "price": j.get("price", ""),
                "url": f"{shop}/items/{i}", "date": (j.get("published_at") or "")[:10],
                "category": (j.get("category") or {}).get("name", ""),
                "thumb": save_thumb(img, f"booth-{i}", referer="https://booth.pm/") if img else "",
            })
        except Exception as e:  # noqa: BLE001
            print("BOOTHの商品を読めませんでした:", i, e, file=sys.stderr)
    items.sort(key=lambda x: (x["date"], x["id"]), reverse=True)
    return items or None


# ---------- Gumroad ----------
def gumroad():
    prof = CONF.get("gumroad", "").rstrip("/")
    if not prof:
        return None
    try:
        page = get(prof)
    except Exception as e:  # noqa: BLE001
        print("Gumroadを読めませんでした:", e, file=sys.stderr)
        return None
    host = urllib.parse.urlparse(prof).netloc
    links = []
    for m in re.finditer(r'https?:\\?/\\?/' + re.escape(host) + r'\\?/l\\?/([\w-]+)', page):
        if m.group(1) not in links:
            links.append(m.group(1))
    for m in re.finditer(r'"permalink":"([\w-]+)"', page):
        if m.group(1) not in links:
            links.append(m.group(1))
    items = []
    for slug in links[: CONF.get("max_items", 12)]:
        url = f"https://{host}/l/{slug}"
        try:
            p = get(url)
        except Exception as e:  # noqa: BLE001
            print("Gumroadの商品を読めませんでした:", slug, e, file=sys.stderr)
            continue
        img = meta(p, "og:image")
        price = meta(p, "product:price:amount")
        cur = meta(p, "product:price:currency")
        items.append({
            "id": slug, "title": meta(p, "og:title") or slug, "url": url,
            "note": meta(p, "og:description")[:90],
            "price": (f"{cur} {price}" if price else ""),
            "thumb": save_thumb(img, f"gumroad-{slug}") if img else "",
        })
    return items or None


# ---------- Kindle ----------
def kindle():
    urls = [u for u in [CONF.get("kindle_search")] + CONF.get("kindle_search_more", []) if u]
    if not urls:
        return None
    pages = []
    for url in urls:
        try:
            pages.append(get(url))
        except Exception as e:  # noqa: BLE001
            print("Amazonを読めませんでした:", url, e, file=sys.stderr)
    if not pages:
        return None
    page = "\n".join(pages)
    items = []
    blocks = re.split(r'(?=<div[^>]+data-asin="[A-Z0-9]{10}")', page)[1:]
    # 著者が自分の名義の本だけ（Amazon は関係ない本も混ぜて返すことがある）
    names = [n.lower() for n in CONF.get("kindle_authors", ["Dust Studio", "ダスト・スタジオ", "Duststudio"])]
    for block in blocks:
        asin = re.search(r'data-asin="([A-Z0-9]{10})"', block).group(1)
        text = re.sub(r"<[^>]+>", " ", block).lower()
        if not any(n in text for n in names):
            continue
        t = re.search(r'<h2[^>]*>.*?<span[^>]*>([^<]+)</span>', block, re.S)
        im = re.search(r'<img[^>]+class="s-image"[^>]+src="([^"]+)"', block)
        if not t or any(x["id"] == asin for x in items):
            continue
        items.append({"id": asin, "title": html.unescape(t.group(1)).strip(),
                      "url": f"https://www.amazon.co.jp/dp/{asin}", "thumb": im.group(1) if im else ""})
        if len(items) >= CONF.get("max_items", 12):
            break
    if not blocks:
        return None  # 読めなかった日は前回のまま
    return items


def main():
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    data = dict(old)
    for key, fn in (("youtube", youtube), ("booth", booth), ("gumroad", gumroad), ("kindle", kindle)):
        try:
            got = fn()
        except Exception as e:  # noqa: BLE001
            print(key, "で失敗:", e, file=sys.stderr)
            got = None
        if got is not None:
            # 初めて見た日を残す（お知らせの記録に使う）
            seen = {x["id"]: x.get("seen") for x in old.get(key, [])}
            today = datetime.now(JST).strftime("%Y-%m-%d")
            for x in got:
                x["seen"] = seen.get(x["id"]) or today
            data[key] = got
            print(key, len(got), "件")
        else:
            print(key, "は前回のまま")
    data["updated"] = datetime.now(JST).strftime("%Y-%m-%d %H:%M")
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    CONF_F.write_text(json.dumps(CONF, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
