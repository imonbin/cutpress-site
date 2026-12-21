"""CUTPRESS tools for ComfyUI.

Adds a few HTTP routes to ComfyUI so the CUTPRESS studio (cutpress.net/admin/studio)
can manage models from an iPhone:

  GET  /cutpress/models     -> files in each model folder + free disk space
  POST /cutpress/download   -> {"url", "folder", "filename"?}  start a background download
  GET  /cutpress/downloads  -> progress of downloads
  POST /cutpress/delete     -> {"folder", "name"}  delete one model file

ComfyUI itself sits behind Cloudflare Access, so only the studio (service token)
and the owner can reach these routes.

Tokens are read from the server's environment or /workspace/.cutpress_env, never sent from the site:
  HF_TOKEN       Hugging Face (gated repos such as LTX-2.5)
  CIVITAI_TOKEN  Civitai
"""

import os
import re
import shutil
import threading
import time
import urllib.parse
import urllib.request
import uuid

from aiohttp import web

import folder_paths
from server import PromptServer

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
