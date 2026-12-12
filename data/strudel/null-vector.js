// NULL VECTOR — 128 BPM / F minor / 96 bars
setcpm(128/4)
const drums="<0!8 1!32 0!8 1!40 0!8>"
const peak="<0!48 1!40 0!8>"
const bass="<0!8 1!32 0!8 1!40 0!8>"
$: note("<[f3,ab3,c4,g4]!4 [db3,f3,ab3,eb4]!4 [bb3,db4,f4,c5]!4 [eb3,g3,bb3,f4]!4>").s("triangle").attack(.8).release(1.5).hpf(180).lpf(sine.slow(16).range(650,2300)).gain(.18).room(.65)
$: note("f1").s("sine").struct("<[x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~] [x ~ ~ ~ x ~ x ~ ~ x ~ ~ x ~ x ~]>").decay(.21).sustain(0).gain(.85).mask(drums)
$: s("white").struct("<[~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x ~ ~ x] [~ ~ ~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~ ~]>").hpf(950).decay(.13).sustain(0).gain(.3).sometimesBy(.15,x=>x.ply(2)).mask(drums)
$: s("white*16").hpf(7800).decay(.035).sustain(0).gain("[.1 .03 .14 .05]*4").degradeBy(.16).pan(sine.slow(4)).mask(drums)
$: note("<[f2 ~ f2 c3 ~ eb2 f2 ~] [db2 ~ ab2 ~ db3 ~ c3 ~] [bb1 ~ f2 bb2 ~ ab2 ~ f2] [eb2 ~ bb2 ~ g2 eb3 ~ c3]>").s("sawtooth").lpf(sine.slow(8).range(180,900)).decay(.19).sustain(.12).gain(.23).mask(bass)
$: note("<f2 db2 bb1 eb2>").s("sine").fm(2).fmh(2.01).struct("x(5,16)").decay(.16).sustain(0).gain(.28).mask(bass)
$: note("<f4 c5 ab4 eb5 g4 db5 bb4 c5>").s("sine").fm(sine.slow(9).range(1,7)).fmh(1.414).struct("x(5,13)").decay(.11).sustain(0).gain(.15).delay(.25)
$: note("<[c5 ~ g4 ab4] [eb5 ~ c5 f4] [db5 ~ f5 bb4] [g4 ~ bb4 eb5]>").s("sine").fm(1.3).attack(.025).release(.45).gain(.16).room(.5).delay(.3)
$: note("f6").s("sine").fm(9).fmh(2.71).struct("x(7,11)").decay(.035).sustain(0).gain(.09).pan(sine.slow(3)).mask(peak)
