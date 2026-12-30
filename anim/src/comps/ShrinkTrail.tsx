import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";

// 縮んでいく残像：デザイン案 043 を動かす。
// ライトグレーの上を、ウルトラマリンの正方形が右から左へすべってくる。
// うしろには半透明の残像（オニオンスキン）が尾を引き、帯の位置を通るたびに
// 残像が1枚その場にとどまって、左はしを支点にきゅっと細く縮んで帯になる。
// 正方形が止まると、正方形1枚と細くなる帯3本がそろい、デザイン案の形になる。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const SHRINK_TRAIL_FRAMES = 240;

const BLUE = "#2A3AA6";
const BG = "#D8D9D5";
const BG_EDGE = "#C9CAC5";

const SQ = 300; // 正方形の一辺
const GAP = 50;
const BARS = [100, 70, 35];
const TOTAL = SQ + BARS.reduce((s, w) => s + w + GAP, 0);
const LEFT = (1080 - TOTAL) / 2;
const TOP = (1080 - SQ) / 2;
// 各帯の左はし
const BAR_X = BARS.map((_, i) => LEFT + SQ + GAP + BARS.slice(0, i).reduce((s, w) => s + w + GAP, 0));

const START_X = 1120; // 画面の右外から
const MOVE = [18, 140];

const xAt = (f: number) =>
  interpolate(f, MOVE, [START_X, LEFT], { ...clamp, easing: Easing.bezier(0.15, 0.45, 0.25, 1) });

// 正方形の左はしが帯の位置を通るコマ
const crossFrame = (x: number) => {
  for (let f = MOVE[0]; f <= MOVE[1]; f += 0.25) if (xAt(f) <= x) return f;
  return MOVE[1];
};
const CROSS = BAR_X.map(crossFrame);

export const ShrinkTrail: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [208, 238], [1, 0], clamp);
  const alpha = fadeIn * fadeOut;

  const x = xAt(f);
  const speed = Math.abs(xAt(f) - xAt(f - 1));

  // オニオンスキン：少し前のコマの位置に、うすい正方形を重ねる
  const ghosts = Array.from({ length: 7 }, (_, k) => {
    const gx = xAt(f - (k + 1) * 2.5);
    const o = 0.2 * (1 - k / 7) * interpolate(speed, [1, 6], [0, 1], clamp);
    return { gx, o };
  }).filter((g) => g.o > 0.005 && g.gx - x > 2);

  // 止まった瞬間に、ほんの少しだけ横につぶれて戻る
  const land = f > MOVE[1] - 4 ? spring({ frame: f - (MOVE[1] - 4), fps, config: { damping: 9, stiffness: 140 } }) : 0;
  const squash = 1 - 0.05 * Math.sin(land * Math.PI) * (f > MOVE[1] - 4 ? 1 : 0);

  // ゆっくり呼吸するように、帯が左から順にわずかにうなずく
  const nod = (i: number) => {
    const s = 162 + i * 7;
    const t = interpolate(f, [s, s + 22], [0, 1], clamp);
    return 1 + 0.035 * Math.sin(t * Math.PI);
  };

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 46%, ${BG} 55%, ${BG_EDGE} 100%)` }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: alpha }}>
        {/* 残った帯 */}
        {BARS.map((w, i) => {
          const c = CROSS[i];
          if (f < c) return null;
          const p = spring({ frame: f - c - 3, fps, config: { damping: 10, stiffness: 70, mass: 1 } });
          const width = SQ + (w - SQ) * p;
          const o = interpolate(f, [c, c + 10], [0.35, 1], clamp);
          const sy = nod(i + 1);
          return (
            <rect key={i} x={BAR_X[i]} y={TOP + (SQ - SQ * sy) / 2} width={Math.max(w, width)} height={SQ * sy} fill={BLUE} opacity={o} />
          );
        })}

        {/* 残像の尾 */}
        {ghosts.map((g, k) => (
          <rect key={`g${k}`} x={g.gx} y={TOP} width={SQ} height={SQ} fill={BLUE} opacity={g.o} />
        ))}

        {/* 動く正方形 */}
        <rect
          x={x}
          y={TOP + (SQ - SQ * nod(0)) / 2}
          width={SQ * squash}
          height={SQ * nod(0)}
          fill={BLUE}
        />
      </svg>
    </AbsoluteFill>
  );
};
