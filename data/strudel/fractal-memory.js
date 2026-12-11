// FRACTAL MEMORY — 156 BPM / D minor / 195 bars
setcpm(156/4)
const drums="<0!20 1!58 0!26 1!78 0!13>"
const peak="<0!104 1!65 0!26>"
const melody="<0!12 1!170 0!13>"
const chords="<[d3,f3,a3,e4]!4 [bb2,d3,f3,a3]!4 [g2,bb2,d3,a3]!4 [a2,c3,e3,g3]!4>"
$: note(chords).s("triangle").attack(.65).release(1.8).lpf(sine.slow(32).range(600,2400)).gain(.19).room(.75)
$: s("<[bd ~ ~ bd ~ ~ bd ~ bd ~ ~ ~ bd ~ bd ~] [bd ~ bd ~ ~ bd ~ ~ ~ bd ~ bd ~ ~ bd ~] [bd ~ ~ ~ bd ~ bd ~ ~ ~ bd ~ bd ~ ~ bd]>").bank("RolandTR909").gain(.85).mask(drums)
$: s("<[~ ~ sd ~ ~ ~ ~ sd ~ ~ sd ~ ~ ~ sd ~] [~ ~ ~ sd ~ ~ sd ~ ~ ~ ~ sd ~ sd ~ ~]>").bank("RolandTR909").gain(.48).sometimesBy(.22,x=>x.ply(3)).mask(drums)
$: s("hh*16").bank("RolandTR909").gain("[.12 .04 .19 .07]*4").degradeBy(.18).pan(sine.slow(3).range(.2,.8)).mask(drums)
$: note("<d2 bb1 g1 a1>").s("sine").struct("x(7,16)").decay(.18).sustain(0).gain(.55).mask(drums)
$: note("<d3 f3 a3 c4 e4 g3 bb3 a3>").s("sine").fm(sine.slow(11).range(1,7)).fmh(2.01).struct("x(5,13)").decay(.12).sustain(0).gain(.22).delay(.25).mask(melody)
$: note("<[d5 ~ a4 f5] [e5 ~ c5 a4] [bb4 d5 ~ g5] [a4 ~ e5 c5]>").s("sine").fm(1.4).attack(.02).release(.55).gain(.23).room(.6).delay(.3).mask(melody)
$: note("d6").s("sine").fm(8).fmh(1.414).struct("x(7,11)").decay(.04).sustain(0).gain(.11).pan(sine.slow(7)).mask(peak)
$: s("white*16").hpf(6500).decay(.025).sustain(0).gain(.07).degradeBy(.65).mask(peak)
