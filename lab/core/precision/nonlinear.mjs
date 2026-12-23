import {Biquad,rbj,fftInPlace,makeHann} from '../dsp-math.mjs'
// Compare the measured complex spectrum with the third-order products of the
// observed waveform. A compressive nonlinearity produces opposing phase.
// Loud components are excluded, not treated as distortion targets.
export function frames(x,sr){
 const n=2**Math.round(Math.log2(sr*.09)),hop=n>>1
 const a=new Float64Array(n),b=new Float64Array(n),u=new Float64Array(n),v=new Float64Array(n),w=makeHann(n)
 const rows=[]
 for(let start=0;start+n<=x.length;start+=hop){
  let peak=0
  for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(x[start+i]))
  const row={time:(start+hop)/sr,peak,score:0,k:0,count:0}
  rows.push(row)
  if(peak<.012)continue
  b.fill(0);v.fill(0)
  for(let i=0;i<n;i++){
   const z=x[start+i]/peak
   a[i]=w[i]*z;u[i]=a[i]*z*z
  }
  fftInPlace(a,b,false);fftInPlace(u,v,false)
  const hi=Math.min(n/2-2,Math.floor(11000*n/sr))
  let top=0
  for(let i=1;i<hi;i++)top=Math.max(top,a[i]*a[i]+b[i]*b[i])
  let sum=0,weight=0,coeff=0,strongest=0
  for(let i=Math.ceil(170*n/sr);i<hi;i++){
   const q=u[i]*u[i]+v[i]*v[i],p=a[i]*a[i]+b[i]*b[i]
   if(q<top*.00003||p>top*.035)continue
   if(q<u[i-1]**2+v[i-1]**2||q<=u[i+1]**2+v[i+1]**2)continue
   const gain=-(a[i]*u[i]+b[i]*v[i])/q
   const ratio=p/q
   const wt=Math.min(1,Math.sqrt(q/(top*.0005)))
   weight+=wt
   if(gain<.012||gain>1.2||gain*gain<.86*ratio)continue
   if(p>strongest){strongest=p;row.productHz=i*sr/n}
   sum+=wt;coeff+=wt*gain;row.count++
  }
  row.score=weight>0?sum/weight:0
  row.k=sum>0?coeff/sum/(peak*peak):0
 }
 return rows
}
// Only a change relative to both flanks qualifies. Continuous drive is not an event.
function scanBand(channels,sr,band){
 const events=[]
 for(const [channel,x] of channels.entries()){
  const rows=frames(x,sr)
  if(rows.length<3)continue
  const hop=rows[0].time
  const candidates=rows.filter(r=>r.count>=6&&r.score>=.22)
  let j=0
  while(j<candidates.length){
   const first=j++
   while(j<candidates.length&&candidates[j].time-candidates[j-1].time<.46)j++
   const group=candidates.slice(first,j),a=group[0].time,b=group.at(-1).time
   if(group.length<4||b-a<.14||b-a>4||a<.45||b>x.length/sr-.45)continue
   const left=rows.slice(Math.max(0,Math.floor((a-1.2)/hop)),Math.floor((a-.12)/hop))
   const right=rows.slice(Math.ceil((b+.12)/hop),Math.ceil((b+1.2)/hop))
   const floor=side=>{
    const scores=side.filter(r=>r.peak>=.012).map(r=>r.count>=3?r.score:0).sort((x,y)=>x-y)
    return scores.length<6?1:scores[Math.floor(scores.length*.85)]
   }
   const baseline=Math.max(floor(left),floor(right))
   const strong=group.filter(r=>r.score>baseline+.14)
   if(strong.length<4)continue
   const center=strong.sort((p,q)=>p.k-q.k)[strong.length>>1]
   const stable=strong.filter(r=>r.k>center.k*.48&&r.k<center.k*2.1)
   if(stable.length<(band==="upper"?6:4)||stable.length*hop<.28*(b-a)||stable.length<.6*strong.length)continue
   const best=stable.reduce((p,q)=>p.score*p.count>q.score*q.count?p:q)
   events.push({kind:'nonlinear-change',band,channel,startSec:best.time-hop/2,endSec:best.time+hop/2,
    firstSec:a,lastSec:b,productHz:best.productHz,matchedFrames:stable.length,baseline,score:best.score,autoProcessAllowed:false})
  }
 }
 return events
}
// Only filter the analysis copy. Reduce masking by kick/bass below upper notes.
function upper(x,sr){
 const f=new Biquad(rbj('hp',190,Math.SQRT1_2,0,sr))
 const y=new Float32Array(x.length)
 for(let i=0;i<x.length;i++)y[i]=f.step(x[i])
 f.reset()
 for(let i=x.length-1;i>=0;i--)y[i]=f.step(y[i])
 return y
}
export function scanNonlinear(channels,sr){
 const all=scanBand(channels,sr,'full')
 const high=scanBand(channels.map(x=>upper(x,sr)),sr,'upper')
 return [...all,...high]
}
