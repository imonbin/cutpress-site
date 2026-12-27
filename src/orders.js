// 注文の受付・管理・Printify への自動発注。
//
// Cloudflare の「設定 → 変数とシークレット」に、種類「シークレット」で登録するもの：
//   ADMIN_KEY        … 管理ページに入るための合言葉（長めのランダムな文字列）
//   BANK_INFO        … お客さまに表示する振込先。1行で「銀行名／支店／種別 口座番号／名義」のように「／」で区切ると改行して表示
//   PRINTIFY_TOKEN   … Printify のアクセストークン（GitHub に入れたものと同じでよい）
//   PRINTIFY_SHOP_ID … （任意）Printify のショップ番号。空なら最初のショップを使う
// 注文は KV（ORDERS）に保存する。
import { EmailMessage } from "cloudflare:email";

const PF = "https://api.printify.com/v1";
const MAX_IMAGE = 15 * 1024 * 1024;
const PREFS = [
  ["北海道", "Hokkaido"], ["青森県", "Aomori"], ["岩手県", "Iwate"], ["宮城県", "Miyagi"], ["秋田県", "Akita"],
  ["山形県", "Yamagata"], ["福島県", "Fukushima"], ["茨城県", "Ibaraki"], ["栃木県", "Tochigi"], ["群馬県", "Gunma"],
  ["埼玉県", "Saitama"], ["千葉県", "Chiba"], ["東京都", "Tokyo"], ["神奈川県", "Kanagawa"], ["新潟県", "Niigata"],
  ["富山県", "Toyama"], ["石川県", "Ishikawa"], ["福井県", "Fukui"], ["山梨県", "Yamanashi"], ["長野県", "Nagano"],
  ["岐阜県", "Gifu"], ["静岡県", "Shizuoka"], ["愛知県", "Aichi"], ["三重県", "Mie"], ["滋賀県", "Shiga"],
  ["京都府", "Kyoto"], ["大阪府", "Osaka"], ["兵庫県", "Hyogo"], ["奈良県", "Nara"], ["和歌山県", "Wakayama"],
  ["鳥取県", "Tottori"], ["島根県", "Shimane"], ["岡山県", "Okayama"], ["広島県", "Hiroshima"], ["山口県", "Yamaguchi"],
  ["徳島県", "Tokushima"], ["香川県", "Kagawa"], ["愛媛県", "Ehime"], ["高知県", "Kochi"], ["福岡県", "Fukuoka"],
  ["佐賀県", "Saga"], ["長崎県", "Nagasaki"], ["熊本県", "Kumamoto"], ["大分県", "Oita"], ["宮崎県", "Miyazaki"],
  ["鹿児島県", "Kagoshima"], ["沖縄県", "Okinawa"],
];
const STATUS = {
  awaiting_payment: "お振込み待ち",
  paid: "入金確認済み（発注準備中）",
  in_production: "製作中",
  shipped: "発送済み",
  cancelled: "キャンセル",
  error: "確認中（店から連絡します）",
};

// ---------- 共通 ----------
export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
export function html(body, status = 200, headers = {}) {
  return new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...headers } });
}
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function randHex(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function newOrderId() {
  const d = new Date(Date.now() + 9 * 3600e3);
  const ymd = d.toISOString().slice(2, 10).replace(/-/g, "");
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => abc[x % abc.length]).join("");
  return `CP${ymd}-${r}`;
}
async function sha256(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function yen(n) {
  return "¥" + Number(n).toLocaleString("ja-JP");
}
export function sameOrigin(request, url) {
  const o = request.headers.get("Origin");
  return !o || new URL(o).host === url.host;
}
// 振込先は1行で登録してもらい、「／」で改行して見せる
function bankText(env) {
  return String(env.BANK_INFO || "").split(/\s*[／|]\s*/).join("\n");
}
function now() {
  return new Date().toISOString();
}
async function getOrder(env, id) {
  if (!/^CP\d{6}-[A-Z0-9]{4}$/.test(id || "")) return null;
  return env.ORDERS.get("order:" + id, "json");
}
async function putOrder(env, o) {
  o.updated = now();
  await env.ORDERS.put("order:" + o.id, JSON.stringify(o));
}
function log(o, msg) {
  (o.log ||= []).push({ t: now(), msg });
}

async function loadPricing(env, url) {
  const r = await env.ASSETS.fetch(new Request(url.origin + "/data/pricing.json"));
  if (!r.ok) throw new Error("pricing");
  return r.json();
}
async function loadVariants(env, url) {
  const r = await env.ASSETS.fetch(new Request(url.origin + "/data/printify_variants.json"));
  return r.ok ? r.json() : {};
}

export async function mailOwner(env, subject, body) {
  if (!env.CONTACT_TO || !env.SEND_EMAIL) return false;
  const b64 = (s) => {
    const bytes = new TextEncoder().encode(s);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const raw = [
    `From: =?UTF-8?B?${b64("CUTPRESS 注文受付")}?= <form@cutpress.net>`,
    `To: <${env.CONTACT_TO}>`,
    `Subject: =?UTF-8?B?${b64(subject)}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@cutpress.net>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(body).replace(/.{1,76}/g, "$&\r\n").trimEnd(),
  ].join("\r\n");
  try {
    await env.SEND_EMAIL.send(new EmailMessage("form@cutpress.net", env.CONTACT_TO, raw));
    return true;
  } catch (e) {
    console.error("order mail failed:", e && e.message);
    return false;
  }
}

// ---------- 注文を受ける ----------
export async function handleOrder(request, env, url) {
  if (!sameOrigin(request, url)) return json({ ok: false, error: "origin" }, 403);
  if (!env.ORDERS) return json({ ok: false, error: "setup", detail: "注文の保存先（ORDERS）がありません" }, 503);
  if (!env.BANK_INFO) return json({ ok: false, error: "setup", detail: "振込先（BANK_INFO）が登録されていません" }, 503);

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "format" }, 400);
  }
  const g = (k, max = 200) => String(form.get(k) ?? "").trim().slice(0, max);
  if (g("website")) return json({ ok: true, id: "CP000000-TEST" }); // 迷惑送信対策

  const pricing = await loadPricing(env, url);
  const key = g("item");
  const qty = Math.max(1, Math.min(10, parseInt(g("qty"), 10) || 1));
  let service, item, unit, ship = 0, variant = null;
  const color = g("color", 60), size = g("size", 30);

  if (key.startsWith("pf-")) {
    service = "printify";
    item = (pricing.printify?.items || []).find((i) => `pf-${i.blueprint_id}-${i.provider_id}` === key);
    if (!item || !item.price_yen) return json({ ok: false, error: "item" }, 400);
    const sizes = item.order_sizes || [];
    if (sizes.length && !sizes.includes(size)) return json({ ok: false, error: "size" }, 400);
    const vars = (await loadVariants(env, url))[`${item.blueprint_id}-${item.provider_id}`] || [];
    variant = vars.find((v) => (v.size || "") === size && (!color || (v.color || "") === color));
    if (!variant) return json({ ok: false, error: "variant" }, 400);
    unit = item.price_yen;
  } else if (key.startsWith("sz-")) {
    service = "suzuri";
    const sid = key.slice(3);
    item = (pricing.suzuri?.items || []).find((i) => String(i.id ?? i.name) === sid);
    if (!item || !item.price_yen) return json({ ok: false, error: "item" }, 400);
    if (pricing.suzuri.shipping_yen == null) return json({ ok: false, error: "suzuri_shipping" }, 400);
    unit = item.price_yen;
    ship = pricing.suzuri.shipping_yen;
  } else {
    return json({ ok: false, error: "item" }, 400);
  }

  const c = {
    name: g("name", 60), name_en: g("name_en", 60), email: g("email", 120), phone: g("phone", 30),
    zip: g("zip", 10), pref: g("pref", 10), city: g("city", 120), address1: g("address1", 200), address2: g("address2", 200),
  };
  if (!c.name || !c.zip || !c.pref || !c.city || !c.address1 || !c.phone) return json({ ok: false, error: "address" }, 400);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(c.email)) return json({ ok: false, error: "email" }, 400);
  if (!PREFS.some((p) => p[0] === c.pref)) return json({ ok: false, error: "pref" }, 400);
  if (service === "printify") {
    const ascii = /^[\x20-\x7E]+$/;
    if (!ascii.test(c.name_en) || !ascii.test(c.city) || !ascii.test(c.address1) || (c.address2 && !ascii.test(c.address2)))
      return json({ ok: false, error: "romaji" }, 400);
  }
  if (g("agree") !== "yes") return json({ ok: false, error: "agree" }, 400);

  const file = form.get("image");
  if (!file || typeof file === "string" || !file.size) return json({ ok: false, error: "image" }, 400);
  if (file.size > MAX_IMAGE) return json({ ok: false, error: "image_size" }, 400);
  if (!["image/png", "image/jpeg"].includes(file.type)) return json({ ok: false, error: "image_type" }, 400);

  const id = newOrderId();
  const imgToken = randHex(16);
  await env.ORDERS.put("img:" + id, await file.arrayBuffer(), { metadata: { type: file.type } });

  const total = unit * qty + ship;
  const o = {
    id, token: randHex(12), imgToken, created: now(), status: "awaiting_payment", service,
    item: service === "printify"
      ? { key, name: item.name, blueprint_id: item.blueprint_id, provider_id: item.provider_id, variant_id: variant.id }
      : { key, name: item.name, suzuri_id: item.id ?? null },
    color, size, qty, unit_yen: unit, ship_yen: ship, total_yen: total,
    customer: c, note: g("note", 1000),
    image: { name: (file.name || "").slice(0, 120), type: file.type, bytes: file.size },
  };
  log(o, "注文を受け付けました");
  await putOrder(env, o);

  const site = url.origin;
  await mailOwner(env, `【CUTPRESS】新しい注文 ${id}（${yen(total)}）`, [
    `新しい注文が入りました。お振込みを確認したら、管理ページで「入金確認」を押してください。`,
    "",
    `注文番号：${id}`,
    `サービス：${service === "printify" ? "Printify（自動で発注）" : "SUZURI（手動で発注）"}`,
    `商品：${item.name}　色：${color || "—"}　サイズ：${size || "—"}　数量：${qty}`,
    `合計：${yen(total)}`,
    `お名前：${c.name}`,
    "",
    `管理ページ：${site}/admin`,
  ].join("\n"));

  return json({
    ok: true, id, total, bank: bankText(env),
    status_url: `${site}/order-status.html?id=${id}&k=${o.token}`,
  });
}

// ---------- お客さま向けの注文状況 ----------
export async function handleStatus(request, env, url) {
  const o = await getOrder(env, url.searchParams.get("id"));
  if (!o || o.token !== url.searchParams.get("k")) return json({ ok: false, error: "notfound" }, 404);
  if (o.service === "printify" && o.status === "in_production" && o.printify?.order_id) {
    const last = Date.parse(o.printify.checked || 0);
    if (Date.now() - last > 3600e3) await refreshPrintify(env, o).catch(() => {});
  }
  return json({
    ok: true, id: o.id, status: o.status, status_label: STATUS[o.status] || o.status,
    item: o.item.name, color: o.color, size: o.size, qty: o.qty, total: o.total_yen, created: o.created,
    bank: o.status === "awaiting_payment" ? bankText(env) : null,
    tracking: o.tracking || [],
  });
}

// ---------- 画像（Printify の取り込みと管理ページ用） ----------
export async function handleImage(request, env, url) {
  const id = url.pathname.split("/")[2];
  const o = await getOrder(env, id);
  if (!o || o.imgToken !== url.searchParams.get("k")) return new Response("not found", { status: 404 });
  const { value, metadata } = await env.ORDERS.getWithMetadata("img:" + id, "arrayBuffer");
  if (!value) return new Response("not found", { status: 404 });
  return new Response(value, { headers: { "Content-Type": metadata?.type || "image/png", "Cache-Control": "private, max-age=3600", "X-Robots-Tag": "noindex" } });
}

// ---------- Printify ----------
async function pf(env, path, init = {}) {
  const r = await fetch(PF + path, {
    ...init,
    headers: { Authorization: `Bearer ${env.PRINTIFY_TOKEN}`, "Content-Type": "application/json", "User-Agent": "cutpress-site", ...(init.headers || {}) },
  });
  const text = await r.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!r.ok) throw new Error(`Printify ${r.status}: ${typeof body === "string" ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`);
  return body;
}
async function shopId(env) {
  if (env.PRINTIFY_SHOP_ID) return env.PRINTIFY_SHOP_ID;
  const shops = await pf(env, "/shops.json");
  if (!Array.isArray(shops) || !shops.length) throw new Error("Printify にショップがありません（API用のショップを作ってください）");
  return shops[0].id;
}
async function sendToPrintify(env, o, site) {
  if (!env.PRINTIFY_TOKEN) throw new Error("PRINTIFY_TOKEN が登録されていません");
  const shop = await shopId(env);
  const c = o.customer;
  const pref = PREFS.find((p) => p[0] === c.pref)?.[1] || c.pref;
  const [first, ...rest] = c.name_en.split(/\s+/);
  const body = {
    external_id: o.id,
    label: o.id,
    line_items: [{
      blueprint_id: o.item.blueprint_id,
      print_provider_id: o.item.provider_id,
      variant_id: o.item.variant_id,
      print_areas: { front: `${site}/img/${o.id}?k=${o.imgToken}` },
      quantity: o.qty,
    }],
    shipping_method: 1,
    send_shipping_notification: false,
    address_to: {
      first_name: first || c.name_en, last_name: rest.join(" ") || "-", email: c.email, phone: c.phone,
      country: "JP", region: pref, address1: c.address1, address2: c.address2 || "", city: c.city, zip: c.zip,
    },
  };
  const made = await pf(env, `/shops/${shop}/orders.json`, { method: "POST", body: JSON.stringify(body) });
  o.printify = { shop, order_id: made.id };
  await pf(env, `/shops/${shop}/orders/${made.id}/send_to_production.json`, { method: "POST", body: "{}" });
  o.printify.sent = now();
}
async function refreshPrintify(env, o) {
  const p = o.printify;
  const r = await pf(env, `/shops/${p.shop}/orders/${p.order_id}.json`);
  p.checked = now();
  p.status = r.status;
  const ships = (r.shipments || []).map((s) => ({ carrier: s.carrier, number: s.number, url: s.url }));
  if (ships.length) {
    o.tracking = ships;
    if (o.status === "in_production") {
      o.status = "shipped";
      log(o, "Printify から発送されました");
    }
  }
  if (r.status === "canceled" && o.status !== "cancelled") {
    o.status = "error";
    log(o, "Printify 側で注文がキャンセルされました");
  }
  await putOrder(env, o);
}

// ---------- 管理ページ ----------
export async function isAdmin(request, env) {
  if (!env.ADMIN_KEY) return false;
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)cp_admin=([0-9a-f]{64})/);
  return !!m && m[1] === (await sha256("cutpress:" + env.ADMIN_KEY));
}

const ADMIN_CSS = `a{color:#171819;text-underline-offset:3px}body{font-family:system-ui,-apple-system,"Hiragino Sans",sans-serif;margin:0;background:#F5F3ED;color:#171819}
main{max-width:880px;margin:0 auto;padding:24px 16px 80px}h1{font-size:24px}h2{font-size:18px;margin:0 0 8px}
.card{background:#fff;border:1px solid #D9D5CA;border-radius:6px;padding:16px;margin:0 0 16px}
.row{display:flex;gap:16px;flex-wrap:wrap}.row img{width:140px;height:140px;object-fit:contain;background:#eee;border-radius:4px}
.muted{color:#55524B;font-size:14px}.tag{display:inline-block;padding:2px 8px;border-radius:3px;background:#171819;color:#fff;font-size:12px}
.tag.awaiting_payment{background:#B4472A}.tag.error{background:#8a1c1c}.tag.shipped,.tag.cancelled{background:#888}
button{min-height:44px;padding:0 16px;border-radius:4px;border:1px solid #171819;background:#171819;color:#fff;font-size:15px;margin:4px 8px 0 0}
button.sub{background:#fff;color:#171819}input{box-sizing:border-box;width:100%;max-width:360px;min-height:48px;font-size:16px;padding:10px 12px;border:1px solid #A8A397;border-radius:4px;background:#fff;-webkit-appearance:none;appearance:none;margin:4px 8px 0 0}
pre{white-space:pre-wrap;background:#F5F3ED;padding:8px;border-radius:4px;font-size:13px}
.filters a{margin-right:12px}`;

export function adminPage(title, inner) {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${ADMIN_CSS}</style></head><body><main>${inner}</main></body></html>`;
}

export async function handleAdmin(request, env, url) {
  if (!env.ADMIN_KEY) return html(adminPage("管理", "<h1>管理ページ</h1><p>ADMIN_KEY が登録されていません。</p>"), 503);

  if (request.method === "POST" && url.pathname === "/admin/login") {
    if (!sameOrigin(request, url)) return html("forbidden", 403);
    const f = await request.formData();
    if (String(f.get("key") || "") !== env.ADMIN_KEY) return html(adminPage("管理", loginForm("合言葉が違います。")), 401);
    const v = await sha256("cutpress:" + env.ADMIN_KEY);
    return new Response(null, { status: 303, headers: { Location: "/admin", "Set-Cookie": `cp_admin=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${60 * 60 * 24 * 90}` } });
  }
  if (!(await isAdmin(request, env))) return html(adminPage("管理", loginForm("")));

  if (request.method === "POST" && url.pathname === "/admin/action") {
    if (!sameOrigin(request, url)) return html("forbidden", 403);
    const f = await request.formData();
    const o = await getOrder(env, String(f.get("id") || ""));
    if (!o) return html(adminPage("管理", "<p>注文が見つかりません。<a href='/admin'>戻る</a></p>"), 404);
    const action = String(f.get("action") || "");
    try {
      if (action === "paid" && o.status === "awaiting_payment") {
        log(o, "入金を確認しました");
        if (o.service === "printify") {
          o.status = "paid";
          await putOrder(env, o);
          await sendToPrintify(env, o, url.origin);
          o.status = "in_production";
          log(o, `Printify に発注しました（${o.printify.order_id}）`);
        } else {
          o.status = "paid";
          log(o, "SUZURI での発注待ち");
        }
      } else if (action === "retry" && (o.status === "error" || o.status === "paid") && o.service === "printify") {
        await sendToPrintify(env, o, url.origin);
        o.status = "in_production";
        log(o, `Printify に発注しました（${o.printify.order_id}）`);
      } else if (action === "ordered" && o.status === "paid" && o.service === "suzuri") {
        o.status = "in_production";
        log(o, `SUZURI に発注しました ${String(f.get("memo") || "").slice(0, 100)}`);
      } else if (action === "shipped" && ["paid", "in_production"].includes(o.status)) {
        o.status = "shipped";
        const t = String(f.get("tracking") || "").trim().slice(0, 200);
        if (t) o.tracking = [{ carrier: "", number: t, url: "" }];
        log(o, "発送済みにしました");
      } else if (action === "refresh" && o.printify?.order_id) {
        await refreshPrintify(env, o);
      } else if (action === "cancel" && ["awaiting_payment", "paid", "error"].includes(o.status)) {
        o.status = "cancelled";
        log(o, "キャンセルしました");
      }
    } catch (e) {
      o.status = "error";
      log(o, "エラー：" + String(e && e.message || e).slice(0, 300));
    }
    await putOrder(env, o);
    return new Response(null, { status: 303, headers: { Location: "/admin#" + o.id } });
  }

  // 一覧
  const show = url.searchParams.get("show") || "open";
  const list = await env.ORDERS.list({ prefix: "order:", limit: 1000 });
  const orders = (await Promise.all(list.keys.map((k) => env.ORDERS.get(k.name, "json")))).filter(Boolean)
    .sort((a, b) => b.created.localeCompare(a.created))
    .filter((o) => show === "all" || !["shipped", "cancelled"].includes(o.status))
    .slice(0, 100);
  const cards = orders.map((o) => orderCard(o, url.origin)).join("") || "<p class='muted'>表示する注文はありません。</p>";
  return html(adminPage("注文の管理", `<h1>注文の管理</h1>
<p class="filters"><a href="/admin">対応中</a><a href="/admin?show=all">すべて</a></p>${cards}`));
}

function loginForm(msg) {
  return `<h1>管理ページ</h1>${msg ? `<p style="color:#8a1c1c">${esc(msg)}</p>` : ""}
<form method="post" action="/admin/login"><p><input type="password" name="key" placeholder="合言葉" autocomplete="current-password" required></p><button>入る</button></form>`;
}

function orderCard(o, site) {
  const c = o.customer;
  const btn = (action, label, cls = "") => `<form method="post" action="/admin/action" style="display:inline"><input type="hidden" name="id" value="${o.id}"><input type="hidden" name="action" value="${action}"><button class="${cls}">${label}</button></form>`;
  const acts = [];
  if (o.status === "awaiting_payment") {
    acts.push(btn("paid", o.service === "printify" ? "入金確認 → Printifyに発注" : "入金確認"));
    acts.push(btn("cancel", "キャンセル", "sub"));
  }
  if (o.status === "paid" && o.service === "suzuri") {
    acts.push(`<form method="post" action="/admin/action" style="display:inline"><input type="hidden" name="id" value="${o.id}"><input type="hidden" name="action" value="ordered"><input name="memo" placeholder="SUZURIの注文番号（任意）"><button>SUZURIに発注した</button></form>`);
  }
  if ((o.status === "error" || o.status === "paid") && o.service === "printify") acts.push(btn("retry", "Printifyにもう一度発注"));
  if (o.status === "in_production" && o.printify?.order_id) acts.push(btn("refresh", "発送状況を確認", "sub"));
  if (["paid", "in_production"].includes(o.status) && o.service === "suzuri") {
    acts.push(`<form method="post" action="/admin/action" style="display:inline"><input type="hidden" name="id" value="${o.id}"><input type="hidden" name="action" value="shipped"><input name="tracking" placeholder="追跡番号（任意）"><button>発送済みにする</button></form>`);
  }
  if (o.status === "error") acts.push(btn("cancel", "キャンセル", "sub"));
  const addr = `〒${c.zip} ${c.pref}${c.city} ${c.address1} ${c.address2 || ""}`;
  return `<div class="card" id="${o.id}">
<h2>${o.id}　<span class="tag ${o.status}">${esc(STATUS[o.status] || o.status)}</span></h2>
<div class="row"><a href="${site}/img/${o.id}?k=${o.imgToken}" target="_blank"><img src="${site}/img/${o.id}?k=${o.imgToken}" alt=""></a>
<div><p><strong>${o.service === "printify" ? "Printify" : "SUZURI"}</strong>　${esc(o.item.name)}<br>
色：${esc(o.color || "—")}　サイズ：${esc(o.size || "—")}　数量：${o.qty}<br>
合計 <strong>${yen(o.total_yen)}</strong>（単価 ${yen(o.unit_yen)}${o.ship_yen ? `＋送料 ${yen(o.ship_yen)}` : ""}）</p>
<p class="muted">${esc(c.name)}${c.name_en ? `（${esc(c.name_en)}）` : ""}　${esc(c.email)}　${esc(c.phone)}<br>${esc(addr)}</p>
${o.note ? `<p class="muted">メモ：${esc(o.note)}</p>` : ""}
${o.printify?.order_id ? `<p class="muted">Printify 注文：${esc(o.printify.order_id)}　状態：${esc(o.printify.status || "—")}</p>` : ""}
${(o.tracking || []).length ? `<p class="muted">追跡：${o.tracking.map((t) => esc(`${t.carrier || ""} ${t.number}`)).join("、")}</p>` : ""}
</div></div>
<div>${acts.join("")}</div>
<details><summary class="muted">記録</summary><pre>${esc((o.log || []).map((l) => `${new Date(Date.parse(l.t) + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ")}  ${l.msg}`).join("\n"))}</pre></details>
</div>`;
}
