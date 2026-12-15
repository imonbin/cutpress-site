// BLACK ICE PROTOCOL — 123 BPM / D minor
// Python (NumPy variation) + Csound FM bass/drums, SciPy mastering.
setcpm(123/4)
$: s("[bd ~ bd ~] [bd ~ ~ bd]").bank("RolandTR909").gain(.78)
$: s("~ sd ~ [~ sd]").bank("RolandTR909").gain(.48)
$: s("hh*8").bank("RolandTR909").gain("[.15 .04 .09 .07]*2").degradeBy(.22)
$: note("[d2 ~ a1 d2 ~ f2 ~ c2]").s("sawtooth").lpf(sine.slow(11).range(180,900)).resonance(.3).gain(.47)
$: note("[d3 f3 a3 c4] [bb2 d3 f3 a3] [g2 bb2 d3 f3] [a2 c3 e3 g3]").s("triangle").attack(.2).release(1.4).lpf(1050).gain(.11).room(.42)
$: note("[~ d5 ~ a4] [f5 ~ c5 ~]").s("sine").fm(3).decay(.14).sustain(0).gain(.1).delay(.22)
