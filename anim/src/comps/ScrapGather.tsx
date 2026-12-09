import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, SIZE } from "../brand";

// カスが集まって：ちらばった小さなシートの切れはしがふわりと集まり、稲妻の形になる（パーティクル）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// 稲妻の形（1080×1080 の座標）
const BOLT: [number, number][] = [
  [600, 160], [760, 160], [640, 450], [800, 450], [430, 930], [520, 580], [330, 580],
];
const BOLT_D = "M" + BOLT.map(([x, y]) => `${x} ${y}`).join(" L") + " Z";

const inside = (x: number, y: number) => {
  let c = false;
  for (let i = 0, j = BOLT.length - 1; i < BOLT.length; j = i++) {
    const [xi, yi] = BOLT[i];
    const [xj, yj] = BOLT[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

const STEP = 30;
type P = { tx: number; ty: number; sx: number; sy: number; rot: number; start: number; bend: number; tone: number; kind: number };
const PARTS: P[] = [];
for (let y = 0; y < SIZE; y += STEP) {
  for (let x = 0; x < SIZE; x += STEP) {
    const cx = x + STEP / 2;
    const cy = y + STEP / 2;
    if (!inside(cx, cy)) continue;
    const k = PARTS.length;
    const ang = random(`a${k}`) * Math.PI * 2;
    const dist = 380 + random(`d${k}`) * 260;
    PARTS.push({
      tx: cx,
      ty: cy,
      sx: 540 + Math.cos(ang) * dist,
      sy: 540 + Math.sin(ang) * dist,
      rot: (random(`r${k}`) - 0.5) * 540,
      // 上の方から順に集まりやすく、少しばらつかせる
      start: 12 + (cy / SIZE) * 36 + random(`s${k}`) * 24,
      bend: (random(`b${k}`) - 0.5) * 260,
      tone: random(`t${k}`),
      kind: Math.floor(random(`k${k}`) * 3),
    });
  }
}
const FLY = 46;

// 切れはしの形：四角・細い短冊・三角
const Scrap: React.FC<{ kind: number; s: number; fill: string }> = ({ kind, s, fill }) => {
  if (kind === 1) return <rect x={-s / 2} y={-s / 4} width={s} height={s / 2} rx={2} fill={fill} />;
  if (kind === 2) return <path d={`M${-s / 2} ${s / 2} L0 ${-s / 2} L${s / 2} ${s / 2} Z`} fill={fill} />;
  return <rect x={-s / 2} y={-s / 2} width={s} height={s} rx={3} fill={fill} />;
};

export const ScrapGather: React.FC = () => {
  const f = useCurrentFrame();
  const fadeIn = interpolate(f, [0, 18], [0, 1], clamp);
  const fadeOut = interpolate(f, [158, 178], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) });
  // 全部集まったら、切れはしが一枚のきれいな形に入れかわる
  const merge = interpolate(f, [124, 142], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const breathe = 1 + 0.025 * Math.sin(interpolate(f, [138, 172], [0, Math.PI], clamp));
  // 形の下に落ちる影
  const shadow = interpolate(f, [126, 144], [0, 1], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        <defs>
          <filter id="paper-grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={7} />
            <feColorMatrix values="0 0 0 0 0.09  0 0 0 0 0.09  0 0 0 0 0.1  0 0 0 0.07 0" />
          </filter>
        </defs>
        <rect width={SIZE} height={SIZE} filter="url(#paper-grain)" />
        <g opacity={fadeIn * fadeOut}>
          <g transform={`translate(540 545) scale(${breathe}) translate(-540 -545)`}>
            {/* 集まった形の影 */}
            <path d={BOLT_D} fill={INK} opacity={0.12 * shadow} transform="translate(14 16)" />
            {PARTS.map((p, i) => {
              const t = interpolate(f, [p.start, p.start + FLY], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
              const drift = (1 - t) * 14;
              const wob = Math.sin(f / 18 + i) * drift;
              const wob2 = Math.cos(f / 23 + i * 1.7) * drift;
              // 曲がりながら飛ぶ
              const nx = -(p.ty - p.sy);
              const ny = p.tx - p.sx;
              const nl = Math.hypot(nx, ny) || 1;
              const arc = Math.sin(t * Math.PI) * p.bend;
              const x = p.sx + (p.tx - p.sx) * t + (nx / nl) * arc + wob;
              const y = p.sy + (p.ty - p.sy) * t + (ny / nl) * arc + wob2;
              const rot = p.rot * (1 - t) + Math.sin(f / 30 + i) * 20 * (1 - t);
              const s = interpolate(t, [0, 1], [18, 24]);
              const kind = p.kind;
              const fill = p.tone < 0.12 ? "#8f3520" : RED;
              return (
                <g key={i} transform={`translate(${x} ${y}) rotate(${rot})`} opacity={1 - merge}>
                  <Scrap kind={kind} s={s} fill={fill} />
                </g>
              );
            })}
            {/* 最後はきれいな一枚の形に */}
            <path d={BOLT_D} fill={RED} opacity={merge} />
          </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
};
