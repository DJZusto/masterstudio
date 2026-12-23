import {fftInPlace,makeHann,percentile} from '../dsp-math.mjs'
import {evaluateQualityGate} from '../quality-gate.mjs'

// Compare the actual complex residual at locally prominent tonal peaks.
// This is a proxy for pitched material, not instrument or stem recognition.
export function preservation(a,b,sr){
 const n=2048,w=makeHann(n),re=new Float64Array(n),im=new Float64Array(n)
 const dr=new Float64Array(n),di=new Float64Array(n),p=new Float64Array(n/2)
 const errors=[],attacks=[]
 let maxTone=0,maxAttack=0
 const step=Math.round(sr*.01)
 for(let c=0;c<a.length;c++){
  const x=a[c],y=b[c]
  let last=0
  for(let i=0;i+step<=x.length;i+=step){
   let e=0,z=0,delta=0
   for(let j=i;j<i+step;j++){e+=x[j]*x[j];z+=y[j]*y[j];delta+=(x[j]-y[j])**2}
   if(e>step*.0001&&e>last*3&&delta>0){
    const v=Math.abs(10*Math.log10((z+1e-16)/e))
    attacks.push(v);maxAttack=Math.max(maxAttack,v)
   }
   last=e
  }
  for(let i=0;i+n<=x.length;i+=n/2){
   let diff=false
   for(let j=0;j<n;j++){
    re[j]=w[j]*x[i+j];dr[j]=w[j]*(y[i+j]-x[i+j]);if(dr[j])diff=true
   }
   if(!diff)continue
   im.fill(0);di.fill(0)
   fftInPlace(re,im,false);fftInPlace(dr,di,false)
   let top=0
   for(let k=1;k<n/2;k++){p[k]=re[k]**2+im[k]**2;top=Math.max(top,p[k])}
   for(let k=5;k<Math.min(n/2-4,14000*n/sr);k++){
    if(p[k]<Math.max(1e-4,top*.003)||p[k]<=p[k-1]||p[k]<=p[k+1])continue
    if(p[k]<5*(p[k-3]+p[k+3]))continue
    const v=10*Math.log10(1+(dr[k]**2+di[k]**2)/p[k]+2*Math.abs(dr[k]*re[k]+di[k]*im[k])/p[k])
    maxTone=Math.max(maxTone,v);errors.push(v)
   }
  }
 }
 return {tone95:errors.length?percentile(errors,.95):0,maxTone,maxAttack,attack95:attacks.length?percentile(attacks,.95):0,tones:errors.length,attacks:attacks.length}
}

export function audit(base,candidate,ids=[]){
 const before=base.analysis,after=candidate.analysis
 if(!after?.ok||!before?.ok)return {pass:false,issues:['invalid']}
 const a=before.analysis,b=after.analysis,issues=[]
 const safety=evaluateQualityGate({beforeAnalysis:before,afterAnalysis:after,beforeChannels:base.channels,afterChannels:candidate.channels,processorIds:ids,targetDefectIds:[]})
 if(safety.status!=='PASS')issues.push(...safety.checks.filter(x=>x.status!=='PASS').map(x=>x.id))
 const p=preservation(base.channels,candidate.channels,base.sampleRate)
 const lu=b.dynamics.integratedLufs-a.dynamics.integratedLufs
 const lra=b.dynamics.lraLu-a.dynamics.lraLu
 if(!(Math.abs(lu)<=.5))issues.push('loudness')
 if(!(Math.abs(lra)<=.75))issues.push('dynamics')
 if(b.dynamics.truePeakDbtp>Math.max(-.5,a.dynamics.truePeakDbtp+.05)||b.time.clipping.railSamples>a.time.clipping.railSamples)issues.push('peak')
 if(p.tone95>.55||p.maxTone>2.0)issues.push('tonal-peaks')
 if(p.maxAttack>.75||p.attack95>.45)issues.push('attack')
 let band=0
 a.spectral.bands31Db.forEach((x,k)=>{
  if(x==null||x< -42)return
  const y=b.spectral.bands31Db[k]
  band=Math.max(band,y==null?Infinity:Math.abs(y-x))
 })
 if(band>1.25)issues.push('balance')
 return {pass:issues.length===0,issues,lu,lra,band,...p}
}
