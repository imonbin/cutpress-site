setcps(150/60/4)
samples('github:tidalcycles/dirt-samples')
const Structures=["~","bd*4","bd bd [bd bd] [bd bd]"]
const PG=["1","[0.2 0.65 0.9 1]*4","[0.15 0.6 0.9 1]*2 [0.15 1]*4"]
const beat=1
const kickMask="<1!48 0!8 1!64 0!8>"
const bassMask="<0!8 1!40 0!8 1!64 0!8>"
const accentMask="<0!16 1!104 0!8>"
const cutoff=sine.slow(32).range(350,1800)
const DRUMS=stack(
s(Structures[beat]).shape(.42).lpf(6500).gain(.85).mask(kickMask),
s("~ cp ~ cp").hpf(650).room(.12).gain(.42),
s("hh*16").gain("[.12 .06 .3 .09 .14 .08 .36 .07]*2").hpf(6500).pan("<.42 .58>"),
s("~ hh:1 ~ hh:1 ~ hh:1 ~ hh:1").hpf(4500).gain(.19),
s("arpy:1").struct("~ x ~ ~ x ~ x ~ ~ x ~ x ~ ~ x ~").speed("<1.5 2 1.25 2>").hpf(1200).lpf(7500).decay(.045).sustain(0).gain(.12),
s("breaks165").fit().chop(16).hpf(450).lpf(9000).gain(.22).postgain(PG[beat]).mask(kickMask))
const bassNotes="<[c2 ~ c2 ~ eb2 c2 ~ g1] [c2 ~ c2 bb1 ~ c2 eb2 ~]>"
const BASSLINE=stack(
note(bassNotes).s("sawtooth").lpf(cutoff).lpq(5).attack(.005).decay(.16).sustain(.08).release(.06).shape(.35).gain(.32),
note(bassNotes).s("square").lpf(cutoff).attack(.005).decay(.12).sustain(.04).release(.05).shape(.18).gain(.12)
).postgain(PG[beat]).mask(bassMask)
const ACCENT=stack(
s("arpy").n("<0 2 0 3>").struct("~ x ~ ~ ~ ~ x ~").speed("<.5 .75 1 .5>").hpf(500).lpf(2600).room(.35).delay(.35).delaytime(.3).delayfeedback(.45).gain(.16).pan("<.25 .75>"),
note("<[c4,eb4,g4] [c4,eb4,bb4]>").struct("~ ~ x ~ ~ ~ ~ x").s("sawtooth").attack(.005).decay(.08).sustain(0).release(.1).hpf(350).lpf(sine.slow(16).range(650,2100)).room(.35).delay(.3).delaytime(.3).delayfeedback(.4).gain(.075)
).postgain(PG[beat]).mask(accentMask)
stack(DRUMS,BASSLINE,ACCENT)
