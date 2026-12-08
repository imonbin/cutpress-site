#!/usr/bin/env python3
"""曲のパートを1つずつ鳴らして録る（ソロ確認用）。結果は assets/audio/debug/ に保存。
使い方: python3 scripts/strudel_debug.py data/strudel/glow.js KICK:0,1 LEAD:9,10 ...
  名前:ブロック番号（$: の何番目か、0始まり）をカンマ区切り。展開の const は全部「鳴る」にする。"""
import base64, re, subprocess, sys, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).parent))
import render_strudel as R

src = Path(sys.argv[1]).read_text(encoding="utf-8")
# 展開・音量の const を全部 1 / 最大に
src = re.sub(r'^(const (KICK|FULL|HATS|BASS|SOFT|ROLL|HOOKCHOP|KICKG|LEADGAIN)\s*=\s*)"[^"]*"', r'\1"1"', src, flags=re.M)
src = src.replace('.mask("<1!12 0!100>")', '')
blocks = [m.start() for m in re.finditer(r'^\$:', src, flags=re.M)]
out = Path("assets/audio/debug"); out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    for spec in sys.argv[2:]:
        name, idx = spec.split(":")
        keep = {int(i) for i in idx.split(",")} | {0}  # 0 = 歌の読み込み
        code = src
        for k, pos in sorted(enumerate(blocks), key=lambda t: -t[1]):
            if k not in keep:
                code = code[:pos] + "_" + code[pos:]
        url = "https://strudel.cc/#" + urllib.parse.quote(base64.b64encode(code.encode()).decode(), safe="")
        page = b.new_page(); page.add_init_script(R.TAP)
        logs = []
        page.on("console", lambda m: logs.append(f"{m.type}: {m.text[:160]}"))
        try:
            raw = R.record(page, url, 16)
            (out / f"{name}.webm").write_bytes(raw)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(out / f"{name}.webm"), "-b:a", "160k", str(out / f"{name}.mp3")], check=True)
            (out / f"{name}.webm").unlink()
            vol = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(out / f"{name}.mp3"), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
            print(name, re.findall(r"(mean_volume: \S+ dB|max_volume: \S+ dB)", vol))
        except Exception as e:
            print(name, "失敗", e)
        for l in logs:
            if any(w in l.lower() for w in ("error", "warn", "not found", "undefined")):
                print("   ", l)
        page.close()
