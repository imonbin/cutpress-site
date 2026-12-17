import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// たてとよこで切る：カッティングマシンを真上から見る。
// 刃のヘッドは左右にしか動かず、シートは前後にしか動かない。
// 2つの直線の動きを合わせると、シートの上にハートの曲線が切れていく
// （2軸の合成運動・機械の俯瞰・最後にカスをはがす）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const CX = 540;
const BLADE_Y = 560; // 刃先の画面上の高さ（固定）
const RAIL_Y = 470;
const K = 17; // ハートの大きさ
const SHEET_W = 700;
const SHEET_H = 1100;
const LINER = "#E7E0D1";

// ハートの媒介変数表示（シート座標。y は下向き）
const heartAt = (t: number) => {
  const x = 16 * Math.pow(Math.sin(t), 3);
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return { x: K * x, y: -K * y };
};
const N = 360;
const PTS = Array.from({ length: N + 1 }, (_, i) => heartAt((i / N) * Math.PI * 2));
const HEART_D = "M" + PTS.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L") + " Z";
// ハートの上下の中心（最後にここを画面の中央へ）
const YS = PTS.map((p) => p.y);
const HEART_MID = (Math.min(...YS) + Math.max(...YS)) / 2;

// 紙の粒（固定）
const GRAIN = Array.from({ length: 140 }, (_, i) => ({
  x: random(`gx${i}`) * 1080,
  y: random(`gy${i}`) * 1080,
  r: 0.8 + random(`gr${i}`) * 1.6,
  o: 0.04 + random(`go${i}`) * 0.06,
}));

const Roller: React.FC<{ x: number; turn: number }> = ({ x, turn }) => (
  <g transform={`translate(${x} ${RAIL_Y})`}>
    <circle r={30} fill={MUTED} />
    <circle r={30} fill="none" stroke={INK} strokeWidth={4} />
    <g transform={`rotate(${turn})`}>
      {[0, 60, 120].map((a) => (
        <rect key={a} x={-26} y={-2.5} width={52} height={5} rx={2} fill={INK} opacity={0.55} transform={`rotate(${a})`} />
      ))}
    </g>
    <circle r={7} fill={PAPER} />
  </g>
);

export const TwoAxisCut: React.FC = () => {
  const f = useCurrentFrame();

  const fade = interpolate(f, [0, 18, 222, 240], [0, 1, 1, 0], clamp);

  // 切る進み具合（0→1）
  const prog = interpolate(f, [42, 168], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const idx = Math.round(prog * N);
  const cur = PTS[idx];

  // ヘッドの位置：右に待機 → 切りはじめの位置 → 切る → 右へ戻る
  const parkX = CX + 400;
  const headIn = interpolate(f, [14, 36], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const headOut = interpolate(f, [176, 202], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const cutX = CX + cur.x;
  const headX = f < 42 ? interpolate(headIn, [0, 1], [parkX, CX + PTS[0].x]) : cutX + (parkX - cutX) * headOut;

  // シートの位置：刃先の下に cur.y が来るように動く。最後はハートを中央へ
  const settle = interpolate(f, [176, 206], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const sheetY = interpolate(settle, [0, 1], [BLADE_Y - cur.y, 540 - HEART_MID]);
  // ローラーの回転（シートの動いた量に合わせる）
  const turn = ((sheetY - (BLADE_Y - PTS[0].y)) / 30) * (180 / Math.PI);

  // 刃の上げ下げ
  const bladeDown = interpolate(f, [36, 42, 168, 174], [0, 1, 1, 0], clamp);

  // 切った線（ここまで）
  const cutD = idx > 0 ? "M" + PTS.slice(0, idx + 1).map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L") : "";

  // カスをはがす
  const peel = interpolate(f, [200, 226], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const machine = interpolate(f, [196, 218], [1, 0], clamp);

  // 位置の目印（レールの上の赤い印・左の目盛り）
  const ruler = Array.from({ length: 23 }, (_, i) => i * 50 - 25);

  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <AbsoluteFill style={{ opacity: fade }}>
        <svg width={1080} height={1080} viewBox="0 0 1080 1080">
          {GRAIN.map((g, i) => (
            <circle key={i} cx={g.x} cy={g.y} r={g.r} fill={INK} opacity={g.o} />
          ))}

          {/* シート（台紙＋色のシート） */}
          <g transform={`translate(${CX} ${sheetY})`}>
            <rect x={-SHEET_W / 2 + 10} y={-SHEET_H / 2 + 14} width={SHEET_W} height={SHEET_H} fill={INK} opacity={0.08} />
            <rect x={-SHEET_W / 2} y={-SHEET_H / 2} width={SHEET_W} height={SHEET_H} fill={LINER} />
            {/* 台紙の方眼 */}
            {Array.from({ length: 13 }, (_, i) => (
              <line key={`v${i}`} x1={-SHEET_W / 2 + 50 + i * 50} y1={-SHEET_H / 2} x2={-SHEET_W / 2 + 50 + i * 50} y2={SHEET_H / 2} stroke={INK} strokeWidth={1} opacity={0.07} />
            ))}
            {Array.from({ length: 21 }, (_, i) => (
              <line key={`h${i}`} x1={-SHEET_W / 2} y1={-SHEET_H / 2 + 50 + i * 50} x2={SHEET_W / 2} y2={-SHEET_H / 2 + 50 + i * 50} stroke={INK} strokeWidth={1} opacity={0.07} />
            ))}
            {/* ハートの外側（カス）：最後にめくれて消える */}
            <g
              opacity={1 - peel}
              transform={`translate(0 ${peel * 90}) rotate(${peel * 4} ${SHEET_W / 2} ${SHEET_H / 2})`}
            >
              <path
                d={`M${-SHEET_W / 2 + 30} ${-SHEET_H / 2} H${SHEET_W / 2 - 30} V${SHEET_H / 2} H${-SHEET_W / 2 + 30} Z ${HEART_D}`}
                fill={RED}
                fillRule="evenodd"
                display={f < 198 ? "none" : undefined}
              />
              {/* はがす前は一枚のまま（ハートのふちに継ぎ目が見えないように） */}
              <rect
                x={-SHEET_W / 2 + 30}
                y={-SHEET_H / 2}
                width={SHEET_W - 60}
                height={SHEET_H}
                fill={RED}
                display={f < 198 ? undefined : "none"}
              />
            </g>
            {/* ハート（残る部分） */}
            <g transform={`translate(0 ${-peel * 6})`}>
              <path d={HEART_D} fill={INK} opacity={0.14 * peel} transform="translate(6 12)" />
              <path d={HEART_D} fill={RED} />
            </g>
            {/* 切れ目 */}
            {cutD && <path d={cutD} fill="none" stroke={INK} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" opacity={0.6 * (1 - peel)} />}
            {cutD && <path d={cutD} fill="none" stroke={PAPER} strokeWidth={1.2} strokeLinejoin="round" opacity={0.35 * (1 - peel)} transform="translate(1.5 1.5)" />}
          </g>

          {/* マシン（レール・ローラー・ヘッド） */}
          <g opacity={machine}>
            {/* 左の目盛り（シートの前後の動き） */}
            <g transform={`translate(0 ${(sheetY % 50 + 50) % 50})`}>
              {ruler.map((y) => (
                <rect key={y} x={0} y={y} width={y % 100 === 25 ? 34 : 20} height={4} fill={INK} opacity={0.25} />
              ))}
            </g>
            <polygon points={`52,${BLADE_Y} 72,${BLADE_Y - 12} 72,${BLADE_Y + 12}`} fill={RED} />

            {/* レール */}
            <rect x={-20} y={RAIL_Y - 22} width={1120} height={44} fill={INK} />
            <rect x={-20} y={RAIL_Y - 4} width={1120} height={3} fill={PAPER} opacity={0.18} />
            {/* レールの上の目盛り（ヘッドの左右の動き） */}
            {Array.from({ length: 27 }, (_, i) => (
              <rect key={i} x={20 + i * 40} y={RAIL_Y - 20} width={3} height={i % 5 === 0 ? 14 : 8} fill={PAPER} opacity={0.3} />
            ))}
            <Roller x={CX - SHEET_W / 2 + 14} turn={turn} />
            <Roller x={CX + SHEET_W / 2 - 14} turn={turn} />

            {/* ヘッド */}
            <g transform={`translate(${headX} 0)`}>
              <rect x={-3} y={RAIL_Y - 20} width={6} height={40} fill={RED} />
              <rect x={-56} y={RAIL_Y - 46} width={112} height={92} rx={14} fill={INK} />
              <rect x={-44} y={RAIL_Y - 34} width={88} height={10} rx={5} fill={PAPER} opacity={0.15} />
              <circle cx={0} cy={RAIL_Y + 8} r={20} fill={MUTED} />
              <circle cx={0} cy={RAIL_Y + 8} r={8} fill={INK} />
              {/* 刃ホルダーと刃先 */}
              <rect x={-9} y={RAIL_Y + 40} width={18} height={BLADE_Y - RAIL_Y - 52 + 6 * bladeDown} rx={4} fill={INK} />
              <polygon
                points={`-7,${BLADE_Y - 12 + 6 * bladeDown} 7,${BLADE_Y - 12 + 6 * bladeDown} 0,${BLADE_Y - 2 + 2 * bladeDown}`}
                fill={MUTED}
              />
              {/* 刃先の位置の小さな光 */}
              <circle cx={0} cy={BLADE_Y} r={6 + 8 * bladeDown} fill={PAPER} opacity={0.5 * bladeDown} />
            </g>
          </g>
        </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
