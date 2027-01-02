#!/usr/bin/env python3
"""Update ComfyUI to the latest stable release, and put the old one back if it does not start.

Runs as a separate process (started by /cutpress/update), because ComfyUI itself is
restarted on the way. Progress goes to STATE_FILE, which /cutpress/version returns.

  updater.py update   --comfy DIR --port N --service NAME [--nodes]
  updater.py rollback --comfy DIR --port N --service NAME
"""

import argparse
import importlib.metadata
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

STATE_FILE = os.environ.get("CUTPRESS_UPDATE_STATE", "/workspace/.cutpress_update.json")
HEALTH_SECONDS = int(os.environ.get("CUTPRESS_HEALTH_SECONDS", "420"))
TAG = re.compile(r"v(\d+)\.(\d+)\.(\d+)")


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_state(**kw):
    st = load_state()
    st.update(kw, time=time.time())
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False)
    os.replace(tmp, STATE_FILE)


def run(cmd, timeout=600, check=True):
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError("%s: %s" % (" ".join(cmd[:6]), (r.stderr or r.stdout or "")[-400:].strip()))
    return r.stdout.strip()


def git(d, *args, timeout=300, check=True):
    return run(["git", "-c", "safe.directory=*", "-C", d, *args], timeout=timeout, check=check)


def version_tuple(s):
    m = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", str(s or "").strip())
    return tuple(int(x) for x in m.groups()) if m else None


def latest_tag(d):
    """Newest vX.Y.Z tag on the remote (pre-releases and other tags are skipped)."""
    out = git(d, "ls-remote", "--tags", "--refs", "origin", timeout=60)
    tags = [line.rsplit("/", 1)[-1] for line in out.splitlines()]
    tags = [t for t in tags if TAG.fullmatch(t)]
    return max(tags, key=version_tuple) if tags else None


def current_version(d):
    try:
        with open(os.path.join(d, "comfyui_version.py"), encoding="utf-8") as f:
            m = re.search(r'__version__\s*=\s*"([^"]+)"', f.read())
        return m.group(1) if m else None
    except OSError:
        return None


def head_ref(d):
    """Branch name when on a branch, commit when detached."""
    return git(d, "symbolic-ref", "-q", "--short", "HEAD", check=False) or git(d, "rev-parse", "HEAD")


def pip_install(req):
    """Install requirements without letting pip swap the GPU build of torch."""
    if not os.path.exists(req):
        return
    pins = []
    for name in ("torch", "torchvision", "torchaudio"):
        try:
            pins.append("%s==%s" % (name, importlib.metadata.version(name)))
        except importlib.metadata.PackageNotFoundError:
            pass
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
        f.write("\n".join(pins) + "\n")
    try:
        run([sys.executable, "-m", "pip", "install", "-q", "-r", req, "-c", f.name], timeout=1800)
    finally:
        os.remove(f.name)


def fetch_json(port, path, timeout=20):
    with urllib.request.urlopen("http://127.0.0.1:%d%s" % (port, path), timeout=timeout) as r:
        return json.loads(r.read())


def node_classes(port):
    try:
        return set(fetch_json(port, "/object_info", 90))
    except Exception:  # noqa: BLE001
        return set()


def restart_and_check(a, want):
    """Restart ComfyUI and wait until it answers with the wanted version and our own routes."""
    run(["supervisorctl", "restart", a.service], timeout=180, check=False)
    end = time.time() + HEALTH_SECONDS
    last = "no answer"
    while time.time() < end:
        try:
            got = fetch_json(a.port, "/system_stats").get("system", {}).get("comfyui_version")
            fetch_json(a.port, "/cutpress/models", 60)
            if want is None or version_tuple(got) == version_tuple(want):
                return None
            last = "version is %s, expected %s" % (got, want)
        except Exception as e:  # noqa: BLE001
            last = str(e)[:200]
        time.sleep(5)
    return last


def restore(a, prev):
    git(a.comfy, "checkout", "-q", prev["ref"])
    for name, sha in (prev.get("nodes") or {}).items():
        d = os.path.join(a.comfy, "custom_nodes", name)
        if os.path.isdir(os.path.join(d, ".git")):
            git(d, "reset", "-q", "--hard", sha)
            pip_install(os.path.join(d, "requirements.txt"))
    pip_install(os.path.join(a.comfy, "requirements.txt"))


def update_nodes(a, prev):
    """Fast-forward every custom node. Skips the ones that cannot be updated cleanly."""
    base = os.path.join(a.comfy, "custom_nodes")
    skipped = []
    for name in sorted(os.listdir(base)):
        d = os.path.join(base, name)
        if not os.path.isdir(os.path.join(d, ".git")):
            continue
        try:
            if git(d, "status", "--porcelain", "--untracked-files=no"):
                raise RuntimeError("local changes")
            old = git(d, "rev-parse", "HEAD")
            git(d, "pull", "-q", "--ff-only")
        except (RuntimeError, subprocess.TimeoutExpired):
            skipped.append(name)
            continue
        if git(d, "rev-parse", "HEAD") != old:
            prev["nodes"][name] = old
            save_state(prev=prev)
            pip_install(os.path.join(d, "requirements.txt"))
    return skipped


def do_update(a):
    cur, latest = current_version(a.comfy), latest_tag(a.comfy)
    if not latest:
        raise RuntimeError("最新版の番号を調べられませんでした")
    core = version_tuple(cur) is None or version_tuple(latest) > version_tuple(cur)
    if not core and not a.nodes:
        save_state(state="done", step="", note="もう最新版です（%s）" % cur)
        return
    if git(a.comfy, "status", "--porcelain", "--untracked-files=no"):
        raise RuntimeError("ComfyUI 本体のファイルが手で変更されているため、更新を中止しました（何も変えていません）")
    if shutil.disk_usage(a.comfy).free < 3 * 1024 ** 3:
        raise RuntimeError("ディスクの空きが 3GB 未満のため、更新を中止しました（何も変えていません）")
    before = node_classes(a.port)
    prev = {"ref": head_ref(a.comfy), "version": cur, "nodes": {}}
    target = latest if core else cur
    save_state(prev=prev, to=target, step="ダウンロード中")
    skipped = []
    try:
        if core:
            git(a.comfy, "fetch", "-q", "--depth", "1", "origin", "refs/tags/%s:refs/tags/%s" % (latest, latest), timeout=900)
            git(a.comfy, "checkout", "-q", latest)
            save_state(step="必要な部品を入れています")
            pip_install(os.path.join(a.comfy, "requirements.txt"))
        if a.nodes:
            save_state(step="ノードを更新しています")
            skipped = update_nodes(a, prev)
        save_state(step="再起動して確認しています")
        bad = restart_and_check(a, target if version_tuple(target) else None)
        if bad:
            raise RuntimeError("新しい版が起動しませんでした：" + bad)
    except Exception as e:  # noqa: BLE001
        save_state(step="元の版に戻しています")
        restore(a, prev)
        bad = restart_and_check(a, None)
        save_state(state="failed" if bad else "rolled_back", step="", prev=None,
                   note=str(e)[:400] + ("／元の版も起動しません：" + bad if bad else "／元の版（%s）に戻しました" % cur))
        return
    lost = sorted(before - node_classes(a.port)) if before else []
    note = "更新しました：%s → %s" % (cur, target) if core else "ノードを更新しました（ComfyUI は %s のまま）" % cur
    if skipped:
        note += "／更新できなかったノード：" + "、".join(skipped[:10])
    if lost:
        note += "／使えなくなった機能 %d 個：%s（困るときは「前の版に戻す」）" % (len(lost), "、".join(lost[:8]))
    save_state(state="done", step="", note=note)


def do_rollback(a):
    prev = load_state().get("prev")
    if not prev or not prev.get("ref"):
        raise RuntimeError("戻せる前の版がありません")
    save_state(step="前の版に戻しています")
    restore(a, prev)
    bad = restart_and_check(a, None)
    if bad:
        raise RuntimeError("戻しましたが起動しません：" + bad)
    save_state(state="done", step="", prev=None, note="前の版（%s）に戻しました" % prev.get("version"))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["update", "rollback"])
    p.add_argument("--comfy", required=True)
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--service", required=True)
    p.add_argument("--nodes", action="store_true")
    a = p.parse_args()
    save_state(state="running", step="準備中", note="", pid=os.getpid())
    try:
        do_update(a) if a.action == "update" else do_rollback(a)
    except Exception as e:  # noqa: BLE001
        save_state(state="failed", step="", note=str(e)[:500])


if __name__ == "__main__":
    main()
