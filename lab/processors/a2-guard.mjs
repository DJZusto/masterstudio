// Extra evidence for A2 only. A review cue alone must never authorize a cut.
import {scanHarmonics} from '../core/precision/harmonics.mjs'
import {upperFrames} from '../core/precision/upper.mjs'
import {bassFrames} from '../core/precision/bass.mjs'
import {clamp} from '../core/dsp-math.mjs'

// Short shared gain envelope, including look-ahead so window overlap cannot
// soften a new transient. Follow both energy and first-difference energy.
export function attackLock(ch,sr,offset){
 const block=Math.round(.005*sr)
 const phase=offset%block
 const gain=new Float32Array(Math.ceil((ch[0].length+phase)/block)+1).fill(1)
 let rms=0,bright=0
 for(let i=0;i<gain.length-1;i++){
  let p=0,q=0
  for(const x of ch)for(let j=Math.max(0,i*block-phase);j<Math.min(x.length,(i+1)*block-phase);j++){
   const a=x[j],b=j?a-x[j-1]:0
   p+=a*a;q+=b*b
  }
  if(p>3*rms+.00005*block||q>4*bright+.000004*block){
   for(let k=Math.max(0,i-3);k<=Math.min(gain.length-1,i+8);k++){
    const d=k-i
    gain[k]=Math.min(gain[k],d<-1?(-1-d)/2:d>3?(d-3)/5:0)
   }
  }
  rms=Math.max(p,.86*rms);bright=Math.max(q,.86*bright)
 }
 return {gain,block,phase}
}

export function saturationMasks(ch,sr,hop){
 const events=scanHarmonics(ch,sr)
 const masks=new Map()
 for(const e of events){
  if(e.channel!==0||e.matchedFrames<10)continue
  const low=e.band==='low'
  const other=ch.length===1?e:events.find(g=>g.channel===1&&g.band===e.band&&
    Math.min(e.lastSec,g.lastSec)-Math.max(e.firstSec,g.firstSec)>.18)
  if(!other)continue
  const start=Math.max(e.firstSec,other.firstSec),end=Math.min(e.lastSec,other.lastSec)
  const offset=Math.max(0,Math.floor((start-.24)*sr))
  const frames=ch.map(x=>(low?bassFrames:upperFrames)(x.subarray(offset,Math.ceil((end+.24)*sr)),sr))
  const valid=low?r=>r.c3>.94&&r.c4>.94&&r.h3>.006&&r.h4>.006&&r.h3<.08&&r.h4<.10&&r.r>.1&&r.r<.58:
   r=>r.mid<-.57&&r.air<-.35&&r.hi<-.73&&r.airdb-r.hidb>-22&&r.airdb>-87&&r.hidb>-69
  for(let i=1;i<frames[0].length-1;i++){
   const r=frames[0][i],t=offset/sr+r.t
   if(t<start||t>end||!valid(r)||!valid(frames[0][i-1])||!valid(frames[0][i+1]))continue
   if(low&&Math.abs(frames[0][i+1].hz-frames[0][i-1].hz)>1.5)continue
   if(ch.length===2&&!frames[1].some(v=>Math.abs(v.t-r.t)<.005&&valid(v)&&(!low||Math.abs(r.hz-v.hz)<1)))continue
   const weight=clamp(Math.min(t-start,end-t)/.05,0,1)
   for(let k=Math.ceil((t-.011)*sr/hop);k<=(t+.011)*sr/hop;k++){
    masks.set(k,{hz:low?r.hz:0,weight})
   }
  }
 }
 return masks
}

// Attenuate only weak products, never the fundamental, strong musical lines
// or the entire bass band. No extrapolation or waveform replacement.
export function applyProducts(mask,p,step,hit,wet){
 const amount=wet*hit.weight
 if(hit.hz){
  const base=Math.round(hit.hz/step)
  for(let m=3;m<=4;m++){
   const k=Math.round(m*hit.hz/step)
   if(k<=base*2||p[k]>.025*p[base])continue
   mask[k]=Math.min(mask[k],-.32*amount)
  }
 }else{
  const top=Math.min(p.length-1,Math.floor(15500/step))
  for(let k=Math.ceil(7100/step);k<top;k++){
   const slope=Math.min(1,(k*step-7100)/900,(top-k)*step/900)
   mask[k]=Math.min(mask[k],-.26*slope*amount)
  }
 }
}

// Spectral shape similarity between a direct hit and a possible reflection.
// Root-power normalization keeps the biggest bin from deciding the entire mask.
export function reflection(a,b,first,last){
 let aa=0,bb=0,ab=0
 for(let i=first;i<=last;i+=4){
  aa+=a[i];bb+=b[i];ab+=Math.sqrt(a[i]*b[i])
 }
 return ab/Math.sqrt(aa*bb+1e-30)
}
