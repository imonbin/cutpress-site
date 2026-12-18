import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 断面で見るプレス：Tシャツにシートを貼るところを、横から切った断面で大きく見せる。
// 布の糸・のり・シート・透明フィルムが重なり、熱板がおりると、
// とけたのりが糸のすき間にしみこむ。最後に透明フィルムを左からはがす
// （断面図・層の重なり・しみこむ表現・フィルムはがし）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const L = 170; // 断面の左端
const R = 910; // 断面の右端
const FAB_Y = 712; // 布（たて糸）の中心
const PITCH = 64;
const WARP_R = 22;
const GLUE_TOP = 656;
const GLUE_H = 16;
const VINYL_TOP = 614;
const VINYL_H = 42;
const CARRIER_Y = 606; // 透明フィルムの中心線
const CARRIER_T = 14;
const THREAD = "#4A4B4D";
const THREAD_2 = "#6B6A66";
const GLUE_COLD = "#CFC9BC";
const GLUE_HOT = "#E2B49C";

// シートの切れ目（切ったデザインの断面）
const SEGS: [number, number][] = [
  [196, 414],
  [462, 606],
  [654, 884],
];

const WARPS = Array.from({ length: Math.floor((R - L) / PITCH) + 3 }, (_, i) => L - 20 + i * PITCH);

// よこ糸：たて糸の上下をくぐる波
const weftD = (phase: number, dy: number) => {
  const pts: string[] = [];
  for (let x = L - 40; x <= R + 40; x += 6) {
    const y = FAB_Y + dy + 27 * Math.cos(((x - (L - 20)) / PITCH) * Math.PI + phase);
    pts.push(`${x} ${y.toFixed(1)}`);
  }
  return "M" + pts.join(" L");
};

// のりがしみこむ場所（シートの下にある、たて糸のすき間）
const DRIPS = WARPS.map((w, i) => ({ x: w + PITCH / 2, i }))
  .filter((d) => SEGS.some(([a, b]) => d.x > a + 8 && d.x < b - 8))
  .map((d) => ({
    x: d.x,
    len: 34 + random(`drip${d.i}`) * 22,
    w: 12 + random(`dw${d.i}`) * 5,
    delay: random(`dd${d.i}`) * 0.25,
  }));

// 断面のギザギザの縁
const zig = (x: number, dir: number) => {
  const pts: string[] = [];
  for (let y = -200, k = 0; y <= 1280; y += 18, k++) {
    pts.push(`${x + dir * (k % 2 ? 7 : -7)} ${y}`);
  }
  return pts;
};
const CLIP_PTS = [...zig(L, 1), ...zig(R, -1).reverse()].join(" ");

// 紙の粒（固定）
const GRAIN = Array.from({ length: 140 }, (_, i) => ({
  x: random(`gx${i}`) * 1080,
  y: random(`gy${i}`) * 1080,
  r: 0.8 + random(`gr${i}`) * 1.6,
  o: 0.04 + random(`go${i}`) * 0.06,
}));

const mixHex = (a: string, b: string, t: number) => {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t));
  return `rgb(${c.join(",")})`;
};

export const PressSection: React.FC = () => {
  const f = useCurrentFrame();

  const fade = interpolate(f, [0, 18, 222, 240], [0, 1, 1, 0], clamp);

  // シート（フィルム＋シート＋のり）が上からおりて布に乗る
  const land = interpolate(f, [16, 56], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const stackDy = (1 - land) * -460;
  const stackOp = interpolate(f, [16, 30], [0, 1], clamp);

  // 熱板：おりる → 押す → あがる
  const down = interpolate(f, [62, 84], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const up = interpolate(f, [150, 172], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const platenTouch = CARRIER_Y - CARRIER_T / 2;
  const press = interpolate(f, [80, 90, 146, 156], [0, 1, 1, 0], clamp);
  const platenBottom =
    interpolate(down, [0, 1], [-60, platenTouch]) - up * (platenTouch + 60) + press * 5;
  const squish = press * 5; // 押されて少し沈む

  // 熱：押している間だけ。のりがとけてしみこむ
  const heat = interpolate(f, [86, 104, 146, 166], [0, 1, 1, 0], clamp);
  const melt = interpolate(f, [96, 148], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const glueColor = mixHex(GLUE_COLD, GLUE_HOT, Math.min(1, heat * 1.2) * (0.4 + 0.6 * melt));

  // 透明フィルムを左からはがす
  const peel = interpolate(f, [176, 214], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const xp = interpolate(peel, [0, 1], [L - 20, R + 140]);
  const carrierGone = interpolate(f, [206, 226], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });

  const carrierPoly = (() => {
    const top: string[] = [];
    const bot: string[] = [];
    for (let x = L - 20; x <= R + 20; x += 8) {
      const d = Math.max(0, xp - x);
      const lift = f >= 176 ? (d * d) / (d + 70) * 0.95 : 0;
      const y = CARRIER_Y + stackDy + squish - lift - carrierGone * 120;
      top.push(`${x} ${(y - CARRIER_T / 2).toFixed(1)}`);
      bot.unshift(`${x} ${(y + CARRIER_T / 2).toFixed(1)}`);
    }
    return [...top, ...bot].join(" ");
  })();

  // 熱の波（下へゆっくり進む線）
  const waves = [0, 1, 2, 3].map((k) => {
    const t = ((f * 0.9 + k * 22) % 88) / 88;
    const y = platenTouch + 10 + t * 150;
    const op = heat * Math.sin(t * Math.PI) * 0.35;
    const pts: string[] = [];
    for (let x = L; x <= R; x += 10) {
      pts.push(`${x} ${(y + 5 * Math.sin(x / 26 + f / 9 + k)).toFixed(1)}`);
    }
    return { d: "M" + pts.join(" L"), op };
  });

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080} style={{ opacity: fade }}>
        <defs>
          <clipPath id="ps-section">
            <polygon points={CLIP_PTS} />
          </clipPath>
          <linearGradient id="ps-heat" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={RED} stopOpacity={0.22} />
            <stop offset="1" stopColor={RED} stopOpacity={0} />
          </linearGradient>
          <pattern id="ps-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="10" height="10" fill={THREAD_2} />
            <line x1="0" y1="0" x2="0" y2="10" stroke={INK} strokeWidth={2} opacity={0.25} />
          </pattern>
        </defs>

        {GRAIN.map((g, i) => (
          <circle key={i} cx={g.x} cy={g.y} r={g.r} fill={INK} opacity={g.o} />
        ))}

        <g transform="translate(540 540) scale(1.08) translate(-540 -650)">
        {/* 断面の土台の影 */}
        <rect x={L} y={FAB_Y + 70} width={R - L} height={10} rx={5} fill={INK} opacity={0.06} />

        <g clipPath="url(#ps-section)">
          {/* 布：よこ糸2本とたて糸の断面 */}
          <g transform={`translate(0 ${squish * 0.6})`}>
            <path d={weftD(Math.PI, 4)} fill="none" stroke={THREAD} strokeWidth={13} strokeLinecap="round" />
            {WARPS.map((x) => (
              <g key={x}>
                <circle cx={x} cy={FAB_Y} r={WARP_R} fill="url(#ps-hatch)" />
                <circle cx={x} cy={FAB_Y} r={WARP_R} fill="none" stroke={INK} strokeWidth={3} opacity={0.7} />
              </g>
            ))}
            <path d={weftD(0, -4)} fill="none" stroke={THREAD} strokeWidth={13} strokeLinecap="round" />
          </g>

          <g opacity={stackOp}>
            {/* とけたのりが糸のすき間にしみこむ */}
            {DRIPS.map((d) => {
              const m = interpolate(melt, [d.delay, d.delay + 0.75], [0, 1], clamp);
              if (m <= 0) return null;
              const top = GLUE_TOP + GLUE_H + stackDy + squish - 4;
              const len = d.len * m;
              const hw = d.w / 2;
              const path = `M${d.x - hw - 3} ${top} Q${d.x - hw} ${top + 6} ${d.x - hw * 0.8} ${top + len * 0.6}
                Q${d.x - hw} ${top + len} ${d.x} ${top + len + hw * 0.6}
                Q${d.x + hw} ${top + len} ${d.x + hw * 0.8} ${top + len * 0.6}
                Q${d.x + hw} ${top + 6} ${d.x + hw + 3} ${top} Z`;
              return <path key={d.x} d={path} fill={glueColor} stroke={INK} strokeOpacity={0.18} strokeWidth={2} />;
            })}

            {/* のりとシート */}
            {SEGS.map(([a, b]) => (
              <g key={a} transform={`translate(0 ${stackDy + squish})`}>
                <rect x={a} y={GLUE_TOP} width={b - a} height={GLUE_H} fill={glueColor} />
                <rect x={a} y={VINYL_TOP} width={b - a} height={VINYL_H} fill={RED} />
                <rect x={a} y={VINYL_TOP} width={b - a} height={5} fill="#FFFFFF" opacity={0.14} />
                <rect x={a} y={VINYL_TOP} width={b - a} height={VINYL_H + GLUE_H} fill="none" stroke={INK} strokeWidth={2} opacity={0.35} />
              </g>
            ))}

            {/* 透明フィルム */}
            <polygon points={carrierPoly} fill="#FFFFFF" opacity={0.55 * (1 - carrierGone)} />
            <polygon points={carrierPoly} fill="none" stroke={MUTED} strokeWidth={2.5} strokeLinejoin="round" opacity={1 - carrierGone} />
          </g>

          {/* 熱 */}
          <rect x={L} y={platenTouch} width={R - L} height={160} fill="url(#ps-heat)" opacity={heat} />
          {waves.map((w, i) => (
            <path key={i} d={w.d} fill="none" stroke={RED} strokeWidth={3} strokeLinecap="round" opacity={w.op} />
          ))}
        </g>

        {/* 断面のふち線 */}
        {[L, R].map((x, i) => (
          <polyline
            key={x}
            points={zig(x, i ? -1 : 1).filter((_, k) => k > 33 && k < 50).join(" ")}
            fill="none"
            stroke={INK}
            strokeWidth={2}
            opacity={0.18}
          />
        ))}

        {/* 熱板 */}
        <g transform={`translate(0 ${platenBottom})`}>
          <rect x={110} y={-420} width={860} height={420} rx={16} fill={INK} />
          <rect x={110} y={-26} width={860} height={26} rx={6} fill={MUTED} />
          <rect x={140} y={-70} width={800} height={10} rx={5} fill={RED} opacity={0.3 + heat * 0.6} />
          {[0, 1, 2, 3, 4, 5, 6].map((k) => (
            <circle key={k} cx={200 + k * 113} cy={-160} r={10} fill={PAPER} opacity={0.08} />
          ))}
        </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
};
