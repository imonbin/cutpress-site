// CHROME PULSE — 64-bar electro / 132 BPM / D minor
// Signature: clipped breakbeat kick, rubbery bass and bright FM ticks.
// Arrangement: 1-8 INTRO / 9-24 GROOVE / 25-32 BREAK / 33-56 PEAK / 57-64 OUTRO
setcpm(132/4)

const BASS = slider(0.62, 0, 1)
const AIR = slider(0.28, 0, 0.7)
const FILTER = slider(0.55, 0, 1)

const INTRO64 = "<1!8 0!56>"
const GROOVE64 = "<0!8 1!56>"
const BREAK64 = "<0!24 1!8 0!32>"
const PEAK64 = "<0!32 1!24 0!8>"
const NOBREAK64 = "<1!24 0!8 1!32>"
const BODY64 = "<0!8 1!48 0!8>"

// 808-style kick: syncopation gives the track an electro gait.
$: s("bd:3").bank("RolandTR909").beat("0,3,8,11,14",16)
  .distort(0.16).gain(0.92)
  .duckorbit("2").duckattack(0.1).duckdepth(0.72)
  .mask(BODY64).mask(NOBREAK64).orbit(1)

// Sub follows the kick with a short, elastic D pulse.
$: note("d1").s("sine").struct("[x ~ x ~]*2")
  .decay(0.16).sustain(0).lpf(125).gain(0.78)
  .duckorbit("1").duckattack(0.08).duckdepth(0.62)
  .mask(GROOVE64).mask(NOBREAK64).orbit(2)

// Rubber-band electro bass: octave jumps answer the snare.
$: note("<d2 [d2 a2] d2 f2 [~ c3] a2 [d2 f2]>")
  .s("square").penv(9).pdecay(0.06).decay(0.14).sustain(0)
  .lpf(sine.slow(16).range(420,1900).mul(FILTER.add(0.45)))
  .ftype("ladder").lpq(11).gain(BASS)
  .sometimesBy(0.16,x=>x.ply(2))
  .mask(GROOVE64).mask(NOBREAK64).orbit(2)

// Dry snare and clap answer in a broken, syncopated pattern.
$: s("~ cp ~ sd, ~ ~ cp ~").bank("RolandTR909")
  .gain(0.58).hpf(180).room(0.12)
  .mask(GROOVE64).mask(NOBREAK64).orbit(3)

// 16th hats with alternating accents, plus tiny timing movement.
$: s("hh*16").bank("RolandTR909")
  .gain("[0.2 0.08 0.28 0.1]*4".add(perlin.range(0,0.055)))
  .hpf(7200).degradeBy(0.1)
  .swingBy(0.025,4).pan(sine.slow(5).range(0.25,0.75))
  .mask(GROOVE64).mask(NOBREAK64).orbit(4)

// FM ticks: metallic and bright, shifting their rotation each phrase.
$: note("d5").s("sine").fm(7).fmh(1.7)
  .decay(0.055).sustain(0).hpf(1800).gain(AIR)
  .euclidRot("<5 7 9 5>",16,3).degradeBy(0.12)
  .mask(GROOVE64).mask(NOBREAK64).orbit(5)

// Short chord flashes; the second chord changes the color of each phrase.
$: note("~ [d3,f3,a3,c4] ~ [c3,eb3,g3,bb3]")
  .s("sawtooth").ftype("ladder").lpf(1500).hpf(260)
  .decay(0.12).sustain(0).gain(0.24)
  .delay(0.28).delaytime(0.25).delayfeedback(0.32)
  .mask(PEAK64).orbit(6)

// A filtered rising tone and noise mark the central eight-bar break.
$: note("<d4 a4 c5 d5>").s("sawtooth").penv("<-7 5>")
  .pdecay(0.3).decay(0.32).sustain(0)
  .lpf(sine.slow(8).range(350,3400)).gain(0.16)
  .room(0.45).delay(0.4).delaytime(0.375).delayfeedback(0.4)
  .mask(BREAK64).orbit(6)

$: s("white*8").hpf(saw.slow(8).range(500,9000))
  .gain(saw.slow(8).range(0.01,0.12)).decay(0.08).sustain(0)
  .mask(BREAK64).orbit(7)

// Sparse intro air, then a clean outro that leaves space.
$: s("pink").hpf(800).lpf(sine.slow(12).range(900,4200))
  .gain(0.035).room(0.8).mask(INTRO64).orbit(7)
