// "IRON TIDE" — shykone / hypnotic electro-techno 134BPM / F minor / 32小節
// スキルの品質基準を全部入れた手本。新曲はこの構造を土台に作る。
setcpm(134/4)

// ===== ライブ用ツマミ（iPhoneで触る数値はここだけ） =====
const CUT  = slider(0.55, 0, 1)   // アシッドの開き具合
const DUCK = slider(0.8, 0, 1)    // サイドチェインの深さ
const DIRT = slider(1.5, 0, 4)    // キックの歪み

// ===== 展開マップ（1文字=1小節, 32小節ループ） =====
// 1-8 INTRO / 9-16 GROOVE / 17-20 BREAK / 21-32 PEAK
const INTRO  = "<1!8 0!24>"
const GROOVE = "<0!8 1!24>"
const NOBREAK= "<1!16 0!4 1!12>"
const PEAK   = "<0!20 1!12>"

// --- KICK：909 + 歪み、ブレイクで抜く、8小節ごとに最後の拍を抜いてフィル
$: s("bd:3").bank("RolandTR909").beat("0,4,8,12",16)
  .distort(DIRT).gain(0.95)
  .duckorbit("2:3").duckattack(0.12).duckdepth(DUCK)
  .mask(NOBREAK).mask("<1!7 [1 1 1 0]>")

// --- RUMBLE：サブのサイン波。キックに潰される orbit 2
$: note("f1").s("sine").struct("[~ x x x]*4")
  .decay(0.12).sustain(0).lpf(140).gain(0.9)
  .room(0.6).size(0.8).orbit(2)
  .mask(GROOVE).mask(NOBREAK)

// --- ELECTRO BASS：ピッチエンベロープ付きの矩形波、9小節目から
$: note("<[f1 ~ ~ f2 ~ f1 ~ ab1] [f1 ~ c2 ~ f1 ~ eb2 ~]>")
  .s("square").penv(12).pdecay(0.05).decay(0.15).sustain(0)
  .lpf(900).ftype("ladder").gain(0.5).orbit(2)
  .mask(GROOVE).mask(NOBREAK)

// --- HATS：アクセント付き16分 + ランダム抜け、オープンはcutで詰める
$: s("hh*16").bank("RolandTR909")
  .gain("[0.22 0.12 0.4 0.12]*4".add(perlin.range(0, 0.1)))
  .hpf(7500).degradeBy(0.15).pan(sine.slow(5).range(0.35, 0.65))
  .swingBy(0.02, 4).orbit(3)
$: s("[~ oh]*4").bank("RolandTR909").cut(1).gain(0.35).hpf(5000)
  .orbit(3).mask(GROOVE)

// --- BREAKS：ずらしたスネア/クラップ（UKブレイクの骨格）
$: s("~ [~ sd] ~ sd, ~ ~ [~ cp] ~").bank("RolandTR909")
  .gain(0.55).room(0.25).hpf(300)
  .sometimesBy(0.15, x => x.ply(2))
  .mask(GROOVE).mask(NOBREAK)

// --- PERC：ユークリッドのリム + 4小節ごとにパターン変化
$: s("rim").bank("RolandTR909").euclidRot("<5 7 5 3>", 16, 2)
  .gain(0.4).delay(0.35).delaytime(0.336).delayfeedback(0.45)
  .pan(0.7).orbit(4)

// --- ACID：ladderフィルタ + エンベロープ、32小節かけて開く。BREAKでは鳴らす
$: note("f2 [f2 f3] ab2 f2 [~ f3] c3 [eb2 f2] f2")
  .s("sawtooth").ftype("ladder")
  .lpf(sine.slow(32).range(250, 2800).mul(CUT.add(0.5)))
  .lpq(14).lpenv("<3 4 2 5>").decay(0.13).sustain(0)
  .gain("[0.5 0.35 0.45 0.35]*2").orbit(2)
  .mask("<0!8 1!24>")

// --- STAB：ダブ・コード、ディレイで空間に溶かす（PEAKのみ）
$: note("~ [f3,ab3,c4,eb4] ~ ~").s("sawtooth")
  .lpf(1400).hpf(250).decay(0.18).sustain(0)
  .delay(0.55).delaytime(0.375).delayfeedback(0.62)
  .room(0.6).gain(0.28).orbit(5)
  .mask(PEAK)
