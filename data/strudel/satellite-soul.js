// "SATELLITE SOUL" — shykone / vocal deep house 124BPM / A minor / 128小節（約4分10秒）
// ボーカル：歌（アカペラ）を2小節ずつのサンプルにして、Strudel のパターンで並べています
// 歌声は AI で作った歌（アカペラ）を、cutpress-site の GitHub から読み込みます
samples({ ssvox: ['ssvox_00.mp3','ssvox_01.mp3','ssvox_02.mp3','ssvox_03.mp3','ssvox_04.mp3','ssvox_05.mp3',
  'ssvox_06.mp3','ssvox_07.mp3','ssvox_08.mp3','ssvox_09.mp3','ssvox_10.mp3'] },
  'https://raw.githubusercontent.com/imonbin/cutpress-site/main/assets/audio/vox/')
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

// --- VOCAL：歌入りのボーカル（2小節ずつに切った歌を、小節にぴったり並べる）
// 0-3 Verse「Under satellite lights…」 4-6 Chorus「Feel it, higher…」 7-10 Hook「Oh, don't let go…」
$: n("<~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ 7 ~ 0 1 2 3 4 5 6 ~ 7 8 9 10 4 5 6 ~ ~ ~ 8 ~ ~ ~ 10 ~ 4 5 6 ~ 0 1 2 3 4 5 6 ~ 7 8 9 10 10 ~ ~ ~ ~ ~ ~ ~>").slow(2).s("ssvox")
  .gain(1.1).hpf(140).room(0.35).size(0.7)
  .delay(0.18).delaytime(0.363).delayfeedback(0.3).orbit(6)

// --- 歌のサンプルを先に読み込んでおく（イントロで音量0で1回ずつ鳴らす）
$: s("ssvox").n("<0 1 2 3 4 5 6 7 8 9 10>").gain(0).mask("<1!11 0!117>")

// --- VOCAL CHOP：「Fee-fee-feel it」の刻み（BUILDの後半とMAIN Bの頭）
$: s("ssvox").n(4).struct("[x x x x] [x x] [x x x x] [x x x x x x x x]")
  .end(0.05).gain(0.8).hpf(300).room(0.2).orbit(6)
  .mask("<0!24 1!8 0!48 1!2 0!46>")

// --- OOH：フォルマントの「ウー」コーラス（ボーカルの後ろで薄く）
$: note(PROG).s("sawtooth").vowel("o").attack(0.4).release(1)
  .lpf(1600).gain(0.12).room(0.7).size(0.9).orbit(5).mask(VOX)

// --- LEAD：BREAKの長いボーカル・ライン（ゆっくり母音が変わる）
$: note("<e5 [d5 c5] a4 [b4 g#4]>").slow(2)
  .s("sawtooth").vowel("<a e i o u>").attack(0.5).release(2)
  .lpf(2000).gain(0.3).room(0.85).size(0.95).orbit(5).mask(LEAD)

// --- ROLL：BUILDのスネアロールとノイズの立ち上がり
$: s("sd*16").bank("RolandTR909").gain(saw.slow(8).range(0.05, 0.55))
  .hpf(saw.slow(8).range(300, 3000)).room(0.3).mask(ROLL)
$: s("white").gain(saw.slow(8).range(0, 0.18)).hpf(saw.slow(8).range(500, 8000))
  .decay(0.25).sustain(0).struct("x*8").mask(ROLL)
