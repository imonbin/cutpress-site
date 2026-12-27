import { AbsoluteFill, interpolate, useCurrentFrame, Easing, random } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 詰まっていく山形：デザイン案 041 を動かす。
// 山形を1枚ずつ上から落として積んでいく。山形のあいだには見えないばねがあり、
// 上に乗る枚数が多い下のほうほど、ばねが縮んですき間がせまくなる。
// 重さだけで「下ほど詰まる」リズムが生まれる、という見立て。
// 最後にプレスの板が上から押して、離すとまたふわりと戻る。
// 動きはフレームごとに計算せず、はじめに一度だけばねの計算をして配列にしておく。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const SPRING_STACK_FRAMES = 270;

const BORDEAUX = "#6E2232";
const N = 5;
const W = 600; // 山形の幅
const RISE = 170; // 山の高さ
const TH = 62; // 山形の太さ（たて方向）
const P0 = 200; // ばねの自然な間隔
const SAG = 30; // 1枚ぶんの重さでばねが縮む量
const FLOOR = 905; // 床の画面上の位置
const DROPS = [16, 44, 72, 100, 128]; // 下の段から順に落とす
const START_H = 1060; // 落とし始める高さ（画面の外）

const G = 2200; // 重力 px/s^2
const K = G / SAG; // ばねの強さ（質量1）
const KF = K * 30; // 床
const KH = K * 40; // 山形どうしがぶつかるときの固さ
const C = 2 * 0.22 * Math.sqrt(K); // 減衰
const VMAX = 700; // 落ちるときの最高速度（空気のていこう）

// プレス板の下面の高さ（床から）
const TOP_EQ = P0 * 4 - SAG * (4 + 3 + 2 + 1) + RISE + TH;
const plateH = (f: number) => {
  const down = interpolate(f, [182, 214], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const up = interpolate(f, [222, 242], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const low = TOP_EQ - 66;
  const high = 1160;
  return high + (low - high) * down + (high - low) * up;
};

type State = { h: number[]; rot: number[]; landed: boolean[] };

const simulate = (): State[] => {
  const out: State[] = [];
  const h = Array(N).fill(START_H);
  const v = Array(N).fill(0);
  const th = Array(N).fill(0);
  const om = Array(N).fill(0);
  const landed = Array(N).fill(false);
  const active = Array(N).fill(false);
  const SUB = 40;
  const dt = 1 / 30 / SUB;
  for (let f = 0; f <= SPRING_STACK_FRAMES; f++) {
    for (let s = 0; s < SUB; s++) {
      const t = f + s / SUB;
      for (let i = 0; i < N; i++) {
        if (!active[i] && t >= DROPS[i]) {
          active[i] = true;
          v[i] = -120;
          th[i] = (random(`r${i}`) - 0.5) * 5;
          om[i] = (random(`w${i}`) - 0.5) * 8;
        }
      }
      const a = Array(N).fill(0);
      for (let i = 0; i < N; i++) {
        if (!active[i]) continue;
        a[i] -= G;
        if (i === 0) {
          if (h[0] < 0) {
            a[0] += Math.max(0, KF * -h[0] - C * 3 * v[0]);
            landed[0] = true;
          }
          continue;
        }
        const j = i - 1;
        const d = h[i] - h[j];
        if (d < P0) {
          let fz = K * (P0 - d) - C * (v[i] - v[j]);
          if (d < TH + 8) fz += KH * (TH + 8 - d);
          fz = Math.max(0, fz);
          a[i] += fz;
          a[j] -= fz;
          landed[i] = true;
        }
      }
      // プレス板
      const top = h[N - 1] + RISE + TH;
      const ph = plateH(t);
      if (active[N - 1] && top > ph) a[N - 1] -= Math.max(0, K * 5 * (top - ph) + C * 4 * v[N - 1]);
      for (let i = 0; i < N; i++) {
        if (!active[i]) continue;
        // 乗ったあとは空気と台のていこうで少しずつ落ち着く
        if (landed[i]) a[i] -= 4.5 * v[i];
        v[i] += a[i] * dt;
        if (!landed[i]) v[i] = Math.max(v[i], -VMAX);
        h[i] += v[i] * dt;
        // かたむき：落ちているあいだはゆらゆら、乗ったらばねで水平にもどる
        if (landed[i]) {
          om[i] += (-260 * th[i] - 24 * om[i]) * dt;
        }
        th[i] += om[i] * dt;
      }
    }
    out.push({ h: [...h], rot: [...th], landed: [...landed] });
  }
  return out;
};

const SIM = simulate();

const CHEV = `M${-W / 2} 0 L0 ${-RISE} L${W / 2} 0 L${W / 2} ${-TH} L0 ${-RISE - TH} L${-W / 2} ${-TH} Z`;

export const SpringStack: React.FC = () => {
  const f = useCurrentFrame();
  const st = SIM[Math.min(f, SIM.length - 1)];
  const fadeIn = interpolate(f, [0, 16], [0, 1], clamp);
  const fadeOut = interpolate(f, [244, 268], [1, 0], clamp);

  const ph = plateH(f);
  const plateY = FLOOR - ph;
  // 板が熱をもつ：押しているあいだだけ下のふちが赤く
  const heat = interpolate(f, [202, 212, 222, 236], [0, 1, 1, 0], clamp);

  // 影：積み上がるほど少し広がる
  const landedCount = st.landed.filter(Boolean).length;
  const shadowW = 320 + landedCount * 14;

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <radialGradient id="ss-light" cx="50%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.55} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </radialGradient>
          <filter id="ss-soft" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation={12} />
          </filter>
          <linearGradient id="ss-plate" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2A2B2D" />
            <stop offset="100%" stopColor={INK} />
          </linearGradient>
        </defs>
        <rect width={1080} height={1080} fill="url(#ss-light)" />

        {/* 床の影 */}
        <ellipse cx={540} cy={FLOOR + 12} rx={shadowW} ry={20} fill="#000" opacity={0.1 + 0.02 * landedCount} filter="url(#ss-soft)" />
        <line x1={170} x2={910} y1={FLOOR + 1} y2={FLOOR + 1} stroke="#D9D3C6" strokeWidth={3} strokeLinecap="round" />

        {/* 山形 */}
        {st.h.map((h, i) => {
          const y = FLOOR - Math.max(h, -4);
          return (
            <g key={i} transform={`translate(540 ${y}) rotate(${st.rot[i]} 0 ${-RISE / 2})`}>
              <path d={CHEV} fill="#000" opacity={0.08} transform="translate(6 10)" filter="url(#ss-soft)" />
              <path d={CHEV} fill={BORDEAUX} stroke={BORDEAUX} strokeWidth={1.5} strokeLinejoin="round" />
              {/* 切り口のわずかなつや */}
              <path d={`M${-W / 2 + 4} ${-TH + 2} L0 ${-RISE - TH + 2} L${W / 2 - 4} ${-TH + 2}`} stroke="#FFFFFF" strokeOpacity={0.12} strokeWidth={3} fill="none" />
            </g>
          );
        })}

        {/* プレス板 */}
        <g transform={`translate(540 ${plateY})`}>
          <rect x={-380} y={-460} width={760} height={460} rx={10} fill="url(#ss-plate)" />
          <rect x={-380} y={-16} width={760} height={16} rx={4} fill={RED} opacity={0.25 + 0.75 * heat} />
          <rect x={-60} y={-560} width={120} height={110} fill={INK} />
        </g>
      </svg>
    </AbsoluteFill>
  );
};
