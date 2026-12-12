# CUTPRESS shared AI operating rules

Applies to ChatGPT, Claude, Muse and all automated contributors.
- Fetch latest main before editing. Use a unique task branch and pull request; never force-push main.
- Preserve unrelated changes and existing assets. On conflict, stop and reconcile against latest main.
- Music: use unique slug; add assets/audio/<slug>.mp3 and data/strudel/<slug>.js, then merge a single entry into data/strudel.json. Never replace the catalog with a stale copy.
- Verify audio is a real playable MP3, not a pointer or placeholder. Commit audio, code and catalog together. If binary transfer is unavailable, do not publish a broken entry.
- Run the existing build and validate changed links before merge. After merge verify Cloudflare production deployment and live audio URL on https://cutpress.net.
- Report commit SHA, deployment status and any unverified steps. Never claim publication without evidence.
- Do not change deployment configuration, secrets or unrelated files without explicit authorization.
