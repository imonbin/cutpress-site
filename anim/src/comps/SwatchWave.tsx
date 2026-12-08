import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { INK } from "../brand";

// ボディ色見本が波のようにめくれる
const COLORS = ["#F3F0E8","#D9D9D6","#3B3D40","#2E3A5C","#5B8FC9","#CFE8DC","#2F5D3A","#6B6A3A","#F4D23C","#EE7A2E","#B4472A","#7A2638","#E8B4C0","#E2D8C3","#8FB3C7","#5A5B3C"];
export const SwatchWave: React.FC = () => {
  const f = useCurrentFrame();
  const end = interpolate(f, [160, 179], [1, 0], { extrapolateLeft: "clamp" });
  const start = interpolate(f, [0, 20], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ background: INK, opacity: end * start, justifyContent: "center", alignItems: "center" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 200px)", gap: 24, perspective: 1200 }}>
        {COLORS.map((c, i) => {
          const r = i % 4, row = Math.floor(i / 4);
          const phase = (f - (r + row) * 6) / 14;
          const flip = Math.sin(phase) * 35;
          return <div key={i} style={{ width: 200, height: 200, borderRadius: 14, background: c, transform: `rotateX(${flip}deg) rotateY(${flip * 0.6}deg) translateZ(${Math.cos(phase) * 20}px)`, boxShadow: "0 12px 30px rgba(0,0,0,.35)" }} />;
        })}
      </div>
    </AbsoluteFill>
  );
};
