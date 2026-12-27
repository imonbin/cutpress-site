// CUTPRESS サイトの入り口。
// ・/api/contact … お問い合わせフォームの送信を受けて、メールで届ける
// ・/api/order ほか … 注文の受付と管理（src/orders.js）
// ・/api/shop/* … 音楽ショップの支払いとダウンロード（src/shop.js）
// ・/admin/studio  … Vast.ai の GPU と ComfyUI を操作するスタジオ（src/studio.js）
// ・それ以外     … dist/ の公開ファイルをそのまま返す
//
// 届け先のメールアドレスは、コードには書かず、Cloudflare の
// 「設定 → 変数とシークレット」に CONTACT_TO という名前で登録する。
// （Email Routing で確認済みの宛先アドレスにしか送れない）
import { EmailMessage } from "cloudflare:email";
import { handleOrder, handleStatus, handleImage, handleAdmin } from "./orders.js";
import { handlePrinteezRequest, handlePrinteezArt } from "./printeez.js";
import { handleShop, handleShopAdmin } from "./shop.js";
import { handleStudio, studioScheduled } from "./studio.js";

const FROM_ADDRESS = "form@cutpress.net";
const FROM_NAME = "CUTPRESS お問い合わせフォーム";
const MAX_LEN = { name: 100, reply: 200, kind: 50, quantity: 20, wear: 100, date: 20, printcolor: 100, message: 5000 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/contact") {
      if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);
      return handleContact(request, env, url);
    }
    if (url.pathname === "/api/printeez-request") return handlePrinteezRequest(request, env, url);
    if (url.pathname === "/api/printeez-art") return handlePrinteezArt(request, env, url);
    if (url.pathname === "/api/order") {
      if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);
      return handleOrder(request, env, url);
    }
    if (url.pathname === "/api/health") {
      // 設定が入っているかだけを返す（中身は出さない）
      const has = (k) => !!env[k];
      return json({ ADMIN_KEY: has("ADMIN_KEY"), BANK_INFO: has("BANK_INFO"), PRINTIFY_TOKEN: has("PRINTIFY_TOKEN"),
        CONTACT_TO: has("CONTACT_TO"), ORDERS: has("ORDERS"), SEND_EMAIL: has("SEND_EMAIL"),
        VAST_API_KEY: has("VAST_API_KEY"), COMFY_URL: has("COMFY_URL"),
        STRIPE_SECRET_KEY: has("STRIPE_SECRET_KEY"), STRIPE_WEBHOOK_SECRET: has("STRIPE_WEBHOOK_SECRET"), MUSIC: has("MUSIC") });
    }
    if (url.pathname.startsWith("/api/shop/")) return handleShop(request, env, url);
    if (url.pathname === "/api/order-status") return handleStatus(request, env, url);
    if (url.pathname.startsWith("/img/")) return handleImage(request, env, url);
    if (url.pathname === "/admin/studio" || url.pathname.startsWith("/admin/studio/")) return handleStudio(request, env, url);
    if (url.pathname === "/admin/shop" || url.pathname.startsWith("/admin/shop/")) return handleShopAdmin(request, env, url);
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return handleAdmin(request, env, url);
    // http で来たら https へ
    if (url.protocol === "http:" && /cutpress\.net$/.test(url.hostname)) {
      return Response.redirect("https://" + url.hostname.replace(/^www\./, "").replace("cuttpress", "cutpress") + url.pathname + url.search, 301);
    }
    // 打ち間違いで買ったドメイン（cuttpress.net）からは正しいドメインへ
    if (/(^|\.)cuttpress\.net$/.test(url.hostname)) {
      return Response.redirect("https://cutpress.net" + url.pathname + url.search, 301);
    }
    // 古い「.html 付き」のURLは、.html なしのURLへ恒久的に転送する（検索エンジン向け）
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname.endsWith(".html")) {
      let p = url.pathname.slice(0, -5);
      if (p === "/index" || p.endsWith("/index")) p = p.slice(0, -5);
      if (p === "/journal") p = "/journal/";
      return Response.redirect("https://" + url.host + p + url.search, 301);
    }
    if (url.pathname === "/journal") return Response.redirect("https://" + url.host + "/journal/" + url.search, 301);
    return env.ASSETS.fetch(request);
  },
  // 10分ごと：スタジオの GPU サーバーを使っていなければ止める（src/studio.js）
  async scheduled(event, env, ctx) {
    ctx.waitUntil(studioScheduled(env));
  },
};

async function handleContact(request, env, url) {
  // ほかのサイトからの送信は受け付けない
  const origin = request.headers.get("Origin");
  if (origin && new URL(origin).host !== url.host) return json({ ok: false, error: "origin" }, 403);

  let data;
  try {
    data = await request.json();
  } catch {
    return json({ ok: false, error: "format" }, 400);
  }

  // 迷惑送信対策：人には見えない欄に入力がある、または入力が速すぎるものは送らない
  if (data.website) return json({ ok: true });
  if (typeof data.elapsed === "number" && data.elapsed < 3000) return json({ ok: true });

  const f = {};
  for (const k of Object.keys(MAX_LEN)) f[k] = String(data[k] ?? "").trim().slice(0, MAX_LEN[k]);
  if (!f.message) return json({ ok: false, error: "message" }, 400);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(f.reply)) return json({ ok: false, error: "reply" }, 400);

  if (!env.CONTACT_TO || !env.SEND_EMAIL) {
    console.error("contact setup missing:", { hasTo: !!env.CONTACT_TO, hasBinding: !!env.SEND_EMAIL });
    return json({ ok: false, error: "setup", detail: !env.CONTACT_TO ? "CONTACT_TO がありません" : "SEND_EMAIL がありません" }, 503);
  }

  const body = [
    "CUTPRESS のサイトから制作の相談が届きました。",
    "",
    `お名前：${f.name || "未記入"}`,
    `ご連絡先：${f.reply}`,
    `作りたいもの：${f.kind || "未記入"}`,
    `希望の枚数：${f.quantity ? f.quantity + "枚" : "未定"}`,
    `ウェア：${f.wear || "未定"}`,
    `希望の納期：${f.date || "未定"}`,
    `希望のシートの色：${f.printcolor || "未定"}`,
    "",
    "相談したいこと：",
    f.message,
    "",
    "――",
    "このメールに返信すると、お客さまのアドレスに届きます。",
  ].join("\n");

  const subject = `【CUTPRESS】制作の相談（${f.name || "お名前未記入"}様）`;
  const raw = [
    `From: ${encodeHeader(FROM_NAME)} <${FROM_ADDRESS}>`,
    `To: <${env.CONTACT_TO}>`,
    `Reply-To: <${f.reply}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@cutpress.net>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(toBase64(body)),
  ].join("\r\n");

  try {
    await env.SEND_EMAIL.send(new EmailMessage(FROM_ADDRESS, env.CONTACT_TO, raw));
  } catch (e) {
    console.error("contact send failed:", e && e.message || e);
    return json({ ok: false, error: "send", detail: String(e && e.message || e).slice(0, 200) }, 502);
  }
  return json({ ok: true });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function encodeHeader(str) {
  return `=?UTF-8?B?${toBase64(str)}?=`;
}

function wrap76(s) {
  return s.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}
