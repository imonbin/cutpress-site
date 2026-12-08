// STATIC ORACLE — 64-bar hypnotic techno / electro
// 130 BPM / A minor / cold, hypnotic
// Signature: five-hit metallic pulse and a descending siren in the break.
// Arrangement: 1-16 INTRO / 17-32 GROOVE A / 33-40 BREAK / 41-56 PEAK / 57-64 OUTRO
setcpm(130/4)

const CUT = slider(0.55, 0, 1)
const DUCK = slider(0.78, 0, 1)
const METAL = slider(0.32, 0, 0.7)

const INTRO64 = "<1!16 0!48>"
const MAIN64 = "<0!16 1!16 0!8 1!16 0!8>"
const BREAK64 = "<0!32 1!8 0!24>"
const PEAK64 = "<0!40 1!16 0!8>"
const NOBREAK64 = "<1!32 0!8 1!24>"

// FOUNDATION — dry 909 kick
$: s("bd:3").bank("RolandTR909").beat("0,4,8,12",16)
  .distort(0.12).gain(0.96)
  .duckorbit("2").duckattack(0.12).duckdepth(DUCK)
  .mask(NOBREAK64).orbit(1)

// SUB — low sine pulse, breathing under the kick
$: note("a1").s("sine").struct("[~ x x x]*4")
  .decay(0.12).sustain(0).lpf(115).gain(0.72)
  .room(0.55).size(0.8).mask(MAIN64).mask(NOBREAK64).orbit(2)

// ELECTRO MID-BASS — short offbeat answer
$: note("<a2 a2 c3 g2>").s("square").struct("[~ x]*4")
  .penv(7).pdecay(0.05).lpf(850).decay(0.13).sustain(0)
  .gain(0.42).mask(MAIN64).mask(NOBREAK64).orbit(2)

// SHUFFLED CLOSED HATS — small velocity shifts keep the grid alive
$: s("hh*16").bank("RolandTR909")
  .gain("[0.20 0.10 0.34 0.12]*4".add(perlin.range(0,0.07)))
  .hpf(7600).degradeBy(0.12)
  .pan(sine.slow(7).range(0.35,0.65)).swingBy(0.02,4).orbit(3)

// OPEN HAT — enters with the main body, ducks out for the break
$: s("[~ oh]*4").bank("RolandTR909").cut(1)
  .gain(0.23).hpf(5200).mask(MAIN64).mask(NOBREAK64).orbit(3)

// FIVE-HIT METAL SIGNATURE — changing rotation every phrase
$: note("a3").s("sine").fm(5).fmh(2.01)
  .decay(0.07).sustain(0).hpf(700).gain(METAL)
  .euclidRot("<5 7 5 3>",16,2).sometimesBy(0.12,x=>x.ply(2))
  .mask(NOBREAK64).orbit(4)

// ACID LINE — filter opens across the long phrase
$: note("a2 [a2 a3] c3 a2 [~ e3] a2 [g2 a2] e3")
  .s("sawtooth").ftype("ladder")
  .lpf(sine.slow(24).range(260,2700).mul(CUT.add(0.5)))
  .lpq(13).lpenv("[4 2 3 2]*2").decay(0.13).sustain(0)
  .gain("[0.40 0.27 0.46 0.31]*2").distort("0.7:0.7")
  .mask(MAIN64).mask(NOBREAK64).orbit(5)

// BREAK SIREN — a falling A, then a delayed answer
$: note("a5").s("sawtooth").penv("<12 -12>").pdecay(0.42)
  .decay(0.5).sustain(0).lpf(sine.slow(8).range(600,3100))
  .gain(0.18).room(0.5).delay(0.4).delaytime(0.375)
  .delayfeedback(0.42).mask(BREAK64).orbit(5)

// PEAK STABS — tense A / Eb color, short and punchy
$: note("~ [a3,c4,eb4] ~ ~")
  .s("sawtooth").ftype("ladder").lpf(1800).hpf(250)
  .decay(0.18).sustain(0).delay(0.42).delaytime(0.375)
  .delayfeedback(0.46).room(0.35).gain(0.27)
  .mask(PEAK64).orbit(5)

// INTRO AIR — a faint dark room tone
$: s("pink").hpf(400).lpf(sine.slow(16).range(700,2600))
  .gain(0.045).room(0.9).mask(INTRO64).orbit(6)

// BREAK NOISE — filter rise sets up the return
$: s("white*16").hpf(saw.slow(8).range(500,8500))
  .gain(saw.slow(8).range(0,0.15)).decay(0.06).sustain(0)
  .mask(BREAK64).orbit(6)

// CLAP — restrained backbeat only after the intro and break
$: s("cp").bank("RolandTR909").beat("4,12",16)
  .gain(0.42).room(0.22).mask(MAIN64).mask(NOBREAK64).orbit(4)
