// スタジオの安全装置・保存・ひな形のテスト。実際の Vast や ComfyUI にはつながない。
//   node --test tests/studio.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createHash } from "node:crypto";

// Cloudflare にしか無い部品の代わり。src/*.js は package.json が無いので、ES モジュールとして読ませる
registerHooks({
  resolve: (s, c, next) => s === "cloudflare:email" ? { url: "stub:email", shortCircuit: true } : next(s, c),
  load: (u, c, next) => u === "stub:email" ? { format: "module", source: "export class EmailMessage{constructor(f,t,r){this.raw=r}}", shortCircuit: true }
    : u.includes("/src/") || u.includes("/cutpress-shop/") ? next(u, { ...c, format: "module" }) : next(u, c),
});
globalThis.FixedLengthStream = class extends TransformStream { constructor(n) { super(); this.n = n; } };
const { handleStudio, studioScheduled } = await import("../src/studio.js");

const H = 3600000, M = 60000;
let now, vast, comfy, mails, env, calls;
Date.now = () => now;

function store() {
  const m = new Map();
  return { m,
    async get(k, o) { const v = m.get(k); return v ? (o?.type === "json" ? JSON.parse(v.value) : v.value) : null; },
    async getWithMetadata(k, o) { const v = m.get(k); if (!v) return { value: null, metadata: null };
      const buf = typeof v.value === "string" ? new TextEncoder().encode(v.value).buffer : v.value;
      return { value: o?.type === "arrayBuffer" ? buf : o?.type === "stream" ? new Response(buf).body : v.value, metadata: v.metadata || null }; },
    async put(k, value, o) { m.set(k, { value, metadata: o?.metadata }); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m].filter(([k]) => k.startsWith(prefix)).sort().map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true }; } };
}
function bucket() {
  const m = new Map();
  return { m,
    async put(k, b) { m.set(k, Buffer.from(await new Response(b).arrayBuffer())); },
    async get(k, o) { let b = m.get(k); if (!b) return null; if (o?.range) b = b.subarray(o.range.offset, o.range.offset + o.range.length);
      return { body: new Response(b).body, arrayBuffer: async () => new Uint8Array(b).buffer }; },
    async delete(k) { m.delete(k); } };
}
const inst = (id, o = {}) => ({ id, label: "cutpress", actual_status: "running", intended_status: "running", gpu_name: "RTX 4090", num_gpus: 1, dph_total: 0.4, ...o });
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), method = init.method || "GET";
  calls.push(method + " " + u.host + u.pathname);
  if (u.host === "console.vast.ai") {
    if (vast.down) return J({ msg: "bad key" }, 401);
    if (u.pathname === "/api/v1/instances") return J({ instances: vast.list });
    const id = Number(u.pathname.match(/instances\/(\d+)/)?.[1]), i = vast.list.find((x) => x.id === id);
    if (method === "DELETE") { vast.list = vast.list.filter((x) => x !== i); return J({ success: true }); }
    const { state } = JSON.parse(init.body);
    if (!vast.ignoreStop) { i.intended_status = state; i.actual_status = state === "running" ? "running" : "exited"; }
    return J({ success: true });
  }
  if (!comfy.up) throw new Error("offline");
  if (u.pathname === "/queue") return J({ queue_running: comfy.queue, queue_pending: [] });
  if (u.pathname === "/cutpress/downloads") return J({ downloads: comfy.downloads });
  if (u.pathname === "/cutpress/version") return J({ ok: true, running: comfy.updating });
  if (u.pathname === "/cutpress/heartbeat") { comfy.heart = JSON.parse(init.body); return J({ ok: true }); }
  if (u.pathname.startsWith("/history/")) return J(comfy.history);
  if (u.pathname === "/view") { if (comfy.viewFails) return new Response("x", { status: 502 }); return new Response(comfy.output, { headers: { "Content-Length": String(comfy.output.length), "Content-Type": "video/mp4" } }); }
  if (u.pathname === "/upload/image") return J({ name: "in.png" });
  if (u.pathname === "/prompt") { comfy.prompt = JSON.parse(init.body).prompt; return J({ prompt_id: "aaaabbbb-0000" }); }
  return J({}, 404);
};
beforeEach(() => {
  now = 1.8e12; calls = []; mails = []; vast = { list: [inst(1)] };
  comfy = { up: true, queue: [], downloads: [], history: {}, output: Buffer.from("0123456789") };
  env = { ADMIN_KEY: "k", VAST_API_KEY: "v", COMFY_URL: "https://comfy.test", CONTACT_TO: "a@b.c", ORDERS: store(), VAULT: bucket(), SEND_EMAIL: { send: async (m) => mails.push(m) } };
});
const cookie = "cp_admin=" + createHash("sha256").update("cutpress:k").digest("hex");
const call = (path, body, headers = {}) => { const url = new URL("https://cutpress.net/admin/studio" + path);
  return handleStudio(new Request(url, { method: body === undefined ? "GET" : "POST", body: body instanceof URLSearchParams ? body : body && JSON.stringify(body), headers: { Cookie: cookie, ...headers } }), env, url); };
const api = async (p, b) => (await call("/api" + p, b)).json();
const state = () => env.ORDERS.get("studio:state", { type: "json" });
const on = (id = 1) => vast.list.find((i) => i.id === id)?.actual_status === "running";
async function run(ms) { for (const end = now + ms; now < end;) { now += 10 * M; await studioScheduled(env); } }
const addJob = (o = {}) => env.ORDERS.put("studio:job:0000000000001-aaaabbbb-0000", JSON.stringify({ key: "0000000000001-aaaabbbb-0000", engine: "comfy", prompt_id: "aaaabbbb-0000", prompt: "p", kind: "video", created: now, status: "running", files: [], ...o }), { metadata: { status: "running" } });
const finish = () => { comfy.history = { "aaaabbbb-0000": { status: { status_str: "success", completed: true }, outputs: { 9: { images: [{ filename: "v.mp4", type: "output" }] } } } }; };

test("使わないと止まり、止まったことが記録される", async () => {
  await studioScheduled(env); await run(20 * M); assert.ok(on());
  await run(20 * M); assert.ok(!on());
  await run(10 * M); assert.equal((await state()).lastStop.why, "idle");
});
test("生成中・ダウンロード中・アップデート中は止めない", async () => {
  for (const k of [{ queue: [[0, "x"]] }, { downloads: [{ state: "running" }] }, { updating: true }]) {
    Object.assign(comfy, { queue: [], downloads: [], updating: false }, k); await run(2 * H); assert.ok(on(), JSON.stringify(k));
  }
});
test("自動停止オフでも上限で止まり、延長すると延びる", async () => {
  await api("/settings", { autoStop: false, maxHours: 3 }); await studioScheduled(env);
  await run(2 * H); assert.ok(on());
  await api("/settings", { extend: true }); await run(2 * H); assert.ok(on());
  await run(1.2 * H); assert.ok(!on());
});
test("上限でも生成中は最大1時間待ってから止める", async () => {
  await api("/settings", { maxHours: 3 }); comfy.queue = [[0, "x"]]; await studioScheduled(env);
  await run(3.5 * H); assert.ok(on()); await run(1 * H); assert.ok(!on());
});
test("止まらないときは頼み直し、メールは1通だけ", async () => {
  vast.ignoreStop = true; await studioScheduled(env); await run(2 * H);
  assert.ok((await state()).stopReq[1].tries > 5); assert.equal(mails.length, 1);
  vast.ignoreStop = false; await run(20 * M); assert.ok(!on()); assert.deepEqual((await state()).stopReq, {});
});
test("Vast につながらない状態が続いたらメールする", async () => {
  await studioScheduled(env); vast.down = true; await run(1 * H); assert.equal(mails.length, 1);
});
test("ComfyUI に一度もつながらなければ2時間で止める", async () => {
  comfy.up = false; await studioScheduled(env); await run(1.8 * H); assert.ok(on()); await run(0.5 * H); assert.ok(!on());
});
test("切り替え前のサーバーは止め、ラベルの無いものは止めない", async () => {
  vast.list = [inst(1), inst(2), inst(3, { label: "other" })]; await api("/instance/select", { id: 2 });
  comfy.queue = [[0, "x"]]; await studioScheduled(env); await run(1 * H);
  assert.deepEqual([on(1), on(2), on(3)], [false, true, true]);
  assert.deepEqual((await api("/status")).safety.others.map((o) => o.id), [3]);
});
test("サーバーへの合図に、上限より後の時刻が入る", async () => {
  await studioScheduled(env); assert.equal(comfy.heart.until, now + 8 * H);
});
test("緊急停止：ログインが必要で、全部止まる", async () => {
  vast.list = [inst(1), inst(3, { label: "other" }), inst(4, { actual_status: "exited", intended_status: "running" })];
  const url = new URL("https://cutpress.net/admin/studio/stop");
  assert.equal((await handleStudio(new Request(url), env, url)).status, 401);
  assert.match(await (await call("/stop")).text(), /動いているサーバー：3台/);
  const r = await call("/stop", new URLSearchParams({ id: "all" })); assert.equal(r.status, 303);
  assert.ok(vast.list.every((i) => i.intended_status === "stopped"));
  assert.match(await (await call("/stop?done=1")).text(), /すべて止まっています/);
});
test("画面を閉じていても、できたものが保存される", async () => {
  await addJob(); finish(); await studioScheduled(env);
  assert.equal((await api("/jobs")).jobs[0].status, "done"); assert.ok(env.ORDERS.m.has("studio:file:aaaabbbb-0"));
});
test("取りに行けなかっただけなら失敗にせず、次に保存する", async () => {
  await addJob(); finish(); comfy.viewFails = true; await studioScheduled(env); assert.equal((await api("/jobs")).jobs[0].status, "running");
  comfy.viewFails = false; await studioScheduled(env); assert.equal((await api("/jobs")).jobs[0].status, "done");
});
test("大きい動画は R2 に入り、途中からの再生・削除ができる", async () => {
  comfy.output = Buffer.alloc(30 * 1024 * 1024, 7); comfy.output[5] = 9; await addJob(); finish(); await studioScheduled(env);
  assert.equal(env.VAULT.m.get("studio/aaaabbbb-0").length, comfy.output.length);
  const r = await call("/file/aaaabbbb-0", undefined, { Range: "bytes=5-6" });
  assert.equal(r.status, 206); assert.equal(r.headers.get("Content-Range"), `bytes 5-6/${comfy.output.length}`); assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [9, 7]);
  await api("/delete", { key: "0000000000001-aaaabbbb-0000" }); assert.equal(env.VAULT.m.size, 0); assert.ok(!env.ORDERS.m.has("studio:file:aaaabbbb-0"));
});
test("小さいファイルの Range：全部・途中・末尾・範囲外", async () => {
  await env.ORDERS.put("studio:file:abc", new TextEncoder().encode("0123456789").buffer, { metadata: { type: "video/mp4" } });
  const g = async (Range) => { const r = await call("/file/abc", undefined, Range ? { Range } : {}); return [r.status, await r.text()]; };
  assert.deepEqual(await g(), [200, "0123456789"]); assert.deepEqual(await g("bytes=0-1"), [206, "01"]);
  assert.deepEqual(await g("bytes=7-"), [206, "789"]); assert.deepEqual(await g("bytes=-2"), [206, "89"]); assert.equal((await g("bytes=50-"))[0], 416);
});
test("保存できていない生成があるときは、確認なしに削除しない", async () => {
  await addJob(); comfy.queue = [[0, "aaaabbbb-0000"]];
  assert.equal((await api("/instance/destroy", { id: 1 })).error, "unsaved"); assert.equal(vast.list.length, 1);
  assert.ok((await api("/instance/destroy", { id: 1, force: true })).ok); assert.equal(vast.list.length, 0);
});
test("停止してすぐ起動し直しても、止められない", async () => {
  await api("/power", { action: "stop" }); assert.ok(!on()); await api("/power", { action: "start" }); await run(20 * M); assert.ok(on());
});

// PRESETS_OUT を指定すると、組み立てたワークフローを書き出す（本物の ComfyUI での確認用）
test("H3・SeedVR2 のひな形が組み立てられる", async () => {
  await env.ORDERS.put("studio:file:a1b2", new ArrayBuffer(4), { metadata: { type: "image/png" } });
  await env.ORDERS.put("studio:file:c3d4", new ArrayBuffer(4), { metadata: { type: "video/mp4" } });
  const out = {};
  for (const [name, b] of Object.entries({ h3_text: { preset: "h3" }, h3_image: { preset: "h3", refs: ["a1b2", "a1b2"], seconds: 15, steps: 20 }, h3_ref: { preset: "h3ref", refs: ["a1b2", "a1b2", "c3d4"] }, vup: { preset: "vup", refs: ["c3d4"] } })) {
    const r = await api("/generate", { prompt: "a cat", ...b }); assert.ok(r.ok, name + JSON.stringify(r)); out[name] = comfy.prompt;
    for (const n of Object.values(comfy.prompt)) for (const v of Object.values(n.inputs)) if (Array.isArray(v)) assert.ok(comfy.prompt[v[0]], name);
  }
  assert.equal(out.h3_text["6"].inputs.length, 124); assert.equal(out.h3_image["6"].inputs.length % 17, 5); assert.ok(!out.h3_image["5"]);
  if (process.env.PRESETS_OUT) (await import("node:fs")).writeFileSync(process.env.PRESETS_OUT, JSON.stringify(out));
});
test("画面のプログラムに書き間違いがない", async () => {
  const h = await (await call("")).text(); new Function(h.match(/<script>([\s\S]*)<\/script>/)[1]);
  const js = h.match(/<script>([\s\S]*)<\/script>/)[1];
  for (const [, id] of js.matchAll(/\$\("#([\w-]+)"\)/g)) assert.ok(h.includes(`id="${id}"`), "画面に無い部品：" + id);
});
