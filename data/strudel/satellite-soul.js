// "SATELLITE SOUL" — shykone / vocal deep house 124BPM / A minor / 128小節（約4分10秒）
// ボーカルも Strudel だけで作っています：
//   ・VOX  … ノコギリ波を vowel（母音フォルマント）に通した「アー／オー」の歌うコーラス
//   ・CHOP … 短いボイスの切り貼り（ハウスのボーカル・チョップ）
//   ・SPEAK… 声のサンプル（Dirt-Samples）を合いの手に
samples('github:tidalcycles/dirt-samples')
setcpm(124/4)

// ===== ライブ用ツマミ =====
const OPEN = slider(0.6, 0, 1)   // コードとボーカルの明るさ
const DUCK = slider(0.75, 0, 1)  // サイドチェインの深さ

// ===== 展開（1文字=1小節）=====
// 1-16 INTRO / 17-32 BUILD / 33-64 MAIN A / 65-80 BREAK / 81-112 MAIN B / 113-128 OUTRO
const KICK  = "<1!16 1!12 0!4 1!32 0!16 1!32 1!12 0!4>"
const CLAP  = "<0!16 1!16 1!32 0!16 1!32 1!8 0!8>"
const HATS  = "<0!8 1!8 1!16 1!32 0!8 1!8 1!32 1!8 0!8>"
const BASS  = "<0!16 0!8 1!8 1!32 0!16 1!32 1!8 0!8>"
const VOX   = "<0!16 0!8 1!8 1!32 1!16 1!32 0!16>"
const CHOP  = "<0!32 1!32 0!16 1!32 0!16>"
const LEAD  = "<0!64 1!16 0!48>"
const ROLL  = "<0!24 1!8 0!40 1!8 0!48>"

// コード進行（2小節ずつ）：Am9 → Fmaj7 → Dm9 → E7sus
const PROG = "<[a3,c4,e4,g4,b4]!2 [f3,a3,c4,e4,g4]!2 [d3,f3,a3,c4,e4]!2 [e3,a3,b3,d4]!2>"
const ROOT = "<a1!2 f1!2 d1!2 e1!2>"

// --- KICK：909、ほかのパートを押し下げる
$: s("bd*4").bank("RolandTR909").gain(1).lpf(4000)
  .duckorbit("2:3").duckattack(0.15).duckdepth(DUCK)
  .mask(KICK)

// --- CLAP：2拍目と4拍目、少しだけ部屋鳴り
$: s("~ cp ~ cp").bank("RolandTR909").gain(0.6).room(0.25).size(0.4)
  .mask(CLAP)

// --- HATS：裏打ちのオープンハット＋16分のシェイカー
$: s("[~ oh]*4").bank("RolandTR909").gain(0.35).hpf(6000).orbit(3).mask(HATS)
$: s("hh*16").bank("RolandTR909").gain("[0.22 0.1 0.16 0.1]*4")
  .hpf(8000).pan(sine.slow(4).range(0.3, 0.7)).orbit(3).mask(HATS)

// --- BASS：ハウスの裏打ちベース
$: note(ROOT).struct("[~ x]*4").add(note("<0 0 [0 12] 0>"))
  .s("sawtooth").lpf(450).lpq(6).decay(0.18).sustain(0.2)
  .gain(0.6).orbit(2).mask(BASS)

// --- CHORDS：ピアノのオフビート・スタブ（ずっと鳴る、BUILDで開く）
$: note(PROG).struct("[~ x ~ x] [~ x ~ [x x]]")
  .s("piano").gain(0.45).lpf(sine.slow(32).range(900, 4500).mul(OPEN.add(0.5)))
  .room(0.4).size(0.6).orbit(2)

// --- PAD：温かいパッド（INTROとBREAKで目立つ）
$: note(PROG).s("supersaw").detune(0.12).attack(0.6).release(1.5)
  .lpf(1200).gain("<0.25!16 0.18!48 0.32!16 0.15!48>").room(0.7).size(0.9).orbit(4)

// --- VOX：歌うフォルマント・コーラス（サビのメロディ）
$: note("<[e5 ~ ~ c5 d5 ~ e5 ~] [~ c5 ~ a4 ~ g4 a4 ~] [d5 ~ c5 ~ a4 ~ ~ ~] [b4 ~ g#4 ~ e4 ~ ~ ~]>")
  .s("sawtooth").vowel("<a a o e>").attack(0.04).release(0.35)
  .lpf(2600).hpf(300).gain(0.32)
  .delay(0.35).delaytime(0.363).delayfeedback(0.35)
  .room(0.5).size(0.7).orbit(4).mask(VOX)

// --- VOX ハモリ（3度下、MAIN Bで厚く）
$: note("<[c5 ~ ~ a4 b4 ~ c5 ~] [~ a4 ~ f4 ~ e4 f4 ~] [a4 ~ a4 ~ f4 ~ ~ ~] [g#4 ~ e4 ~ b3 ~ ~ ~]>")
  .s("sawtooth").vowel("<o o a i>").attack(0.04).release(0.35)
  .lpf(2200).hpf(300).gain("<0!80 0.2!32 0!16>").room(0.5).orbit(4)

// --- CHOP：短いボイスを細かく刻む（「ア・ア・オ」）
$: note("<a4 c5 d5 e5>").struct("[~ x] [x ~] [~ x] [x x]")
  .s("square").vowel("<a o a e>").decay(0.09).sustain(0)
  .lpf(3200).hpf(500).gain(0.22).pan("<0.3 0.7>").orbit(4).mask(CHOP)

// --- SPEAK：声のサンプルを合いの手に（8小節に1回）
$: s("<speech:1 ~ ~ ~ speech:3 ~ ~ ~>").gain(0.5).hpf(200)
  .room(0.6).size(0.8).delay(0.5).delaytime(0.363).delayfeedback(0.45).orbit(4)
  .mask(VOX)

// --- LEAD：BREAKの長いボーカル・ライン（ゆっくり母音が変わる）
$: note("<e5 [d5 c5] a4 [b4 g#4]>").slow(2)
  .s("sawtooth").vowel("<a e i o u>").attack(0.5).release(2)
  .lpf(2000).gain(0.3).room(0.85).size(0.95).orbit(5).mask(LEAD)

// --- ROLL：BUILDのスネアロールとノイズの立ち上がり
$: s("sd*16").bank("RolandTR909").gain(saw.slow(8).range(0.05, 0.55))
  .hpf(saw.slow(8).range(300, 3000)).room(0.3).mask(ROLL)
$: s("white").gain(saw.slow(8).range(0, 0.18)).hpf(saw.slow(8).range(500, 8000))
  .decay(0.25).sustain(0).struct("x*8").mask(ROLL)
