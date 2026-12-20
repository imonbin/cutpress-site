import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 色の組み合わせ見本：3×3の分割画面。
// 9枚のTシャツに、同じ虹の形をちがう色のシートでプレスしていく。
// プレスの板が斜めの順番で次々に下りてきて、上がると透明フィルムがはがれる。
// そろったら、波のようにシャツがふくらみ、最後にまん中の1枚へ寄っていく
// （分割画面・ずらしたタイミング・カメラの寄り）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const CELL = 300;
const GAP = 24;
const ORG = (1080 - (CELL * 3 + GAP * 2)) / 2;

const WHITE = "#FBFAF6";
const SAND = "#D9D2C1";
const SLATE = "#3D4A57";
const OLIVE = "#6F7A57";
const MUSTARD = "#C99A3B";

// [タイルの色, シャツの色, シートの色]
const COMBOS: [string, string, string][] = [
  ["#ECE8DE", WHITE, RED],
  ["#E6E1D5", INK, PAPER],
  ["#ECE8DE", RED, PAPER],
  ["#E6E1D5", SAND, INK],
  ["#ECE8DE", SLATE, MUSTARD],
  ["#E6E1D5", WHITE, INK],
  ["#ECE8DE", OLIVE, PAPER],
  ["#E6E1D5", MUSTARD, INK],
  ["#ECE8DE", INK, RED],
];

const SHIRT =
  "M105 70 L80 78 L40 110 L62 146 L86 133 L86 252 L214 252 L214 133 L238 146 L260 110 L220 78 L195 70 Q150 100 105 70 Z";

const band = (cx: number, cy: number, r0: number, r1: number) =>
  `M${cx - r1} ${cy} A${r1} ${r1} 0 0 1 ${cx + r1} ${cy} L${cx + r0} ${cy} A${r0} ${r0} 0 0 0 ${cx - r0} ${cy} Z`;
const DX = 150;
const DY = 186;
const RAINBOW = [band(DX, DY, 42, 54), band(DX, DY, 25, 36), band(DX, DY, 8, 19)];

const GRAIN = Array.from({ length: 110 }, (_, i) => ({
  x: random(`gx${i}`) * 1080,
  y: random(`gy${i}`) * 1080,
  r: 0.8 + random(`gr${i}`) * 1.4,
  o: 0.04 + random(`go${i}`) * 0.05,
}));

export const ShirtGrid: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 18], [0, 1], clamp);
  const fadeOut = interpolate(f, [222, 240], [1, 0], clamp);

  // カメラ：まん中の1枚へゆっくり寄る
  const zoom = interpolate(f, [176, 222], [1, 2.35], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  // 寄るとき、中心をシャツの胸に合わせる
  const focusY = interpolate(f, [176, 222], [540, ORG + CELL + GAP + DY - 18], { ...clamp, easing: Easing.inOut(Easing.cubic) });

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          {COMBOS.map((_, i) => (
            <clipPath id={`sg-clip${i}`} key={i}>
              <rect x={0} y={0} width={CELL} height={CELL} rx={14} />
            </clipPath>
          ))}
        </defs>
        {GRAIN.map((g, i) => (
          <circle key={i} cx={g.x} cy={g.y} r={g.r} fill={INK} opacity={g.o} />
        ))}
        <g transform={`translate(540 540) scale(${zoom}) translate(-540 ${-focusY})`}>
          {COMBOS.map(([tile, shirt, sheet], i) => {
            const r = Math.floor(i / 3);
            const c = i % 3;
            const x = ORG + c * (CELL + GAP);
            const y = ORG + r * (CELL + GAP);

            // タイルが順番に現れる
            const appear = interpolate(f, [4 + (r + c) * 4, 22 + (r + c) * 4], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });

            // プレスのタイミング（斜めの順番）
            const t0 = 30 + (r + c) * 14 + c * 2;
            const down = interpolate(f, [t0, t0 + 12], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });
            const up = interpolate(f, [t0 + 24, t0 + 36], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
            const plateY = -250 + 368 * down - 380 * up;
            const pressed = f >= t0 + 12 && f < t0 + 24;
            const squash = interpolate(f, [t0 + 10, t0 + 13, t0 + 22, t0 + 27], [1, 0.975, 0.975, 1], clamp);
            const heat = interpolate(f, [t0 + 26, t0 + 32, t0 + 40, t0 + 52], [0, 1, 1, 0], clamp);
            const designOn = f >= t0 + 18 ? 1 : 0;
            // 透明フィルムが右上から左下へはがれる
            const peel = interpolate(f, [t0 + 40, t0 + 54], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });

            // そろったあとの波（ふくらむ）
            const wt = 150 + (r + c) * 5;
            const breathe = interpolate(f, [wt, wt + 8, wt + 18], [1, 1.045, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });

            return (
              <g key={i} transform={`translate(${x} ${y})`} opacity={appear}>
                <g transform={`translate(${CELL / 2} ${CELL / 2}) scale(${0.9 + 0.1 * appear}) translate(${-CELL / 2} ${-CELL / 2})`}>
                  <g clipPath={`url(#sg-clip${i})`}>
                    <rect x={0} y={0} width={CELL} height={CELL} fill={tile} />
                    {/* プレス台 */}
                    <rect x={30} y={238} width={240} height={30} rx={6} fill={MUTED} opacity={0.22} />
                    <g transform={`translate(150 252) scale(${breathe} ${squash * breathe}) translate(-150 -252)`}>
                      {/* シャツの影 */}
                      <path d={SHIRT} fill={INK} opacity={0.08} transform="translate(5 7)" />
                      <path d={SHIRT} fill={shirt} stroke={INK} strokeOpacity={shirt === WHITE ? 0.18 : 0} strokeWidth={1.5} />
                      {/* えり */}
                      <path d="M105 70 Q150 100 195 70" fill="none" stroke={INK} strokeOpacity={0.18} strokeWidth={4} />
                      {/* 虹のデザイン */}
                      <g opacity={designOn}>
                        {RAINBOW.map((d, k) => (
                          <path key={k} d={d} fill={sheet} />
                        ))}
                        {/* 透明フィルム（はがれていく） */}
                        <g opacity={1 - peel}>
                          <path
                            d={`M${DX - 62} ${DY - 64} L${DX + 62 - 124 * peel} ${DY - 64} L${DX + 62 - 124 * peel} ${DY + 8} L${DX - 62} ${DY + 8} Z`}
                            fill={WHITE}
                            opacity={0.38}
                            stroke={WHITE}
                            strokeOpacity={0.7}
                            strokeWidth={1.5}
                          />
                        </g>
                      </g>
                    </g>
                    {/* 熱のゆらぎ（板が上がったあと、やわらかく立ちのぼる） */}
                    {[0, 1, 2].map((k) => (
                      <path
                        key={k}
                        d={`M${124 + k * 26} ${118 - (f - t0 - 26) * 0.9} q6 -9 0 -18 q-6 -9 0 -18`}
                        fill="none"
                        stroke={RED}
                        strokeWidth={3}
                        strokeLinecap="round"
                        opacity={0.3 * heat}
                      />
                    ))}
                    {/* プレスの板 */}
                    <g transform={`translate(0 ${plateY})`}>
                      <rect x={143} y={-240} width={14} height={240} fill={INK} opacity={0.85} />
                      <rect x={84} y={0} width={132} height={110} rx={10} fill={INK} />
                      <rect x={94} y={10} width={112} height={6} rx={3} fill={PAPER} opacity={0.16} />
                      <rect x={84} y={102} width={132} height={8} rx={3} fill={pressed ? RED : MUTED} opacity={0.9} />
                    </g>
                  </g>
                </g>
              </g>
            );
          })}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
