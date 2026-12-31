import { AbsoluteFill, interpolate, random, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { INK, PAPER } from "../brand";

// 持ち上がった地面：デザイン案 045 を動かす。
// カメラが寄った状態で、ダスティブルーの布の上に置かれた黒い地面の帯を横へなぞっていく（パン）。
// 止まったところで刃が四角い切れ目を入れ、その一片がふわりと持ち上がって、
// くるりと立ち上がりながら横に着地する。あいた穴の奥からはオレンジがのぞく。
// 最後にカメラがゆっくり引いて、それがTシャツの胸の柄だったとわかる。
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);

export const LIFTED_GROUND_FRAMES = 270;

const DUSTY = "#7F93A6";
const DUSTY_DARK = "#6E8297";
const ORANGE = "#C2622D";
const ORANGE_DEEP = "#8E4220";
const BLACK = INK;
const BG = "#EEE9DE";

// 柄（ワールド座標）
const BAND = { x: 140, y: 540, w: 800, h: 160 };
const HOLE = { x: 380, y: 540, w: 120, h: 100 };
const PIECE0 = { cx: HOLE.x + HOLE.w / 2, cy: HOLE.y + HOLE.h / 2 }; // 穴にはまっている位置
const PIECE_UP = { cx: PIECE0.cx, cy: BAND.y - HOLE.h / 2 - 22 }; // 穴から出た位置
const PIECE_END = { cx: 610, cy: BAND.y - HOLE.w / 2 }; // 90度回って帯の上に立つ位置

// 刃の切れ目：左の辺を下りて、底を右へ、右の辺を上る
const CUT = [
  [HOLE.x, HOLE.y],
  [HOLE.x, HOLE.y + HOLE.h],
  [HOLE.x + HOLE.w, HOLE.y + HOLE.h],
  [HOLE.x + HOLE.w, HOLE.y],
] as const;
const SEG = [HOLE.h, HOLE.w, HOLE.h];
const CUT_LEN = SEG[0] + SEG[1] + SEG[2];
const pointAt = (d: number) => {
  let rest = Math.max(0, Math.min(CUT_LEN, d));
  for (let i = 0; i < 3; i++) {
    if (rest <= SEG[i] || i === 2) {
      const t = SEG[i] === 0 ? 0 : rest / SEG[i];
      return [CUT[i][0] + (CUT[i + 1][0] - CUT[i][0]) * t, CUT[i][1] + (CUT[i + 1][1] - CUT[i][1]) * t];
    }
    rest -= SEG[i];
  }
  return [CUT[3][0], CUT[3][1]];
};

const SHIRT =
  "M400,-60 Q540,70 680,-60 L900,0 L1320,300 L1160,420 L990,330 L990,1260 Q540,1290 90,1260 L90,330 L-80,420 L-240,300 L180,0 Z";

const CUT_START = 84;
const CUT_END = 134;

export const LiftedGround: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(f, [0, 24], [0, 1], clamp);
  const fadeOut = interpolate(f, [240, 268], [1, 0], clamp);

  // カメラ：帯にそって横にパン → 切るところで止まる → 少し引く → 大きく引いてTシャツ全体へ
  const keys = [0, 78, 140, 180, 206, 240];
  const cx = interpolate(f, keys, [290, 440, 440, 520, 520, 540], { ...clamp, easing: ease });
  const cy = interpolate(f, keys, [610, 590, 590, 540, 540, 610], { ...clamp, easing: ease });
  const zoom = interpolate(f, keys, [2.4, 2.1, 2.1, 1.35, 1.35, 0.6], { ...clamp, easing: ease });

  // 刃
  const cutD = interpolate(f, [CUT_START, CUT_END], [0, CUT_LEN], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const [bx, by] = pointAt(cutD);
  const bladeIn = interpolate(f, [CUT_START - 10, CUT_START], [0, 1], clamp);
  const bladeOut = interpolate(f, [CUT_END, CUT_END + 10], [1, 0], clamp);
  const bladeAlpha = bladeIn * bladeOut;
  const bladeLift = (1 - bladeIn) * 30 + (1 - bladeOut) * 30;

  // 一片の動き
  const pop = interpolate(f, [138, 146, 152], [0, -6, 0], clamp);
  const rise = interpolate(f, [148, 172], [0, 1], { ...clamp, easing: ease });
  const travel = interpolate(f, [168, 202], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const land = spring({ frame: f - 202, fps, config: { damping: 9, stiffness: 160 } });
  const landed = f >= 202;

  let pcx = PIECE0.cx + (PIECE_UP.cx - PIECE0.cx) * rise;
  let pcy = PIECE0.cy + (PIECE_UP.cy - PIECE0.cy) * rise + pop;
  pcx = pcx + (PIECE_END.cx - PIECE_UP.cx) * travel;
  pcy = pcy + (PIECE_END.cy - PIECE_UP.cy) * travel - Math.sin(travel * Math.PI) * 46;
  const rot = 90 * travel;
  // 着地でぺたっと押しつぶれてもどる
  const squash = landed ? Math.sin(Math.min(1, land) * Math.PI) * 0.06 * (1 - land * 0.4) : 0;

  // 浮いている高さ（影の濃さとずれ）
  const height = Math.min(1, rise * 1.2) * (1 - travel) + Math.sin(travel * Math.PI) * 0.8;

  // 穴の奥のオレンジ：一片が抜けるにつれて明るくなる
  const glow = interpolate(f, [150, 190], [0, 1], clamp);

  // 一片が抜けたときに舞う小さな切れはし
  const specks = new Array(7).fill(0).map((_, i) => {
    const t = interpolate(f, [160 + i, 214 + i * 2], [0, 1], clamp);
    const ang = -Math.PI / 2 + (random(`ang${i}`) - 0.5) * 1.8;
    const dist = 40 + random(`d${i}`) * 70;
    return {
      x: PIECE0.cx + Math.cos(ang) * dist * t,
      y: BAND.y + Math.sin(ang) * dist * Math.sin(t * Math.PI * 0.85) + t * 30,
      r: 2 + random(`r${i}`) * 3,
      rot: random(`rot${i}`) * 360 + t * 200,
      o: t > 0 && t < 1 ? Math.sin(t * Math.PI) * 0.9 : 0,
      c: random(`c${i}`) > 0.5 ? BLACK : ORANGE,
    };
  });

  const camera = `translate(540 540) scale(${zoom}) translate(${-cx} ${-cy})`;

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 46%, ${BG} 55%, #DCD6C8 100%)` }}>
      <svg width={1080} height={1080} viewBox="0 0 1080 1080" style={{ opacity: fadeIn * fadeOut }}>
        <defs>
          <pattern id="weave" width="8" height="8" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill={DUSTY} />
            <path d="M0,0 L8,8" stroke={DUSTY_DARK} strokeWidth="1.1" opacity="0.45" />
            <path d="M0,4 L4,8 M4,0 L8,4" stroke="#FFFFFF" strokeWidth="0.6" opacity="0.12" />
          </pattern>
          <linearGradient id="holeShade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={ORANGE_DEEP} />
            <stop offset="0.35" stopColor={ORANGE} />
            <stop offset="1" stopColor={ORANGE} />
          </linearGradient>
          <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
          <filter id="softer" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
        </defs>

        <g transform={camera}>
          {/* Tシャツ */}
          <path d={SHIRT} fill="#000" opacity="0.10" transform="translate(10 16)" filter="url(#soft)" />
          <path d={SHIRT} fill="url(#weave)" />
          <path d="M400,-60 Q540,70 680,-60" fill="none" stroke={DUSTY_DARK} strokeWidth="14" strokeLinecap="round" />

          {/* 地面の帯 */}
          <rect x={BAND.x} y={BAND.y} width={BAND.w} height={BAND.h} fill={BLACK} />
          <rect x={BAND.x} y={BAND.y} width={BAND.w} height={3} fill="#FFFFFF" opacity="0.06" />

          {/* 穴の奥のオレンジ */}
          {f >= 138 ? (
            <g>
              <rect x={HOLE.x} y={HOLE.y} width={HOLE.w} height={HOLE.h} fill="url(#holeShade)" />
              <rect x={HOLE.x} y={HOLE.y} width={HOLE.w} height={HOLE.h} fill={ORANGE} opacity={glow * 0.75} />
            </g>
          ) : null}

          {/* 穴にはまったままの一片（持ち上がるまで） */}

          {/* 刃の切れ目 */}
          {f >= CUT_START && f < 176 ? (
            <path
              d={`M${CUT[0][0]},${CUT[0][1]} L${CUT[1][0]},${CUT[1][1]} L${CUT[2][0]},${CUT[2][1]} L${CUT[3][0]},${CUT[3][1]}`}
              fill="none"
              stroke={PAPER}
              strokeWidth={2}
              strokeDasharray={`${cutD} ${CUT_LEN}`}
              opacity={0.55 * interpolate(f, [150, 172], [1, 0], clamp)}
            />
          ) : null}

          {/* 切れはし */}
          {specks.map((s, i) => (
            <rect
              key={i}
              x={s.x - s.r}
              y={s.y - s.r}
              width={s.r * 2}
              height={s.r * 2}
              fill={s.c}
              opacity={s.o}
              transform={`rotate(${s.rot} ${s.x} ${s.y})`}
            />
          ))}

          {/* 持ち上がる一片 */}
          {f >= 138 ? (
            <g>
              <rect
                x={pcx - HOLE.w / 2 + 6 + 22 * height}
                y={pcy - HOLE.h / 2 + 10 + 30 * height}
                width={HOLE.w}
                height={HOLE.h}
                fill="#000"
                opacity={0.12 + 0.18 * height}
                transform={`rotate(${rot} ${pcx + 6 + 22 * height} ${pcy + 10 + 30 * height})`}
                filter={height > 0.05 ? "url(#soft)" : "url(#softer)"}
              />
              <g
                transform={`translate(${pcx} ${pcy + (landed ? (HOLE.w / 2) * squash : 0)}) rotate(${rot}) scale(${1 - squash} ${1 + squash * 0.4})`}
              >
                <rect x={-HOLE.w / 2} y={-HOLE.h / 2} width={HOLE.w} height={HOLE.h} fill={BLACK} />
                <rect
                  x={-HOLE.w / 2}
                  y={-HOLE.h / 2}
                  width={HOLE.w}
                  height={HOLE.h}
                  fill="#FFFFFF"
                  opacity={0.05 * height}
                />
              </g>
            </g>
          ) : null}

          {/* 刃 */}
          {bladeAlpha > 0 ? (
            <g opacity={bladeAlpha} transform={`translate(${bx + bladeLift * 0.5} ${by - bladeLift})`}>
              <g transform="rotate(-35)">
                <rect x={-9} y={-170} width={18} height={130} rx={6} fill="#9C988E" />
                <rect x={-9} y={-170} width={6} height={130} rx={3} fill="#FFFFFF" opacity="0.25" />
                <rect x={-12} y={-48} width={24} height={14} rx={3} fill="#5E5B55" />
                <path d="M-6,-34 L6,-34 L0,0 Z" fill="#E4E2DC" />
                <path d="M0,-34 L6,-34 L0,0 Z" fill="#B9B6AE" />
              </g>
            </g>
          ) : null}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
