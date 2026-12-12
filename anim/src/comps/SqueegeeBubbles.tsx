import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// ヘラで空気をぬく：Tシャツの上に置いたシートの下に、小さな空気の粒が残っている。
// ヘラが左から右へゆっくり進むと、粒は前へ押されながら小さくなり、ふちから抜けていく。
// 最後に平らになったシートの上を、光がすっと通る（押し出されるパーティクル＋つやの表現）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const CX = 540;
const CY = 560;
const SR = 300; // シート（丸）の半径

type Bubble = { x: number; y: number; r: number; ph: number };

// 重ならないように粒を並べる（random(seed) で毎回同じ配置）
const BUBBLES: Bubble[] = (() => {
  const out: Bubble[] = [];
  let k = 0;
  while (out.length < 17 && k < 600) {
    const a = random(`a${k}`) * Math.PI * 2;
    const d = Math.sqrt(random(`d${k}`)) * (SR - 70);
    const r = 14 + random(`r${k}`) * 26;
    const x = CX + Math.cos(a) * d;
    const y = CY + Math.sin(a) * d;
    k++;
    if (out.some((b) => Math.hypot(b.x - x, b.y - y) < b.r + r + 26)) continue;
    out.push({ x, y, r, ph: random(`p${k}`) * Math.PI * 2 });
  }
  return out;
})();

export const SqueegeeBubbles: React.FC = () => {
  const f = useCurrentFrame();

  // 静かに入って静かに終わる
  const fade = interpolate(f, [0, 20, 158, 180], [0, 1, 1, 0], clamp);
  // ほんの少しだけ寄る
  const cam = interpolate(f, [0, 180], [1.0, 1.06], clamp);

  // ヘラの位置（刃先の x）
  const sx = interpolate(
    f,
    [18, 40, 128, 150],
    [-120, CX - SR - 10, CX + SR + 30, 1260],
    { ...clamp, easing: Easing.inOut(Easing.cubic) },
  );
  const sqLift = interpolate(f, [128, 150], [0, -40], clamp);
  const sqTilt = interpolate(f, [40, 128], [-9, -6], clamp);

  // 押したあとに通る光
  // ヘラは少し傾いているので、高さごとの刃先の位置を求める
  const slope = Math.tan((-sqTilt * Math.PI) / 180);
  const edgeAt = (y: number) => sx + 6 + (y - CY - sqLift) * slope;

  const sheen = interpolate(f, [132, 166], [-520, 520], { ...clamp, easing: Easing.inOut(Easing.quad) });

  return (
    <AbsoluteFill style={{ backgroundColor: INK }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fade }}>
        <defs>
          {/* 布の目 */}
          <pattern id="weave" width="8" height="8" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill="#1d1f20" />
            <path d="M0 2 H8 M0 6 H8" stroke="#26282a" strokeWidth="1.2" />
            <path d="M2 0 V8" stroke="#141516" strokeWidth="0.8" opacity="0.7" />
          </pattern>
          <radialGradient id="bub" cx="0.38" cy="0.34" r="0.75">
            <stop offset="0" stopColor="#E08A6C" />
            <stop offset="0.55" stopColor="#C4583A" />
            <stop offset="1" stopColor={RED} />
          </radialGradient>
          <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={PAPER} stopOpacity="0" />
            <stop offset="0.5" stopColor={PAPER} stopOpacity="0.34" />
            <stop offset="1" stopColor={PAPER} stopOpacity="0" />
          </linearGradient>
          <clipPath id="sheet">
            <circle cx={CX} cy={CY} r={SR} />
          </clipPath>
          <clipPath id="pressed">
            <polygon points={`-100,0 ${edgeAt(0) - 6},0 ${edgeAt(1080) - 6},1080 -100,1080`} />
          </clipPath>
        </defs>

        <g transform={`translate(540 540) scale(${cam}) translate(-540 -540)`}>
          {/* Tシャツの布と、えりのリブ */}
          <rect x={-60} y={-60} width={1200} height={1200} fill="url(#weave)" />
          <path d="M150 -40 Q540 250 930 -40" fill="none" stroke="#2a2c2e" strokeWidth="46" />
          <path d="M150 -40 Q540 250 930 -40" fill="none" stroke="#1a1b1c" strokeWidth="2" strokeDasharray="2 7" />

          {/* シートの影と本体 */}
          <circle cx={CX + 4} cy={CY + 8} r={SR} fill="#0e0f10" opacity={0.5} />
          <circle cx={CX} cy={CY} r={SR} fill={RED} />

          {/* ヘラが通ったところは少しつやが出る */}
          <g clipPath="url(#sheet)">
            <g clipPath="url(#pressed)">
              {Array.from({ length: 22 }, (_, i) => (
                <line
                  key={i}
                  x1={CX - SR + i * 30}
                  y1={CY - SR - 40}
                  x2={CX - SR + i * 30 - 60}
                  y2={CY + SR + 40}
                  stroke={PAPER}
                  strokeOpacity={0.05}
                  strokeWidth={10}
                />
              ))}
            </g>

            {/* 空気の粒 */}
            {BUBBLES.map((b, i) => {
              const breath = 1 + 0.05 * Math.sin(f / 11 + b.ph);
              const edgeX = CX + Math.sqrt(Math.max(0, SR * SR - (b.y - CY) ** 2));
              const bx = Math.max(b.x, edgeAt(b.y) + 8 + b.r * 1.1);
              const pushed = bx - b.x;
              const shrink = interpolate(pushed, [0, 280], [1, 0.25], clamp);
              const out = interpolate(bx, [edgeX - 70, edgeX - 4], [1, 0], clamp);
              const r = b.r * breath * shrink * out;
              if (r < 0.6) return null;
              // 押されると少し横にのびる
              const sxk = pushed > 0 ? 1.18 : 1;
              const syk = pushed > 0 ? 0.88 : 1;
              return (
                <g key={i} transform={`translate(${bx} ${b.y}) scale(${sxk} ${syk})`}>
                  <circle cx={2} cy={3} r={r} fill="#7d2d17" opacity={0.55} />
                  <circle cx={0} cy={0} r={r} fill="url(#bub)" />
                  <ellipse cx={-r * 0.35} cy={-r * 0.38} rx={r * 0.28} ry={r * 0.18} fill={PAPER} opacity={0.55} />
                </g>
              );
            })}

            {/* 最後に通る光 */}
            <rect
              x={CX + sheen - 160}
              y={CY - SR - 200}
              width={320}
              height={SR * 2 + 400}
              fill="url(#sheen)"
              transform={`rotate(24 ${CX} ${CY})`}
            />
          </g>

          {/* ヘラ */}
          <g transform={`translate(${sx} ${CY + sqLift}) rotate(${sqTilt})`}>
            <rect x={-52} y={-372} width={58} height={744} rx={14} fill="#000" opacity={0.35} transform="translate(10 12)" />
            <rect x={-52} y={-372} width={58} height={744} rx={14} fill={PAPER} />
            <rect x={-8} y={-372} width={14} height={744} rx={6} fill={MUTED} />
            <rect x={-30} y={-300} width={6} height={600} rx={3} fill="#E2DED3" />
          </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
};
