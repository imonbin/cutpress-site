import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 重ねて貼る：真上から見たデザインがななめ見下ろしに傾き、色ごとのシートが宙に分かれて
// 何枚重ねでできているかを見せてから、また1枚に重なって戻る（分解図・カメラの傾き）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

const BODY = "#E2DACB"; // オートミールのボディ
const BODY_EDGE = "#C9BFAD";

type Layer = { fill: string; edge: string; draw: (fill: string) => React.ReactNode };

const LAYERS: Layer[] = [
  {
    fill: BODY,
    edge: BODY_EDGE,
    draw: (fill) => <rect x={-270} y={-270} width={540} height={540} rx={18} fill={fill} />,
  },
  {
    fill: INK,
    edge: "#000000",
    draw: (fill) => <circle cx={30} cy={-20} r={190} fill={fill} />,
  },
  {
    fill: RED,
    edge: "#7E2F1B",
    draw: (fill) => <path d="M-210 170 L-40 -80 L60 60 L120 -10 L230 170 Z" fill={fill} />,
  },
  {
    fill: PAPER,
    edge: "#BDB7AA",
    draw: (fill) => <circle cx={120} cy={-110} r={46} fill={fill} />,
  },
];

// 位置合わせの十字（トンボ）
const Reg: React.FC<{ x: number; y: number; o: number }> = ({ x, y, o }) => (
  <g opacity={o} stroke={INK} strokeWidth={3} fill="none">
    <line x1={x - 22} y1={y} x2={x + 22} y2={y} />
    <line x1={x} y1={y - 22} x2={x} y2={y + 22} />
    <circle cx={x} cy={y} r={11} />
  </g>
);

export const LayerStack: React.FC = () => {
  const f = useCurrentFrame();
  const fade = Math.min(
    interpolate(f, [0, 20], [0, 1], clamp),
    interpolate(f, [158, 179], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) }),
  );

  // カメラの傾き 0=真上 1=ななめ見下ろし
  const tilt = Math.min(
    interpolate(f, [18, 58], [0, 1], { ...clamp, easing: ease }),
    interpolate(f, [138, 168], [1, 0], { ...clamp, easing: ease }),
  );
  const rot = 45 * tilt;
  const ky = 1 - 0.45 * tilt;
  const thick = 7 * tilt; // シートの厚み

  // 層の間の距離（1枚ずつ浮かんで、上から順に戻る）
  const gap = (i: number) => {
    if (i === 0) return 0;
    const up = interpolate(f, [48 + i * 9, 88 + i * 9], [0, 1], { ...clamp, easing: ease });
    const down = interpolate(f, [118 + (3 - i) * 6, 142 + (3 - i) * 6], [1, 0], {
      ...clamp,
      easing: Easing.in(Easing.cubic),
    });
    const bob = Math.sin((f - 80) / 11 + i * 0.9) * 5 * up * down;
    return (Math.min(up, down) * 150 + bob) * i;
  };

  // 全体の重心が真ん中に来るように少し下げる
  const lift = gap(3) * 0.42;
  const cy = 540 + lift;

  // プレスで戻ったときの小さなつぶれ
  const squash = interpolate(f, [136, 144, 152], [0, 1, 0], clamp);

  const iso = `rotate(${rot}) scale(1 ${1})`;
  const layerG = (i: number, fill: string, dy: number) => (
    <g transform={`translate(540 ${cy - gap(i) + dy}) scale(1 ${ky * (1 - 0.03 * squash)})`}>
      <g transform={iso}>{LAYERS[i].draw(fill)}</g>
    </g>
  );

  const regO = interpolate(gap(1), [10, 100], [0, 1], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fade }}>
        {/* 床の影 */}
        <g transform={`translate(540 ${cy + 40 * tilt}) scale(1 ${ky})`} opacity={0.1 * tilt}>
          <g transform={iso}>
            <rect x={-280} y={-280} width={560} height={560} rx={24} fill={INK} />
          </g>
        </g>
        {LAYERS.map((L, i) => {
          // 1つ下の層に落ちる影
          const sep = i > 0 ? gap(i) - gap(i - 1) : 0;
          const shO = i > 0 ? interpolate(sep, [0, 150], [0, 0.16], clamp) : 0;
          // 透明な台紙（キャリアフィルム）を浮いているあいだだけ見せる
          const filmO = i > 0 ? interpolate(sep, [8, 90], [0, 1], clamp) : 0;
          return (
            <g key={i}>
              {i > 0 && shO > 0.002 && (
                <g opacity={shO}>{layerG(i, INK, gap(i) - gap(i - 1))}</g>
              )}
              {filmO > 0.002 && (
                <g transform={`translate(540 ${cy - gap(i)}) scale(1 ${ky})`} opacity={filmO}>
                  <g transform={iso}>
                    <rect x={-262} y={-262} width={524} height={524} rx={14} fill={INK} fillOpacity={0.05}
                      stroke={INK} strokeOpacity={0.35} strokeWidth={2.5} />
                  </g>
                </g>
              )}
              {thick > 0.2 && layerG(i, L.edge, thick)}
              {layerG(i, L.fill, 0)}
            </g>
          );
        })}
        {/* 各層の角にトンボ */}
        {[1, 2, 3].map((i) => {
          const r = (rot * Math.PI) / 180;
          const px = -228;
          const py = -228;
          const x = 540 + px * Math.cos(r) - py * Math.sin(r);
          const y = cy - gap(i) + (px * Math.sin(r) + py * Math.cos(r)) * ky;
          return <Reg key={i} x={x} y={y} o={regO * 0.7} />;
        })}
      </svg>
    </AbsoluteFill>
  );
};
