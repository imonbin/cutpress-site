// スタジオの安全装置：GPU の止め忘れと、作ったものの取りこぼしを防ぐ。
//
// 10分ごと（Cron）に次を行う（safetyTick）
//   1. できあがっている画像・動画を ComfyUI から取ってきて保存する（画面を閉じていても残る）
//   2. 使っていなければ止める（STUDIO_IDLE_MIN 分。生成中・モデルのダウンロード中は待つ）
//   3. 連続稼働の上限に達したら止める（自動停止をオフにしていても効く。延長はサイトから）
//   4. 「止めて」と頼んだのに止まっていなければ、止まるまで頼み直し、2回だめならメールで知らせる
//   5. 切り替える前のサーバー（ラベル cutpress）が動きっぱなしなら、それも止める
//   6. サーバーに「見ています」と合図を送る。合図がとだえると、サーバーが自分で止まる（watchdog.py）
// /admin/studio/stop は、画面のプログラムが動かないときでも使える緊急停止のページ。
import { mailOwner } from "./orders.js";
import { P, vast, listInstances, findInstance, isRunning, vastState, instInfo, comfyQueue, comfyJson, getState, putState, idleMs, job } from "./studio.js";

const MIN = 60000, HOUR = 60 * MIN;
const MAX_HOURS = [3, 6, 12, 24];
const SETUP_LIMIT = 2 * HOUR; // ComfyUI に一度もつながらないまま待つ上限
const BUSY_GRACE = HOUR; // 上限に達しても、生成の途中ならここまで待つ
const WHY = { idle: "使っていなかったため", cap: "連続稼働の上限に達したため", setup: "ComfyUI につながらないまま時間がたったため", other: "使っていない別のサーバーだったため", manual: "サイトから停止" };

export const maxHours = (st) => (MAX_HOURS.includes(st.maxHours) ? st.maxHours : 6);
export const capAt = (st) => (st.runningSince ? Math.max(st.capFrom || 0, st.runningSince) + maxHours(st) * HOUR : null);
const mine = (i) => /cutpress/i.test(i.label || "");
const warn = (env, subject, lines) => mailOwner(env, "【スタジオ】" + subject, [...lines, "", "緊急停止：https://cutpress.net/admin/studio/stop", "Vast の画面：https://cloud.vast.ai/instances/"].join("\n"), "CUTPRESS スタジオ").catch(() => false);

// 止めるよう頼んで、頼んだことを st に残す（保存は呼んだ側）。止まったかは次の Cron で確かめる
export async function requestStop(env, st, inst, why) {
  const key = String(inst.id), prev = (st.stopReq || {})[key];
  let error = null;
  try {
    const r = await vast(env, `/instances/${inst.id}/`, { method: "PUT", body: JSON.stringify({ state: "stopped" }) });
    if (r.success === false) error = String(r.msg || r.error || "Vast が受け付けませんでした");
  } catch (e) { error = String(e && e.message || e); }
  st.stopReq = { ...(st.stopReq || {}), [key]: { at: prev ? prev.at : Date.now(), tries: (prev ? prev.tries : 0) + 1, why: prev ? prev.why : why, error } };
  return error;
}
export function forgetStop(st, id) { if (st.stopReq) delete st.stopReq[String(id)]; }

// まだ「順番待ち・生成中」になっているものを確かめ、できていれば保存する
export async function collectJobs(env, max = 6) {
  const list = await env.ORDERS.list({ prefix: P + "job:", limit: 200 });
  const open = list.keys.filter((k) => ["queued", "running"].includes(k.metadata && k.metadata.status)).slice(0, max);
  let left = 0;
  for (const k of open) {
    try {
      const r = await job(env, k.name.slice(P.length + 4));
      if (r.job && ["queued", "running"].includes(r.job.status)) left++;
    } catch (e) { left++; console.error("studio collect:", e && e.message); }
  }
  return { left };
}

async function downloading(env) {
  try { const r = await comfyJson(env, "/cutpress/downloads"); return (r.downloads || []).some((d) => d.state === "running"); } catch { return false; }
}
async function updating(env) {
  try { return !!(await comfyJson(env, "/cutpress/version")).running; } catch { return false; }
}

export async function safetyTick(env) {
  if (!env.VAST_API_KEY || !env.ORDERS) return;
  let list, cur;
  try { list = await listInstances(env); cur = await findInstance(env, list); }
  catch (e) {
    // Vast に聞けない＝止めることもできない。動いているはずなら、30分続いた時点で知らせる
    console.error("studio cron vast:", e.message);
    const st = await getState(env);
    st.vastFail = (st.vastFail || 0) + 1;
    if (st.runningSince && st.vastFail === 3) await warn(env, "Vast に接続できません（GPU が動いたままかもしれません）", ["30分ほど Vast に接続できず、サイトから止められない状態です。", "理由：" + e.message, "サーバー側の見張り番が入っていれば、最後の確認から3時間で自分で止まります。"]);
    await putState(env, st);
    return;
  }
  // 保存を先に。止めるのはそのあと
  await collectJobs(env).catch((e) => console.error("studio collect:", e && e.message));

  const now = Date.now(), st = await getState(env), before = JSON.stringify(st);
  delete st.vastFail;
  const live = list.filter(isRunning), liveIds = new Set(live.map((i) => String(i.id)));

  for (const [id, r] of Object.entries(st.stopReq || {})) {
    if (!liveIds.has(id)) { forgetStop(st, id); st.lastStop = { at: now, id: Number(id), why: r.why }; if (r.why !== "manual") st.lastAutoStop = now; }
  }
  st.seen = Object.fromEntries(Object.entries(st.seen || {}).filter(([id]) => liveIds.has(id)));

  const stop = async (inst, why) => {
    const error = await requestStop(env, st, inst, why);
    const tries = st.stopReq[String(inst.id)].tries;
    console.log("studio: stop", inst.id, why, "try", tries, error || "ok");
    if (tries === 3) await warn(env, "GPU サーバーが止まりません", [`サーバー #${inst.id}（$${Number(inst.dph_total || 0).toFixed(3)}/時）に停止を2回頼みましたが、まだ動いています。`, error ? "Vast の返事：" + error : "Vast は受け付けましたが、止まっていません。", "このあとも10分ごとに頼み直します。Vast の画面でも確認してください。"]);
  };

  for (const inst of live) {
    const id = String(inst.id);
    if (st.stopReq && st.stopReq[id]) { await stop(inst); continue; }
    if (!cur || inst.id !== cur.id) {
      // 切り替える前に使っていたサーバー。ラベルの無いもの（別の用事のもの）は勝手に止めず、画面に出すだけ
      if (!mine(inst) || st.autoStop === false) continue;
      st.seen[id] = st.seen[id] || now;
      if (now - st.seen[id] >= idleMs(env)) await stop(inst, "other");
      continue;
    }
    // 動いているのに記録が無い（Vast の画面から起動した等）ときは、今から数え始める
    if (!st.lastActive || !st.runningSince) { st.lastActive = now; st.runningSince = now; st.comfySeen = false; }
    const q = await comfyQueue(env);
    if (q && !st.comfySeen) { st.comfySeen = true; st.lastActive = now; }
    const busy = !!q && (q.running + q.pending > 0 || await downloading(env) || await updating(env));
    if (busy) st.lastActive = now;
    const cap = capAt(st);
    if (now >= cap && !(busy && now < cap + BUSY_GRACE)) await stop(inst, "cap");
    else if (st.autoStop !== false && !busy && !q && !st.comfySeen) { if (now - st.runningSince >= SETUP_LIMIT) await stop(inst, "setup"); }
    else if (st.autoStop !== false && !busy && now - st.lastActive >= idleMs(env)) await stop(inst, "idle");
    if (q) await comfyJson(env, "/cutpress/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ until: cap + BUSY_GRACE + HOUR }) }).catch(() => null);
  }
  if (!cur || !isRunning(cur)) { delete st.runningSince; delete st.capFrom; st.comfySeen = false; }
  if (JSON.stringify(st) !== before) await putState(env, st);
}

// 画面に出す安全装置の状態
export function safetyStatus(st, list, cur) {
  return {
    maxHours: maxHours(st), capAt: capAt(st), runningSince: st.runningSince || null,
    lastStop: st.lastStop ? { at: st.lastStop.at, id: st.lastStop.id, why: WHY[st.lastStop.why] || "" } : null,
    stopping: cur && st.stopReq && st.stopReq[String(cur.id)] ? st.stopReq[String(cur.id)] : null,
    others: list.filter((i) => isRunning(i) && (!cur || i.id !== cur.id)).map(instInfo),
  };
}

export function safetySettings(st, b) {
  if (MAX_HOURS.includes(Number(b.maxHours))) st.maxHours = Number(b.maxHours);
  if (b.extend) { st.capFrom = Date.now(); st.lastActive = Date.now(); }
}

// 動いているもの・動こうとしているものを全部（または1台だけ）止める
const stoppable = (i) => !["stopped", "offline"].includes(vastState(i)) || isRunning(i);
export async function emergencyStop(env, only) {
  const list = (await listInstances(env)).filter((i) => stoppable(i) && (!only || String(i.id) === String(only)));
  const st = await getState(env), failed = [];
  for (const i of list) { const e = await requestStop(env, st, i, "manual"); if (e) failed.push(`#${i.id}：${e}`); }
  await putState(env, st);
  return { ok: !failed.length, stopped: list.length - failed.length, failed };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NAMES = { running: "稼働中（料金がかかっています）", starting: "起動中", scheduling: "GPUの空き待ち（空くと動き出します）", stopping: "停止中", stopped: "停止", offline: "オフライン" };

// 緊急停止のページ。JavaScript なしで動く。iPhone のホーム画面に置いておける
export async function stopPage(env, done) {
  let list = [], error = "";
  try { if (!env.VAST_API_KEY) throw new Error("VAST_API_KEY が登録されていません"); list = await listInstances(env); } catch (e) { error = e.message; }
  const on = list.filter(stoppable), rate = on.filter(isRunning).reduce((a, i) => a + (Number(i.dph_total) || 0), 0);
  const head = error ? "Vast に接続できません" : on.length ? `動いているサーバー：${on.length}台` : "すべて止まっています";
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-title" content="緊急停止"><title>緊急停止｜CUTPRESS</title>${done && on.length ? '<meta http-equiv="refresh" content="6;url=/admin/studio/stop?done=1">' : ""}
<style>body{margin:0;background:#F5F3ED;color:#171819;font-family:system-ui,-apple-system,"Hiragino Sans",sans-serif;line-height:1.6}main{max-width:520px;margin:0 auto;padding:20px 16px calc(40px + env(safe-area-inset-bottom))}h1{font-size:22px;margin:0 0 4px}p{margin:6px 0 16px}
.s{background:#fff;border:1px solid #D9D5CA;border-radius:8px;padding:14px;margin:0 0 12px;display:flex;justify-content:space-between;gap:12px;align-items:center}.s b{display:block}.s span{font-size:13px;color:#55524B}
button{font:inherit;font-weight:700;border-radius:8px;border:1px solid #B4472A;color:#B4472A;background:#fff;min-height:44px;padding:0 16px;white-space:nowrap}.s form{flex:none}.all{width:100%;min-height:76px;font-size:22px;background:#B4472A;color:#fff;margin:0 0 20px}.ok{color:#2F6B3A;font-weight:700}.ng{color:#8a1c1c;font-weight:700}a{color:#171819}</style></head><body><main>
<h1>${head}</h1><p>${error ? `<span class="ng">${esc(error)}</span><br><a href="https://cloud.vast.ai/instances/">Vast の画面で止める</a>` : rate ? `合計 $${rate.toFixed(3)}/時` : "GPU の料金はかかっていません（借りたままのディスク代は別です）"}</p>
${done ? `<p class="ok">停止を頼みました。${on.length ? "止まるまで自動で表示を更新します。" : ""}</p>` : ""}
${on.length ? `<form method="post" action="/admin/studio/stop"><button class="all" name="id" value="all">全部止める</button></form>` : ""}
${list.map((i) => { const v = instInfo(i); return `<div class="s"><div><b>#${v.id} ${esc(v.gpu)}</b><span>${esc(NAMES[v.state] || v.state)}${v.dph != null ? ` · $${v.dph.toFixed(3)}/時` : ""}</span></div>${stoppable(i) ? `<form method="post" action="/admin/studio/stop"><button name="id" value="${v.id}">止める</button></form>` : ""}</div>`; }).join("")}
<p><a href="/admin/studio/stop">表示を更新</a>　<a href="/admin/studio">スタジオへ</a></p></main></body></html>`;
}
