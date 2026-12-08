import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 工房のリズム：4つの窓で「切る・カス取り・プレス・圧着」が順番にくり返す分割画面のループ
const PERIOD = 60;
const PANEL = 500;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

const phase = (f: number, offset: number) => (((f - offset) % PERIOD) + PERIOD) % PERIOD / PERIOD;
const ramp = (t: number, a: number, b: number) => interpolate(t, [a, b], [0, 1], { ...clamp, easing: ease });

// 1. 刃が円を切る
const Cut: React.FC<{ t: number }> = ({ t }) => {
  const d = ramp(t, 0.05, 0.7);
  const fade = 1 - ramp(t, 0.82, 0.98);
  const r = 140;
  const C = 2 * Math.PI * r;
  const ang = -Math.PI / 2 + d * Math.PI * 2;
  const bx = 250 + r * Math.cos(ang);
  const by = 250 + r * Math.sin(ang);
  return (
    <g>
      <rect width={PANEL} height={PANEL} fill={INK} />
      <circle cx={250} cy={250} r={r} fill="none" stroke="#2a2b2c" strokeWidth={10} />
      <circle cx={250} cy={250} r={r} fill="none" stroke={PAPER} strokeWidth={10} strokeLinecap="round"
        strokeDasharray={C} strokeDashoffset={C * (1 - d)} transform="rotate(-90 250 250)" opacity={fade} />
      <g transform={`translate(${bx} ${by})`} opacity={fade}>
        <path d="M0 0 L-14 -60 L14 -60 Z" fill={RED} />
        <rect x={-18} y={-120} width={36} height={62} rx={8} fill={MUTED} />
      </g>
    </g>
  );
};

// 2. カス取り：赤いシートの余白がめくれて三角が残る
const TRI = "M250 150 L345 330 L155 330 Z";
const Weed: React.FC<{ t: number }> = ({ t }) => {
  const p = ramp(t, 0.12, 0.62);
  const back = ramp(t, 0.82, 0.98);
  const top = 90 + 340 * p;
  const curl = Math.sin(p * Math.PI) * 26;
  return (
    <g>
      <rect width={PANEL} height={PANEL} fill={PAPER} />
      <path d={TRI} fill={RED} />
      <defs>
        <clipPath id="weed-rest"><rect x={0} y={top} width={PANEL} height={PANEL} /></clipPath>
      </defs>
      <g clipPath="url(#weed-rest)" opacity={p >= 1 ? back : 1}>
        <path fillRule="evenodd" d={`M90 90 H410 V410 H90 Z ${TRI}`} fill={RED} />
        <path d={TRI} fill="none" stroke="#7a2c19" strokeWidth={3} />
      </g>
      {p > 0 && p < 1 && (
        <path d={`M90 ${top} Q250 ${top - curl * 2} 410 ${top} L410 ${top - curl} Q250 ${top - curl * 3} 90 ${top - curl} Z`}
          fill="#7a2c19" />
      )}
    </g>
  );
};

// 3. プレスが降りて、Tシャツに柄がつく
const SHIRT = "M195 250 L225 232 Q250 248 275 232 L305 250 L345 290 L318 316 L305 302 L305 455 L195 455 L195 302 L182 316 L155 290 Z";
const Press: React.FC<{ t: number }> = ({ t }) => {
  const down = ramp(t, 0.08, 0.32);
  const up = ramp(t, 0.5, 0.72);
  const y = 40 + 150 * (down - up);
  const mark = ramp(t, 0.5, 0.6) * (1 - ramp(t, 0.84, 0.98));
  return (
    <g>
      <rect width={PANEL} height={PANEL} fill={INK} />
      <path d={SHIRT} fill={PAPER} />
      <circle cx={250} cy={320} r={34} fill={RED} opacity={mark} />
      <rect x={244} y={y - 200} width={12} height={200} fill="#3a3b3c" />
      <rect x={130} y={y} width={240} height={36} rx={6} fill={MUTED} />
      <rect x={130} y={y + 30} width={240} height={6} fill="#6b675f" />
    </g>
  );
};

// 4. ヘラでこすると、色が移る
const Squeegee: React.FC<{ t: number }> = ({ t }) => {
  const s = ramp(t, 0.1, 0.6);
  const fade = 1 - ramp(t, 0.82, 0.98);
  const x = 100 + 300 * s;
  const tilt = interpolate(t, [0.05, 0.12, 0.6, 0.7], [0, 12, 12, 0], clamp);
  const tool = ramp(t, 0, 0.08) * (1 - ramp(t, 0.64, 0.76));
  return (
    <g>
      <rect width={PANEL} height={PANEL} fill={PAPER} />
      <rect x={100} y={110} width={300} height={280} fill="#E6E2D8" />
      <rect x={100} y={110} width={x - 100} height={280} fill={RED} opacity={fade} />
      <g transform={`translate(${x} 250) rotate(${tilt})`} opacity={tool}>
        <rect x={-10} y={-170} width={20} height={340} rx={10} fill={INK} />
        <rect x={-4} y={-150} width={8} height={300} rx={4} fill={MUTED} />
      </g>
    </g>
  );
};

const POS = [
  { x: 30, y: 30, off: 0, C: Cut },
  { x: 550, y: 30, off: 15, C: Weed },
  { x: 550, y: 550, off: 30, C: Press },
  { x: 30, y: 550, off: 45, C: Squeegee },
];

export const WorkshopRhythm: React.FC = () => {
  const f = useCurrentFrame();
  const fadeIn = interpolate(f, [0, 15], [0, 1], clamp);
  const fadeOut = interpolate(f, [164, 179], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ background: "#DDD9CF" }}>
      <svg viewBox="0 0 1080 1080" width={1080} height={1080} style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <clipPath id="panel"><rect width={PANEL} height={PANEL} rx={18} /></clipPath>
        </defs>
        {POS.map(({ x, y, off, C }, i) => {
          const t = phase(f, off);
          // その窓の番がきたら、ほんの少しだけ前に出る
          const pop = 1 + 0.015 * Math.sin(Math.min(t / 0.7, 1) * Math.PI);
          return (
            <g key={i} transform={`translate(${x + 250} ${y + 250}) scale(${pop}) translate(-250 -250)`}>
              <g clipPath="url(#panel)"><C t={t} /></g>
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
