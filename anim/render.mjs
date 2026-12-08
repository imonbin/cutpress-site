// data/animations.json のうち、まだ動画がないものだけを書き出す
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const list = JSON.parse(fs.readFileSync(path.join(root, "data/animations.json"), "utf8"));
const outDir = path.join(root, "assets/anim");
fs.mkdirSync(outDir, { recursive: true });
const todo = list.filter((a) => !fs.existsSync(path.join(outDir, a.video)) || process.argv.includes("--all"));
if (!todo.length) { console.log("書き出すものはありません"); process.exit(0); }
const browserExecutable = process.env.CHROME_PATH || null;
const serveUrl = await bundle({ entryPoint: path.join(import.meta.dirname, "src/index.ts") });
for (const a of todo) {
  const composition = await selectComposition({ serveUrl, id: a.comp, browserExecutable });
  console.log("書き出し:", a.comp, "→", a.video);
  await renderMedia({ composition, serveUrl, codec: "h264", crf: 26, pixelFormat: "yuv420p",
    outputLocation: path.join(outDir, a.video), muted: true, x264Preset: "veryfast", browserExecutable });
  await renderStill({ composition, serveUrl, frame: a.poster_frame ?? 90, imageFormat: "jpeg", jpegQuality: 82,
    output: path.join(outDir, a.poster), browserExecutable });
}
