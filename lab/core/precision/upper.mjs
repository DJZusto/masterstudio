import {fftInPlace,makeHann} from '../dsp-math.mjs'

// Phase agreement in the spectral tail. Use two independent ratios to
// distinguish sustained harmonic changes from isolated percussion.
const bands=[['mid',1000,5000],['hi',7000,10000],['air',10000,16000]]
export function upperFrames(x,sr){
 const n=2**Math.round(Math.log2(sr*.042)),hop=n>>1
 const a=new Float64Array(n),b=new Float64Array(n),u=new Float64Array(n),v=new Float64Array(n),w=makeHann(n)
 const rows=[]
 for(let j=0;j+n<=x.length;j+=hop){
  let p=0
  b.fill(0);v.fill(0)
  for(let i=0;i<n;i++){
   const z=x[j+i]
   p+=z*z;a[i]=w[i]*z;u[i]=a[i]*z*z
  }
  const r={t:(j+hop)/sr,rms:Math.sqrt(p/n)}
  rows.push(r)
  if(r.rms<.006)continue
  // Remove the first-order part of the cubic (linear response to weak HF noise).
  for(let i=0;i<n;i++)u[i]-=3*p/n*a[i]
  fftInPlace(a,b,false);fftInPlace(u,v,false)
  for(const [name,lo,hi] of bands){
   const k0=Math.ceil(lo*n/sr),k1=Math.min(n/2,Math.floor(hi*n/sr))
   let pp=0,qq=0,pq=0,qSum=0,cnt=0
   for(let i=k0;i<k1;i++){
    pp+=a[i]*a[i]+b[i]*b[i]
    const q2=u[i]*u[i]+v[i]*v[i]
    qSum+=q2;cnt++
   }
   const qGate=name==='mid'?0:(qSum/Math.max(1,cnt))*.35
   let ppW=0
   for(let i=k0;i<k1;i++){
    const q2=u[i]*u[i]+v[i]*v[i]
    if(q2<qGate)continue
    ppW+=a[i]*a[i]+b[i]*b[i];qq+=q2;pq+=a[i]*u[i]+b[i]*v[i]
   }
   r[name]=pq/Math.sqrt(ppW*qq+1e-30)
   r[name+'db']=10*Math.log10(pp/(n*p)+1e-20)
  }
 }
 return rows
}
