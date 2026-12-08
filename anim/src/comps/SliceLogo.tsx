import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { INK, PAPER, RED } from "../brand";
import { LOGO_D, LOGO_VIEW } from "../logoPath";

// ロゴに刃が入り、下半分がずれて戻る
export const SliceLogo: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const appear = spring({ frame: f, fps, config: { damping: 200 } });
  const blade = interpolate(f, [30, 52], [-0.2, 1.2], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const shift = spring({ frame: f - 50, fps, config: { damping: 9, stiffness: 120 } }) - spring({ frame: f - 135, fps, config: { damping: 200 } });
  const fade = interpolate(f, [160, 179], [1, 0], { extrapolateLeft: "clamp" });
  const { x, y, w, h } = LOGO_VIEW;
  const cut = (t: number) => `M${x - 10},${y + h * 0.66} L${x + w + 10},${y + h * 0.4}`;
  return (
    <AbsoluteFill style={{ background: INK, justifyContent: "center", alignItems: "center", opacity: fade }}>
      <svg viewBox={`${x - 20} ${y - 40} ${w + 40} ${h + 80}`} style={{ width: 980, opacity: appear, transform: `translateY(${(1 - appear) * 40}px)` }}>
        <defs>
          <clipPath id="top"><path d={`M${x - 20},${y - 40} L${x + w + 20},${y - 40} L${x + w + 20},${y + h * 0.4} L${x - 20},${y + h * 0.66} Z`} /></clipPath>
          <clipPath id="bot"><path d={`M${x - 20},${y + h * 0.66} L${x + w + 20},${y + h * 0.4} L${x + w + 20},${y + h + 40} L${x - 20},${y + h + 40} Z`} /></clipPath>
        </defs>
        <path d={LOGO_D} fill={PAPER} clipPath="url(#top)" />
        <g transform={`translate(${shift * 40},${shift * -1.45})`}><path d={LOGO_D} fill={PAPER} clipPath="url(#bot)" /></g>
        <line x1={x - 10 + (w + 20) * (blade - 0.15)} y1={y + h * 0.66 - (h * 0.26) * (blade - 0.15)} x2={x - 10 + (w + 20) * blade} y2={y + h * 0.66 - h * 0.26 * blade}
          stroke={RED} strokeWidth={5} strokeLinecap="round" opacity={blade > -0.1 && blade < 1.15 ? 1 : 0} />
        <path d={cut(0)} stroke={RED} strokeWidth={2} opacity={interpolate(f, [52, 70, 130, 150], [0, 0.7, 0.7, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
      </svg>
    </AbsoluteFill>
  );
};
