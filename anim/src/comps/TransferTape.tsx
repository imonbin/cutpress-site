import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 転写シートでまとめて運ぶ：カス取りが終わったバラバラの小さなパーツに
// 透明な転写シートを貼り、そのまま持ち上げる。パーツは画面の真ん中に
// とどまったまま、下の机が横に流れて（カメラの横移動）Tシャツが来る。
// そっと置いて、転写シートを丸めるようにはがすと、柄だけが残る。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const C = 540;
const MUSTARD = "#D9A441";
const CREAM = "#F1E6CF";
const SHIRT = "#2F4A5C";
const LINER = "#D9E0E4";
const PAN = 780; // 台紙からTシャツまでの距離

// テープの範囲（デザイン中心からの相対座標）
const TX0 = -235;
const TX1 = 235;
const TY0 = -215;
const TY1 = 200;

// 太陽のまわりの小さな光（ばらばらのパーツ）
const RAYS = Array.from({ length: 10 }).map((_, k) => {
  const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
  return { a: (a * 180) / Math.PI, x: Math.cos(a) * 98, y: -70 + Math.sin(a) * 98 };
});

const Design: React.FC<{ mono?: string }> = ({ mono }) => (
  <g>
    <circle cx={0} cy={-70} r={58} fill={mono ?? MUSTARD} />
    {RAYS.map((r, k) => (
      <rect
        key={k}
        x={-7}
        y={-17}
        width={14}
        height={34}
        rx={7}
        fill={mono ?? MUSTARD}
        transform={`translate(${r.x} ${r.y}) rotate(${r.a + 90})`}
      />
    ))}
    <path d="M-185 120 Q-95 20 -5 120 Z" fill={mono ?? RED} />
    <path d="M-60 120 Q60 -10 185 120 Z" fill={mono ?? RED} />
    <path
      d="M-180 152 Q-135 132 -90 152 T0 152 T90 152 T180 152"
      fill="none"
      stroke={mono ?? CREAM}
      strokeWidth={14}
      strokeLinecap="round"
    />
    {[-150, -105, 105, 150].map((x, k) => (
      <circle key={k} cx={x} cy={-140 + (k % 2) * 36} r={9} fill={mono ?? RED} />
    ))}
  </g>
);

const SHIRT_D =
  "M-125 -310 Q0 -235 125 -310 L300 -240 L395 -60 L278 -16 L266 340 L-266 340 L-278 -16 L-395 -60 L-300 -240 Z";

export const TransferTape: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 18], [0, 1], clamp);
  const fadeOut = interpolate(f, [222, 240], [1, 0], clamp);

  // 1) 転写シートを左から貼る
  const tapeW = interpolate(f, [24, 62], [0, TX1 - TX0], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const sqOp = interpolate(f, [20, 26, 60, 68], [0, 1, 1, 0], clamp);

  // 2) 持ち上げる → 運ぶ → 置く
  const h = interpolate(f, [70, 92, 140, 162], [0, 1, 1, 0], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const pan = interpolate(f, [90, 144], [0, PAN], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const sway = Math.sin(interpolate(f, [90, 150], [0, Math.PI * 2], clamp)) * 2.2 * h;
  const lift = 1 + 0.07 * h;

  // 3) はがす（右から左へ丸めていく）
  const peelP = interpolate(f, [170, 208], [TX1, TX0], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const rollOp = interpolate(f, [168, 174, 204, 214], [0, 1, 1, 0], clamp);
  const peeling = f >= 168;
  const tapeRight = peeling ? peelP : TX0 + tapeW;
  const tapeOn = tapeRight - TX0 > 1;
  const rollR = 13 + interpolate(f, [170, 208], [0, 9], clamp);

  // 置いたあとのしずかな手ざわり（すこしだけ馴染む）
  const settle = interpolate(f, [208, 222], [0, 1], clamp);

  const worldX = -pan;

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation={3 + 10 * h} />
          </filter>
          <pattern id="grid" width={24} height={24} patternUnits="userSpaceOnUse">
            <path d="M24 0 L0 0 L0 24" fill="none" stroke={INK} strokeOpacity={0.09} strokeWidth={1} />
          </pattern>
          <linearGradient id="roll" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity={0.15} />
            <stop offset="0.45" stopColor="#fff" stopOpacity={0.85} />
            <stop offset="1" stopColor="#C9BFA8" stopOpacity={0.7} />
          </linearGradient>
          <clipPath id="tapeClip">
            <rect x={TX0} y={TY0} width={Math.max(0, tapeRight - TX0)} height={TY1 - TY0} />
          </clipPath>
        </defs>

        {/* 机（カメラが横に動くと一緒に流れる） */}
        <g transform={`translate(${worldX} 0)`}>
          <g opacity={0.08}>
            {Array.from({ length: 260 }).map((_, k) => (
              <circle
                key={k}
                cx={-200 + random(`dx${k}`) * 2100}
                cy={random(`dy${k}`) * 1080}
                r={1 + random(`dr${k}`) * 1.8}
                fill={INK}
              />
            ))}
          </g>

          {/* 台紙（つるつるの剥離紙） */}
          <g transform={`translate(${C} ${C})`}>
            <rect x={-290} y={-262} width={580} height={524} rx={10} fill={INK} opacity={0.08} transform="translate(8 10)" />
            <rect x={-290} y={-262} width={580} height={524} rx={10} fill={LINER} />
            <rect x={-290} y={-262} width={580} height={524} rx={10} fill="url(#grid)" />
            {/* パーツがはがれたあとのうっすらした跡 */}
            <g opacity={0.05 * h + (f > 92 ? 0.05 : 0)}>
              <Design mono={INK} />
            </g>
          </g>

          {/* Tシャツ */}
          <g transform={`translate(${C + PAN} ${C + 30})`}>
            <path d={SHIRT_D} fill={INK} opacity={0.1} transform="translate(10 14)" />
            <path d={SHIRT_D} fill={SHIRT} />
            <path d="M-125 -310 Q0 -235 125 -310" fill="none" stroke="#24394A" strokeWidth={16} strokeLinecap="round" />
            <path d="M-278 -16 L-266 60 M278 -16 L266 60" stroke="#24394A" strokeWidth={3} opacity={0.6} />
          </g>
        </g>

        {/* 持ち上げたときの影 */}
        <g
          filter="url(#soft)"
          opacity={0.1 + 0.12 * h}
          transform={`translate(${C + 6 + 30 * h} ${C + 8 + 44 * h}) rotate(${sway}) scale(${lift})`}
        >
          {tapeOn && <rect x={TX0} y={TY0} width={tapeRight - TX0} height={TY1 - TY0} fill={INK} opacity={0.35} />}
          <Design mono={INK} />
        </g>

        {/* パーツと転写シート（いつも画面の真ん中） */}
        <g transform={`translate(${C} ${C}) rotate(${sway}) scale(${lift})`}>
          <g opacity={1 - 0.08 * settle}>
            <Design />
          </g>
          {tapeOn && (
            <g clipPath="url(#tapeClip)">
              <rect x={TX0} y={TY0} width={TX1 - TX0} height={TY1 - TY0} fill="#FFFFFF" opacity={0.2} />
              <rect x={TX0} y={TY0} width={TX1 - TX0} height={TY1 - TY0} fill="url(#grid)" />
              <rect
                x={TX0}
                y={TY0}
                width={TX1 - TX0}
                height={TY1 - TY0}
                fill="none"
                stroke="#C9BFA8"
                strokeWidth={3}
                opacity={0.8}
              />
              {/* 斜めのつや */}
              <path
                d={`M${TX0 + 60} ${TY0} L${TX0 + 150} ${TY0} L${TX0 + 20} ${TY1} L${TX0 - 70} ${TY1} Z`}
                fill="#fff"
                opacity={0.18 + 0.12 * h}
              />
            </g>
          )}

          {/* 貼るときのヘラ */}
          {sqOp > 0 && !peeling && (
            <g opacity={sqOp} transform={`translate(${TX0 + tapeW + 10} 0)`}>
              <rect x={-12} y={TY0 - 30} width={24} height={TY1 - TY0 + 60} rx={12} fill={INK} opacity={0.12} transform="translate(8 8)" />
              <rect x={-12} y={TY0 - 30} width={24} height={TY1 - TY0 + 60} rx={12} fill={RED} />
              <rect x={-4} y={TY0 - 18} width={5} height={TY1 - TY0 + 36} rx={2.5} fill="#fff" opacity={0.25} />
            </g>
          )}

          {/* はがしているテープの巻き */}
          {peeling && rollOp > 0 && (
            <g opacity={rollOp}>
              <rect
                x={peelP - 2}
                y={TY0 - 4}
                width={rollR * 2 + 10}
                height={TY1 - TY0 + 8}
                rx={rollR}
                fill={INK}
                opacity={0.12}
                transform="translate(10 6)"
              />
              <rect
                x={peelP - 2}
                y={TY0 - 4}
                width={rollR * 2}
                height={TY1 - TY0 + 8}
                rx={rollR}
                fill="url(#roll)"
                stroke="#C9BFA8"
                strokeWidth={2}
              />
            </g>
          )}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
