import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 水玉の波：赤いシートの真ん中をポンチがひとつ打つと、
// その衝撃が波紋のように広がって、穴が次々にぬけていく。
// 穴の大きさは場所ごとにちがい、そろうとハーフトーンのハートが浮かぶ。
// 最後に、穴の下の色が黒いシャツの色へ波のように変わる
// （波紋の伝わり・ハーフトーン・ずらしたタイミング）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const N = 19;
const STEP = 42;
const SHEET = N * STEP + 40;
const ORG = (1080 - SHEET) / 2;
const C = 540;
const MAXR = 18.5;

// ハートの内側なら負になる式（y は上向き）
const heart = (x: number, y: number) => {
  const a = x * x + y * y - 1;
  return a * a * a - x * x * y * y * y;
};

// 各点のまわりを細かくしらべて、ハートにどれだけ入っているかで穴の大きさを決める
const DOTS = (() => {
  const out: { x: number; y: number; r: number; d: number; s: number }[] = [];
  const half = (N - 1) / 2;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const gx = i - half;
      const gy = j - half;
      let hit = 0;
      let tot = 0;
      const K = 6;
      for (let a = 0; a < K; a++) {
        for (let b = 0; b < K; b++) {
          const sx = gx + ((a + 0.5) / K - 0.5) * 1.3;
          const sy = gy + ((b + 0.5) / K - 0.5) * 1.3;
          // グリッド → ハートの座標
          const hx = sx / 7.4;
          const hy = -(sy / 7.4) + 0.18;
          tot++;
          if (heart(hx * 1.05, hy * 1.12) <= 0) hit++;
        }
      }
      const cov = hit / tot;
      const r = MAXR * (0.2 + 0.8 * cov);
      const x = C + gx * STEP;
      const y = C + gy * STEP;
      const d = Math.hypot(gx, gy);
      out.push({ x, y, r, d, s: i * 131 + j * 17 });
    }
  }
  return out;
})();

const HIT = 30; // ポンチが打つコマ
const PER = 7.5; // 波が1マス進むのにかかるコマ数
const punchAt = (d: number) => HIT + 4 + d * PER;
const PER2 = 2.4;
const COLOR_AT = (d: number) => 170 + d * PER2;

const mix = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((k) => parseInt(a.slice(k, k + 2), 16));
  const pb = [1, 3, 5].map((k) => parseInt(b.slice(k, k + 2), 16));
  const c = pa.map((v, k) => Math.round(v + (pb[k] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

export const HalftonePunch: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 18], [0, 1], clamp);
  const fadeOut = interpolate(f, [222, 240], [1, 0], clamp);

  // ポンチ（上から見た円筒）が下りてきて、真ん中を打つ
  const drop = interpolate(f, [8, HIT], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });
  const lift = interpolate(f, [HIT + 2, HIT + 16], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const toolScale = 1 + (1 - drop) * 0.55 + lift * 0.6;
  const toolOp = interpolate(f, [8, 16], [0, 1], clamp) * (1 - lift);
  const toolShadow = 22 + (1 - drop) * 26 + lift * 30;

  // 打った瞬間のわずかなゆれ（波紋の広がりに合わせてシート全体が少し沈む）
  const shake = interpolate(f, [HIT, HIT + 4, HIT + 14], [0, 1, 0], clamp);
  const sheetScale = 1 - shake * 0.012;

  // 波紋の輪
  const ringR = Math.max(0, ((f - HIT - 4) / PER) * STEP);
  const ringOp = interpolate(f, [HIT, HIT + 6, HIT + 110], [0, 0.35, 0], clamp);
  const ring2R = Math.max(0, ((f - 170) / PER2) * STEP);
  const ring2Op = interpolate(f, [170, 176, 206], [0, 0.22, 0], clamp);

  // 最後にほんの少し寄る
  const cam = interpolate(f, [150, 240], [1, 1.06], { ...clamp, easing: Easing.inOut(Easing.sin) });

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <clipPath id="sheetClip">
            <rect x={ORG} y={ORG} width={SHEET} height={SHEET} rx={10} />
          </clipPath>
        </defs>
        <g transform={`translate(540 540) scale(${cam * sheetScale}) translate(-540 -540)`}>
          {/* シートの影 */}
          <rect x={ORG + 8} y={ORG + 14} width={SHEET} height={SHEET} rx={12} fill={INK} opacity={0.12} />
          <rect x={ORG} y={ORG} width={SHEET} height={SHEET} rx={10} fill={RED} />
          {/* 紙のような細いすじ */}
          <g clipPath="url(#sheetClip)" opacity={0.06}>
            {Array.from({ length: 40 }).map((_, k) => (
              <line
                key={k}
                x1={ORG}
                x2={ORG + SHEET}
                y1={ORG + k * 22 + random(`l${k}`) * 10}
                y2={ORG + k * 22 + random(`m${k}`) * 10}
                stroke={PAPER}
                strokeWidth={1}
              />
            ))}
          </g>

          {/* 穴 */}
          {DOTS.map((p, k) => {
            const t0 = punchAt(p.d) + random(p.s) * 3;
            const open = interpolate(f, [t0, t0 + 7], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.2)) });
            if (open <= 0) return null;
            const col = interpolate(f, [COLOR_AT(p.d), COLOR_AT(p.d) + 10], [0, 1], clamp);
            const fill = mix(PAPER, INK, col);
            const r = p.r * open;
            return (
              <g key={k}>
                <circle cx={p.x} cy={p.y} r={r} fill={fill} />
                {/* 穴のふちの影（シートの厚み） */}
                <path
                  d={`M${p.x - r} ${p.y} A${r} ${r} 0 0 1 ${p.x + r} ${p.y} A${r * 1.0} ${r * 0.8} 0 0 0 ${p.x - r} ${p.y} Z`}
                  fill={INK}
                  opacity={0.18 * (1 - col * 0.7)}
                />
              </g>
            );
          })}

          {/* ぬけた丸いカス：ふわっと浮いて、少しずれて消える */}
          {DOTS.map((p, k) => {
            const t0 = punchAt(p.d) + random(p.s) * 3;
            const u = interpolate(f, [t0, t0 + 16], [0, 1], clamp);
            if (u <= 0 || u >= 1) return null;
            const ang = Math.atan2(p.y - C, p.x - C) + (random(p.s + 1) - 0.5) * 0.8;
            const dist = 10 + u * 22;
            const cx = p.x + Math.cos(ang) * dist * (p.d > 0 ? 1 : 0) - u * 6;
            const cy = p.y + Math.sin(ang) * dist * (p.d > 0 ? 1 : 0) - u * 14;
            const op = interpolate(u, [0, 0.15, 1], [0, 1, 0]);
            const sc = 1 + Math.sin(u * Math.PI) * 0.25;
            return (
              <g key={`c${k}`} opacity={op}>
                <circle cx={cx + 5} cy={cy + 9} r={p.r * sc} fill={INK} opacity={0.15} />
                <circle cx={cx} cy={cy} r={p.r * sc} fill={RED} />
                <circle cx={cx - p.r * 0.25} cy={cy - p.r * 0.3} r={p.r * sc * 0.35} fill={PAPER} opacity={0.18} />
              </g>
            );
          })}

          {/* 波紋の輪 */}
          <g clipPath="url(#sheetClip)">
            <circle cx={C} cy={C} r={ringR} fill="none" stroke={PAPER} strokeWidth={3} opacity={ringOp} />
            <circle cx={C} cy={C} r={ring2R} fill="none" stroke={PAPER} strokeWidth={2} opacity={ring2Op} />
          </g>
        </g>

        {/* ポンチ（真上から見た中空の円筒） */}
        {toolOp > 0.001 && (
          <g opacity={toolOp} transform={`translate(${C} ${C}) scale(${toolScale})`}>
            <circle cx={toolShadow * 0.35} cy={toolShadow * 0.6} r={44} fill={INK} opacity={0.14} />
            <circle r={44} fill="#8D9095" />
            <circle r={36} fill="#B9BCC0" />
            <circle r={24} fill="#6C6F74" />
            <circle r={MAXR + 1} fill={INK} opacity={0.6} />
            <circle cx={-14} cy={-16} r={8} fill={PAPER} opacity={0.35} />
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};
