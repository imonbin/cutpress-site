import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { PAPER } from "../brand";

// 半分ずつの形：デザイン案 046 を動かす。
// チャコールの布の上に、クリームの丸とバーミリオンの正方形が並ぶ。
// 刃が上から下へそれぞれの真ん中に線を引き、4つの半分に分かれる。
// 内側の半分どうしはカスのようにふわりと持ち上がって飛んでいき、
// 残った外側の半分が寄ってきて、細いすき間をはさんだ1つの形になる。
// 最後に、なくなった半分が点線で一瞬だけ浮かび、消えていく。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

export const HALF_PAIR_FRAMES = 240;

const CHARCOAL = "#2E2F31";
const CREAM = "#EFE7D4";
const VERMILION = "#D4472C";

const H = 420;
const R = H / 2;
const TOP = 330;
const CY = TOP + R;
const GAP = 28;

// はじめの位置
const C0 = 310; // 丸の中心 x
const S0 = 560; // 正方形の左端 x
// 最後の位置
const C1 = 540 - GAP / 2; // 半円の平らな辺
const S1 = 540 + GAP / 2; // 長方形の左端
const MOVE = C1 - C0; // 216

const CUT1 = [30, 62] as const;
const CUT2 = [52, 84] as const;

const leftHalfCircle = (cx: number) => `M${cx},${CY - R} A${R},${R} 0 0 0 ${cx},${CY + R} Z`;
const rightHalfCircle = (cx: number) => `M${cx},${CY - R} A${R},${R} 0 0 1 ${cx},${CY + R} Z`;

const Blade: React.FC<{ x: number; y: number; alpha: number }> = ({ x, y, alpha }) => (
  <g transform={`translate(${x},${y})`} opacity={alpha}>
    <path d="M0,0 L-10,-34 L10,-34 Z" fill={PAPER} />
    <rect x={-10} y={-96} width={20} height={62} rx={4} fill="#9A9890" />
  </g>
);

export const HalfPair: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(f, [0, 24], [0, 1], clamp);
  const fadeOut = interpolate(f, [212, 238], [1, 0], clamp);

  // 刃の線（上から下へ）
  const t1 = interpolate(f, CUT1, [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const t2 = interpolate(f, CUT2, [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const bladeA1 = interpolate(f, [CUT1[0] - 8, CUT1[0], CUT1[1], CUT1[1] + 8], [0, 1, 1, 0], clamp);
  const bladeA2 = interpolate(f, [CUT2[0] - 8, CUT2[0], CUT2[1], CUT2[1] + 8], [0, 1, 1, 0], clamp);
  const lineFade = interpolate(f, [92, 104], [1, 0], clamp);

  // 切れたあと、半分どうしが少しだけ離れる
  const part = spring({ frame: f - 88, fps, config: { damping: 11, stiffness: 140 } }) * 10;

  // 内側の半分：持ち上がって（影がついて）上へ飛んでいく
  const liftA = interpolate(f, [104, 118], [0, 1], { ...clamp, easing: ease });
  const flyA = interpolate(f, [116, 150], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  const liftB = interpolate(f, [112, 126], [0, 1], { ...clamp, easing: ease });
  const flyB = interpolate(f, [124, 158], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });

  // 外側の半分が寄ってくる
  const slide = interpolate(f, [140, 178], [0, 1], { ...clamp, easing: ease });
  const settle = spring({ frame: f - 176, fps, config: { damping: 10, stiffness: 180 } });
  const bump = (1 - settle) * (f >= 176 ? 4 : 0);

  const cx = C0 - part * (1 - slide) + MOVE * slide;
  const sx = S0 + 2 * R + part * (1 - slide) - MOVE * slide; // 長方形の右端
  const cxNow = cx - (f >= 176 ? bump : 0);
  const sxNow = sx + (f >= 176 ? bump : 0);

  // なくなった半分の点線
  const ghost = interpolate(f, [182, 194, 204, 214], [0, 0.55, 0.55, 0], clamp);

  const innerA = (() => {
    const s = 1 + 0.08 * liftA;
    const x = C0 + part;
    const mx = x + R / 2;
    const dx = -60 * flyA;
    const dy = -14 * liftA - 760 * flyA;
    const rot = -18 * flyA;
    return { transform: `translate(${mx + dx},${CY + dy}) rotate(${rot}) scale(${s}) translate(${-mx},${-CY})`, shadow: liftA, x };
  })();
  const innerB = (() => {
    const s = 1 + 0.08 * liftB;
    const x = S0 - part;
    const mx = x + R / 2;
    const dx = 60 * flyB;
    const dy = -14 * liftB - 760 * flyB;
    const rot = 18 * flyB;
    return { transform: `translate(${mx + dx},${CY + dy}) rotate(${rot}) scale(${s}) translate(${-mx},${-CY})`, shadow: liftB, x };
  })();

  // 全体がごくゆっくり呼吸するように寄る
  const zoom = interpolate(f, [0, 240], [1.0, 1.05], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: "#1E1F21" }}>
      <AbsoluteFill style={{ opacity: fadeIn * fadeOut }}>
        <svg width={1080} height={1080} viewBox="0 0 1080 1080">
          <defs>
            <filter id="hp-grain" x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={46} />
              <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.06 0" />
            </filter>
            <filter id="hp-shadow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation={14} />
            </filter>
          </defs>
          <rect width={1080} height={1080} fill={CHARCOAL} />
          <rect width={1080} height={1080} filter="url(#hp-grain)" />

          <g transform={`translate(540,540) scale(${zoom}) translate(-540,-540)`}>
            {/* 外側の半分（残るほう） */}
            <path d={leftHalfCircle(cxNow)} fill={CREAM} />
            <rect x={sxNow - R} y={TOP} width={R} height={H} fill={VERMILION} />

            {/* なくなった半分の点線 */}
            {ghost > 0 && (
              <g opacity={ghost} fill="none" stroke={PAPER} strokeWidth={3} strokeDasharray="4 12" strokeLinecap="round">
                <path d={`M${cxNow},${CY - R} A${R},${R} 0 0 1 ${cxNow},${CY + R}`} />
                <path d={`M${sxNow - R},${TOP} H${sxNow - 2 * R} V${TOP + H} H${sxNow - R}`} />
              </g>
            )}

            {/* 内側の半分（飛んでいくほう） */}
            <g transform={innerA.transform} opacity={interpolate(flyA, [0.7, 1], [1, 0], clamp)}>
              <path
                d={rightHalfCircle(innerA.x)}
                fill="#000"
                opacity={0.45 * innerA.shadow}
                filter="url(#hp-shadow)"
                transform={`translate(${16 * innerA.shadow},${26 * innerA.shadow})`}
              />
              <path d={rightHalfCircle(innerA.x)} fill={CREAM} />
            </g>
            <g transform={innerB.transform} opacity={interpolate(flyB, [0.7, 1], [1, 0], clamp)}>
              <rect
                x={innerB.x}
                y={TOP}
                width={R}
                height={H}
                fill="#000"
                opacity={0.45 * innerB.shadow}
                filter="url(#hp-shadow)"
                transform={`translate(${16 * innerB.shadow},${26 * innerB.shadow})`}
              />
              <rect x={innerB.x} y={TOP} width={R} height={H} fill={VERMILION} />
            </g>

            {/* 刃の線 */}
            <g opacity={lineFade} stroke={CHARCOAL} strokeWidth={4} strokeLinecap="round">
              {t1 > 0 && <line x1={C0} y1={TOP - 20} x2={C0} y2={TOP - 20 + (H + 40) * t1} />}
              {t2 > 0 && <line x1={S0 + R} y1={TOP - 20} x2={S0 + R} y2={TOP - 20 + (H + 40) * t2} />}
            </g>
            <Blade x={C0} y={TOP - 20 + (H + 40) * t1} alpha={bladeA1} />
            <Blade x={S0 + R} y={TOP - 20 + (H + 40) * t2} alpha={bladeA2} />
          </g>
        </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
