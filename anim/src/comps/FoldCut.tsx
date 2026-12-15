import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED, MUTED } from "../brand";

// 折って切って広げる：丸いシートを扇のように8つに折りたたみ、
// 刃で小さな形を6つ切り抜く。カスが落ちたあと広げると、
// 折り目をはさんで形が鏡うつしにつながり、レースのような模様になる（対称・折り紙の表現）
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const CX = 540;
const CY = 540;
const R = 360; // シートの半径
const A0 = -90; // いちばん上の一枚（基準の扇）の左のふち（度）
const N = 8;
const STEP = 360 / N;

type Pt = [number, number];
const rad = (d: number) => (d * Math.PI) / 180;
const P = (r: number, deg: number): Pt => [CX + r * Math.cos(rad(deg)), CY + r * Math.sin(rad(deg))];
const circ = (c: Pt, r: number, from: number, to: number, n = 36): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = rad(from + ((to - from) * i) / n);
    return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)] as Pt;
  });
const pts = (a: Pt[]) => a.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

// 基準の扇（A0〜A0+45度）
const [ex0, ey0] = P(R, A0);
const [ex1, ey1] = P(R, A0 + STEP);
const WEDGE = `M${CX} ${CY} L${ex0} ${ey0} A${R} ${R} 0 0 1 ${ex1} ${ey1} Z`;

// 切り抜く形：trace＝刃が通る線、piece＝落ちるカス、hole＝あく穴
type Hole = { trace: Pt[]; piece: Pt[]; hole: Pt[] };
const MID = A0 + STEP / 2;
const HOLES: Hole[] = (() => {
  const out: Hole[] = [];
  // 1. 中心の小さな丸（扇の先）
  {
    const arc = circ([CX, CY], 48, A0, A0 + STEP, 16);
    out.push({ trace: arc, piece: [[CX, CY], ...arc], hole: circ([CX, CY], 48, 0, 360, 40) });
  }
  // 2. ひし形の窓
  {
    const d: Pt[] = [P(84, MID), P(120, MID - 8.5), P(156, MID), P(120, MID + 8.5)];
    out.push({ trace: [...d, d[0]], piece: d, hole: d });
  }
  // 3. 左の折り目にかかる半円（広げると丸になる）
  {
    const c = P(190, A0);
    const arc = circ(c, 36, -90, 90, 28);
    out.push({ trace: arc, piece: arc, hole: circ(c, 36, 0, 360, 40) });
  }
  // 4. 右の折り目にかかる三角（広げるとひし形になる）
  {
    const t: Pt[] = [P(222, A0 + STEP), P(262, A0 + STEP - 13), P(302, A0 + STEP)];
    out.push({ trace: t, piece: t, hole: [P(214, A0 + STEP + 5), t[1], P(310, A0 + STEP + 5)] });
  }
  // 5. 小さな丸の窓
  {
    const c = P(272, A0 + 14);
    const ring = circ(c, 18, -90, 270, 28);
    out.push({ trace: ring, piece: ring, hole: ring });
  }
  // 6. 外のふちの波（スカラップ）
  {
    const c = P(R, MID);
    const arc = circ(c, 46, MID + 90, MID + 270, 28);
    out.push({ trace: arc, piece: arc, hole: circ(c, 46, 0, 360, 40) });
  }
  return out;
})();

// 線の上の、割合 u の位置まで
const partial = (line: Pt[], u: number): { path: Pt[]; tip: Pt; dir: number } => {
  const seg = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  const total = seg.reduce((a, b) => a + b, 0);
  let left = total * Math.max(0, Math.min(1, u));
  const path: Pt[] = [line[0]];
  for (let i = 0; i < seg.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (left <= seg[i] || i === seg.length - 1) {
      const k = seg[i] === 0 ? 0 : Math.min(1, left / seg[i]);
      const tip: Pt = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      path.push(tip);
      return { path, tip, dir };
    }
    path.push(b);
    left -= seg[i];
  }
  return { path, tip: line[line.length - 1], dir: 0 };
};

const centroid = (a: Pt[]): Pt => [a.reduce((s, p) => s + p[0], 0) / a.length, a.reduce((s, p) => s + p[1], 0) / a.length];

const CUT0 = 62; // 切りはじめ
const CUT_LEN = 11; // 1つの形を切るコマ数

export const FoldCut: React.FC = () => {
  const f = useCurrentFrame();

  const fade = interpolate(f, [0, 20, 188, 210], [0, 1, 1, 0], clamp);

  // 折る（0＝広げた状態、1＝たたんだ状態）
  const foldAt = (i: number) => {
    const fold = interpolate(f, [20 + i * 2, 46 + i * 2], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
    const open = interpolate(f, [136 + i * 1.5, 160 + i * 1.5], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
    return fold * (1 - open);
  };
  const folded = Math.max(...Array.from({ length: N }, (_, i) => foldAt(i)));

  // カメラ：たたんだ扇に寄って、切り終わったら引く
  const zoom = interpolate(f, [44, 64, 126, 146], [0, 1, 1, 0], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const focus = centroid([[CX, CY], P(R, A0), P(R, MID), P(R, A0 + STEP)]);
  const s = 1 + 0.55 * zoom;
  const px = CX + (focus[0] - CX) * zoom;
  const py = CY + (focus[1] - CY) * zoom;
  // 最後はゆっくり回る
  const spin = interpolate(f, [150, 210], [0, 16], { ...clamp, easing: Easing.out(Easing.quad) });

  const cutState = HOLES.map((_, k) => interpolate(f, [CUT0 + k * CUT_LEN, CUT0 + (k + 1) * CUT_LEN - 1], [0, 1], clamp));
  const active = cutState.findIndex((u) => u > 0 && u < 1);
  const bladeIn = interpolate(f, [CUT0 - 8, CUT0, CUT0 + HOLES.length * CUT_LEN, CUT0 + HOLES.length * CUT_LEN + 8], [0, 1, 1, 0], clamp);

  // 刃の位置（切っていないときは次の形の始点へすべる）
  let tip: Pt = HOLES[0].trace[0];
  if (active >= 0) tip = partial(HOLES[active].trace, cutState[active]).tip;
  else {
    const done = cutState.filter((u) => u >= 1).length;
    if (done >= HOLES.length) tip = HOLES[HOLES.length - 1].trace[HOLES[HOLES.length - 1].trace.length - 1];
    else tip = HOLES[done].trace[0];
  }

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fade }}>
        <defs>
          {/* カッティングマットの目盛り */}
          <pattern id="mat" width="54" height="54" patternUnits="userSpaceOnUse">
            <rect width="54" height="54" fill={PAPER} />
            <path d="M0 0.5 H54 M0.5 0 V54" stroke={MUTED} strokeOpacity="0.28" strokeWidth="1" />
            <path d="M27 0 V54 M0 27 H54" stroke={MUTED} strokeOpacity="0.12" strokeWidth="1" />
          </pattern>
          <mask id="cutmask" maskUnits="userSpaceOnUse" x="-200" y="-200" width="1480" height="1480">
            <rect x="-200" y="-200" width="1480" height="1480" fill="#fff" />
            {HOLES.map((h, k) => (cutState[k] >= 1 ? <polygon key={k} points={pts(h.hole)} fill="#000" /> : null))}
          </mask>
        </defs>

        <rect width={1080} height={1080} fill="url(#mat)" />

        <g transform={`translate(540 540) scale(${s}) translate(${-px} ${-py})`}>
          <g transform={`rotate(${spin} ${CX} ${CY})`}>
            {/* 影 */}
            {Array.from({ length: N }, (_, j) => {
              const i = N - 1 - j;
              const u = foldAt(i);
              const odd = i % 2 === 1;
              const rot = odd ? STEP + i * STEP * (1 - u) : i * STEP * (1 - u);
              const mirror = odd ? `translate(${CX} 0) scale(-1 1) translate(${-CX} 0)` : "";
              return (
                <g key={`s${i}`} transform={`translate(6 10) rotate(${rot} ${CX} ${CY}) ${mirror}`}>
                  <path d={WEDGE} fill={INK} opacity={0.1} mask="url(#cutmask)" />
                </g>
              );
            })}
            {/* シート本体：奥の扇から描く。たたむと少しずつずれて厚みが見える */}
            {Array.from({ length: N }, (_, j) => {
              const i = N - 1 - j;
              const u = foldAt(i);
              const odd = i % 2 === 1;
              const rot = odd ? STEP + i * STEP * (1 - u) : i * STEP * (1 - u);
              const mirror = odd ? `translate(${CX} 0) scale(-1 1) translate(${-CX} 0)` : "";
              const off = i * 1.6 * u;
              const shade = odd ? "#A13E24" : RED;
              return (
                <g key={i} transform={`translate(${off} ${off}) rotate(${rot} ${CX} ${CY}) ${mirror}`}>
                  <path d={WEDGE} fill={shade} stroke="#8A341E" strokeWidth={1.4} strokeOpacity={0.35 + 0.4 * u} mask="url(#cutmask)" />
                </g>
              );
            })}

            {/* 刃の通った線 */}
            {HOLES.map((h, k) => {
              const u = cutState[k];
              if (u <= 0 || u >= 1) return null;
              return (
                <polyline key={`t${k}`} points={pts(partial(h.trace, u).path)} fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
              );
            })}

            {/* 落ちるカス */}
            {HOLES.map((h, k) => {
              const t0 = CUT0 + (k + 1) * CUT_LEN - 1;
              const t = f - t0;
              if (t < 0 || t > 26 || folded < 0.5) return null;
              const c = centroid(h.piece);
              const lift = interpolate(t, [0, 5], [0, -10], clamp);
              const drop = t > 5 ? 0.9 * (t - 5) ** 2 : 0;
              const dx = (k % 2 === 0 ? 1 : -1) * t * 1.6;
              const rot = (k % 2 === 0 ? 1 : -1) * t * 4;
              const op = interpolate(t, [0, 14, 26], [1, 1, 0], clamp);
              return (
                <g key={`p${k}`} opacity={op} transform={`translate(${dx} ${lift + drop}) rotate(${rot} ${c[0]} ${c[1]})`}>
                  <polygon points={pts(h.piece)} fill="#8A341E" transform="translate(2 3)" />
                  <polygon points={pts(h.piece)} fill={RED} stroke="#8A341E" strokeWidth={1.2} />
                </g>
              );
            })}
          </g>

          {/* カッターナイフ */}
          <g opacity={bladeIn} transform={`translate(${tip[0]} ${tip[1]}) rotate(-28)`}>
            <g transform="translate(5 8)" opacity={0.15}>
              <polygon points="0,0 9,-34 -9,-34" fill={INK} />
              <rect x={-12} y={-210} width={24} height={176} rx={8} fill={INK} />
            </g>
            <polygon points="0,0 9,-34 -9,-34" fill="#D9D5CA" stroke={MUTED} strokeWidth={1} />
            <polygon points="0,0 3,-34 -9,-34" fill="#EDEAE2" />
            <rect x={-12} y={-210} width={24} height={176} rx={8} fill={INK} />
            <rect x={-4} y={-196} width={8} height={60} rx={3} fill={RED} opacity={0.85} />
          </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
};
