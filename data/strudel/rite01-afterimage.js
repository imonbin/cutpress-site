// AFTERIMAGE ENGINE — 130 BPM / A minor
// Python (NumPy polyrhythmic arrangement) + Csound synthesis, SciPy mastering.
setcpm(130/4)
$: s("[bd ~ ~ bd] [~ bd ~ bd]").bank("RolandTR909").gain(.76)
$: s("~ sd ~ [sd ~]").bank("RolandTR909").gain(.43)
$: s("hh*16").bank("RolandTR909").gain("[.11 .04 .07 .03]*4").degradeBy(.42)
$: note("[a1 ~ ~ e2] [~ c2 ~ a1]").s("sawtooth").lpf(sine.slow(13).range(190,1000)).resonance(.2).gain(.42)
$: note("[a3 c4 e4 b4] ~ [f3 a3 c4 e4] ~").s("triangle").attack(.5).release(2).lpf(1500).gain(.12).room(.7)
$: note("[a5 ~ e5 c6] [~ b5 ~ g5]").s("sine").fm(sine.slow(5).range(1,4)).decay(.12).sustain(0).gain(.1).delay(.35).room(.28)
