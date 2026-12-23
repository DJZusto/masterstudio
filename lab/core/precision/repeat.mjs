// A reference is usable only when two non-overlapping excerpts agree.
// A level difference alone is not evidence. Fit the odd nonlinear residual
// on one half, verify on the other, then repeat against the second reference.
function correlation(x,i,j,n,stride){
 let aa=0,bb=0,ab=0
 for(let k=0;k<n;k+=stride){
  const a=x[i+k],b=x[j+k]
  aa+=a*a;bb+=b*b;ab+=a*b
 }
 return ab/Math.sqrt(aa*bb+1e-24)
}
function testCurve(x,i,j,n){
 let level=0
 for(let k=0;k<n;k++)level=Math.max(level,Math.abs(x[j+k]))
 if(level<.025)return null
 let xx=0,xy=0,x4=0,x6=0,x3y=0,pos=0,neg=0
 const half=n>>1
 for(let k=0;k<half;k++){
  const a=x[j+k]/level,b=x[i+k]/level,t=a*a
  xx+=t;xy+=a*b;x4+=t*t;x6+=t*t*t;x3y+=a*t*b
  if(a>.45)pos++
  if(a<-.45)neg++
 }
 const det=xx*x6-x4*x4
 if(det<1e-6||Math.min(pos,neg)<6)return null
 const gain=(xy*x6-x3y*x4)/det,cubic=(x3y*xx-xy*x4)/det
 const compression=-cubic/gain
 if(!(gain>.3&&gain<2.5&&compression>.075&&compression<.68))return null
 let before=0,after=0,signal=0
 for(let k=half;k<n;k++){
  const a=x[j+k]/level,b=x[i+k]/level
  before+=(b-xy/xx*a)**2;after+=(b-gain*a-cubic*a*a*a)**2;signal+=b*b
 }
 if(before<.00018*signal||after>.36*before||signal<.001)return null
 // Report only a short span where the curve actually beats linear gain.
 const width=Math.round(n/12)
 let at=-1,highest=0
 for(let start=0;start+width<=n;start+=width){
  let linear=0,nonlinear=0
  for(let k=start;k<start+width;k++){
   const a=x[j+k]/level,b=x[i+k]/level
   linear+=(b-gain*a)**2
   nonlinear+=(b-gain*a-cubic*a*a*a)**2
  }
  if(nonlinear<linear*.25&&linear-nonlinear>highest){at=start;highest=linear-nonlinear}
 }
 if(at<0)return null
 return {compression,explained:1-after/before,at,width}
}

// Anchor to the strongest absolute excursion in each 125ms bin. Coarse
// correlation uses sparse waveform samples; the final decision uses full PCM.
export function repeats(channels,sr){
 const out=[],step=Math.round(sr*.125),radius=Math.round(sr*.048)
 const n=2*radius, stride=Math.max(1,Math.floor(n/96))
 for(const [channel,x] of channels.entries()){
  const anchors=[]
  for(let i=0;i<x.length;i+=step){
   let p=i
   for(let k=i;k<Math.min(i+step,x.length);k++)if(Math.abs(x[k])>Math.abs(x[p]))p=k
   if(p>=radius&&p+radius<x.length&&Math.abs(x[p])>.025)anchors.push(p-radius)
  }
  for(let k=0;k<anchors.length;k++){
   const i=anchors[k],refs=[]
   // Bounded search; ideal for repeated loops. No claim of stem separation.
   for(let m=Math.max(0,k-192);m<Math.min(anchors.length,k+193);m++){
    const j=anchors[m]
    if(Math.abs(i-j)<sr*.32||correlation(x,i,j,n,stride)<.98)continue
    if(correlation(x,i,j,n,3)<.986)continue
    const fit=testCurve(x,i,j,n)
    if(!fit)continue
    const other=refs.find(r=>Math.abs(r.j-j)>sr*.32&&Math.abs(r.compression-fit.compression)<.08&&correlation(x,r.j,j,n,1)>.998)
    if(other){
     out.push({kind:'repeat-compression',channel,startSec:(i+fit.at)/sr,endSec:(i+fit.at+fit.width)/sr,
      references:[other.j/sr,j/sr],fit:Math.min(other.explained,fit.explained),autoProcessAllowed:false})
     break
    }
    refs.push({j,...fit})
   }
  }
 }
 return out
}
