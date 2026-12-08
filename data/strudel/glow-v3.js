// "GLOW" v3 — shykone / K-pop house 126BPM / E minor（G major）/ 112小節（約3分33秒）
// v3で変更したこと
//  ・セクションごとにリードとパッドの音量・フィルターを変え、Aメロ／サビ／ブリッジ／ラストの差を強化
//  ・サビ後とアウトロに短い高音の返しフレーズを追加し、ボーカルチョップと掛け合い
//  ・ラストサビのリードを最も前に出し、アウトロは再び引いて着地
// v2までに直したこと
//  ・歌が拍から約0.11秒遅れていた → 切り出し位置を合わせ直して、キックと歌の頭をそろえた
//  ・キックは四つ打ち（表拍）。909＋ピッチの落ちるサブキックを重ねて、頭と低音を太く
//  ・チョップは「ここぞ」だけ（サビ前の連打と、間奏のフック）。切れ目は短いフェードと響きでつなぐ
//  ・サイドチェインがかかりすぎてシンセが聞こえなかった → 浅く短く、リードは押し下げない
//  ・リードシンセのフック（Em→C→G→D）を追加。歌のない所で主役、サビでは後ろで支える
samples({ kpvox: ['kpvox_00.mp3','kpvox_01.mp3','kpvox_02.mp3','kpvox_03.mp3','kpvox_04.mp3','kpvox_05.mp3',
  'kpvox_06.mp3','kpvox_07.mp3','kpvox_08.mp3','kpvox_09.mp3','kpvox_10.mp3','kpvox_11.mp3'] },
  'https://raw.githubusercontent.com/imonbin/cutpress-site/main/assets/audio/kvox/')
setcpm(126/4)

// ===== ライブ用ツマミ =====
const LEADVOL = slider(0.9, 0, 1.2)  // リードシンセの音量
const DUCK    = slider(0.45, 0, 1)    // サイドチェインの深さ

// ===== 展開（1文字=1小節、全112小節）=====
// INTRO8 / VERSE8 / PRE4 / CHORUS16 / POST8（シンセとチョップの間奏）/ VERSE8 / PRE4 / CHORUS16 / BRIDGE8 / BUILD8 / FINAL16 / OUTRO8
const KICK  = "<0!4 1!4 1!8 1!3 0!1 1!16 1!8 1!8 1!3 0!1 1!16 0!8 1!7 0!1 1!16 1!6 0!2>"
const FULL  = "<0!8 0!8 0!4 1!16 1!8 0!8 0!4 1!16 0!8 0!8 1!16 1!8>"   // サビ・間奏・ラスト
const HATS  = "<0!8 1!8 1!4 1!16 1!8 1!8 1!4 1!16 0!8 1!8 1!16 1!8>"
const BASS  = "<0!8 0!8 1!4 1!16 1!8 0!8 1!4 1!16 0!8 0!8 1!16 1!8>"
const SOFT  = "<1!8 1!8 1!4 0!16 0!8 1!8 1!4 0!16 1!8 0!8 0!16 0!8>"   // ピアノの所
const ROLL  = "<0!8 0!8 0!3 1!1 0!16 0!8 0!8 0!3 1!1 0!16 0!8 0!4 1!4 0!16 0!8>"
const HOOKCHOP = "<0!4 1!4 0!8 0!4 0!16 1!8 0!8 0!4 0!16 0!8 0!8 0!16 1!8>"
const KICKG = "<0.8!8 0.72!8 0.8!4 1!16 1!8 0.72!8 0.8!4 1!16 0.8!8 0.9!8 1!16 1!8>"   // ヴァースは控えめ、サビで全開
const LEADGAIN = "<0.18!8 0!8 0.4!4 0.68!16 0.95!8 0.1!8 0.42!4 0.78!16 0!8 0.38!8 1.08!16 0.12!8>"

// コード（1小節ずつ）：Em7 → Cmaj7 → G → Dadd9（サビの歌の音 B・C・G・D・E に合わせた進行）
const PROG = "<[e3,g3,b3,d4] [c3,e3,g3,b3] [g3,b3,d4,g4] [d3,f#3,a3,e4]>"
const ROOT = "<e1 c2 g1 d2>"
// リードのフック（8分音符、4小節でひと回り）
const HOOK = "<[e5 ~ g5 e5 ~ b4 d5 ~] [e5 ~ g5 e5 ~ c5 b4 ~] [d5 ~ g5 d5 ~ b4 a4 ~] [a4 b4 d5 ~ f#5 ~ e5 ~]>"
const ANSWER = "<[~ ~ b5 ~ d6 ~ b5 ~] [~ a5 ~ g5 ~ e5 ~ d5] [~ ~ d6 ~ b5 ~ a5 ~ g5] [f#5 ~ e5 ~ d5 ~ b4 ~]>"

// --- 歌のサンプルを先に読み込む（最初の12小節で、音量0で1回ずつ鳴らす）
$: s("kpvox").n("<0 1 2 3 4 5 6 7 8 9 10 11>").gain(0).mask("<1!12 0!100>")

// ===== ドラム（土台）=====
// KICK：909の頭（アタック）＋ピッチが落ちるサイン波（ボディ）を重ねる。表拍の四つ打ち
$: s("bd*4").bank("RolandTR909").gain(perlin.range(0.68, 0.72).mul(KICKG)).hpf(40)
  .duckorbit("2").duckattack(0.07).duckdepth(DUCK).mask(KICK)
$: note("e1*4").s("sine").penv(30).pdecay(0.035).decay(0.32).sustain(0)
  .gain(KICKG.mul(0.5)).mask(KICK)
// CLAP：2・4拍目（サビで厚く、ヴァースは軽いリム）
$: s("~ [cp,sd] ~ [cp,sd]").bank("RolandTR909").gain(0.62).room(0.18).size(0.4).mask(FULL)
$: s("~ rim ~ rim").bank("RolandTR909").gain(0.35).mask(SOFT).mask(KICK)
// HATS：裏のオープンハット＋16分
$: s("[~ oh]*4").bank("RolandTR909").gain(0.3).hpf(7000).orbit(3).mask(HATS)
$: s("hh*16").bank("RolandTR909").gain("[0.2 0.08 0.14 0.08]*4").hpf(9000).orbit(3).mask(FULL)
$: s("[~ hh]*4").bank("RolandTR909").gain(0.14).hpf(9000).orbit(3).mask(SOFT).mask(HATS)

// ===== ベースとコード =====
// BASS：キックと重ならない裏打ち（低音はキックに任せて、ベースは中低域）
$: note(ROOT).struct("[~ x]*4").add(note(12))
  .s("sawtooth").lpf(700).lpq(3).decay(0.14).sustain(0.25).gain(1.4).orbit(2).mask(BASS)
// STAB：サビのスーパーソー・コード（オフビートで弾む）
$: note(PROG).struct("[~ x ~ x] [~ x ~ [~ x]]").s("supersaw").detune(0.18)
  .decay(0.2).sustain(0).lpf(4000).gain(0.9).room(0.25).orbit(2).mask(FULL)
// PIANO：ヴァースとブリッジ
$: note(PROG).struct("x ~ [~ x] ~").s("piano").gain(0.42).room(0.45).size(0.7).orbit(2).mask(SOFT)
// PAD：イントロとブリッジで広がる
$: note(PROG).s("supersaw").detune(0.2).attack(0.4).release(1.4).lpf(2200)
  .gain("<0.22!8 0.1!8 0.14!4 0.05!16 0.12!8 0.08!8 0.14!4 0.04!16 0.24!8 0.32!8 0.38!16 0.12!8>")
  .room(0.75).size(0.9).orbit(2)

// ===== リードシンセ（曲の顔）=====
// 太いスーパーソー＋1オクターブ下の矩形波をユニゾンで。フィルターが少し開閉する
$: note(HOOK).s("supersaw").detune(0.25)
  .attack(0.005).decay(0.22).sustain(0.45).release(0.12)
  .lpf("<1400!8 2200!8 3600!4 5500!16 4500!8 1800!8 3000!4 5500!16 1200!8 2600!8 6200!16 1800!8>").lpenv(2).lpq(4)
  .gain(LEADVOL.mul(LEADGAIN).mul(1.3))
  .delay(0.25).delaytime(0.357).delayfeedback(0.3).room(0.3).size(0.6).orbit(4)
$: note(HOOK).add(note(-12)).s("square")
  .attack(0.005).decay(0.2).sustain(0.3).release(0.1).lpf(1800)
  .gain(LEADVOL.mul(LEADGAIN).mul(0.6)).orbit(4)

// ===== ボーカル =====
// 歌をそのまま小節に並べる（2小節ずつ）。0-3 ソロ / 4-5 プレサビ / 6-9 グループのサビ / 10-11 掛け声
$: n("<~ ~ ~ ~ 0 1 2 3 4 5 6 7 8 9 6 7 8 9 10 ~ 11 ~ 0 1 2 3 4 5 6 7 8 9 6 7 8 9 ~ ~ 3 ~ 4 5 ~ ~ 6 7 8 9 6 7 8 9 10 11 ~ ~>")
  .slow(2).s("kpvox").gain(1.05).hpf(130)
  .room(0.22).size(0.5).delay(0.1).delaytime(0.357).delayfeedback(0.22).orbit(6)

// CHOP①：サビ前の1小節だけ、歌を8分→16分で連打（つなぎ目は短いフェード）
$: s("kpvox").n(5).slice(16, "<[0 0 0 0 0 0 0 0] [0 0 0 0 0 0 0 0]*2 [0 0 0 0]*4 [0*8]*2>")
  .clip(1).attack(0.003).release(0.03).gain(0.8).hpf(sine.slow(4).range(200, 1800))
  .room(0.3).orbit(6).mask(ROLL)

// CHOP②：間奏とアウトロのフック。サビ頭の言葉の「頭」だけを拾って、リードと掛け合い
$: s("kpvox").n(6).slice(16, "<[0 ~ 0 2 ~ 4 ~ 4] [0 ~ 0 2 ~ 4 4 ~] [0 ~ 0 2 ~ 4 ~ 4] [8 ~ 8 10 ~ 12 ~ ~]>")
  .clip(1).attack(0.004).release(0.05).gain(0.75).hpf(180)
  .lpf("<900!8 12000!104>").room(0.3).size(0.6)
  .delay(0.2).delaytime(0.357).delayfeedback(0.28).pan("[0.42 0.58]*4").orbit(6).mask(HOOKCHOP)

// 高音の返し：間奏やアウトロで、主旋律の隙間に短い応答を置く
$: note(ANSWER).s("triangle").attack(0.005).decay(0.16).sustain(0.08).release(0.18)
  .gain(LEADVOL.mul(LEADGAIN).mul(0.28)).lpf(6500)
  .delay(0.22).delaytime(0.357).delayfeedback(0.24).room(0.35).orbit(4).mask(HOOKCHOP)

// ===== 盛り上げ =====
$: s("sd*16").bank("RolandTR909").gain(saw.slow(4).range(0.05, 0.45))
  .hpf(saw.slow(4).range(300, 3500)).mask(ROLL)
$: s("white").struct("x*8").decay(0.2).sustain(0).gain(saw.slow(4).range(0, 0.12))
  .hpf(saw.slow(4).range(800, 9000)).mask(ROLL)
