// PHASE LOCK — 126 BPM / F minor
// Python (NumPy pattern generation) + Csound FM bass/drums, SciPy mastering.
setcpm(126/4)
$: s("bd*4").bank("RolandTR909").gain("[.95 .54 .7 .58]")
$: s("~ sd ~ sd").bank("RolandTR909").gain(.52)
$: s("hh*8").bank("RolandTR909").gain("[.17 .07 .12 .06]*2").degradeBy(.15)
$: note("[f1 ~ f1 c2 ~ eb2 ~ f1]").s("sawtooth").lpf(sine.slow(8).range(250,1100)).resonance(.22).gain(.46)
$: note("[f3 ab3 c4 eb4] ~ [db3 f3 ab3 c4] ~").s("triangle").attack(.12).release(1.1).lpf(1300).gain(.12).room(.35)
$: note("[f4 ~ c5 eb5] [~ ab4 ~ c5]").s("sine").fm(2.1).decay(.18).sustain(0).gain(.12).delay(.25)
