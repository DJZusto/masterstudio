// RL-07E. Read-only review evidence. These rules cannot infer artistic intent.
import {bassFrames} from './bass.mjs'
import {upperFrames} from './upper.mjs'
import {Biquad,rbj} from '../dsp-math.mjs'

// Veto brief rises of energy or brightness (pick, kick, cymbal). Never alter audio.
function attacks(x,sr){
 const n=Math.round(sr*.01)
 const bins=new Uint8Array(Math.ceil(x.length/n))
 let env=0,edge=0
 for(let i=0;i<bins.length;i++){
  let p=0,d=0
  for(let j=i*n;j<Math.min(x.length,(i+1)*n);j++){
   const z=x[j],diff=z-(j?x[j-1]:z)
   p+=z*z;d+=diff*diff
  }
  if(p>2.8*env+n*1e-4||d>5*edge+n*1e-5)bins.fill(1,Math.max(0,i-2),i+6)
  env=Math.max(p,env*.8);edge=Math.max(d,edge*.8)
 }
 return t=>bins[Math.floor(t*sr/n)]
}
// Low-band-only onset veto (<320 Hz) for bass so busy-mix hi-hats/cymbals don't blind bass distortion scans
function lowAttacks(x,sr){
 const lp=new Biquad(rbj('lp',320,Math.SQRT1_2,0,sr))
 const n=Math.round(sr*.01)
 const bins=new Uint8Array(Math.ceil(x.length/n))
 let env=0
 for(let i=0;i<bins.length;i++){
  let p=0
  for(let j=i*n;j<Math.min(x.length,(i+1)*n);j++){
   const z=lp.step(x[j])
   p+=z*z
  }
  if(p>3.2*env+n*1e-4)bins.fill(1,Math.max(0,i-1),i+4)
  env=Math.max(p,env*.82)
 }
 return t=>bins[Math.floor(t*sr/n)]
}
function groups(rows,gap){
 const out=[]
 for(const row of rows){
  const last=out.at(-1)
  if(!last||row.t-last.at(-1).t>gap)out.push([row])
  else last.push(row)
 }
 return out
}
// The neighbouring audio must provide two actual comparisons. Silence, a
// song boundary or a persistent drive cannot establish an isolated change.
function context(rows,a,b,valid,like,background){
 // Restrict the search to a local interval even on long files.
 let l=0,h=rows.length
 while(l<h){
  const m=(l+h)>>>1
  if(rows[m].t<a-1.55)l=m+1
  else h=m
 }
 const sideStats=[]
 for(const dir of [-1,1]){
  let count=0,similar=0,weak=0,near=Infinity,far=0
  const border=dir<0?a:b
  for(let i=l;i<rows.length&&rows[i].t<=b+1.55;i++){
   const row=rows[i]
   const dt=dir*(row.t-border)
   if(dt<.12||dt>1.55||!valid(row))continue
   near=Math.min(near,dt);far=Math.max(far,dt)
   count++
   if(like(row))similar++
   if(background(row))weak++
  }
  if(far-near<.55||count<12||weak>=Math.max(5,.22*count)||similar>=Math.max(3,.13*count))return false
  sideStats.push({count,similar,weak,weakRate:weak/count})
 }
 // Continuous drive across the whole track leaves traces on BOTH flanks simultaneously.
 if(Math.min(sideStats[0].weakRate,sideStats[1].weakRate)>=.14&&sideStats[0].weak>=4&&sideStats[1].weak>=4)return false
 return true
}
function identify(rows,channel,band,onset){
 const low=band==='low'
 const valid=low?r=>r.r>.10&&r.r<.58&&r.amp>.025:
  r=>r.rms>.02&&r.middb>-40&&r.mid<-.55
 const like=low?r=>r.c3>.88&&r.c4>.88&&r.h3>.004&&r.h4>.004&&r.h3<.12&&r.h4<.16:
  r=>r.airdb-r.hidb>-23&&r.airdb>-90&&r.air<-.25&&r.hi<-.68&&r.hidb>-70
 // A quiet phrase can contain the same transfer curve with much weaker
 // overtones. Use these weaker traces only to veto a candidate.
 const background=low?r=>r.c3>.8&&r.c4>.8&&r.h3>.001&&r.h4>.001&&r.h3<.12&&r.h4<.16:
  r=>r.airdb-r.hidb>-25&&r.airdb>-92&&r.air<-.18&&r.hi<-.62&&r.hidb>-71
 const score=low?r=>Math.sqrt(r.h3*r.h4)*r.c3*r.c4*r.amp:
  r=>r.hi*r.air*r.rms*10**(r.airdb/20)
 const candidates=rows.filter(r=>valid(r)&&like(r)&&!onset(r.t))
 const runs=groups(candidates,low?.065:.045).filter(g=>g.length>=(low?3:4))
 const found=[]
 for(const segment of groups(runs.flat(),.79)){
  const a=segment[0].t,b=segment.at(-1).t
  if(b-a<(low?.095:.20)||b-a>5||segment.length<(low?6:9)||segment.length*.02<.15*(b-a))continue
  if(!context(rows,a,b,valid,like,background))continue
  const best=segment.reduce((p,q)=>score(p)>score(q)?p:q)
  if(!low&&best.airdb<-79)continue
  found.push({kind:low?'low-harmonics':'upper-harmonics',band,channel,
   startSec:best.t-.01,endSec:best.t+.01,firstSec:a,lastSec:b,
   matchedFrames:segment.length,autoProcessAllowed:false,
   ...(low?{fundamentalHz:best.hz,thirdRatio:best.h3,fourthRatio:best.h4}:
    {tailDb:best.airdb,phaseAgreement:-best.air})})
 }
 return found
}
export function scanHarmonics(channels,sr){
 const results=[]
 for(const [channel,x] of channels.entries()){
  if(x.length<sr*1.5)continue
  const onset=attacks(x,sr)
  const lowOnset=lowAttacks(x,sr)
  results.push(...identify(bassFrames(x,sr),channel,'low',lowOnset))
  if(sr>=40000)results.push(...identify(upperFrames(x,sr),channel,'upper',onset))
 }
 return results
}
