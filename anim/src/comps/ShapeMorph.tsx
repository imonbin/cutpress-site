import { AbsoluteFill, interpolate, interpolateColors, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 形が変わる一枚：紙の上の1枚のシートが、丸→しずく→星→ハート→花→丸と
// なめらかに形を変えていく（形の変形・モーフィング）。形が決まるたびに刃が輪郭をなぞる
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

const N = 240; // 角度の分割数
const R = 300; // 基準の大きさ(px)

type Pt = [number, number];

// 中心から各方向にのばした線が、多角形とぶつかる距離を調べて r(θ) にする
const toPolar = (poly: Pt[]): number[] => {
  const out: number[] = [];
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2 - Math.PI / 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let best = 0;
    for (let i = 0; i < poly.length; i++) {
      const [px, py] = poly[i];
      const [qx, qy] = poly[(i + 1) % poly.length];
      const ex = qx - px;
      const ey = qy - py;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const s = (px * ey - py * ex) / den;
      const u = (px * dy - py * dx) / den;
      if (u >= 0 && u <= 1 && s > best) best = s;
    }
    out.push(best);
  }
  return out;
};

const sample = (fn: (t: number) => Pt, n = 400): Pt[] =>
  Array.from({ length: n }, (_, i) => fn((i / n) * Math.PI * 2));

const circle = toPolar(sample((t) => [Math.cos(t), Math.sin(t)]));
const drop = toPolar(
  sample((t) => {
    const x = Math.cos(t);
    const y = Math.sin(t) * Math.sin(t / 2);
    return [y * 1.12, -x * 1.05 + 0.05];
  }),
);
const star = toPolar(
  Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 1.12 : 0.5;
    return [Math.cos(a) * r, Math.sin(a) * r + 0.06] as Pt;
  }),
);
const heart = toPolar(
  sample((t) => {
    const x = Math.pow(Math.sin(t), 3);
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16;
    return [x * 1.05, (y - 0.14) * 1.05];
  }),
);
const flower = Array.from({ length: N }, (_, k) => {
  const a = (k / N) * Math.PI * 2;
  return 0.82 + 0.2 * Math.cos(6 * a);
});

const SHAPES = [circle, drop, star, heart, flower, circle];
const COLORS = [RED, INK, RED, INK, RED, RED];

// 形が切り替わるタイミング（変形の開始フレーム）
const MORPH_LEN = 16;
const STARTS = [30, 58, 86, 114, 142];

const toPoints = (rs: number[], scale: number): Pt[] =>
  rs.map((r, k) => {
    const a = (k / N) * Math.PI * 2 - Math.PI / 2;
    return [Math.cos(a) * r * scale, Math.sin(a) * r * scale];
  });

const toD = (pts: Pt[]) =>
  "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L") + "Z";

const lengthOf = (pts: Pt[]) => {
  let l = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    l += Math.hypot(bx - ax, by - ay);
  }
  return l;
};

export const ShapeMorph: React.FC = () => {
  const f = useCurrentFrame();
  const fade = Math.min(
    interpolate(f, [0, 20], [0, 1], clamp),
    interpolate(f, [160, 179], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) }),
  );

  // いまどの形からどの形へ向かっているか
  let idx = 0;
  for (let i = 0; i < STARTS.length; i++) if (f >= STARTS[i]) idx = i;
  const t =
    f < STARTS[0] ? 0 : interpolate(f, [STARTS[idx], STARTS[idx] + MORPH_LEN], [0, 1], { ...clamp, easing: ease });
  const from = f < STARTS[0] ? 0 : idx;
  const to = f < STARTS[0] ? 0 : idx + 1;
  const rs = SHAPES[from].map((r, k) => r + (SHAPES[to][k] - r) * t);
  const color = interpolateColors(t, [0, 1], [COLORS[from], COLORS[to]]);

  // 形が決まった瞬間の小さな弾み
  const settle = f < STARTS[0] ? 0 : f - (STARTS[idx] + MORPH_LEN);
  const bounce = settle >= 0 && settle < 14 ? Math.sin((settle / 14) * Math.PI) * 0.035 * (1 - settle / 14) : 0;
  const breathe = 1 + Math.sin(f / 18) * 0.008;
  const scale = R * (1 + bounce) * breathe;
  const rot = interpolate(f, [0, 179], [-8, 8]);

  const pts = toPoints(rs, scale);
  const d = toD(pts);

  // 刃が輪郭をなぞる：形が決まってから次の変形が始まるまで
  const holdStart = f < STARTS[0] ? 4 : STARTS[idx] + MORPH_LEN;
  const holdEnd = idx + 1 < STARTS.length && f >= STARTS[0] ? STARTS[idx + 1] : f < STARTS[0] ? STARTS[0] : 178;
  const cutP = interpolate(f, [holdStart, Math.max(holdStart + 1, holdEnd - 2)], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const inMorph = f >= STARTS[0] && f < STARTS[idx] + MORPH_LEN;
  const cutOpacity = inMorph ? interpolate(t, [0, 0.3], [1, 0], clamp) : 1;
  const cutPts = toPoints(rs, scale * 1.07);
  const cutLen = lengthOf(cutPts);
  const tipIndex = Math.min(N - 1, Math.floor(cutP * N));
  const tip = cutPts[tipIndex];
  const bladeVisible = !inMorph && cutP > 0.001 && cutP < 0.999;

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fade }}>
        <defs>
          {/* 紙のざらつき */}
          <filter id="grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={7} result="n" />
            <feColorMatrix
              in="n"
              type="matrix"
              values="0 0 0 0 0.09  0 0 0 0 0.09  0 0 0 0 0.1  0 0 0 0.09 0"
            />
          </filter>
          {/* シート表面のかすかな質感 */}
          <filter id="sheet" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves={1} seed={3} result="n" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.07 0" result="w" />
            <feComposite in="w" in2="SourceGraphic" operator="in" result="tex" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="tex" />
            </feMerge>
          </filter>
        </defs>
        <rect width={1080} height={1080} filter="url(#grain)" />

        {/* 台紙の四隅のトンボ */}
        <g stroke={MUTED} strokeWidth={3} opacity={0.55}>
          {[
            [150, 150],
            [930, 150],
            [150, 930],
            [930, 930],
          ].map(([x, y], i) => (
            <g key={i}>
              <line x1={x - 26} y1={y} x2={x + 26} y2={y} />
              <line x1={x} y1={y - 26} x2={x} y2={y + 26} />
            </g>
          ))}
        </g>

        <g transform={`translate(540 548) rotate(${rot})`}>
          {/* 影 */}
          <path d={d} fill={INK} opacity={0.1} transform="translate(10 14)" />
          {/* シート */}
          <path d={d} fill={color} filter="url(#sheet)" />
          {/* 刃の線 */}
          <path
            d={toD(cutPts)}
            fill="none"
            stroke={INK}
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray={`${cutLen * cutP} ${cutLen}`}
            opacity={cutOpacity * 0.75}
          />
          {bladeVisible && (
            <g transform={`translate(${tip[0]} ${tip[1]})`}>
              <circle r={13} fill={PAPER} stroke={INK} strokeWidth={4} />
              <circle r={4} fill={INK} />
            </g>
          )}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
