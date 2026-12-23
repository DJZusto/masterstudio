import {fftInPlace,makeHann,LR4} from '../dsp-math.mjs'

// Remove high-band bleed before decimation, forward and backward for zero phase.
function lowCopy(x,sr,step){
 const f=new LR4('lp',800,sr)
 const y=new Float32Array(x.length)
 for(let i=0;i<x.length;i++)y[i]=f.step(x[i])
 const rev=new LR4('lp',800,sr)
 const out=new Float64Array(Math.ceil(x.length/step))
 for(let i=x.length-1;i>=0;i--){
  const z=rev.step(y[i])
  if(i%step===0)out[i/step]=z
 }
 return out
}
function component(y,start,w,theta){
 const c=Math.cos(theta),s=-Math.sin(theta)
 let a=0,b=0,u=1,v=0
 for(let i=0;i<w.length;i++){
  const z=y[start+i]*w[i]
  a+=u*z;b+=v*z
  const next=c*u-s*v
  v=s*u+c*v;u=next
 }
 return {amp:4*Math.hypot(a,b)/w.length,phase:Math.atan2(b,a)}
}
export function bassFrames(x,sr){
 const step=Math.max(1,Math.round(sr/3200)),rate=sr/step
 const y=lowCopy(x,sr,step)
 const n=512,hop=64,N=1024,w=makeHann(n)
 const a=new Float64Array(N),b=new Float64Array(N),rows=[]
 const power=i=>a[i]*a[i]+b[i]*b[i]
 for(let j=0;j+n<=y.length;j+=hop){
  a.fill(0,n);b.fill(0)
  for(let i=0;i<n;i++)a[i]=y[j+i]*w[i]
  fftInPlace(a,b,false)
  let k=Math.ceil(39*N/rate)
  for(let i=k+1;i<=125*N/rate;i++)if(power(i)>power(k))k=i
  if(power(k)<(.012*n/4)**2)continue
  const m=Math.log(power(k)),d=Math.log(power(k-1))-m,e=Math.log(power(k+1))-m
  if(d>0||e>0||!Number.isFinite(d+e)||d+e>=0)continue
  const hz=(k+.5*(d-e)/(d+e))*rate/N
  const theta=2*Math.PI*hz/rate
  const h1=component(y,j,w,theta),h2=component(y,j,w,2*theta),h3=component(y,j,w,3*theta),h4=component(y,j,w,4*theta)
  // For a two-partial input the cubic at 3f includes f+f+f and
  // 2f+2f-f. At 4f it includes 2f+f+f. Require opposition to both.
  const rel=h2.phase-2*h1.phase,r=h2.amp/h1.amp
  const phi3=3*h1.phase+Math.atan2(3*r*r*Math.sin(2*rel),1+3*r*r*Math.cos(2*rel))
  const phi4=2*h1.phase+h2.phase
  rows.push({t:(j+n/2)/rate,hz,r,h3:h3.amp/h1.amp,h4:h4.amp/h1.amp,
   c3:-Math.cos(h3.phase-phi3),c4:-Math.cos(h4.phase-phi4),amp:h1.amp})
 }
 return rows
}
