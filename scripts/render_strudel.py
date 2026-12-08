#!/usr/bin/env python3
"""Strudel の曲を、strudel.cc で実際に鳴らして録音し、MP3 にする。

data/strudel.json の曲のうち、assets/audio/<slug>.mp3 がまだ無いものを録る。
・code（data/ に置いたコード）か url（Strudel の共有リンク）から開く
・ページの音の出口を横取りして MediaRecorder で録音（実時間）
・ffmpeg で頭の無音を削り、最後をフェードアウトして MP3 に
GitHub Actions（.github/workflows/strudel-audio.yml）から動かす。
"""
import base64
import json
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "strudel.json"
OUT = ROOT / "assets" / "audio"

TAP = """
(() => {
  const orig = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const r = orig.call(this, dest, ...rest);
    try {
      if (dest instanceof AudioDestinationNode) {
        const ctx = dest.context;
        if (!ctx.__tap) ctx.__tap = ctx.createMediaStreamDestination();
        orig.call(this, ctx.__tap, ...rest);
        window.__tapCtx = ctx;
      }
    } catch (e) {}
    return r;
  };
})();
"""

START = """
() => {
  const ctx = window.__tapCtx;
  if (!ctx || !ctx.__tap) return false;
  window.__chunks = [];
  const rec = new MediaRecorder(ctx.__tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
  rec.ondataavailable = e => { if (e.data.size) window.__chunks.push(e.data); };
  rec.start(1000);
  window.__rec = rec;
  return true;
}
"""

STOP = """
() => new Promise(res => {
  const rec = window.__rec;
  rec.onstop = () => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result.split(',')[1]);
    fr.readAsDataURL(new Blob(window.__chunks, { type: 'audio/webm' }));
  };
  rec.stop();
})
"""


def url_for(t):
    if t.get("code") and (ROOT / "data" / t["code"]).exists():
        code = (ROOT / "data" / t["code"]).read_text(encoding="utf-8")
        return "https://strudel.cc/#" + urllib.parse.quote(base64.b64encode(code.encode()).decode(), safe="")
    return t.get("url", "")


def slug(t):
    return t.get("slug") or re.sub(r"[^a-z0-9]+", "-", t["title"].lower()).strip("-")


def record(page, url, seconds):
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_timeout(9000)  # 音源（サンプル）の読み込み待ち
    # 再生：play ボタン、なければ Ctrl+Enter
    try:
        page.get_by_role("button", name=re.compile(r"play", re.I)).first.click(timeout=5000)
    except Exception:  # noqa: BLE001
        page.locator(".cm-content").first.click()
        page.keyboard.press("Control+Enter")
    for _ in range(40):
        page.wait_for_timeout(500)
        if page.evaluate("() => !!(window.__tapCtx && window.__tapCtx.__tap)"):
            break
    if not page.evaluate(START):
        raise RuntimeError("音の出口が見つかりません（再生が始まっていない）")
    page.wait_for_timeout(int((seconds + 4) * 1000))
    return base64.b64decode(page.evaluate(STOP))


def main():
    only = sys.argv[1:]  # 曲名のslugを渡すと、その曲だけ録り直す
    OUT.mkdir(parents=True, exist_ok=True)
    tracks = json.loads(DATA.read_text(encoding="utf-8"))
    todo = [t for t in tracks if url_for(t) and (slug(t) in only or (not only and not (OUT / f"{slug(t)}.mp3").exists()))]
    if not todo:
        print("録る曲はありません")
        return
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        for t in todo:
            s = slug(t)
            secs = float(t.get("seconds") or 60)
            print("録音:", t["title"], f"{secs:.0f}秒")
            page = b.new_page()
            page.add_init_script(TAP)
            page.on("console", lambda m: m.type == "error" and print("  console:", m.text[:200]))
            try:
                raw = record(page, url_for(t), secs)
            except Exception as e:  # noqa: BLE001
                print("  失敗:", e, file=sys.stderr)
                page.close()
                continue
            page.close()
            webm = OUT / f"{s}.webm"
            webm.write_bytes(raw)
            mp3 = OUT / f"{s}.mp3"
            fade_at = max(secs - 3, 1)
            # マスター：頭の無音を削る → 軽いコンプ → リミッター。曲の強弱（サビとヴァースの差）は残すため、
            # 全体の音量はまず測ってから一律に上げる（loudnorm の自動ならしは使わない）
            pre = (f"silenceremove=start_periods=1:start_threshold=-60dB,atrim=0:{secs + 1},"
                   f"afade=t=out:st={fade_at}:d=3,"
                   "acompressor=threshold=-18dB:ratio=2:attack=20:release=200:makeup=1")
            meas = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(webm), "-af", pre + ",ebur128", "-f", "null", "-"],
                                  capture_output=True, text=True).stderr
            m = re.findall(r"I:\s+(-?[\d.]+) LUFS", meas)
            lufs = float(m[-1]) if m else -16.0
            gain = max(min(-10.5 - lufs, 18), -6)
            print(f"  ラウドネス {lufs:.1f} LUFS → {gain:+.1f} dB")
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(webm), "-af",
                            pre + f",volume={gain:.2f}dB,alimiter=limit=0.89:attack=2:release=50:level=false",
                            "-ar", "44100", "-b:a", "192k", str(mp3)], check=True)
            webm.unlink()
            dur = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp3)],
                                 capture_output=True, text=True).stdout.strip()
            print("  できた:", mp3.name, dur, "秒")
            t["audio"] = f"{s}.mp3"
    DATA.write_text(json.dumps(tracks, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
