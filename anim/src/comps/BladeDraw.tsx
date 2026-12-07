import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED } from "../brand";

// カッターの刃が線をなぞって、山と太陽の形が切り出される
const D = "M160 800 L400 420 L520 600 L640 360 L920 800 Z";
export const BladeDraw: React.FC = () => {
  const f = useCurrentFrame();
  const draw = interpolate(f, [10, 100], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const fill = interpolate(f, [100, 125], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const sun = interpolate(f, [115, 145], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.back(2)) });
  const end = interpolate(f, [165, 179], [1, 0], { extrapolateLeft: "clamp" });
  return (
    <AbsoluteFill style={{ background: PAPER, opacity: end }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080}>
        <circle cx={760} cy={300} r={110 * sun} fill={RED} />
        <path d={D} fill={INK} opacity={fill} />
        <path d={D} fill="none" stroke={INK} strokeWidth={6} strokeLinejoin="round" strokeDasharray="2400" strokeDashoffset={2400 * draw} />
      </svg>
    </AbsoluteFill>
  );
};
