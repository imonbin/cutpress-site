#!/usr/bin/env python3
"""SUZURI と Printify から料金・日数の情報を取り直して data/pricing.json に書き出す。

GitHub Actions（.github/workflows/pricing.yml）から毎日動かす想定。
APIキーはコードに書かず、GitHub の Secrets に入れる。
  SUZURI_API_KEY  … SUZURI の個人用APIキー（https://suzuri.jp/developer/apps で確認）
  PRINTIFY_TOKEN  … Printify の個人アクセストークン（My Profile → Connections）
キーがないサービスは、前回の結果をそのまま残す。
"""
import json
import math
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONF = json.loads((ROOT / "data" / "pricing_config.json").read_text(encoding="utf-8"))
OUT = ROOT / "data" / "pricing.json"
JST = timezone(timedelta(hours=9))
NOW = datetime.now(JST).strftime("%Y-%m-%d")
UA = "cutpress-site-pricing/1.0"
VARIANTS = {}  # Printify の色・サイズ（注文ページで使う）


def get_json(url, token=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def our_price(base_yen):
    step = CONF.get("round_to_yen", 10)
    return int(math.ceil(base_yen * (1 + CONF["margin"]) / step) * step)


def load_previous():
    if OUT.exists():
        return json.loads(OUT.read_text(encoding="utf-8"))
    return {}


# ---------- SUZURI ----------
def fetch_suzuri(key):
    data = get_json("https://suzuri.jp/api/v1/items", key)
    items = []
    for it in data.get("items", []):
        prices = [v.get("priceWithTax") for v in it.get("variants", []) if v.get("enabled", True) and v.get("priceWithTax")]
        base = min(prices) if prices else it.get("minPriceWithTax")
        if not base:
            continue
        items.append({
            "id": it.get("id"),
            "name": it.get("humanizeName") or it.get("name"),
            "category": (it.get("category") or {}).get("displayName") or "その他",
            "base_yen": int(base),
            "price_yen": our_price(int(base)),
            "colors": it.get("colorsCount"),
        })
    items.sort(key=lambda x: (x["category"], x["price_yen"]))
    c = CONF["suzuri"]
    return {"name": c["name"], "url": c["url"], "method": c["method"], "updated": NOW,
            "days_min": c.get("days_min"), "days_max": c.get("days_max"), "items": items}


# ---------- Printify ----------
def usd_jpy():
    try:
        d = get_json("https://open.er-api.com/v6/latest/USD")
        rate = float(d["rates"]["JPY"])
        if 50 < rate < 400:
            return rate, "open.er-api.com"
    except Exception as e:  # noqa: BLE001
        print("為替レートの取得に失敗。設定値を使います:", e, file=sys.stderr)
    return float(CONF.get("usd_jpy_fallback", 150)), "設定値"


def fetch_printify(token):
    c = CONF["printify"]
    rate, rate_src = usd_jpy()
    base = "https://api.printify.com/v1"
    items = []
    for it in c.get("items", []):
        bp, pp = it["blueprint_id"], it["provider_id"]
        row = {"name": it.get("label"), "category": it.get("category", "その他"), "provider": None,
               "production_days": None, "ship_yen": None, "base_yen": None, "price_yen": None}
        try:
            prov = get_json(f"{base}/catalog/blueprints/{bp}/print_providers/{pp}.json", token)
            row["provider"] = prov.get("title")
            pt = prov.get("production_time") or {}
            row["production_days"] = pt.get("value") if isinstance(pt, dict) else pt
        except Exception as e:  # noqa: BLE001
            print(f"Printify 業者情報の取得に失敗 {bp}/{pp}:", e, file=sys.stderr)
        try:
            ship = get_json(f"{base}/catalog/blueprints/{bp}/print_providers/{pp}/shipping.json", token)
            ht = ship.get("handling_time") or {}
            if row["production_days"] is None and ht.get("value") is not None:
                row["production_days"] = ht.get("value")
            target = c.get("ship_country", "JP")
            prof = next((p for p in ship.get("profiles", []) if target in p.get("countries", [])), None) \
                or next((p for p in ship.get("profiles", []) if "REST_OF_THE_WORLD" in p.get("countries", [])), None)
            if prof:
                fi = prof.get("first_item") or {}
                if fi.get("currency", "USD") == "USD" and fi.get("cost") is not None:
                    row["ship_yen"] = round(fi["cost"] / 100 * rate)
        except Exception as e:  # noqa: BLE001
            print(f"Printify 送料の取得に失敗 {bp}/{pp}:", e, file=sys.stderr)
        try:
            vs = get_json(f"{base}/catalog/blueprints/{bp}/print_providers/{pp}/variants.json", token)
            VARIANTS[f"{bp}-{pp}"] = [
                {"id": v["id"], "color": (v.get("options") or {}).get("color"), "size": (v.get("options") or {}).get("size"),
                 "positions": sorted({ph.get("position") for ph in v.get("placeholders", []) if ph.get("position")})}
                for v in (vs.get("variants") if isinstance(vs, dict) else vs) or []]
        except Exception as e:  # noqa: BLE001
            print(f"Printify 色・サイズの取得に失敗 {bp}/{pp}:", e, file=sys.stderr)
        row["blueprint_id"], row["provider_id"] = bp, pp
        row["order_sizes"] = it.get("order_sizes") or c.get("order_sizes")
        if it.get("cost_usd") is not None:
            row["base_yen"] = round(float(it["cost_usd"]) * rate) + (row["ship_yen"] or 0)
            row["price_yen"] = our_price(row["base_yen"])
        items.append(row)
    return {"name": c["name"], "url": c["url"], "method": c["method"], "updated": NOW,
            "usd_jpy": round(rate, 2), "usd_jpy_source": rate_src,
            "intl_days_min": c.get("intl_shipping_days_min"), "intl_days_max": c.get("intl_shipping_days_max"),
            "prod_days_min": c.get("production_days_min"), "prod_days_max": c.get("production_days_max"),
            "items": items}


CANDIDATE_WORDS = ["Jersey Short Sleeve Tee", "Heavy Cotton Tee", "Softstyle T-Shirt", "Comfort Colors",
                   "Hooded Sweatshirt", "Crewneck Sweatshirt", "Tote Bag", "Ceramic Mug", "Kiss-Cut Stickers",
                   "Tough Case", "Dad Hat", "Long Sleeve Tee", "Poster", "Canvas"]


def dump_printify_catalog(token):
    """商品選び用に、Printify のカタログ（候補の商品・印刷業者・日本への送料）を書き出す。"""
    base = "https://api.printify.com/v1/catalog"
    bps = get_json(f"{base}/blueprints.json", token)
    out = {"updated": NOW, "all": [{"id": b["id"], "title": b["title"], "brand": b.get("brand")} for b in bps],
           "candidates": []}
    cands = [b for b in bps if any(w.lower() in b["title"].lower() for w in CANDIDATE_WORDS)][:40]
    for b in cands:
        entry = {"id": b["id"], "title": b["title"], "brand": b.get("brand"), "model": b.get("model"), "providers": []}
        try:
            for pv in get_json(f"{base}/blueprints/{b['id']}/print_providers.json", token):
                row = {"id": pv["id"], "title": pv.get("title"), "location": (pv.get("location") or {}).get("country")}
                try:
                    sh = get_json(f"{base}/blueprints/{b['id']}/print_providers/{pv['id']}/shipping.json", token)
                    row["handling"] = sh.get("handling_time")
                    for prof in sh.get("profiles", []):
                        cs = prof.get("countries", [])
                        if "JP" in cs or "REST_OF_THE_WORLD" in cs:
                            row["ship_jp"] = prof.get("first_item")
                            row["ship_jp_add"] = prof.get("additional_items")
                            break
                except Exception as e:  # noqa: BLE001
                    row["error"] = str(e)
                entry["providers"].append(row)
        except Exception as e:  # noqa: BLE001
            entry["error"] = str(e)
        out["candidates"].append(entry)
    (ROOT / "data" / "printify_catalog.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("Printify カタログ:", len(bps), "商品 / 候補", len(cands))


def main():
    prev = load_previous()
    out = {"margin": CONF["margin"], "updated": NOW,
           "suzuri": prev.get("suzuri"), "printify": prev.get("printify")}
    key = (os.environ.get("SUZURI_API_KEY") or "").strip()
    if key:
        try:
            out["suzuri"] = fetch_suzuri(key)
            print("SUZURI:", len(out["suzuri"]["items"]), "件")
        except Exception as e:  # noqa: BLE001
            print("SUZURI の取得に失敗。前回の結果を残します:", e, file=sys.stderr)
    else:
        print("SUZURI_API_KEY がないので SUZURI はスキップ")
    tok = (os.environ.get("PRINTIFY_TOKEN") or "").strip()
    if tok and CONF["printify"].get("items"):
        try:
            out["printify"] = fetch_printify(tok)
            print("Printify:", len(out["printify"]["items"]), "件")
            if VARIANTS:
                (ROOT / "data" / "printify_variants.json").write_text(
                    json.dumps(VARIANTS, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        except Exception as e:  # noqa: BLE001
            print("Printify の取得に失敗。前回の結果を残します:", e, file=sys.stderr)
    elif tok:
        try:
            dump_printify_catalog(tok)
        except Exception as e:  # noqa: BLE001
            print("Printify カタログの取得に失敗:", e, file=sys.stderr)
    else:
        print("PRINTIFY_TOKEN がないので Printify はスキップ")
    # 設定で入れた日数は毎回反映する
    if out.get("suzuri"):
        out["suzuri"]["days_min"] = CONF["suzuri"].get("days_min")
        out["suzuri"]["days_max"] = CONF["suzuri"].get("days_max")
        out["suzuri"]["shipping_yen"] = CONF["suzuri"].get("shipping_yen")
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
