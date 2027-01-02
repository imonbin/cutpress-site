"""CUTPRESS tools for ComfyUI.

Adds a few HTTP routes to ComfyUI so the CUTPRESS studio (cutpress.net/admin/studio)
can manage models from an iPhone:

  GET  /cutpress/models     -> files in each model folder + free disk space
  POST /cutpress/download   -> {"url", "folder", "filename"?}  start a background download
  GET  /cutpress/downloads  -> progress of downloads
  POST /cutpress/delete     -> {"folder", "name"}  delete one model file
  POST /cutpress/node       -> {"url"}  git clone a custom node from GitHub (+ its requirements)
  POST /cutpress/restart    -> restart ComfyUI (supervisor), to load new nodes
  GET  /cutpress/version    -> installed / latest ComfyUI version + progress of an update
  POST /cutpress/update     -> {"nodes"?}  update ComfyUI to the latest stable release (updater.py)
  POST /cutpress/rollback   -> go back to the version before the last update
  POST /cutpress/heartbeat  -> {"until"?}  the site is watching (see watchdog.py)

ComfyUI itself sits behind Cloudflare Access, so only the studio (service token)
and the owner can reach these routes.

Tokens are read from the server's environment or /workspace/.cutpress_env, never sent from the site:
  HF_TOKEN       Hugging Face (gated repos such as LTX-2.5)
  CIVITAI_TOKEN  Civitai
"""

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import uuid

from aiohttp import web

import folder_paths
from server import PromptServer

from . import updater

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

FOLDERS = [
    "checkpoints", "loras", "diffusion_models", "text_encoders", "vae",
    "latent_upscale_models", "upscale_models", "clip_vision", "controlnet", "embeddings",
]
EXTS = (".safetensors", ".ckpt", ".pt", ".pth", ".bin", ".gguf", ".sft")
JOBS = {}
LOCK = threading.Lock()


def folder_dir(folder):
    if folder not in FOLDERS:
        raise ValueError("unknown folder")
    try:
        paths = folder_paths.get_folder_paths(folder)
        if paths:
            os.makedirs(paths[0], exist_ok=True)
            return paths[0]
    except Exception:
        pass
    d = os.path.join(folder_paths.models_dir, folder)
    os.makedirs(d, exist_ok=True)
    return d


def safe_name(name):
    name = os.path.basename(urllib.parse.unquote(name or "")).strip()
    name = re.sub(r"[^\w.\-+ ()]", "_", name)
    return name[:200]


def list_folder(folder):
    out = []
    try:
        base = folder_dir(folder)
    except Exception:
        return out
    for root, _dirs, files in os.walk(base, followlinks=True):
        for f in files:
            if f.lower().endswith(EXTS):
                p = os.path.join(root, f)
                rel = os.path.relpath(p, base).replace(os.sep, "/")
                try:
                    size = os.path.getsize(p)
                except OSError:
                    size = 0
                out.append({"name": rel, "size": size})
    return sorted(out, key=lambda x: x["name"].lower())


ENV_FILE = "/workspace/.cutpress_env"


def token(name):
    """Token from the process environment, or from /workspace/.cutpress_env (KEY=value lines)."""
    if os.environ.get(name):
        return os.environ[name]
    try:
        with open(ENV_FILE) as f:
            for line in f:
                k, _, v = line.strip().partition("=")
                if k == name and v:
                    return v.strip().strip('"')
    except OSError:
        pass
    return ""


def add_auth(url):
    host = urllib.parse.urlparse(url).hostname or ""
    headers = {"User-Agent": "cutpress-tools/1.0"}
    if host.endswith("huggingface.co") and token("HF_TOKEN"):
        headers["Authorization"] = "Bearer " + token("HF_TOKEN")
    if host.endswith("civitai.com") and token("CIVITAI_TOKEN"):
        sep = "&" if "?" in url else "?"
        url = url + sep + "token=" + urllib.parse.quote(token("CIVITAI_TOKEN"))
    # Hugging Face の「blob」ページの URL を、ファイル本体の URL に直す
    if host.endswith("huggingface.co") and "/blob/" in url:
        url = url.replace("/blob/", "/resolve/", 1)
    return url, headers


def run_download(job_id, url, folder, filename):
    job = JOBS[job_id]
    tmp = None
    try:
        real_url, headers = add_auth(url)
        req = urllib.request.Request(real_url, headers=headers)
        with urllib.request.urlopen(req, timeout=60) as res:
            if not filename:
                cd = res.headers.get("Content-Disposition") or ""
                m = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", cd)
                filename = safe_name(m.group(1) if m else urllib.parse.urlparse(res.geturl()).path)
            if not filename or not filename.lower().endswith(EXTS):
                raise ValueError("model file name must end with " + "/".join(EXTS) + " (got %r)" % filename)
            dest = os.path.join(folder_dir(folder), filename)
            job["filename"] = filename
            if os.path.exists(dest):
                job.update(state="done", note="already exists", done=os.path.getsize(dest), total=os.path.getsize(dest))
                return
            total = int(res.headers.get("Content-Length") or 0)
            free = shutil.disk_usage(folder_dir(folder)).free
            if total and total > free - 2 * 1024 ** 3:
                raise ValueError("not enough disk space: need %.1f GB, free %.1f GB" % (total / 1e9, free / 1e9))
            job["total"] = total
            tmp = dest + ".part"
            with open(tmp, "wb") as f:
                while True:
                    if job.get("cancel"):
                        raise ValueError("cancelled")
                    chunk = res.read(8 * 1024 * 1024)
                    if not chunk:
                        break
                    f.write(chunk)
                    job["done"] += len(chunk)
            os.replace(tmp, dest)
            tmp = None
            job["state"] = "done"
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "401" in msg or "403" in msg:
            msg += " (gated or private: accept the license on the model page and set HF_TOKEN / CIVITAI_TOKEN on the server)"
        job.update(state="error", error=msg[:500])
    finally:
        if tmp and os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass
        job["finished"] = time.time()


routes = PromptServer.instance.routes


@routes.get("/cutpress/models")
async def models(_request):
    du = shutil.disk_usage(folder_paths.models_dir)
    return web.json_response({
        "ok": True,
        "folders": {f: list_folder(f) for f in FOLDERS},
        "disk": {"free": du.free, "total": du.total},
        "tokens": {"hf": bool(token("HF_TOKEN")), "civitai": bool(token("CIVITAI_TOKEN"))},
        "nodes": list_nodes(),
    })


@routes.post("/cutpress/download")
async def download(request):
    b = await request.json()
    url = str(b.get("url") or "").strip()
    folder = str(b.get("folder") or "")
    if not url.startswith("https://"):
        return web.json_response({"ok": False, "error": "URL must start with https://"}, status=400)
    if folder not in FOLDERS:
        return web.json_response({"ok": False, "error": "unknown folder"}, status=400)
    filename = safe_name(b.get("filename") or "")
    job_id = uuid.uuid4().hex[:10]
    with LOCK:
        JOBS[job_id] = {"id": job_id, "url": url.split("?")[0], "folder": folder, "filename": filename,
                        "state": "running", "done": 0, "total": 0, "started": time.time()}
    threading.Thread(target=run_download, args=(job_id, url, folder, filename), daemon=True).start()
    return web.json_response({"ok": True, "id": job_id})


@routes.get("/cutpress/downloads")
async def downloads(_request):
    items = sorted(JOBS.values(), key=lambda j: -j["started"])[:30]
    return web.json_response({"ok": True, "downloads": items})


@routes.post("/cutpress/cancel")
async def cancel(request):
    b = await request.json()
    job = JOBS.get(str(b.get("id") or ""))
    if job:
        job["cancel"] = True
    return web.json_response({"ok": True})


@routes.post("/cutpress/delete")
async def delete(request):
    b = await request.json()
    folder = str(b.get("folder") or "")
    name = str(b.get("name") or "")
    if folder not in FOLDERS or not name or ".." in name.split("/"):
        return web.json_response({"ok": False, "error": "bad request"}, status=400)
    base = os.path.realpath(folder_dir(folder))
    p = os.path.realpath(os.path.join(base, name))
    if not p.startswith(base + os.sep) or not os.path.isfile(p):
        return web.json_response({"ok": False, "error": "not found"}, status=404)
    os.remove(p)
    return web.json_response({"ok": True})


# ---------- custom nodes ----------
NODES_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def list_nodes():
    try:
        return sorted(d for d in os.listdir(NODES_DIR)
                      if os.path.isdir(os.path.join(NODES_DIR, d)) and not d.startswith((".", "__")))
    except OSError:
        return []


@routes.post("/cutpress/node")
async def add_node(request):
    b = await request.json()
    url = str(b.get("url") or "").strip().rstrip("/")
    m = re.fullmatch(r"https://github\.com/([\w.\-]+)/([\w.\-]+?)(?:\.git)?", url)
    if not m:
        return web.json_response({"ok": False, "error": "GitHub のリポジトリの URL（https://github.com/作者/名前）を貼ってください"}, status=400)
    name = m.group(2)
    dest = os.path.join(NODES_DIR, name)

    def work():
        if os.path.isdir(os.path.join(dest, ".git")):
            subprocess.run(["git", "-C", dest, "pull", "--ff-only", "-q"], timeout=300, check=False)
            note = "更新しました（もう入っていました）"
        else:
            r = subprocess.run(["git", "clone", "-q", "--depth", "1", url + ".git", dest], capture_output=True, text=True, timeout=600)
            if r.returncode != 0:
                raise RuntimeError("git clone に失敗しました: " + (r.stderr or "")[-300:])
            note = "入れました：" + name
        req = os.path.join(dest, "requirements.txt")
        if os.path.exists(req):
            r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", req], capture_output=True, text=True, timeout=1500)
            if r.returncode != 0:
                note += "（必要な部品の一部が入りませんでした: " + (r.stderr or "")[-200:] + "）"
        return note

    try:
        note = await asyncio.get_running_loop().run_in_executor(None, work)
    except Exception as e:  # noqa: BLE001
        return web.json_response({"ok": False, "error": str(e)[:500]}, status=500)
    return web.json_response({"ok": True, "note": note, "name": name})


def comfy_service():
    """Name of the supervisor program that runs ComfyUI, or ""."""
    try:
        out = subprocess.run(["supervisorctl", "status"], capture_output=True, text=True, timeout=20).stdout
        for line in out.splitlines():
            if line.strip() and "comfy" in line.split()[0].lower():
                return line.split()[0]
    except Exception:  # noqa: BLE001
        pass
    return ""


@routes.post("/cutpress/restart")
async def restart(_request):
    if update_running():
        return web.json_response({"ok": False, "error": "アップデート中です。終わるまで待ってください"}, status=409)
    svc = comfy_service()
    if svc:
        subprocess.Popen(["sh", "-c", "sleep 1; supervisorctl restart " + svc], start_new_session=True)
    else:
        # supervisor が無いとき：自分自身を起動し直す（ComfyUI-Manager と同じやり方）
        def again():
            time.sleep(1)
            os.execv(sys.executable, [sys.executable] + sys.argv)
        threading.Thread(target=again, daemon=True).start()
    return web.json_response({"ok": True, "via": svc or "execv"})


# ---------- ComfyUI update ----------
COMFY_DIR = os.path.dirname(NODES_DIR)
LATEST = {"tag": None, "at": 0.0}


def update_running():
    """True while updater.py is at work (a dead process does not block the next update)."""
    st = updater.load_state()
    if st.get("state") != "running":
        return False
    try:
        os.kill(int(st["pid"]), 0)
    except (KeyError, OSError, TypeError, ValueError):
        return False
    return time.time() - st.get("time", 0) < 3600


def version_info():
    if time.time() - LATEST["at"] > 600:
        try:
            LATEST.update(tag=updater.latest_tag(COMFY_DIR), at=time.time())
        except Exception:  # noqa: BLE001  offline: show what we know
            pass
    cur, tag = updater.current_version(COMFY_DIR), LATEST["tag"]
    a, b = updater.version_tuple(cur), updater.version_tuple(tag)
    st = updater.load_state()
    running = update_running()
    if st.get("state") == "running" and not running:
        st.update(state="failed", step="", note="アップデートが途中で止まりました。「前の版に戻す」を試してください")
    return {"ok": True, "current": cur, "latest": tag, "newer": bool(a and b and b > a), "running": running,
            "state": st.get("state"), "step": st.get("step"), "note": st.get("note"), "time": st.get("time"),
            "previous": (st.get("prev") or {}).get("version"), "canRollback": bool((st.get("prev") or {}).get("ref")) and not running}


@routes.get("/cutpress/version")
async def version(_request):
    return web.json_response(await asyncio.get_running_loop().run_in_executor(None, version_info))


def start_updater(action, nodes=False):
    if update_running():
        return "アップデート中です"
    q = PromptServer.instance.prompt_queue
    if q.get_tasks_remaining() > 0:
        return "生成中のものがあります。終わってから押してください"
    if any(j["state"] == "running" for j in JOBS.values()):
        return "モデルのダウンロード中です。終わってから押してください"
    svc = comfy_service()
    if not svc:
        return "このサーバーでは自動で再起動できないため、ここからは更新できません"
    cmd = [sys.executable, os.path.abspath(updater.__file__), action, "--comfy", COMFY_DIR,
           "--port", str(PromptServer.instance.port), "--service", svc]
    if nodes:
        cmd.append("--nodes")
    # A session of its own, so restarting ComfyUI does not take the updater down with it
    # (state first: the updater replaces pid with its own as soon as it starts)
    updater.save_state(state="running", step="準備中", note="", pid=os.getpid())
    with open("/workspace/cutpress_update.log", "ab") as log:
        subprocess.Popen(cmd, start_new_session=True, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    return ""


async def updater_route(action, nodes=False):
    err = await asyncio.get_running_loop().run_in_executor(None, start_updater, action, nodes)
    return web.json_response({"ok": False, "error": err}, status=409) if err else web.json_response({"ok": True})


@routes.post("/cutpress/update")
async def update(request):
    b = await request.json()
    return await updater_route("update", bool(b.get("nodes")))


@routes.post("/cutpress/rollback")
async def rollback(_request):
    return await updater_route("rollback")


# ---------- heartbeat ----------
@routes.post("/cutpress/heartbeat")
async def heartbeat(request):
    b = await request.json()
    until = b.get("until")
    with open("/workspace/.cutpress_heartbeat.tmp", "w") as f:
        json.dump({"at": time.time(), "until": until / 1000 if isinstance(until, (int, float)) else 0}, f)
    os.replace("/workspace/.cutpress_heartbeat.tmp", "/workspace/.cutpress_heartbeat")
    return web.json_response({"ok": True})
