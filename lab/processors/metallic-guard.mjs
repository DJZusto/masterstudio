// Narrow AM sideband reduction. A bright spectrum alone is never a trigger.
// Analyze the unmodified input, subtract only persistent, phase-coherent pairs,
// then measure those same bins on the actual output. No makeup gain.
import { fftInPlace, makeHann, clamp } from '../core/dsp-math.mjs';

const db = power => 10 * Math.log10(Math.max(power, 1e-24));
const peak = (p, k) => p[k] > p[k - 1] && p[k] >= p[k + 1];
function center(p, k) {
  const a = db(p[k - 1]), b = db(p[k]), c = db(p[k + 1]);
  return k + 0.5 * (a - c) / (a + c - 2*b || 1);
}
function energy(p, k) {
  return p[k-1] + p[k] + p[k+1];
}

// The phase at the window centre removes the alternating sign of the Hann bins.
// FM/vibrato has opposite sideband polarity. Uneven or crowded pairs are ambiguous.
function pair(re, im, p, k, lo, hi) {
  const left = energy(p, lo), right = energy(p, hi), carrier = energy(p, k);
  if (Math.min(left,right) < 0.56*Math.max(left,right) ||
      left+right < 0.033*carrier || left+right > 0.72*carrier) return false;
  const a = re[lo]*re[hi] - im[lo]*im[hi], b = re[lo]*im[hi] + im[lo]*re[hi];
  const c = re[k]*re[k] - im[k]*im[k], d = 2*re[k]*im[k];
  const phase = ((lo+hi)%2 ? -1 : 1)*(a*c+b*d)/(Math.sqrt(p[lo]*p[hi])*p[k]);
  if (phase < 0.93) return false;
  return Math.abs(center(p,lo)+center(p,hi)-2*center(p,k)) < 0.22;
}

function candidates(re, im, p, bin, n, protect) {
  const low = Math.floor(18/bin), high = Math.ceil(68/bin);
  const last = Math.min(p.length-2*high-5, Math.floor(14000/bin));
  const minPower = (n * 0.00035)**2;
  const shared = new Uint8Array(high+3);
  const targets = [];
  for (let k=Math.ceil(150/bin); k<=last; k++) {
    if (p[k] < minPower || !peak(p,k)) continue;
    const mid = k*bin < 3000;
    for (let gap=low; gap<=high; gap++) {
      const lo=k-gap;
      if (!peak(p,lo) || p[lo]<p[k]*0.006) continue;
      for (let hi=k+gap-1; hi<=k+gap+1; hi++) {
        if (!peak(p,hi) || !pair(re,im,p,k,lo,hi)) continue;
        if (mid) {
          // A synchronous modulation of the musical body suggests deliberate tremolo.
          shared.fill(1, gap-1, gap+2);
          continue;
        }
        if (shared[gap] || Math.min(gap,hi-k)<5) continue;
        // The next teeth of an equally spaced harmonic series are a veto.
        const spacing=(center(p,hi)-center(p,lo))/2;
        if (spacing*bin < 18 || spacing*bin > 68) continue;
        const outer=Math.round(2*spacing);
        if (energy(p,k-outer)+energy(p,k+outer)>(protect?.harmonics ? 0.06 : 0.12)*Math.min(p[lo],p[hi])) continue;
        const inner=Math.round(spacing/2);
        if (inner>=5 && energy(p,k-inner)+energy(p,k+inner)>(protect?.harmonics ? 0.12 : 0.25)*Math.min(p[lo],p[hi])) continue;
        // Require well resolved sidebands above the local noise floor.
        const floor=p[lo-3]+p[lo+3]+p[hi-3]+p[hi+3];
        if (floor>(protect?.breath ? 0.16 : 0.4)*Math.min(p[lo],p[hi])) continue;
        targets.push({k,lo,hi});
        if (targets.length>12) return [];
      }
    }
  }
  return targets;
}

function matches(a, b) {
  return Math.abs(a.k-b.k)<=1 && Math.abs(a.lo-b.lo)<=1 && Math.abs(a.hi-b.hi)<=1;
}

// Protect stereo attacks together. Hold the dry signal across the leading edge,
// and crossfade for 5 ms on either side, including pre-attack protection.
function attackMask(channels,sr,extra){
  const step=Math.max(1,Math.round(sr*0.001)), count=Math.ceil(channels[0].length/step);
  const mask=new Float32Array(count+1).fill(1);
  for(const x of channels){
    let avg=0, high=0, prevHigh=0;
    for(let j=0;j<count;j++){
      let e=0,h=0;
      const stop=Math.min(x.length,(j+1)*step);
      for(let i=j*step;i<stop;i++){
        const d=i?x[i]-x[i-1]:0;
        e+=x[i]*x[i];h+=d*d;
      }
      if (j>10 && (e>avg*5.5+1e-6 || h>high*7+1e-6 || (h>high*3+1e-6 && h>prevHigh*3 && e>avg*2))){
        const end=extra ? 40 : 22;
        for(let t=-9;t<=end+5;t++){
          const g=clamp(Math.max(-4-t,t-end)/5,0,1);
          if(j+t>=0 && j+t<count)mask[j+t]=Math.min(mask[j+t],g);
        }
      }
      prevHigh=h;
      avg+=0.045*(e-avg);high+=0.045*(h-high);
    }
  }
  return {step,mask};
}

export function reduceMetallicAM(channels,sr,strength=0.5,protect=null){
  const length=channels[0].length, n=2**Math.round(Math.log2(sr*0.34)), hop=n/4;
  const stats={frames:0,pairs:0,channels:[],method:'paired-am'};
  const events=protect ? [] : null;
  const dry=reason=>({channels,applied:false,stats:{...stats,reason}});
  if(!Number.isFinite(strength)||strength<=0||sr<32000||length<n+2*hop)return dry('insufficient');
  const win=makeHann(n), re=new Float64Array(n), im=new Float64Array(n);
  const p=new Float64Array(n/2), weights=new Float64Array(n/2);
  const bin=sr/n, amount=clamp(strength,0,0.55);
  const out=channels.slice();
  let guard=null;
  function spectrum(x,start){
    im.fill(0);
    for(let i=0;i<n;i++)re[i]=x[start+i]*win[i];
    fftInPlace(re,im);
    for(let k=0;k<p.length;k++)p[k]=re[k]*re[k]+im[k]*im[k];
  }
  for(let ch=0;ch<channels.length;ch++){
    const x=channels[ch], frames=[];
    for(let start=0;start+n<=length;start+=hop){
      spectrum(x,start);
      frames.push(candidates(re,im,p,bin,n,protect));
    }
    const active=[];
    for(let j=1;j+1<frames.length;j++){
      const hits=frames[j].filter(t=>frames[j-1].some(a=>matches(a,t))&&frames[j+1].some(a=>matches(a,t)));
      if(hits.length)active.push({start:j*hop,hits});
    }
    if(!active.length)continue;
    guard ||= attackMask(channels,sr,protect?.drums);
    const {step,mask}=guard;
    const y=x.slice();
    let before=0,after=0,carrier=0,kept=0;
    for(const {start,hits} of active){
      spectrum(x,start);weights.fill(0);
      for(const {lo,k,hi} of hits){
        before+=energy(p,lo)+energy(p,hi);carrier+=energy(p,k);
        for(let i=-2;i<=2;i++){
          const weight=Math.abs(i)===2?0.5:1;
          weights[lo+i]=Math.max(weights[lo+i],weight);
          weights[hi+i]=Math.max(weights[hi+i],weight);
        }
      }
      for(const {k} of hits)weights.fill(0,k-2,k+3);
      re[0]=im[0]=re[n/2]=im[n/2]=0;
      for(let k=1;k<n/2;k++){
        re[k]*=weights[k];im[k]*=weights[k];
        re[n-k]=re[k];im[n-k]=-im[k];
      }
      fftInPlace(re,im,true);
      // The middle half of each frame overlaps its neighbour by one hop.
      for(let i=hop;i<3*hop;i++){
        const at=start+i,f=at/step,j=Math.floor(f);
        const g=mask[j]+(f-j)*(mask[j+1]-mask[j]);
        const w=win[(2*(i-hop))]*g*amount/win[i];
        if(w)y[at]-=re[i]*w;
      }
      if(events)events.push({start:start+hop,end:start+3*hop,hz:Math.round(hits[0].k*bin)});
      stats.frames++;stats.pairs+=hits.length;
    }
    let maxIn=0,maxOut=0;
    for(let i=0;i<length;i++){
      maxIn=Math.max(maxIn,Math.abs(x[i]));maxOut=Math.max(maxOut,Math.abs(y[i]));
    }
    if(!Number.isFinite(maxOut)||maxOut>Math.min(1,maxIn*1.03))return dry('peak');
    for(const {start,hits} of active){
      spectrum(y,start);
      for(const {lo,k,hi} of hits){
        after+=energy(p,lo)+energy(p,hi);kept+=energy(p,k);
      }
    }
    const carrierDb=db(kept/carrier),sideDb=db(after/before);
    stats.channels.push({ch, carrierDb, sideDb, depthDb:sideDb-carrierDb,
      beforeDb:db(before/carrier), afterDb:db(after/kept)});
    if(Math.abs(carrierDb)>0.3 || sideDb-carrierDb > -0.6)return dry('preserve');
    out[ch]=y;
  }
  if(!stats.frames)return dry('no-lock');
  // Report the union of actual synthesis windows after both stereo channels pass.
  if(events){
    const regions=stats.regions=[];
    for(const e of events.sort((a,b)=>a.start-b.start)){
      const last=regions[regions.length-1];
      if(last && e.start<=last.end)last.end=Math.max(last.end,e.end);
      else regions.push(e);
    }
  }
  stats.dynamicTimeGated = true; // Synthesis only runs inside the persistent frame mask.
  return {channels:out,applied:true,effectiveStrength:amount,stats};
}
