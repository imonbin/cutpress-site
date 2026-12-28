import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, MUTED } from "../brand";

// ちがう映り込み：デザイン案 042 を動かす。
// 黒い帯（水面）の上に黒い三角がそっと降りると、水面に波紋が広がり、
// 下にさかさまの三角の影がゆらゆら映る。二度めの波紋が通ると、
// 影は細い横じまごとに幅を変えて、オーカーの半円へとすり替わる。
// 影は横じまの集まりとして描き、しまごとに左右へずらして水のゆらぎを出す。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const ODD_REFLECTION_FRAMES = 270;

const OCHER = "#C98A2E";
const WATER = "#E2E6DC";
const CX = 540;
const BAND_W = 480;
const BAND_T = 36;
const BAND_Y = 595; // 帯の中心
const BAND_TOP = BAND_Y - BAND_T / 2;
const BAND_BOT = BAND_Y + BAND_T / 2;
const TRI_W = 300;
const TRI_H = 260;
const R = 150; // 半円の半径
const STRIP = 4; // 横じまの高さ
const N_STRIP = Math.ceil(TRI_H / STRIP);

const TOUCH = 86; // 三角が帯にふれるコマ
const RIPPLES = [TOUCH, 128]; // 波紋が始まるコマ
const MORPH = [130, 172];

const mix = (a: string, b: string, t: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a);
  const B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",")})`;
};

export const OddReflection: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [240, 268], [1, 0], clamp);
  const alpha = fadeIn * fadeOut;

  // 帯がまん中から左右にのびる
  const band = interpolate(f, [16, 46], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const water = interpolate(f, [10, 50], [0, 1], clamp);

  // 三角が上から降りる
  const drop = interpolate(f, [40, TOUCH], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const triY = (1 - drop) * -720;
  // ふれた瞬間に少しだけ沈んで戻る
  const sink = f > TOUCH ? 6 * Math.exp(-(f - TOUCH) / 6) * Math.sin((f - TOUCH) / 2.2) : 0;

  // ゆらぎの強さ
  let amp = 0;
  RIPPLES.forEach((s, i) => {
    if (f >= s) amp += (i === 0 ? 14 : 22) * Math.exp(-(f - s) / 26) * interpolate(f, [s, s + 6], [0, 1], clamp);
  });
  const calm = interpolate(f, [170, 215], [1, 0], { ...clamp, easing: Easing.inOut(Easing.quad) });
  amp *= calm;

  // 影の見え方
  const ghost = interpolate(f, [TOUCH + 2, TOUCH + 20], [0, 0.32], clamp);
  const m = interpolate(f, MORPH, [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const shadowOpacity = ghost + (1 - ghost) * m;
  const shadowColor = mix(INK, OCHER, m);
  // 水が静まったら、なめらかな半円に入れかえる
  const smooth = interpolate(f, [192, 212], [0, 1], clamp);

  const strips = Array.from({ length: N_STRIP }, (_, i) => {
    const d = i * STRIP + STRIP / 2; // 帯の下からの深さ
    // さかさまの三角の幅と、半円の幅を、横じまごとに入れかえる
    const wTri = Math.max(0, TRI_W * (1 - d / TRI_H));
    const wSemi = d < R ? 2 * Math.sqrt(R * R - d * d) : 0;
    // 深いしまほど少し遅れて形が変わる
    const mi = interpolate(m, [(i / N_STRIP) * 0.35, (i / N_STRIP) * 0.35 + 0.65], [0, 1], clamp);
    const w = wTri + (wSemi - wTri) * mi;
    const dx = amp * Math.sin(d * 0.085 - f * 0.32) * (0.35 + d / TRI_H);
    return { y: BAND_BOT + i * STRIP, w, dx };
  });

  // 水面の波紋（横に平たい輪）
  const rings: { rx: number; o: number }[] = [];
  RIPPLES.forEach((s, ri) => {
    for (let k = 0; k < 3; k++) {
      const t = f - s - k * 9;
      if (t <= 0) continue;
      const rx = 160 + t * 7.5;
      const o = interpolate(t, [0, 8, 52], [0, 0.45, 0], clamp) * (ri === 0 ? 0.8 : 1);
      if (o > 0) rings.push({ rx, o });
    }
  });

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: alpha }}>
        <defs>
          <clipPath id="below">
            <rect x={0} y={BAND_Y} width={1080} height={1080 - BAND_Y} />
          </clipPath>
        </defs>

        {/* 水のうすい色と水平線 */}
        <rect x={0} y={BAND_Y} width={1080} height={1080 - BAND_Y} fill={WATER} opacity={water} />
        <line x1={0} x2={1080} y1={BAND_Y} y2={BAND_Y} stroke={MUTED} strokeWidth={2} opacity={0.35 * water} />

        {/* 波紋 */}
        <g clipPath="url(#below)">
          {rings.map((r, i) => (
            <ellipse key={i} cx={CX} cy={BAND_BOT + 14} rx={r.rx} ry={r.rx * 0.11} fill="none" stroke={INK} strokeWidth={2.5} opacity={r.o} />
          ))}
        </g>

        {/* 影（横じまの集まり） */}
        <g opacity={smooth >= 1 ? 0 : shadowOpacity}>
          {strips.map((s, i) =>
            s.w > 0.5 ? (
              <rect key={i} x={CX - s.w / 2 + s.dx} y={s.y} width={s.w} height={STRIP + 0.8} fill={shadowColor} />
            ) : null,
          )}
        </g>

        {/* 静まったあとのなめらかな半円 */}
        <path
          d={`M ${CX - R} ${BAND_BOT} A ${R} ${R} 0 0 0 ${CX + R} ${BAND_BOT} Z`}
          fill={OCHER}
          opacity={smooth}
        />

        {/* 三角 */}
        <g transform={`translate(0 ${triY + sink})`}>
          <polygon
            points={`${CX - TRI_W / 2},${BAND_TOP} ${CX + TRI_W / 2},${BAND_TOP} ${CX},${BAND_TOP - TRI_H}`}
            fill={INK}
          />
        </g>

        {/* 帯（水面） */}
        <rect x={CX - (BAND_W / 2) * band} y={BAND_TOP} width={BAND_W * band} height={BAND_T} fill={INK} />
      </svg>
    </AbsoluteFill>
  );
};
