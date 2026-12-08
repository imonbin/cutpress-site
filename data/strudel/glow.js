// "GLOW" — shykone / K-pop house（チョップ・ハウス）126BPM / E minor（G major）/ 128小節（約4分）
// ガールズグループの歌（アカペラ）を2小節ずつのサンプルにして、Strudel で並べて・切って・刻んでいます。
//   VOCAL … 歌をそのまま小節に並べる（ソロ → グループのサビ → 掛け声）
//   CHOP  … 歌を32分割して並べ替える「ボーカル・チョップ」がこの曲の主役
//   STAB  … 掛け声を音程を変えて刻む（ドロップのリフ）
samples({ kpvox: ['kpvox_00.mp3','kpvox_01.mp3','kpvox_02.mp3','kpvox_03.mp3','kpvox_04.mp3','kpvox_05.mp3',
  'kpvox_06.mp3','kpvox_07.mp3','kpvox_08.mp3','kpvox_09.mp3','kpvox_10.mp3','kpvox_11.mp3'] },
  'https://raw.githubusercontent.com/imonbin/cutpress-site/main/assets/audio/kvox/')
setcpm(126/4)

// ===== ライブ用ツマミ =====
const CHOPS = slider(0.9, 0, 1.2)  // チョップの音量
const DUCK  = slider(0.8, 0, 1)    // サイドチェインの深さ

// ===== 展開（1文字=1小節、全128小節）=====
// INTRO8 / VERSE8 / PRE8 / DROP16 / CHOP DROP8 / VERSE8 / PRE8 / DROP16 / BRIDGE8 / BUILD8 / DROP16 / CHOP OUT8 / OUTRO8
const KICK = "<0!8 1!8 1!6 0!2 1!16 1!8 1!8 1!6 0!2 1!16 0!8 1!6 0!2 1!16 1!8 1!4 0!4>"
const DROP = "<0!8 0!8 0!8 1!16 1!8 0!8 0!8 1!16 0!8 0!8 1!16 1!8 0!8>"
const HATS = "<0!8 1!8 1!8 1!16 1!8 1!8 1!8 1!16 0!8 1!8 1!16 1!8 0!8>"
const ROLL = "<0!8 0!8 0!4 1!4 0!16 0!8 0!8 0!4 1!4 0!16 0!8 0!4 1!4 0!16 0!8 0!8>"

// コード（1小節ずつ）：Em7 → Cmaj7 → Gmaj7 → Dadd9
const PROG = "<[e3,g3,b3,d4] [c3,e3,g3,b3] [g3,b3,d4,f#4] [d3,f#3,a3,e4]>"
const ROOT = "<e1 c2 g1 d2>"

// --- 歌のサンプルを先に読み込む（最初の12小節で、音量0で1回ずつ鳴らす）
$: s("kpvox").n("<0 1 2 3 4 5 6 7 8 9 10 11>").gain(0).mask("<1!12 0!116>")

// --- KICK：太い909、ほかを押し下げる
$: s("bd*4").bank("RolandTR909").gain(1.05).lpf(3500)
  .duckorbit("2:3:6").duckattack(0.12).duckdepth(DUCK).mask(KICK)

// --- CLAP＋SNARE：2・4拍目
$: s("~ [cp,sd] ~ [cp,sd]").bank("RolandTR909").gain(0.6).room(0.2).mask(DROP)
$: s("~ cp ~ cp").bank("RolandTR909").gain(0.35).hpf(800).mask(HATS)

// --- HATS：裏のオープン＋16分のクローズ＋シェイカー
$: s("[~ oh]*4").bank("RolandTR909").gain(0.32).hpf(6500).orbit(3).mask(HATS)
$: s("hh*16").bank("RolandTR909").gain("[0.24 0.1 0.17 0.1]*4").hpf(8500)
  .pan(sine.slow(2).range(0.3, 0.7)).orbit(3).mask(HATS)

// --- BASS：オルガン系のハウス・ベース（裏打ち＋オクターブ）
$: note(ROOT).struct("[~ x] [~ x] [~ x] [~ [x x]]").add(note("[0 0 0 [0 12]]"))
  .s("square").lpf(600).lpq(4).decay(0.16).sustain(0.15).gain(0.5).orbit(2).mask(DROP)
$: note(ROOT).s("sine").struct("x*4").decay(0.3).sustain(0.4).gain(0.55).orbit(2).mask(KICK)

// --- ORGAN STAB：90年代ハウスのオルガン・スタブ
$: note(PROG).struct("[~ x ~ ~] [x ~ ~ x] [~ ~ x ~] [x ~ x ~]")
  .s("square").vowel("o").lpf(sine.slow(16).range(1200, 3600)).decay(0.12).sustain(0)
  .gain(0.28).room(0.3).orbit(2).mask(DROP)

// --- PIANO：VERSE と BRIDGE のピアノ
$: note(PROG).struct("x ~ [~ x] ~").s("piano").gain(0.5).room(0.5).size(0.7).orbit(4)
  .mask("<1!8 1!8 1!8 0!16 0!8 1!8 1!8 0!16 1!8 1!8 0!16 0!8 1!8>")

// --- PAD：キラキラしたスーパーソー（BRIDGEで大きく）
$: note(PROG).s("supersaw").detune(0.15).attack(0.3).release(1.2).lpf(2400)
  .gain("<0.12!8 0.08!8 0.14!8 0.1!16 0.1!8 0.08!8 0.14!8 0.1!16 0.3!8 0.2!8 0.12!16 0.1!8 0.12!8>")
  .room(0.7).size(0.9).orbit(4)

// --- VOCAL：歌を小節に並べる（2小節ずつ）
// 0-3 ソロ（Verse） 4-6 Pre-chorus 7-9 グループのサビ 10-11 掛け声
$: n("<~ ~ ~ ~ 0 1 2 3 4 5 6 ~ 7 8 9 7 8 9 10 11 ~ ~ ~ ~ 0 1 2 3 4 5 6 ~ 7 8 9 7 8 9 10 11 ~ 5 ~ 6 4 ~ 6 ~ 7 8 9 10 7 8 9 11 ~ ~ 10 11 ~ ~ ~ ~>")
  .slow(2).s("kpvox").gain(1).hpf(150).room(0.25).size(0.5)
  .delay(0.12).delaytime(0.357).delayfeedback(0.25).orbit(6)

// --- CHOP：サビの頭を32分割して並べ替える（この曲のフック）
$: s("kpvox").n(7)
  .slice(32, "<[0 1 0 1 ~ 3 ~ 3 8 9 8 ~ 12 13 14 15] [0 1 ~ 1 4 5 ~ 5 8 ~ 8 9 12 12 ~ 15] [0 0 1 1 ~ 3 4 4 8 9 ~ 9 12 ~ 14 14] [0 1 0 1 4 ~ 4 5 [8 8] 9 ~ 9 [12 12 12 12] ~ 15 15]>")
  .speed("<1 1 1 [1 1 1 1 1 1 1 1 1.335 1.335 1.335 1.335 1.498 1.498 1.498 1.498]>")
  .clip(1).gain(CHOPS.mul("<0.55!8 0!16 0.6!16 1.1!8 0!16 0.6!16 0!16 0.65!16 1.1!8 0!8>"))
  .lpf("<800!8 8000!120>").hpf(200).room(0.15).pan("[0.4 0.6]*8").orbit(6)

// --- STAB：掛け声「Hey!」を音程を変えて刻む（ドロップのリフ）
$: s("kpvox").n(10).slice(16, "0 ~ 0 ~ [0 0] ~ 0 ~ 0 ~ ~ 0 ~ 0 [0 0 0 0] ~")
  .speed("<[1 1 1.122 1.335] [1 1.335 1.498 1.335] [1 1 1.122 1.335] [1.498 1.335 1.122 1]>")
  .clip(1).gain(CHOPS.mul("<0!24 0.7!16 1!8 0!16 0.7!16 0!16 0.75!16 1!8 0!8>"))
  .hpf(400).delay(0.25).delaytime(0.238).delayfeedback(0.3).pan(sine.fast(2).range(0.2, 0.8)).orbit(6)

// --- STUTTER：PRE と BUILD の最後で歌を細かく連打
$: s("kpvox").n(6).slice(32, "<[0 0 0 0 0 0 0 0] [0 0 0 0 0 0 0 0]*2 [0 0 0 0]*4 [0*8]*2>")
  .clip(1).gain(0.8).hpf(sine.slow(4).range(300, 2500)).orbit(6).mask(ROLL)

// --- ROLL：スネアロールとノイズの立ち上がり
$: s("sd*16").bank("RolandTR909").gain(saw.slow(4).range(0.05, 0.5))
  .hpf(saw.slow(4).range(300, 4000)).mask(ROLL)
$: s("white").struct("x*8").decay(0.2).sustain(0).gain(saw.slow(4).range(0, 0.15))
  .hpf(saw.slow(4).range(800, 9000)).mask(ROLL)
