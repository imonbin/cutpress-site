import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 光と影：赤いシートに刃が入り、形がぬけて穴があく。
// シートが少し浮いて、光がぐるりと回ると、穴を通った光が
// 下の紙の上を動きまわる（影絵・光源の移動・やわらかい影）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const C = 540;
const SW = 700;
const SH = 490;
const SX = C - SW / 2;
const SY = C - SH / 2;
const LIGHT = "#FFEBBE";
const SHADOW = "#4A2E22";

const star = (() => {
  const pts: string[] = [];
  for (let k = 0; k < 10; k++) {
    const r = k % 2 === 0 ? 70 : 30;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    pts.push(`${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r + 6).toFixed(1)}`);
  }
  return `M${pts.join(" L")} Z`;
})();

// 穴の形（中心が 0,0）
const SHAPES = [
  "M-60 0 A60 60 0 1 0 60 0 A60 60 0 1 0 -60 0 Z",
  "M0 -64 L62 46 L-62 46 Z",
  star,
  "M0 56 C-78 2 -66 -60 -33 -60 C-13 -60 0 -46 0 -33 C0 -46 13 -60 33 -60 C66 -60 78 2 0 56 Z",
  "M0 -68 C22 -32 52 -2 52 24 C52 54 27 68 0 68 C-27 68 -52 54 -52 24 C-52 -2 -22 -32 0 -68 Z",
  "M16 -70 L-42 8 L-4 8 L-20 70 L42 -14 L4 -14 Z",
];

const HOLES = [
  { x: C - 220, y: C - 112, s: 0 },
  { x: C, y: C - 112, s: 2 },
  { x: C + 220, y: C - 112, s: 4 },
  { x: C + 220, y: C + 112, s: 5 },
  { x: C, y: C + 112, s: 3 },
  { x: C - 220, y: C + 112, s: 1 },
];

const CUT0 = 20;
const CUT_GAP = 13;
const cutAt = (k: number) => CUT0 + k * CUT_GAP;

export const LightCut: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 18], [0, 1], clamp);
  const fadeOut = interpolate(f, [222, 240], [1, 0], clamp);

  // シートの浮き具合（0=ほぼ紙の上、1=高く浮く）
  const h = interpolate(f, [100, 130, 196, 222], [0.12, 1, 1, 0.45], {
    ...clamp,
    easing: Easing.inOut(Easing.sin),
  });
  // 光の向き（中心から見た光の方向）。左上からはじまり、ぐるりと回る
  const phi = interpolate(f, [0, 110, 205, 240], [-2.3, -2.3, -2.3 + Math.PI * 1.55, -2.3 + Math.PI * 1.62], {
    ...clamp,
    easing: Easing.inOut(Easing.sin),
  });
  const len = 14 + 190 * h;
  const ox = -Math.cos(phi) * len;
  const oy = -Math.sin(phi) * len;
  const blur = 2 + 7 * h;
  const lift = 1 + 0.035 * h;

  // 光が当たる側を明るく
  const gx1 = 0.5 + Math.cos(phi) * 0.5;
  const gy1 = 0.5 + Math.sin(phi) * 0.5;
  const glowX = C + Math.cos(phi) * 520;
  const glowY = C + Math.sin(phi) * 520;

  const open = HOLES.map((_, k) =>
    interpolate(f, [cutAt(k) + 12, cutAt(k) + 16], [0, 1], clamp),
  );

  const holeShapes = (fill: string) =>
    HOLES.map((p, k) =>
      open[k] > 0 ? (
        <path key={k} d={SHAPES[p.s]} transform={`translate(${p.x} ${p.y})`} fill={fill} opacity={open[k]} />
      ) : null,
    );

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <mask id="holes" maskUnits="userSpaceOnUse" x={0} y={0} width={1080} height={1080}>
            <rect x={0} y={0} width={1080} height={1080} fill="#fff" />
            {holeShapes("#000")}
          </mask>
          <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation={blur} />
          </filter>
          <radialGradient id="glow" cx={glowX} cy={glowY} r={900} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={LIGHT} stopOpacity={0.9} />
            <stop offset="1" stopColor={LIGHT} stopOpacity={0} />
          </radialGradient>
          <linearGradient id="sheetLight" x1={gx1} y1={gy1} x2={1 - gx1} y2={1 - gy1}>
            <stop offset="0" stopColor="#fff" stopOpacity={0.14} />
            <stop offset="1" stopColor={INK} stopOpacity={0.14} />
          </linearGradient>
        </defs>

        {/* 下の紙：光のぬくもりと、細かな紙の粒 */}
        <rect x={0} y={0} width={1080} height={1080} fill="url(#glow)" />
        <g opacity={0.07}>
          {Array.from({ length: 160 }).map((_, k) => (
            <circle key={k} cx={random(`gx${k}`) * 1080} cy={random(`gy${k}`) * 1080} r={1 + random(`gr${k}`) * 1.6} fill={INK} />
          ))}
        </g>

        {/* シートの影（穴の形に光がぬける） */}
        <g filter="url(#soft)" transform={`translate(${ox} ${oy})`}>
          <rect x={SX} y={SY} width={SW} height={SH} rx={14} fill={SHADOW} opacity={0.3 - h * 0.1} mask="url(#holes)" />
          <g opacity={0.6 + 0.4 * h}>{holeShapes(LIGHT)}</g>
        </g>

        {/* シート本体（浮くと少し手前に来る） */}
        <g transform={`translate(${C} ${C}) scale(${lift}) translate(${-C} ${-C})`}>
        <g mask="url(#holes)">
          <rect x={SX} y={SY} width={SW} height={SH} rx={14} fill={RED} />
          <rect x={SX} y={SY} width={SW} height={SH} rx={14} fill="url(#sheetLight)" />
        </g>
        <rect x={SX} y={SY} width={SW} height={SH} rx={14} fill="none" stroke={INK} strokeOpacity={0.12} strokeWidth={2} />
        </g>

        {/* 刃がなぞる切れ目と、ぬけて浮かぶカス */}
        {HOLES.map((p, k) => {
          const t = cutAt(k);
          const draw = interpolate(f, [t, t + 12], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
          if (draw <= 0) return null;
          const lineOp = interpolate(f, [t + 12, t + 16], [1, 0], clamp);
          const u = interpolate(f, [t + 12, t + 34], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
          const pieceOp = interpolate(u, [0, 0.1, 0.7, 1], [0, 1, 1, 0]);
          const rise = u * 40;
          const sc = 1 + u * 0.12;
          const rot = (random(`r${k}`) - 0.5) * 24 * u;
          return (
            <g key={k}>
              {lineOp > 0 && (
                <path
                  d={SHAPES[p.s]}
                  transform={`translate(${p.x} ${p.y})`}
                  fill="none"
                  stroke={PAPER}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  pathLength={1}
                  strokeDasharray={`${draw} 1`}
                  opacity={lineOp * 0.9}
                />
              )}
              {pieceOp > 0 && (
                <g opacity={pieceOp}>
                  <path
                    d={SHAPES[p.s]}
                    transform={`translate(${p.x + 10 + rise * 0.6} ${p.y + 14 + rise * 0.4}) scale(${sc})`}
                    fill={INK}
                    opacity={0.16}
                  />
                  <path
                    d={SHAPES[p.s]}
                    transform={`translate(${p.x - rise * 0.3} ${p.y - rise}) rotate(${rot}) scale(${sc})`}
                    fill={RED}
                  />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
