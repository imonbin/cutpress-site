import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 反転して切る：熱で貼るシートは裏側から刃を入れるので、柄を左右反転して切る。
// 裏から見た「さかさまの柄」を切ってカス取りし、シートを3Dでくるりと裏返すと
// 正しい向きの柄があらわれる。そのままTシャツの胸に置き、透明フィルムをはがして終わる
// （CSSの3D回転・両面カード・ななめのカス取り）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

const CARD = 640; // カードの大きさ（px）
const HALF = CARD / 2;
const CARRIER = "#E9E4DA";
const SHIRT = "#2B3A48";

// 波の帯（上の線を sin で作り、同じ形で少し下にずらして閉じる）
const wave = (x0: number, x1: number, y: number, amp: number, th: number, ph: number) => {
  const n = 24;
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const yy = y + amp * Math.sin((i / n) * Math.PI * 4 + ph);
    top.push(`${x.toFixed(1)} ${yy.toFixed(1)}`);
    bot.unshift(`${x.toFixed(1)} ${(yy + th).toFixed(1)}`);
  }
  return `M${top.join(" L")} L${bot.join(" L")} Z`;
};

// 正しい向きの柄（帆船と太陽と波）。太陽は左上、大きな帆は右
const PIECES: { d?: string; circle?: [number, number, number] }[] = [
  { circle: [-170, -168, 58] },
  { d: "M-6 -226 L-6 60 L172 60 Z" },
  { d: "M-28 -150 L-28 60 L-150 60 Z" },
  { d: "M-6 -262 L40 -248 L-6 -234 Z" },
  { d: "M-196 84 L204 84 L146 144 L-142 144 Z" },
  { d: wave(-250, 250, 182, 9, 20, 0) },
  { d: wave(-170, 170, 226, 7, 16, 1.6) },
];

const Piece: React.FC<{ p: (typeof PIECES)[number]; [k: string]: unknown }> = ({ p, ...rest }) =>
  p.circle ? <circle cx={p.circle[0]} cy={p.circle[1]} r={p.circle[2]} {...rest} /> : <path d={p.d} {...rest} />;

const Design: React.FC<{ fill: string; seam?: boolean }> = ({ fill, seam }) => (
  <g fill={fill} stroke={seam ? fill : "none"} strokeWidth={seam ? 2 : 0}>
    {PIECES.map((p, i) => (
      <Piece key={i} p={p} />
    ))}
  </g>
);

export const MirrorFlip: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 18], [0, 1], clamp);
  const fadeOut = interpolate(f, [252, 270], [1, 0], clamp);

  // 1) 反転した柄の輪郭を、ひとつずつ刃が切っていく
  const cut = (i: number) => interpolate(f, [16 + i * 11, 34 + i * 11], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  // 2) カス取り：左上の角から、ななめにめくっていく
  const weed = interpolate(f, [100, 134], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const peelT = interpolate(weed, [0, 1], [-700, 720]);
  const cutLineOp = interpolate(f, [128, 140], [0.6, 0], clamp);
  // 3) くるりと裏返す
  const flip = interpolate(f, [140, 180], [0, 180], { ...clamp, easing: ease });
  const flipK = Math.sin((flip / 180) * Math.PI); // 回転のまん中で1
  // 4) Tシャツの胸へ
  const toShirt = interpolate(f, [184, 214], [0, 1], { ...clamp, easing: ease });
  const shirtIn = interpolate(f, [176, 204], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const press = interpolate(f, [214, 220, 232], [0, 1, 0], clamp);
  // 5) 透明フィルムをはがす
  const peel = interpolate(f, [226, 250], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });

  const cardScale = interpolate(toShirt, [0, 1], [1, 0.44]) * (1 + 0.06 * flipK) * (1 - 0.012 * press);
  const cardY = interpolate(toShirt, [0, 1], [0, -60]) - 22 * flipK;
  const tiltX = 10 * flipK;

  // めくれたカスのふち（線 x+y=t にそった帯）
  const halfPlane = (t: number) => `${t + 3000},-3000 3000,-3000 3000,3000 -3000,3000 -3000,${t + 3000}`;
  const band = (t: number, w: number) =>
    `${t + 3000},-3000 ${-3000},${t + 3000} ${-3000},${t - w + 3000} ${t - w + 3000},-3000`;

  const sheenX = interpolate(f, [150, 200], [-700, 700], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER, opacity: fadeIn * fadeOut }}>
      {/* 作業台の方眼（Tシャツが出てくると消える） */}
      <svg width={1080} height={1080} style={{ position: "absolute", opacity: 0.5 * (1 - shirtIn) }}>
        {Array.from({ length: 13 }, (_, i) => (
          <g key={i} stroke={MUTED} strokeOpacity={0.25} strokeWidth={1}>
            <line x1={60 + i * 80} y1={0} x2={60 + i * 80} y2={1080} />
            <line x1={0} y1={60 + i * 80} x2={1080} y2={60 + i * 80} />
          </g>
        ))}
      </svg>

      {/* Tシャツ */}
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ position: "absolute" }}>
        <g
          transform={`translate(540 ${interpolate(shirtIn, [0, 1], [640, 590])}) scale(${1.12 * interpolate(shirtIn, [0, 1], [0.94, 1])})`}
          opacity={shirtIn}
        >
          <path
            d="M-125 -310 Q0 -235 125 -310 L300 -240 L395 -60 L278 -16 L266 340 L-266 340 L-278 -16 L-395 -60 L-300 -240 Z"
            fill={INK}
            opacity={0.12}
            transform="translate(10 14)"
          />
          <path
            d="M-125 -310 Q0 -235 125 -310 L300 -240 L395 -60 L278 -16 L266 340 L-266 340 L-278 -16 L-395 -60 L-300 -240 Z"
            fill={SHIRT}
          />
          <path d="M-125 -310 Q0 -235 125 -310" fill="none" stroke={INK} strokeOpacity={0.35} strokeWidth={8} />
        </g>
        {/* プレスの熱（やわらかく1回だけ） */}
        <circle cx={540} cy={480} r={200} fill={RED} opacity={0.14 * press} style={{ filter: "blur(30px)" }} />
      </svg>

      {/* カードの影 */}
      <svg width={1080} height={1080} style={{ position: "absolute" }}>
        <ellipse
          cx={540}
          cy={540 + cardY + HALF * cardScale + 40 * (1 - toShirt)}
          rx={HALF * cardScale * (1 - 0.75 * flipK * (1 - toShirt)) + 20}
          ry={22 * cardScale}
          fill={INK}
          opacity={0.1 * (1 - toShirt) * (1 - 0.5 * flipK)}
          style={{ filter: "blur(10px)" }}
        />
      </svg>

      {/* 両面カード */}
      <div style={{ position: "absolute", inset: 0, perspective: 1800 }}>
        <div
          style={{
            position: "absolute",
            left: 540 - HALF,
            top: 540 - HALF,
            width: CARD,
            height: CARD,
            transformStyle: "preserve-3d",
            transform: `translateY(${cardY}px) scale(${cardScale}) rotateX(${tiltX}deg) rotateY(${flip}deg)`,
          }}
        >
          {/* 表：裏から切る面（反転した柄） */}
          <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden" }}>
            <svg width={CARD} height={CARD} viewBox={`${-HALF} ${-HALF} ${CARD} ${CARD}`}>
              <defs>
                <clipPath id="mfCard">
                  <rect x={-HALF} y={-HALF} width={CARD} height={CARD} rx={10} />
                </clipPath>
                <mask id="mfHoles" maskUnits="userSpaceOnUse" x={-HALF} y={-HALF} width={CARD} height={CARD}>
                  <rect x={-HALF} y={-HALF} width={CARD} height={CARD} fill="#fff" />
                  <g transform="scale(-1 1)">
                    <Design fill="#000" />
                  </g>
                </mask>
              </defs>
              <g clipPath="url(#mfCard)">
                <rect x={-HALF} y={-HALF} width={CARD} height={CARD} fill={CARRIER} />
                {Array.from({ length: 16 }, (_, i) => (
                  <line key={i} x1={-HALF} x2={HALF} y1={-HALF + 20 + i * 40} y2={-HALF + 20 + i * 40} stroke={MUTED} strokeOpacity={0.12} />
                ))}
                <g transform="scale(-1 1)">
                  <Design fill={RED} seam />
                </g>
                {/* カス（まだ残っている部分） */}
                <g mask="url(#mfHoles)">
                  <polygon points={halfPlane(peelT)} fill={RED} />
                  {/* めくれかけのふち */}
                  <polygon points={band(peelT, 34)} fill="#D98A70" opacity={weed > 0 && weed < 1 ? 1 : 0} />
                </g>
                {/* 切り線 */}
                <g transform="scale(-1 1)" fill="none" stroke={INK} strokeWidth={2.6} strokeOpacity={cutLineOp}>
                  {PIECES.map((p, i) => (
                    <Piece key={i} p={p} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - cut(i)} />
                  ))}
                </g>
              </g>
              <rect x={-HALF + 1} y={-HALF + 1} width={CARD - 2} height={CARD - 2} rx={10} fill="none" stroke={INK} strokeOpacity={0.15} strokeWidth={2} />
            </svg>
          </div>

          {/* 裏：透明フィルムごしに見える、正しい向きの柄 */}
          <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
            <svg width={CARD} height={CARD} viewBox={`${-HALF} ${-HALF} ${CARD} ${CARD}`} style={{ overflow: "visible" }}>
              <defs>
                <linearGradient id="mfSheen" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#fff" stopOpacity={0} />
                  <stop offset="0.5" stopColor="#fff" stopOpacity={0.55} />
                  <stop offset="1" stopColor="#fff" stopOpacity={0} />
                </linearGradient>
                <clipPath id="mfCardB">
                  <rect x={-HALF} y={-HALF} width={CARD} height={CARD} rx={10} />
                </clipPath>
              </defs>
              {/* フィルム（はがすと右上へ持ち上がって消える） */}
              <g
                opacity={1 - peel}
                transform={`translate(${170 * peel} ${-230 * peel}) rotate(${8 * peel})`}
              >
                <rect x={-HALF} y={-HALF} width={CARD} height={CARD} rx={10} fill={CARRIER} />
                <rect x={-HALF + 1} y={-HALF + 1} width={CARD - 2} height={CARD - 2} rx={10} fill="none" stroke={INK} strokeOpacity={0.15} strokeWidth={2} />
              </g>
              <Design fill={RED} />
              {/* フィルムのつや */}
              <g clipPath="url(#mfCardB)" opacity={interpolate(f, [196, 222], [1, 0], clamp)}>
                <g transform={`translate(${sheenX} ${sheenX})`}>
                  <rect x={-260} y={-1000} width={220} height={2000} fill="url(#mfSheen)" transform="rotate(-45)" />
                </g>
              </g>
            </svg>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
