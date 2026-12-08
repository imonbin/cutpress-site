"""今日の日付（日本時間）からシーズンを決めて data/catalog.json を更新する。
シーズンが変わったときだけ、前の版を archive に移す。"""
import json, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
now = datetime.now(timezone(timedelta(hours=9)))
m, y = now.month, now.year
if m in (12, 1, 2):
    s, ja, en, y0 = "winter", "冬", "WINTER", (y if m == 12 else y - 1)
    period = f"{y0}年12月〜{y0 + 1}年2月"
elif m in (3, 4, 5):
    s, ja, en, y0, period = "spring", "春", "SPRING", y, f"{y}年3月〜5月"
elif m in (6, 7, 8):
    s, ja, en, y0, period = "summer", "夏", "SUMMER", y, f"{y}年6月〜8月"
else:
    s, ja, en, y0, period = "autumn", "秋", "AUTUMN", y, f"{y}年9月〜11月"
edition = f"{y0}-{s}"
p = ROOT / "data" / "catalog.json"
c = json.loads(p.read_text(encoding="utf-8"))
if c["edition"] == edition and "--force" not in sys.argv:
    print("同じシーズン:", edition)
    sys.exit(0)
if c["edition"] != edition:
    c["archive"].insert(0, {"edition": c["edition"], "label": c["label"], "pdf": c["pdf"]})
    c.update({"edition": edition, "label": f"{y0}年{ja}", "en": f"{y0} {en}", "period": period,
              "pdf": f"assets/catalog/cutpress-catalog-{edition}.pdf"})
    # 表紙は、季節のタスクが新しく作るまでは前の版のものを使う
p.write_text(json.dumps(c, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("新しいシーズン:", edition)
