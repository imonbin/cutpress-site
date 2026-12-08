import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 切りやすい形（丸・三角・稲妻・しずく）が跳ねて並ぶ
const SHAPES = [
  { d: "M0 -90 A90 90 0 1 1 0 90 A90 90 0 1 1 0 -90 Z", c: RED },
  { d: "M0 -100 L95 80 L-95 80 Z", c: "#F4D23C" },
  { d: "M-20 -110 L60 -110 L20 -10 L80 -10 L-40 120 L0 20 L-60 20 Z", c: PAPER },
  { d: "M0 -110 Q90 20 60 70 A70 70 0 0 1 -60 70 Q-90 20 0 -110 Z", c: "#5B8FC9" },
];
export const ShapeBounce: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const end = interpolate(f, [160, 179], [1, 0], { extrapolateLeft: "clamp" });
  return (
    <AbsoluteFill style={{ background: INK, opacity: end }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080}>
        {SHAPES.map((s, i) => {
          const t = spring({ frame: f - 10 - i * 12, fps, config: { damping: 7, stiffness: 90 } });
          const x = 210 + i * 220;
          const y = interpolate(t, [0, 1], [-200, 540]);
          const spin = interpolate(f, [0, 180], [0, 360 * (i % 2 ? -1 : 1)]) * (f > 100 ? 1 : 0);
          return <path key={i} d={s.d} fill={s.c} transform={`translate(${x} ${y}) rotate(${spin}) scale(${0.9 + Math.sin((f + i * 10) / 8) * 0.05})`} />;
        })}
        <rect x={140} y={700} width={800} height={6} fill={MUTEDLINE} />
      </svg>
    </AbsoluteFill>
  );
};
const MUTEDLINE = "#3a3c3f";
