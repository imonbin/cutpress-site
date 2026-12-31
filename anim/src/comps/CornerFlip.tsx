import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { INK } from "../brand";

// 角でめくる：デザイン案 044 を動かす。
// 生成りの上に青い正方形が1枚。その右上の角を軸にして、
// 正方形の写しがページをめくるように3Dでぱたんと裏返り、斜め上のマスに着地する。
// 表は前の色、裏は次の色なので、めくるたびに青と黒が入れかわる。
// 3回めくると、角の一点だけで触れ合う4枚の階段ができあがる。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const CORNER_FLIP_FRAMES = 270;

const BLUE = "#1E4FB4";
const BLACK = INK;
const BG = "#EEE8DA";
const BG_EDGE = "#DDD5C3";

const S = 190; // 正方形の一辺
const X0 = 540 - 2 * S; // 0番目のマスの左上
const Y0 = 540 + S;
const cell = (k: number) => ({ x: X0 + k * S, y: Y0 - k * S });
const color = (k: number) => (k % 2 === 0 ? BLUE : BLACK);

const FLIP_START = [52, 100, 148];
const FLIP_LEN = 34;

const flipT = (f: number, i: number) =>
  interpolate(f, [FLIP_START[i], FLIP_START[i] + FLIP_LEN], [0, 1], {
    ...clamp,
    easing: Easing.bezier(0.45, 0, 0.25, 1),
  });

const Face: React.FC<{ c: string; shade: number; back?: boolean }> = ({ c, shade, back }) => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      background: c,
      backfaceVisibility: "hidden",
      WebkitBackfaceVisibility: "hidden",
      transform: back ? "rotate3d(1, 1, 0, 180deg)" : undefined,
    }}
  >
    <div style={{ position: "absolute", inset: 0, background: back ? "#000" : "#FFF", opacity: shade }} />
  </div>
);

export const CornerFlip: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(f, [0, 22], [0, 1], clamp);
  const fadeOut = interpolate(f, [238, 268], [1, 0], clamp);
  const alpha = fadeIn * fadeOut;

  // 最初の1枚は静かに置かれる
  const first = spring({ frame: f - 16, fps, config: { damping: 16, stiffness: 90 } });

  // できあがったあと、ほんの少しだけ引いていく
  const pull = interpolate(f, [186, 250], [1.04, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 48%, ${BG} 52%, ${BG_EDGE} 100%)` }}>
      <AbsoluteFill style={{ opacity: alpha, transform: `scale(${pull})` }}>
        {/* 置かれた正方形 */}
        {[0, 1, 2, 3].map((k) => {
          const landed = k === 0 ? f >= 16 : f >= FLIP_START[k - 1] + FLIP_LEN;
          if (!landed) return null;
          const p = cell(k);
          const sc = k === 0 ? 0.94 + 0.06 * first : 1;
          const o = k === 0 ? Math.min(1, first * 1.4) : 1;
          // 着地の瞬間にぺたっと押しつける
          const press =
            k === 0
              ? 0
              : interpolate(f, [FLIP_START[k - 1] + FLIP_LEN, FLIP_START[k - 1] + FLIP_LEN + 10], [1, 0], clamp);
          return (
            <div
              key={k}
              style={{
                position: "absolute",
                left: p.x,
                top: p.y,
                width: S,
                height: S,
                background: color(k),
                opacity: o,
                transform: `scale(${sc * (1 - 0.015 * Math.sin(press * Math.PI))})`,
              }}
            />
          );
        })}

        {/* めくれている途中の写し */}
        {FLIP_START.map((_, i) => {
          const t = flipT(f, i);
          if (t <= 0 || t >= 1) return null;
          const p = cell(i);
          const deg = 180 * t;
          const lift = Math.sin(t * Math.PI);
          // 軸は右上の角を通る斜めの線
          const tf = `rotate3d(1, 1, 0, ${deg}deg)`;
          return (
            <div key={`flip${i}`} style={{ position: "absolute", inset: 0, perspective: 1500, perspectiveOrigin: `${p.x + S}px ${p.y}px` }}>
              {/* 下に落ちる影 */}
              <div
                style={{
                  position: "absolute",
                  left: p.x + 14 * lift,
                  top: p.y + 22 * lift,
                  width: S,
                  height: S,
                  transformOrigin: "100% 0%",
                  transform: tf,
                  background: "#3A3428",
                  opacity: 0.18 * lift,
                  filter: `blur(${4 + 14 * lift}px)`,
                }}
              />
              <div
                style={{
                  position: "absolute",
                  left: p.x,
                  top: p.y,
                  width: S,
                  height: S,
                  transformOrigin: "100% 0%",
                  transformStyle: "preserve-3d",
                  transform: tf,
                }}
              >
                <Face c={color(i)} shade={0.28 * Math.sin(Math.min(t * 2, 1) * Math.PI / 2) * (t < 0.5 ? 1 : 0)} />
                <Face c={color(i + 1)} shade={0.35 * Math.sin(t * Math.PI) * (t >= 0.5 ? 1 : 0)} back />
              </div>
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
