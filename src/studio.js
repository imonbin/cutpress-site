// CUTPRESS スタジオ（/admin/studio）
// Vast.ai の GPU サーバーのオン・オフと、その上の ComfyUI での画像・動画の生成を、
// カットプレスのサイトから操作する。管理ページと同じ合言葉（ADMIN_KEY）で入る。
//
// Cloudflare の「変数とシークレット」に登録するもの（コードには書かない）
//   VAST_API_KEY        … Vast.ai の API キー（必須）
//   VAST_INSTANCE_ID    … 操作するインスタンスの番号（省略可。省略すると、ラベルが cutpress の
//                          インスタンス → それも無ければいちばん新しいインスタンスを使う）
//   COMFY_URL           … ComfyUI の固定URL（例 https://comfy.cutpress.net）
//   CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET
//                       … ComfyUI の URL に Cloudflare Access をかけたときのサービストークン（推奨）
//   COMFY_TOKEN         … ComfyUI 側がトークン認証のときだけ（Authorization: Bearer で送る）
//   STUDIO_IDLE_MIN     … 何分使わなければ自動で止めるか（省略時 30）
//
// 生成した画像・動画は KV（ORDERS）に studio: で始まる名前で保存するので、
// Vast を止めたり作り直したりしても、サイトの一覧に残る。

import { FLUX2_KLEIN_LEAN, LTX25_T2V } from "./studio-workflows.js";

const VAST_HOST = "https://console.vast.ai";
const VAST = VAST_HOST + "/api/v0";
const P = "studio:";
const MAX_FILE = 24 * 1024 * 1024; // KV の1件の上限（25MiB）より少し小さく

// ---------- 生成のひな形 ----------
const SIZES = {
  image: { wide: [1280, 720], tall: [720, 1280], square: [1024, 1024] },
  video: { wide: [672, 384], tall: [384, 672], square: [512, 512] },
};

const PRESETS = {
  image: {
    label: "画像（FLUX.2 Klein 4B・速い）",
    kind: "image",
    build(o) {
      const w = clone(FLUX2_KLEIN_LEAN);
      const [x, y] = SIZES.image[o.aspect] || SIZES.image.wide;
      w["74"].inputs.text = o.prompt;
      w["73"].inputs.noise_seed = o.seed;
      w["62"].inputs.width = x; w["62"].inputs.height = y;
      w["66"].inputs.width = x; w["66"].inputs.height = y;
      w["9"].inputs.filename_prefix = "cutpress/img";
      return w;
    },
  },
  video: {
    label: "動画（LTX-2.5・音付き）",
    kind: "video",
    build(o) {
      const w = clone(LTX25_T2V);
      const [x, y] = SIZES.video[o.aspect] || SIZES.video.wide;
      const sec = [3, 5, 8].includes(o.seconds) ? o.seconds : 5;
      const frames = sec * 24 + 1;
      w["900"].inputs.string_a = o.prompt;
      w["338"].inputs.noise_seed = o.seed;
      w["339"].inputs.noise_seed = (o.seed + 1) % 2147483647;
      w["356"].inputs.width = x; w["356"].inputs.height = y; w["356"].inputs.length = frames;
      w["366"].inputs.frames_number = frames;
      w["75"].inputs.filename_prefix = "cutpress/video";
      return w;
    },
  },
};

// ---------- 入口 ----------
export async function handleStudio(request, env, url) {
  if (!(await isAdmin(request, env))) {
    if (url.pathname === "/admin/studio") return Response.redirect(url.origin + "/admin", 303);
    return json({ ok: false, error: "login" }, 401);
  }
  if (request.method !== "GET" && !sameOrigin(request, url)) return json({ ok: false, error: "origin" }, 403);

  const path = url.pathname.slice("/admin/studio".length) || "/";
  try {
    if (path === "/" && request.method === "GET") return html(studioPage());
    if (path === "/api/status") return json(await status(env, url.searchParams.has("credit")));
    if (path === "/api/power" && request.method === "POST") return json(await power(env, await body(request)));
    if (path === "/api/settings" && request.method === "POST") return json(await settings(env, await body(request)));
    if (path === "/api/presets") return json({ ok: true, presets: await presetList(env) });
    if (path === "/api/workflow" && request.method === "POST") return json(await saveWorkflow(env, await body(request)));
    if (path === "/api/workflow" && request.method === "DELETE") return json(await deleteWorkflow(env, url.searchParams.get("id")));
    if (path === "/api/generate" && request.method === "POST") return json(await generate(env, await body(request)));
    if (path === "/api/job") return json(await job(env, url.searchParams.get("id")));
    if (path === "/api/jobs") return json(await jobs(env));
    if (path === "/api/cancel" && request.method === "POST") return json(await cancel(env, await body(request)));
    if (path === "/api/delete" && request.method === "POST") return json(await deleteJob(env, await body(request)));
    if (path.startsWith("/file/")) return file(env, path.slice(6));
  } catch (e) {
    console.error("studio:", e && e.stack || e);
    return json({ ok: false, error: "fail", detail: String(e && e.message || e).slice(0, 300) }, 502);
  }
  return json({ ok: false, error: "notfound" }, 404);
}

// Cron（wrangler.jsonc の triggers）から呼ばれる。使っていないサーバーを止める。
export async function studioScheduled(env) {
  if (!env.VAST_API_KEY || !env.ORDERS) return;
  const st = await getState(env);
  if (st.autoStop === false) return;
  let inst;
  try { inst = await findInstance(env); } catch (e) { console.error("studio cron vast:", e.message); return; }
  if (!inst || !isRunning(inst)) {
    if (st.runningSince) { delete st.runningSince; await putState(env, st); }
    return;
  }
  const now = Date.now();
  // 動いているのに記録が無い（Vast の画面から起動した等）ときは、今から数え始める
  if (!st.lastActive || !st.runningSince) {
    st.lastActive = now; st.runningSince = now; await putState(env, st); return;
  }
  const q = await comfyQueue(env);
  if (q && (q.running + q.pending) > 0) { st.lastActive = now; await putState(env, st); return; }
  if (now - st.lastActive < idleMs(env)) return;
  await vast(env, `/instances/${inst.id}/`, { method: "PUT", body: JSON.stringify({ state: "stopped" }) });
  st.lastAutoStop = now; delete st.runningSince;
  await putState(env, st);
  console.log("studio: auto-stopped instance", inst.id);
}

// ---------- 状態・オンオフ ----------
async function status(env, withCredit) {
  const st = await getState(env);
  const out = {
    ok: true,
    configured: { vast: !!env.VAST_API_KEY, comfy: !!env.COMFY_URL, access: !!env.CF_ACCESS_CLIENT_ID, kv: !!env.ORDERS },
    autoStop: st.autoStop !== false,
    idleMin: idleMs(env) / 60000,
    lastActive: st.lastActive || null,
    lastAutoStop: st.lastAutoStop || null,
  };
  if (env.VAST_API_KEY) {
    try {
      const inst = await findInstance(env);
      out.vast = inst ? {
        id: inst.id, label: inst.label || "", state: vastState(inst), actual: inst.actual_status || null,
        intended: inst.intended_status || null, gpu: inst.gpu_name ? `${inst.num_gpus > 1 ? inst.num_gpus + "× " : ""}${inst.gpu_name}` : "",
        vram: inst.gpu_ram ? Math.round(inst.gpu_ram / 1024) : null, dph: num(inst.dph_total),
        disk: num(inst.disk_space), msg: String(inst.status_msg || "").slice(0, 200),
      } : null;
    } catch (e) { out.vastError = e.message; }
    if (withCredit) {
      try { const u = await vast(env, "/users/current/"); out.credit = num(u.credit ?? u.balance); } catch { /* なくても動く */ }
    }
  }
  if (env.COMFY_URL && (!out.vast || out.vast.state === "running")) {
    const q = await comfyQueue(env);
    out.comfy = q ? { ok: true, running: q.running, pending: q.pending } : { ok: false };
  }
  return out;
}

async function power(env, b) {
  need(env.VAST_API_KEY, "VAST_API_KEY が登録されていません");
  const inst = await findInstance(env);
  if (!inst) throw new Error("Vast のインスタンスが見つかりません。先に Vast.ai で借りてください");
  const state = b.action === "start" ? "running" : b.action === "stop" ? "stopped" : null;
  if (!state) throw new Error("action は start か stop");
  const r = await vast(env, `/instances/${inst.id}/`, { method: "PUT", body: JSON.stringify({ state }) });
  const st = await getState(env);
  if (state === "running") { st.lastActive = Date.now(); st.runningSince = Date.now(); } else { delete st.runningSince; }
  await putState(env, st);
  return { ok: r.success !== false, id: inst.id, state, msg: r.msg || r.error || "" };
}

async function settings(env, b) {
  const st = await getState(env);
  if (typeof b.autoStop === "boolean") st.autoStop = b.autoStop;
  if (b.keepAlive) st.lastActive = Date.now();
  await putState(env, st);
  return { ok: true, autoStop: st.autoStop !== false, lastActive: st.lastActive || null };
}

async function findInstance(env) {
  // 一覧は v1（/api/v1/instances）。v0 の一覧は 410 で廃止された
  const q = new URLSearchParams({ limit: "25" });
  if (env.VAST_INSTANCE_ID) q.set("select_filters", JSON.stringify({ id: { eq: Number(env.VAST_INSTANCE_ID) } }));
  const r = await vast(env, "/api/v1/instances?" + q);
  const list = Array.isArray(r.instances) ? r.instances : [];
  if (!list.length) return null;
  if (env.VAST_INSTANCE_ID) return list.find((i) => String(i.id) === String(env.VAST_INSTANCE_ID)) || list[0];
  const labeled = list.filter((i) => /cutpress/i.test(i.label || ""));
  const pool = labeled.length ? labeled : list;
  return pool.sort((a, b) => (b.start_date || b.id || 0) - (a.start_date || a.id || 0))[0];
}

function vastState(i) {
  const a = String(i.actual_status || "").toLowerCase();
  const want = String(i.intended_status || i.cur_state || "").toLowerCase();
  if (a === "running") return want === "stopped" ? "stopping" : "running";
  if (["loading", "created", "starting"].includes(a)) return "starting";
  if (want === "running" && a !== "running") return a === "offline" ? "offline" : "scheduling";
  if (a === "offline") return "offline";
  return "stopped";
}
const isRunning = (i) => String(i.actual_status || "").toLowerCase() === "running";

async function vast(env, path, init = {}) {
  const res = await fetch((path.startsWith("/api/") ? VAST_HOST : VAST) + path, {
    ...init,
    headers: { Authorization: `Bearer ${env.VAST_API_KEY}`, "Content-Type": "application/json", Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 200) }; }
  if (!res.ok) throw new Error(`Vast ${res.status}: ${(j.msg || j.error || j.detail || j.raw || "").toString().slice(0, 200)}`);
  return j;
}

// ---------- ComfyUI ----------
async function comfy(env, path, init = {}, timeout = 15000) {
  need(env.COMFY_URL, "COMFY_URL が登録されていません");
  const h = { ...(init.headers || {}) };
  if (env.CF_ACCESS_CLIENT_ID) { h["CF-Access-Client-Id"] = env.CF_ACCESS_CLIENT_ID; h["CF-Access-Client-Secret"] = env.CF_ACCESS_CLIENT_SECRET || ""; }
  if (env.COMFY_TOKEN) h.Authorization = `Bearer ${env.COMFY_TOKEN}`;
  return fetch(env.COMFY_URL.replace(/\/+$/, "") + path, { ...init, headers: h, redirect: "manual", signal: AbortSignal.timeout(timeout) });
}
async function comfyJson(env, path, init = {}) {
  const r = await comfy(env, path, init);
  const t = await r.text();
  if (r.status >= 300 && r.status < 400) throw new Error("ComfyUI がログイン画面に転送しました（Cloudflare Access のサービストークンを確認）");
  let j; try { j = JSON.parse(t); } catch { throw new Error(`ComfyUI ${r.status}: JSON ではない応答（URL やトンネルを確認）`); }
  if (!r.ok) { const e = new Error(`ComfyUI ${r.status}`); e.data = j; throw e; }
  return j;
}
async function comfyQueue(env) {
  if (!env.COMFY_URL) return null;
  try {
    const q = await comfyJson(env, "/queue");
    return { running: (q.queue_running || []).length, pending: (q.queue_pending || []).length };
  } catch { return null; }
}

// ---------- 生成 ----------
async function presetList(env) {
  const out = Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, kind: p.kind, builtin: true }));
  const list = await env.ORDERS.list({ prefix: P + "wf:" });
  for (const k of list.keys) out.push({ id: k.name.slice(P.length + 3), label: k.metadata?.label || "カスタム", kind: k.metadata?.kind || "image", builtin: false });
  return out;
}

async function saveWorkflow(env, b) {
  const label = String(b.label || "").trim().slice(0, 60);
  const kind = b.kind === "video" ? "video" : "image";
  const text = String(b.json || "");
  if (!label) throw new Error("名前を入れてください");
  let wf; try { wf = JSON.parse(text); } catch { throw new Error("JSON として読めません"); }
  if (wf && wf.nodes) throw new Error("UI形式です。ComfyUI の「Export (API)」で書き出した JSON を貼ってください");
  if (!text.includes("{{PROMPT}}")) throw new Error("プロンプトを入れる場所に {{PROMPT}} と書いてください（シードは {{SEED}}）");
  if (text.length > 1_000_000) throw new Error("大きすぎます");
  const id = "c" + Date.now().toString(36);
  await env.ORDERS.put(P + "wf:" + id, text, { metadata: { label, kind } });
  return { ok: true, id };
}

async function deleteWorkflow(env, id) {
  if (!id || PRESETS[id]) throw new Error("消せません");
  await env.ORDERS.delete(P + "wf:" + id);
  return { ok: true };
}

async function buildWorkflow(env, preset, o) {
  if (PRESETS[preset]) return { wf: PRESETS[preset].build(o), kind: PRESETS[preset].kind, label: PRESETS[preset].label };
  const got = await env.ORDERS.getWithMetadata(P + "wf:" + preset);
  if (!got.value) throw new Error("ひな形が見つかりません");
  // JSON の文字列の中に安全に入れる（引用符や改行をエスケープ）
  const p = JSON.stringify(o.prompt).slice(1, -1);
  const text = got.value.replace(/"\{\{SEED\}\}"/g, String(o.seed)).replace(/\{\{SEED\}\}/g, String(o.seed)).replace(/\{\{PROMPT\}\}/g, p);
  return { wf: JSON.parse(text), kind: got.metadata?.kind || "image", label: got.metadata?.label || "カスタム" };
}

async function generate(env, b) {
  const prompt = String(b.prompt || "").trim().slice(0, 4000);
  if (!prompt) throw new Error("プロンプトを入れてください");
  const seed = Number.isInteger(b.seed) && b.seed >= 0 ? b.seed % 2147483647 : crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647;
  const o = { prompt, seed, aspect: ["wide", "tall", "square"].includes(b.aspect) ? b.aspect : "wide", seconds: Number(b.seconds) || 5 };
  const { wf, kind, label } = await buildWorkflow(env, String(b.preset || "image"), o);

  let r;
  try {
    r = await comfyJson(env, "/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: wf, client_id: "cutpress-studio" }) });
  } catch (e) {
    if (e.data) return { ok: false, error: "comfy", detail: summarizeComfyError(e.data) };
    throw e;
  }
  if (!r.prompt_id) return { ok: false, error: "comfy", detail: summarizeComfyError(r) };

  const now = Date.now();
  const key = `${(9999999999999 - now).toString().padStart(13, "0")}-${r.prompt_id}`;
  const rec = { key, prompt_id: r.prompt_id, preset: b.preset || "image", label, kind, prompt, seed, aspect: o.aspect, seconds: kind === "video" ? o.seconds : null, created: now, status: "queued", files: [] };
  await putJob(env, rec);
  const st = await getState(env); st.lastActive = now; await putState(env, st);
  return { ok: true, job: rec };
}

function summarizeComfyError(d) {
  const out = [];
  if (d.error) out.push(typeof d.error === "string" ? d.error : (d.error.message || "") + (d.error.details ? "：" + d.error.details : ""));
  for (const [node, ne] of Object.entries(d.node_errors || {})) {
    for (const e of ne.errors || []) out.push(`ノード${node}（${ne.class_type || ""}）：${e.message || ""} ${e.details || ""}`.trim());
  }
  const s = out.join("\n").slice(0, 1200) || "ComfyUI が受け付けませんでした";
  return /not found|does not exist|value_not_in_list|missing/i.test(s) ? s + "\n→ モデルかノードが足りません。サーバーで comfyui-preflight を実行してください" : s;
}

async function job(env, key) {
  const rec = await getJob(env, key);
  if (!rec) throw new Error("見つかりません");
  if (rec.status === "done" || rec.status === "error" || rec.status === "cancelled") return { ok: true, job: rec };

  let h;
  try { h = await comfyJson(env, "/history/" + encodeURIComponent(rec.prompt_id)); }
  catch (e) { return { ok: true, job: rec, note: "ComfyUI に接続できません：" + e.message }; }
  const item = h[rec.prompt_id];
  if (!item) {
    const q = await comfyJson(env, "/queue").catch(() => null);
    if (q) {
      const running = (q.queue_running || []).some((x) => x[1] === rec.prompt_id);
      const pending = (q.queue_pending || []).some((x) => x[1] === rec.prompt_id);
      const next = running ? "running" : pending ? "queued" : rec.status;
      if (next !== rec.status) { rec.status = next; await putJob(env, rec); }
      if (!running && !pending && Date.now() - rec.created > 10 * 60000) {
        rec.status = "error"; rec.error = "ComfyUI に記録がありません（サーバーが再起動した可能性）"; await putJob(env, rec);
      }
    }
    return { ok: true, job: rec };
  }
  const st = item.status || {};
  if (st.status_str === "error") {
    const m = (st.messages || []).find((x) => x[0] === "execution_error");
    rec.status = "error";
    rec.error = m ? `${m[1].node_type || ""}：${m[1].exception_message || ""}`.slice(0, 1200) : "生成に失敗しました";
    await putJob(env, rec);
    return { ok: true, job: rec };
  }
  if (!st.completed && st.status_str !== "success") return { ok: true, job: rec };

  // できたファイルを取ってきて KV に保存する
  const outs = [];
  for (const o of Object.values(item.outputs || {})) {
    for (const arr of Object.values(o)) {
      if (!Array.isArray(arr)) continue;
      for (const f of arr) if (f && typeof f === "object" && f.filename && f.type !== "temp") outs.push(f);
    }
  }
  const files = [];
  for (const f of outs.slice(0, 8)) {
    const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || "", type: f.type || "output" });
    const r = await comfy(env, "/view?" + q, {}, 60000);
    if (!r.ok) continue;
    const buf = await r.arrayBuffer();
    const type = mime(f.filename, r.headers.get("Content-Type"));
    const id = rec.prompt_id.slice(0, 8) + "-" + files.length;
    if (buf.byteLength > MAX_FILE) { files.push({ id: null, name: f.filename, type, size: buf.byteLength, tooBig: true }); continue; }
    await env.ORDERS.put(P + "file:" + id, buf, { metadata: { type, name: f.filename } });
    files.push({ id, name: f.filename, type, size: buf.byteLength });
  }
  rec.files = files;
  rec.status = files.length ? "done" : "error";
  if (!files.length) rec.error = "出力ファイルが見つかりません（SaveImage / SaveVideo があるか確認）";
  rec.finished = Date.now();
  await putJob(env, rec);
  return { ok: true, job: rec };
}

async function jobs(env) {
  const list = await env.ORDERS.list({ prefix: P + "job:", limit: 40 });
  return { ok: true, jobs: list.keys.map((k) => ({ key: k.name.slice(P.length + 4), ...(k.metadata || {}) })) };
}

async function cancel(env, b) {
  const rec = await getJob(env, String(b.key || ""));
  if (!rec) throw new Error("見つかりません");
  const q = await comfyJson(env, "/queue").catch(() => null);
  if (q && (q.queue_running || []).some((x) => x[1] === rec.prompt_id)) await comfy(env, "/interrupt", { method: "POST" });
  else await comfy(env, "/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: [rec.prompt_id] }) });
  rec.status = "cancelled"; await putJob(env, rec);
  return { ok: true, job: rec };
}

async function deleteJob(env, b) {
  const rec = await getJob(env, String(b.key || ""));
  if (!rec) return { ok: true };
  for (const f of rec.files || []) if (f.id) await env.ORDERS.delete(P + "file:" + f.id);
  await env.ORDERS.delete(P + "job:" + rec.key);
  return { ok: true };
}

async function file(env, id) {
  if (!/^[0-9a-f-]{3,40}$/i.test(id)) return new Response("not found", { status: 404 });
  const got = await env.ORDERS.getWithMetadata(P + "file:" + id, { type: "arrayBuffer" });
  if (!got.value) return new Response("not found", { status: 404 });
  return new Response(got.value, { headers: {
    "Content-Type": got.metadata?.type || "application/octet-stream",
    "Content-Disposition": `inline; filename="${String(got.metadata?.name || id).replace(/[^\w.\-]/g, "_")}"`,
    "Cache-Control": "private, max-age=86400", "X-Robots-Tag": "noindex",
  } });
}

// ---------- 保存 ----------
async function getJob(env, key) {
  if (!/^\d{13}-[\w-]{8,64}$/.test(key || "")) return null;
  return env.ORDERS.get(P + "job:" + key, { type: "json" });
}
async function putJob(env, rec) {
  const meta = { label: rec.label, kind: rec.kind, aspect: rec.aspect, prompt: rec.prompt.slice(0, 120), status: rec.status, created: rec.created,
    files: (rec.files || []).filter((f) => f.id).map((f) => ({ id: f.id, type: f.type })).slice(0, 4) };
  await env.ORDERS.put(P + "job:" + rec.key, JSON.stringify(rec), { metadata: meta });
}
async function getState(env) {
  return (await env.ORDERS.get(P + "state", { type: "json" })) || {};
}
async function putState(env, st) {
  await env.ORDERS.put(P + "state", JSON.stringify(st));
}

// ---------- 小物 ----------
const idleMs = (env) => Math.max(10, Number(env.STUDIO_IDLE_MIN) || 30) * 60000;
const num = (v) => (v == null || v === "" || isNaN(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000);
const clone = (o) => JSON.parse(JSON.stringify(o));
function need(v, msg) { if (!v) throw new Error(msg); }
async function body(request) { try { return await request.json(); } catch { return {}; } }
function mime(name, given) {
  const ext = String(name).toLowerCase().split(".").pop();
  const map = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", wav: "audio/wav", mp3: "audio/mpeg", flac: "audio/flac" };
  return map[ext] || (given && !/octet-stream/.test(given) ? given.split(";")[0] : "application/octet-stream");
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
function html(s) {
  return new Response(s, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
function sameOrigin(request, url) {
  const o = request.headers.get("Origin");
  return !o || new URL(o).host === url.host;
}
async function sha256(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
// 管理ページ（src/orders.js）と同じ合言葉クッキーで判定する
async function isAdmin(request, env) {
  if (!env.ADMIN_KEY) return false;
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)cp_admin=([0-9a-f]{64})/);
  return !!m && m[1] === (await sha256("cutpress:" + env.ADMIN_KEY));
}

// ---------- 画面 ----------
function studioPage() {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="theme-color" content="#171819"><title>スタジオ｜CUTPRESS</title>
<style>
:root{--ink:#171819;--paper:#F5F3ED;--line:#D9D5CA;--mute:#55524B;--red:#B4472A;--ok:#2F6B3A}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:system-ui,-apple-system,"Hiragino Sans",sans-serif;-webkit-text-size-adjust:100%}
main{max-width:880px;margin:0 auto;padding:20px 16px calc(80px + env(safe-area-inset-bottom))}
header{display:flex;justify-content:space-between;align-items:baseline;gap:12px}h1{font-size:22px;margin:8px 0 16px;letter-spacing:.04em}
header a{color:var(--ink);font-size:14px}
.card{background:#fff;border:1px solid var(--line);border-radius:6px;padding:16px;margin:0 0 16px}
h2{font-size:15px;margin:0 0 10px;letter-spacing:.04em}
.muted{color:var(--mute);font-size:13px;line-height:1.6}.err{color:#8a1c1c;font-size:13px;white-space:pre-wrap}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#eee;font-size:13px;font-weight:600}
.pill::before{content:"";width:8px;height:8px;border-radius:50%;background:#999}
.pill.running::before{background:var(--ok)}.pill.starting::before,.pill.scheduling::before,.pill.stopping::before{background:#D9A400;animation:b 1s infinite}
.pill.offline::before{background:var(--red)}@keyframes b{50%{opacity:.2}}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;margin:12px 0 0;font-size:14px}.grid2 b{display:block;font-size:12px;color:var(--mute);font-weight:500}
button{min-height:48px;padding:0 18px;border-radius:4px;border:1px solid var(--ink);background:var(--ink);color:#fff;font-size:16px;font-weight:600}
button.sub{background:#fff;color:var(--ink)}button.danger{background:var(--red);border-color:var(--red)}button:disabled{opacity:.4}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
textarea,select,input[type=text],input[type=number]{width:100%;font-size:16px;padding:10px 12px;border:1px solid #A8A397;border-radius:4px;background:#fff;color:var(--ink);font-family:inherit}
textarea{min-height:110px;resize:vertical}label{display:block;font-size:12px;color:var(--mute);margin:12px 0 4px}
.seg{display:flex;border:1px solid #A8A397;border-radius:4px;overflow:hidden}.seg button{flex:1;min-height:44px;border:0;border-right:1px solid #A8A397;background:#fff;color:var(--ink);font-weight:500;font-size:14px;padding:0 6px}
.seg button:last-child{border-right:0}.seg button.on{background:var(--ink);color:#fff}
.opts{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
.go{width:100%;margin-top:16px;font-size:17px}
.jobs{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;align-items:start}
.job{background:#fff;border:1px solid var(--line);border-radius:6px;overflow:hidden;display:flex;flex-direction:column}
.job .media{aspect-ratio:16/9;background:#E8E5DC;display:flex;align-items:center;justify-content:center;color:var(--mute);font-size:13px}
.job .media.tall{aspect-ratio:9/16}.job .media.square{aspect-ratio:1}
.job img,.job video{width:100%;height:100%;object-fit:cover;display:block}
.job .meta{padding:8px 10px;font-size:12px;line-height:1.5}.job .meta p{margin:0 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.job .acts{display:flex;gap:10px;font-size:12px}.job .acts a,.job .acts button{all:unset;cursor:pointer;color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.toggle{display:flex;align-items:center;gap:10px;font-size:14px;margin-top:12px}.toggle input{width:22px;height:22px}
details summary{cursor:pointer;font-size:14px;font-weight:600}
.warn{background:#FFF4E5;border-color:#E8C48A}
</style></head><body><main>
<header><h1>STUDIO</h1><a href="/admin">注文の管理へ</a></header>

<div id="setup" class="card warn" hidden></div>

<section class="card">
  <h2>GPUサーバー（Vast.ai）</h2>
  <div class="row" style="justify-content:space-between">
    <span id="pill" class="pill">確認中…</span>
    <span class="row"><button id="on" class="sub" disabled>起動</button><button id="off" class="danger" disabled>停止</button></span>
  </div>
  <div class="grid2" id="facts"></div>
  <p id="vmsg" class="muted"></p>
  <label class="toggle"><input type="checkbox" id="auto"> <span id="autoLabel">使っていなければ自動で停止</span></label>
</section>

<section class="card">
  <h2>つくる</h2>
  <label for="preset">ひな形</label>
  <select id="preset"></select>
  <label for="prompt">プロンプト（英語がおすすめ）</label>
  <textarea id="prompt" placeholder="geometric surreal poster, bold shapes, risograph texture"></textarea>
  <div class="opts">
    <div><label>向き</label><div class="seg" id="aspect"><button data-v="wide" class="on">横</button><button data-v="tall">縦</button><button data-v="square">正方</button></div></div>
    <div id="secWrap" hidden><label>長さ</label><div class="seg" id="sec"><button data-v="3">3秒</button><button data-v="5" class="on">5秒</button><button data-v="8">8秒</button></div></div>
    <div><label for="seed">シード（空ならランダム）</label><input id="seed" type="number" inputmode="numeric" min="0"></div>
  </div>
  <button id="go" class="go">生成する</button>
  <p id="gmsg" class="err"></p>
</section>

<section>
  <div class="row" style="justify-content:space-between;margin:8px 0 12px"><h2 style="margin:0">できたもの</h2><button class="sub" id="reload" style="min-height:36px;font-size:13px">更新</button></div>
  <div class="jobs" id="jobs"></div>
</section>

<section class="card" style="margin-top:24px">
  <details><summary>自分のワークフローを追加する</summary>
  <p class="muted">ComfyUI の「Export (API)」で書き出した JSON を貼ります。プロンプトを入れる場所を <code>{{PROMPT}}</code>、シードを <code>{{SEED}}</code> に書き換えておいてください。</p>
  <label for="wfName">名前</label><input id="wfName" type="text" maxlength="60" placeholder="例：縦型ショート用">
  <label>種類</label><div class="seg" id="wfKind"><button data-v="image" class="on">画像</button><button data-v="video">動画</button></div>
  <label for="wfJson">JSON</label><textarea id="wfJson" style="min-height:160px;font-family:ui-monospace,monospace;font-size:13px"></textarea>
  <div class="row" style="margin-top:12px"><button id="wfSave" class="sub">保存</button><button id="wfDel" class="sub" hidden>選んでいるひな形を消す</button></div>
  <p id="wfMsg" class="err"></p></details>
</section>
</main>
<script>
const $=s=>document.querySelector(s), API="/admin/studio/api";
const STATE={running:"稼働中",starting:"起動中…",scheduling:"GPUの空き待ち",stopping:"停止中…",stopped:"停止",offline:"オフライン"};
const JOBST={queued:"順番待ち",running:"生成中…",done:"完了",error:"エラー",cancelled:"取り消し"};
let presets=[], polling=new Set(), last=null;
async function api(p,opt={}){const r=await fetch(API+p,{credentials:"same-origin",headers:{"Content-Type":"application/json"},...opt});
  if(r.status===401){location.href="/admin";throw new Error("login")}const j=await r.json().catch(()=>({ok:false,detail:"応答が読めません"}));return j}
function seg(id){const el=$(id);el.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;el.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));el.dispatchEvent(new Event("change"))});return()=>el.querySelector(".on").dataset.v}
const aspect=seg("#aspect"), sec=seg("#sec"), wfKind=seg("#wfKind");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const t=ms=>new Date(ms).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});

async function refresh(credit){
  const s=await api("/status"+(credit?"?credit":""));last=s;
  const miss=[];if(!s.configured?.vast)miss.push("VAST_API_KEY");if(!s.configured?.comfy)miss.push("COMFY_URL");
  $("#setup").hidden=!miss.length;$("#setup").innerHTML=miss.length?"<b>設定がまだです：</b>"+miss.join("、")+" を Cloudflare の「変数とシークレット」に登録してください。":"";
  const v=s.vast, st=v?v.state:(s.vastError?"offline":"stopped");
  $("#pill").className="pill "+st;$("#pill").textContent=v?STATE[st]||st:(s.vastError?"Vastに接続できません":"インスタンスなし");
  $("#on").disabled=!v||!["stopped","offline"].includes(st);$("#off").disabled=!v||!["running","starting","scheduling"].includes(st);
  const f=[];if(v){f.push(["GPU",esc(v.gpu||"—")+(v.vram?" / "+v.vram+"GB":"")]);f.push(["料金",v.dph!=null?"$"+v.dph.toFixed(3)+"/時":"—"]);}
  if(s.credit!=null||window._credit!=null){if(s.credit!=null)window._credit=s.credit;f.push(["Vastの残高","$"+Number(window._credit).toFixed(2)]);}
  if(s.comfy)f.push(["ComfyUI",s.comfy.ok?("接続OK"+(s.comfy.running+s.comfy.pending?"（処理中 "+(s.comfy.running+s.comfy.pending)+"件）":"")):"準備中 / 接続できません"]);
  $("#facts").innerHTML=f.map(([a,b])=>"<div><b>"+a+"</b>"+b+"</div>").join("");
  let m="";if(st==="scheduling")m="前回のGPUが他の人に使われていて待っています。長く続くなら、Vastで同じ条件のインスタンスを借り直してください。";
  if(s.vastError)m=s.vastError;if(v&&v.msg&&st!=="running")m+=(m?"\\n":"")+v.msg;
  $("#vmsg").textContent=m;
  $("#auto").checked=s.autoStop;
  let al="使っていなければ "+s.idleMin+" 分で自動停止";
  if(s.autoStop&&st==="running"&&s.lastActive){const left=Math.max(0,Math.round((s.lastActive+s.idleMin*60000-Date.now())/60000));al+="（あと約"+left+"分）"}
  $("#autoLabel").textContent=al;
  $("#go").disabled=!(s.comfy&&s.comfy.ok);
  $("#go").textContent=s.comfy&&s.comfy.ok?"生成する":(st==="running"?"ComfyUIの準備を待っています…":"先にサーバーを起動してください");
}
async function power(action){
  if(action==="stop"&&!confirm("GPUサーバーを停止しますか？（生成中のものは止まります）"))return;
  $("#on").disabled=$("#off").disabled=true;const r=await api("/power",{method:"POST",body:JSON.stringify({action})});
  $("#vmsg").textContent=r.ok?(action==="start"?"起動を頼みました。ComfyUIが使えるまで数分かかります。":"停止を頼みました。"):(r.detail||r.msg||"失敗しました");
  setTimeout(()=>refresh(),2000);
}
$("#on").onclick=()=>power("start");$("#off").onclick=()=>power("stop");
$("#auto").onchange=async e=>{await api("/settings",{method:"POST",body:JSON.stringify({autoStop:e.target.checked})});refresh()};

async function loadPresets(){const r=await api("/presets");presets=r.presets||[];
  $("#preset").innerHTML=presets.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.label)+(p.builtin?"":"（自作）")+"</option>").join("");onPreset()}
function onPreset(){const p=presets.find(x=>x.id===$("#preset").value)||{};$("#secWrap").hidden=!(p.builtin&&p.kind==="video");$("#wfDel").hidden=!!p.builtin}
$("#preset").onchange=onPreset;

$("#go").onclick=async()=>{
  $("#gmsg").textContent="";const prompt=$("#prompt").value.trim();if(!prompt){$("#gmsg").textContent="プロンプトを入れてください";return}
  $("#go").disabled=true;const seed=$("#seed").value===""?undefined:parseInt($("#seed").value,10);
  const r=await api("/generate",{method:"POST",body:JSON.stringify({preset:$("#preset").value,prompt,seed,aspect:aspect(),seconds:parseInt(sec(),10)})});
  $("#go").disabled=false;
  if(!r.ok){$("#gmsg").textContent=r.detail||r.error||"失敗しました";return}
  await loadJobs();watch(r.job.key);
};

function card(j){
  const f=(j.files||[]).find(x=>x.id);const a=j.aspect||"wide";
  let media=JOBST[j.status]||j.status;
  if(f){const src="/admin/studio/file/"+f.id;media=f.type.startsWith("video")?'<video src="'+src+'" muted loop playsinline controls preload="metadata"></video>':f.type.startsWith("image")?'<a href="'+src+'" target="_blank"><img src="'+src+'" loading="lazy" alt=""></a>':'<a href="'+src+'">ファイル</a>'}
  const acts=[];if(f)acts.push('<a href="/admin/studio/file/'+f.id+'" download>保存</a>');
  if(["queued","running"].includes(j.status))acts.push('<button data-cancel="'+j.key+'">取り消し</button>');
  acts.push('<button data-del="'+j.key+'">削除</button>');
  return '<div class="job" id="j-'+j.key+'"><div class="media '+a+'">'+media+'</div><div class="meta"><p>'+esc(j.prompt)+'</p><div class="muted">'+esc(JOBST[j.status]||j.status)+" · "+t(j.created)+(j.error?'<div class="err">'+esc(j.error)+"</div>":"")+'</div><div class="acts">'+acts.join("")+"</div></div></div>"}
async function loadJobs(){const r=await api("/jobs");const list=r.jobs||[];
  $("#jobs").innerHTML=list.length?list.map(card).join(""):'<p class="muted">まだありません。</p>';
  list.filter(j=>["queued","running"].includes(j.status)).forEach(j=>watch(j.key))}
function watch(key){if(polling.has(key))return;polling.add(key);
  const tick=async()=>{const r=await api("/job?id="+encodeURIComponent(key)).catch(()=>null);
    if(r&&r.job){const el=document.getElementById("j-"+key);const html=card(r.job);if(el)el.outerHTML=html;
      if(!["queued","running"].includes(r.job.status)){polling.delete(key);return}}
    setTimeout(tick,4000)};setTimeout(tick,2500)}
$("#jobs").addEventListener("click",async e=>{const c=e.target.closest("[data-cancel]"),d=e.target.closest("[data-del]");
  if(c){await api("/cancel",{method:"POST",body:JSON.stringify({key:c.dataset.cancel})});loadJobs()}
  if(d&&confirm("削除しますか？")){await api("/delete",{method:"POST",body:JSON.stringify({key:d.dataset.del})});loadJobs()}});
$("#reload").onclick=()=>{loadJobs();refresh(true)};

$("#wfSave").onclick=async()=>{const r=await api("/workflow",{method:"POST",body:JSON.stringify({label:$("#wfName").value,kind:wfKind(),json:$("#wfJson").value})});
  $("#wfMsg").textContent=r.ok?"保存しました":(r.detail||"失敗しました");if(r.ok){$("#wfJson").value="";await loadPresets();$("#preset").value=r.id;onPreset()}};
$("#wfDel").onclick=async()=>{if(!confirm("このひな形を消しますか？"))return;const r=await api("/workflow?id="+encodeURIComponent($("#preset").value),{method:"DELETE"});$("#wfMsg").textContent=r.ok?"消しました":(r.detail||"失敗しました");loadPresets()};

refresh(true);loadPresets();loadJobs();setInterval(()=>{if(!document.hidden)refresh()},10000);
</script></body></html>`;
}
