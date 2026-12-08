import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED } from "../brand";

// カス取り：シートの余白がめくれて、切った形だけが残る
const STAR = "M540 250 L610 450 L820 450 L650 570 L715 780 L540 650 L365 780 L430 570 L260 450 L470 450 Z";
export const Weeding: React.FC = () => {
  const f = useCurrentFrame();
  const cut = interpolate(f, [10, 60], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const peel = interpolate(f, [70, 130], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
  const end = interpolate(f, [160, 179], [1, 0], { extrapolateLeft: "clamp" });
  const p = peel * 1400;
  return (
    <AbsoluteFill style={{ background: PAPER, opacity: end }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080}>
        <defs>
          <clipPath id="rest"><path d={`M${p - 300},-200 L1400,-200 L1400,1400 L${p - 900},1400 Z`} transform="rotate(0)" /></clipPath>
          <linearGradient id="flap" x1="0" x2="1"><stop offset="0" stopColor="#5b1f12" /><stop offset="1" stopColor={RED} /></linearGradient>
        </defs>
        <path d={STAR} fill={RED} />
        <g clipPath="url(#rest)">
          <path fillRule="evenodd" d={`M140 140 H940 V940 H140 Z ${STAR}`} fill={RED} />
          <path d={STAR} fill="none" stroke={INK} strokeWidth={4} strokeDasharray="3000" strokeDashoffset={3000 * cut} />
        </g>
        {peel > 0 && peel < 1 && <path d={`M${p - 300},-200 L${p - 900},1400 L${p - 980},1400 L${p - 330},-200 Z`} fill="url(#flap)" opacity={0.9} />}
      </svg>
    </AbsoluteFill>
  );
};
