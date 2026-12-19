import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 面付けパズル：1枚のシートに、むだなく形をならべる（面付け）。
// 四分円と、その残りの角の形がペアになり、コマ撮りのような
// カクカクした動きで外から回りながら飛びこみ、すき間なくはまる。
// そろうと、つながった曲線の柄になり、最後にマスが波のように90度ずつ回る
// （タイルの組み合わせ・コマ撮り風の動き・波のような回転）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const N = 6;
const S = 110; // 1マスの大きさ
const O = 540 - (N * S) / 2; // シートの左上
const CUT = "#EDE9DF"; // 切れ目の色

type Cell = { r: number; c: number; o: number; swap: boolean; t0: number; dA: number; dB: number; spin: number };

const order = Array.from({ length: N * N }, (_, i) => i).sort((a, b) => {
  const da = Math.hypot((a % N) - 2.5, Math.floor(a / N) - 2.5) + random(`oa${a}`) * 0.6;
  const db = Math.hypot((b % N) - 2.5, Math.floor(b / N) - 2.5) + random(`oa${b}`) * 0.6;
  return da - db;
});

const CELLS: Cell[] = Array.from({ length: N * N }, (_, i) => ({
  r: Math.floor(i / N),
  c: i % N,
  o: Math.floor(random(`o${i}`) * 4),
  swap: random(`s${i}`) < 0.3,
  t0: 22 + order.indexOf(i) * 2.9,
  dA: random(`da${i}`) * Math.PI * 2,
  dB: random(`db${i}`) * Math.PI * 2,
  spin: (random(`sp${i}`) < 0.5 ? -1 : 1) * (90 + Math.floor(random(`sq${i}`) * 2) * 90),
}));

// 四分円（角(0,0)が中心）とその残り
const DISC = `M0 0 L${S} 0 A${S} ${S} 0 0 1 0 ${S} Z`;
const REST = `M${S} 0 L${S} ${S} L0 ${S} A${S} ${S} 0 0 0 ${S} 0 Z`;

const FLY = 20; // 飛びこむ長さ（フレーム）

// コマ撮り風：2フレームずつ止める
const step = (f: number) => Math.floor(f / 2) * 2;

const piece = (f: number, t0: number, dir: number, spin: number) => {
  const p = interpolate(step(f), [t0, t0 + FLY], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const dist = (1 - p) * 760;
  const land = interpolate(f, [t0 + FLY, t0 + FLY + 4, t0 + FLY + 10], [1, 1.05, 1], clamp);
  return {
    x: Math.cos(dir) * dist,
    y: Math.sin(dir) * dist,
    rot: (1 - p) * spin,
    sc: p < 1 ? 0.85 + 0.15 * p : land,
    op: interpolate(step(f), [t0, t0 + 4], [0, 1], clamp),
  };
};

// 紙の粒（固定）
const GRAIN = Array.from({ length: 120 }, (_, i) => ({
  x: random(`gx${i}`) * 1080,
  y: random(`gy${i}`) * 1080,
  r: 0.8 + random(`gr${i}`) * 1.5,
  o: 0.04 + random(`go${i}`) * 0.05,
}));

export const NestingTiles: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 16], [0, 1], clamp);
  const fadeOut = interpolate(f, [222, 240], [1, 0], clamp);

  // シート（台紙）が見えてくる
  const sheetOp = interpolate(f, [6, 22], [0, 1], clamp);
  // 全部はまったあと、切れ目が消えて1枚の柄に
  const seam = interpolate(f, [150, 168], [3, 0.6], clamp);
  // 全体がほんの少し寄る
  const zoom = interpolate(f, [130, 220], [1, 1.06], { ...clamp, easing: Easing.inOut(Easing.sin) });

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        {GRAIN.map((g, i) => (
          <circle key={i} cx={g.x} cy={g.y} r={g.r} fill={INK} opacity={g.o} />
        ))}
        <g transform={`translate(540 540) scale(${zoom}) translate(-540 -540)`}>
          {/* 台紙と影 */}
          <rect x={O + 10} y={O + 14} width={N * S} height={N * S} fill={INK} opacity={0.08 * sheetOp} />
          <rect x={O} y={O} width={N * S} height={N * S} fill="#E4DFD3" opacity={sheetOp} />
          {/* 面付けの目安線 */}
          <g opacity={sheetOp * interpolate(f, [130, 160], [1, 0], clamp)}>
            {Array.from({ length: N + 1 }, (_, k) => (
              <g key={k}>
                <line x1={O + k * S} y1={O} x2={O + k * S} y2={O + N * S} stroke={MUTED} strokeWidth={1.2} strokeDasharray="4 8" opacity={0.5} />
                <line x1={O} y1={O + k * S} x2={O + N * S} y2={O + k * S} stroke={MUTED} strokeWidth={1.2} strokeDasharray="4 8" opacity={0.5} />
              </g>
            ))}
          </g>

          {CELLS.map((cl, i) => {
            const cx = O + cl.c * S + S / 2;
            const cy = O + cl.r * S + S / 2;
            // 波のような90度回転（右下へ流れる）
            const wt = 158 + (cl.r + cl.c) * 4;
            const wave = interpolate(f, [wt, wt + 16], [0, 90], { ...clamp, easing: Easing.inOut(Easing.cubic) });
            const lift = interpolate(f, [wt, wt + 8, wt + 16], [1, 0.94, 1], clamp);
            const rest = piece(f, cl.t0, cl.dA, cl.spin);
            const disc = piece(f, cl.t0 + 7, cl.dB, -cl.spin);
            const cDisc = cl.swap ? INK : RED;
            const cRest = cl.swap ? RED : INK;
            const base = `rotate(${cl.o * 90 + wave}) scale(${lift}) translate(${-S / 2} ${-S / 2})`;
            const part = (pp: ReturnType<typeof piece>, d: string, col: string) => (
              <g transform={`translate(${pp.x} ${pp.y}) rotate(${pp.rot}) scale(${pp.sc})`} opacity={pp.op}>
                <g transform={base}>
                  <path d={d} fill={col} stroke={CUT} strokeWidth={seam} strokeLinejoin="round" />
                </g>
              </g>
            );
            return (
              <g key={i} transform={`translate(${cx} ${cy})`}>
                {part(rest, REST, cRest)}
                {part(disc, DISC, cDisc)}
              </g>
            );
          })}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
