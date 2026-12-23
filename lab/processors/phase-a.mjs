// Local V1 trial. One stereo-linked mask, 75% overlap. Reconstruct only the
// difference so that an empty mask is a sample-exact bypass, including edges.
import {attackLock,saturationMasks,applyProducts,reflection} from './a2-guard.mjs'
import {fftInPlace,makeHann,clamp} from '../core/dsp-math.mjs'

function median3(a,b,c){return a+b+c-Math.min(a,b,c)-Math.max(a,b,c)}
function spectralMedian(p,k){
 // Median of five bins, no temporary arrays.
 let a=p[k-3],b=p[k-2],c=p[k],d=p[k+2],e=p[k+3]
 let t
 if(a>b){t=a;a=b;b=t}
 if(d>e){t=d;d=e;e=t}
 if(a>d){t=a;a=d;d=t;t=b;b=e;e=t}
 return median3(Math.min(b,e),c,d)
}
function bounds(size,step){
 const widths=new Int32Array(size)
 for(let k=0;k<size;k++)widths[k]=Math.max(4,Math.round(24.7*(1+.00437*k*step)/step))
 return widths
}
function harmonicFamily(p,k){
 // Strong lower harmonics with the same spacing indicate an instrument.
 for(let div=2;div<=6;div++){
  const j=Math.round(k/div)
  if(Math.max(p[j-1],p[j],p[j+1])>p[k]*.35)return true
 }
 return false
}
export function phaseA(channels,sr,{tier='standard',strength=1,revision=1,sampleOffset=0,modules=['R07','R08','R09','products']}={}){
 if(!Number.isFinite(sr)||sr<32000||sr>192000||![1,2].includes(channels.length)||
    !channels[0].length||channels.some(x=>x.length!==channels[0].length)||
    !['conservative','standard','active'].includes(tier)||!Number.isFinite(strength))throw Error('Invalid phase A input')
 const wet=clamp(strength,0,1)*({conservative:0,standard:.65,active:1})[tier]
 const stats={tier,frames:0,attackFrames:0,R07:0,R08:0,R09:0,peakCutDb:0,peakAirDb:0,peakTailReduction:0}
 if(!wet)return {channels,applied:false,stats}
 const suppress=modules.includes('R07'),decay=modules.includes('R08'),air=modules.includes('R09')
 const n=2**Math.round(Math.log2(.043*sr)),mid=n/2,hop=n/4,step=sr/n,ms=1000*hop/sr
 const w=makeHann(n),len=channels[0].length,nc=channels.length
 const delta=channels.map(()=>new Float32Array(len))
 const re=channels.map(()=>new Float64Array(n)),im=channels.map(()=>new Float64Array(n))
 const bins=()=>new Float64Array(mid+1)
 const widths=bounds(mid+1,step),sum=bins(),mask=bins(),smooth=bins(),hold=bins()
 const peak=bins(),lastPhase=bins(),phaseStep=bins(),phaseFit=bins()
 let p=bins(),prev=bins(),older=bins(),total=0,anchor=0,ageMs=Infinity
 const bandPrev=bins(),bedBefore=bins()
 const first=Math.ceil(600/step),last=Math.min(mid-4,Math.floor(16000/step))
 const prevTrack=bins(),track=bins(),drift=bins(),nextDrift=bins()
 const a2=revision===2
 const extras=a2&&modules.includes('products')?saturationMasks(channels,sr,hop):null
 const lock=a2?attackLock(channels,sr,sampleOffset):null
 const direct=bins(),airHistory=bins(),direction=bins(),newDir=bins()
 if(a2)Object.assign(stats,{revision:2,productFrames:0,protected:0})
 const eps=1e-20
 for(let start=hop-n;start<len;start+=hop){
  p.fill(0);mask.fill(0);track.fill(0);nextDrift.fill(0)
  for(let c=0;c<nc;c++){
   const a=re[c],b=im[c],x=channels[c]
   b.fill(0)
   for(let i=0;i<n;i++)a[i]=start+i<0||start+i>=len?0:w[i]*x[start+i]
   fftInPlace(a,b,false)
   for(let k=0;k<=mid;k++)p[k]+=(a[k]*a[k]+b[k]*b[k])/nc
  }
  stats.frames++
  let power=0,flux=0,airSum=0,airSq=0,airBins=0
  for(let k=1;k<=mid;k++){
   sum[k]=sum[k-1]+p[k]
   if(k*step>=10000&&k<=last){airSum+=p[k];airSq+=p[k]*p[k];airBins++}
   if(k>=first&&k*step<12000){power+=p[k];flux+=Math.max(0,p[k]-prev[k])}
  }
  // Broadband noise has low concentration even when one bin lines up by chance.
  const tonalAir=airBins*airSq>3.6*airSum*airSum
  const attack=power>n*n*1e-10&&(power>total*2.2||flux>.76*power)
  // Hold the direct-sound envelope across quiet, delayed reflections.
  // A second strong hit starts a new protection window.
  ageMs+=ms
  const onset=attack&&(ageMs>180||power>anchor*.5)
  if(onset){ageMs=0;anchor=power}
  else if(ageMs<=35)anchor=Math.max(anchor,power)
  if(a2&&ageMs<=35){
   if(onset)direct.set(p)
   else for(let k=first;k<=last;k++)direct[k]=Math.max(direct[k],p[k])
  }
  const similarity=a2&&ageMs>=45&&ageMs<180?reflection(direct,p,first,Math.floor(9000/step)):0
  if(attack)stats.attackFrames++
  total=power
  const floor=Math.max(n*n*1e-11,power*1e-6)
  for(let k=first;k<=last;k++){
   const hz=k*step,d=widths[k],l=Math.max(1,k-d),r=Math.min(mid,k+d)
   const local=(sum[r]-sum[l-1])/(r-l+1)
   const harmonic=median3(p[k],prev[k],older[k])
   const percussive=spectralMedian(p,k)
   // Delay-and-decay variant: follow broadband onsets, never cut the direct
   // sound. Require lingering diffuse energy above the pre-onset noise bed.
   if(decay&&hz<=9000){
    if(onset){
     peak[k]=local
     hold[k]=Math.min(bandPrev[k],bedBefore[k])
    }else if(ageMs<=35)peak[k]=Math.max(peak[k],local)
    bedBefore[k]=bandPrev[k];bandPrev[k]=local
    const ratio=local/(peak[k]+eps)
    if(ageMs>=45&&ageMs<180&&ratio>.002&&ratio<.48&&local>Math.max(floor,hold[k]*2)&&
       power<anchor*.55&&p[k]<local*5){
     const envelope=Math.min(1,(ageMs-45)/20,(180-ageMs)/30)
     const diffuse=clamp(2*percussive/(harmonic+eps),0,1)
     // Leave stationary sustained tones alone. Require a matching spectrum
     // before increasing the attenuation of a diffuse, delayed copy.
     const steady=harmonic>percussive*3&&harmonic>.45*p[k]
     const confidence=clamp((similarity-.38)/.38,0,1)
     const amount=a2?wet*envelope*(steady?0:Math.sqrt(diffuse))*
       confidence*(.28+.22*Math.min(1,ratio*8)):wet*envelope*diffuse*(.16+.19*Math.min(1,ratio*6))
     mask[k]=-amount;if(amount>0)stats.R08++
     stats.peakTailReduction=Math.max(stats.peakTailReduction,amount)
    }
   }
   if(suppress&&hz>=1500&&hz<=12000&&p[k]>floor&&p[k]>=p[k-1]&&p[k]>p[k+1]){
    // One ERB either side, leave out the peak and its window main lobe.
    const bed=(sum[r]-sum[l-1]-sum[k+1]+sum[k-2])/(r-l-2)
    const excess=10*Math.log10(p[k]/Math.max(floor,bed))
    if(excess>4.5){
     let link=k
     const reach=a2?3:2
     for(let j=Math.max(first,k-reach);j<=Math.min(last,k+reach);j++){
      if(prevTrack[j]>prevTrack[link]&&prev[j]>p[k]*.12&&prev[j]<p[k]*8)link=j
     }
     track[k]=1+prevTrack[link]
     nextDrift[k]=drift[link]*.80+Math.abs(k-link)
     newDir[k]=direction[link]*.8+(k-link)
     const travel=Math.abs(newDir[k])/Math.max(1,nextDrift[k])
     const likely=!a2||(travel>.4&&excess>5.5&&ageMs>18&&prev[link]>.12*p[k])
     if(likely&&!attack&&track[k]>=3&&nextDrift[k]>=.8&&!harmonicFamily(p,k)){
      const confidence=clamp((track[k]-2)/2,.7,1)*clamp(travel+.18,.72,1)
      const cut=a2?wet*confidence*Math.min(6.5,(excess-5)*.72):wet*Math.min(3.8,(excess-4.5)*.28)
      const radius=Math.max(2,Math.round(d*.20))
      for(let j=k-radius;j<=k+radius;j++){
       if(j*step<1500||j*step>12000)continue
       const g=10**(-cut*(1+Math.cos(Math.PI*(j-k)/radius))/40)-1
       mask[j]=Math.min(mask[j],g)
      }
      stats.R07++
      stats.peakCutDb=Math.max(stats.peakCutDb,cut)
     }
    }
   }
   if(air&&hz>=4000){
    const angle=Math.atan2(im[0][k],re[0][k])
    const advance=angle-lastPhase[k]
    phaseFit[k]=Math.cos(advance-phaseStep[k])
    phaseStep[k]=advance;lastPhase[k]=angle
    // Only reinforce existing target partials with consistent phase advance.
    // Never fill missing bins or boost a broad noise floor.
    const linked=!a2||airHistory[k]>.5
    airHistory[k]=Number(tonalAir&&phaseFit[k]>.70&&p[k]>local*1.6&&p[k]>floor)
    if(linked&&tonalAir&&!attack&&hz>=10000&&p[k]>floor&&p[k]>local*3&&p[k]>=p[k-1]&&p[k]>p[k+1]&&
       harmonic>percussive*4&&harmonic>.35*p[k]&&phaseFit[k]>.83&&mask[k]===0){
     for(let m=2;m<=3;m++){
      const j=Math.round(k/m)
      if(j*step<4000||j*step>8000||p[j]<p[k]*2||p[j]>p[k]*3000||phaseFit[j]<.83)continue
      const tone=median3(p[j],prev[j],older[j])
      if(tone<.35*p[j]||tone<4*spectralMedian(p,j))continue
      if(Math.cos(phaseStep[k]-m*phaseStep[j])<.82)continue
      const boost=wet*Math.min(1.8,Math.log10(p[j]/p[k]))
      mask[k]=10**(boost/20)-1;stats.R09++
      stats.peakAirDb=Math.max(stats.peakAirDb,boost)
      break
     }
    }
   }
  }
  if(a2){
   direction.set(newDir);newDir.fill(0)
   const product=extras?.get((start+mid)/hop)
   if(product&&!attack){applyProducts(mask,p,step,product,wet);stats.productFrames++}
  }
  prevTrack.set(track);drift.set(nextDrift)
  let changed=false
  for(let k=extras?.size?1:first;k<=last;k++){
   // No positive gain hangover into a noise-only frame.
   smooth[k]=mask[k]>0||smooth[k]>0?mask[k]:.43*smooth[k]+.57*mask[k]
   if(attack||Math.abs(smooth[k])<1e-5)smooth[k]=0
   if(smooth[k])changed=true
  }
  if(changed)for(let c=0;c<nc;c++){
   const a=re[c],b=im[c],out=delta[c]
   for(let k=0;k<n;k++){
    const g=smooth[Math.min(k,n-k)]
    a[k]*=g;b[k]*=g
   }
   fftInPlace(a,b,true)
   for(let i=Math.max(0,-start);i<Math.min(n,len-start);i++)out[start+i]+=a[i]*w[i]/1.5
  }
  const temp=older;older=prev;prev=p;p=temp
 }
 let applied=false
 for(let c=0;c<nc;c++)for(let i=0;i<len;i++){
  let g=1
  if(lock){
   const t=(i+lock.phase)/lock.block,k=Math.floor(t)
   g=lock.gain[k]+(t-k)*(lock.gain[k+1]-lock.gain[k])
   if(c===0&&g===0)stats.protected++
  }
  const v=channels[c][i]+delta[c][i]*g
  if(!Number.isFinite(v)||Math.abs(v)>1)return {channels,applied:false,stats,reason:'peak-or-invalid'}
  delta[c][i]=v
  if(delta[c][i]!==channels[c][i])applied=true
 }
 return {channels:applied?delta:channels,stats,applied}
}
