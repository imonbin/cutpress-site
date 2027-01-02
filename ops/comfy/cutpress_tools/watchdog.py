#!/usr/bin/env python3
"""CUTPRESS watchdog: the server stops itself when the site has gone quiet.

The studio (cutpress.net) checks the server every 10 minutes and leaves a heartbeat.
When that heartbeat stops (site down, Vast API key revoked, tunnel broken), nobody would
stop the billing, so this process stops its own instance with the per-instance key that
Vast puts in every container (CONTAINER_ID / CONTAINER_API_KEY). It can only act on itself.

Started by supervisor (see provision.sh). Uses only the standard library.
  CUTPRESS_WATCHDOG_HOURS  hours without a heartbeat before stopping (default 3, 0 = off)
"""

import json
import os
import time
import urllib.request

HEARTBEAT = os.environ.get("CUTPRESS_HEARTBEAT", "/workspace/.cutpress_heartbeat")
ENV_FILE = "/workspace/.cutpress_env"


def setting(name):
    """Process environment, then the files where Vast and provision.sh keep variables."""
    if os.environ.get(name):
        return os.environ[name]
    for path, sep in ((ENV_FILE, "\n"), ("/etc/environment", "\n"), ("/proc/1/environ", "\0")):
        try:
            with open(path, encoding="utf-8", errors="replace") as f:
                for line in f.read().split(sep):
                    k, _, v = line.strip().partition("=")
                    if k == name and v:
                        return v.strip().strip('"').strip("'")
        except OSError:
            pass
    return ""


def read_heartbeat():
    try:
        with open(HEARTBEAT, encoding="utf-8") as f:
            b = json.load(f)
        return float(b.get("at") or 0), float(b.get("until") or 0)
    except (OSError, ValueError, TypeError, AttributeError):
        return 0.0, 0.0


def reason_to_stop(now, started, at, until, hours):
    """Why the server should stop now, or None. A heartbeat from before this start is ignored."""
    if hours <= 0:
        return None
    if at >= started and until and now > until:
        return "time limit set by the site has passed"
    if now - max(started, at) > hours * 3600:
        return "no heartbeat from the site for %g hours" % hours
    return None


def stop_self():
    iid = setting("CONTAINER_ID") or setting("VAST_CONTAINERLABEL").split(".")[-1]
    key = setting("CONTAINER_API_KEY")
    if not iid.isdigit() or not key:
        raise RuntimeError("CONTAINER_ID / CONTAINER_API_KEY not found")
    req = urllib.request.Request(
        "https://console.vast.ai/api/v0/instances/%s/" % iid, method="PUT",
        data=json.dumps({"state": "stopped"}).encode(),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "User-Agent": "cutpress-watchdog/1.0"})
    with urllib.request.urlopen(req, timeout=30) as res:
        body = json.loads(res.read() or b"{}")
    if body.get("success") is False:
        raise RuntimeError(str(body)[:200])


def main():
    started = time.time()
    try:
        hours = float(setting("CUTPRESS_WATCHDOG_HOURS") or 3)
    except ValueError:
        hours = 3.0
    have = bool(setting("CONTAINER_API_KEY"))
    print("watchdog: started, limit %g h, instance key %s" % (hours, "found" if have else "MISSING"), flush=True)
    while True:
        why = reason_to_stop(time.time(), started, *read_heartbeat(), hours)
        if why:
            print("watchdog: stopping this instance: " + why, flush=True)
            try:
                stop_self()
            except Exception as e:  # noqa: BLE001  keep trying every 5 minutes
                print("watchdog: stop failed: %s" % e, flush=True)
        time.sleep(300)


if __name__ == "__main__":
    main()
