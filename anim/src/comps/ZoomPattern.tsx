import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED } from "../brand";

// カメラの引き：ひとつの小さな形から引いていくと、柄が広がり、最後はTシャツの胸の柄だった
const CX = 540;
const CY = 560;
const N = 9;
const CELL = 36;
const SHIRT =
  "M400 230 Q540 300 680 230 L860 300 L930 470 L820 510 L790 455 L790 880 L290 880 L290 455 L260 510 L150 470 L220 300 Z";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const ZoomPattern: React.FC = () => {
  const f = useCurrentFrame();
  const zoom = interpolate(f, [8, 135], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const S = Math.exp(Math.log(12) * (1 - zoom)); // 12倍 → 1倍
  const fadeIn = interpolate(f, [0, 14], [0, 1], clamp);
  const fadeOut = interpolate(f, [160, 179], [1, 0], clamp);

  const cells = [];
  const half = (N - 1) / 2;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const gx = i - half;
      const gy = j - half;
      const d = Math.hypot(gx, gy);
      const x = CX + gx * CELL;
      const y = CY + gy * CELL;
      const start = 6 + d * 16;
      const draw = interpolate(f, [start, start + 14], [0, 1], clamp);
      const fill = interpolate(f, [start + 10, start + 20], [0, 1], clamp);
      if (draw <= 0) continue;
      const pulse = 0.82 + 0.18 * Math.sin(f * 0.12 - d * 0.7);
      const tilt = (random(`t${i}-${j}`) - 0.5) * 10;
      const isDot = (i + j) % 2 === 1;
      const r = CELL * 0.36 * pulse;
      const col = isDot ? PAPER : RED;
      const shape = isDot ? (
        <circle cx={0} cy={0} r={r * 0.7} />
      ) : (
        <path d={`M0 ${-r} L${r} 0 L0 ${r} L${-r} 0 Z`} />
      );
      cells.push(
        <g key={`${i}-${j}`} transform={`translate(${x} ${y}) rotate(${tilt + (1 - draw) * 45})`}>
          <g fill={col} opacity={fill}>{shape}</g>
          <g fill="none" stroke={col} strokeWidth={1.2} pathLength={1} strokeDasharray={1}
             strokeDashoffset={1 - draw} opacity={1 - fill * 0.9}>
            {isDot ? <circle cx={0} cy={0} r={r * 0.7} pathLength={1} /> : <path pathLength={1} d={`M0 ${-r} L${r} 0 L0 ${r} L${-r} 0 Z`} />}
          </g>
        </g>
      );
    }
  }

  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080}>
        <g transform={`translate(540 540) scale(${S}) translate(${-CX} ${-CY})`}>
          {/* Tシャツ：寄っているあいだは黒い地にしか見えず、引くと形がわかる */}
          <path d={SHIRT} fill={INK} />
          {cells}
        </g>
        <rect width={1080} height={1080} fill={PAPER} opacity={1 - fadeIn * fadeOut} />
      </svg>
    </AbsoluteFill>
  );
};
