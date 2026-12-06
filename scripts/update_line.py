#!/usr/bin/env python3
"""LINE STORE から Duststudio のスタンプ一覧を取り直して data/line_stickers.json を作る。

・作者ページ（author_id）に並ぶスタンプを全部集める
・各スタンプのメイン画像と、セットの中のスタンプ画像を assets/img/line/ に保存
・LINEアプリで開けるQRコード（https://line.me/S/sticker/番号）をSVGで作る
GitHub Actions（.github/workflows/line.yml）から毎日動かす。
"""
import html
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONF = json.loads((ROOT / "data" / "line_config.json").read_text(encoding="utf-8"))
OUT = ROOT / "data" / "line_stickers.json"
IMG = ROOT / "assets" / "img" / "line"
JST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"


def get(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ja"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
    time.sleep(0.5)
    return data if binary else data.decode("utf-8", "replace")


def product_ids_from(page):
    ids = []
    for m in re.finditer(r"/stickershop/product/(\d+)", page):
        if m.group(1) not in ids:
            ids.append(m.group(1))
    return ids


def author_products(author_id):
    ids, page = [], 1
    while page <= 10:
        url = f"https://store.line.me/stickershop/author/{author_id}/ja" + (f"?page={page}" if page > 1 else "")
        try:
            found = [i for i in product_ids_from(get(url)) if i not in ids]
        except Exception as e:  # noqa: BLE001
            print("作者ページを読めませんでした:", url, e, file=sys.stderr)
            break
        if not found:
            break
        ids += found
        page += 1
    return ids


def search_candidates(q):
    url = "https://store.line.me/search/sticker/ja?q=" + urllib.parse.quote(q)
    page = get(url)
    cands = []
    for pid in product_ids_from(page)[:30]:
        try:
            p = get(f"https://store.line.me/stickershop/product/{pid}/ja")
        except Exception as e:  # noqa: BLE001
            print("skip", pid, e, file=sys.stderr)
            continue
        author = re.search(r"/stickershop/author/(\d+)", p)
        cands.append({"product_id": pid, "title": meta(p, "og:title"),
                      "author_id": author.group(1) if author else None,
                      "author_name": author_name(p)})
    return cands


def meta(page, prop):
    m = re.search(r'<meta[^>]+property="' + re.escape(prop) + r'"[^>]+content="([^"]*)"', page) or \
        re.search(r'<meta[^>]+content="([^"]*)"[^>]+property="' + re.escape(prop) + r'"', page)
    return html.unescape(m.group(1)).strip() if m else ""


def author_name(page):
    m = re.search(r'/stickershop/author/\d+[^"]*"[^>]*>\s*([^<]+)<', page)
    return html.unescape(m.group(1)).strip() if m else ""


def sticker_urls(page):
    urls = []
    for m in re.finditer(r"data-preview='([^']+)'", page) or []:
        try:
            d = json.loads(html.unescape(m.group(1)))
        except ValueError:
            continue
        u = d.get("staticUrl") or d.get("fallbackStaticUrl")
        if u:
            u = u.split(";")[0]
            if "/sticker/" in u and u not in urls:  # メイン画像（/product/）は除く
                urls.append(u)
    if not urls:  # 予備：スタンプIDから組み立てる
        for sid in dict.fromkeys(re.findall(r"/stickershop/v1/sticker/(\d+)/", page)):
            urls.append(f"https://stickershop.line-scdn.net/stickershop/v1/sticker/{sid}/android/sticker.png")
    return urls


def save_png(url, path, size):
    from PIL import Image
    im = Image.open(io.BytesIO(get(url, binary=True))).convert("RGBA")
    im.thumbnail((size, size))
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "PNG", optimize=True)


def qr_svg(text, path):
    import qrcode
    import qrcode.image.svg
    img = qrcode.make(text, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(path))


def main():
    author = CONF.get("author_id")
    extra = [str(x) for x in CONF.get("extra_product_ids") or []]
    if not author and extra:
        # 分かっているスタンプのページから作者をたどる
        m = re.search(r"/stickershop/author/(\d+)", get(f"https://store.line.me/stickershop/product/{extra[0]}/ja"))
        author = m.group(1) if m else None
        print("作者ID:", author)
    if not author and not extra:
        cands = search_candidates(CONF.get("search") or "Duststudio")
        (ROOT / "data" / "line_candidates.json").write_text(json.dumps(cands, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print("author_id が未設定のため、検索の候補を書き出しました:", len(cands))
        return
    ids = author_products(author) if author else []
    for x in CONF.get("extra_product_ids") or []:
        if str(x) not in ids:
            ids.append(str(x))
    prev = {s["id"]: s for s in json.loads(OUT.read_text(encoding="utf-8"))["sets"]} if OUT.exists() else {}
    sets = []
    for pid in ids:
        try:
            p = get(f"https://store.line.me/stickershop/product/{pid}/ja")
        except Exception as e:  # noqa: BLE001
            print("取得に失敗。前回の情報を使います:", pid, e, file=sys.stderr)
            if pid in prev:
                sets.append(prev[pid])
            continue
        title = re.sub(r"\s*[–\-|｜]\s*LINE\s*スタンプ.*$", "", meta(p, "og:title")).strip() or meta(p, "og:title")
        entry = {"id": pid, "title": title, "description": meta(p, "og:description"),
                 "store_url": f"https://store.line.me/stickershop/product/{pid}/ja",
                 "line_url": f"https://line.me/S/sticker/{pid}",
                 "main": f"line/{pid}-main.png", "qr": f"line/{pid}-qr.svg", "stickers": []}
        main_url = meta(p, "og:image")
        try:
            if main_url and not (IMG / f"{pid}-main.png").exists():
                save_png(main_url, IMG / f"{pid}-main.png", 480)
        except Exception as e:  # noqa: BLE001
            print("メイン画像に失敗", pid, e, file=sys.stderr)
        if not (IMG / f"{pid}-qr.svg").exists():
            qr_svg(entry["line_url"], IMG / f"{pid}-qr.svg")
        for n, u in enumerate(sticker_urls(p), 1):
            rel = f"line/{pid}/{n:02d}.png"
            try:
                if not (IMG / pid / f"{n:02d}.png").exists():
                    save_png(u, IMG / pid / f"{n:02d}.png", 160)
                entry["stickers"].append(rel)
            except Exception as e:  # noqa: BLE001
                print("スタンプ画像に失敗", u, e, file=sys.stderr)
        sets.append(entry)
        print(pid, title, len(entry["stickers"]), "個")
    OUT.write_text(json.dumps({"updated": datetime.now(JST).strftime("%Y-%m-%d"), "author_id": author, "sets": sets},
                              ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
