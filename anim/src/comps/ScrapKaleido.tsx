import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// カスの万華鏡：カス取りで出た小さな切れはしを、12枚の鏡でうつす万華鏡に入れる。
// 切れはしがゆらゆら動くあいだは模様がたえず変わり、
// 最後はひとつずつ定位置におさまって、花のような整った模様になる
// （放射対称・ミラー・ゆっくり回転）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const C = 540;
const R = 430; // 万華鏡のまるい窓の半径
const SEG = 12;
const HALF = Math.PI / SEG; // くさび形の半分の角度（15°）
const SAND = "#E2DCCF";
const GOLD = "#C99A3A";

type Kind = "dot" | "tri" | "drop" | "bolt" | "bar" | "ring";

const shape = (k: Kind, s: number) => {
  switch (k) {
    case "dot":
      return <circle r={s} />;
    case "ring":
      return (
        <path
          fillRule="evenodd"
          d={`M${-s} 0a${s} ${s} 0 1 0 ${2 * s} 0a${s} ${s} 0 1 0 ${-2 * s} 0Z M${-s * 0.5} 0a${s * 0.5} ${s * 0.5} 0 1 0 ${s} 0a${s * 0.5} ${s * 0.5} 0 1 0 ${-s} 0Z`}
        />
      );
    case "tri":
      return <path d={`M0 ${-s} L${s * 0.92} ${s * 0.6} L${-s * 0.92} ${s * 0.6} Z`} />;
    case "drop":
      return <path d={`M0 ${-s * 1.2} C${s * 0.9} ${-s * 0.1} ${s * 0.9} ${s * 0.8} 0 ${s * 0.8} C${-s * 0.9} ${s * 0.8} ${-s * 0.9} ${-s * 0.1} 0 ${-s * 1.2} Z`} />;
    case "bolt":
      return (
        <path
          d={`M${s * 0.2} ${-s * 1.1} L${-s * 0.6} ${s * 0.15} L${-s * 0.05} ${s * 0.15} L${-s * 0.25} ${s * 1.1} L${s * 0.6} ${-s * 0.2} L${s * 0.05} ${-s * 0.2} Z`}
        />
      );
    case "bar":
      return <rect x={-s * 1.2} y={-s * 0.28} width={s * 2.4} height={s * 0.56} rx={s * 0.1} />;
  }
};

// 切れはし：ばらばらの位置（rA, aA）から、最後の定位置（rB, aB）へ
// aB は 0（くさびの中心）か ±HALF（鏡の上で半分ずつ見えて1つにつながる）
const PIECES: { kind: Kind; s: number; color: string; rB: number; aB: number; rotB: number }[] = [
  { kind: "dot", s: 38, color: RED, rB: 0, aB: 0, rotB: 0 },
  { kind: "drop", s: 34, color: RED, rB: 118, aB: 0, rotB: 0 },
  { kind: "dot", s: 13, color: INK, rB: 92, aB: HALF, rotB: 0 },
  { kind: "tri", s: 26, color: INK, rB: 190, aB: 0, rotB: 180 },
  { kind: "ring", s: 22, color: GOLD, rB: 196, aB: HALF, rotB: 0 },
  { kind: "bar", s: 30, color: MUTED, rB: 262, aB: 0, rotB: 90 },
  { kind: "drop", s: 26, color: RED, rB: 300, aB: HALF, rotB: 0 },
  { kind: "bolt", s: 30, color: INK, rB: 336, aB: 0, rotB: 0 },
  { kind: "dot", s: 10, color: GOLD, rB: 250, aB: HALF * 0.55, rotB: 0 },
  { kind: "tri", s: 22, color: RED, rB: 376, aB: HALF, rotB: 0 },
  { kind: "dot", s: 14, color: RED, rB: 400, aB: 0, rotB: 0 },
  { kind: "bar", s: 16, color: INK, rB: 150, aB: HALF * 0.6, rotB: 30 },
].map((p, i) => ({ ...p, i }));

export const ScrapKaleido: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [220, 240], [1, 0], clamp);

  // まるい窓がひらく
  const open = interpolate(f, [4, 40], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  // 全体のゆっくりした回転（最後はほぼ止まる）
  const spin = interpolate(f, [0, 160, 240], [0, 70, 84], { ...clamp, easing: Easing.out(Easing.sin) });
  // 最後に定位置へそろう
  const settle = (i: number) =>
    interpolate(f, [135 + i * 2, 180 + i * 2], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  // 最後のゆるい寄り
  const cam = interpolate(f, [170, 240], [1, 1.05], { ...clamp, easing: Easing.inOut(Easing.sin) });

  const pieces = PIECES.map((p) => {
    const s1 = random(`a${p.i}`);
    const s2 = random(`b${p.i}`);
    const s3 = random(`c${p.i}`);
    // 入ってくる：外から少しずつ落ちてくる
    const enter = interpolate(f, [10 + p.i * 4, 50 + p.i * 4], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
    // ゆらゆら（ばらばらの状態）
    const t = f / 30;
    const rA = 60 + s1 * 300 + Math.sin(t * (0.9 + s2) + s3 * 6) * 55 + (1 - enter) * 320;
    const aA = (s2 - 0.5) * HALF * 2.6 + Math.sin(t * (0.7 + s1) + s2 * 5) * HALF * 0.9;
    const rotA = s3 * 360 + t * (40 + s1 * 80) * (s2 > 0.5 ? 1 : -1);
    const k = settle(p.i);
    const r = rA + (p.rB - rA) * k;
    const a = aA + (p.aB - aA) * k;
    // 角度は最短方向でまわす
    const dRot = ((((p.rotB - rotA) % 360) + 540) % 360) - 180;
    const rot = rotA + dRot * k;
    // くさびの中心線を x 軸にとる
    return { ...p, x: Math.cos(a) * r, y: Math.sin(a) * r, rot, op: enter };
  });

  // くさびの形（中心から右向き、±15°）
  const wx = Math.cos(HALF) * (R + 20);
  const wy = Math.sin(HALF) * (R + 20);
  const wedge = `M0 0 L${wx} ${-wy} A${R + 20} ${R + 20} 0 0 1 ${wx} ${wy} Z`;

  // 定位置にそろったあと、模様のふちを刃がなぞったような細い線が一周
  const trace = interpolate(f, [192, 218], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const traceOp = interpolate(f, [192, 198, 222, 232], [0, 0.55, 0.55, 0], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <clipPath id="wedgeClip">
            <path d={wedge} />
          </clipPath>
          <clipPath id="windowClip">
            <circle cx={0} cy={0} r={R * open} />
          </clipPath>
          <g id="slice">
            <g clipPath="url(#wedgeClip)">
              {/* くさびの地（紙の色） */}
              <path d={wedge} fill={SAND} />
              {pieces.map((p) => (
                <g key={p.i} transform={`translate(${p.x} ${p.y}) rotate(${p.rot})`} opacity={p.op}>
                  <g transform="translate(3 5)" fill={INK} opacity={0.12}>
                    {shape(p.kind, p.s)}
                  </g>
                  <g fill={p.color}>{shape(p.kind, p.s)}</g>
                </g>
              ))}
            </g>
          </g>
        </defs>

        <g transform={`translate(${C} ${C}) scale(${cam})`}>
          {/* 窓のまわりの枠と影 */}
          <circle cx={6} cy={12} r={R * open + 18} fill={INK} opacity={0.1 * open} />
          <circle cx={0} cy={0} r={R * open + 18} fill={INK} />
          <g clipPath="url(#windowClip)">
            <g transform={`rotate(${spin})`}>
              {Array.from({ length: SEG }).map((_, k) => (
                <use
                  key={k}
                  href="#slice"
                  transform={`rotate(${(k * 360) / SEG}) ${k % 2 ? "scale(1 -1)" : ""}`}
                />
              ))}
              {/* 鏡のつなぎ目のうすい線 */}
              {Array.from({ length: SEG }).map((_, k) => {
                const ang = ((k + 0.5) * 2 * Math.PI) / SEG;
                return (
                  <line
                    key={`m${k}`}
                    x1={0}
                    y1={0}
                    x2={Math.cos(ang) * R}
                    y2={Math.sin(ang) * R}
                    stroke={PAPER}
                    strokeWidth={1.5}
                    opacity={0.18 * (1 - settle(11))}
                  />
                );
              })}
            </g>
            {/* ガラスの光 */}
            <ellipse cx={-R * 0.35} cy={-R * 0.45} rx={R * 0.5} ry={R * 0.22} fill={PAPER} opacity={0.08} transform="rotate(-30)" />
          </g>
          {/* 刃がなぞる細い線 */}
          <circle
            cx={0}
            cy={0}
            r={R - 14}
            fill="none"
            stroke={PAPER}
            strokeWidth={3}
            strokeDasharray={`${2 * Math.PI * (R - 14) * trace} 9999`}
            transform="rotate(-90)"
            opacity={traceOp}
          />
        </g>
      </svg>
    </AbsoluteFill>
  );
};
