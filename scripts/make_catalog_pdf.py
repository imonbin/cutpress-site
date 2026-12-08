"""dist/catalog.html を印刷して、data/catalog.json の pdf に書き出す。"""
import json, os, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
c = json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))
out = ROOT / c["pdf"]
out.parent.mkdir(parents=True, exist_ok=True)
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8799"], cwd=ROOT / "dist",
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        exe = os.environ.get("CHROME_PATH")
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 1100, "height": 900})
        pg.goto("http://localhost:8799/catalog.html")
        pg.evaluate("document.querySelectorAll('img[loading=lazy]').forEach(i=>i.loading='eager')")
        pg.wait_for_load_state("networkidle")
        pg.wait_for_timeout(1500)
        pg.emulate_media(media="print")
        pg.pdf(path=str(out), format="A4", print_background=True, prefer_css_page_size=True)
        b.close()
finally:
    srv.terminate()
print("PDF:", out)
