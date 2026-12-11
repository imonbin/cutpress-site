#!/usr/bin/env python3
"""サイト宣伝の自動投稿。

1. make   : その日の題材を選び、縦型の宣伝動画（1080x1920・15秒）と、SNSごとの文章を作る
2. post   : 公開された動画のURLを使って、Threads・Instagram・X に投稿する
            （トークンが GitHub の Secrets に入っている SNS だけ。入っていなければ飛ばす）

トークンはコードにもリポジトリにも書かない。GitHub の Secrets から環境変数で受け取る。
"""
import json
import os
import subprocess
import sys
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JST = timezone(timedelta(hours=9))
TODAY = datetime.now(JST).date()
SITE = "https://cutpress.net"
STATE = ROOT / "data" / "promo.json"
OUTDIR = ROOT / "assets" / "promo"
W, H, SEC = 1080, 1920, 15

BG, INK, ACCENT, PAPER = (23, 24, 25), (245, 243, 237), (194, 85, 58), (251, 250, 246)


def font(size, bold=True):
    from PIL import ImageFont
    for p in ([
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Black.ttc",
    ] if bold else [
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Medium.ttc",
    ]):
        if Path(p).exists():
            return ImageFont.truetype(p, size, index=0)
    return ImageFont.load_default()


def load(name):
    f = ROOT / "data" / f"{name}.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else []


def state():
    return json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {"history": []}


# ---------------------------------------------------------------- 題材を選ぶ
KINDS = {
    "design": ("Tシャツ案", "designs", "このデザインで、カッティングシートのTシャツを作れます。", "gallery.html"),
    "anim": ("アニメーション", "animations", "カットプレスのTシャツづくりを、毎日アニメーションにしています。", "gallery.html"),
    "art": ("AIアート", "art", "毎日ひとつ、新しいAIアートをサイトで公開しています。", "gallery.html"),
    "shader": ("シェーダー", "shaders", "コードだけで描く動く絵を、毎日サイトに置いています。", "shaders.html"),
}
# 曜日ごとの題材（月=0）
ROTATION = ["design", "anim", "art", "design", "shader", "anim", "design"]


def pick(st):
    done = {(h["kind"], h["no"]) for h in st["history"]}
    first = ROTATION[TODAY.weekday()]
    for kind in [first] + [k for k in ["design", "anim", "art", "shader"] if k != first]:
        items = load(KINDS[kind][1])
        if kind == "design":
            items = [d for d in items if not d.get("archived")]
        if kind == "anim":
            items = [a for a in items if (ROOT / "assets" / "anim" / a["video"]).exists()]
        items = sorted(items, key=lambda x: (x.get("date", ""), x["no"]), reverse=True)
        for it in items:
            if (kind, it["no"]) not in done:
                return kind, it
    # 全部使い切ったら、いちばん前に出したものからもう一度
    h = st["history"][0]
    items = {i["no"]: i for i in load(KINDS[h["kind"]][1])}
    return h["kind"], items[h["no"]]


def media_path(kind, it):
    if kind == "anim":
        return ROOT / "assets" / "anim" / it["video"], True
    if kind == "shader":
        return ROOT / "assets" / "img" / it["thumb"], False
    return ROOT / "assets" / "img" / it["image"], False


def music(st):
    tracks = [t for t in load("strudel") if t.get("audio") and (ROOT / "assets" / "audio" / t["audio"]).exists()]
    tracks.sort(key=lambda t: t["slug"])
    t = tracks[len(st["history"]) % len(tracks)]
    return t, ROOT / "assets" / "audio" / t["audio"]


# ---------------------------------------------------------------- 文章
def wrap(text, n):
    out, line = [], ""
    for ch in text:
        line += ch
        if len(line) >= n:
            out.append(line)
            line = ""
    if line:
        out.append(line)
    return out


def captions(kind, it, track, video_url):
    label, _, cta, page = KINDS[kind]
    title = it["title"]
    note = it.get("note", "")
    ai = kind in ("design", "art")

    def link(src):
        return f"{SITE}/{page}?utm_source={src}&utm_medium=social&utm_campaign=daily"

    tags = {
        "design": "#オリジナルTシャツ #カッティングシート #Tシャツデザイン #CUTPRESS",
        "anim": "#モーショングラフィックス #Remotion #オリジナルTシャツ #CUTPRESS",
        "art": "#AIアート #ちぎり絵 #デジタルアート #CUTPRESS",
        "shader": "#シェーダー #GLSL #ジェネラティブアート #CUTPRESS",
    }[kind]
    music_line = f"音楽：{track['title']}（Strudel で作曲）"
    ai_line = "※AIを使って制作しています" if ai else ""
    short_note = note if len(note) <= 70 else note[:68] + "…"

    threads = "\n".join(x for x in [
        f"今日の{label}「{title}」", "", short_note, "", cta, link("threads"), "", music_line, ai_line] if x is not None).strip()
    instagram = "\n".join(x for x in [
        f"今日の{label}「{title}」", "", note, "", cta, "サイトはプロフィールのリンクから → cutpress.net", "",
        music_line, ai_line, "", tags]).strip()
    x_note = note if len(note) <= 50 else note[:48] + "…"
    x = "\n".join(v for v in [f"今日の{label}「{title}」", x_note, link("x"), "#CUTPRESS" + (" #AIアート" if ai else "")] if v)
    tiktok = f"今日の{label}「{title}」{('　' + short_note) if short_note else ''}　サイトはプロフィールから {tags}"
    return {"threads": threads, "instagram": instagram, "x": x, "tiktok": tiktok[:2000], "link": link("tiktok"),
            "ai": ai, "video_url": video_url}


# ---------------------------------------------------------------- 動画
def frame_png(kind, it, path):
    """動画の上に重ねる文字と枠（中央の 1080x1080 は透明）"""
    from PIL import Image, ImageDraw
    label = KINDS[kind][0]
    im = Image.new("RGBA", (W, H), BG + (255,))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 420, W, 1500], fill=(0, 0, 0, 0))
    d.text((72, 120), "CUTPRESS", font=font(84), fill=INK)
    d.rectangle([72, 236, 72 + 120, 242], fill=ACCENT)
    d.text((72, 278), f"今日の{label}　No.{it['no']:03d}", font=font(40, False), fill=(169, 165, 156))
    y = 1550
    for ln in wrap(it["title"], 14)[:2]:
        d.text((72, y), ln, font=font(66), fill=INK)
        y += 86
    d.text((72, 1770), "cutpress.net", font=font(46), fill=ACCENT)
    d.text((72, 1832), "オリジナルTシャツと、毎日の作品", font=font(32, False), fill=(169, 165, 156))
    im.save(path)


def render(kind, it, track_path, out):
    from PIL import Image
    src, is_video = media_path(kind, it)
    tmp = OUTDIR / "_frame.png"
    frame_png(kind, it, tmp)
    if is_video:
        vin = ["-stream_loop", "-1", "-i", str(src)]
        center = "[0:v]scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,fps=30,setsar=1[c]"
    else:
        # 正方形に切って、ゆっくり寄る
        sq = OUTDIR / "_sq.jpg"
        im = Image.open(src).convert("RGB")
        s = min(im.size)
        im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2)).resize((1620, 1620)).save(sq, quality=92)
        vin = ["-loop", "1", "-framerate", "30", "-i", str(sq)]
        n = SEC * 30
        center = (f"[0:v]scale=1620:1620,zoompan=z='1+0.12*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
                  f":d={n}:s=1080x1080:fps=30,setsar=1[c]")
    fc = (center + ";[1:v][c]overlay=0:420[v0];[v0][2:v]overlay=0:0[v];"
          f"[3:a]atrim=start=20:duration={SEC},asetpts=N/SR/TB,afade=t=in:d=0.6,afade=t=out:st={SEC - 1.5}:d=1.5,volume=0.9[a]")
    # 背景色の板（0番の下に敷く）と、文字の枠（上に重ねる）
    cmd = (["ffmpeg", "-y", "-loglevel", "error"] + vin +
           ["-f", "lavfi", "-i", f"color=c=0x171819:s={W}x{H}:r=30:d={SEC}",
            "-loop", "1", "-framerate", "30", "-i", str(tmp),
            "-i", str(track_path),
            "-filter_complex", fc, "-map", "[v]", "-map", "[a]", "-t", str(SEC),
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-r", "30",
            "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(out)])
    subprocess.run(cmd, check=True)
    tmp.unlink(missing_ok=True)
    (OUTDIR / "_sq.jpg").unlink(missing_ok=True)


def make():
    OUTDIR.mkdir(parents=True, exist_ok=True)
    st = state()
    if st.get("today", {}).get("date") == TODAY.isoformat():
        print("今日の分は作成済み")
        return
    kind, it = pick(st)
    track, tpath = music(st)
    name = f"promo-{TODAY.strftime('%Y%m%d')}.mp4"
    render(kind, it, tpath, OUTDIR / name)
    cap = captions(kind, it, track, f"{SITE}/assets/promo/{name}")
    st["today"] = {"date": TODAY.isoformat(), "kind": kind, "no": it["no"], "title": it["title"],
                   "file": name, "captions": cap, "posted": {}}
    st["history"].append({"date": TODAY.isoformat(), "kind": kind, "no": it["no"]})
    # 古い動画は14日分だけ残す
    keep = {f"promo-{(TODAY - timedelta(days=i)).strftime('%Y%m%d')}.mp4" for i in range(14)}
    for f in OUTDIR.glob("promo-*.mp4"):
        if f.name not in keep:
            f.unlink()
    STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding="utf-8")
    print("作成:", name, kind, it["title"])


# ---------------------------------------------------------------- 投稿
def http(method, url, data=None, headers=None):
    import urllib.request
    body = urllib.parse.urlencode(data).encode() if isinstance(data, dict) else data
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode() or "{}")


def wait_url(url, tries=40):
    import urllib.request
    for _ in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=20) as r:
                if r.status == 200 and "video" in r.headers.get("content-type", ""):
                    return True
        except Exception:
            pass
        time.sleep(15)
    return False


def post_threads(c):
    tok = os.environ.get("THREADS_TOKEN")
    if not tok:
        return "skip"
    base = "https://graph.threads.net/v1.0/me"
    cid = http("POST", f"{base}/threads", {"media_type": "VIDEO", "video_url": c["video_url"], "text": c["threads"], "access_token": tok})["id"]
    for _ in range(40):
        s = http("GET", f"https://graph.threads.net/v1.0/{cid}?fields=status,error_message&access_token={tok}")
        if s.get("status") == "FINISHED":
            break
        if s.get("status") == "ERROR":
            raise RuntimeError(s.get("error_message"))
        time.sleep(10)
    return http("POST", f"{base}/threads_publish", {"creation_id": cid, "access_token": tok}).get("id")


def post_instagram(c):
    tok = os.environ.get("IG_TOKEN")
    if not tok:
        return "skip"
    base = os.environ.get("IG_API_BASE") or "https://graph.instagram.com/v21.0"
    uid = os.environ.get("IG_USER_ID") or "me"
    cid = http("POST", f"{base}/{uid}/media", {"media_type": "REELS", "video_url": c["video_url"], "caption": c["instagram"],
                                               "share_to_feed": "true", "access_token": tok})["id"]
    for _ in range(60):
        s = http("GET", f"{base}/{cid}?fields=status_code&access_token={tok}")
        if s.get("status_code") == "FINISHED":
            break
        if s.get("status_code") == "ERROR":
            raise RuntimeError("Instagram が動画を受け付けませんでした")
        time.sleep(10)
    return http("POST", f"{base}/{uid}/media_publish", {"creation_id": cid, "access_token": tok}).get("id")


def post_x(c):
    keys = [os.environ.get(k) for k in ("X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_SECRET")]
    if not all(keys):
        return "skip"
    from requests_oauthlib import OAuth1Session
    s = OAuth1Session(keys[0], client_secret=keys[1], resource_owner_key=keys[2], resource_owner_secret=keys[3])
    r = s.post("https://api.x.com/2/tweets", json={"text": c["x"]}, timeout=60)
    if r.status_code >= 300:
        raise RuntimeError(f"X {r.status_code} {r.text[:200]}")
    return r.json()["data"]["id"]


def post():
    st = state()
    t = st.get("today")
    if not t or t["date"] != TODAY.isoformat():
        print("今日の動画がありません")
        return
    c = t["captions"]
    if not wait_url(c["video_url"]):
        print("::warning::動画がまだサイトに出ていないので、今日は投稿しません")
        return
    failed = False
    for name, fn in (("threads", post_threads), ("instagram", post_instagram), ("x", post_x)):
        if t["posted"].get(name):
            continue
        try:
            r = fn(c)
            if r != "skip":
                t["posted"][name] = r
            print(name, r)
        except Exception as e:
            failed = True
            print(f"::warning::{name} に投稿できませんでした: {e}")
    STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding="utf-8")
    if failed:
        sys.exit(0)


if __name__ == "__main__":
    {"make": make, "post": post}[sys.argv[1]]()
