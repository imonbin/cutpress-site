// CUTPRESS スタジオ（/admin/studio）
// Vast.ai の GPU サーバーのオン・オフ、その上の ComfyUI と OpenAI の GPT Image での
// 画像・動画の生成、参照画像・動画、モデルと LoRA の管理を、カットプレスのサイト（iPhone）から行う。
// 管理ページと同じ合言葉（ADMIN_KEY）で入る。
//
// Cloudflare の「変数とシークレット」に登録するもの（コードには書かない）
//   VAST_API_KEY        … Vast.ai の API キー（必須）
//   VAST_INSTANCE_ID    … 操作するインスタンスの番号（省略可。省略すると、ラベルが cutpress の
//                          インスタンス → それも無ければいちばん新しいインスタンスを使う）
//   COMFY_URL           … ComfyUI の固定URL（例 https://comfy.cutpress.net）
//   CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET
//                       … ComfyUI の URL に Cloudflare Access をかけたときのサービストークン（推奨）
//   COMFY_TOKEN         … ComfyUI 側がトークン認証のときだけ（Authorization: Bearer で送る）
//   OPENAI_API_KEY + ENABLE_PAID_APIS=1
//                       … 有料の GPT Image を使うときだけ。どちらかが無ければ画面に出ない（初期設定は無料のみ）
//   MINIMAX_API_KEY + ENABLE_PAID_APIS=1
//                       … 有料の Hailuo H3（MiniMax）動画を使うときだけ。どちらかが無ければ画面に出ない
//   VENICE_API_KEY + ENABLE_PAID_APIS=1
//                       … 有料の Venice（画像・動画の全モデル）を使うときだけ。どちらかが無ければ画面に出ない
//   STUDIO_IDLE_MIN     … 何分使わなければ自動で止めるか（省略時 30）
//                         （連続稼働の上限・止まったかの確認・緊急停止などの安全装置は src/studio-safety.js）
//   CF_TUNNEL_TOKEN / HF_TOKEN / CIVITAI_TOKEN
//                       … サイトから GPU を借りるとき、新しいサーバーに渡して自動セットアップする（推奨）
//   VAST_TEMPLATE_HASH  … 借りるときの ComfyUI テンプレート（省略時は今のサーバーと同じもの）
//
// 生成した画像・動画と、参照用にアップした写真・動画は KV（ORDERS）に studio: で始まる名前で
// 保存するので、Vast を止めたり作り直したりしても、サイトに残る。
// サーバー側の準備（モデル管理の部品など）は ops/comfy/provision.sh。

import { safetyTick, safetyStatus, safetySettings, emergencyStop, stopPage, collectJobs, requestStop, forgetStop } from "./studio-safety.js";
import { FLUX2_KLEIN_LEAN, LTX25_T2V, LTX25_I2V } from "./studio-workflows.js";

const VAST_HOST = "https://console.vast.ai";
const VAST = VAST_HOST + "/api/v0";
export const P = "studio:";
const MAX_FILE = 24 * 1024 * 1024; // KV の1件の上限（25MiB）より少し小さく。これより大きいものは R2（VAULT の studio/）へ
const MAX_BIG = 500 * 1024 * 1024; // R2 に保存する上限
const MAX_REF = 90 * 1024 * 1024; // 参照として読み込む上限（Workers のメモリに収める）
const MAX_REFS = 40; // Venice Seedance 2.5 R2V（画像30・動画10）に合わせる

// ---------- 生成のひな形 ----------
const SIZES = {
  image: { wide: [1280, 720], tall: [720, 1280], square: [1024, 1024] },
  sdxl: { wide: [1344, 768], tall: [768, 1344], square: [1024, 1024] },
  video: { wide: [672, 384], tall: [384, 672], square: [512, 512] },
  h3: { wide: [864, 480], tall: [480, 864], square: [640, 640] },
  wan: { wide: [832, 480], tall: [480, 832], square: [640, 640] },
  gpt: { wide: "1536x1024", tall: "1024x1536", square: "1024x1024" },
};
const GPT_MODELS = { flare: "gpt-image-2.5-flare", sunburst: "gpt-image-2.5-sunburst", g2: "gpt-image-2" };
// Hailuo H3（MiniMax 公式 API・従量課金）。料金は出力1秒あたり（2027-01 時点の公表価格）
// Venice H3 Chili（成人向け対応・従量課金）。768P の公表価格（2026-12-31 時点）。間の秒数は比例で見積もる
const HAILUO_MODELS = {
  h3: { id: "MiniMax-H3", label: "H3（本番）", rates: { "768P": 0.08, "2K": 0.13 } },
  lite: { id: "MiniMax-H3-Lite", label: "H3-Lite（下書き）", rates: { "480P": 0.025, "768P": 0.04 } },
};

// opts は画面に出す項目：refs（参照）/ negative / ckpt / loras / seconds / gpt / steps / cfg / denoise
const PRESETS = {
  gpt: {
    label: "GPT Image（OpenAI）", kind: "image", engine: "openai",
    opts: ["refs", "gpt"], refs: { image: 16, video: 0 },
    hint: "文字だけでも、参照画像を付けて「この人物で」「この服を着せて」などの編集もできます。サーバーを起動しなくても使えます。",
  },
  hailuo: {
    label: "動画 Hailuo H3（MiniMax・音付き・有料）", kind: "video", engine: "minimax",
    opts: ["refs", "hailuo", "seconds"], refs: { image: 9, video: 0 },
    hint: "サーバー不要で、音と台詞まで一緒にできます。参照画像は最大9枚（キャラシートを付けると顔がそろいます）。料金は秒数ぶんだけ（H3 768P で $0.08/秒、Lite 768P で $0.04/秒）。プロンプトは日本語のまま送ります（台詞もそのまま）。",
  },
  venice: {
    label: "動画 Venice（全モデル・有料）", kind: "video", engine: "venice",
    opts: ["refs", "venice"], refs: { image: 30, video: 10 },
    hint: "Venice の動画モデルを全部選べます（文字から／画像から／参照／編集・延長・高画質化）。モデルごとに使える参照の枚数・秒数・解像度が下に出ます。「成人向け対応」は Venice が無検閲と表示するモデルです。プロンプトは日本語のまま送ります。生成後はすぐダウンロードし、ギャラリーから削除推奨です。",
  },
  venice_img: {
    label: "画像 Venice（全モデル・有料）", kind: "image", engine: "venice",
    opts: ["refs", "venice"], refs: { image: 16, video: 0 },
    hint: "Venice の画像モデルを全部選べます（生成／編集）。編集モデルは参照画像が必須で、モデルごとの最大枚数が下に出ます。「成人向け対応」は Venice が無検閲と表示するモデルです。プロンプトは日本語のまま送ります。生成後はすぐダウンロードし、ギャラリーから削除推奨です。",
  },
  image: {
    label: "FLUX.2 Klein（画像・速い）", kind: "image", engine: "comfy",
    opts: ["refs", "loras", "steps"], refs: { image: 4, video: 0 },
    hint: "参照画像を付けると、その人物・服・雰囲気を引き継ぎます（最大4枚）。",
    build(o) {
      const w = clone(FLUX2_KLEIN_LEAN);
      const [x, y] = SIZES.image[o.aspect];
      w["74"].inputs.text = o.prompt;
      w["73"].inputs.noise_seed = o.seed;
      w["62"].inputs.width = x; w["62"].inputs.height = y; w["62"].inputs.steps = o.steps || 4;
      w["66"].inputs.width = x; w["66"].inputs.height = y;
      w["63"].inputs.model = modelLoras(w, ["70", 0], o.loras, 800);
      let pos = ["74", 0];
      o.images.forEach((name, i) => {
        const L = String(820 + i * 3), E = String(821 + i * 3), R = String(822 + i * 3);
        w[L] = { class_type: "LoadImage", inputs: { image: name } };
        w[E] = { class_type: "VAEEncode", inputs: { pixels: [L, 0], vae: ["72", 0] } };
        w[R] = { class_type: "ReferenceLatent", inputs: { conditioning: pos, latent: [E, 0] } };
        pos = [R, 0];
      });
      w["63"].inputs.positive = pos;
      w["9"].inputs.filename_prefix = "cutpress/img";
      return w;
    },
  },
  sdxl: {
    label: "Stable Diffusion（SDXL など・LoRA）", kind: "image", engine: "comfy",
    opts: ["refs", "ckpt", "loras", "negative", "steps", "cfg", "denoise"], refs: { image: 1, video: 0 },
    hint: "モデル（チェックポイント）と LoRA を選んで作ります。参照画像を1枚付けると、それを元に描き直します（変化の強さで調整）。",
    build(o) {
      need(o.ckpt, "モデル（チェックポイント）を選んでください。無ければ「モデル」タブから入れます");
      const [x, y] = SIZES.sdxl[o.aspect];
      const w = { "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: o.ckpt } } };
      let model = ["1", 0], clip = ["1", 1];
      o.loras.forEach((l, i) => {
        const id = String(10 + i);
        w[id] = { class_type: "LoraLoader", inputs: { model, clip, lora_name: l.name, strength_model: l.strength, strength_clip: l.strength } };
        model = [id, 0]; clip = [id, 1];
      });
      if (/pony|illustr|noob/i.test(o.ckpt)) { w["9"] = { class_type: "CLIPSetLastLayer", inputs: { clip, stop_at_clip_layer: -2 } }; clip = ["9", 0]; }
      w["2"] = { class_type: "CLIPTextEncode", inputs: { text: o.prompt, clip } };
      w["3"] = { class_type: "CLIPTextEncode", inputs: { text: o.negative || "lowres, bad anatomy, blurry, watermark, text", clip } };
      let latent, denoise = 1;
      if (o.images[0]) {
        w["20"] = { class_type: "LoadImage", inputs: { image: o.images[0] } };
        w["21"] = { class_type: "ImageScale", inputs: { image: ["20", 0], upscale_method: "lanczos", width: x, height: y, crop: "center" } };
        w["22"] = { class_type: "VAEEncode", inputs: { pixels: ["21", 0], vae: ["1", 2] } };
        latent = ["22", 0]; denoise = o.denoise;
      } else {
        w["4"] = { class_type: "EmptyLatentImage", inputs: { width: x, height: y, batch_size: 1 } };
        latent = ["4", 0];
      }
      w["5"] = { class_type: "KSampler", inputs: { model, seed: o.seed, steps: o.steps || 28, cfg: o.cfg || 6, sampler_name: "dpmpp_2m", scheduler: "karras", positive: ["2", 0], negative: ["3", 0], latent_image: latent, denoise } };
      w["6"] = { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } };
      w["7"] = { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: "cutpress/sd" } };
      return w;
    },
  },
  video: {
    label: "動画 LTX-2.5（文字から・音付き）", kind: "video", engine: "comfy",
    opts: ["loras", "seconds", "negative"], refs: { image: 0, video: 0 },
    hint: "文字だけで動画を作ります。音も一緒にできます。",
    build(o) {
      const w = clone(LTX25_T2V);
      ltxCommon(w, o);
      return w;
    },
  },
  i2v: {
    label: "動画 LTX-2.5（画像から・音付き）", kind: "video", engine: "comfy",
    opts: ["refs", "loras", "seconds", "negative"], refs: { image: 2, video: 0, min: 1 },
    hint: "参照1枚目を最初のコマにして動かします。2枚目を付けると、最後のコマをそれに寄せます。",
    build(o) {
      need(o.images[0], "最初のコマにする画像を、参照に1枚付けてください");
      const w = clone(LTX25_I2V);
      ltxCommon(w, o);
      w["401"].inputs.image = o.images[0];
      if (o.images[1]) {
        w["402"].inputs.image = o.images[1];
      } else {
        // 最後のコマの指定を外す
        for (const k of ["402", "403", "404", "460", "462", "463", "465"]) delete w[k];
        w["377"].inputs.video_latent = ["357", 0];
        w["388"].inputs.positive = ["365", 0]; w["388"].inputs.negative = ["365", 1];
        w["348"].inputs.samples = ["367", 0];
        w["340"].inputs.video_latent = ["349", 0];
        w["391"].inputs.positive = ["365", 0]; w["391"].inputs.negative = ["365", 1];
        w["374"].inputs.samples = ["369", 0];
      }
      return w;
    },
  },
};

// ---- 仕上げ（アップスケール・コマ補間） ----
PRESETS.upscale = {
  label: "仕上げ：画像を高画質に（2倍・4倍）", kind: "image", engine: "comfy",
  opts: ["refs", "upscale"], refs: { image: 1, video: 0, min: 1 }, noPrompt: true,
  hint: "参照に付けた画像を、AIで細部まで描き足して大きくします。プロンプトは不要です。",
  build(o) {
    need(o.images[0], "高画質にする画像を、参照に1枚付けてください");
    const w = {
      "1": { class_type: "LoadImage", inputs: { image: o.images[0] } },
      "2": { class_type: "UpscaleModelLoader", inputs: { model_name: o.upModel || "RealESRGAN_x4plus.pth" } },
      "3": { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["2", 0], image: ["1", 0] } },
    };
    let img = ["3", 0];
    if (o.scale !== 4) { w["4"] = { class_type: "ImageScaleBy", inputs: { image: img, upscale_method: "lanczos", scale_by: 0.5 } }; img = ["4", 0]; }
    w["9"] = { class_type: "SaveImage", inputs: { images: img, filename_prefix: "cutpress/up" } };
    return w;
  },
};
PRESETS.smooth = {
  label: "仕上げ：動画をなめらかに（コマ補間）", kind: "video", engine: "comfy",
  opts: ["refs"], refs: { image: 0, video: 1, min: 1 }, noPrompt: true,
  hint: "参照に付けた動画のコマの間を AI で補って、24fps → 48fps のなめらかな動きにします（音もそのまま）。プロンプトは不要です。",
  build(o) {
    need(o.videos[0], "なめらかにする動画を、参照に1本付けてください");
    return {
      "1": { class_type: "LoadVideo", inputs: { file: o.videos[0] } },
      "2": { class_type: "GetVideoComponents", inputs: { video: ["1", 0] } },
      "3": { class_type: "RIFE VFI", inputs: { ckpt_name: "rife47.pth", frames: ["2", 0], clear_cache_after_n_frames: 10, multiplier: 2, fast_mode: true, ensemble: true, scale_factor: 1 } },
      "4": { class_type: "CreateVideo", inputs: { images: ["3", 0], audio: ["2", 1], fps: 48, bit_depth: 8 } },
      "9": { class_type: "SaveVideo", inputs: { video: ["4", 0], filename_prefix: "cutpress/smooth", format: "auto", "format.codec": "auto" } },
    };
  },
};

// ---- 動画の高画質化（SeedVR2 3B）。ComfyUI 標準のノードだけで動く公式テンプレートと同じつなぎ方 ----
PRESETS.vup = {
  label: "仕上げ：動画を高画質に（SeedVR2・2倍）", kind: "video", engine: "comfy",
  opts: ["refs"], refs: { image: 0, video: 1, min: 1 }, noPrompt: true,
  hint: "参照に付けた動画を、前後のコマも見ながら2倍の大きさに描き直します（音はそのまま）。小さく速く作って、気に入ったものだけ大きくする使い方に。「モデル」タブの SeedVR2 セットが必要です。",
  build(o) {
    need(o.videos[0], "高画質にする動画を、参照に1本付けてください");
    return {
      "1": { class_type: "LoadVideo", inputs: { file: o.videos[0] } },
      "2": { class_type: "GetVideoComponents", inputs: { video: ["1", 0] } },
      "3": { class_type: "ResizeImageMaskNode", inputs: { input: ["2", 0], resize_type: "scale by multiplier", "resize_type.multiplier": 2, scale_method: "lanczos" } },
      "4": { class_type: "SeedVR2Preprocess", inputs: { resized_images: ["3", 0] } },
      "5": { class_type: "VAELoader", inputs: { vae_name: "seedvr2_ema_vae_fp16.safetensors" } },
      "6": { class_type: "UNETLoader", inputs: { unet_name: "seedvr2_3b_int8_convrot.safetensors", weight_dtype: "default" } },
      "7": { class_type: "VAEEncodeTiled", inputs: { pixels: ["4", 0], vae: ["5", 0], tile_size: 512, overlap: 128, temporal_size: 64, temporal_overlap: 8 } },
      // 長い動画でもメモリに収まるように、時間方向に分けて処理してからつなぐ
      "8": { class_type: "SeedVR2TemporalChunk", inputs: { latent: ["7", 0], temporal_overlap: 2, chunking_mode: "auto" } },
      "10": { class_type: "SeedVR2Conditioning", inputs: { model: ["6", 0], vae_conditioning: ["8", 0] } },
      "11": { class_type: "KSampler", inputs: { model: ["6", 0], seed: o.seed, steps: 1, cfg: 1, sampler_name: "euler", scheduler: "simple", positive: ["10", 0], negative: ["10", 1], latent_image: ["8", 0], denoise: 1 } },
      "12": { class_type: "SeedVR2TemporalMerge", inputs: { latents: ["11", 0], temporal_overlap: ["8", 1] } },
      "13": { class_type: "VAEDecodeTiled", inputs: { samples: ["12", 0], vae: ["5", 0], tile_size: 512, overlap: 128, temporal_size: 64, temporal_overlap: 8 } },
      "14": { class_type: "SeedVR2PostProcessing", inputs: { images: ["13", 0], original_resized_images: ["3", 0], color_correction_method: "lab" } },
      "15": { class_type: "CreateVideo", inputs: { images: ["14", 0], audio: ["2", 1], fps: ["2", 2], bit_depth: 8 } },
      "9": { class_type: "SaveVideo", inputs: { video: ["15", 0], filename_prefix: "cutpress/vup", format: "auto", "format.codec": "auto" } },
    };
  },
};

// ---- MiniMax H3 を自分の GPU で動かす（API 料金なし）。ComfyUI 公式テンプレートと同じつなぎ方 ----
// 有料 API の Hailuo H3（上の hailuo）とは別物。商用利用の条件は ops/studio-setup.md を参照
const H3 = {
  fl: "minimax_h3_fl2va_pruned_int8_convrot.safetensors", ref: "minimax_h3_ref2va_pruned_int8_convrot.safetensors",
  te: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", vae: "minimax_h3_video_vae_int8_convrot.safetensors", avae: "minimax_h3_audio_vae_fp32.safetensors",
  flTurbo: "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors", refTurbo: "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors",
};
function h3Workflow(o, ref) {
  const [x, y] = SIZES.h3[o.aspect];
  const want = Math.min(15, Math.max(4, o.seconds || 5)) * 24; // H3 は 4〜15 秒
  const frames = want + ((5 - (want % 17)) + 17) % 17; // コマ数は 17k+5 に切り上げる決まり
  const turbo = !o.steps || o.steps <= 10;
  const steps = turbo ? (o.steps || (ref ? 4 : 8)) : Math.min(40, o.steps);
  const w = {
    "1": { class_type: "UNETLoader", inputs: { unet_name: ref ? H3.ref : H3.fl, weight_dtype: "default" } },
    "2": { class_type: "CLIPLoader", inputs: { clip_name: H3.te, type: "minimax", device: "default" } },
    "3": { class_type: "VAELoader", inputs: { vae_name: H3.vae } },
    "4": { class_type: "VAELoader", inputs: { vae_name: H3.avae } },
  };
  let model = ["1", 0];
  if (turbo) { w["5"] = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: ref ? H3.refTurbo : H3.flTurbo, strength_model: 1 } }; model = ["5", 0]; }
  model = modelLoras(w, model, o.loras, 800);
  const cond = { clip: ["2", 0], vae: ["3", 0], prompt: o.prompt, width: x, height: y, length: frames };
  o.images.forEach((name, i) => {
    w[String(20 + i)] = { class_type: "LoadImage", inputs: { image: name } };
    cond[ref ? `ref_images.ref_image_${i}` : i ? "last_frame" : "first_frame"] = [String(20 + i), 0];
  });
  if (ref) {
    cond.audio_vae = ["4", 0]; cond.ref_image_size = "match";
    // 手本の動画は 24fps のコマとして読まれる（音は渡さない）
    o.videos.forEach((name, i) => {
      w[String(40 + i * 2)] = { class_type: "LoadVideo", inputs: { file: name } };
      w[String(41 + i * 2)] = { class_type: "GetVideoComponents", inputs: { video: [String(40 + i * 2), 0] } };
      cond[`ref_videos.ref_video_${i}`] = [String(41 + i * 2), 0];
    });
  }
  w["6"] = { class_type: ref ? "MiniMaxH3ReferenceToVideo" : "MiniMaxH3ImageToVideo", inputs: cond };
  w["7"] = { class_type: "BasicGuider", inputs: { model, conditioning: ["6", 0] } };
  w["8"] = { class_type: "RandomNoise", inputs: { noise_seed: o.seed } };
  w["10"] = { class_type: "KSamplerSelect", inputs: { sampler_name: "res_multistep" } };
  w["11"] = { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps, denoise: 1 } };
  w["12"] = { class_type: "SamplerCustomAdvanced", inputs: { noise: ["8", 0], guider: ["7", 0], sampler: ["10", 0], sigmas: ["11", 0], latent_image: ["6", 1] } };
  w["13"] = { class_type: "VAEDecode", inputs: { samples: ["12", 0], vae: ["3", 0] } };
  w["14"] = { class_type: "VAEDecodeAudio", inputs: { samples: ["12", 0], vae: ["4", 0] } };
  w["15"] = { class_type: "CreateVideo", inputs: { images: ["13", 0], audio: ["14", 0], fps: 24, bit_depth: 8 } };
  w["9"] = { class_type: "SaveVideo", inputs: { video: ["15", 0], filename_prefix: "cutpress/h3", format: "auto", "format.codec": "auto" } };
  return w;
}
const H3_NOTE = "ステップ数が空なら高速モード、20 にすると時間はかかりますが丁寧に描きます。できた動画を公開・販売する前に、H3 の商用利用の条件を確認してください。";
PRESETS.h3 = {
  label: "動画 MiniMax H3（自分のGPU・音付き）", kind: "video", engine: "comfy",
  opts: ["refs", "loras", "seconds", "steps"], refs: { image: 2, video: 0 },
  hint: "文字だけでも、画像からでも作れます（1枚目＝最初のコマ、2枚目＝最後のコマ）。4〜15秒。「モデル」タブの H3 セットと、新しめの ComfyUI が必要です。" + H3_NOTE,
  build: (o) => h3Workflow(o, false),
};
PRESETS.h3ref = {
  label: "動画 MiniMax H3（人物・動きを参照）", kind: "video", engine: "comfy",
  opts: ["refs", "loras", "seconds", "steps"], refs: { image: 9, video: 1, min: 1 },
  hint: "キャラや服・場所の画像を最大9枚、動きの手本の動画（24fps・15秒まで）を1本付けられます。プロンプトでは付けた順に <Picture 1>、<Video 1> と書いて指定します。「モデル」タブの H3 参照セットが必要です。" + H3_NOTE,
  build(o) { need(o.images[0] || o.videos[0], "参照の画像か動画を付けてください"); return h3Workflow(o, true); },
};

// ---- Wan 2.2 14B（画像から動画）。LoRA が豊富で、成人向けを含む表現にも使われる ----
const WAN = {
  high: "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", low: "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors",
  te: "umt5_xxl_fp8_e4m3fn_scaled.safetensors", vae: "wan_2.1_vae.safetensors",
  fastHigh: "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors", fastLow: "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors",
};
PRESETS.wan_i2v = {
  label: "動画 Wan 2.2（画像から・LoRA）", kind: "video", engine: "comfy",
  opts: ["refs", "loras", "seconds", "negative", "steps"], refs: { image: 1, video: 0, min: 1 },
  hint: "参照1枚目を動かします。LoRA が豊富なモデルです（名前に high / low が入った LoRA は、それぞれの段だけにかかります）。ステップ数が空なら高速モード（4ステップ）。音は付きません。",
  build(o) {
    need(o.images[0], "動かす画像を、参照に1枚付けてください");
    const [x, y] = SIZES.wan[o.aspect];
    const sec = [3, 5, 8].includes(o.seconds) ? o.seconds : 5;
    const fast = !o.steps || o.steps < 10;
    const steps = fast ? 4 : Math.min(40, o.steps), cfg = fast ? 1 : (o.cfg || 3.5);
    const w = {
      "1": { class_type: "UNETLoader", inputs: { unet_name: WAN.high, weight_dtype: "default" } },
      "2": { class_type: "UNETLoader", inputs: { unet_name: WAN.low, weight_dtype: "default" } },
      "3": { class_type: "CLIPLoader", inputs: { clip_name: WAN.te, type: "wan", device: "default" } },
      "4": { class_type: "VAELoader", inputs: { vae_name: WAN.vae } },
      "5": { class_type: "CLIPTextEncode", inputs: { text: o.prompt, clip: ["3", 0] } },
      "6": { class_type: "CLIPTextEncode", inputs: { text: o.negative || "blurry, low quality, distorted, deformed hands, extra limbs, static, watermark, text", clip: ["3", 0] } },
      "7": { class_type: "LoadImage", inputs: { image: o.images[0] } },
      "8": { class_type: "WanImageToVideo", inputs: { positive: ["5", 0], negative: ["6", 0], vae: ["4", 0], start_image: ["7", 0], width: x, height: y, length: sec * 16 + 1, batch_size: 1 } },
    };
    let hi = ["1", 0], lo = ["2", 0];
    if (fast) {
      w["20"] = { class_type: "LoraLoaderModelOnly", inputs: { model: hi, lora_name: WAN.fastHigh, strength_model: 1 } }; hi = ["20", 0];
      w["21"] = { class_type: "LoraLoaderModelOnly", inputs: { model: lo, lora_name: WAN.fastLow, strength_model: 1 } }; lo = ["21", 0];
    }
    o.loras.forEach((l, i) => {
      const onlyHigh = /high/i.test(l.name), onlyLow = /low/i.test(l.name);
      if (!onlyLow) { const id = String(30 + i * 2); w[id] = { class_type: "LoraLoaderModelOnly", inputs: { model: hi, lora_name: l.name, strength_model: l.strength } }; hi = [id, 0]; }
      if (!onlyHigh) { const id = String(31 + i * 2); w[id] = { class_type: "LoraLoaderModelOnly", inputs: { model: lo, lora_name: l.name, strength_model: l.strength } }; lo = [id, 0]; }
    });
    w["10"] = { class_type: "ModelSamplingSD3", inputs: { model: hi, shift: 8 } };
    w["11"] = { class_type: "ModelSamplingSD3", inputs: { model: lo, shift: 8 } };
    const half = Math.floor(steps / 2);
    w["12"] = { class_type: "KSamplerAdvanced", inputs: { model: ["10", 0], add_noise: "enable", noise_seed: o.seed, steps, cfg, sampler_name: "euler", scheduler: "simple",
      positive: ["8", 0], negative: ["8", 1], latent_image: ["8", 2], start_at_step: 0, end_at_step: half, return_with_leftover_noise: "enable" } };
    w["13"] = { class_type: "KSamplerAdvanced", inputs: { model: ["11", 0], add_noise: "disable", noise_seed: o.seed, steps, cfg, sampler_name: "euler", scheduler: "simple",
      positive: ["8", 0], negative: ["8", 1], latent_image: ["12", 0], start_at_step: half, end_at_step: 10000, return_with_leftover_noise: "disable" } };
    w["14"] = { class_type: "VAEDecode", inputs: { samples: ["13", 0], vae: ["4", 0] } };
    w["15"] = { class_type: "CreateVideo", inputs: { images: ["14", 0], fps: 16, bit_depth: 8 } };
    w["16"] = { class_type: "SaveVideo", inputs: { video: ["15", 0], filename_prefix: "cutpress/wan", format: "auto", "format.codec": "auto" } };
    return w;
  },
};

function ltxCommon(w, o) {
  const [x, y] = SIZES.video[o.aspect];
  const sec = [3, 5, 8, 10].includes(o.seconds) ? o.seconds : 5;
  const frames = sec * 24 + 1;
  w["900"].inputs.string_a = o.prompt;
  if (o.negative && w["373"]) w["373"].inputs.text = o.negative;
  w["338"].inputs.noise_seed = o.seed;
  w["339"].inputs.noise_seed = (o.seed + 1) % 2147483647;
  w["356"].inputs.width = x; w["356"].inputs.height = y; w["356"].inputs.length = frames;
  w["366"].inputs.frames_number = frames;
  const m = modelLoras(w, ["384", 0], o.loras, 800);
  w["388"].inputs.model = m; w["391"].inputs.model = m;
  w["75"].inputs.filename_prefix = "cutpress/video";
}

// モデルだけにかける LoRA をつなげる（FLUX・LTX）。最後のつなぎ先を返す
function modelLoras(w, model, loras, base) {
  loras.forEach((l, i) => {
    const id = String(base + i);
    w[id] = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: l.name, strength_model: l.strength } };
    model = [id, 0];
  });
  return model;
}

// ---------- 入口 ----------
export async function handleStudio(request, env, url) {
  if (!(await isAdmin(request, env))) {
    if (url.pathname === "/admin/studio") return Response.redirect(url.origin + "/admin", 303);
    return json({ ok: false, error: "login" }, 401);
  }
  if (request.method !== "GET" && !sameOrigin(request, url)) return json({ ok: false, error: "origin" }, 403);

  const path = url.pathname.slice("/admin/studio".length) || "/";
  const M = request.method;
  try {
    if (path === "/" && M === "GET") return html(studioPage());
    if (path === "/stop" && M === "GET") return html(await stopPage(env, url.searchParams.has("done")));
    if (path === "/stop" && M === "POST") {
      const id = String((await request.formData()).get("id") || "");
      if (!/^(all|\d+)$/.test(id)) return json({ ok: false, error: "id" }, 400);
      const r = await emergencyStop(env, id === "all" ? null : id);
      if (!r.ok) throw new Error("止められませんでした：" + r.failed.join(" / ") + "　Vast の画面（https://cloud.vast.ai/instances/）で止めてください");
      return Response.redirect(url.origin + "/admin/studio/stop?done=1", 303);
    }
    if (path === "/api/status") return json(await status(env, url.searchParams.has("credit")));
    if (path === "/api/power" && M === "POST") return json(await power(env, await body(request)));
    if (path === "/api/offers" && M === "POST") return json(await offers(env, await body(request)));
    if (path === "/api/rent" && M === "POST") return json(await rent(env, await body(request)));
    if (path === "/api/instances") return json(await instances(env));
    if (path === "/api/instance/select" && M === "POST") return json(await selectInstance(env, await body(request)));
    if (path === "/api/instance/destroy" && M === "POST") return json(await destroyInstance(env, await body(request)));
    if (path === "/api/settings" && M === "POST") return json(await settings(env, await body(request)));
    if (path === "/api/translate" && M === "POST") { const b = await body(request); return json({ ok: true, text: await toEnglish(env, String(b.text || "").slice(0, 6000)) }); }
    if (path === "/api/venice/models") return json(await veniceModels(env));
    if (path === "/api/venice/quote" && M === "POST") return json(await veniceQuote(env, await body(request)));
    if (path === "/api/presets") return json({ ok: true, presets: await presetList(env), gpt: paidOk(env), hailuo: hailuoOk(env), venice: veniceOk(env) });
    if (path === "/api/form" && M === "GET") return json({ ok: true, form: await env.ORDERS.get(P + "form", { type: "json" }) });
    if (path === "/api/form" && M === "POST") return json(await saveForm(env, await body(request)));
    if (path === "/api/models/node" && M === "POST") return json(await comfyTool(env, "/cutpress/node", await body(request)));
    if (path === "/api/comfy/version") return json(await comfyTool(env, "/cutpress/version"));
    if (path === "/api/comfy/update" && M === "POST") return json(await comfyUpdate(env, "/cutpress/update", { nodes: !!(await body(request)).nodes }));
    if (path === "/api/comfy/rollback" && M === "POST") return json(await comfyUpdate(env, "/cutpress/rollback", {}));
    if (path === "/api/models/restart" && M === "POST") return json(await comfyTool(env, "/cutpress/restart", {}));
    if (path === "/api/workflow" && M === "POST") return json(await saveWorkflow(env, await body(request)));
    if (path === "/api/workflow" && M === "DELETE") return json(await deleteWorkflow(env, url.searchParams.get("id")));
    if (path === "/api/generate" && M === "POST") {
      const b = await body(request);
      const r = await generate(env, b);
      if (r.ok && b.drama && r.job) await dramaAttach(env, b.drama, r.job.key).catch((e) => console.error("drama attach", e));
      return json(r);
    }
    if (path === "/api/batch" && M === "POST") return json(await batchCreate(env, await body(request)));
    if (path === "/api/batch" && M === "GET") return json(await batchGet(env, url.searchParams.get("id")));
    if (path === "/api/batch/retry" && M === "POST") return json(await batchRetry(env, await body(request)));
    if (path === "/api/job") return json(await job(env, url.searchParams.get("id")));
    if (path === "/api/jobs") return json(await jobs(env, url.searchParams.get("cursor")));
    if (path === "/api/cancel" && M === "POST") return json(await cancel(env, await body(request)));
    if (path === "/api/delete" && M === "POST") return json(await deleteJob(env, await body(request)));
    if (path === "/api/upload" && M === "POST") return json(await upload(env, request));
    if (path === "/api/library") return json(await library(env));
    if (path === "/api/library/delete" && M === "POST") return json(await deleteUpload(env, await body(request)));
    if (path === "/api/models") return json(await models(env));
    if (path === "/api/models/download" && M === "POST") return json(await comfyTool(env, "/cutpress/download", await body(request)));
    if (path === "/api/models/downloads") return json(await comfyTool(env, "/cutpress/downloads"));
    if (path === "/api/models/cancel" && M === "POST") return json(await comfyTool(env, "/cutpress/cancel", await body(request)));
    if (path === "/api/models/delete" && M === "POST") return json(await comfyTool(env, "/cutpress/delete", await body(request)));
    if (path === "/api/dramas") return json(await dramaList(env));
    if (path === "/api/drama" && M === "GET") return json(await dramaGet(env, url.searchParams.get("id")));
    if (path === "/api/drama" && M === "POST") return json(await dramaSave(env, await body(request)));
    if (path === "/api/drama" && M === "DELETE") return json(await dramaDelete(env, url.searchParams.get("id")));
    if (path.startsWith("/file/")) return file(env, path.slice(6), request);
  } catch (e) {
    console.error("studio:", e && e.stack || e);
    return json({ ok: false, error: "fail", detail: String(e && e.message || e).slice(0, 400) }, 502);
  }
  return json({ ok: false, error: "notfound" }, 404);
}

// Cron（wrangler.jsonc の triggers）から呼ばれる。使っていないサーバーを止める。
export async function studioScheduled(env) {
  await safetyTick(env);
}

// ---------- 状態・オンオフ ----------
async function status(env, withCredit) {
  const st = await getState(env);
  const out = {
    ok: true,
    configured: { vast: !!env.VAST_API_KEY, comfy: !!env.COMFY_URL, access: !!env.CF_ACCESS_CLIENT_ID, kv: !!env.ORDERS, openai: !!env.OPENAI_API_KEY, minimax: !!env.MINIMAX_API_KEY, venice: !!env.VENICE_API_KEY, tunnelToken: !!env.CF_TUNNEL_TOKEN, hfToken: !!env.HF_TOKEN },
    autoStop: st.autoStop !== false,
    idleMin: idleMs(env) / 60000,
    lastActive: st.lastActive || null,
    lastAutoStop: st.lastAutoStop || null,
  };
  if (env.VAST_API_KEY) {
    try {
      const list = await listInstances(env);
      const inst = await findInstance(env, list);
      out.vast = inst ? instInfo(inst) : null;
      out.instanceCount = list.length;
      out.safety = safetyStatus(st, list, inst);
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
  if (state === "stopped") {
    // 止めると ComfyUI の記録が消えるので、できているものを先に保存する（長くても20秒まで）
    if (isRunning(inst)) await Promise.race([collectJobs(env, 4).catch(() => null), new Promise((ok) => setTimeout(ok, 20000))]);
    const st = await getState(env);
    const error = await requestStop(env, st, inst, "manual");
    await putState(env, st);
    if (error) throw new Error("停止できませんでした（10分ごとに自動で頼み直します）：" + error);
    return { ok: true, id: inst.id, state, msg: "" };
  }
  const r = await vast(env, `/instances/${inst.id}/`, { method: "PUT", body: JSON.stringify({ state }) });
  const st = await getState(env);
  forgetStop(st, inst.id);
  st.lastActive = Date.now(); st.runningSince = Date.now(); st.comfySeen = false; delete st.capFrom;
  await putState(env, st);
  return { ok: r.success !== false, id: inst.id, state, msg: r.msg || r.error || "" };
}

async function settings(env, b) {
  const st = await getState(env);
  if (typeof b.autoStop === "boolean") st.autoStop = b.autoStop;
  if (b.keepAlive) st.lastActive = Date.now();
  safetySettings(st, b);
  await putState(env, st);
  return { ok: true, autoStop: st.autoStop !== false, lastActive: st.lastActive || null };
}

export async function listInstances(env) {
  // 一覧は v1（/api/v1/instances）。v0 の一覧は 410 で廃止された
  const r = await vast(env, "/api/v1/instances?" + new URLSearchParams({ limit: "25" }));
  return Array.isArray(r.instances) ? r.instances : [];
}

// 操作するインスタンス：サイトで選んだもの（KV）→ VAST_INSTANCE_ID → ラベル cutpress → いちばん新しいもの
export async function findInstance(env, list) {
  list = list || await listInstances(env);
  if (!list.length) return null;
  const st = await getState(env);
  const pin = st.instanceId || env.VAST_INSTANCE_ID;
  const pinned = pin && list.find((i) => String(i.id) === String(pin));
  const labeled = list.filter((i) => /cutpress/i.test(i.label || ""));
  const inst = pinned || (labeled.length ? labeled : list).sort((a, b) => (b.id || 0) - (a.id || 0))[0];
  // 借り直すときのために、使っている ComfyUI テンプレートを覚えておく
  const tpl = { hash: inst.template_hash_id || inst.template_hash || null, image: inst.image_uuid || inst.image || null };
  if ((tpl.hash || tpl.image) && JSON.stringify(st.tpl || {}) !== JSON.stringify(tpl)) { st.tpl = tpl; await putState(env, st); }
  return inst;
}

export const instInfo = (inst) => ({
  id: inst.id, label: inst.label || "", state: vastState(inst), actual: inst.actual_status || null,
  intended: inst.intended_status || null, gpu: inst.gpu_name ? `${inst.num_gpus > 1 ? inst.num_gpus + "× " : ""}${inst.gpu_name}` : "",
  vram: inst.gpu_ram ? Math.round(inst.gpu_ram / 1024) : null, dph: num(inst.dph_total),
  disk: num(inst.disk_space), msg: String(inst.status_msg || "").slice(0, 200),
  where: String(inst.geolocation || "").slice(0, 60),
});

// ---------- GPU を探して借りる ----------
const REGIONS = {
  asia: ["JP", "KR", "TW", "HK", "SG", "TH", "VN", "MY", "ID", "PH", "IN", "AU", "NZ"],
  us: ["US", "CA", "MX", "BR"],
  eu: ["DE", "FR", "GB", "NL", "SE", "NO", "FI", "PL", "CZ", "ES", "IT", "PT", "BE", "AT", "CH", "DK", "IE", "RO", "BG", "HU", "UA", "EE", "LT", "LV", "IS"],
};
const RAW = "https://raw.githubusercontent.com/imonbin/cutpress-site/main/ops/comfy/provision.sh";

async function offers(env, b) {
  need(env.VAST_API_KEY, "VAST_API_KEY が登録されていません");
  const vram = [16, 24, 32, 48, 80].includes(Number(b.vram)) ? Number(b.vram) : 24;
  const disk = [100, 150, 200, 300].includes(Number(b.disk)) ? Number(b.disk) : 150;
  const maxPrice = Math.min(10, Math.max(0.05, Number(b.maxPrice) || 1.5));
  const st = await getState(env);
  const cudaTag = String((st.tpl && st.tpl.image) || "").match(/cuda-(\d+)\.(\d+)/);
  const q = {
    limit: 60, type: "ondemand", verified: { eq: true }, rentable: { eq: true }, rented: { eq: false },
    num_gpus: { eq: 1 }, gpu_ram: { gte: vram * 1000 - 500 }, reliability: { gte: 0.97 },
    disk_space: { gte: disk }, inet_down: { gte: 300 }, dph_total: { lte: maxPrice },
    cuda_max_good: { gte: cudaTag ? Number(cudaTag[1] + "." + cudaTag[2]) : 12.8 },
    allocated_storage: disk, order: [["dph_total", "asc"]],
  };
  if (REGIONS[b.region]) q.geolocation = { in: REGIONS[b.region] };
  const r = await vast(env, "/bundles", { method: "POST", body: JSON.stringify(q) });
  const list = (Array.isArray(r.offers) ? r.offers : r.offers ? [r.offers] : []).slice(0, 40).map((o) => ({
    id: o.id, gpu: o.gpu_name, vram: Math.round((o.gpu_ram || 0) / 1024), dph: num(o.dph_total), where: o.geolocation || "",
    rel: num(o.reliability2 ?? o.reliability), net: Math.round(o.inet_down || 0), cpu: o.cpu_cores_effective || o.cpu_cores || null,
    ram: o.cpu_ram ? Math.round(o.cpu_ram / 1024) : null, dlperf: num(o.dlperf), cuda: num(o.cuda_max_good),
  }));
  return { ok: true, offers: list, disk, template: !!(st.tpl && (st.tpl.hash || st.tpl.image)) || !!env.VAST_TEMPLATE_HASH };
}

async function rent(env, b) {
  need(env.VAST_API_KEY, "VAST_API_KEY が登録されていません");
  const id = Number(b.offerId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("GPU を選んでください");
  const disk = [100, 150, 200, 300].includes(Number(b.disk)) ? Number(b.disk) : 150;
  const st = await getState(env);
  const tpl = st.tpl || {};
  const hash = env.VAST_TEMPLATE_HASH || tpl.hash;
  if (!hash && !tpl.image) throw new Error("ComfyUI テンプレートが分かりません。最初の1台は Vast の画面で ComfyUI テンプレートから借りてください（以後はここから借りられます）");
  // トークンは Cloudflare のシークレットから渡す（サイトの画面には出さない）
  const envs = ["-e PROVISIONING_SCRIPT=" + RAW];
  for (const k of ["CF_TUNNEL_TOKEN", "HF_TOKEN", "CIVITAI_TOKEN"]) if (env[k] && /^[\w.\-=+/]+$/.test(env[k])) envs.push(`-e ${k}=${env[k]}`);
  const reqBody = { label: "cutpress", disk, env: envs.join(" "), target_state: "running", cancel_unavail: true };
  if (hash) reqBody.template_hash_id = hash; else { reqBody.image = tpl.image; reqBody.runtype = "jupyter_direct"; }
  const r = await vast(env, `/asks/${id}`, { method: "PUT", body: JSON.stringify(reqBody) });
  if (!r.new_contract) throw new Error("借りられませんでした：" + (r.msg || r.error || "別の人が先に借りた可能性があります。もう一度探してください"));
  st.instanceId = r.new_contract; st.lastActive = Date.now(); st.runningSince = Date.now(); st.comfySeen = false; delete st.capFrom;
  await putState(env, st);
  return { ok: true, id: r.new_contract, tunnel: !!env.CF_TUNNEL_TOKEN };
}

async function instances(env) {
  need(env.VAST_API_KEY, "VAST_API_KEY が登録されていません");
  const list = await listInstances(env);
  const cur = await findInstance(env, list);
  return { ok: true, current: cur ? cur.id : null, instances: list.sort((a, b) => b.id - a.id).map(instInfo) };
}

async function selectInstance(env, b) {
  const st = await getState(env);
  st.instanceId = Number(b.id) || null;
  await putState(env, st);
  return { ok: true };
}

async function destroyInstance(env, b) {
  need(env.VAST_API_KEY, "VAST_API_KEY が登録されていません");
  const id = Number(b.id);
  const list = await listInstances(env);
  if (!list.some((i) => i.id === id)) throw new Error("そのサーバーは見つかりません");
  // 使っているサーバーなら、できているものを先に保存する。残りがあれば確認してから消す
  const cur = await findInstance(env, list);
  if (cur && cur.id === id && !b.force) {
    const { left } = await collectJobs(env, 8);
    if (left) return { ok: false, error: "unsaved", left, detail: `まだ保存できていない生成が ${left} 件あります。今削除すると失われます` };
  }
  await vast(env, `/instances/${id}/`, { method: "DELETE" });
  const st = await getState(env);
  forgetStop(st, id);
  if (String(st.instanceId) === String(id)) delete st.instanceId;
  await putState(env, st);
  return { ok: true };
}

export function vastState(i) {
  const a = String(i.actual_status || "").toLowerCase();
  const want = String(i.intended_status || i.cur_state || "").toLowerCase();
  if (a === "running") return want === "stopped" ? "stopping" : "running";
  if (["loading", "created", "starting"].includes(a)) return "starting";
  if (want === "running" && a !== "running") return a === "offline" ? "offline" : "scheduling";
  if (a === "offline") return "offline";
  return "stopped";
}
export const isRunning = (i) => String(i.actual_status || "").toLowerCase() === "running";

export async function vast(env, path, init = {}) {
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
export async function comfyJson(env, path, init = {}) {
  const r = await comfy(env, path, init);
  const t = await r.text();
  if (r.status >= 300 && r.status < 400) throw new Error("ComfyUI がログイン画面に転送しました（Cloudflare Access のサービストークンを確認）");
  let j; try { j = JSON.parse(t); } catch { throw new Error(`ComfyUI ${r.status}: JSON ではない応答（URL やトンネルを確認）`); }
  if (!r.ok) { const e = new Error(`ComfyUI ${r.status}`); e.data = j; throw e; }
  return j;
}
export async function comfyQueue(env) {
  if (!env.COMFY_URL) return null;
  try {
    const q = await comfyJson(env, "/queue");
    return { running: (q.queue_running || []).length, pending: (q.queue_pending || []).length };
  } catch { return null; }
}


// ---------- ひな形 ----------
async function presetList(env) {
  const out = Object.entries(PRESETS).filter(([, p]) => p.engine === "comfy" || (p.engine === "openai" && paidOk(env)) || (p.engine === "minimax" && hailuoOk(env)) || (p.engine === "venice" && veniceOk(env)))
    .map(([id, p]) => ({ id, label: p.label, kind: p.kind, engine: p.engine, opts: p.opts, refs: p.refs, hint: p.hint, noPrompt: !!p.noPrompt, builtin: true,
      ...(p.engine === "minimax" ? { hailuoModels: HAILUO_MODELS } : {}) }));
  const list = await env.ORDERS.list({ prefix: P + "wf:" });
  for (const k of list.keys) {
    const m = k.metadata || {};
    const opts = ["seconds"].filter(() => m.kind === "video" && m.seconds);
    if ((m.images || 0) + (m.videos || 0) > 0) opts.unshift("refs");
    if (m.negative) opts.push("negative");
    out.push({ id: k.name.slice(P.length + 3), label: m.label || "カスタム", kind: m.kind || "image", engine: "comfy", opts,
      refs: { image: m.images || 0, video: m.videos || 0, min: (m.images || 0) + (m.videos || 0) },
      hint: "自作のワークフロー" + ((m.images || m.videos) ? `（参照：画像${m.images || 0}枚・動画${m.videos || 0}本）` : ""), builtin: false });
  }
  return out;
}

const countSlots = (text, name) => { let n = 0; for (let i = 1; i <= 9; i++) if (text.includes(`{{${name}${i}}}`)) n = i; return n; };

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
  const meta = { label, kind, images: countSlots(text, "IMAGE"), videos: countSlots(text, "VIDEO"),
    negative: text.includes("{{NEGATIVE}}"), seconds: text.includes("{{FRAMES}}") || text.includes("{{SECONDS}}") };
  await env.ORDERS.put(P + "wf:" + id, text, { metadata: meta });
  return { ok: true, id };
}

async function deleteWorkflow(env, id) {
  if (!id || PRESETS[id]) throw new Error("消せません");
  await env.ORDERS.delete(P + "wf:" + id);
  return { ok: true };
}

async function customWorkflow(env, id, o) {
  const got = await env.ORDERS.getWithMetadata(P + "wf:" + id);
  if (!got.value) throw new Error("ひな形が見つかりません");
  const m = got.metadata || {};
  if (o.images.length < (m.images || 0)) throw new Error(`参照画像を${m.images}枚付けてください（今 ${o.images.length}枚）`);
  if (o.videos.length < (m.videos || 0)) throw new Error(`参照動画を${m.videos}本付けてください（今 ${o.videos.length}本）`);
  const s = (v) => JSON.stringify(String(v)).slice(1, -1); // JSON の文字列の中に安全に入れる
  const [x, y] = (m.kind === "video" ? SIZES.video : SIZES.image)[o.aspect];
  const sec = o.seconds || 5;
  const nums = { SEED: o.seed, WIDTH: x, HEIGHT: y, SECONDS: sec, FRAMES: sec * 24 + 1 };
  let text = got.value;
  for (const [k, v] of Object.entries(nums)) text = text.replace(new RegExp(`"\\{\\{${k}\\}\\}"`, "g"), String(v)).replace(new RegExp(`\\{\\{${k}\\}\\}`, "g"), String(v));
  text = text.replace(/\{\{PROMPT\}\}/g, s(o.prompt)).replace(/\{\{NEGATIVE\}\}/g, s(o.negative || ""))
    .replace(/\{\{IMAGE([1-9])\}\}/g, (_, n) => s(o.images[n - 1] || ""))
    .replace(/\{\{VIDEO([1-9])\}\}/g, (_, n) => s(o.videos[n - 1] || ""));
  return { wf: JSON.parse(text), kind: m.kind || "image", label: m.label || "カスタム" };
}

// ---------- 日本語 → 英語（Cloudflare Workers AI の翻訳モデル。無料枠の中で動く） ----------
const HAS_JA = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;
async function toEnglish(env, text) {
  if (!text || !HAS_JA.test(text)) return text;
  if (!env.AI) throw new Error("翻訳の仕組み（Workers AI）がまだ有効になっていません");
  const r = await env.AI.run("@cf/meta/m2m100-1.2b", { text, source_lang: "japanese", target_lang: "english" });
  const t = r && (r.translated_text || r.response);
  if (!t) throw new Error("英語への変換に失敗しました");
  return String(t).trim();
}

// ---------- 生成 ----------
function options(b) {
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const seed = Number.isInteger(b.seed) && b.seed >= 0 ? b.seed % 2147483647 : crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647;
  const loras = (Array.isArray(b.loras) ? b.loras : []).slice(0, 6)
    .filter((l) => l && typeof l.name === "string" && l.name && !l.name.includes(".."))
    .map((l) => ({ name: l.name.slice(0, 200), strength: n(l.strength, -2, 3, 1) }));
  return {
    preset: String(b.preset || "image").slice(0, 40),
    prompt: String(b.prompt || "").trim().slice(0, 6000),
    negative: String(b.negative || "").trim().slice(0, 2000),
    seed, aspect: ["wide", "tall", "square"].includes(b.aspect) ? b.aspect : "wide",
    seconds: [3, 5, 8, 10, 15].includes(Number(b.seconds)) ? Number(b.seconds) : 5,
    loras, ckpt: typeof b.ckpt === "string" ? b.ckpt.slice(0, 200) : "",
    steps: b.steps ? n(b.steps, 1, 80, 0) : 0, cfg: b.cfg ? n(b.cfg, 1, 20, 0) : 0, denoise: n(b.denoise, 0.05, 1, 0.6),
    scale: Number(b.scale) === 4 ? 4 : 2, upModel: typeof b.upModel === "string" ? b.upModel.slice(0, 200) : "",
    gptModel: GPT_MODELS[b.gptModel] ? b.gptModel : "flare",
    hailuoModel: HAILUO_MODELS[b.hailuoModel] ? b.hailuoModel : "h3",
    veniceModel: typeof b.veniceModel === "string" ? b.veniceModel.slice(0, 120) : "",
    veniceDuration: typeof b.veniceDuration === "string" ? b.veniceDuration.slice(0, 12) : "",
    veniceResolution: typeof b.veniceResolution === "string" ? b.veniceResolution.slice(0, 12) : "",
    resolution: ["480P", "768P", "2K"].includes(b.resolution) ? b.resolution : "768P", quality: ["low", "medium", "high"].includes(b.quality) ? b.quality : "medium",
    refs: (Array.isArray(b.refs) ? b.refs : []).filter((id) => typeof id === "string" && /^[0-9a-f-]{3,40}$/i.test(id)).slice(0, MAX_REFS),
  };
}

async function generate(env, b) {
  const o = options(b);
  const builtin = PRESETS[o.preset];
  if (!o.prompt && !(builtin && builtin.noPrompt)) throw new Error("プロンプトを入れてください");
  if (!o.prompt) o.prompt = builtin.label;

  // 参照（KV に保存してある写真・動画）を読む
  const refs = [];
  for (const id of o.refs) {
    const got = await readFile(env, id);
    if (!got) throw new Error("参照が見つかりません（消された可能性）");
    refs.push({ id, ...got });
  }
  const imgRefs = refs.filter((r) => r.type.startsWith("image/")), vidRefs = refs.filter((r) => r.type.startsWith("video/"));
  if (builtin) {
    const lim = builtin.refs || { image: 0, video: 0 };
    if (imgRefs.length > lim.image) throw new Error(`このひな形の参照画像は${lim.image}枚までです（今 ${imgRefs.length}枚）`);
    if (vidRefs.length > lim.video) throw new Error(lim.video ? `参照動画は${lim.video}本までです` : "このひな形は参照動画を使えません");
  }

  const now = Date.now();
  const params = { ...o, refItems: refs.map((r) => ({ id: r.id, type: r.type })) }; delete params.seed;
  // 日本語のプロンプトは英語にしてから使う（「もう一度」では日本語のまま戻る）
  const promptJa = HAS_JA.test(o.prompt) ? o.prompt : null;
  if (b.translate !== false && !(builtin && builtin.noPrompt) && !(builtin && (builtin.engine === "minimax" || builtin.engine === "venice"))) {
    try { o.prompt = await toEnglish(env, o.prompt); o.negative = await toEnglish(env, o.negative); }
    catch (e) { if (promptJa) throw new Error(e.message + "（「日本語を英語にする」を切ると、そのまま送れます）"); }
  }
  if (builtin && builtin.engine === "openai") { const r = await openaiGenerate(env, o, imgRefs, params, now); if (r.job && promptJa) { r.job.promptEn = o.prompt; r.job.prompt = promptJa; } return r; }
  if (builtin && builtin.engine === "minimax") return hailuoGenerate(env, o, imgRefs, params, now);
  if (builtin && builtin.engine === "venice") return veniceGenerate(env, o, imgRefs, vidRefs, params, now);

  // ComfyUI：参照をサーバーにアップしてから、ワークフローを組み立てる
  o.images = []; o.videos = [];
  for (const r of imgRefs) o.images.push(await comfyUpload(env, r));
  for (const r of vidRefs) o.videos.push(await comfyUpload(env, r));
  const built = builtin ? { wf: builtin.build(o), kind: builtin.kind, label: builtin.label } : await customWorkflow(env, o.preset, o);

  let r;
  try {
    r = await comfyJson(env, "/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: built.wf, client_id: "cutpress-studio" }) });
  } catch (e) {
    if (e.data) return { ok: false, error: "comfy", detail: summarizeComfyError(e.data) };
    throw e;
  }
  if (!r.prompt_id) return { ok: false, error: "comfy", detail: summarizeComfyError(r) };

  const rec = { key: jobKey(now, r.prompt_id), engine: "comfy", prompt_id: r.prompt_id, preset: o.preset, label: built.label, kind: built.kind,
    prompt: promptJa || o.prompt, promptEn: promptJa ? o.prompt : null, seed: o.seed, aspect: o.aspect, seconds: built.kind === "video" ? o.seconds : null, refs: o.refs, params,
    created: now, status: "queued", files: [] };
  await putJob(env, rec);
  const st = await getState(env); st.lastActive = now; await putState(env, st);
  return { ok: true, job: rec };
}

const jobKey = (now, id) => `${(9999999999999 - now).toString().padStart(13, "0")}-${id}`;
const hexId = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n / 2))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function comfyUpload(env, ref) {
  const ext = (ref.type.split("/")[1] || "bin").replace("jpeg", "jpg").replace("quicktime", "mov").replace(/[^a-z0-9]/g, "");
  const fd = new FormData();
  fd.append("image", new Blob([ref.buf], { type: ref.type }), `cp_${ref.id}.${ext}`);
  fd.append("overwrite", "true");
  fd.append("type", "input");
  const r = await comfy(env, "/upload/image", { method: "POST", body: fd }, 120000);
  if (r.status >= 300 && r.status < 400) throw new Error("ComfyUI がログイン画面に転送しました（Cloudflare Access のサービストークンを確認）");
  if (!r.ok) throw new Error(`参照を ComfyUI に送れませんでした（${r.status}）`);
  const j = await r.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

// GPT Image（OpenAI）：その場で作って、できた画像を保存する
async function openaiGenerate(env, o, imgRefs, params, now) {
  if (!paidOk(env)) throw new Error("有料の API は使わない設定です（GPT Image はオフ）");
  const model = GPT_MODELS[o.gptModel];
  const size = SIZES.gpt[o.aspect];
  const auth = { Authorization: `Bearer ${env.OPENAI_API_KEY}` };
  let res;
  if (imgRefs.length) {
    const fd = new FormData();
    fd.append("model", model); fd.append("prompt", o.prompt); fd.append("size", size); fd.append("quality", o.quality); fd.append("n", "1");
    imgRefs.forEach((r, i) => fd.append("image[]", new Blob([r.buf], { type: r.type }), `ref${i + 1}.${r.type.includes("png") ? "png" : "jpg"}`));
    res = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: auth, body: fd });
  } else {
    res = await fetch("https://api.openai.com/v1/images/generations", { method: "POST", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt: o.prompt, size, quality: o.quality, n: 1 }) });
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: "openai", detail: `GPT Image ${res.status}：${j.error?.message || "失敗しました"}`.slice(0, 600) };
  const b64 = j.data && j.data[0] && j.data[0].b64_json;
  if (!b64) return { ok: false, error: "openai", detail: "画像が返ってきませんでした" };
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const type = j.output_format ? mime("x." + j.output_format) : "image/png";
  const fid = hexId(8) + "-0";
  await env.ORDERS.put(P + "file:" + fid, bin, { metadata: { type, name: `gpt-${now}.${type.split("/")[1]}` } });
  const rec = { key: jobKey(now, "gpt" + hexId(10)), engine: "openai", preset: "gpt", label: `${PRESETS.gpt.label}・${model.replace("gpt-image-", "")}`, kind: "image",
    prompt: o.prompt, seed: null, aspect: o.aspect, seconds: null, refs: o.refs, params, created: now, finished: Date.now(), status: "done",
    files: [{ id: fid, name: `gpt-${now}.png`, type, size: bin.byteLength }] };
  await putJob(env, rec);
  return { ok: true, job: rec };
}

// Hailuo H3（MiniMax 公式 API V2）：タスクを作って、結果は job() の確認で取りに行く
const hailuoOk = (env) => !!env.MINIMAX_API_KEY && String(env.ENABLE_PAID_APIS || "") === "1";
function hailuoSpec(o) {
  const m = HAILUO_MODELS[o.hailuoModel] || HAILUO_MODELS.h3;
  const resolution = m.rates[o.resolution] ? o.resolution : Object.keys(m.rates)[0];
  const duration = Math.min(15, Math.max(4, o.seconds || 5)); // H3 は 4〜15 秒
  return { model: m, resolution, duration, cost: Math.round(m.rates[resolution] * duration * 10000) / 10000 };
}
const b64Of = (buf) => { const u = new Uint8Array(buf); let t = ""; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t); };

async function hailuoGenerate(env, o, imgRefs, params, now) {
  if (!hailuoOk(env)) throw new Error("有料の API は使わない設定です（Hailuo はオフ）");
  const spec = hailuoSpec(o);
  const content = [{ type: "text", text: o.prompt }];
  for (const r of imgRefs.slice(0, 9)) content.push({ type: "image_url", image_url: { url: `data:${r.type};base64,${b64Of(r.buf)}` }, role: "reference_image" });
  const ratio = { wide: "16:9", tall: "9:16", square: "1:1" }[o.aspect] || "16:9";
  const res = await fetch("https://api.minimax.io/v2/video_generation", { method: "POST",
    headers: { Authorization: `Bearer ${env.MINIMAX_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: spec.model.id, content, resolution: spec.resolution, duration: spec.duration, ratio }) });
  const j = await res.json().catch(() => ({}));
  const taskId = j.task_id || (j.data && j.data.task_id) || (j.task && j.task.id);
  if (!res.ok || !taskId) {
    const msg = (j.base_resp && j.base_resp.status_msg) || (j.error && j.error.message) || j.message || "受け付けられませんでした";
    return { ok: false, error: "minimax", detail: `Hailuo ${res.status}：${msg}`.slice(0, 600) };
  }
  const rec = { key: jobKey(now, "hailuo" + hexId(10)), engine: "minimax", task_id: String(taskId), preset: "hailuo",
    label: `${PRESETS.hailuo.label}・${spec.model.label} ${spec.resolution}`, kind: "video",
    prompt: o.prompt, seed: null, aspect: o.aspect, seconds: spec.duration, refs: o.refs, params,
    cost: spec.cost, created: now, status: "queued", files: [] };
  await putJob(env, rec);
  return { ok: true, job: rec };
}

// Hailuo の進み具合を確認して、できていたら動画を KV に保存する
async function hailuoPoll(env, rec) {
  let res;
  try {
    res = await fetch("https://api.minimax.io/v2/query/video_generation/" + encodeURIComponent(rec.task_id),
      { headers: { Authorization: `Bearer ${env.MINIMAX_API_KEY}` } });
  } catch (e) { return { ok: true, job: rec, note: "MiniMax に接続できません：" + e.message }; }
  const j = await res.json().catch(() => ({}));
  const task = j.task || j.data || j;
  const st = String(task.status || "").toLowerCase();
  if (st === "queued" || st === "queueing" || st === "preparing") { if (rec.status !== "queued") { rec.status = "queued"; await putJob(env, rec); } return { ok: true, job: rec }; }
  if (st === "running" || st === "processing") { if (rec.status !== "running") { rec.status = "running"; await putJob(env, rec); } return { ok: true, job: rec }; }
  if (st === "failed" || st === "fail" || st === "cancelled" || st === "expired") {
    rec.status = "error";
    rec.error = "Hailuo：" + String((task.error && (task.error.message || task.error)) || st).slice(0, 600);
    await putJob(env, rec);
    return { ok: true, job: rec };
  }
  if (st !== "succeeded" && st !== "success") return { ok: true, job: rec, note: "MiniMax の状態が読めません（" + st + "）" };
  const url = task.content && task.content.url;
  if (!url) { rec.status = "error"; rec.error = "Hailuo：できた動画の URL が返ってきませんでした"; await putJob(env, rec); return { ok: true, job: rec }; }
  const r = await fetch(url);
  if (!r.ok) return { ok: true, job: rec, note: "動画のダウンロードに失敗（" + r.status + "）。もう一度確認します" };
  const fid = hexId(8) + "-0";
  const name = `hailuo-${rec.created}.mp4`;
  const size = await storeFile(env, fid, r, { type: "video/mp4", name });
  if (size == null) {
    rec.status = "error"; rec.error = "できた動画が大きすぎて保存できません。短く・小さくしてください";
    await putJob(env, rec);
    return { ok: true, job: rec };
  }
  rec.files = [{ id: fid, name, type: "video/mp4", size }];
  rec.status = "done"; rec.finished = Date.now();
  await putJob(env, rec);
  return { ok: true, job: rec };
}

// Venice（画像・動画の全モデル・従量課金）。モデル一覧は公式 API の GET /models から取る（キー不要）。
// 参照の上限は公式ドキュメントに明記があるものだけその値を使い、無いものは保守的な上限にする。
const veniceOk = (env) => !!env.VENICE_API_KEY && String(env.ENABLE_PAID_APIS || "") === "1";
const VENICE_API = "https://api.venice.ai/api/v1";

// 動画モデルの入力方式と参照上限（根拠は docs.venice.ai の各ガイド。2027-01-02 確認）
//  - Wan 3.0 R2V: 画像10・動画5・音声5（Wan 3.0 ガイド）
//  - Seedance 2.0 R2V: 画像9・動画3・音声3 / Seedance 2.5 R2V: 画像30・動画10・音声10（Seedance ガイド）
//  - Grok Imagine R2V: 画像7（Reference to Video ガイド）
//  - Kling O3 R2V: scene_image_urls 4枚まで（同ガイド。elements は画面の都合で使わない）
//  - Wan 2.7 R2V: 画像と動画あわせて5（Video Queue の image_references 説明）
//  - その他の R2V: 上限の明記が無いので画像4・動画0 の保守的な上限
function veniceVideoMode(id) {
  if (/transition|first-last-frame/.test(id)) return { mode: "flf", label: "最初と最後のコマから", image: 2, video: 0, minImage: 2, minVideo: 0 };
  if (id.includes("reference-to-video")) {
    let image = 4, video = 0, note = "上限の明記が無いため保守的な上限";
    if (/^wan-3-0/.test(id)) { image = 10; video = 5; note = ""; }
    else if (/^seedance-2-5/.test(id)) { image = 30; video = 10; note = ""; }
    else if (/^seedance-2-0/.test(id)) { image = 9; video = 3; note = ""; }
    else if (/^grok-imagine/.test(id)) { image = 7; video = 0; note = ""; }
    else if (/^kling-o3/.test(id)) { image = 4; video = 0; note = "場面参照として送ります"; }
    else if (/^wan-2-7/.test(id)) { image = 5; video = 5; note = "画像と動画あわせて5つまで"; }
    // 参照方式は参照が無いと API が 400 で弾く。動画参照も使えるモデルは画像か動画のどちらか1つ以上、
    // 画像だけのモデル（H3 Chili 等）は参照画像が1枚以上必須
    return { mode: "r2v", label: "参照から", image, video,
      minImage: video ? 0 : 1, minVideo: 0, minRef: video ? 1 : 0, note };
  }
  if (id.includes("text-to-video") || id.endsWith("-text")) return { mode: "t2v", label: "文字から", image: 0, video: 0, minImage: 0, minVideo: 0 };
  if (id.includes("image-to-video") || id === "minimax-h3-max-multi-angle" || /^runway-/.test(id))
    return { mode: "i2v", label: "画像から", image: 1, video: 0, minImage: 1, minVideo: 0, note: "参照1枚目＝最初のコマ" };
  if (id.includes("motion-control")) return { mode: "motion", label: "動きを移す", image: 1, video: 1, minImage: 1, minVideo: 1, note: "画像1枚＋動きの動画1本" };
  // 編集・延長・高画質化など、元の動画を入れるもの
  return { mode: "v2v", label: "動画から（編集・延長・仕上げ）", image: 0, video: 1, minImage: 0, minVideo: 1, note: "元の動画を1本" };
}

function veniceNormalize(m, type) {
  const sp = m.model_spec || {}, c = sp.constraints || {};
  const base = { id: m.id, name: sp.name || m.id, type, uncensored: !!sp.uncensored, privacy: sp.privacy || "", offline: !!sp.offline };
  if (type === "video") {
    const md = veniceVideoMode(m.id);
    return { ...base, ...md, durations: c.durations || [], resolutions: c.resolutions || [],
      aspectRatios: c.aspect_ratios || [], audio: !!c.audio, audioConfigurable: !!c.audio_configurable };
  }
  if (type === "inpaint") {
    // 編集モデル。maxInputImages の明記が無いものは1枚までの保守的な上限
    const max = Number.isInteger(c.maxInputImages) ? c.maxInputImages : 1;
    return { ...base, mode: "edit", label: "画像を編集", image: max, video: 0, minImage: 1, minVideo: 0,
      note: Number.isInteger(c.maxInputImages) ? "" : "上限の明記が無いため1枚まで",
      resolutions: c.resolutions || [], aspectRatios: c.aspectRatios || [], pricing: sp.pricing || null };
  }
  // 画像生成。参照はスタイル参照対応モデルだけ（maxStyleReferences が公式の上限）
  const styleMax = sp.supportsStyleReferences ? (Number.isInteger(c.maxStyleReferences) ? c.maxStyleReferences : 1) : 0;
  return { ...base, mode: "gen", label: "文字から生成", image: styleMax, video: 0, minImage: 0, minVideo: 0,
    note: styleMax ? "参照は画風の見本として使います" : "",
    resolutions: c.resolutions || [], aspectRatios: c.aspectRatios || [], pricing: sp.pricing || null };
}

let veniceCache = null; // { at, models }
async function veniceCatalog(env) {
  if (veniceCache && Date.now() - veniceCache.at < 6 * 3600e3) return veniceCache.models;
  try {
    const types = ["video", "image", "inpaint"];
    const lists = await Promise.all(types.map(async (t) => {
      const r = await fetch(`${VENICE_API}/models?type=${t}`);
      if (!r.ok) throw new Error("models " + r.status);
      const j = await r.json();
      return (j.data || []).map((m) => veniceNormalize(m, t));
    }));
    const models = lists.flat();
    veniceCache = { at: Date.now(), models };
    if (env.ORDERS) await env.ORDERS.put(P + "venice:catalog", JSON.stringify(veniceCache)).catch(() => {});
    return models;
  } catch (e) {
    if (veniceCache) return veniceCache.models;
    if (env.ORDERS) {
      const saved = await env.ORDERS.get(P + "venice:catalog", { type: "json" }).catch(() => null);
      if (saved && saved.models) { veniceCache = saved; return saved.models; }
    }
    throw new Error("Venice のモデル一覧が取れませんでした（" + e.message + "）");
  }
}

async function veniceModels(env) {
  if (!veniceOk(env)) return { ok: false, error: "off", detail: "Venice はオフです（VENICE_API_KEY と ENABLE_PAID_APIS=1 が必要）" };
  const models = await veniceCatalog(env);
  return { ok: true, models, counts: { video: models.filter((m) => m.type === "video").length,
    image: models.filter((m) => m.type === "image").length, edit: models.filter((m) => m.type === "inpaint").length } };
}

// 料金見積もり。動画は公式の /video/quote（無料・キー不要）、画像はカタログの公表価格から出す
function veniceImagePrice(m, resolution, refCount) {
  const p = m && m.pricing; if (!p) return null;
  let base = null;
  if (p.resolutions && resolution && p.resolutions[resolution]) base = p.resolutions[resolution].usd;
  else if (p.generation) base = p.generation.usd;
  else if (p.inpaint) base = p.inpaint.usd;
  else if (p.resolutions) base = Math.min(...Object.values(p.resolutions).map((x) => x.usd));
  if (base == null) return null;
  const extra = p.inputImages && refCount > (p.inputImages.included || 0)
    ? (refCount - (p.inputImages.included || 0)) * (p.inputImages.additional?.usd || 0) : 0;
  return Math.round((base + extra) * 10000) / 10000;
}

async function veniceQuote(env, b) {
  const models = await veniceCatalog(env);
  const m = models.find((x) => x.id === String(b.model || ""));
  if (!m) return { ok: false, detail: "モデルが見つかりません" };
  if (m.type !== "video") return { ok: true, quote: veniceImagePrice(m, String(b.resolution || ""), Number(b.refCount) || 0) };
  const body = { model: m.id };
  if (b.duration && m.durations.includes(b.duration)) body.duration = b.duration;
  else if (m.durations.length && m.durations[0] !== "Auto") body.duration = m.durations.includes("5s") ? "5s" : m.durations[0];
  if (b.resolution && m.resolutions.includes(b.resolution)) body.resolution = b.resolution;
  if (b.aspect && m.aspectRatios.includes(b.aspect)) body.aspect_ratio = b.aspect;
  const r = await fetch(`${VENICE_API}/video/quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || typeof j.quote !== "number") return { ok: false, detail: "見積もりが取れませんでした（" + r.status + "）" };
  return { ok: true, quote: j.quote, duration: body.duration || null, resolution: body.resolution || null };
}

// Venice のエラー詳細を取り出す。形式が一定でない（error.message / errors[] / details / 素の文字列）ため全部拾う。
// キー等の秘密情報らしき文字列は伏せる
function veniceErrMsg(j) {
  const out = [];
  const walk = (v, key) => {
    if (v == null || out.length > 8) return;
    if (typeof v === "string") { if (v.trim() && !/^(error|failed|failure)$/i.test(v.trim())) out.push((key ? key + ": " : "") + v.trim()); return; }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, key)); return; }
    if (typeof v === "object") {
      for (const k of ["message", "detail", "details", "error", "errors", "issues", "field", "path", "code"])
        if (k in v) walk(v[k], (k === "field" || k === "path") ? "" : key);
    }
  };
  walk(j, "");
  const msg = [...new Set(out)].join(" / ")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(/(api[_-]?key|authorization)["'\s:=]+[A-Za-z0-9._~+/=-]+/gi, "$1 ***");
  return msg.slice(0, 700) || "受け付けられませんでした（詳細が返ってきませんでした）";
}
const veniceErr = (res, j) => {
  const refund = j && j.credits_refunded === true ? "（料金は返金されました）" : j && j.credits_refunded === false ? "（料金は返金されません）" : "";
  return { ok: false, error: "venice", detail: `Venice ${res.status}：${veniceErrMsg(j)}${refund}`.slice(0, 900) };
};

// 生成前の必須入力チェック。足りなければ API に送らず、日本語で具体的に止める（課金・400 の防止）
function veniceValidateRefs(m, imgRefs, vidRefs) {
  const ni = imgRefs.length, nv = vidRefs.length;
  if (ni > m.image) throw new Error(`このモデル（${m.name}）の参照画像は${m.image}枚までです（今 ${ni}枚）。減らしてください`);
  if (nv > m.video) throw new Error(m.video ? `このモデルの参照動画は${m.video}本までです（今 ${nv}本）。減らしてください` : "このモデルは参照動画を使えません。動画の参照を外してください");
  if (/^wan-2-7/.test(m.id) && m.mode === "r2v" && ni + nv > 5)
    throw new Error("このモデルは参照の画像と動画あわせて5つまでです。減らしてください");
  const need = {
    flf: ni < 2 ? "このモデルは最初と最後のコマの画像が2枚必要です（1枚目＝最初、2枚目＝最後）。参照画像を2枚入れてください" : "",
    i2v: ni < 1 ? "このモデルは最初のコマになる参照画像が1枚必要です。参照画像を入れてください" : "",
    motion: ni < 1 ? "このモデルは人物の参照画像が1枚必要です。参照画像を入れてください"
      : nv < 1 ? "このモデルは動きの元になる参照動画が1本必要です。参照動画を入れてください" : "",
    v2v: nv < 1 ? "このモデルは元の動画が1本必要です。参照に動画を入れてください" : "",
    r2v: (m.minRef && ni + nv < m.minRef) ? "このモデルは参照画像か参照動画が1つ以上必要です。参照を入れてください"
      : ni < (m.minImage || 0) ? `このモデル（${m.name}）は参照画像が${m.minImage}枚以上必要です。「写真・動画」から参照画像を入れてください` : "",
    edit: ni < 1 ? "このモデルは編集元の参照画像が1枚以上必要です。参照画像を入れてください" : "",
  }[m.mode] || "";
  if (need) throw new Error(need);
  if (ni < (m.minImage || 0)) throw new Error(`このモデル（${m.name}）は参照画像が${m.minImage}枚以上必要です。参照画像を入れてください`);
  if (nv < (m.minVideo || 0)) throw new Error(`このモデル（${m.name}）は元の動画が${m.minVideo}本以上必要です。参照に動画を入れてください`);
}
const dataUrl = (r) => `data:${r.type};base64,${b64Of(r.buf)}`;

// Venice 画像 API の送信ペイロード（docs.venice.ai 2027-01-02 確認）
//  - 生成 /image/generate: model / prompt / safe_mode / format / variants / negative_prompt /
//    resolution / aspect_ratio / width / height / style_references が仕様にあるキー
//  - 編集1枚 /image/edit: model / image / prompt / aspect_ratio / resolution / output_format / safe_mode
//  - 編集複数 /image/multi-edit: モデル指定だけ modelId（model を送ると 400 unrecognized_keys）。
//    images / prompt / aspect_ratio / resolution / output_format / safe_mode
function veniceImageGenerateBody(m, o, imgRefs, resolution, ratio) {
  const body = { model: m.id, prompt: o.prompt, safe_mode: false, format: "webp", variants: 1 };
  if (o.negative) body.negative_prompt = o.negative;
  if (resolution) body.resolution = resolution;
  if (m.aspectRatios.length) body.aspect_ratio = m.aspectRatios.includes(ratio) ? ratio : (m.aspectRatios.includes("1:1") ? "1:1" : m.aspectRatios[0]);
  else { const [w, h] = { wide: [1280, 720], tall: [720, 1280], square: [1024, 1024] }[o.aspect]; body.width = w; body.height = h; }
  if (imgRefs.length) body.style_references = imgRefs.map((r) => ({ image: dataUrl(r), strength: 0.5 }));
  return body;
}
function veniceImageEditRequest(m, o, imgRefs, resolution, ratio) {
  const common = { prompt: o.prompt, safe_mode: false, output_format: "webp" };
  if (resolution) common.resolution = resolution;
  if (m.aspectRatios.includes(ratio)) common.aspect_ratio = ratio;
  if (imgRefs.length === 1)
    return { path: "/image/edit", body: { model: m.id, image: dataUrl(imgRefs[0]), ...common } };
  return { path: "/image/multi-edit", body: { modelId: m.id, images: imgRefs.map(dataUrl), ...common } };
}

async function veniceGenerate(env, o, imgRefs, vidRefs, params, now) {
  if (!veniceOk(env)) throw new Error("有料の API は使わない設定です（Venice はオフ）");
  const models = await veniceCatalog(env);
  const wantVideo = o.preset === "venice";
  let m = models.find((x) => x.id === o.veniceModel && (wantVideo ? x.type === "video" : x.type !== "video"));
  if (!m) { // 未選択・古い保存値のときは従来の H3 Chili / Lustify 系に寄せる
    m = models.find((x) => x.id === (wantVideo ? (imgRefs.length ? "minimax-h3-chili-reference-to-video" : "minimax-h3-chili-text-to-video") : "lustify-v8"))
      || models.find((x) => wantVideo ? x.type === "video" : x.type === "image");
  }
  if (!m) throw new Error("Venice のモデルが見つかりません");
  veniceValidateRefs(m, imgRefs, vidRefs);
  const ratio = { wide: "16:9", tall: "9:16", square: "1:1" }[o.aspect] || "16:9";
  const auth = { Authorization: `Bearer ${env.VENICE_API_KEY}`, "Content-Type": "application/json" };
  const label = `Venice ${m.name}${m.uncensored ? "（成人向け対応）" : ""}`;

  if (m.type !== "video") {
    // 画像：生成は /image/generate、編集は1枚なら /image/edit、複数なら /image/multi-edit
    const resolution = m.resolutions.includes(o.veniceResolution) ? o.veniceResolution : (m.resolutions[0] || null);
    const cost = veniceImagePrice(m, resolution, imgRefs.length);
    let res, bin = null, type = "image/webp";
    if (m.type === "inpaint") {
      const req = veniceImageEditRequest(m, o, imgRefs, resolution, ratio);
      res = await fetch(`${VENICE_API}${req.path}`, { method: "POST", headers: auth, body: JSON.stringify(req.body) });
      if (res.ok && (res.headers.get("Content-Type") || "").startsWith("image/")) { type = res.headers.get("Content-Type").split(";")[0]; bin = new Uint8Array(await res.arrayBuffer()); }
    } else {
      const body = veniceImageGenerateBody(m, o, imgRefs, resolution, ratio);
      res = await fetch(`${VENICE_API}/image/generate`, { method: "POST", headers: auth, body: JSON.stringify(body) });
      const j = res.ok ? await res.json().catch(() => ({})) : await res.json().catch(() => ({}));
      if (!res.ok) return veniceErr(res, j);
      const b64 = j.images && j.images[0];
      if (!b64) return { ok: false, error: "venice", detail: "画像が返ってきませんでした" };
      bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    }
    if (!res.ok || !bin) { const j = await res.json().catch(() => ({})); return veniceErr(res, j); }
    const fid = hexId(8) + "-0";
    const ext = type.includes("png") ? "png" : type.includes("jpeg") ? "jpg" : "webp";
    const name = `venice-${now}.${ext}`;
    await env.ORDERS.put(P + "file:" + fid, bin, { metadata: { type, name } });
    const rec = { key: jobKey(now, "venice" + hexId(10)), engine: "venice", preset: o.preset, veniceModel: m.id,
      label, kind: "image", prompt: o.prompt, seed: null, aspect: o.aspect, seconds: null, refs: o.refs, params,
      cost, created: now, finished: Date.now(), status: "done",
      files: [{ id: fid, name, type, size: bin.byteLength }] };
    await putJob(env, rec);
    return { ok: true, job: rec };
  }

  // 動画：/video/queue に入れて、結果は job() の確認で取りに行く
  const duration = m.durations.includes(o.veniceDuration) ? o.veniceDuration
    : (m.durations.includes(o.seconds + "s") ? o.seconds + "s" : (m.durations.includes("5s") ? "5s" : m.durations[0]));
  const resolution = m.resolutions.includes(o.veniceResolution) ? o.veniceResolution : null;
  const body = { model: m.id, prompt: o.prompt };
  if (o.negative) body.negative_prompt = o.negative;
  if (duration && duration !== "Auto") body.duration = duration;
  if (resolution) body.resolution = resolution;
  if (m.aspectRatios.length) body.aspect_ratio = m.aspectRatios.includes(ratio) ? ratio
    : (m.aspectRatios.includes("adaptive") ? "adaptive" : m.aspectRatios.includes("auto") ? "auto" : m.aspectRatios[0]);
  if (m.mode === "i2v" || m.mode === "flf" || m.mode === "motion") body.image_url = dataUrl(imgRefs[0]);
  if (m.mode === "flf") body.end_image_url = dataUrl(imgRefs[1]);
  if (m.mode === "r2v") {
    if (/^kling-o3/.test(m.id)) { if (imgRefs.length) body.scene_image_urls = imgRefs.map(dataUrl); }
    else {
      if (imgRefs.length) body.reference_image_urls = imgRefs.map(dataUrl);
      if (vidRefs.length) body.reference_video_urls = vidRefs.map(dataUrl);
    }
  }
  if (m.mode === "v2v" || m.mode === "motion") body.video_url = dataUrl(vidRefs[0]);
  if (m.id === "topaz-video-upscale") { body.upscale_factor = resolution === "4x" ? 4 : 2; delete body.resolution; }
  // 見積もり（取れなくても生成は続ける）
  let cost = null;
  try { const q = await veniceQuote(env, { model: m.id, duration, resolution, aspect: body.aspect_ratio }); if (q.ok) cost = q.quote; } catch { /* 見積もり無し */ }
  const res = await fetch(`${VENICE_API}/video/queue`, { method: "POST", headers: auth, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.queue_id) return veniceErr(res, j);
  const rec = { key: jobKey(now, "venice" + hexId(10)), engine: "venice", task_id: String(j.queue_id), preset: "venice",
    veniceModel: m.id, downloadUrl: j.download_url || null,
    label: `${label}${resolution ? "・" + resolution : ""}${imgRefs.length ? "・参照画像" + imgRefs.length + "枚" : ""}${vidRefs.length ? "・参照動画" + vidRefs.length + "本" : ""}`,
    kind: "video", prompt: o.prompt, seed: null, aspect: o.aspect,
    seconds: duration && duration !== "Auto" ? Number(duration.replace("s", "")) || null : null, refs: o.refs, params,
    cost, created: now, status: "queued", files: [] };
  await putJob(env, rec);
  return { ok: true, job: rec };
}

// Venice の進み具合を確認して、できていたら動画を保存する（Venice 側のコピーは削除してもらう）
async function venicePoll(env, rec) {
  let res;
  try {
    res = await fetch("https://api.venice.ai/api/v1/video/retrieve", { method: "POST",
      headers: { Authorization: `Bearer ${env.VENICE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: rec.veniceModel, queue_id: rec.task_id, delete_media_on_completion: true }) });
  } catch (e) { return { ok: true, job: rec, note: "Venice に接続できません：" + e.message }; }
  const type = res.headers.get("Content-Type") || "";
  if (res.ok && type.includes("video/mp4")) {
    const fid = hexId(8) + "-0";
    const name = `venice-${rec.created}.mp4`;
    const size = await storeFile(env, fid, res, { type: "video/mp4", name });
    if (size == null) {
      rec.status = "error"; rec.error = "できた動画が大きすぎて保存できません。短くしてください";
      await putJob(env, rec);
      return { ok: true, job: rec };
    }
    rec.files = [{ id: fid, name, type: "video/mp4", size }];
    rec.status = "done"; rec.finished = Date.now();
    await putJob(env, rec);
    return { ok: true, job: rec };
  }
  const j = await res.json().catch(() => ({}));
  if (res.ok && j.status === "PROCESSING") {
    if (rec.status !== "running") { rec.status = "running"; await putJob(env, rec); }
    return { ok: true, job: rec };
  }
  if (res.ok && j.status === "COMPLETED" && rec.downloadUrl) {
    const r = await fetch(rec.downloadUrl);
    if (!r.ok) return { ok: true, job: rec, note: "動画のダウンロードに失敗（" + r.status + "）。もう一度確認します" };
    const fid = hexId(8) + "-0";
    const name = `venice-${rec.created}.mp4`;
    const size = await storeFile(env, fid, r, { type: "video/mp4", name });
    if (size == null) {
      rec.status = "error"; rec.error = "できた動画が大きすぎて保存できません。短くしてください";
      await putJob(env, rec);
      return { ok: true, job: rec };
    }
    rec.files = [{ id: fid, name, type: "video/mp4", size }];
    rec.status = "done"; rec.finished = Date.now();
    await putJob(env, rec);
    return { ok: true, job: rec };
  }
  // 429・502・503 で返金情報が無ければ一時的な失敗。同じ queue_id で確認し直す
  if ([429, 502, 503].includes(res.status) && j.credits_refunded === undefined)
    return { ok: true, job: rec, note: "Venice が混み合っています（" + res.status + "）。もう一度確認します" };
  const refund = j.credits_refunded === true ? "（料金は返金されました）" : j.credits_refunded === false ? "（料金は返金されません）" : "";
  rec.status = "error";
  rec.error = `Venice ${res.status}：${veniceErrMsg(j)}${refund}`.slice(0, 900);
  await putJob(env, rec);
  return { ok: true, job: rec };
}

function summarizeComfyError(d) {
  const out = [];
  if (d.error) out.push(typeof d.error === "string" ? d.error : (d.error.message || "") + (d.error.details ? "：" + d.error.details : ""));
  for (const [node, ne] of Object.entries(d.node_errors || {})) {
    for (const e of ne.errors || []) out.push(`ノード${node}（${ne.class_type || ""}）：${e.message || ""} ${e.details || ""}`.trim());
  }
  const s = out.join("\n").slice(0, 1200) || "ComfyUI が受け付けませんでした";
  return /not found|does not exist|value_not_in_list|missing/i.test(s) ? s + "\n→ モデルかノードが足りません。「モデル」タブで、モデルと ComfyUI の版を確認してください" : s;
}

export async function job(env, key) {
  const rec = await getJob(env, key);
  if (!rec) throw new Error("見つかりません");
  if (rec.status === "done" || rec.status === "error" || rec.status === "cancelled" || rec.engine === "openai") return { ok: true, job: rec };
  if (rec.engine === "minimax") return hailuoPoll(env, rec);
  if (rec.engine === "venice") return venicePoll(env, rec);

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
    const id = rec.prompt_id.slice(0, 8) + "-" + files.length;
    let type, size;
    try {
      const r = await comfy(env, "/view?" + q, {}, 240000);
      if (!r.ok) throw new Error("HTTP " + r.status);
      type = mime(f.filename, r.headers.get("Content-Type"));
      size = await storeFile(env, id, r, { type, name: f.filename });
    } catch (e) {
      // 取れなかっただけで失敗にしない。次の確認でもう一度取りに行く（1日たってもだめなら失敗）
      if (Date.now() - rec.created < 86400000) return { ok: true, job: rec, note: "できたものを取りに行けませんでした。もう一度試します：" + e.message };
      continue;
    }
    files.push(size == null ? { id: null, name: f.filename, type, tooBig: true } : { id, name: f.filename, type, size });
  }
  rec.files = files;
  rec.status = files.some((f) => f.id) ? "done" : "error";
  if (rec.status === "error") rec.error = files.length ? "できたファイルが大きすぎて保存できません。短く・小さくしてください" : "出力ファイルが見つかりません（SaveImage / SaveVideo があるか確認）";
  rec.finished = Date.now();
  await putJob(env, rec);
  return { ok: true, job: rec };
}

const paidOk = (env) => !!env.OPENAI_API_KEY && String(env.ENABLE_PAID_APIS || "") === "1";

// できたものは自動では消えない。古いものは「もっと見る」で続きを読む
async function jobs(env, cursor) {
  const list = await env.ORDERS.list({ prefix: P + "job:", limit: 60, cursor: cursor || undefined });
  return { ok: true, jobs: list.keys.map((k) => ({ key: k.name.slice(P.length + 4), ...(k.metadata || {}) })), cursor: list.list_complete ? null : list.cursor };
}

// 「つくる」の入力内容をサーバーに覚えておく（iPhone・PC どこで開いても同じ状態から）
async function saveForm(env, b) {
  const text = JSON.stringify(b || {});
  if (text.length > 20000) throw new Error("大きすぎます");
  await env.ORDERS.put(P + "form", text);
  return { ok: true };
}

async function cancel(env, b) {
  const rec = await getJob(env, String(b.key || ""));
  if (!rec) throw new Error("見つかりません");
  if (rec.engine === "minimax" && rec.task_id) {
    // 順番待ち中なら無料で取り消せる。生成中は止められないことがある
    await fetch("https://api.minimax.io/v2/video_generation/" + encodeURIComponent(rec.task_id),
      { method: "DELETE", headers: { Authorization: `Bearer ${env.MINIMAX_API_KEY}` } }).catch(() => null);
  } else if (rec.engine === "venice") {
    // Venice には取り消しの口が無い（キューに入った時点で課金）。画面上だけ取り消しにする
  } else if (rec.engine === "comfy") {
    const q = await comfyJson(env, "/queue").catch(() => null);
    if (q && (q.queue_running || []).some((x) => x[1] === rec.prompt_id)) await comfy(env, "/interrupt", { method: "POST" });
    else await comfy(env, "/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: [rec.prompt_id] }) });
  }
  rec.status = "cancelled"; await putJob(env, rec);
  return { ok: true, job: rec };
}

async function deleteJob(env, b) {
  const rec = await getJob(env, String(b.key || ""));
  if (!rec) return { ok: true };
  for (const f of rec.files || []) if (f.id) await removeFile(env, f.id);
  await env.ORDERS.delete(P + "job:" + rec.key);
  return { ok: true };
}

// ---- ファイルの置き場所：24MB までは KV、大きいものは R2（非公開。KV には目印だけ置く） ----
// 保存した大きさを返す。大きすぎて保存できないときは null
async function storeFile(env, id, res, meta) {
  const len = Number(res.headers.get("Content-Length") || 0);
  const r2 = async (body, size) => {
    const key = "studio/" + id;
    await env.VAULT.put(key, body, { httpMetadata: { contentType: meta.type } });
    await env.ORDERS.put(P + "file:" + id, "r2", { metadata: { ...meta, r2: key, size } });
    return size;
  };
  if (len > MAX_FILE) {
    if (!env.VAULT || len > MAX_BIG) { await res.body?.cancel(); return null; }
    // 大きい動画は、メモリにためずに流し込む
    const fixed = new FixedLengthStream(len);
    const [size] = await Promise.all([r2(fixed.readable, len), res.body.pipeTo(fixed.writable)]);
    return size;
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_FILE) return env.VAULT ? r2(buf, buf.byteLength) : null;
  await env.ORDERS.put(P + "file:" + id, buf, { metadata: meta });
  return buf.byteLength;
}

async function readFile(env, id) {
  const got = await env.ORDERS.getWithMetadata(P + "file:" + id, { type: "arrayBuffer" });
  if (!got.value) return null;
  const m = got.metadata || {}, info = { type: m.type || "application/octet-stream", name: m.name || id };
  if (!m.r2) return { buf: got.value, ...info };
  if (m.size > MAX_REF) throw new Error("この動画は大きすぎて参照に使えません（90MB まで）");
  const o = env.VAULT && await env.VAULT.get(m.r2);
  return o ? { buf: await o.arrayBuffer(), ...info } : null;
}

async function removeFile(env, id) {
  const got = await env.ORDERS.getWithMetadata(P + "file:" + id, { type: "stream" });
  await got.value?.cancel?.();
  if (got.metadata?.r2 && env.VAULT) await env.VAULT.delete(got.metadata.r2);
  await env.ORDERS.delete(P + "file:" + id);
}

// "bytes=0-1" などを [始め, 終わり] に。指定が無ければ null、おかしければ false
function parseRange(h, size) {
  const m = (h || "").match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start <= end && start < size ? [start, end] : false;
}

// iPhone の Safari は、動画を少しずつ求めてくる（Range）。それに答えないと再生できない
async function file(env, id, request) {
  const none = () => new Response("not found", { status: 404 });
  if (!/^[0-9a-f-]{3,40}$/i.test(id)) return none();
  const got = await env.ORDERS.getWithMetadata(P + "file:" + id, { type: "arrayBuffer" });
  if (!got.value) return none();
  const m = got.metadata || {}, size = m.r2 ? m.size : got.value.byteLength;
  const range = parseRange(request.headers.get("Range"), size);
  if (range === false) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const [start, end] = range || [0, size - 1];
  let data;
  if (m.r2) {
    const o = env.VAULT && await env.VAULT.get(m.r2, { range: { offset: start, length: end - start + 1 } });
    if (!o) return none();
    data = o.body;
  } else data = range ? got.value.slice(start, end + 1) : got.value;
  return new Response(data, { status: range ? 206 : 200, headers: {
    "Content-Type": m.type || "application/octet-stream", "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes",
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    "Content-Disposition": `inline; filename="${String(m.name || id).replace(/[^\w.\-]/g, "_")}"`,
    "Cache-Control": "private, max-age=86400", "X-Robots-Tag": "noindex",
  } });
}

// ---------- 一括キュー（ショットリスト） ----------
// ショットリストを貼ると、上から順に1本ずつ生成する。進み具合の確認（GET /api/batch）で次へ進むので、
// 画面を開いている間だけ進む。キャラの参照は全ショットに自動で付く。
const BATCH_ID = /^b[0-9a-z]{4,20}$/;

// 1行＝1ショット、または JSON（文字列の配列 / {prompt,title,preset,seconds} の配列）
function parseShots(input) {
  let list = input;
  if (typeof input === "string") {
    const text = input.trim();
    if (text.startsWith("[")) { try { list = JSON.parse(text); } catch { throw new Error("JSON として読めません"); } }
    else list = text.split("\n").map((x) => x.trim()).filter(Boolean);
  }
  if (!Array.isArray(list) || !list.length) throw new Error("ショットリストが空です");
  return list.slice(0, 200).map((x) => {
    const o = typeof x === "string" ? { prompt: x } : (x && typeof x === "object" ? x : {});
    return { title: String(o.title || "").slice(0, 120), prompt: String(o.prompt || "").trim().slice(0, 6000),
      preset: o.preset ? String(o.preset).slice(0, 40) : null,
      seconds: [3, 5, 8, 10, 15].includes(Number(o.seconds)) ? Number(o.seconds) : null,
      status: "pending", jobKey: null, cost: null, error: null, tries: 0 };
  }).filter((x) => x.prompt);
}

function shotCost(common, shot) {
  const preset = shot.preset || common.preset;
  if (preset === "hailuo") return hailuoSpec({ ...common, seconds: shot.seconds || common.seconds }).cost;
  if (preset === "venice" || preset === "venice_img") return 0; // Venice はモデルで料金が変わるため、生成時の見積もりを job に記録する
  return 0; // Vast / ComfyUI はサーバー代だけ
}

async function batchCreate(env, b) {
  const shots = parseShots(b.shots);
  if (!shots.length) throw new Error("ショットリストが空です");
  const common = { ...options(b), refs: undefined };
  delete common.prompt; delete common.refs;
  const refs = (Array.isArray(b.refs) ? b.refs : []).filter((id) => typeof id === "string" && /^[0-9a-f-]{3,40}$/i.test(id)).slice(0, MAX_REFS);
  for (const shot of shots) shot.cost = shotCost(common, shot);
  const now = Date.now();
  const batch = { id: "b" + now.toString(36), common, refs, shots, created: now, updated: now,
    totalCost: Math.round(shots.reduce((a, x) => a + (x.cost || 0), 0) * 10000) / 10000 };
  await env.ORDERS.put(P + "batch:" + batch.id, JSON.stringify(batch));
  await batchAdvance(env, batch);
  return { ok: true, batch };
}

async function getBatch(env, id) {
  if (!BATCH_ID.test(id || "")) throw new Error("一括キューが見つかりません");
  const batch = await env.ORDERS.get(P + "batch:" + id, { type: "json" });
  if (!batch) throw new Error("一括キューが見つかりません");
  return batch;
}

// 今のショットが終わっていたら次を始める（同時に2本は走らせない）
async function batchAdvance(env, batch) {
  let changed = false;
  for (;;) {
    const cur = batch.shots.find((x) => x.status === "starting" || x.status === "queued" || x.status === "running");
    if (cur) {
      if (!cur.jobKey) break; // 開始処理の途中。次の確認で見る
      const r = await job(env, cur.jobKey).catch((e) => ({ job: null, note: e.message }));
      const st = r.job && r.job.status;
      if (st === "done") { cur.status = "done"; cur.error = null; changed = true; continue; }
      if (st === "error" || st === "cancelled") { cur.status = "error"; cur.error = (r.job && r.job.error) || "生成に失敗しました"; changed = true; continue; }
      if (st && st !== cur.status) { cur.status = st; changed = true; }
      break;
    }
    const next = batch.shots.find((x) => x.status === "pending");
    if (!next) break;
    next.status = "starting"; next.tries = (next.tries || 0) + 1; changed = true;
    await env.ORDERS.put(P + "batch:" + batch.id, JSON.stringify({ ...batch, updated: Date.now() }));
    try {
      // キャラの参照を全ショットに自動で付ける（ひな形の上限まで）
      const preset = next.preset || batch.common.preset;
      const lim = (PRESETS[preset] && PRESETS[preset].refs) || { image: MAX_REFS, video: 0 };
      const r = await generate(env, { ...batch.common, preset, prompt: next.prompt,
        seconds: next.seconds || batch.common.seconds, refs: batch.refs.slice(0, (lim.image || 0) + (lim.video || 0)) });
      if (!r.ok) throw new Error(r.detail || r.error || "受け付けられませんでした");
      next.jobKey = r.job.key; next.status = r.job.status === "done" ? "done" : "queued";
      if (r.job.cost != null) next.cost = r.job.cost;
      next.error = null;
    } catch (e) {
      next.status = "error"; next.error = String(e && e.message || e).slice(0, 600);
    }
    changed = true;
    if (next.status !== "done" && next.status !== "error") break;
  }
  batch.updated = Date.now();
  batch.totalCost = Math.round(batch.shots.reduce((a, x) => a + (x.cost || 0), 0) * 10000) / 10000;
  if (changed) await env.ORDERS.put(P + "batch:" + batch.id, JSON.stringify(batch));
  return batch;
}

async function batchGet(env, id) {
  const batch = await getBatch(env, id);
  return { ok: true, batch: await batchAdvance(env, batch) };
}

// 失敗したショットだけ、もう一度順番に入れる（index を指定するとその1本だけ）
async function batchRetry(env, b) {
  const batch = await getBatch(env, String(b.id || ""));
  const idx = Number.isInteger(b.index) ? b.index : null;
  let n = 0;
  batch.shots.forEach((x, i) => {
    if (x.status === "error" && (idx === null || idx === i)) { x.status = "pending"; x.jobKey = null; x.error = null; n++; }
  });
  if (!n) throw new Error("失敗しているショットがありません");
  return { ok: true, batch: await batchAdvance(env, batch) };
}

// ---------- ドラマ（作品 → カット） ----------
// 1作品＝1件の JSON（studio:drama:<id>）。カットごとに「つくる」の設定と、作ったテイク（できたもの）を持つ。
const DRAMA_ID = /^d[0-9a-z]{4,20}$/;
const CUT_ID = /^[0-9a-z]{2,20}$/;

async function dramaList(env) {
  const l = await env.ORDERS.list({ prefix: P + "drama:" });
  const items = l.keys.map((k) => ({ id: k.name.slice(P.length + 6), ...(k.metadata || {}) })).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  return { ok: true, items };
}

async function dramaGet(env, id) {
  if (!DRAMA_ID.test(id || "")) throw new Error("作品が見つかりません");
  const d = await env.ORDERS.get(P + "drama:" + id, { type: "json" });
  if (!d) throw new Error("作品が見つかりません");
  const info = {};
  const keys = [...new Set(d.cuts.flatMap((c) => c.takes || []))];
  await Promise.all(keys.map(async (k) => {
    const j = await getJob(env, k);
    if (j) info[k] = { key: k, status: j.status, kind: j.kind, aspect: j.aspect, files: j.files, error: j.error || null };
  }));
  for (const c of d.cuts) c.takes = (c.takes || []).filter((k) => info[k]);
  return { ok: true, drama: d, takes: info };
}

function cleanRefs(list, max) {
  return (Array.isArray(list) ? list : []).filter((r) => r && /^[0-9a-f-]{3,40}$/i.test(r.id || "") && /^(image|video)\//.test(r.type || ""))
    .slice(0, max).map((r) => ({ id: r.id, type: r.type }));
}

async function dramaSave(env, b) {
  const now = Date.now();
  const id = DRAMA_ID.test(b.id || "") ? b.id : "d" + now.toString(36);
  const old = (await env.ORDERS.get(P + "drama:" + id, { type: "json" })) || null;
  const oldTakes = {};
  for (const c of (old && old.cuts) || []) oldTakes[c.id] = c.takes || [];
  const removed = new Set((Array.isArray(b.removeTakes) ? b.removeTakes : []).map(String));
  const cuts = (Array.isArray(b.cuts) ? b.cuts : []).slice(0, 300).map((c) => {
    const cid = CUT_ID.test(c.id || "") ? c.id : Math.random().toString(36).slice(2, 10);
    // サーバー側で足されたテイク（生成）を、画面の古い状態で消さないように合わせる
    const takes = [...new Set([...(oldTakes[cid] || []), ...(Array.isArray(c.takes) ? c.takes : [])].map(String))]
      .filter((k) => /^\d{13}-[\w-]{8,64}$/.test(k) && !removed.has(k)).slice(0, 40);
    let params = c.params && typeof c.params === "object" ? c.params : {};
    if (JSON.stringify(params).length > 12000) params = {};
    return { id: cid, title: String(c.title || "").slice(0, 120), params, takes, pick: takes.includes(c.pick) ? c.pick : null };
  });
  const d = { id, title: String(b.title || "無題の作品").slice(0, 80), style: String(b.style || "").slice(0, 2000),
    cast: cleanRefs(b.cast, 8), cuts, created: (old && old.created) || now, updated: now };
  const text = JSON.stringify(d);
  if (text.length > 1_000_000) throw new Error("作品が大きすぎます");
  await env.ORDERS.put(P + "drama:" + id, text, { metadata: { title: d.title, cuts: cuts.length, updated: now } });
  return { ok: true, id, drama: d };
}

async function dramaAttach(env, ref, key) {
  const id = String(ref.project || ""), cid = String(ref.cut || "");
  if (!DRAMA_ID.test(id) || !CUT_ID.test(cid)) return;
  const d = await env.ORDERS.get(P + "drama:" + id, { type: "json" });
  const c = d && d.cuts.find((x) => x.id === cid);
  if (!c) return;
  c.takes = [key, ...(c.takes || [])].slice(0, 40);
  if (ref.params && typeof ref.params === "object" && JSON.stringify(ref.params).length < 12000) c.params = ref.params;
  d.updated = Date.now();
  await env.ORDERS.put(P + "drama:" + id, JSON.stringify(d), { metadata: { title: d.title, cuts: d.cuts.length, updated: d.updated } });
}

async function dramaDelete(env, id) {
  if (!DRAMA_ID.test(id || "")) throw new Error("作品が見つかりません");
  await env.ORDERS.delete(P + "drama:" + id);
  return { ok: true };
}

// ---------- 参照（写真・動画のアップロード） ----------
async function upload(env, request) {
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!/^(image\/(png|jpeg|webp|gif)|video\/(mp4|quicktime|webm))$/.test(type)) throw new Error("写真（JPEG・PNG・WebP）か動画（MP4・MOV）を選んでください");
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_FILE) throw new Error("24MB までです。動画は短くしてください");
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) throw new Error("空のファイルです");
  if (buf.byteLength > MAX_FILE) throw new Error("24MB までです。動画は短くしてください");
  let name = "upload"; try { name = decodeURIComponent(request.headers.get("X-Name") || "upload"); } catch { /* そのまま */ }
  name = name.replace(/[^\w.\-ぁ-んァ-ヶ一-龠 ]/g, "_").slice(0, 80);
  const id = hexId(12);
  const now = Date.now();
  await env.ORDERS.put(P + "file:" + id, buf, { metadata: { type, name } });
  await env.ORDERS.put(P + "upl:" + jobKey(now, id), "", { metadata: { id, type, name, created: now, size: buf.byteLength } });
  return { ok: true, item: { id, type, name, created: now, source: "upload" } };
}

async function library(env) {
  const [u, j] = await Promise.all([
    env.ORDERS.list({ prefix: P + "upl:", limit: 80 }),
    env.ORDERS.list({ prefix: P + "job:", limit: 80 }),
  ]);
  const items = u.keys.map((k) => ({ ...(k.metadata || {}), key: k.name.slice(P.length + 4), source: "upload" }));
  for (const k of j.keys) for (const f of (k.metadata?.files || [])) items.push({ id: f.id, type: f.type, created: k.metadata.created, prompt: k.metadata.prompt, source: "output" });
  items.sort((a, b) => (b.created || 0) - (a.created || 0));
  return { ok: true, items: items.slice(0, 120) };
}

async function deleteUpload(env, b) {
  const key = String(b.key || "");
  if (!/^\d{13}-[0-9a-f]{12}$/.test(key)) throw new Error("消せません");
  await removeFile(env, key.split("-")[1]);
  await env.ORDERS.delete(P + "upl:" + key);
  return { ok: true };
}

// ---------- モデル・LoRA（ComfyUI 側の cutpress_tools 経由） ----------
async function models(env) {
  try {
    const r = await comfyJson(env, "/cutpress/models");
    return { ok: true, tools: true, folders: r.folders, disk: r.disk, tokens: r.tokens, nodes: r.nodes || null };
  } catch (e) {
    if (!/404/.test(e.message)) return { ok: false, error: "offline", detail: "ComfyUI に接続できません（サーバーを起動してください）：" + e.message };
    // 部品がまだ入っていない：ComfyUI 標準の一覧だけ返す
    const folders = {};
    for (const [folder, node, input] of [["checkpoints", "CheckpointLoaderSimple", "ckpt_name"], ["loras", "LoraLoader", "lora_name"]]) {
      try {
        const info = await comfyJson(env, "/object_info/" + node);
        folders[folder] = ((info[node]?.input?.required?.[input] || [[]])[0] || []).map((name) => ({ name, size: null }));
      } catch { folders[folder] = []; }
    }
    return { ok: true, tools: false, folders };
  }
}

async function comfyTool(env, path, payload) {
  const init = payload ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {};
  try { return await comfyJson(env, path, init); }
  catch (e) {
    if (e.data) return { ok: false, error: "tool", detail: e.data.error || e.message };
    if (/ComfyUI 404/.test(e.message)) return { ok: false, error: "tool", detail: "サーバーの部品が入っていないか、古いままです。「サーバー」タブのセットアップを1回実行してください" };
    throw e;
  }
}

// アップデート中に「使っていない」と見なして止めないように、使った時刻も更新する
async function comfyUpdate(env, path, payload) {
  const r = await comfyTool(env, path, payload);
  if (r.ok) { const st = await getState(env); st.lastActive = Date.now(); await putState(env, st); }
  return r;
}
// ---------- 保存 ----------
async function getJob(env, key) {
  if (!/^\d{13}-[\w-]{8,64}$/.test(key || "")) return null;
  return env.ORDERS.get(P + "job:" + key, { type: "json" });
}
async function putJob(env, rec) {
  const meta = { label: rec.label, kind: rec.kind, aspect: rec.aspect, prompt: rec.prompt.slice(0, 120), status: rec.status, created: rec.created, preset: rec.preset,
    files: (rec.files || []).filter((f) => f.id).map((f) => ({ id: f.id, type: f.type })).slice(0, 4), ...(rec.cost != null ? { cost: rec.cost } : {}) };
  await env.ORDERS.put(P + "job:" + rec.key, JSON.stringify(rec), { metadata: meta });
}
export async function getState(env) {
  return (await env.ORDERS.get(P + "state", { type: "json" })) || {};
}
export async function putState(env, st) {
  await env.ORDERS.put(P + "state", JSON.stringify(st));
}

// ---------- 小物 ----------
export const idleMs = (env) => Math.max(10, Number(env.STUDIO_IDLE_MIN) || 30) * 60000;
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
const PROVISION = "curl -fsSL https://raw.githubusercontent.com/imonbin/cutpress-site/main/ops/comfy/provision.sh | bash";

function studioPage() {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="theme-color" content="#171819"><meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="STUDIO"><title>スタジオ｜CUTPRESS</title>
<style>
:root{--ink:#171819;--paper:#F5F3ED;--line:#D9D5CA;--mute:#55524B;--red:#B4472A;--ok:#2F6B3A;--nav:64px}
[hidden]{display:none!important}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:system-ui,-apple-system,"Hiragino Sans",sans-serif;-webkit-text-size-adjust:100%}
main{max-width:880px;margin:0 auto;padding:12px 14px calc(var(--nav) + 96px + env(safe-area-inset-bottom))}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;position:sticky;top:0;background:var(--paper);padding:8px 0 10px;z-index:5}
h1{font-size:20px;margin:0;letter-spacing:.06em}header a{color:var(--ink);font-size:13px}
.card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px;margin:0 0 14px}
h2{font-size:15px;margin:0 0 10px;letter-spacing:.04em}
.muted{color:var(--mute);font-size:13px;line-height:1.6;margin:6px 0}.err{color:#8a1c1c;font-size:13px;white-space:pre-wrap;margin:8px 0 0}.okmsg{color:var(--ok);font-size:13px;margin:8px 0 0}
.pill{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:#eae7df;font-size:12px;font-weight:600;border:0;color:var(--ink);min-height:0}
.pill::before{content:"";width:8px;height:8px;border-radius:50%;background:#999}
.pill.running::before{background:var(--ok)}.pill.starting::before,.pill.scheduling::before,.pill.stopping::before{background:#D9A400;animation:b 1s infinite}
.pill.offline::before{background:var(--red)}@keyframes b{50%{opacity:.2}}
.lamp{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:700;background:none;border:0;color:var(--ink);padding:0;min-height:0}
.lamp i{width:14px;height:14px;border-radius:50%;background:#B9B5AA;box-shadow:inset 0 0 0 2px rgba(0,0,0,.08)}
.lamp.running i{background:#2FBF4A;box-shadow:0 0 0 3px rgba(47,191,74,.2),0 0 10px #2FBF4A}
.lamp.starting i,.lamp.scheduling i,.lamp.stopping i{background:#F2B705;box-shadow:0 0 8px #F2B705;animation:b 1s infinite}
.lamp.offline i{background:var(--red);box-shadow:0 0 8px var(--red)}
.credit{font-size:13px;font-weight:700;background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 10px;min-height:0;color:var(--ink);line-height:1.1;text-align:center}
.credit small{display:block;font-size:10px;font-weight:500;color:var(--mute)}.credit.low{border-color:var(--red);color:var(--red)}
.pwr{min-height:36px;padding:0 14px;font-size:13px;border-radius:999px}.pwr.on{background:#2F6B3A;border-color:#2F6B3A}.pwr.off{background:var(--red);border-color:var(--red)}
.offer{display:grid;grid-template-columns:1fr auto;gap:4px 10px;align-items:center;border-top:1px solid #eee;padding:10px 0}
.offer b{font-size:15px}.offer .price{font-size:15px;font-weight:700;text-align:right}.offer .sub2{grid-column:1;font-size:12px;color:var(--mute)}
.offer button{grid-column:2;grid-row:2;min-height:36px;font-size:13px}
.inst{display:flex;justify-content:space-between;align-items:center;gap:8px;border-top:1px solid #eee;padding:10px 0;font-size:13px}.inst .row button{min-height:34px;font-size:12px;padding:0 10px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;margin:12px 0 0;font-size:14px}.grid2 b{display:block;font-size:12px;color:var(--mute);font-weight:500}
button{min-height:46px;padding:0 16px;border-radius:6px;border:1px solid var(--ink);background:var(--ink);color:#fff;font-size:15px;font-weight:600;font-family:inherit}
button.sub{background:#fff;color:var(--ink)}button.danger{background:var(--red);border-color:var(--red)}button:disabled{opacity:.4}
button.small{min-height:34px;font-size:13px;padding:0 12px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
textarea,select,input[type=text],input[type=number],input[type=url]{width:100%;font-size:16px;padding:10px 12px;border:1px solid #A8A397;border-radius:6px;background:#fff;color:var(--ink);font-family:inherit}
textarea{min-height:110px;resize:vertical}label{display:block;font-size:12px;color:var(--mute);margin:14px 0 5px;font-weight:600}
.seg{display:flex;border:1px solid #A8A397;border-radius:6px;overflow:hidden}.seg button{flex:1;min-height:42px;border:0;border-radius:0;border-right:1px solid #A8A397;background:#fff;color:var(--ink);font-weight:500;font-size:14px;padding:0 6px}
.seg button:last-child{border-right:0}.seg button.on{background:var(--ink);color:#fff}
.opts{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}@media(max-width:420px){.opts{grid-template-columns:1fr}}
.refs{display:flex;gap:8px;overflow-x:auto;padding:2px 0 6px;-webkit-overflow-scrolling:touch}
.ref{position:relative;flex:0 0 84px;height:84px;border-radius:6px;overflow:hidden;background:#E8E5DC;border:1px solid var(--line)}
.ref img,.ref video{width:100%;height:100%;object-fit:cover;display:block}
.ref .n{position:absolute;left:4px;top:4px;background:var(--ink);color:#fff;font-size:11px;border-radius:4px;padding:1px 5px}
.ref .x{all:unset;position:absolute;right:2px;top:2px;width:26px;height:26px;border-radius:50%;background:rgba(0,0,0,.65);color:#fff;text-align:center;line-height:26px;font-size:15px;cursor:pointer}
.ref .v{position:absolute;left:4px;bottom:4px;color:#fff;font-size:11px;text-shadow:0 0 3px #000}
.add{all:unset;flex:0 0 84px;height:84px;border-radius:6px;border:1.5px dashed #A8A397;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:12px;color:var(--mute);text-align:center;cursor:pointer;line-height:1.3}
.add b{font-size:22px;color:var(--ink);font-weight:400}
.lora{display:grid;grid-template-columns:1fr 92px 40px;gap:6px;align-items:center;margin:0 0 8px}
.lora input[type=range]{width:100%}.lora .x{min-height:40px;padding:0;background:#fff;color:var(--ink)}
.lora .val{grid-column:2;font-size:12px;color:var(--mute);text-align:center;margin-top:-6px}
.gobar{position:fixed;left:0;right:0;bottom:calc(var(--nav) + env(safe-area-inset-bottom));background:linear-gradient(transparent,var(--paper) 30%);padding:14px 14px 8px;z-index:6}
.gobar div{max-width:880px;margin:0 auto}.gobar button{width:100%;font-size:17px;min-height:52px}
nav{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid var(--line);display:flex;padding-bottom:env(safe-area-inset-bottom);z-index:7}
nav button{all:unset;flex:1;height:var(--nav);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:11px;color:var(--mute);cursor:pointer}
nav button i{font-style:normal;font-size:20px;line-height:1}nav button.on{color:var(--ink);font-weight:700}
.tab[hidden]{display:none}
.jobs{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;align-items:start}
.job{background:#fff;border:1px solid var(--line);border-radius:8px;overflow:hidden;display:flex;flex-direction:column}
.job .media{aspect-ratio:16/9;background:#E8E5DC;display:flex;align-items:center;justify-content:center;color:var(--mute);font-size:13px}
.job .media.tall{aspect-ratio:9/16}.job .media.square{aspect-ratio:1}
.job img,.job video{width:100%;height:100%;object-fit:cover;display:block}
.job .meta{padding:8px 10px;font-size:12px;line-height:1.5}.job .meta p{margin:0 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.job .acts{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:12px;margin-top:4px}.job .acts a,.job .acts button{all:unset;cursor:pointer;color:var(--ink);text-decoration:underline;text-underline-offset:3px;padding:4px 0}
.toggle{display:flex;align-items:center;gap:10px;font-size:14px;margin-top:12px;font-weight:400;color:var(--ink)}.toggle input{width:22px;height:22px}
details summary{cursor:pointer;font-size:14px;font-weight:600;padding:4px 0}
.warn{background:#FFF4E5;border-color:#E8C48A}
code,.mono{font-family:ui-monospace,Menlo,monospace;font-size:12px;word-break:break-all}
.cmd{background:#171819;color:#F5F3ED;border-radius:6px;padding:10px;margin:8px 0}
dialog{border:0;border-radius:12px;padding:0;width:min(560px,94vw);max-height:84vh}dialog::backdrop{background:rgba(0,0,0,.45)}
.dlg-h{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid var(--line);position:sticky;top:0;background:#fff}
.pickgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:10px;overflow:auto;max-height:70vh}
.pickgrid button{all:unset;position:relative;aspect-ratio:1;background:#E8E5DC;border-radius:6px;overflow:hidden;cursor:pointer}
.pickgrid img,.pickgrid video{width:100%;height:100%;object-fit:cover}.pickgrid .tag{position:absolute;left:4px;bottom:4px;font-size:10px;background:rgba(0,0,0,.6);color:#fff;border-radius:3px;padding:1px 4px}
.pickgrid button.sel{outline:3px solid var(--ink);outline-offset:-3px}
.bar{height:6px;background:#eee;border-radius:3px;overflow:hidden;margin:6px 0}.bar i{display:block;height:100%;background:var(--ink)}
.flist{list-style:none;margin:6px 0 0;padding:0}.flist li{display:flex;justify-content:space-between;gap:8px;align-items:center;border-top:1px solid #eee;padding:7px 0;font-size:13px}
.dItem{all:unset;display:flex;flex-direction:column;gap:4px;background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px;margin:0 0 10px;cursor:pointer;width:calc(100% - 30px)}
.cut{background:#fff;border:1px solid var(--line);border-radius:8px;padding:12px;margin:0 0 12px}.cut-h{display:flex;gap:10px;align-items:center}.cut-h input{flex:1}
.cut textarea{min-height:70px;margin-top:6px}.cut .acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.cut .acts button{min-height:38px;font-size:13px;padding:0 12px;background:#fff;color:var(--ink)}
.cut .acts button[data-cgo]{background:var(--ink);color:#fff}
.takes{display:flex;gap:6px;overflow-x:auto;padding:8px 0 2px}.take{all:unset;position:relative;flex:0 0 72px;height:72px;border-radius:6px;overflow:hidden;background:#E8E5DC;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--mute);text-align:center}
.take img,.take video{width:100%;height:100%;object-fit:cover}.take.pick{outline:3px solid #D9A400;outline-offset:-3px}.take .star{position:absolute;right:3px;top:1px;color:#D9A400;font-size:16px;text-shadow:0 0 3px #000}
.banner{background:#171819;color:#F5F3ED;border-radius:8px;padding:10px 12px;margin:0 0 12px;font-size:13px}.banner .row{margin-top:8px}.banner button{min-height:36px;font-size:13px}
#play video,#play img{width:100%;max-height:72vh;display:block;background:#000;object-fit:contain}
.flist li span{word-break:break-all}
.guide{padding:12px 14px}.guide h2{display:flex;justify-content:space-between;align-items:center}
.step{display:grid;grid-template-columns:30px 1fr;gap:4px 10px;padding:10px 0;border-top:1px solid #eee;align-items:start}
.step:first-of-type{border-top:0}.step .no{width:26px;height:26px;border-radius:50%;background:#E8E5DC;color:var(--mute);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700}
.step.done .no{background:#2F6B3A;color:#fff}.step.now .no{background:var(--ink);color:#fff}.step.now{background:#FFF8E6;margin:0 -14px;padding:10px 14px}
.step b{font-size:14px}.step p{margin:2px 0 0;font-size:12px;color:var(--mute);line-height:1.6}.step .row{margin-top:8px}.step button{min-height:36px;font-size:13px}.flist button{all:unset;color:var(--red);font-size:12px;text-decoration:underline;cursor:pointer;flex:0 0 auto}
</style></head><body><main>
<header><h1>STUDIO</h1><div class="row"><button id="pill" class="lamp" type="button"><i></i><span>確認中…</span></button><button id="credit" class="credit" type="button" hidden></button><button id="pwr" class="pwr" type="button" hidden></button><a href="/admin">注文</a></div></header>

<div id="setup" class="card warn" hidden></div>

<!-- つくる -->
<section class="tab" id="t-make">
  <div class="card guide" data-guide>
    <h2><span>使い方の流れ</span><button class="sub small" data-gtoggle type="button">たたむ</button></h2>
    <div data-gbody></div>
  </div>
  <div id="dBanner" class="banner" hidden></div>
  <div class="card">
    <label for="preset" style="margin-top:0">つくるもの</label>
    <select id="preset"></select>
    <p id="hint" class="muted"></p>

    <div id="refBox">
      <label>参照 <span id="refRule" style="font-weight:400"></span></label>
      <div class="refs" id="refs"></div>
      <input type="file" id="fileIn" accept="image/*,video/*" multiple hidden>
    </div>

    <div id="promptBox"><div class="row" style="justify-content:space-between;align-items:flex-end"><label for="prompt">プロンプト（日本語でOK）</label><button class="sub small" id="trBtn" type="button" style="margin-top:8px">英語にしてみる</button></div>
    <textarea id="prompt" placeholder="例：a young woman in a red coat walks through neon Tokyo at night, cinematic"></textarea></div>
    <label class="toggle" style="margin-top:8px"><input type="checkbox" id="autoTr" checked> 生成するとき、日本語を自動で英語にする（無料）</label>
    <p id="trOut" class="muted" hidden></p>
    <div id="negBox"><label for="neg">入れたくないもの（ネガティブ）</label><textarea id="neg" style="min-height:60px" placeholder="lowres, bad anatomy, watermark"></textarea></div>

    <div class="opts">
      <div id="aspWrap"><label>向き</label><div class="seg" id="aspect"><button data-v="wide" class="on">横</button><button data-v="tall">縦</button><button data-v="square">正方</button></div></div>
      <div id="secWrap"><label>長さ</label><div class="seg" id="sec"><button data-v="3">3秒</button><button data-v="5" class="on">5秒</button><button data-v="8">8秒</button><button data-v="10">10秒</button><button data-v="15">15秒</button></div></div>
    </div>

    <div id="gptBox" class="opts">
      <div><label>GPT のモデル</label><div class="seg" id="gptModel"><button data-v="flare" class="on">速い</button><button data-v="sunburst">編集に強い</button></div></div>
      <div><label>画質</label><div class="seg" id="quality"><button data-v="low">軽い</button><button data-v="medium" class="on">ふつう</button><button data-v="high">高い</button></div></div>
    </div>

    <div id="hailuoBox">
      <div class="opts">
        <div><label>Hailuo のモデル</label><div class="seg" id="hailuoModel"><button data-v="h3" class="on">H3（本番）</button><button data-v="lite">Lite（下書き）</button></div></div>
        <div><label>解像度</label><div class="seg" id="resolution"><button data-v="480P">480P</button><button data-v="768P" class="on">768P</button><button data-v="2K">2K</button></div></div>
      </div>
      <p id="hailuoCost" class="muted"></p>
    </div>

    <div id="veniceBox">
      <div class="opts">
        <div><label for="veniceSearch">モデル検索（名前の一部）</label><input id="veniceSearch" type="search" placeholder="例: chili / seedance / lustify"></div>
        <div><label for="veniceModel">Venice のモデル</label><select id="veniceModel"></select></div>
      </div>
      <label class="toggle" style="margin-top:8px"><input type="checkbox" id="veniceAdultOnly"> 成人向けのみ表示 <span id="veniceCount" class="muted"></span></label>
      <div class="opts">
        <div id="veniceDurWrap"><label for="veniceDuration">長さ</label><select id="veniceDuration"></select></div>
        <div id="veniceResWrap"><label for="veniceResolution">解像度</label><select id="veniceResolution"></select></div>
      </div>
      <p id="veniceInfo" class="muted"></p>
      <p id="veniceCost" class="muted"></p>
    </div>

    <div id="upBox" class="opts">
      <div><label>倍率</label><div class="seg" id="scale"><button data-v="2" class="on">2倍</button><button data-v="4">4倍</button></div></div>
      <div><label for="upModel">アップスケーラ</label><select id="upModel"></select></div>
    </div>
    <div id="ckptBox"><label for="ckpt">モデル（チェックポイント）</label><select id="ckpt"></select></div>
    <div id="loraBox"><label>LoRA</label><div id="loras"></div><button class="sub small" id="addLora" type="button">＋ LoRA を足す</button></div>

    <details id="adv" style="margin-top:14px"><summary>細かい設定</summary>
      <div class="opts">
        <div><label for="seed">シード（空ならランダム）</label><input id="seed" type="number" inputmode="numeric" min="0"></div>
        <div id="stepsBox"><label for="steps">ステップ数（空なら標準）</label><input id="steps" type="number" inputmode="numeric" min="1" max="80"></div>
        <div id="cfgBox"><label for="cfg">CFG（空なら 6）</label><input id="cfg" type="number" inputmode="decimal" min="1" max="20" step="0.5"></div>
        <div id="denoiseBox"><label for="denoise">参照からの変化の強さ <span id="denoiseV">0.60</span></label><input id="denoise" type="range" min="0.05" max="1" step="0.05" value="0.6" style="width:100%"></div>
      </div>
    </details>
  </div>
  <div class="card">
    <h2>一括キュー（ショットリスト）</h2>
    <p class="muted">1行＝1ショットで貼ると、上で選んだ「つくるもの」・向き・長さ・参照（キャラシート）で、上から順に1本ずつ生成します。JSON（文字列の配列、または {"prompt":"…","seconds":5} の配列）も貼れます。画面を開いている間に進みます。</p>
    <textarea id="batchList" placeholder="玄関で段ボールが開き、ハルが「おはようございます、悠真さん」と言う&#10;悠真が驚いて後ずさる&#10;..."></textarea>
    <p id="batchCost" class="muted"></p>
    <div class="row"><button id="batchGo" type="button">順番に全部生成</button><button id="batchRetry" class="sub" type="button" hidden>失敗したものだけ再試行</button></div>
    <p id="batchMsg" class="err"></p>
    <div id="batchShots"></div>
  </div>
  <div class="gobar"><div><button id="go">生成する</button><p id="gmsg" class="err"></p></div></div>
</section>

<!-- ドラマ -->
<section class="tab" id="t-drama" hidden>
  <div id="dList">
    <div class="row" style="justify-content:space-between;margin:4px 0 12px"><h2 style="margin:0">ドラマ（作品）</h2><button class="small" id="dNew">＋ 新しい作品</button></div>
    <p class="muted">作品の中にカットを並べて、カットごとに生成します。良いテイクに★を付けて、通しで見られます。</p>
    <div id="dItems"></div>
  </div>
  <div id="dView" hidden>
    <div class="row" style="justify-content:space-between;margin:4px 0 10px"><button class="sub small" id="dBack">← 作品一覧</button><span id="dCount" class="muted"></span></div>
    <div class="card">
      <label for="dTitle" style="margin-top:0">作品名</label><input id="dTitle" type="text" maxlength="80">
      <label for="dStyle">共通のスタイル（全カットのプロンプトの後ろに付きます）</label><textarea id="dStyle" style="min-height:60px" placeholder="例：cinematic, 35mm film, warm color grading, consistent lighting"></textarea>
      <label>キャスト・共通の参照（FLUX など複数参照できるひな形のカットに自動で付きます）</label><div class="refs" id="dCast"></div>
    </div>
    <div class="row" style="margin:0 0 12px"><button id="dAll">★がないカットを全部生成</button><button class="sub" id="dPlay">▶ 通しで見る</button></div>
    <div id="dCuts"></div>
    <div class="card">
      <button class="sub" id="dAdd" style="width:100%">＋ カットを足す（今の「つくる」の設定で）</button>
      <details style="margin-top:12px"><summary>台本からまとめて足す</summary>
        <p class="muted">1行＝1カットになります。設定は今の「つくる」と同じになり、プロンプトだけ各行に変わります。</p>
        <textarea id="dScript" placeholder="a woman waits at a rainy station platform at night&#10;close-up of her face as the train arrives&#10;..."></textarea>
        <button class="sub" id="dScriptGo" style="width:100%;margin-top:8px">カットにする</button></details>
      <button class="sub small" id="dDel" style="margin-top:14px;color:var(--red);border-color:var(--red)">この作品を削除</button>
    </div>
  </div>
</section>

<!-- できたもの -->
<section class="tab" id="t-list" hidden>
  <div class="row" style="justify-content:space-between;margin:4px 0 12px"><div class="seg" id="filter" style="flex:1;max-width:280px"><button data-v="all" class="on">すべて</button><button data-v="image">画像</button><button data-v="video">動画</button></div><button class="sub small" id="reload">更新</button></div>
  <div class="jobs" id="jobs"></div>
  <p class="muted" style="text-align:center">できたものは「削除」を押さない限り消えません。</p>
  <button class="sub" id="more" hidden style="width:100%">もっと見る</button>
</section>

<!-- モデル -->
<section class="tab" id="t-models" hidden>
  <div id="mNote" class="card warn" hidden></div>
  <div class="card">
    <h2>モデル・LoRA を入れる</h2>
    <p class="muted">Hugging Face や Civitai のファイルの URL を貼ります。ファイルはGPUサーバーに直接ダウンロードされます。</p>
    <label>おすすめセット（ボタン1つでまとめて入れる）</label>
    <div class="row" id="sets"></div>
    <p class="muted">Civitai の LoRA・モデルは、ページの「Download」ボタンを長押し →「リンクをコピー」で URL を取って、下に貼ります（成人向けなど一部はログインが必要なので、サーバーに CIVITAI_TOKEN を入れておきます）。</p>
    <label for="dlUrl">URL</label><input id="dlUrl" type="url" inputmode="url" autocapitalize="off" placeholder="https://huggingface.co/…/xxx.safetensors">
    <div class="opts">
      <div><label for="dlFolder">種類</label><select id="dlFolder"></select></div>
      <div><label for="dlName">ファイル名（空なら自動）</label><input id="dlName" type="text" autocapitalize="off" placeholder="my-lora.safetensors"></div>
    </div>
    <button id="dlGo" style="width:100%;margin-top:14px">サーバーに入れる</button>
    <p id="dlMsg" class="err"></p>
    <div id="dls"></div>
  </div>
  <div class="card">
    <h2>ComfyUI のアップデート</h2>
    <p id="cvNow" class="muted">サーバーにつながると、今の版を表示します。</p>
    <label class="toggle"><input type="checkbox" id="cvNodes"> 追加したノードも一緒に更新する</label>
    <div class="row" style="margin-top:12px"><button id="cvGo" type="button" disabled>アップデートする</button><button id="cvBack" class="sub" type="button" hidden>前の版に戻す</button></div>
    <p id="cvMsg" class="muted"></p>
    <p class="muted">公式の安定版に更新して再起動します（3〜10分）。起動しなかったときは、自動で元の版に戻します。サーバーを借り直すと、また借りたときの版になります。</p>
  </div>
  <div class="card">
    <h2>ノード（機能）を足す</h2>
    <p class="muted">アップスケール・コマ補間（なめらか化）・顔の固定など、ComfyUI のノードを GitHub の URL で入れます。入れたあとは「ComfyUI を再起動」を押してください（1〜2分）。</p>
    <label for="ndUrl">GitHub の URL</label><input id="ndUrl" type="url" inputmode="url" autocapitalize="off" placeholder="https://github.com/作者/ノード名">
    <div class="row" style="margin-top:12px"><button id="ndGo" class="sub">ノードを入れる</button><button id="rsGo" class="sub">ComfyUI を再起動</button></div>
    <p id="ndMsg" class="err"></p><div id="nodes" class="muted"></div>
  </div>
  <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">入っているもの</h2><button class="sub small" id="mReload">更新</button></div><p id="disk" class="muted"></p><div id="folders"></div></div>
</section>

<!-- サーバー -->
<section class="tab" id="t-server" hidden>
  <div class="card guide" data-guide>
    <h2><span>使い方の流れ</span><button class="sub small" data-gtoggle type="button">たたむ</button></h2>
    <div data-gbody></div>
  </div>
  <section class="card">
    <h2>GPUサーバー（Vast.ai）</h2>
    <div class="row" style="justify-content:space-between">
      <span id="pill2" class="pill">確認中…</span>
      <span class="row"><button id="on" class="sub" disabled>起動</button><button id="off" class="danger" disabled>停止</button></span>
    </div>
    <div class="grid2" id="facts"></div>
    <p id="vmsg" class="muted"></p>
    <label class="toggle"><input type="checkbox" id="auto"> <span id="autoLabel">使っていなければ自動で停止</span></label>
    <label>連続で動かす上限（自動停止をオフにしても効きます）</label><div class="seg" id="maxH"><button data-v="3">3時間</button><button data-v="6" class="on">6時間</button><button data-v="12">12時間</button><button data-v="24">24時間</button></div>
    <p id="capMsg" class="muted"></p>
    <div class="row"><button id="extend" class="sub small" type="button" hidden>まだ使う（今から数え直す）</button><a href="/admin/studio/stop" style="color:var(--red);font-size:14px;font-weight:600">緊急停止のページを開く</a></div>
    <p class="muted">緊急停止のページは、この画面が動かないときでも使えます。iPhone の共有ボタン →「ホーム画面に追加」で置いておけます。</p>
    <div id="others"></div>
  </section>
  <section class="card">
    <h2>GPUを探して借りる</h2>
    <p class="muted">今空いているGPUを一覧から選ぶだけで借りられます。借りたサーバーは自動でセットアップされます（10分ほど）。</p>
    <div id="rentWarn" class="muted" style="color:#8a5a00"></div>
    <label>VRAM（GPUのメモリ）</label><div class="seg" id="oVram"><button data-v="24">24GB</button><button data-v="32">32GB</button><button data-v="48" class="on">48GB</button><button data-v="80">80GB</button></div>
    <div class="opts">
      <div><label>地域</label><div class="seg" id="oRegion"><button data-v="asia" class="on">アジア</button><button data-v="us">米国</button><button data-v="eu">欧州</button><button data-v="any">どこでも</button></div></div>
      <div><label>1時間あたり</label><div class="seg" id="oPrice"><button data-v="0.5">〜$0.5</button><button data-v="1" class="on">〜$1</button><button data-v="2">〜$2</button><button data-v="4">〜$4</button></div></div>
    </div>
    <label>ディスク（モデルの置き場所）</label><div class="seg" id="oDisk"><button data-v="100">100GB</button><button data-v="150" class="on">150GB</button><button data-v="200">200GB</button><button data-v="300">300GB</button></div>
    <button id="oFind" style="width:100%;margin-top:14px">空いているGPUを探す</button>
    <p id="oMsg" class="err"></p><div id="offers"></div>
  </section>
  <section class="card">
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">借りているサーバー</h2><button class="sub small" id="iReload">更新</button></div>
    <p class="muted">「使う」で操作するサーバーを切り替えます（切り替える前のサーバーは、使わないまま30分ほどで自動停止します）。使わなくなったサーバーは「削除」してください（止めていてもディスク代がかかります）。</p>
    <div id="insts"></div>
  </section>
  <section class="card">
    <h2>サーバーのセットアップ</h2>
    <p class="muted">新しく借りたときや、サイトからモデルを入れる機能を足すときに、Vast のターミナルで1回だけ実行します。何度実行しても大丈夫です。</p>
    <div class="cmd mono" id="prov">${PROVISION}</div>
    <button class="sub small" id="copyProv" type="button">コピー</button>
  </section>
  <section class="card">
    <details><summary>自分のワークフローを追加する</summary>
    <p class="muted">ComfyUI の「Export (API)」で書き出した JSON を貼ります。値のところを次の目印に書き換えます。<br>
    <code>{{PROMPT}}</code> プロンプト ／ <code>{{SEED}}</code> シード ／ <code>{{NEGATIVE}}</code> ネガティブ<br>
    <code>{{IMAGE1}}</code>〜<code>{{IMAGE9}}</code> 参照画像（LoadImage の image） ／ <code>{{VIDEO1}}</code>〜 参照動画<br>
    <code>{{WIDTH}}</code> <code>{{HEIGHT}}</code> 大きさ ／ <code>{{FRAMES}}</code> コマ数（24fps）<br>10Eros など、自分で組んだワークフローもこれで使えます。</p>
    <label for="wfName">名前</label><input id="wfName" type="text" maxlength="60" placeholder="例：10Eros 画像→動画">
    <label>種類</label><div class="seg" id="wfKind"><button data-v="image" class="on">画像</button><button data-v="video">動画</button></div>
    <label for="wfJson">JSON</label><textarea id="wfJson" style="min-height:160px;font-family:ui-monospace,monospace;font-size:13px"></textarea>
    <div class="row" style="margin-top:12px"><button id="wfSave" class="sub">保存</button><button id="wfDel" class="sub" hidden>選んでいるひな形を消す</button></div>
    <p id="wfMsg" class="err"></p></details>
  </section>
</section>
</main>

<nav id="nav"><button data-t="make" class="on"><i>✦</i>つくる</button><button data-t="drama"><i>🎬</i>ドラマ</button><button data-t="list"><i>▦</i>できたもの</button><button data-t="models"><i>◫</i>モデル</button><button data-t="server"><i>⏻</i>サーバー</button></nav>

<dialog id="play"><div class="dlg-h"><b id="playN"></b><button class="small" id="playClose" type="button">閉じる</button></div><video id="pv" playsinline controls></video><img id="pi" alt="" hidden></dialog>
<dialog id="pick"><div class="dlg-h"><b>参照にするものを選ぶ</b><button class="small" id="pickDone" type="button">決定</button></div><div class="pickgrid" id="pickGrid"></div></dialog>

<script>
const $=s=>document.querySelector(s), API="/admin/studio/api", FILE="/admin/studio/file/";
const STATE={running:"稼働中",starting:"起動中…",scheduling:"GPUの空き待ち",stopping:"停止中…",stopped:"停止",offline:"オフライン"};
const JOBST={queued:"順番待ち",running:"生成中…",done:"完了",error:"エラー",cancelled:"取り消し"};
const FOLDERS={loras:"LoRA",checkpoints:"チェックポイント（SD・SDXL など）",diffusion_models:"拡散モデル（FLUX・LTX・10Eros など）",text_encoders:"テキストエンコーダ",vae:"VAE",latent_upscale_models:"潜在アップスケーラ（LTX）",upscale_models:"アップスケーラ",clip_vision:"CLIP Vision",controlnet:"ControlNet",embeddings:"Embeddings"};
let presets=[], cur={}, polling=new Set(), last=null, refs=[], loras=[], modelCache=null, jobList=[], gptReady=false, hailuoReady=false, veniceReady=false, veniceList=[], veniceQuoteVal=null, veniceQuoteTimer=null, dlTimer=null, dlRunning=0;

async function api(p,opt={}){let r;try{r=await fetch(API+p,{credentials:"same-origin",headers:{"Content-Type":"application/json"},...opt})}catch(e){return{ok:false,detail:"通信できませんでした"}}
  if(r.status===401){location.href="/admin";throw new Error("login")}return r.json().catch(()=>({ok:false,detail:"応答が読めません（"+r.status+"）"}))}
function seg(id){const el=$(id);el.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;el.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));el.dispatchEvent(new Event("change"))});
  const get=()=>el.querySelector(".on").dataset.v;get.set=v=>{const b=el.querySelector('[data-v="'+v+'"]');if(b)el.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b))};return get}
const scale=seg("#scale"), aspect=seg("#aspect"), sec=seg("#sec"), wfKind=seg("#wfKind"), gptModel=seg("#gptModel"), quality=seg("#quality"), filter=seg("#filter"), maxH=seg("#maxH"), hailuoModel=seg("#hailuoModel"), resolution=seg("#resolution");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const t=ms=>new Date(ms).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
const gb=n=>n==null?"":(n/1e9>=1?(n/1e9).toFixed(1)+"GB":Math.max(1,Math.round(n/1e6))+"MB");
const has=o=>(cur.opts||[]).includes(o);

// ---- タブ ----
function tab(name){document.querySelectorAll(".tab").forEach(s=>s.hidden=s.id!=="t-"+name);
  $("#nav").querySelectorAll("button").forEach(b=>b.classList.toggle("on",b.dataset.t===name));
  if(name==="list")loadJobs();if(name==="drama")loadDramas();if(name==="models")loadModels(true);if(name==="server"){refresh(true);loadInsts()}scrollTo(0,0)}
$("#nav").onclick=e=>{const b=e.target.closest("button");if(b)tab(b.dataset.t)};
$("#pill").onclick=()=>tab("server");$("#credit").onclick=()=>tab("server");

// ---- サーバー ----
async function refresh(credit){
  const s=await api("/status"+(credit?"?credit":""));if(s.ok===false&&!s.configured)return;last=s;
  const miss=[];if(!s.configured?.vast)miss.push("VAST_API_KEY");if(!s.configured?.comfy)miss.push("COMFY_URL");
  $("#setup").hidden=!miss.length;$("#setup").innerHTML=miss.length?"<b>設定がまだです：</b>"+miss.join("、")+" を Cloudflare の「変数とシークレット」に登録してください。":"";
  const v=s.vast, st=v?v.state:(s.vastError?"offline":"stopped");
  const label=v?STATE[st]||st:(s.vastError?"Vastに接続できません":"インスタンスなし");
  $("#pill").className="lamp "+st;$("#pill").querySelector("span").textContent=label;$("#pill2").className="pill "+st;$("#pill2").textContent=label;
  const pw=$("#pwr");pw.hidden=!v;if(v){const canStop=["running","starting","scheduling"].includes(st);pw.dataset.a=canStop?"stop":"start";pw.textContent=canStop?"停止":"起動";pw.className="pwr "+(canStop?"off":"on");pw.disabled=st==="stopping"}
  $("#on").disabled=!v||!["stopped","offline"].includes(st);$("#off").disabled=!v||!["running","starting","scheduling"].includes(st);
  const f=[];if(v){f.push(["GPU",esc(v.gpu||"—")+(v.vram?" / "+v.vram+"GB":"")]);f.push(["料金",v.dph!=null?"$"+v.dph.toFixed(3)+"/時":"—"]);}
  if(s.credit!=null)window._credit=s.credit;
  if(window._credit!=null){const c=Number(window._credit),dph=v&&["running","starting","scheduling"].includes(st)?v.dph:null,hrs=dph?c/dph:null;
    const left=hrs!=null?(hrs>=1?"あと約"+Math.floor(hrs)+"時間":"あと約"+Math.max(0,Math.round(hrs*60))+"分"):"";
    f.push(["Vastの残高","$"+c.toFixed(2)+(left?"（今の料金で"+left+"）":"")]);
    const cb=$("#credit");cb.hidden=false;cb.className="credit"+(c<2?" low":"");cb.innerHTML="残高 $"+c.toFixed(2)+(left?"<small>"+left+"</small>":"");}
  if(s.comfy)f.push(["ComfyUI",s.comfy.ok?("接続OK"+(s.comfy.running+s.comfy.pending?"（処理中 "+(s.comfy.running+s.comfy.pending)+"件）":"")):"準備中 / 接続できません"]);
  f.push(["料金","Vast のサーバー代だけ（有料 API はオフ）"]);
  $("#facts").innerHTML=f.map(([a,b])=>"<div><b>"+a+"</b>"+b+"</div>").join("");
  let m="";if(st==="scheduling")m="前回のGPUが他の人に使われていて待っています。長く続くなら、Vastで同じ条件のインスタンスを借り直してください。";
  if(st==="scheduling")m="借りていたGPUが他の人に使われていて待っています。長く続くときは、下の「GPUを探して借りる」で別のGPUを借りてください。";
  if(s.vastError)m=s.vastError;if(v&&v.msg&&st!=="running")m+=(m?" / ":"")+v.msg;
  $("#rentWarn").innerHTML=s.configured&&!s.configured.tunnelToken?"⚠ Cloudflare のシークレットに <b>CF_TUNNEL_TOKEN</b>（と HF_TOKEN）を入れておくと、借りたサーバーが自動で comfy.cutpress.net につながります。無いと借りたあとにターミナルでセットアップが必要です。":"";
  $("#vmsg").textContent=m;$("#auto").checked=s.autoStop;
  let al="使っていなければ "+s.idleMin+" 分で自動停止";
  if(s.autoStop&&st==="running"&&s.lastActive){const left=Math.max(0,Math.round((s.lastActive+s.idleMin*60000-Date.now())/60000));al+="（あと約"+left+"分）"}
  renderSafety(s,st);
  $("#autoLabel").textContent=al;gptReady=!!s.configured?.openai;hailuoReady=!!s.configured?.minimax;veniceReady=!!s.configured?.venice;updateGo();renderGuide();
}
function renderSafety(s,st){const y=s.safety;if(!y)return;maxH.set(String(y.maxHours));
  const m=[];if(y.stopping&&st==="running")m.push("停止を頼みました（"+y.stopping.tries+"回目）。止まるまで10分ごとに頼み直します。"+(y.stopping.error?"Vast の返事："+y.stopping.error:""));
  else if(st==="running"&&y.capAt){const left=Math.round((y.capAt-Date.now())/60000);m.push(left>0?"上限まであと約"+(left>=60?Math.floor(left/60)+"時間"+(left%60)+"分":left+"分"):"上限を過ぎました。生成が終わりしだい止めます");
    if(y.runningSince&&s.vast&&s.vast.dph!=null){const h=(Date.now()-y.runningSince)/3600000;m.push("今回の稼働 "+(h>=1?Math.floor(h)+"時間"+Math.round(h%1*60)+"分":Math.round(h*60)+"分")+"・約 $"+(h*s.vast.dph).toFixed(2))}}
  if(st!=="running"&&y.lastStop)m.push("前回の停止："+t(y.lastStop.at)+"（"+y.lastStop.why+"）");
  $("#capMsg").textContent=m.join(" ／ ");$("#extend").hidden=st!=="running"||!!y.stopping;
  $("#others").innerHTML=(y.others||[]).length?'<div class="card warn" style="margin:12px 0 0"><b>ほかにも動いているサーバーがあります</b>'+y.others.map(o=>'<p class="muted">#'+o.id+" "+esc(o.gpu)+(o.dph!=null?" · $"+o.dph.toFixed(3)+"/時":"")+(/cutpress/i.test(o.label)?"（使わないまま30分ほどで自動停止します）":"（スタジオ以外のものとみなして、自動では止めません）")+"</p>").join("")+'<a href="/admin/studio/stop" style="color:var(--red);font-weight:600;font-size:14px">緊急停止のページで止める</a></div>':""}
$("#maxH").addEventListener("change",async()=>{await api("/settings",{method:"POST",body:JSON.stringify({maxHours:+maxH()})});refresh()});
$("#extend").onclick=async()=>{await api("/settings",{method:"POST",body:JSON.stringify({extend:true})});refresh()};
function comfyOk(){return !!(last&&last.comfy&&last.comfy.ok)}
function hailuoCost(secN){const m=(cur.hailuoModels||{})[hailuoModel()];if(!m)return null;
  const res=m.rates[resolution()]?resolution():Object.keys(m.rates)[0];
  const dur=Math.min(15,Math.max(4,secN||+sec()));return{res,dur,cost:Math.round(m.rates[res]*dur*10000)/10000}}
function veniceModel(){return veniceList.find(m=>m.id===$("#veniceModel").value)||null}
function curRefs(){if(cur.engine==="venice"){const m=veniceModel();if(m)return{image:m.image||0,video:m.video||0,min:(m.minImage||0)+(m.minVideo||0)+(m.minRef||0),minImage:m.minImage||0,minVideo:m.minVideo||0,minRef:m.minRef||0,mode:m.mode,name:m.name}}return cur.refs||{image:0,video:0}}
function refProblem(){const lim=curRefs();const ni=refs.filter(r=>(r.type||"").startsWith("image/")).length,nv=refs.filter(r=>(r.type||"").startsWith("video/")).length;
  if(cur.engine==="venice"){const m=veniceModel();if(!m)return"Venice のモデルを選んでください";
    if(ni>lim.image)return"このモデルの参照画像は"+lim.image+"枚までです（今 "+ni+"枚）。減らしてください";
    if(nv>lim.video)return lim.video?"このモデルの参照動画は"+lim.video+"本までです（今 "+nv+"本）。減らしてください":"このモデルは参照動画を使えません。動画の参照を外してください";
    if(m.mode==="flf"&&ni<2)return"このモデルは最初と最後のコマの画像が2枚必要です（1枚目＝最初、2枚目＝最後）。参照画像を2枚入れてください";
    if(m.mode==="i2v"&&ni<1)return"このモデルは最初のコマになる参照画像が1枚必要です。参照画像を入れてください";
    if(m.mode==="motion"&&ni<1)return"このモデルは人物の参照画像が1枚必要です。参照画像を入れてください";
    if(m.mode==="motion"&&nv<1)return"このモデルは動きの元になる参照動画が1本必要です。参照動画を入れてください";
    if(m.mode==="v2v"&&nv<1)return"このモデルは元の動画が1本必要です。参照に動画を入れてください";
    if(m.mode==="r2v"&&lim.minRef&&ni+nv<lim.minRef)return"このモデルは参照画像か参照動画が1つ以上必要です。参照を入れてください";
    if(m.mode==="edit"&&ni<1)return"このモデルは編集元の参照画像が1枚以上必要です。参照画像を入れてください";
    if(ni<lim.minImage)return"このモデル（"+m.name+"）は参照画像が"+lim.minImage+"枚以上必要です。「写真・動画」から参照画像を入れてください";
    if(nv<lim.minVideo)return"このモデル（"+m.name+"）は元の動画が"+lim.minVideo+"本以上必要です。参照に動画を入れてください";
    return""}
  if(lim.min&&refs.length<lim.min)return"このモデルは参照が"+lim.min+"つ以上必要です（上の説明を見てください）";return""}
async function loadVeniceModels(){if(veniceList.length||!veniceReady)return;const r=await api("/venice/models");
  if(!r.ok){$("#veniceInfo").textContent=r.detail||"モデル一覧が取れませんでした";return}
  veniceList=r.models||[];renderVeniceModels()}
function renderVeniceModels(){const wantVideo=cur.id==="venice";const q=($("#veniceSearch").value||"").toLowerCase();
  const adultOnly=$("#veniceAdultOnly").checked;
  const groups={};let total=0,adult=0,shown=0;
  for(const m of veniceList){if(wantVideo!==(m.type==="video"))continue;total++;if(m.uncensored)adult++;
    if(adultOnly&&!m.uncensored)continue;
    if(q&&!(m.name+" "+m.id).toLowerCase().includes(q))continue;shown++;(groups[m.label]=groups[m.label]||[]).push(m)}
  $("#veniceCount").textContent="（表示 "+shown+"件 / 全"+total+"件・成人向け "+adult+"件）";
  const keep=localStore(wantVideo?"veniceModelV":"veniceModelI")||"";
  const curSel=$("#veniceModel").value||"";
  $("#veniceModel").innerHTML=shown?Object.entries(groups).map(([g,ms])=>'<optgroup label="'+esc(g)+'（'+ms.length+'）">'+
    ms.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+(m.uncensored?"【成人向け対応】":"")+"（参照 画像"+(m.image||0)+"枚"+(m.video?"・動画"+m.video+"本":"")+"）</option>").join("")+"</optgroup>").join("")
    :'<option value="">該当するモデルがありません</option>';
  const sel=$("#veniceModel");const def=wantVideo?"minimax-h3-chili-reference-to-video":"lustify-v8";
  const has=(v)=>!!v&&[...sel.options].some(o=>o.value===v);
  sel.value=has(curSel)?curSel:(has(keep)?keep:(has(def)?def:(sel.options[0]||{}).value||""));
  // 絞り込みで選択中モデルが消えたときは先頭候補に切り替えるが、保存済みの選択は上書きしない（絞り込みを外すと戻る）
  onVeniceModel(!!keep&&sel.value!==keep&&veniceList.some(m=>m.id===keep&&wantVideo===(m.type==="video")))}
function onVeniceModel(keepStored){const m=veniceModel();const wantVideo=cur.id==="venice";
  if(m&&!keepStored)localStore(wantVideo?"veniceModelV":"veniceModelI",m.id);
  const durs=(m&&m.durations)||[];$("#veniceDurWrap").hidden=!durs.length||durs[0]==="Auto";
  $("#veniceDuration").innerHTML=durs.filter(d=>d!=="Auto").map(d=>'<option value="'+esc(d)+'">'+esc(d.replace("s","秒"))+"</option>").join("");
  if(durs.includes("5s"))$("#veniceDuration").value="5s";else if(durs.includes("10s"))$("#veniceDuration").value="10s";
  const ress=(m&&m.resolutions)||[];$("#veniceResWrap").hidden=!ress.length;
  $("#veniceResolution").innerHTML=ress.map(r=>'<option value="'+esc(r)+'">'+esc(r)+"</option>").join("");
  if(m){const parts=[m.label,m.uncensored?"成人向け対応（無検閲）":"成人向けは不可のことがあります",
    "参照: 画像"+(m.minImage?m.minImage+"〜":"最大")+(m.image||0)+"枚"+(m.video?"・動画"+(m.minVideo?m.minVideo+"〜":"最大")+m.video+"本":""),
    durs.length?"長さ "+(durs[0]==="Auto"?"元の動画に合わせる":durs[0].replace("s","秒")+"〜"+durs[durs.length-1].replace("s","秒")):"",
    ress.length?"解像度 "+ress.join(" / "):"",m.audio?"音付き":"",m.note||"",m.id];
    $("#veniceInfo").textContent=parts.filter(Boolean).join("　｜　")}
  else $("#veniceInfo").textContent="モデルを選んでください";
  const r=curRefs();
  $("#refRule").textContent="（"+[r.minImage?"画像 "+r.minImage+"枚以上必須（最大"+r.image+"枚）":r.image?"画像 "+r.image+"枚まで":"",r.minVideo?"動画 "+r.minVideo+"本以上必須（最大"+r.video+"本）":r.video?"動画 "+r.video+"本まで":"",r.minRef?"画像か動画が1つ以上必須":"",(!r.image&&!r.video)?"参照は使えません":""].filter(Boolean).join("・")+"）";
  renderRefs();veniceQuoteVal=null;updateGo();scheduleVeniceQuote()}
function scheduleVeniceQuote(){clearTimeout(veniceQuoteTimer);veniceQuoteTimer=setTimeout(async()=>{
  const m=veniceModel();if(!m||cur.engine!=="venice")return;
  const ratio={wide:"16:9",tall:"9:16",square:"1:1"}[aspect()];
  const r=await api("/venice/quote",{method:"POST",body:JSON.stringify({model:m.id,duration:$("#veniceDuration").value,resolution:$("#veniceResolution").value,aspect:ratio,refCount:refs.length})});
  if(r.ok&&veniceModel()&&veniceModel().id===m.id){veniceQuoteVal=r.quote;updateGo()}},300)}
$("#veniceSearch").addEventListener("input",renderVeniceModels);
$("#veniceAdultOnly").checked=localStore("veniceAdultOnly")==="1";
$("#veniceAdultOnly").addEventListener("change",e=>{localStore("veniceAdultOnly",e.target.checked?"1":"0");renderVeniceModels()});
$("#veniceModel").addEventListener("change",()=>onVeniceModel());
$("#veniceDuration").addEventListener("change",()=>{veniceQuoteVal=null;scheduleVeniceQuote()});
$("#veniceResolution").addEventListener("change",()=>{veniceQuoteVal=null;scheduleVeniceQuote()});
function updateGo(){const g=$("#go");
  if(cur.engine==="openai"){g.disabled=!gptReady;g.textContent=gptReady?"生成する":"OPENAI_API_KEY を登録してください";return}
  if(cur.engine==="minimax"){const c=hailuoCost();g.disabled=!hailuoReady;
    g.textContent=hailuoReady?("生成する（約 $"+(c?c.cost.toFixed(2):"—")+"）"):"MINIMAX_API_KEY を登録してください";
    $("#hailuoCost").textContent=c?("この設定で "+c.dur+"秒・"+c.res+" ＝ 約 $"+c.cost.toFixed(2)+"（生成できた分だけ課金）"):"";updateBatchCost();return}
  if(cur.engine==="venice"){const m=veniceModel();g.disabled=!veniceReady||!m;
    g.textContent=!veniceReady?"VENICE_API_KEY を登録してください":("生成する"+(veniceQuoteVal!=null?"（約 $"+veniceQuoteVal.toFixed(2)+"）":""));
    $("#veniceCost").textContent=m?("料金の目安: "+(veniceQuoteVal!=null?"約 $"+veniceQuoteVal.toFixed(2):"確認中…")+"（動画はキューに入った時点で課金。失敗時は返金されることがあります）"):"";updateBatchCost();return}
  const st=last&&last.vast?last.vast.state:"";g.disabled=!comfyOk();
  g.textContent=comfyOk()?"生成する":(st==="running"?"ComfyUIの準備を待っています…":"先にサーバーを起動してください（サーバータブ）")}
async function power(action){
  if(action==="stop"&&!confirm("GPUサーバーを停止しますか？（生成中のものは止まります）"))return;
  $("#on").disabled=$("#off").disabled=$("#pwr").disabled=true;const r=await api("/power",{method:"POST",body:JSON.stringify({action})});
  const m=r.ok?(action==="start"?"起動を頼みました。ComfyUIが使えるまで数分かかります。":"停止を頼みました。"):(r.detail||r.msg||"失敗しました");$("#vmsg").textContent=m;$("#gmsg").textContent=r.ok?"":m;
  setTimeout(()=>refresh(),2000)}
$("#on").onclick=()=>power("start");$("#off").onclick=()=>power("stop");$("#pwr").onclick=e=>power(e.currentTarget.dataset.a);
$("#auto").onchange=async e=>{await api("/settings",{method:"POST",body:JSON.stringify({autoStop:e.target.checked})});refresh()};
$("#copyProv").onclick=async()=>{try{await navigator.clipboard.writeText($("#prov").textContent);$("#copyProv").textContent="コピーしました"}catch(e){$("#copyProv").textContent="長押しでコピーしてください"}};

// ---- GPU を探して借りる ----
const oVram=seg("#oVram"),oRegion=seg("#oRegion"),oPrice=seg("#oPrice"),oDisk=seg("#oDisk");
let offerList=[];
$("#oFind").onclick=async()=>{const b=$("#oFind");b.disabled=true;b.textContent="探しています…";$("#oMsg").textContent="";
  const r=await api("/offers",{method:"POST",body:JSON.stringify({vram:+oVram(),region:oRegion(),maxPrice:+oPrice(),disk:+oDisk()})});b.disabled=false;b.textContent="空いているGPUを探す";
  if(!r.ok){$("#oMsg").textContent=r.detail||"探せませんでした";return}offerList=r.offers||[];
  if(!r.template)$("#oMsg").textContent="今のサーバーのテンプレートが分からないため、借りられない可能性があります";
  $("#offers").innerHTML=offerList.length?offerList.map(o=>'<div class="offer"><b>'+esc(o.gpu)+" · "+o.vram+'GB</b><span class="price">$'+(o.dph||0).toFixed(3)+'/時</span><span class="sub2">'+esc(o.where||"場所不明")+" · 信頼度 "+(o.rel!=null?Math.round(o.rel*100)+"%":"—")+" · 回線 "+o.net+"Mbps"+(o.ram?" · RAM "+o.ram+"GB":"")+'</span><button data-rent="'+o.id+'">これを借りる</button></div>').join(""):'<p class="muted">条件に合う空きがありません。地域を「どこでも」にするか、予算を上げてみてください。</p>'};
$("#offers").onclick=async e=>{const b=e.target.closest("[data-rent]");if(!b)return;const o=offerList.find(x=>String(x.id)===b.dataset.rent);
  const curId=last&&last.vast?last.vast.id:null;
  if(!confirm(o.gpu+"（"+o.vram+"GB・$"+(o.dph||0).toFixed(3)+"/時）を借りますか？"+String.fromCharCode(10)+"借りている間はずっと料金がかかります（使わないと自動停止・連続稼働にも上限あり）。"+(curId?String.fromCharCode(10)+"今のサーバー（#"+curId+"）は自動では消えません。あとで「借りているサーバー」から削除できます。":"")))return;
  b.disabled=true;b.textContent="借りています…";const r=await api("/rent",{method:"POST",body:JSON.stringify({offerId:o.id,disk:+oDisk()})});
  if(!r.ok){b.disabled=false;b.textContent="これを借りる";$("#oMsg").textContent=r.detail||"借りられませんでした";return}
  $("#offers").innerHTML="";$("#oMsg").className="okmsg";$("#oMsg").textContent="借りました（#"+r.id+"）。起動と自動セットアップに10分ほどかかります。ランプが緑になり、ComfyUIが「接続OK」になったら使えます。"+(r.tunnel?"":" ※CF_TUNNEL_TOKEN が無いので、ターミナルでセットアップを実行してください。");
  setTimeout(()=>{$("#oMsg").className="err"},20000);refresh(true);loadInsts()};
// 保存できていないものがあるときは、もう一度だけ確かめてから消す
async function destroy(id){const send=force=>api("/instance/destroy",{method:"POST",body:JSON.stringify({id,force})});
  const r=await send(false);if(r.ok||r.error!=="unsaved")return r;
  return confirm(r.detail+"。"+String.fromCharCode(10)+"それでも削除しますか？（待てるなら「キャンセル」を押して、完了してから削除してください）")?send(true):{ok:false,detail:"削除をやめました"}}
async function loadInsts(){const r=await api("/instances");if(!r.ok){$("#insts").innerHTML='<p class="muted">'+esc(r.detail||"読めませんでした")+"</p>";return}
  $("#insts").innerHTML=(r.instances||[]).map(i=>'<div class="inst"><div><span class="lamp '+i.state+'"><i></i><span>'+esc(STATE[i.state]||i.state)+"</span></span><br>#"+i.id+" "+esc(i.gpu)+(i.vram?" "+i.vram+"GB":"")+" · "+(i.dph!=null?"$"+i.dph.toFixed(3)+"/時":"")+(i.where?" · "+esc(i.where):"")+(i.id===r.current?" <b>（使用中）</b>":"")+
    '</div><div class="row">'+(i.id===r.current?"":'<button class="sub" data-use="'+i.id+'">使う</button>')+'<button class="danger" data-destroy="'+i.id+'">削除</button></div></div>').join("")||'<p class="muted">借りているサーバーはありません。上で探して借りてください。</p>'}
$("#iReload").onclick=loadInsts;
$("#insts").onclick=async e=>{const u=e.target.closest("[data-use]"),d=e.target.closest("[data-destroy]");
  if(u){await api("/instance/select",{method:"POST",body:JSON.stringify({id:+u.dataset.use})});refresh(true);loadInsts()}
  if(d&&confirm("サーバー #"+d.dataset.destroy+" を削除しますか？"+String.fromCharCode(10)+"中に入れたモデルも消えます。元に戻せません（できたものはサイトに残ります）。")){
    const r=await destroy(+d.dataset.destroy);if(!r.ok)alert(r.detail||"削除できませんでした");refresh(true);loadInsts()}};

// ---- ひな形 ----
async function loadPresets(keep){const r=await api("/presets");presets=r.presets||[];gptReady=!!r.gpt;hailuoReady=!!r.hailuo;veniceReady=!!r.venice;
  const g=(e)=>presets.filter(p=>e(p)).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.label)+"</option>").join("");
  $("#preset").innerHTML='<optgroup label="画像">'+g(p=>p.builtin&&p.kind==="image")+'</optgroup><optgroup label="動画">'+g(p=>p.builtin&&p.kind==="video")+"</optgroup>"+
    (presets.some(p=>!p.builtin)?'<optgroup label="自作">'+g(p=>!p.builtin)+"</optgroup>":"");
  if(keep&&presets.some(p=>p.id===keep))$("#preset").value=keep;else{const saved=localStore("preset");if(saved&&presets.some(p=>p.id===saved))$("#preset").value=saved}
  onPreset()}
function localStore(k,v){try{if(v===undefined)return localStorage.getItem("cpstudio:"+k);localStorage.setItem("cpstudio:"+k,v)}catch(e){return null}}
function onPreset(){cur=presets.find(x=>x.id===$("#preset").value)||{};localStore("preset",cur.id||"");
  $("#hint").textContent=cur.hint||"";
  $("#refBox").hidden=!has("refs");$("#negBox").hidden=!has("negative");$("#secWrap").hidden=!has("seconds");
  $("#promptBox").hidden=!!cur.noPrompt;$("#aspWrap").hidden=!!cur.noPrompt;$("#upBox").hidden=!has("upscale");
  $("#gptBox").hidden=!has("gpt");$("#hailuoBox").hidden=!has("hailuo");$("#veniceBox").hidden=cur.engine!=="venice";$("#ckptBox").hidden=!has("ckpt");$("#loraBox").hidden=!has("loras");
  $("#stepsBox").hidden=!has("steps");$("#cfgBox").hidden=!has("cfg");
  const r=curRefs();
  $("#refRule").textContent=cur.id==="i2v"?"（1枚目＝最初のコマ・2枚目＝最後のコマ／任意）":("（"+[r.image?"画像 "+r.image+"枚まで":"",r.video?"動画 "+r.video+"本まで":""].filter(Boolean).join("・")+"）");
  $("#wfDel").hidden=!!cur.builtin;renderRefs();updateGo();
  if(cur.engine==="venice"){if(veniceList.length)renderVeniceModels();else loadVeniceModels()}
  if((has("ckpt")||has("loras"))&&!modelCache)loadModels(false)}
$("#preset").onchange=onPreset;

// ---- 参照 ----
function thumb(it){const src=FILE+it.id;return (it.type||"").startsWith("video/")?'<video src="'+src+'#t=0.1" muted playsinline preload="metadata"></video><span class="v">▶ 動画</span>':'<img src="'+src+'" alt="" loading="lazy">'}
function renderRefs(){const lim=curRefs();const total=(lim.image||0)+(lim.video||0);
  let h=refs.map((it,i)=>'<div class="ref">'+thumb(it)+'<span class="n">'+(i+1)+'</span><button class="x" data-rm="'+i+'" type="button">×</button></div>').join("");
  if(it_under(total))h+='<button class="add" id="addFile" type="button"><b>＋</b>写真・動画</button><button class="add" id="addLib" type="button"><b>▦</b>できたもの<br>から選ぶ</button>';
  $("#refs").innerHTML=h;$("#denoiseBox").hidden=!(has("denoise")&&refs.length)}
function it_under(total){return refs.length<Math.max(total,0)}
$("#refs").onclick=e=>{uploadCb=null;const rm=e.target.closest("[data-rm]");if(rm){refs.splice(+rm.dataset.rm,1);renderRefs();return}
  if(e.target.closest("#addFile"))$("#fileIn").click();if(e.target.closest("#addLib"))openPick()};
async function shrink(f){if(!f.type.startsWith("image/")||f.type==="image/gif")return f;
  try{const bm=await createImageBitmap(f);const s=Math.min(1,2048/Math.max(bm.width,bm.height));
    if(s===1&&f.size<8e6&&/jpeg|png|webp/.test(f.type))return f;
    const c=document.createElement("canvas");c.width=Math.round(bm.width*s);c.height=Math.round(bm.height*s);c.getContext("2d").drawImage(bm,0,0,c.width,c.height);
    return await new Promise(r=>c.toBlob(b=>r(b||f),"image/jpeg",0.9))}catch(e){return f}}
$("#fileIn").onchange=async e=>{const files=[...e.target.files];e.target.value="";$("#gmsg").textContent="";
  const cb=uploadCb;uploadCb=null;
  for(const f0 of files){const lim=curRefs();if(!cb&&refs.length>=(lim.image||0)+(lim.video||0))break;
    $("#gmsg").textContent="送信中… "+f0.name;const f=await shrink(f0);
    if(f.size>24*1024*1024){$("#gmsg").textContent="24MB までです（動画は短くしてください）";continue}
    let r;try{r=await (await fetch(API+"/upload",{method:"POST",credentials:"same-origin",headers:{"Content-Type":f.type||f0.type,"X-Name":encodeURIComponent(f0.name||"upload")},body:f})).json()}catch(x){r={ok:false,detail:"送信できませんでした"}}
    if(!r.ok){$("#gmsg").textContent=r.detail||"送信できませんでした";continue}
    if(cb){cb({id:r.item.id,type:r.item.type});$("#gmsg").textContent="";continue}
    refs.push({id:r.item.id,type:r.item.type});renderRefs();$("#gmsg").textContent=""}};
let picked=[];
let pickCb=null, uploadCb=null;
async function openPick(cb){pickCb=cb||null;picked=[];$("#pickGrid").innerHTML='<p class="muted" style="grid-column:1/-1">読み込み中…</p>';$("#pick").showModal();
  const r=await api("/library");const items=(r.items||[]).filter(x=>x.id&&!refs.some(y=>y.id===x.id));
  $("#pickGrid").innerHTML=items.length?items.map(it=>'<button type="button" data-id="'+esc(it.id)+'" data-type="'+esc(it.type)+'">'+thumb(it)+'<span class="tag">'+(it.source==="upload"?"アップ":"生成")+"</span></button>").join(""):'<p class="muted" style="grid-column:1/-1">まだありません。</p>'}
$("#pickGrid").onclick=e=>{const b=e.target.closest("button[data-id]");if(!b)return;const i=picked.findIndex(x=>x.id===b.dataset.id);
  if(i>=0){picked.splice(i,1);b.classList.remove("sel")}else{picked.push({id:b.dataset.id,type:b.dataset.type});b.classList.add("sel")}};
$("#pickDone").onclick=()=>{if(pickCb){pickCb(picked);pickCb=null;$("#pick").close();return}const lim=curRefs();for(const p of picked){if(refs.length>=(lim.image||0)+(lim.video||0))break;refs.push(p)}$("#pick").close();renderRefs()};
$("#pick").addEventListener("click",e=>{if(e.target===$("#pick"))$("#pick").close()});

// ---- モデル・LoRA の選択 ----
function opts(list,sel){return list.map(x=>'<option'+(x.name===sel?" selected":"")+">"+esc(x.name)+"</option>").join("")}
function fillModelPickers(){const f=(modelCache&&modelCache.folders)||{};const up=f.upscale_models||[];const upPrev=$("#upModel").value||localStore("upModel");
  $("#upModel").innerHTML=up.length?opts(up,upPrev):'<option value="RealESRGAN_x4plus.pth">RealESRGAN x4plus（セットアップで入ります）</option>';const ck=f.checkpoints||[];const prev=$("#ckpt").value||localStore("ckpt");
  $("#ckpt").innerHTML=ck.length?opts(ck,prev):'<option value="">（まだありません。「モデル」タブから入れてください）</option>';renderLoras()}
function renderLoras(){const all=((modelCache&&modelCache.folders)||{}).loras||[];
  $("#loras").innerHTML=loras.map((l,i)=>'<div class="lora"><select data-li="'+i+'">'+(all.length?opts(all,l.name):"<option>"+esc(l.name||"（LoRA がありません）")+"</option>")+'</select><input type="range" min="0" max="2" step="0.05" value="'+l.strength+'" data-ls="'+i+'"><button class="x" data-lx="'+i+'" type="button">×</button><span class="val">強さ '+Number(l.strength).toFixed(2)+"</span></div>").join("")}
$("#addLora").onclick=()=>{const all=((modelCache&&modelCache.folders)||{}).loras||[];if(!all.length&&modelCache){$("#gmsg").textContent="LoRA がまだありません。「モデル」タブから入れてください";return}
  loras.push({name:all[0]?all[0].name:"",strength:1});renderLoras()};
$("#loras").addEventListener("input",e=>{const s=e.target.dataset.ls;if(s!=null){loras[+s].strength=+e.target.value;e.target.parentNode.querySelector(".val").textContent="強さ "+Number(e.target.value).toFixed(2)}});
$("#loras").addEventListener("change",e=>{const i=e.target.dataset.li;if(i!=null)loras[+i].name=e.target.value});
$("#loras").addEventListener("click",e=>{const x=e.target.closest("[data-lx]");if(x){loras.splice(+x.dataset.lx,1);renderLoras()}});
$("#ckpt").onchange=e=>localStore("ckpt",e.target.value);$("#upModel").onchange=e=>localStore("upModel",e.target.value);
$("#denoise").oninput=e=>$("#denoiseV").textContent=Number(e.target.value).toFixed(2);

// ---- 使い方の流れ（今どこにいるかを表示して、次にやることを1つずつ案内） ----
function guideSteps(){
  const v=last&&last.vast, st=v?v.state:"", ok=comfyOk(), f=(modelCache&&modelCache.folders)||{};
  const has=(folder,re)=>(f[folder]||[]).some(x=>re.test(x.name));
  const wan=has("diffusion_models",/wan2\.2_i2v/i), ltx=has("diffusion_models",/ltx-2\.5/i), h3=has("diffusion_models",/minimax_h3/i), sd=(f.checkpoints||[]).length>0;
  const anyModel=wan||ltx||h3||sd;
  const steps=[
    {t:"GPUを借りる",d:"「サーバー」タブの「空いているGPUを探す」から。画像だけなら24GB、動画（Wan・LTX）なら48GB。",done:!!v,btn:!v?["GPUを探す","rent"]:null},
    {t:"起動とセットアップを待つ（10分ほど）",d:"ランプが緑になり、ComfyUIが「接続OK」になれば完了。ターミナル作業はいりません。"+(st==="scheduling"?" ※GPUの空き待ちが長いときは、削除して別のGPUを借りてください。":""),done:!!v&&ok,
      btn:v&&["stopped","offline"].includes(st)?["起動する","start"]:null},
    {t:"モデルを入れる（借りるたびに1回）",d:"FLUX（画像）は自動で入っています。動画は「モデル」タブのセットのボタンで（Wan 約35GB・H3 約39GB・LTX 約71GB）。Civitai の LoRA・モデルも URL を貼るだけ。"+
      (ok?" いま入っているもの：FLUX"+[wan?"Wan 2.2":"",ltx?"LTX-2.5":"",h3?"MiniMax H3":"",sd?"SDチェックポイント":""].filter(Boolean).map(x=>"・"+x).join(""):""),
      done:ok&&anyModel,btn:ok?["モデルタブへ","models"]:null},
    {t:"つくる",d:"日本語のプロンプトのままでOK（自動で英語に）。できたものは削除しない限りサイトに残ります。",done:false,btn:ok?["つくるタブへ","make"]:null},
    {t:"終わったら「削除」",d:"止めるだけだとディスク代がかかり続け、次に起動しようとしてもGPUが取られていることが多いです。モデルは消えますが、次に借りたらセットのボタンで入れ直せます。",done:false,
      btn:v?["今日の作業を終える（削除）","destroy"]:null},
  ];
  let cur=steps.findIndex(x=>!x.done);if(cur<0)cur=3;
  return {steps,cur};
}
function renderGuide(){const {steps,cur}=guideSteps();
  const h=steps.map((x,i)=>'<div class="step'+(x.done?" done":"")+(i===cur?" now":"")+'"><span class="no">'+(x.done?"✓":i+1)+"</span><div><b>"+esc(x.t)+(i===cur?"　← 今ここ":"")+"</b><p>"+esc(x.d)+"</p>"+
    (x.btn?'<div class="row"><button class="'+(x.btn[1]==="destroy"?"danger":i===cur?"":"sub")+'" data-gact="'+x.btn[1]+'" type="button">'+esc(x.btn[0])+"</button></div>":"")+"</div></div>").join("");
  // 「つくる」では、準備ができるまでだけ出す（準備ができたら「サーバー」タブで見られる）
  document.querySelectorAll("[data-guide]").forEach(g=>{g.hidden=!!g.closest("#t-make")&&cur>=3;g.querySelector("[data-gbody]").innerHTML=h;const closed=localStore("guide")==="0";
    g.querySelector("[data-gbody]").hidden=closed;g.querySelector("[data-gtoggle]").textContent=closed?"ひらく":"たたむ"})}
document.addEventListener("click",async e=>{const tg=e.target.closest("[data-gtoggle]");if(tg){localStore("guide",localStore("guide")==="0"?"1":"0");renderGuide();return}
  const b=e.target.closest("[data-gact]");if(!b)return;const a=b.dataset.gact;
  if(a==="rent"){tab("server");setTimeout(()=>$("#oFind").scrollIntoView({behavior:"smooth",block:"center"}),100)}
  if(a==="start")power("start");if(a==="models")tab("models");if(a==="make"){tab("make");setTimeout(()=>$("#preset").scrollIntoView({behavior:"smooth",block:"center"}),100)}
  if(a==="destroy"&&last&&last.vast){if(!confirm("サーバー #"+last.vast.id+" を削除して、今日の作業を終えますか？"+String.fromCharCode(10)+"中のモデルは消えます（できたものはサイトに残ります）。元に戻せません。"))return;
    const r=await destroy(last.vast.id);alert(r.ok?"削除しました。お疲れさまでした。":(r.detail||"削除できませんでした"));modelCache=null;refresh(true)}});

// ---- 日本語 → 英語 ----
$("#trBtn").onclick=async()=>{const t=$("#prompt").value.trim();if(!t)return;const b=$("#trBtn");b.disabled=true;b.textContent="変換中…";
  const r=await api("/translate",{method:"POST",body:JSON.stringify({text:t})});b.disabled=false;b.textContent="英語にしてみる";
  $("#trOut").hidden=false;$("#trOut").textContent=r.ok?"英語："+r.text:(r.detail||"変換できませんでした")};
$("#autoTr").checked=localStore("autoTr")!=="0";$("#autoTr").onchange=e=>localStore("autoTr",e.target.checked?"1":"0");

// ---- 生成 ----
$("#go").onclick=async()=>{
  $("#gmsg").textContent="";const prompt=$("#prompt").value.trim();if(!prompt&&!cur.noPrompt){$("#gmsg").textContent="プロンプトを入れてください";return}
  const rp=refProblem();if(rp){$("#gmsg").textContent=rp;return}
  const num=id=>$(id).value===""?undefined:Number($(id).value);
  const body={preset:cur.id,prompt,translate:$("#autoTr").checked,negative:$("#neg").value,aspect:aspect(),seconds:+sec(),seed:num("#seed"),steps:num("#steps"),cfg:num("#cfg"),denoise:+$("#denoise").value,
    gptModel:gptModel(),quality:quality(),hailuoModel:hailuoModel(),resolution:resolution(),ckpt:has("ckpt")?$("#ckpt").value:"",loras:has("loras")?loras.filter(l=>l.name):[],refs:has("refs")?refs.map(r=>r.id):[],
    scale:+scale(),upModel:$("#upModel").value,veniceModel:cur.engine==="venice"?(veniceModel()||{}).id||"":"",veniceDuration:$("#veniceDuration").value,veniceResolution:$("#veniceResolution").value};
  if(dramaCtx)body.drama={project:dramaCtx.project,cut:dramaCtx.cut,params:formState()};
  const g=$("#go");g.disabled=true;g.textContent=cur.engine==="openai"?"GPT が描いています…（30秒〜1分）":cur.engine==="minimax"?"Hailuo に送っています…":cur.engine==="venice"?"Venice に送っています…":"送っています…";
  const r=await api("/generate",{method:"POST",body:JSON.stringify(body)});updateGo();
  if(!r.ok){$("#gmsg").textContent=r.detail||r.error||"失敗しました";return}
  if(r.job.promptEn){$("#trOut").hidden=false;$("#trOut").textContent="英語にして送りました："+r.job.promptEn}
  $("#gmsg").className="okmsg";$("#gmsg").textContent=r.job.status==="done"?"できました。「できたもの」に入っています":"受け付けました。「できたもの」で進み具合が見られます";
  setTimeout(()=>{$("#gmsg").className="err"},4000);saveForm(true);
  if(dramaCtx&&drama&&drama.id===dramaCtx.project){const c=drama.cuts.find(x=>x.id===dramaCtx.cut);if(c){c.params=formState();c.takes=[r.job.key,...(c.takes||[])];dramaTakes[r.job.key]=r.job;pollDrama()}
    $("#gmsg").textContent="カット #"+dramaCtx.n+" にテイクを足しました";}
  watch(r.job.key);if(r.job.status==="done")tab("list")};

// ---- 一括キュー ----
let batchId=null,batchTimer=null;
const BATCHST={pending:"順番待ち",starting:"開始中…",queued:"順番待ち",running:"生成中…",done:"完了",error:"失敗"};
function batchShotsParse(){const text=$("#batchList").value.trim();if(!text)return[];
  if(text.startsWith("[")){try{const a=JSON.parse(text);return Array.isArray(a)?a.map(x=>typeof x==="string"?{prompt:x}:x).filter(x=>x&&x.prompt):[]}catch(e){return null}}
  return text.split(String.fromCharCode(10)).map(x=>x.trim()).filter(Boolean).map(prompt=>({prompt}))}
function updateBatchCost(){const shots=batchShotsParse();const el=$("#batchCost");if(!el)return;
  if(shots===null){el.textContent="JSON として読めません";return}
  if(!shots.length){el.textContent="";return}
  if(cur.engine==="minimax"){let total=0;for(const x of shots){const c=hailuoCost(x.seconds||+sec());total+=c?c.cost:0}
    el.textContent=shots.length+"ショット ＝ 約 $"+total.toFixed(2)+"（Hailuo・生成できた分だけ課金）"}
  else if(cur.engine==="venice"){const m=veniceModel();
    el.textContent=shots.length+"ショット"+(m?"（Venice "+m.name+"）":"")+(veniceQuoteVal!=null?" ＝ 1本 約 $"+veniceQuoteVal.toFixed(2)+" × "+shots.length+" ＝ 約 $"+(veniceQuoteVal*shots.length).toFixed(2):"（料金は上の目安を見てください）")+"（キューに入った時点で課金）"}
  else el.textContent=shots.length+"ショット（Vast のサーバー代だけ。1本ずつ順番に生成します）"}
$("#batchList").addEventListener("input",updateBatchCost);
for(const id of ["#hailuoModel","#resolution","#sec"])$(id).addEventListener("change",()=>{updateGo();updateBatchCost()});
function renderBatch(b){const shots=b.shots||[];
  $("#batchShots").innerHTML=shots.map((x,i)=>'<div style="border-top:1px solid #eee;padding:7px 0;font-size:13px"><b>#'+(i+1)+'</b> '+esc(BATCHST[x.status]||x.status)+
    (x.cost?" · 約 $"+Number(x.cost).toFixed(2):"")+(x.tries>1?" · "+x.tries+"回目":"")+'<br><span class="muted">'+esc(x.title||x.prompt)+'</span>'+
    (x.error?'<div class="err">'+esc(x.error)+'</div>':"")+'</div>').join("");
  const done=shots.filter(x=>x.status==="done").length,err=shots.filter(x=>x.status==="error").length;
  $("#batchMsg").className=err?"err":"okmsg";
  $("#batchMsg").textContent="完了 "+done+" / "+shots.length+(err?"（失敗 "+err+"）":"")+(b.totalCost?"　合計 約 $"+Number(b.totalCost).toFixed(2):"");
  $("#batchRetry").hidden=!err;
  const active=shots.some(x=>["pending","starting","queued","running"].includes(x.status));
  $("#batchGo").disabled=active;$("#batchGo").textContent=active?"生成中…（この画面を開いたままにしてください）":"順番に全部生成";
  clearTimeout(batchTimer);if(active&&batchId)batchTimer=setTimeout(pollBatch,5000)}
async function pollBatch(){if(!batchId)return;const r=await api("/batch?id="+encodeURIComponent(batchId));
  if(r.ok)renderBatch(r.batch);else{$("#batchMsg").className="err";$("#batchMsg").textContent=r.detail||"進み具合が読めません"}}
$("#batchGo").onclick=async()=>{const shots=batchShotsParse();$("#batchMsg").textContent="";
  if(shots===null){$("#batchMsg").textContent="JSON として読めません";return}
  if(!shots.length){$("#batchMsg").textContent="ショットリストを貼ってください";return}
  const rp=refProblem();if(rp){$("#batchMsg").textContent=rp;return}
  const cost=$("#batchCost").textContent;
  if(!confirm(shots.length+"ショットを順番に生成しますか？"+String.fromCharCode(10)+cost))return;
  const num=id=>$(id).value===""?undefined:Number($(id).value);
  const body={shots,preset:cur.id,translate:$("#autoTr").checked,negative:$("#neg").value,aspect:aspect(),seconds:+sec(),
    hailuoModel:hailuoModel(),resolution:resolution(),ckpt:has("ckpt")?$("#ckpt").value:"",loras:has("loras")?loras.filter(l=>l.name):[],
    steps:num("#steps"),cfg:num("#cfg"),denoise:+$("#denoise").value,refs:has("refs")?refs.map(r=>r.id):[],veniceModel:cur.engine==="venice"?(veniceModel()||{}).id||"":"",veniceDuration:$("#veniceDuration").value,veniceResolution:$("#veniceResolution").value};
  $("#batchGo").disabled=true;const r=await api("/batch",{method:"POST",body:JSON.stringify(body)});
  if(!r.ok){$("#batchGo").disabled=false;$("#batchMsg").className="err";$("#batchMsg").textContent=r.detail||r.error||"失敗しました";return}
  batchId=r.batch.id;renderBatch(r.batch)};
$("#batchRetry").onclick=async()=>{if(!batchId)return;$("#batchRetry").disabled=true;
  const r=await api("/batch/retry",{method:"POST",body:JSON.stringify({id:batchId})});$("#batchRetry").disabled=false;
  if(r.ok)renderBatch(r.batch);else{$("#batchMsg").className="err";$("#batchMsg").textContent=r.detail||"再試行できませんでした"}};

// ---- できたもの ----
function card(j){
  const f=(j.files||[]).find(x=>x.id);const a=j.aspect||"wide";
  let media=JOBST[j.status]||j.status;
  if(f){const src=FILE+f.id;media=f.type.startsWith("video")?'<video src="'+src+'" muted loop playsinline controls preload="metadata"></video>':f.type.startsWith("image")?'<a href="'+src+'" target="_blank"><img src="'+src+'" loading="lazy" alt=""></a>':'<a href="'+src+'">ファイル</a>'}
  const acts=[];if(f){acts.push('<a href="'+FILE+f.id+'" download>保存</a>');acts.push('<button data-ref="'+f.id+'" data-type="'+esc(f.type)+'">参照に使う</button>')}
  acts.push('<button data-again="'+j.key+'">もう一度</button>');
  if(["queued","running"].includes(j.status))acts.push('<button data-cancel="'+j.key+'">取り消し</button>');
  acts.push('<button data-del="'+j.key+'">削除</button>');
  return '<div class="job" id="j-'+j.key+'" data-kind="'+esc(j.kind)+'"><div class="media '+a+'">'+media+'</div><div class="meta"><p>'+esc(j.prompt)+'</p>'+(j.promptEn?'<p class="muted" style="margin:0 0 4px">EN: '+esc(j.promptEn)+"</p>":"")+'<div class="muted" style="margin:0">'+esc(j.label||"")+"<br>"+esc(JOBST[j.status]||j.status)+" · "+t(j.created)+(j.cost!=null?" · 約 $"+Number(j.cost).toFixed(2):"")+(j.error?'<div class="err">'+esc(j.error)+"</div>":"")+'</div><div class="acts">'+acts.join("")+"</div></div></div>"}
function drawJobs(){const k=filter();const list=jobList.filter(j=>k==="all"||j.kind===k);
  $("#jobs").innerHTML=list.length?list.map(card).join(""):'<p class="muted">まだありません。</p>'}
let jobCursor=null;
async function loadJobs(more){const r=await api("/jobs"+(more&&jobCursor?"?cursor="+encodeURIComponent(jobCursor):""));jobCursor=r.cursor||null;
  jobList=more?jobList.concat(r.jobs||[]):(r.jobs||[]);drawJobs();$("#more").hidden=!jobCursor;
  jobList.filter(j=>["queued","running"].includes(j.status)).forEach(j=>watch(j.key))}
$("#filter").addEventListener("change",drawJobs);
function watch(key){if(polling.has(key))return;polling.add(key);
  const tick=async()=>{const r=await api("/job?id="+encodeURIComponent(key)).catch(()=>null);
    if(r&&r.job){const i=jobList.findIndex(x=>x.key===key);const j={...r.job};if(i>=0)jobList[i]=j;else jobList.unshift(j);
      const el=document.getElementById("j-"+key);if(el)el.outerHTML=card(j);else if(!$("#t-list").hidden)drawJobs();
      if(!["queued","running"].includes(j.status)){polling.delete(key);return}}
    setTimeout(tick,4000)};setTimeout(tick,1500)}
$("#jobs").addEventListener("click",async e=>{const c=e.target.closest("[data-cancel]"),d=e.target.closest("[data-del]"),rf=e.target.closest("[data-ref]"),ag=e.target.closest("[data-again]");
  if(c){await api("/cancel",{method:"POST",body:JSON.stringify({key:c.dataset.cancel})});loadJobs()}
  if(d&&confirm("削除しますか？")){await api("/delete",{method:"POST",body:JSON.stringify({key:d.dataset.del})});loadJobs()}
  if(rf){tab("make");const lim=curRefs();if(!has("refs")||refs.length>=(lim.image||0)+(lim.video||0)){$("#gmsg").textContent="今の「つくるもの」では参照をこれ以上付けられません。つくるものを変えてから、「できたものから選ぶ」で付けてください";return}
    if(!refs.some(x=>x.id===rf.dataset.ref))refs.push({id:rf.dataset.ref,type:rf.dataset.type});renderRefs()}
  if(ag){const r=await api("/job?id="+encodeURIComponent(ag.dataset.again));if(r.job)applyParams(r.job)}});
function applyParams(j,stay){const p=j.params||{preset:j.preset,prompt:j.prompt,aspect:j.aspect,seconds:j.seconds};
  if(presets.some(x=>x.id===p.preset)){$("#preset").value=p.preset}
  refs=(p.refItems||[]).slice();loras=(p.loras||[]).map(l=>({...l}));onPreset();
  $("#prompt").value=p.prompt||j.prompt||"";$("#neg").value=p.negative||"";aspect.set(p.aspect||"wide");if(p.seconds)sec.set(String(p.seconds));
  if(p.scale)scale.set(String(p.scale));if(p.upModel){localStore("upModel",p.upModel);$("#upModel").value=p.upModel}
  if(p.gptModel)gptModel.set(p.gptModel);if(p.quality)quality.set(p.quality);if(p.hailuoModel)hailuoModel.set(p.hailuoModel);if(p.resolution)resolution.set(p.resolution);if(p.ckpt){$("#ckpt").value=p.ckpt;localStore("ckpt",p.ckpt)}
  $("#steps").value=p.steps||"";$("#cfg").value=p.cfg||"";if(p.denoise){$("#denoise").value=p.denoise;$("#denoiseV").textContent=Number(p.denoise).toFixed(2)}
  $("#seed").value=stay&&p.seed!=null?p.seed:"";renderLoras();if(!stay)tab("make");saveForm()}
// 入力内容は自動で保存（この端末にすぐ・サーバーに少し後で）。次に開いたときに元どおりになる
function formState(){return{preset:cur.id,prompt:$("#prompt").value,negative:$("#neg").value,aspect:aspect(),seconds:+sec(),gptModel:gptModel(),quality:quality(),
  ckpt:$("#ckpt").value||localStore("ckpt")||"",hailuoModel:hailuoModel(),resolution:resolution(),loras,refItems:refs,steps:$("#steps").value,cfg:$("#cfg").value,denoise:+$("#denoise").value,scale:+scale(),upModel:$("#upModel").value,seed:$("#seed").value===""?null:$("#seed").value,saved:Date.now()}}
let formTimer=null,restoring=false;
function saveForm(now){if(restoring)return;const st=formState();localStore("form",JSON.stringify(st));clearTimeout(formTimer);
  formTimer=setTimeout(()=>api("/form",{method:"POST",body:JSON.stringify(st)}),now?0:8000)}
async function restoreForm(){let a=null,b=null;try{a=JSON.parse(localStore("form")||"null")}catch(e){}
  const r=await api("/form");b=r&&r.form;const st=[a,b].filter(Boolean).sort((x,y)=>(y.saved||0)-(x.saved||0))[0];
  if(!st)return;restoring=true;applyParams({params:{...st,seed:st.seed}},true);restoring=false}
for(const ev of ["input","change","click"])$("#t-make").addEventListener(ev,()=>saveForm());
document.addEventListener("visibilitychange",()=>{if(document.hidden&&formTimer){clearTimeout(formTimer);api("/form",{method:"POST",body:JSON.stringify(formState()),keepalive:true})}});
$("#reload").onclick=()=>{loadJobs();refresh(true)};$("#more").onclick=()=>loadJobs(true);

// ---- モデルタブ ----
$("#dlFolder").innerHTML=Object.entries(FOLDERS).map(([k,v])=>'<option value="'+k+'">'+v+"</option>").join("");
async function loadModels(render){const r=await api("/models");
  if(r.ok){modelCache=r;fillModelPickers()}renderGuide();
  if(!render)return;
  $("#mNote").hidden=r.ok&&r.tools;
  $("#mNote").innerHTML=!r.ok?esc(r.detail||"サーバーに接続できません"):'サイトからモデルを入れる部品がまだサーバーに入っていません。「サーバー」タブの<b>セットアップ</b>を Vast のターミナルで実行してください。（今はチェックポイントと LoRA の一覧だけ表示しています）';
  $("#dlGo").disabled=!(r.ok&&r.tools);
  if(!r.ok){$("#folders").innerHTML="";$("#disk").textContent="";return}
  $("#disk").textContent=r.disk?"空き "+gb(r.disk.free)+" ／ 全体 "+gb(r.disk.total)+(r.tokens?"　・Hugging Face トークン："+(r.tokens.hf?"あり":"なし")+"　・Civitai トークン："+(r.tokens.civitai?"あり":"なし"):""):"";
  $("#folders").innerHTML=Object.entries(r.folders||{}).map(([k,list])=>'<details'+(k==="loras"||k==="checkpoints"?" open":"")+'><summary>'+esc(FOLDERS[k]||k)+"（"+list.length+"）</summary>"+
    (list.length?'<ul class="flist">'+list.map(x=>"<li><span>"+esc(x.name)+(x.size?' <span class="muted">'+gb(x.size)+"</span>":"")+"</span>"+(r.tools?'<button data-mdel="'+esc(k)+'" data-name="'+esc(x.name)+'">削除</button>':"")+"</li>").join("")+"</ul>":'<p class="muted">なし</p>')+"</details>").join("");
  $("#nodes").innerHTML=r.nodes?"入っているノード："+r.nodes.map(esc).join("、"):"";$("#ndGo").disabled=$("#rsGo").disabled=!(r.ok&&r.tools);
  if(r.tools)loadDownloads();loadComfyVersion()}
// ---- ComfyUI のアップデート ----
let cvTimer=null,cvBusy=false;
async function loadComfyVersion(){clearTimeout(cvTimer);const r=await api("/comfy/version");
  if(!r.ok){$("#cvGo").disabled=true;
    if(cvBusy){$("#cvMsg").className="muted";$("#cvMsg").textContent="再起動しています…（つながるまで数分かかります）";cvTimer=setTimeout(loadComfyVersion,8000)}
    else $("#cvNow").textContent=r.error==="tool"?r.detail:"サーバーにつながると、今の版を表示します。";
    return}
  const was=cvBusy;cvBusy=!!r.running;
  $("#cvNow").textContent="今の版："+(r.current||"不明")+"　最新の安定版："+(r.latest?r.latest.replace(/^v/,""):"調べられませんでした")+(r.latest?(r.newer?"　→ 更新できます":"　→ 最新です"):"");
  $("#cvGo").disabled=r.running||!r.latest||!(r.newer||$("#cvNodes").checked);$("#cvGo").textContent=r.running?"アップデート中…":"アップデートする";
  $("#cvBack").hidden=!r.canRollback;if(r.canRollback)$("#cvBack").textContent="前の版（"+(r.previous||"不明")+"）に戻す";
  $("#cvMsg").className=r.state==="done"?"okmsg":["failed","rolled_back"].includes(r.state)?"err":"muted";
  $("#cvMsg").textContent=r.running?(r.step||"準備中")+"…":(r.note||"");
  if(r.running)cvTimer=setTimeout(loadComfyVersion,5000);else if(was)loadModels(false)}
$("#cvNodes").onchange=loadComfyVersion;
async function comfyAct(path,ask){if(!confirm(ask))return;$("#cvGo").disabled=true;
  const r=await api(path,{method:"POST",body:JSON.stringify({nodes:$("#cvNodes").checked})});
  if(!r.ok){$("#cvMsg").className="err";$("#cvMsg").textContent=r.detail||r.error||"始められませんでした";$("#cvGo").disabled=false;return}
  cvBusy=true;loadComfyVersion()}
$("#cvGo").onclick=()=>comfyAct("/comfy/update","ComfyUI をアップデートして再起動しますか？（3〜10分、その間は生成できません）");
$("#cvBack").onclick=()=>comfyAct("/comfy/rollback","前の版に戻して再起動しますか？");
$("#mReload").onclick=()=>loadModels(true);
$("#folders").onclick=async e=>{const b=e.target.closest("[data-mdel]");if(!b)return;
  if(!confirm(b.dataset.name+" をサーバーから削除しますか？（元に戻せません。もう一度使うときは入れ直しです）"))return;
  const r=await api("/models/delete",{method:"POST",body:JSON.stringify({folder:b.dataset.mdel,name:b.dataset.name})});if(!r.ok)alert(r.detail||r.error||"失敗しました");loadModels(true)};
const HF="https://huggingface.co/";
const H3COMMON=[
  [HF+"Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors","text_encoders"],
  [HF+"Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors","vae"],
  [HF+"Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors","vae"]];
const SETS={
  wan:{label:"Wan 2.2 動画（約35GB）",files:[
    [HF+"Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors","diffusion_models"],
    [HF+"Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors","diffusion_models"],
    [HF+"Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors","text_encoders"],
    [HF+"Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors","vae"],
    [HF+"Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors","loras"],
    [HF+"Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors","loras"]]},
  ltx:{label:"LTX-2.5 動画・音付き（約71GB）",files:[
    [HF+"Lightricks/LTX-2.5/resolve/main/diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors","diffusion_models"],
    [HF+"Lightricks/LTX-2.5/resolve/main/vae/ltx-2.5-video-vae-bf16.safetensors","vae"],
    [HF+"Lightricks/LTX-2.5/resolve/main/vae/ltx-2.5-audio-vae-bf16.safetensors","vae"],
    [HF+"Lightricks/LTX-2.5/resolve/main/text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors","text_encoders"],
    [HF+"Lightricks/LTX-2.5/resolve/main/latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors","latent_upscale_models"]]},
  h3:{label:"MiniMax H3 動画・音付き（約39GB）",files:[
    [HF+"Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors","diffusion_models"],
    ...H3COMMON,
    [HF+"lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors","loras"]]},
  h3ref:{label:"MiniMax H3 人物・動きの参照（約39GB・上と共通が18GB）",files:[
    [HF+"Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors","diffusion_models"],
    ...H3COMMON,
    [HF+"Comfy-Org/MiniMax-H3/resolve/main/loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors","loras"]]},
  seedvr2:{label:"SeedVR2 動画の高画質化（約4GB）",files:[
    [HF+"Comfy-Org/SeedVR2/resolve/main/diffusion_models/seedvr2_3b_int8_convrot.safetensors","diffusion_models"],
    [HF+"Comfy-Org/SeedVR2/resolve/main/vae/seedvr2_ema_vae_fp16.safetensors","vae"]]},
};
$("#sets").innerHTML=Object.entries(SETS).map(([k,v])=>'<button class="sub small" data-set="'+k+'" type="button">'+v.label+"</button>").join("");
$("#sets").onclick=async e=>{const b=e.target.closest("[data-set]");if(!b)return;const set=SETS[b.dataset.set];
  if(!confirm(set.label+" をサーバーに入れますか？（入っているものは飛ばします）"))return;b.disabled=true;let ng=0;
  for(const [url,folder] of set.files){const r=await api("/models/download",{method:"POST",body:JSON.stringify({url,folder})});if(!r.ok)ng++}
  b.disabled=false;$("#dlMsg").className=ng?"err":"okmsg";$("#dlMsg").textContent=ng?ng+"個を始められませんでした（サーバーの状態を確認）":"ダウンロードを始めました。下で進み具合が見られます";loadDownloads()};
$("#dlGo").onclick=async()=>{const url=$("#dlUrl").value.trim();$("#dlMsg").textContent="";
  if(!url.startsWith("https://")){$("#dlMsg").textContent="https:// で始まる URL を貼ってください";return}
  const r=await api("/models/download",{method:"POST",body:JSON.stringify({url,folder:$("#dlFolder").value,filename:$("#dlName").value.trim()})});
  if(!r.ok){$("#dlMsg").textContent=r.detail||r.error||"失敗しました";return}
  $("#dlUrl").value="";$("#dlName").value="";loadDownloads()};
async function loadDownloads(){clearTimeout(dlTimer);const r=await api("/models/downloads");const list=(r.downloads||[]);
  $("#dls").innerHTML=list.length?"<label>ダウンロード</label>"+list.map(d=>{const pct=d.total?Math.min(100,Math.round(d.done/d.total*100)):null;
    return '<div style="margin:0 0 10px;font-size:13px"><div class="mono">'+esc(d.filename||d.url)+'</div><div class="bar"><i style="width:'+(d.state==="done"?100:(pct||3))+'%"></i></div><span class="muted">'+
      (d.state==="running"?"入れています "+gb(d.done)+(d.total?" / "+gb(d.total)+"（"+pct+"%）":""):d.state==="done"?"完了"+(d.note?"（もう入っていました）":""):"失敗："+esc(d.error||""))+"</span></div>"}).join(""):"";
  const running=list.filter(d=>d.state==="running").length;const finished=dlRunning>running;dlRunning=running;
  if(running)dlTimer=setTimeout(loadDownloads,3000);if(finished)loadModels(true)}

$("#ndGo").onclick=async()=>{const url=$("#ndUrl").value.trim();$("#ndMsg").className="err";
  if(!url.startsWith("https://github.com/")){$("#ndMsg").textContent="https://github.com/ で始まる URL を貼ってください";return}
  $("#ndMsg").textContent="入れています…（1分ほど）";const r=await api("/models/node",{method:"POST",body:JSON.stringify({url})});
  if(r.ok){$("#ndMsg").className="okmsg";$("#ndMsg").textContent=(r.note||"入れました")+"。「ComfyUI を再起動」を押すと使えます";$("#ndUrl").value="";loadModels(true)}else $("#ndMsg").textContent=r.detail||r.error||"失敗しました"};
$("#rsGo").onclick=async()=>{if(!confirm("ComfyUI を再起動しますか？（生成中のものは止まります。1〜2分で戻ります）"))return;
  const r=await api("/models/restart",{method:"POST"});$("#ndMsg").className=r.ok?"okmsg":"err";$("#ndMsg").textContent=r.ok?"再起動しています。1〜2分待ってから使ってください":(r.detail||"失敗しました")};

// ---- ドラマ ----
let drama=null, dramaTakes={}, dramaCtx=null, removeTakes=[], dramaTimer=null, dPoll=null;
const rid=()=>Math.random().toString(36).slice(2,10);
const kindOf=id=>(presets.find(x=>x.id===id)||{}).kind;
const presetLabel=id=>(presets.find(x=>x.id===id)||{}).label||"（ひな形が見つかりません）";
async function loadDramas(){if(drama){renderDrama();return}$("#dList").hidden=false;$("#dView").hidden=true;
  const r=await api("/dramas");$("#dItems").innerHTML=(r.items||[]).map(d=>'<button class="dItem" data-open="'+esc(d.id)+'"><b>'+esc(d.title)+'</b><span class="muted">'+(d.cuts||0)+"カット · "+t(d.updated)+"</span></button>").join("")||'<p class="muted">まだありません。「＋ 新しい作品」から始めます。</p>'}
$("#dItems").onclick=e=>{const b=e.target.closest("[data-open]");if(b)openDrama(b.dataset.open)};
$("#dNew").onclick=async()=>{const title=window.prompt("作品の名前","新しい作品");if(title===null)return;
  const r=await api("/drama",{method:"POST",body:JSON.stringify({title,cuts:[],cast:[]})});if(r.ok)openDrama(r.id);else alert(r.detail||"失敗しました")};
async function openDrama(id){const r=await api("/drama?id="+encodeURIComponent(id));if(!r.ok){alert(r.detail||"開けません");return}
  drama=r.drama;dramaTakes=r.takes||{};removeTakes=[];renderDrama();pollDrama()}
$("#dBack").onclick=()=>{saveDrama(true);drama=null;loadDramas()};
function saveDrama(now){if(!drama)return;clearTimeout(dramaTimer);const d=drama;
  dramaTimer=setTimeout(async()=>{const rm=removeTakes.slice();const r=await api("/drama",{method:"POST",body:JSON.stringify({...d,removeTakes:rm})});
    if(r.ok)removeTakes=removeTakes.filter(k=>!rm.includes(k));else $("#gmsg").textContent=r.detail||"作品を保存できませんでした"},now?0:1200)}
function takeThumb(k){const j=dramaTakes[k];if(!j)return"";const f=(j.files||[]).find(x=>x.id);return f?thumb(f):(JOBST[j.status]||j.status)}
function takesHtml(c){return (c.takes||[]).map(k=>'<button class="take'+(c.pick===k?" pick":"")+'" data-pick="'+esc(k)+'" data-c="'+c.id+'" type="button">'+takeThumb(k)+(c.pick===k?'<span class="star">★</span>':"")+"</button>").join("")||'<span class="muted" style="font-size:12px">まだテイクがありません</span>'}
function cutCard(c,i){const p=c.params||{};
  return '<div class="cut" data-cut="'+c.id+'"><div class="cut-h"><b>#'+(i+1)+'</b><input class="cTitle" type="text" value="'+esc(c.title)+'" placeholder="カットの名前（例：駅で再会）"></div>'+
    '<div class="muted" style="margin:6px 0 0;font-size:12px">'+esc(presetLabel(p.preset))+(kindOf(p.preset)==="video"&&p.seconds?" · "+p.seconds+"秒":"")+((p.refItems||[]).length?" · 参照"+p.refItems.length:"")+((p.loras||[]).length?" · LoRA"+p.loras.length:"")+"</div>"+
    '<textarea class="cPrompt" placeholder="このカットのプロンプト">'+esc(p.prompt||"")+"</textarea>"+
    '<div class="takes" data-takes="'+c.id+'">'+takesHtml(c)+"</div>"+
    '<div class="acts"><button data-cgo="'+c.id+'">生成</button><button data-cedit="'+c.id+'">つくるで細かく編集</button><button data-cup="'+i+'">↑</button><button data-cdown="'+i+'">↓</button><button data-cdel="'+i+'">削除</button></div></div>'}
function renderCast(){const cast=drama.cast||[];
  $("#dCast").innerHTML=cast.map((it,i)=>'<div class="ref">'+thumb(it)+'<button class="x" data-xc="'+i+'" type="button">×</button></div>').join("")+
    (cast.length<8?'<button class="add" id="cUp" type="button"><b>＋</b>写真</button><button class="add" id="cLib" type="button"><b>▦</b>できたもの<br>から選ぶ</button>':"")}
function renderDrama(){$("#dList").hidden=true;$("#dView").hidden=false;$("#dTitle").value=drama.title||"";$("#dStyle").value=drama.style||"";renderCast();
  $("#dCuts").innerHTML=drama.cuts.map(cutCard).join("")||'<p class="muted">カットがまだありません。下の「＋ カットを足す」から。</p>';$("#dCount").textContent=drama.cuts.length+"カット"}
$("#dTitle").oninput=e=>{drama.title=e.target.value;saveDrama()};$("#dStyle").oninput=e=>{drama.style=e.target.value;saveDrama()};
$("#dCast").onclick=e=>{const x=e.target.closest("[data-xc]");if(x){drama.cast.splice(+x.dataset.xc,1);renderCast();saveDrama();return}
  const add=list=>{for(const it of list){if((drama.cast||[]).length>=8)break;if(!(drama.cast||[]).some(y=>y.id===it.id)&&it.type.startsWith("image/"))drama.cast.push(it)}renderCast();saveDrama()};
  if(e.target.closest("#cUp")){uploadCb=it=>add([it]);$("#fileIn").click()}if(e.target.closest("#cLib"))openPick(add)};
$("#dCuts").addEventListener("input",e=>{const el=e.target.closest("[data-cut]");if(!el)return;const c=drama.cuts.find(x=>x.id===el.dataset.cut);
  if(e.target.classList.contains("cTitle"))c.title=e.target.value;if(e.target.classList.contains("cPrompt")){c.params=c.params||{};c.params.prompt=e.target.value}saveDrama()});
$("#dCuts").addEventListener("click",async e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
  if(d.pick){const c=drama.cuts.find(x=>x.id===d.c);c.pick=c.pick===d.pick?null:d.pick;document.querySelector('[data-takes="'+c.id+'"]').innerHTML=takesHtml(c);saveDrama()}
  if(d.cgo){b.disabled=true;b.textContent="送っています…";await generateCut(drama.cuts.find(x=>x.id===d.cgo));b.disabled=false;b.textContent="生成"}
  if(d.cedit){const i=drama.cuts.findIndex(x=>x.id===d.cedit);const c=drama.cuts[i];dramaCtx={project:drama.id,cut:c.id,n:i+1,title:c.title};
    applyParams({params:{...(c.params||{}),seed:null}});showBanner()}
  if(d.cup||d.cdown){const i=+(d.cup||d.cdown),j=d.cup?i-1:i+1;if(j<0||j>=drama.cuts.length)return;[drama.cuts[i],drama.cuts[j]]=[drama.cuts[j],drama.cuts[i]];renderDrama();saveDrama()}
  if(d.cdel){if(!confirm("カット #"+(+d.cdel+1)+" を削除しますか？（できたもの自体は残ります）"))return;drama.cuts.splice(+d.cdel,1);renderDrama();saveDrama()}});
function showBanner(){const bn=$("#dBanner");if(!dramaCtx){bn.hidden=true;return}bn.hidden=false;
  bn.innerHTML="🎬 「"+esc(drama?drama.title:"")+"」カット #"+dramaCtx.n+(dramaCtx.title?"（"+esc(dramaCtx.title)+"）":"")+" を編集中。生成するとこのカットのテイクになります。"+
    '<div class="row"><button class="small" id="bSave" type="button">設定をカットに保存して戻る</button><button class="small sub" id="bQuit" type="button">やめる</button></div>'}
$("#dBanner").addEventListener("click",e=>{if(e.target.id==="bSave"&&dramaCtx&&drama){const c=drama.cuts.find(x=>x.id===dramaCtx.cut);if(c)c.params=formState();saveDrama(true);dramaCtx=null;showBanner();tab("drama")}
  if(e.target.id==="bQuit"){dramaCtx=null;showBanner();tab("drama")}});
async function generateCut(c,quiet){const p={...(c.params||{})};const n=drama.cuts.indexOf(c)+1;const pr=presets.find(x=>x.id===p.preset);
  if(!pr){if(!quiet)alert("#"+n+"：ひな形が見つかりません");return false}
  const prompt=[(p.prompt||"").trim(),(drama.style||"").trim()].filter(Boolean).join(", ");
  if(!(p.prompt||"").trim()&&!pr.noPrompt){if(!quiet)alert("#"+n+"：プロンプトが空です");return false}
  let rs=(p.refItems||[]).slice();const lim=pr.refs||{image:0,video:0};
  if(pr.id!=="i2v"&&(lim.image||0)>=2)for(const r of drama.cast||[])if(!rs.some(x=>x.id===r.id))rs.push(r);
  const im=rs.filter(r=>r.type.startsWith("image/")).slice(0,lim.image||0),vd=rs.filter(r=>r.type.startsWith("video/")).slice(0,lim.video||0);
  rs=rs.filter(r=>im.includes(r)||vd.includes(r));
  const num=v=>v===""||v==null?undefined:Number(v);
  const body={...p,prompt,refs:rs.map(r=>r.id),seed:num(p.seed),steps:num(p.steps),cfg:num(p.cfg),drama:{project:drama.id,cut:c.id}};
  const r=await api("/generate",{method:"POST",body:JSON.stringify(body)});
  if(!r.ok){if(!quiet)alert("#"+n+"："+(r.detail||r.error||"失敗しました"));return r.detail||"失敗"}
  c.takes=[r.job.key,...(c.takes||[])];dramaTakes[r.job.key]=r.job;const el=document.querySelector('[data-takes="'+c.id+'"]');if(el)el.innerHTML=takesHtml(c);pollDrama();return true}
function pollDrama(){clearTimeout(dPoll);dPoll=setTimeout(async()=>{if(!drama)return;
  const act=Object.values(dramaTakes).filter(j=>["queued","running"].includes(j.status));let changed=false;
  for(const j of act){const r=await api("/job?id="+encodeURIComponent(j.key));if(r&&r.job){dramaTakes[j.key]=r.job;
    if(r.job.status==="done")for(const c of drama.cuts)if(!c.pick&&(c.takes||[]).includes(j.key)){c.pick=j.key;changed=true}}}
  for(const c of drama.cuts){const el=document.querySelector('[data-takes="'+c.id+'"]');if(el)el.innerHTML=takesHtml(c)}
  if(changed)saveDrama();if(act.length)pollDrama()},5000)}
$("#dAdd").onclick=()=>{const st=formState();drama.cuts.push({id:rid(),title:"",params:st,takes:[],pick:null});renderDrama();saveDrama();scrollTo(0,document.body.scrollHeight)};
$("#dScriptGo").onclick=()=>{const lines=$("#dScript").value.split(String.fromCharCode(10)).map(x=>x.trim()).filter(Boolean);if(!lines.length)return;
  const st=formState();for(const l of lines.slice(0,100))drama.cuts.push({id:rid(),title:l.slice(0,24),params:{...st,prompt:l},takes:[],pick:null});
  $("#dScript").value="";renderDrama();saveDrama(true)};
$("#dAll").onclick=async()=>{const todo=drama.cuts.filter(c=>!c.pick&&!(c.takes||[]).some(k=>dramaTakes[k]&&["queued","running"].includes(dramaTakes[k].status)));
  if(!todo.length){alert("★がないカットはありません");return}if(!confirm(todo.length+"カットを順番に生成しますか？（GPUで順番に処理されます）"))return;
  const b=$("#dAll");b.disabled=true;const errs=[];
  for(const c of todo){b.textContent="送っています… "+(todo.indexOf(c)+1)+"/"+todo.length;const r=await generateCut(c,true);if(r!==true)errs.push("#"+(drama.cuts.indexOf(c)+1)+"："+r)}
  b.disabled=false;b.textContent="★がないカットを全部生成";if(errs.length)alert("送れなかったカット："+errs.join(" ／ "))};
$("#dDel").onclick=async()=>{if(!confirm("作品「"+drama.title+"」を削除しますか？（できたもの自体は残ります）"))return;await api("/drama?id="+encodeURIComponent(drama.id),{method:"DELETE"});drama=null;loadDramas()};
$("#dPlay").onclick=()=>{const items=drama.cuts.map(c=>c.pick&&dramaTakes[c.pick]).filter(Boolean).map(j=>(j.files||[]).find(f=>f.id)).filter(Boolean);
  if(!items.length){alert("★を付けたテイクがまだありません");return}let i=0;const v=$("#pv"),im=$("#pi");let timer=null;$("#play").showModal();
  const next=()=>{clearTimeout(timer);if(i>=items.length||!$("#play").open){v.pause();return}const f=items[i++];$("#playN").textContent=i+" / "+items.length;
    if(f.type.startsWith("video")){im.hidden=true;v.hidden=false;v.src=FILE+f.id;v.play().catch(()=>{})}else{v.pause();v.hidden=true;im.hidden=false;im.src=FILE+f.id;timer=setTimeout(next,3000)}};
  v.onended=next;next()};
$("#playClose").onclick=()=>{$("#pv").pause();$("#play").close()};

// ---- 自作ワークフロー ----
$("#wfSave").onclick=async()=>{const r=await api("/workflow",{method:"POST",body:JSON.stringify({label:$("#wfName").value,kind:wfKind(),json:$("#wfJson").value})});
  $("#wfMsg").textContent=r.ok?"保存しました。「つくる」の一番下（自作）に出ます":(r.detail||"失敗しました");if(r.ok){$("#wfJson").value="";await loadPresets(r.id)}};
$("#wfDel").onclick=async()=>{if(!confirm("このひな形を消しますか？"))return;const r=await api("/workflow?id="+encodeURIComponent($("#preset").value),{method:"DELETE"});$("#wfMsg").textContent=r.ok?"消しました":(r.detail||"失敗しました");loadPresets()};

refresh(true).then(()=>{if(comfyOk())loadModels(false)});loadPresets().then(restoreForm);loadJobs();
let tickN=0;setInterval(()=>{if(!document.hidden)refresh(++tickN%6===0)},10000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh(true)});
</script></body></html>`;
}
