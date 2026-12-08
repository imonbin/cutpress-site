#!/usr/bin/env python3
"""assets/shaders/*.glsl を全部ブラウザ（WebGL2）でコンパイルして確かめ、サムネイルを作り、data/shaders.json を作る。
1行目の書式: // CUTPRESS shader 007 "タイトル" — 種類：説明
コンパイルできないシェーダーがあれば、名前とエラーを出して終了コード1で終わる（ページには載せない）。"""
import http.server, json, re, socketserver, sys, threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SH = ROOT / "assets" / "shaders"
IMG = ROOT / "assets" / "img"
DATA = ROOT / "data" / "shaders.json"
JST = timezone(timedelta(hours=9))
HEAD = re.compile(r'^//\s*CUTPRESS shader\s+(\d+)\s+"([^"]+)"\s*[—-]\s*(?:([^：:]+)[：:])?\s*(.*)$')

PAGE = """<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" style="width:800px;height:600px;display:block"></canvas>
<script src="/assets/shader-player.js"></script>
<script>
window.run = async (url, t) => {
  const code = await (await fetch(url)).text();
  try { CPShader.play(document.getElementById('c'), code, {still: t, scale: 1, preserve: true}); return 'ok'; }
  catch (e) { return 'ERR ' + e.message; }
};
</script></body></html>"""


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def do_GET(self):
        if self.path.startswith("/__check"):
            b = PAGE.encode()
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
        else:
            super().do_GET()

    def log_message(self, *a):
        pass


def main():
    only = set(sys.argv[1:])
    old = {d["no"]: d for d in (json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else [])}
    srv = socketserver.TCPServer(("127.0.0.1", 0), H); port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    items, bad = [], []
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        page = b.new_page(viewport={"width": 800, "height": 600})
        page.goto(f"http://127.0.0.1:{port}/__check")
        for f in sorted(SH.glob("*.glsl")):
            first = f.read_text(encoding="utf-8").splitlines()[0]
            m = HEAD.match(first)
            if not m:
                bad.append((f.name, "1行目の書式が違います")); continue
            no, title, kind, note = int(m.group(1)), m.group(2), (m.group(3) or "").strip(), m.group(4).strip()
            thumb = IMG / f"shader-{no:03d}.jpg"
            need = (not only and not thumb.exists()) or f.stem in only or str(no) in only
            res = page.evaluate("([u,t]) => window.run(u,t)", [f"/assets/shaders/{f.name}", 3.0])
            if res != "ok":
                bad.append((f.name, res)); continue
            if need or not thumb.exists():
                page.locator("#c").screenshot(path=str(thumb), type="jpeg", quality=85)
            prev = old.get(no, {})
            items.append({"no": no, "title": title, "kind": kind, "note": note, "file": f.name,
                          "thumb": thumb.name, "date": prev.get("date") or datetime.now(JST).strftime("%Y-%m-%d")})
            print("OK ", f.name, title)
        b.close()
    srv.shutdown()
    items.sort(key=lambda d: d["no"])
    DATA.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    for n, e in bad:
        print("NG ", n, e[:400])
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
