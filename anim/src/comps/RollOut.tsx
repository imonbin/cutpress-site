import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// ロールを転がす：真上から見た台紙の上を、色ちがいのシートのロールが
// たて・よこに転がっていき、通ったあとに帯が広がる。ロールは進むほど細くなり、
// 最後は帯が重なったチェック柄が残る（転がる動き・真上からの構図・重なりで柄を作る）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const W = 150; // 帯の幅
const D0 = 168; // ロールの最初の太さ
const D1 = 88; // 転がり終わりの太さ
const S_START = -D0; // 画面の外から入る
const S_END = 1080 + D0; // 画面の外へ出る
const LEN = 66; // 1本が転がるフレーム数

type Lane = { dir: "h" | "v"; pos: number; color: string; start: number };

const LANES: Lane[] = [
  { dir: "h", pos: 250, color: RED, start: 14 },
  { dir: "v", pos: 330, color: INK, start: 34 },
  { dir: "h", pos: 560, color: MUTED, start: 54 },
  { dir: "v", pos: 760, color: RED, start: 74 },
  { dir: "h", pos: 850, color: INK, start: 94 },
];

// 進んだ距離 s での帯の端と、ロールの状態
const rollState = (f: number, start: number) => {
  const p = interpolate(f, [start, start + LEN], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const s = S_START + (S_END - S_START) * p;
  const lay = Math.max(0, Math.min(1, (s - 0) / 1080));
  const d = D0 + (D1 - D0) * lay;
  return { s, d, p };
};

// ロール1本（進行方向を +x とした座標で描く）
const Roll: React.FC<{ s: number; d: number; color: string; id: string }> = ({ s, d, color, id }) => {
  const r = d / 2;
  const phi = (s - S_START) / r; // 回転角
  const lines = [];
  for (let k = 0; k < 10; k++) {
    const a = phi + (k / 10) * Math.PI * 2;
    if (Math.cos(a) <= 0.05) continue; // 上を向いている面だけ
    const x = s + r * Math.sin(a);
    lines.push(
      <line
        key={k}
        x1={x}
        x2={x}
        y1={-W / 2 + 4}
        y2={W / 2 - 4}
        stroke={INK}
        strokeWidth={2}
        opacity={0.16 * Math.cos(a)}
      />,
    );
  }
  return (
    <g>
      {/* 影 */}
      <rect x={s - r + 10} y={-W / 2 + 12} width={d} height={W} rx={6} fill={INK} opacity={0.14} />
      {/* 胴 */}
      <rect x={s - r} y={-W / 2} width={d} height={W} rx={6} fill={color} />
      {/* 円筒の明暗 */}
      <rect x={s - r} y={-W / 2} width={d} height={W} rx={6} fill={`url(#${id})`} />
      {lines}
      {/* 芯の端 */}
      <rect x={s - 9} y={-W / 2 - 10} width={18} height={10} rx={3} fill={PAPER} stroke={INK} strokeWidth={2} opacity={0.85} />
      <rect x={s - 9} y={W / 2} width={18} height={10} rx={3} fill={PAPER} stroke={INK} strokeWidth={2} opacity={0.85} />
    </g>
  );
};

export const RollOut: React.FC = () => {
  const f = useCurrentFrame();
  const fade = Math.min(
    interpolate(f, [0, 14], [0, 1], clamp),
    interpolate(f, [184, 209], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) }),
  );
  // 最後にほんの少しだけ引いて、柄全体を見せる
  const zoom = interpolate(f, [150, 200], [1, 0.94], { ...clamp, easing: Easing.inOut(Easing.quad) });

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fade }}>
        <defs>
          <filter id="grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={11} result="n" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.09  0 0 0 0 0.09  0 0 0 0 0.1  0 0 0 0.09 0" />
          </filter>
          <filter id="sheet" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves={1} seed={5} result="n" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.06 0" result="w" />
            <feComposite in="w" in2="SourceGraphic" operator="in" result="tex" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="tex" />
            </feMerge>
          </filter>
          {LANES.map((_, i) => (
            <linearGradient key={i} id={`cyl${i}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#000" stopOpacity={0.35} />
              <stop offset="0.35" stopColor="#fff" stopOpacity={0.22} />
              <stop offset="0.55" stopColor="#fff" stopOpacity={0.05} />
              <stop offset="1" stopColor="#000" stopOpacity={0.4} />
            </linearGradient>
          ))}
        </defs>
        <rect width={1080} height={1080} filter="url(#grain)" />

        <g transform={`translate(540 540) scale(${zoom}) translate(-540 -540)`}>
          {LANES.map((lane, i) => {
            const { s, d, p } = rollState(f, lane.start);
            if (p <= 0) return null;
            const end = Math.max(-60, Math.min(1140, s));
            // h: 左から右へ。v: 上から下へ（+x を +y に回す）
            const tf =
              lane.dir === "h" ? `translate(0 ${lane.pos})` : `translate(${lane.pos} 0) rotate(90)`;
            return (
              <g key={i} transform={tf}>
                {/* 帯の影 */}
                <rect x={-60} y={-W / 2 + 5} width={end + 60} height={W} fill={INK} opacity={0.08} />
                {/* 敷かれた帯 */}
                <rect x={-60} y={-W / 2} width={end + 60} height={W} fill={lane.color} filter="url(#sheet)" />
                {/* ロールの手前で少しだけ浮いている部分 */}
                {p < 1 && s > 0 && (
                  <rect x={end - 26} y={-W / 2} width={26} height={W} fill="#fff" opacity={0.08} />
                )}
                {p < 1 && <Roll s={s} d={d} color={lane.color} id={`cyl${i}`} />}
              </g>
            );
          })}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
