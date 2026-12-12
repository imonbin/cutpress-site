// CHROMATIC GHOST — 144 BPM / F minor / 144 bars
setcpm(144/4)
const beat="<0!16 1!48 0!16 1!48 0!16>"
const peak="<0!80 1!48 0!16>"
const lead="<0!8 1!128 0!8>"
$: note("<[f3,ab3,c4,g4]!4 [db3,f3,ab3,eb4]!4 [bb2,db3,f3,c4]!4 [eb3,g3,bb3,f4]!4>").s("triangle").attack(.7).release(1.6).lpf(sine.slow(24).range(550,2200)).gain(.17).room(.7)
$: note("f1").s("sine").struct("<[x ~ ~ x ~ ~ x ~ x ~ ~ ~ x ~ x ~] [x ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ x ~]>").decay(.16).sustain(0).gain(.8).mask(beat)
$: s("white").struct("<[~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x ~ ~ x] [~ ~ ~ x ~ ~ ~ ~ ~ ~ x ~ ~ x ~ ~]>").hpf(1100).decay(.11).sustain(0).gain(.28).sometimesBy(.18,x=>x.ply(3)).mask(beat)
$: s("white*16").hpf(8500).decay(.025).sustain(0).gain("[.08 .025 .12 .04]*4").degradeBy(.22).pan(sine.slow(5)).mask(beat)
$: note("<f2 db2 bb1 eb2>").s("sine").fm(1.5).fmh(2).struct("x(7,16)").decay(.19).sustain(0).gain(.36).mask(beat)
$: note("<f4 ab4 c5 g4 eb5 db5 bb4 g5>").s("sine").fm(sine.slow(13).range(.8,6)).fmh(2.01).struct("x(5,13)").decay(.14).sustain(0).gain(.16).delay(.25).mask(lead)
$: note("<[c5 ~ ab4 g4] [f5 ~ eb5 c5] [db5 f5 ~ bb4] [g4 ~ bb4 eb5]>").s("sine").fm(1.2).attack(.03).release(.65).gain(.18).room(.65).delay(.3).mask(lead)
$: note("f6").s("sine").fm(7).fmh(1.414).struct("x(7,11)").decay(.04).sustain(0).gain(.08).pan(sine.slow(7)).mask(peak)
