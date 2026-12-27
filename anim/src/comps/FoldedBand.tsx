import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";
import { INK, PAPER, RED } from "../brand";

// 折りたたまれた帯：デザイン案 040 を動かす。
// まっすぐな1本の帯に、少しななめの折り目を4本つけ、手前から順にじゃばらに折り返していく。
// 折るたびに裏の赤があらわれ、黒と赤がジグザグに入れかわる形になる。
// 折り目のまわりの回転は、3Dの回転を正面から見た形（折り目と直角の方向だけ cos で縮む）で描く。
// 最後はカメラが引いて、Tシャツの胸の柄になる。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

type P = [number, number];

// 帯の形（帯の中の座標：帯は x 方向にまっすぐ、y は -T/2〜T/2）
const T = 112; // 帯の太さ
const L = 470; // 1区間の長さ（中心線で）
const G = (22 * Math.PI) / 180; // 折り返したときの開き角
const PHI = Math.PI / 2 - G / 2; // 折り目の角度（帯の向きから）
const N = 5; // 区間の数（黒・赤・黒・赤・黒）
const S = Array.from({ length: N + 1 }, (_, i) => i * L); // 折り目（と両端）の中心線上の位置
const U: P = [Math.cos(PHI), Math.sin(PHI)]; // 折り目の向き
const NV: P = [-Math.sin(PHI), Math.cos(PHI)]; // 折り目と直角の向き
const DX = T / 2 / Math.tan(PHI); // 折り目が帯のふちで中心線からずれる量

// 区間 k の四角形（折り目 k と k+1 のあいだ）
const panel = (k: number): P[] => [
  [S[k] - DX, -T / 2],
  [S[k + 1] - DX, -T / 2],
  [S[k + 1] + DX, T / 2],
  [S[k] + DX, T / 2],
];

// 折り目 i（区間 i-1 と i のあいだ）のまわりに角度 th だけ回したときの見え方
const foldAt = (i: number, th: number) => {
  const c = Math.cos(th);
  return (p: P): P => {
    const dx = p[0] - S[i];
    const dy = p[1];
    const a = dx * U[0] + dy * U[1];
    const b = (dx * NV[0] + dy * NV[1]) * c;
    return [S[i] + U[0] * a + NV[0] * b, U[1] * a + NV[1] * b];
  };
};

// 折る順番：手前（折り目1）から。下へもぐる折りと上へかぶさる折りを交互に（じゃばら）
const FOLDS: Record<number, [number, number]> = {
  1: [52, 86],
  2: [84, 116],
  3: [114, 144],
  4: [142, 172],
};
const UNDER: Record<number, boolean> = { 1: true, 2: false, 3: true, 4: false };

const anglesAt = (f: number) => {
  const a = [0, 0, 0, 0, 0];
  for (const k of [1, 2, 3, 4]) a[k] = interpolate(f, FOLDS[k], [0, Math.PI], { ...clamp, easing: ease });
  return a;
};

// 区間 j の点を画面上へ（内側の折り目から順にかける）
const placer = (angles: number[], j: number) => (p: P): P => {
  let q = p;
  for (let i = j; i >= 1; i--) q = foldAt(i, angles[i])(q);
  return q;
};
const polysAt = (angles: number[]) => Array.from({ length: N }, (_, j) => panel(j).map(placer(angles, j)));

// 重なりの順番（下から）。折る区間はまとめて上か下へ動き、裏返ると中の順番が逆になる
const orderAt = (angles: number[]) => {
  let order = [0, 1, 2, 3, 4];
  for (const k of [1, 2, 3, 4]) {
    const th = angles[k];
    if (th <= 0) break;
    const moving = order.filter((j) => j >= k);
    const still = order.filter((j) => j < k);
    const m = th > Math.PI / 2 ? [...moving].reverse() : moving;
    order = UNDER[k] ? [...m, ...still] : [...still, ...m];
    if (th < Math.PI) break;
  }
  return order;
};

const TILT = 6; // 画面の中での帯の傾き（度）
const rot = (p: P): P => {
  const r = (TILT * Math.PI) / 180;
  return [p[0] * Math.cos(r) - p[1] * Math.sin(r), p[0] * Math.sin(r) + p[1] * Math.cos(r)];
};

// カメラ用（傾けたあとの座標で）：前後のコマも見て（いちばん引いた大きさ・中心の平均）、帯全体の入る大きさと中心をなめらかに
const camAt = (f: number) => {
  let sc = 9, x = 0, y = 0, n = 0;
  for (let d = -10; d <= 10; d += 2) {
    const pts = polysAt(anglesAt(Math.max(52, f + d))).flat().map(rot);
    const minX = Math.min(...pts.map((p) => p[0]));
    const maxX = Math.max(...pts.map((p) => p[0]));
    const minY = Math.min(...pts.map((p) => p[1]));
    const maxY = Math.max(...pts.map((p) => p[1]));
    sc = Math.min(sc, 1.25, 880 / (maxX - minX), 760 / (maxY - minY));
    x += (minX + maxX) / 2;
    y += (minY + maxY) / 2;
    n++;
  }
  return { fit: sc, cx: x / n, cy: y / n };
};

const mix = (a: string, b: string, t: number) => {
  const h = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(h(a, i) + (h(b, i) - h(a, i)) * t)).join(",")})`;
};

// Tシャツの形（中心が胸のあたり、幅およそ 1000）
const SHIRT_D =
  "M-150 -440 C-90 -400 90 -400 150 -440 L330 -380 L520 -170 L400 -50 L310 -140 L310 470 L-310 470 L-310 -140 L-400 -50 L-520 -170 L-330 -380 Z";

export const FoldedBand: React.FC = () => {
  const f = useCurrentFrame();

  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [282, 300], [1, 0], clamp);

  // 帯が左からすっと伸びてくる
  const draw = interpolate(f, [6, 44], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  // 折り目の点線がうっすら入る
  const creaseOp = interpolate(f, [30, 46], [0, 1], clamp);

  const angles = anglesAt(f);
  const place = (j: number) => placer(angles, j);
  const polys = polysAt(angles);

  // 表か裏か（折り目ごとの cos の符号のかけ算）と、ななめになったときの明るさ
  const face = (j: number) => {
    let sign = 1;
    let tilt = 1;
    for (let i = 1; i <= j; i++) {
      const c = Math.cos(angles[i]);
      sign *= c >= 0 ? 1 : -1;
      if (angles[i] > 0 && angles[i] < Math.PI) tilt = Math.abs(c);
    }
    const base = sign > 0 ? INK : RED;
    const lit = sign > 0 ? "#4A4C4F" : "#D9714F";
    return mix(lit, base, Math.pow(tilt, 0.6));
  };

  // カメラ：いまの帯全体が入るように寄っていく。最後は引いてTシャツを見せる
  const { fit: camFit, cx, cy } = camAt(f);
  const pull = interpolate(f, [186, 232], [0, 1], { ...clamp, easing: ease });
  const scale = interpolate(pull, [0, 1], [camFit, 0.7]);
  const camY = interpolate(pull, [0, 1], [0, -40]); // 胸の位置へ少し上げる

  const shirtOp = interpolate(f, [192, 226], [0, 1], clamp);
  const shirtS = interpolate(f, [192, 236], [1.12, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  // 最後に小さく「プレス」して落ち着く
  const press = interpolate(f, [238, 245, 258], [0, 1, 0], clamp);
  const breathe = 1 - 0.018 * press;

  const order = orderAt(angles);
  const toD = (poly: P[]) => `M${poly.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")} Z`;

  // 伸びてくるときのクリップ（帯の中の座標）
  const revealX = -DX - 10 + draw * (S[N] + 2 * DX + 20);

  // 折っているあいだは影を少し濃く
  let shadowOp = 0;
  for (const k of [1, 2, 3, 4]) shadowOp = Math.max(shadowOp, Math.sin(angles[k]));

  return (
    <AbsoluteFill style={{ backgroundColor: PAPER, opacity: fadeIn * fadeOut }}>
      <svg width={1080} height={1080} viewBox="-540 -540 1080 1080">
        <defs>
          <clipPath id="reveal">
            <rect x={-2000} y={-400} width={revealX + 2000} height={800} />
          </clipPath>
          <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation={14} />
          </filter>
          <radialGradient id="light" cx="50%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.5} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </radialGradient>
        </defs>
        <rect x={-540} y={-540} width={1080} height={1080} fill="url(#light)" />

        {/* Tシャツ */}
        <g opacity={shirtOp} transform={`translate(0 ${70 + (1 - shirtOp) * 30}) scale(${shirtS})`}>
          <path d={SHIRT_D} fill="#000" opacity={0.08} filter="url(#soft)" transform="translate(10 18)" />
          <path d={SHIRT_D} fill="#E7DECB" />
          <path d="M-150 -440 C-90 -400 90 -400 150 -440 C110 -382 -110 -382 -150 -440 Z" fill="#D8CEB8" />
          <path d="M-310 -140 L-310 470 M310 -140 L310 470" stroke="#D2C8B2" strokeWidth={3} fill="none" />
        </g>

        <g transform={`translate(0 ${camY}) scale(${scale * breathe}) translate(${-cx} ${-cy}) rotate(${TILT})`}>
          {/* 帯の下の影 */}
          <g opacity={0.12 + 0.1 * shadowOp} filter="url(#soft)" transform="translate(8 14)" clipPath={f < 52 ? "url(#reveal)" : undefined}>
            {polys.map((p, j) => (
              <path key={j} d={toD(p)} fill="#000" />
            ))}
          </g>
          <g clipPath={f < 52 ? "url(#reveal)" : undefined}>
            {order.map((j) => (
              <path key={j} d={toD(polys[j])} fill={face(j)} stroke={face(j)} strokeWidth={1.5} strokeLinejoin="round" />
            ))}
          </g>
          {/* 折り目の点線（まだ折っていない折り目だけ） */}
          {[1, 2, 3, 4].map((i) => {
            if (angles[i] > 0.02) return null;
            const a = place(i)([S[i] - DX, -T / 2]);
            const b = place(i)([S[i] + DX, T / 2]);
            return (
              <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={PAPER} strokeWidth={3 / scale}
                strokeDasharray={`${10 / scale} ${8 / scale}`} opacity={0.75 * creaseOp} />
            );
          })}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
