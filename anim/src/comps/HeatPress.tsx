import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { INK, PAPER, RED } from "../brand";

// プレス機が降りて、Tシャツに柄がつく
const SHIRT = "M360 300 L460 260 Q540 310 620 260 L720 300 L820 420 L730 470 L700 430 L700 840 L380 840 L380 430 L350 470 L260 420 Z";
export const HeatPress: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const down = spring({ frame: f - 20, fps, config: { damping: 18 } }) - spring({ frame: f - 100, fps, config: { damping: 18 } });
  const printed = f > 100;
  const glow = interpolate(f, [45, 70, 100], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pop = spring({ frame: f - 105, fps, config: { damping: 8 } });
  const end = interpolate(f, [165, 179], [1, 0], { extrapolateLeft: "clamp" });
  return (
    <AbsoluteFill style={{ background: INK, opacity: end }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080}>
        <rect x={200} y={880} width={680} height={40} rx={8} fill="#2a2c2e" />
        <path d={SHIRT} fill={PAPER} />
        {printed && <g transform={`translate(540 560) scale(${0.6 + pop * 0.4}) translate(-540 -560)`}>
          <circle cx={540} cy={540} r={95} fill={RED} />
          <path d="M440 650 L540 560 L640 650 Z" fill={INK} />
        </g>}
        <g transform={`translate(0 ${-420 + down * 380})`}>
          <rect x={240} y={420} width={600} height={70} rx={10} fill="#3a3c3f" />
          <rect x={250} y={485} width={580} height={14} fill={RED} opacity={0.4 + glow * 0.6} />
          <rect x={520} y={-200} width={40} height={620} fill="#2a2c2e" />
        </g>
        <rect x={0} y={0} width={1080} height={1080} fill={RED} opacity={glow * 0.12} />
      </svg>
    </AbsoluteFill>
  );
};
