from pathlib import Path
import math, subprocess, random
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, sosfiltfilt

ROOT=Path(__file__).resolve().parents[1]
AUDIO=ROOT/'assets/audio'
AUDIO.mkdir(parents=True, exist_ok=True)
TMP=Path('/tmp/rite01-csound')
(TMP/'csd').mkdir(parents=True, exist_ok=True)
(TMP/'wav').mkdir(parents=True, exist_ok=True)
SR=44100
TRACKS=[
 dict(slug='rite01-phase-lock',title='PHASE LOCK',bpm=126,key='F minor',mode=0,seed=101,desc='Driving electro-techno / 126 BPM / F minor. Rolling syncopated bass, hard four-on-floor kick, evolving acid-like sequence.'),
 dict(slug='rite01-black-ice',title='BLACK ICE PROTOCOL',bpm=123,key='D minor',mode=1,seed=207,desc='Electro / 123 BPM / D minor. Broken kick pattern, rubbery FM bass and a cold, wide chord progression.'),
 dict(slug='rite01-afterimage',title='AFTERIMAGE ENGINE',bpm=130,key='A minor',mode=2,seed=313,desc='Intelligent techno / 130 BPM / A minor. Danceable broken groove, spacious pads, granular-like synth fragments and a rebuilt peak.'),
]
# 64 bars, long-form DJ-friendly arrangement with intro, rise, breakdown, return.
ORC=r'''<CsOptions>
-W -s -o {wav} -d
</CsOptions>
<CsInstruments>
sr=44100
ksmps=64
nchnls=2
0dbfs=1
; Kick: fast pitch drop and clipped, solid sub tail
instr 1
 iamp=p4
 iend=p3
 aenv expsegr .001,.002,1,.035,.34,iend-.045,.001
 kp expseg 150,.018,48,.11,43
 asig oscili .9,kp,1
 asub oscili .72,49,1
 anoise rand .35
 anoise buthp anoise,3800
 aout=(asig*.72+asub*.38+anoise*.015)*aenv*iamp
 outs aout,aout
endin
; Snare / clap: filtered noise plus tuned body
instr 2
 iamp=p4
 aenv expsegr .001,.001,1,.018,.26,p3-.02,.001
 anoise rand .7
 anoise buthp anoise,1200
 anoise butlp anoise,10000
 abody oscili .35,185,1
 aout=(anoise*.62+abody*.5)*aenv*iamp
 outs aout*.96,aout
endin
; metallic, dry hat with slight frequency variation
instr 3
 iamp=p4
 aenv expsegr .001,.001,1,.012,.18,p3-.014,.001
 anoise rand .8
 anoise buthp anoise,6500
 aout=anoise*aenv*iamp
 outs aout*.72,aout
endin
; FM bass, filtered and saturated
instr 4
 iamp=p4
 ifreq=cpsmidinn(p5)
 imod=p6
 aenv expsegr .001,.008,1,.08,.58,p3-.09,.001
 amod oscili ifreq*imod,ifreq*1.997,1
 acar oscili .7,ifreq+amod,1
 acar=tanh(acar*2.6)
 afilt tone acar,850+(ifreq*2)
 aout=afilt*aenv*iamp
 outs aout,aout
endin
; cold chord / pad, filtered saw stack
instr 5
 iamp=p4
 ifreq=cpsmidinn(p5)
 aenv linsegr 0,.35,1,p3-.75,1,.4,0
 a1 vco2 .32,ifreq,0
 a2 vco2 .25,ifreq*1.003,0
 a3 vco2 .18,ifreq*.5,0
 amix=(a1+a2+a3)*aenv
 af tone amix,1400
 outs af*iamp*.9,af*iamp
endin
; percussive FM stab / machine tone
instr 6
 iamp=p4
 ifreq=cpsmidinn(p5)
 aenv expsegr .001,.005,1,.10,.32,p3-.11,.001
 am oscili ifreq*3.3,ifreq*2.414,1
 ac oscili .7,ifreq+am,1
 af buthp ac,250
 outs af*aenv*iamp,af*aenv*iamp*.83
endin
</CsInstruments>
<CsScore>
f 1 0 16384 10 1
{events}
e
</CsScore>
</CsoundSynthesizer>
'''

def make_events(t):
    rng=np.random.default_rng(t['seed']); bpm=t['bpm']; beat=60/bpm; bar=4*beat
    lines=[]
    def ev(i,st,dur,amp,*args):
        vals=' '.join(f'{x:.5f}' if isinstance(x,float) else str(x) for x in args)
        lines.append(f'i {i} {st:.5f} {dur:.5f} {amp:.5f} {vals}'.rstrip())
    mode=t['mode']; bars=64
    # Root-centered minor modes (midi): Phrygian for phase, Dorian for black ice, Aeolian for afterimage
    roots=[41,38,45][mode]
    scale=[[0,1,3,5,7,8,10],[0,2,3,5,7,9,10],[0,2,3,5,7,8,10]][mode]
    def note(deg,oct=0): return roots+12*oct+scale[deg%7]
    for b in range(bars):
        sec=b//8
        # Intro sparse; build 8-24; first groove; breakdown bars 32-39; final full drive.
        energy= [0.48,0.65,0.82,0.95,0.32,0.78,1.0,0.8][sec]
        if sec in [1,2,3,5,6,7]:
            for beatidx in range(4):
                if mode==1 and (beatidx==2 and b%2==0): continue
                if mode==2 and beatidx==3 and b%4 in [0,1]: continue
                if rng.random()<([.68,.84,.93][mode] if sec!=4 else .35):
                    ev(1,b*bar+beatidx*beat, .19 if beatidx else .22, (.74 if beatidx==0 else .48)*energy)
        # snare/clap backbeat plus occasional ghost
        if sec not in [0,4]:
            for beatidx in [1,3]:
                if rng.random() < (.96 if sec not in [1,7] else .7): ev(2,b*bar+beatidx*beat,.16,.29*energy)
            if b%4==3 or (mode==2 and b%4==1): ev(2,b*bar+3.5*beat,.08,.14*energy)
        # hats in varying 8th/16th grids with musical omissions
        step=beat/([2,2,4][mode])
        n=int(round(bar/step))
        for j in range(n):
            prob=[.42,.65,.52][mode]
            if j%4==0: prob*=.45
            if sec==4: prob*=.2
            if rng.random()<prob*min(1,energy+.1):
                ev(3,b*bar+j*step,.035 if j%2 else .05,(.075 if j%4 else .11)*energy)
        # bass syncopated phrase; changes every 4 bars, denser after first drop
        if sec not in [0,4]:
            pattern=[0,3,7,10,12,15,18,22]
            if mode==1: pattern=[0,5,8,11,14,18,21]
            if mode==2: pattern=[0,3,9,12,17,20,27]
            for j in pattern:
                if rng.random()<(.82 if j in [0,12] else .53):
                    deg=int(rng.choice([0,0,2,3,4,6])); pitch=note(deg,-1 if mode==0 else 0)
                    st=b*bar+j*beat/6
                    dur=float(rng.choice([.14,.21,.29]))
                    ev(4,st,dur,.36*energy,pitch, float([1.8,2.6,3.7][mode]))
        # chord shifts every 2 bars, brief in breakdown, not in intro
        if sec in [1,2,3,5,6,7] and b%2==0:
            chord=[note(0,1),note(2,1),note(4,1)]
            if b%8 in [2,6]: chord=[note(5,1),note(1,2),note(3,2)]
            if sec==4: continue
            dur=bar*1.75
            for k,p in enumerate(chord): ev(5,b*bar,dur,.048*energy,p)
        # syncopated upper machine motif: written different per track
        if sec in [2,3,5,6,7] and (b%2==0 or mode==2):
            motif=[[0,3,7,10],[0,5,9,14],[0,4,11,18]][mode]
            for ix,pos in enumerate(motif):
                if rng.random()<([.58,.62,.72][mode]*energy):
                    pitch=note((ix+(b//4)%3)%7,1+(ix%2))
                    ev(6,b*bar+pos*beat/6,.12 if mode!=2 else .18,.10*energy,pitch)
    return '\n'.join(lines)

def process(src,dst,seed):
    x,sr=sf.read(src,always_2d=True,dtype='float32')
    # SciPy high-pass to clean infrasonic mud and gentle low-mid EQ; retain transient dynamics.
    hp=butter(2,26,fs=sr,btype='highpass',output='sos')
    x=sosfilt(hp,x,axis=0)
    # Tiny stereo width via high-frequency side signal, keeping sub mono.
    sos=butter(2,180,fs=sr,btype='highpass',output='sos')
    hi=sosfilt(sos,x,axis=0)
    x[:,0]+=hi[:,1]*.06; x[:,1]+=hi[:,0]*.06
    peak=np.max(np.abs(x)); x=x*(0.90/max(peak,1e-8))
    sf.write(dst,x,sr,subtype='PCM_24')

for t in TRACKS:
    wav=TMP/'wav'/f"{t['slug']}.wav"; master=TMP/'wav'/f"{t['slug']}-master.wav"
    csd=TMP/'csd'/f"{t['slug']}.csd"
    csd.write_text(ORC.format(wav=wav,events=make_events(t)))
    subprocess.run(['python3','-m','cycsound','render',str(csd)],check=True,stdout=subprocess.DEVNULL)
    process(wav,master,t['seed'])
    subprocess.run(['ffmpeg','-y','-hide_banner','-loglevel','error','-i',str(master),'-codec:a','libmp3lame','-b:a','128k','-af','loudnorm=I=-14:TP=-1.2:LRA=9',str(AUDIO/f"{t['slug']}.mp3")],check=True)
    print(t['slug'],(AUDIO/f"{t['slug']}.mp3").stat().st_size)
