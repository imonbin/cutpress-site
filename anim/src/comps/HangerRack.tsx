import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";
import { LOGO_D, LOGO_VIEW } from "../logoPath";

// ハンガーラック：仕上がったTシャツがハンガーにかかって横に流れていく。
// レールが動いて止まるたびに、シャツが振り子のようにゆれて落ち着く
// （横スクロール・止まって動くリズム・振り子の物理で動かす）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const RAIL_Y = 230;
const GAP = 440; // シャツの間かく
const S = 0.66; // シャツの大きさ
// HeatPress と同じTシャツの形（えりの中心 540,260 を原点に寄せて使う）
const SHIRT = "M360 300 L460 260 Q540 310 620 260 L720 300 L820 420 L730 470 L700 430 L700 840 L380 840 L380 430 L350 470 L260 420 Z";
const SAND = "#D8CDB8";
const MOSS = "#55624A";

// レールが動く時間（3回動いて止まる）
const MOVES = [
  [26, 60],
  [84, 118],
  [142, 176],
] as const;

const railOffset = (t: number) => {
  let off = 0;
  for (const [a, b] of MOVES) {
    off += GAP * interpolate(t, [a, b], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  }
  return off;
};

// 胸の柄（原点は胸の中心）
const Mark: React.FC<{ kind: number; color: string }> = ({ kind, color }) => {
  switch (kind) {
    case 0:
      return <circle cx={0} cy={0} r={52} fill={color} />;
    case 1:
      return <path d="M14 -70 L-40 8 L-4 8 L-16 70 L42 -14 L6 -14 Z" fill={color} />;
    case 2: {
      const pts = [];
      for (let k = 0; k < 10; k++) {
        const r = k % 2 === 0 ? 62 : 26;
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        pts.push(`${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`);
      }
      return <polygon points={pts.join(" ")} fill={color} />;
    }
    case 3:
      return <path d="M0 -64 C26 -26 44 0 44 22 C44 48 24 64 0 64 C-24 64 -44 48 -44 22 C-44 0 -26 -26 0 -64 Z" fill={color} />;
    case 4:
      return (
        <g fill={color}>
          <circle cx={26} cy={-26} r={22} />
          <path d="M-70 50 L-22 -14 L6 20 L26 -2 L70 50 Z" />
        </g>
      );
    default: {
      const w = 210;
      const k = w / LOGO_VIEW.w;
      return (
        <g transform={`scale(${k}) translate(${-LOGO_VIEW.x - LOGO_VIEW.w / 2} ${-LOGO_VIEW.y - LOGO_VIEW.h / 2})`}>
          <path d={LOGO_D} fill={color} />
        </g>
      );
    }
  }
};

type Shirt = { body: string; mark: number; ink: string; outline?: boolean };
// i = 0 が最初に真ん中、i = 3 が最後に真ん中（ロゴ入り）
const SHIRTS: Record<number, Shirt> = {
  [-2]: { body: MOSS, mark: 0, ink: PAPER },
  [-1]: { body: SAND, mark: 1, ink: INK },
  0: { body: PAPER, mark: 0, ink: RED, outline: true },
  1: { body: RED, mark: 2, ink: PAPER },
  2: { body: SAND, mark: 4, ink: RED },
  3: { body: INK, mark: 5, ink: PAPER },
  4: { body: MUTED, mark: 3, ink: PAPER },
  5: { body: PAPER, mark: 1, ink: INK, outline: true },
};
const IDS = [-2, -1, 0, 1, 2, 3, 4, 5];

// 振り子：レールの加速にひっぱられてゆれ、少しずつ落ち着く
const SUB = 4;
const swingAt = (frame: number, i: number) => {
  const g = 0.036 * (1 + (random(`len-${i}`) - 0.5) * 0.3); // g/L（シャツごとに少しちがう）
  const drive = 0.0016 * (1 + (random(`drv-${i}`) - 0.5) * 0.4);
  const c = 0.075;
  let th = 0;
  let w = 0;
  const dt = 1 / SUB;
  const n = Math.max(0, Math.floor(frame * SUB));
  for (let k = 0; k < n; k++) {
    const t = k * dt;
    const acc = (railOffset(t + dt) - 2 * railOffset(t) + railOffset(t - dt)) / (dt * dt);
    // レールは左へ動く（x が減る）ので、加速の向きは -acc
    const alpha = -g * Math.sin(th) - c * w + drive * acc * Math.cos(th);
    w += alpha * dt;
    th += w * dt;
  }
  return { th, w };
};

const ShirtOnHanger: React.FC<{ s: Shirt; th: number; w: number }> = ({ s, th, w }) => {
  const deg = (th * 180) / Math.PI;
  const skew = Math.max(-8, Math.min(8, -w * 140)); // すそが少し遅れてついてくる
  return (
    <g transform={`rotate(${deg})`}>
      {/* フック */}
      <path d="M0 62 L0 30 Q0 8 -14 2 Q-28 -4 -24 -16 Q-18 -30 0 -22" fill="none" stroke={INK} strokeWidth={7} strokeLinecap="round" />
      {/* シャツ */}
      <g transform={`translate(0 ${62 + 10}) skewX(${skew}) scale(${S}) translate(-540 -260)`}>
        <path d={SHIRT} fill={INK} opacity={0.1} transform="translate(14 18)" />
        <path d={SHIRT} fill={s.body} stroke={s.outline ? INK : "none"} strokeWidth={s.outline ? 6 : 0} strokeLinejoin="round" />
        <path d="M460 260 Q540 310 620 260" fill="none" stroke={INK} strokeWidth={6} opacity={0.25} />
        <g transform="translate(540 500)">
          <g transform={`scale(${1 / S * 0.62})`}>
            <Mark kind={s.mark} color={s.ink} />
          </g>
        </g>
      </g>
      {/* ハンガーの肩 */}
      <path d="M-128 100 L0 60 L128 100" fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
};

export const HangerRack: React.FC = () => {
  const f = useCurrentFrame();
  const fade = Math.min(
    interpolate(f, [0, 16], [0, 1], clamp),
    interpolate(f, [190, 209], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) }),
  );
  const off = railOffset(f);
  // 最後に少しだけ寄る
  const zoom = interpolate(f, [176, 205], [1, 1.04], { ...clamp, easing: Easing.inOut(Easing.quad) });

  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <AbsoluteFill style={{ opacity: fade }}>
        <svg viewBox="0 0 1080 1080" width={1080} height={1080}>
          {/* 床 */}
          <rect x={0} y={860} width={1080} height={220} fill={SAND} opacity={0.45} />
          <rect x={0} y={858} width={1080} height={4} fill={INK} opacity={0.12} />
          <g transform={`translate(540 540) scale(${zoom}) translate(-540 -540)`}>
            {/* 床の影 */}
            {IDS.map((i) => {
              const x = 540 + i * GAP - off;
              if (x < -400 || x > 1480) return null;
              const { th } = swingAt(f, i);
              return <ellipse key={`sh-${i}`} cx={x + Math.sin(th) * 420} cy={905} rx={150} ry={16} fill={INK} opacity={0.1} />;
            })}
            {/* レール */}
            <rect x={-60} y={RAIL_Y - 7} width={1200} height={14} rx={7} fill={INK} />
            {IDS.map((i) => {
              const x = 540 + i * GAP - off;
              if (x < -400 || x > 1480) return null;
              const { th, w } = swingAt(f, i);
              return (
                <g key={i} transform={`translate(${x} ${RAIL_Y + 2})`}>
                  <ShirtOnHanger s={SHIRTS[i]} th={th} w={w} />
                </g>
              );
            })}
            {/* レールの上をすべる小さな光 */}
            <rect x={-60} y={RAIL_Y - 5} width={1200} height={3} rx={2} fill={PAPER} opacity={0.18} />
          </g>
        </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
