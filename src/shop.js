// 音楽ショップ（/shop）。Stripe Checkout で支払い、R2 に置いた音源を購入者だけに渡す。
//
// Cloudflare の「設定 → 変数とシークレット」に、種類「シークレット」で登録するもの：
//   STRIPE_SECRET_KEY     … Stripe の秘密キー（最初は sk_test_ で始まるテスト用）
//   STRIPE_WEBHOOK_SECRET … Stripe の Webhook の署名シークレット（whsec_ で始まる）
// 音源は公開リポジトリには置かず、R2（MUSIC）に「曲のslug.拡張子」の名前で入れる（/admin/shop から入れられる）。
import { json, html, esc, yen, sameOrigin, isAdmin, adminPage, mailOwner } from "./orders.js";

const STRIPE = "https://api.stripe.com/v1";
const DOWNLOAD_DAYS = 30;
const EXTS = { mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac", aif: "audio/aiff", aiff: "audio/aiff", zip: "application/zip" };

async function loadShop(env, url) {
  const r = await env.ASSETS.fetch(new Request(url.origin + "/data/shop.json"));
  if (!r.ok) throw new Error("shop.json");
  return r.json();
}

async function stripe(env, path, params) {
  const init = { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } };
  if (params) {
    init.method = "POST";
    init.headers["Content-Type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(params).toString();
  }
  const r = await fetch(STRIPE + path, init);
  const body = await r.json();
  if (!r.ok) {
    const e = new Error(`Stripe ${r.status}: ${body.error?.message || ""}`.slice(0, 300));
    e.status = r.status;
    throw e;
  }
  return body;
}

export async function handleShop(request, env, url) {
  const p = url.pathname;
  try {
    if (p === "/api/shop/webhook" && request.method === "POST") return await webhook(request, env, url);
    if (!env.STRIPE_SECRET_KEY) return json({ ok: false, error: "setup" }, 503);
    if (p === "/api/shop/checkout" && request.method === "POST") return await checkout(request, env, url);
    if (p === "/api/shop/order" && request.method === "GET") return await order(env, url);
    if (p === "/api/shop/download" && request.method === "GET") return await download(request, env, url);
  } catch (e) {
    console.error("shop:", e && e.message);
    return json({ ok: false, error: "server" }, 502);
  }
  return json({ ok: false, error: "notfound" }, 404);
}

// ---------- 購入手続き ----------
// 値段はお客さまの画面からは受け取らず、必ず shop.json から読む
async function checkout(request, env, url) {
  if (!sameOrigin(request, url)) return json({ ok: false, error: "origin" }, 403);
  let data;
  try { data = await request.json(); } catch { return json({ ok: false, error: "format" }, 400); }
  const shop = await loadShop(env, url);
  if (!shop.open) return json({ ok: false, error: "closed" }, 503);
  if (!Array.isArray(data?.items)) return json({ ok: false, error: "format" }, 400);
  const slugs = [...new Set(data.items.map(String))];
  if (!slugs.length || slugs.length > 100) return json({ ok: false, error: "items" }, 400);

  let lines;
  if (slugs.includes("all")) {
    if (!shop.bundle?.price_yen) return json({ ok: false, error: "items" }, 400);
    lines = [{ slug: "all", title: shop.bundle.title, price: shop.bundle.price_yen }];
  } else {
    lines = slugs.map((s) => shop.tracks.find((t) => t.slug === s)).filter((t) => t && t.price_yen > 0)
      .map((t) => ({ slug: t.slug, title: `${t.title} — ${t.artist}`, price: t.price_yen }));
    if (lines.length !== slugs.length) return json({ ok: false, error: "items" }, 400);
  }

  // 全曲パックは、買った時点の曲目を記録する（あとで曲が増減しても変わらない）
  const bought = lines[0].slug === "all" ? shop.tracks.map((t) => t.slug) : lines.map((l) => l.slug);

  // 音源がまだ入っていない曲は売らない
  if (!env.MUSIC) return json({ ok: false, error: "setup" }, 503);
  const files = await fileMap(env);
  const missing = bought.filter((s) => !files.has(s));
  if (missing.length) return json({ ok: false, error: "nofile", items: missing }, 409);

  const q = {
    mode: "payment",
    locale: "ja",
    success_url: `${url.origin}/shop-thanks?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${url.origin}/shop`,
    "custom_text[submit][message]": "ダウンロード商品です。お支払い後すぐに受け取れます。お客さまのご都合による返品・返金はお受けできません。",
  };
  lines.forEach((l, i) => {
    q[`line_items[${i}][quantity]`] = "1";
    q[`line_items[${i}][price_data][currency]`] = "jpy";
    q[`line_items[${i}][price_data][unit_amount]`] = String(l.price);
    q[`line_items[${i}][price_data][product_data][name]`] = l.title;
  });
  // Stripe の metadata は1つ500文字までなので分けて入れる
  let n = 0, cur = "";
  for (const s of bought) {
    if ((cur + "," + s).length > 480) { q[`metadata[tracks_${n++}]`] = cur; cur = ""; }
    cur += (cur ? "," : "") + s;
  }
  q[`metadata[tracks_${n}]`] = cur;
  q["metadata[kind]"] = "music";

  const s = await stripe(env, "/checkout/sessions", q);
  return json({ ok: true, url: s.url });
}

// ---------- 購入の確認 ----------
async function getSession(env, id) {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id || "")) return null;
  let s;
  try {
    s = await stripe(env, `/checkout/sessions/${id}?expand[]=payment_intent.latest_charge`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
  return s.metadata?.kind === "music" ? s : null;
}
function boughtSlugs(s) {
  return Object.keys(s.metadata).filter((k) => /^tracks_\d+$/.test(k))
    .sort((a, b) => a.slice(7) - b.slice(7)).flatMap((k) => s.metadata[k].split(",")).filter(Boolean);
}
function sessionState(s) {
  const c = s.payment_intent?.latest_charge;
  if (c && (c.refunded || c.disputed)) return "refunded";
  if (s.payment_status !== "paid") return s.status === "expired" ? "expired" : "waiting";
  // コンビニ払いなどは入金が遅れるので、入金の時刻から数える
  if (Date.now() / 1000 - (c?.created || s.created) > DOWNLOAD_DAYS * 86400) return "expired";
  return "paid";
}

async function order(env, url) {
  const s = await getSession(env, url.searchParams.get("session_id"));
  if (!s) return json({ ok: false, error: "notfound" }, 404);
  const state = sessionState(s);
  const out = { ok: true, state, total: s.amount_total, days: DOWNLOAD_DAYS, tracks: [] };
  if (state === "paid") {
    const shop = await loadShop(env, url);
    out.tracks = boughtSlugs(s).map((slug) => {
      const t = shop.tracks.find((x) => x.slug === slug);
      return { slug, title: t?.title || slug, artist: t?.artist || "", url: `/api/shop/download?session_id=${s.id}&track=${encodeURIComponent(slug)}` };
    });
  }
  return json(out);
}

// ---------- 音源 ----------
async function fileMap(env) {
  const m = new Map();
  let cursor;
  do {
    const r = await env.MUSIC.list({ limit: 1000, cursor });
    for (const o of r.objects) {
      const k = o.key.match(/^([a-z0-9-]+)\.([a-z0-9]+)$/);
      if (k && EXTS[k[2]]) m.set(k[1], { key: o.key, size: o.size, ext: k[2] });
    }
    cursor = r.truncated ? r.cursor : null;
  } while (cursor);
  return m;
}

async function download(request, env, url) {
  const s = await getSession(env, url.searchParams.get("session_id"));
  const slug = url.searchParams.get("track") || "";
  if (!s || sessionState(s) !== "paid" || !boughtSlugs(s).includes(slug)) return new Response("ダウンロードできません。info@cutpress.net までご連絡ください。", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const f = (await fileMap(env)).get(slug);
  const obj = f && await env.MUSIC.get(f.key);
  if (!obj) return new Response("音源が見つかりません。info@cutpress.net までご連絡ください。", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(obj.body, { headers: {
    "Content-Type": EXTS[f.ext], "Content-Length": String(obj.size),
    "Content-Disposition": `attachment; filename="${f.key}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex",
  } });
}

// ---------- Stripe からの通知（売れたらメールで知らせる） ----------
async function verify(secret, header, body) {
  const parts = String(header || "").split(",").map((x) => x.split("="));
  const t = parts.find((x) => x[0] === "t")?.[1];
  const sigs = parts.filter((x) => x[0] === "v1").map((x) => x[1]);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const s of sigs) {
    if (!/^[0-9a-f]{64}$/.test(s)) continue;
    const sig = Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
    if (await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(`${t}.${body}`))) return true;
  }
  return false;
}
async function webhook(request, env, url) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ ok: false, error: "setup" }, 503);
  const body = await request.text();
  if (!(await verify(env.STRIPE_WEBHOOK_SECRET, request.headers.get("Stripe-Signature"), body))) return json({ ok: false, error: "signature" }, 400);
  const ev = JSON.parse(body);
  const s = ev.data?.object;
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(ev.type) || s?.metadata?.kind !== "music" || s.payment_status !== "paid")
    return json({ ok: true });
  const seen = "shopsale:" + s.id;
  if (env.ORDERS && await env.ORDERS.get(seen)) return json({ ok: true });
  const slugs = boughtSlugs(s);
  const sent = await mailOwner(env, `【CUTPRESS】曲が売れました（${yen(s.amount_total)}）`, [
    `合計：${yen(s.amount_total)}`, `曲数：${slugs.length}`, `曲：${slugs.join("、")}`,
    `購入者：${s.customer_details?.email || "—"}`, "",
    "お客さまがダウンロードページを見失ったときは、次のリンクを送ってください。",
    `${url.origin}/shop-thanks?session_id=${s.id}`,
  ].join("\n"));
  if (!sent) return json({ ok: false, error: "mail" }, 500); // Stripe があとで送り直す
  if (env.ORDERS) await env.ORDERS.put(seen, "1", { expirationTtl: 86400 * 40 });
  return json({ ok: true });
}

// ---------- 管理ページ（音源を入れる） ----------
export async function handleShopAdmin(request, env, url) {
  if (!(await isAdmin(request, env))) return Response.redirect(url.origin + "/admin", 303);
  if (!env.MUSIC) return html(adminPage("ショップの音源", "<h1>ショップの音源</h1><p>音源の保存先（R2）がまだつながっていません。</p>"), 503);
  const shop = await loadShop(env, url);
  if (request.method === "PUT" && url.pathname === "/admin/shop/file") {
    if (request.headers.get("Origin") !== url.origin) return json({ ok: false, error: "origin" }, 403);
    const m = (url.searchParams.get("name") || "").match(/^([a-z0-9-]+)\.([a-z0-9]+)$/);
    if (!m || !EXTS[m[2]] || !shop.tracks.some((t) => t.slug === m[1])) return json({ ok: false, error: "name" }, 400);
    if (!Number(request.headers.get("Content-Length"))) return json({ ok: false, error: "empty" }, 400);
    const old = (await fileMap(env)).get(m[1]);
    await env.MUSIC.put(m[0], request.body, { httpMetadata: { contentType: EXTS[m[2]] } });
    if (old && old.key !== m[0]) await env.MUSIC.delete(old.key); // 形式を変えて入れ直したとき
    return json({ ok: true });
  }
  const files = await fileMap(env);
  const rows = shop.tracks.map((t) => {
    const f = files.get(t.slug);
    return `<tr><td>${esc(t.title)}<br><span class="muted">${esc(t.slug)}</span></td><td>${yen(t.price_yen || 0)}</td><td id="f-${esc(t.slug)}">${f ? `✓ ${esc(f.ext)} ${(f.size / 1048576).toFixed(1)}MB` : "まだ"}</td></tr>`;
  }).join("");
  return html(adminPage("ショップの音源", `<h1>ショップの音源</h1>
<p>販売する音源をまとめて選べます。ファイル名は「曲のslug.wav」のようにしてください（1つ95MBまで）。同じ曲を入れ直すと差し替わります。</p>
<p><input type="file" id="pick" multiple accept=".mp3,.wav,.flac,.aif,.aiff,.zip"></p><pre id="log" role="status"></pre>
<div class="card"><p>音源あり ${shop.tracks.filter((t) => files.has(t.slug)).length} / ${shop.tracks.length}曲</p><table style="width:100%;text-align:left">${rows}</table></div><p><a href="/admin">注文の管理へ</a></p>
<script>
document.getElementById("pick").onchange = async function () {
  var log = document.getElementById("log"); log.textContent = "";
  for (var f of this.files) {
    var name = f.name.toLowerCase().normalize("NFKC").replace(/[\\s_]+/g, "-");
    var line = document.createElement("div"); line.textContent = f.name + "：送信中…"; log.append(line);
    if (f.size > 95 * 1048576) { line.textContent = f.name + "：95MBを超えています"; continue; }
    try {
      var r = await fetch("/admin/shop/file?name=" + encodeURIComponent(name), { method: "PUT", body: f });
      var d = await r.json();
      line.textContent = f.name + (d.ok ? "：入りました" : d.error === "name" ? "：曲の一覧にない名前か、使えない形式です" : "：入りませんでした（" + d.error + "）");
      if (d.ok) document.getElementById("f-" + name.replace(/\\.[^.]+$/, "")).textContent = "✓ 入れました";
    } catch (e) { line.textContent = f.name + "：通信が切れました。もう一度選んでください"; }
  }
};
</script>`));
}
