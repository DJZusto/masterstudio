// Display-only waveforms. The two products load this same module.
(function(root){
'use strict'
function create({ui,engine,me}){
let analysis=new WeakMap(), waveChannels=new WeakMap()
const ids=new WeakMap()
let id=0,epoch=0
function identity(x){
 if(!x)return 0
 if(!ids.has(x))ids.set(x,++id)
 return ids.get(x)
}
function signature(t){
 const [l,r]=t.frozen&&t.frozenBuffers||t.buffers
 return [epoch,identity(l),identity(r),identity(ui.waveMipmaps.get(t.id)),t.frozen].join('/')
}
function reset(){
 analysis=new WeakMap();waveChannels=new WeakMap();epoch++
}
// Energy of each 5.33 ms region, with filter warm-up. Never change the PCM.
function bands(buf,sr){
 const hit=analysis.get(buf)
 if(hit?.sr===sr)return hit
 const size=Math.max(32,Math.round(sr/187.5)), tiles=new Map()
 function filter(freq,high){
  const w=2*Math.PI*Math.min(.45,freq/sr),c=Math.cos(w),alpha=Math.sin(w)*Math.SQRT1_2
  const b=(1+(high?c:-c))/(2*(1+alpha))
  return [b,(high?-2:2)*b,2*c/(1+alpha),(alpha-1)/(1+alpha)]
 }
 const low=filter(250,false),high=filter(4000,true)
 function tile(k){
  if(tiles.has(k))return tiles.get(k)
  const start=k*size,end=Math.min(start+size,buf.length)
  let l=0,m=0,h=0,x1=0,x2=0,l1=0,l2=0,h1=0,h2=0
  for(let i=Math.max(0,start-size);i<end;i++){
   const x=buf[i],a=low[0]*(x+x2)+low[1]*x1+low[2]*l1+low[3]*l2
   const b=high[0]*(x+x2)+high[1]*x1+high[2]*h1+high[3]*h2
   if(i>=start){
    l+=a*a;h+=b*b
    m+=x*x
   }
   x2=x1;x1=x;l2=l1;l1=a;h2=h1;h1=b
  }
  const value=[l,Math.max(0,m-l-h),h]
  if(tiles.size>=16384)tiles.delete(tiles.keys().next().value)
  tiles.set(k,value);return value
 }
 const result={sr,range(a,b){
  let l=0,m=0,h=0
  for(let k=Math.floor(a/size);k*size<b;k++){
   const t=tile(k),w=Math.min(b,(k+1)*size)-Math.max(a,k*size)
   l+=t[0]*w;m+=t[1]*w;h+=t[2]*w
  }
  return l>m&&l>h?0:h>m?2:1
 }}
 analysis.set(buf,result);return result
}
  const TP_PHASES = (function () {
    const taps = 12;
    const phases = [];
    for (let p = 0; p < 4; p++) {
      const h = new Float64Array(taps);
      const frac = p / 4;
      let sum = 0;
      for (let k = 0; k < taps; k++) {
        const n = k - (taps / 2 - 1) - frac;
        const sinc = Math.abs(n) < 1e-9 ? 1 : Math.sin(Math.PI * n) / (Math.PI * n);
        const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * (k + 0.5)) / taps);
        h[k] = sinc * win;
        sum += h[k];
      }
      for (let k = 0; k < taps; k++) h[k] /= sum;
      phases.push(h);
    }
    return phases;
  })();
// Same normalized 4x FIR and boundary convention as the output meter.
// This readout is local to a clip, before track effects.
function interpolate(r,i,phase){
 if(!phase||i<6||i+6>=r.length)return r.value(i)
 let y=0
 for(let j=0;j<12;j++)y+=TP_PHASES[phase][j]*r.value(i-5+j)
 return y
}
function peak(r,i){
 let p=Math.abs(r.value(i))
 for(let f=1;f<4;f++)p=Math.max(p,Math.abs(interpolate(r,i,f)))
 return p
}
// An attack is a rapid energy rise above the previous 8 ms. Mark the
// first threshold crossing on the stronger channel. Never auto-cut.
function attacks(readers,from,to,sr){
 const hop=Math.max(8,Math.round(sr*.002)),hits=[],out={}
 let last=-Infinity
 const energy=(a,b)=>{
  let max=0
  for(const r of readers)if(r.read(a,b,out))max=Math.max(max,out.rms)
  return max
 }
 for(let i=Math.max(0,(Math.floor(from/hop)-10)*hop);i<to;i+=hop){
  if(i-last<10*hop)continue
  const level=energy(i,i+hop)
  if(level<.003||level<energy(i-hop*4,i)*3.2)continue
  for(let j=i;j<i+hop;j++){
   if(readers.some(r=>Math.abs(r.value(j))>=level*.45)){
    last=j
    if(j>=from&&j<to)hits.push(j)
    break
   }
  }
 }
 return hits
}
function stereo(t){
 const [l,r=l]=t.frozen&&t.frozenBuffers||t.buffers
 const m=ui.waveMipmaps.get(t.id)
 return m&&m.srcRef===l&&m.srcRefR===r?m.isStereo:different(l,r)
}
function different(L,R){
 if(!R||L===R)return false
 if(L.length!==R.length)return true
 for(let i=0;i<L.length;i++)if(L[i]!==R[i])return true
 return false
}
// Reuse the prepared levels whenever the underlying PCM is identical.
function preparedChannel(buf,pyr){
 const levels=[pyr.l0,pyr.l1,pyr.l2,pyr.l3]
 return {at:i=>buf[i],span(i,end,out){
  let lo=Infinity,hi=-Infinity,ss=0
  while(i<end){
   if(i%64||i+64>end){
    const v=buf[i++];if(v<lo)lo=v;if(v>hi)hi=v;ss+=v*v
   }else{
    let l=3,size=4096
    while(i%size||i+size>end){size/=4;l--}
    const a=levels[l],j=i/size
    lo=Math.min(lo,a.min[j]);hi=Math.max(hi,a.max[j]);ss+=a.rms[j]*a.rms[j]*size;i+=size
   }
  }
  out.min=lo;out.max=hi;out.ss=ss
 }}
}
function channel(L,R=L){
 let cache=waveChannels.get(L)
 if(!cache)waveChannels.set(L,cache=new WeakMap())
 if(cache.has(R))return cache.get(R)
 // Exact combined mono, including cancellation. Allocate only visited tiles.
 const at=L===R?i=>L[i]:i=>(L[i]+R[i])*.5
 const tiles=new Map()
 function get(k){
  let tile=tiles.get(k)
  if(tile)return tile
  const begin=k*65536, count=Math.min(L.length-begin,65536)
  const levels=[]
  for(let size=64;size<=4096;size*=4){
   const n=Math.floor(count/size), a=new Float64Array(3*n)
   const prev=levels[levels.length-1]
   for(let i=0;i<n;i++){
    let lo=Infinity,hi=-Infinity,ss=0
    if(!prev){
     const start=begin+i*size
     for(let j=start;j<start+size;j++){
      const v=at(j);lo=Math.min(lo,v);hi=Math.max(hi,v);ss+=v*v
     }
    }else for(let j=i*12;j<i*12+12;j+=3){
     lo=Math.min(lo,prev[j]);hi=Math.max(hi,prev[j+1]);ss+=prev[j+2]
    }
    a[3*i]=lo;a[3*i+1]=hi;a[3*i+2]=ss
   }
   levels.push(a)
  }
  if(tiles.size>=96)tiles.delete(tiles.keys().next().value)
  tiles.set(k,levels);return levels
 }
 function span(i,end,out){
  let lo=Infinity,hi=-Infinity,ss=0
  while(i<end){
   if(i%64||i+64>end){
    const v=at(i++);lo=Math.min(lo,v);hi=Math.max(hi,v);ss+=v*v
   }else{
    let l=3,size=4096
    while(i%size||i+size>end){size/=4;l--}
    const a=get(Math.floor(i/65536))[l],j=(i%65536)/size*3
    lo=Math.min(lo,a[j]);hi=Math.max(hi,a[j+1]);ss+=a[j+2];i+=size
   }
  }
  out.min=lo;out.max=hi;out.ss=ss
 }
 const ch={at,span}
 cache.set(R,ch);return ch
}
function reader(t,c,sr,which,engine){
 const src=t.frozen&&t.frozenBuffers||t.buffers
 const render=root.MS_AUDIO.getClipProcessedPCM(t,c,src[0],src[1]||src[0],sr)
 const [L,R=L]=render||src
 const offset=render?0:Math.floor((c.offset||0)*sr)
 const length=Math.min(Math.floor(c.duration*sr),render?L.length:Infinity)
 const reversed=!render&&c.reversed
 const origin=Math.floor(c.start*sr)
 const mip=ui.waveMipmaps.get(t.id)
 const single=which===1?R:L
 const prepared=mip&&mip.srcRef===L&&mip.srcRefR===R
 const input=which===-1&&(!prepared||mip.isStereo)?channel(L,R):
  prepared?preparedChannel(single,which===1?mip.R:mip.L):channel(single)
 const fi=Math.max(0,Math.floor((c.fadeIn||0)*sr)),fo=Math.max(1,Math.floor((c.fadeOut||0)*sr))
 const polarity=c.invertPhase?-1:1
 const base=window.MS_AUDIO.dbToLin(c.gainDb||0)*polarity
 const auto=!!c.gainPoints?.length
 const fades=(engine.getTrackCrossfades?.(t)||[]).filter(x=>x.inClipId===c.id||x.outClipId===c.id)
 function curve(u){return c.fadeCurve==='lin'?u:Math.sin(u*Math.PI*.5)}
 function index(i){return offset+(reversed?length-1-i:i)}
 function value(i){
  const pos=index(i)
  if(i<0||i>=length||pos<0||pos>=L.length)return 0
  let g=auto?window.MS_AUDIO.dbToLin(engine.evalClipGainDb(c,i/sr))*polarity:base
  if(i<fi)g*=curve(i/fi)
  if(i>length-fo)g*=curve((length-i)/fo)
  if(fades.length){
   const time=c.start+i/sr
   for(const x of fades)if(time>=x.start&&time<=x.end){
    const a=(time-x.start)/Math.max(1e-6,x.dur)*Math.PI*.5
    g*=x.outClipId===c.id?Math.cos(a):Math.sin(a)
   }
  }
  return input.at(pos)*g
 }
 function read(a,b,out){
  a=Math.max(0,a);b=Math.min(length,b)
  if(a>=b)return false
  const start=reversed?index(b-1):index(a),end=start+(b-a)
  const overlap=fades.some(x=>c.start+a/sr<=x.end&&c.start+(b-1)/sr>=x.start)
  if(!auto&&a>=fi&&b-1<=length-fo&&!overlap&&start>=0&&end<=L.length){
   input.span(start,end,out)
   const low=out.min*base,high=out.max*base
   out.min=Math.min(low,high);out.max=Math.max(low,high);out.ss*=base*base
  }else{
   let lo=Infinity,hi=-Infinity,ss=0
   for(let i=a;i<b;i++){const v=value(i);lo=Math.min(lo,v);hi=Math.max(hi,v);ss+=v*v}
   out.min=lo;out.max=hi;out.ss=ss
  }
  out.rms=Math.sqrt(out.ss/(b-a));out.count=b-a
  return true
 }
 return {origin,length,index,value,read,L,R}
}
// A time boundary belongs to the following column. Suppress binary round-off at integers.
function edge(x){const n=Math.round(x);return Math.abs(x-n)<1e-7?n:Math.ceil(x)}
function lightenHex(hex,k){
 const m=/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex||'')
 if(!m)return hex||'#94a3b8'
 const r=Math.round(parseInt(m[1],16)+(255-parseInt(m[1],16))*k)
 const g=Math.round(parseInt(m[2],16)+(255-parseInt(m[2],16))*k)
 const b=Math.round(parseInt(m[3],16)+(255-parseInt(m[3],16))*k)
 return `rgb(${r},${g},${b})`
}
function drawPrecise(ctx,t,c,cx,cy,cw,ch,start,pps,scope){
 const sr=engine.sampleRate, density=ctx.getTransform().a||1, step=1/density
 const width=ctx.canvas.width/density,spp=sr/pps/density,amp=me.waveAmp
 if(ch<6)return
 const dual=scope||(me.waveView!=='mono'&&stereo(t))
 const spectral=!scope&&me.waveView==='spectral', count=dual?2:1
 const wStyle=scope?'scope':(spectral?'spectral':(me.waveStyle||'dark'))
 const tint=['#ff995b',t.color,'#66dbe9']
 const vividColor=wStyle==='dark'?lightenHex(t.color,.22):t.color
 const brightColor=wStyle==='dark'?lightenHex(t.color,.52):t.color
 ctx.save()
 ctx.beginPath();ctx.rect(0,cy,width,ch);ctx.clip()
 ctx.globalAlpha=t.mute ? .24 : 1
 for(let lane=0;lane<count;lane++){
  const r=reader(t,c,sr,dual?lane:-1,engine)
  const anchor=start*sr-r.origin
  const x0=-anchor/spp*step,x1=(r.length-anchor)/spp*step
  const h=ch/count,top=cy+lane*h,mid=top+h/2,half=(scope?.45:.49)*h
  const inkMode=wStyle==='ink', whiteMode=wStyle==='white', darkMode=wStyle==='dark'
  const shape=v=>{
   const u=Math.max(-1,Math.min(1,v*amp))
   if(scope)return u
   const a=Math.abs(u)
   if(a<0.002)return 0
   // Semi-log studio dB curve (-48 dBFS floor blended with root): tall vertical fill + audible tail detail
   const dbNorm=Math.max(0,(20*Math.log10(a)+48)/48)
   const s=Math.min(1,dbNorm*.58+Math.pow(a,.55)*.44)
   return u<0?-s:s
  }
  const y=v=>mid-shape(v)*half
  const first=Math.max(0,Math.floor(x0*density)),last=Math.min(ctx.canvas.width,Math.ceil(x1*density))
  const color=scope?(lane?'#81c7ff':'#6ee2ce'):(inkMode?'#121720':whiteMode?'#ffffff':vividColor)
  if(last<=first)continue
  ctx.save();ctx.beginPath();ctx.rect(0,top,width,h);ctx.clip()
  if(!scope&&lane===1){
   ctx.fillStyle=darkMode?'rgba(255,255,255,0.10)':whiteMode?'rgba(0,0,0,0.22)':'rgba(0,0,0,0.20)'
   ctx.fillRect(first*step,top,(last-first)*step,1)
  }
  ctx.fillStyle=inkMode?'rgba(0,0,0,0.26)':whiteMode?'rgba(255,255,255,0.24)':darkMode?'rgba(255,255,255,0.16)':'#ecf4ff24'
  ctx.fillRect(first*step,Math.round(mid*density)*step,(last-first)*step,step)
  if(h>=36){
   ctx.fillStyle=inkMode?'rgba(0,0,0,0.08)':whiteMode?'rgba(255,255,255,0.11)':darkMode?'rgba(255,255,255,0.06)':'#ecf4ff16'
   for(const v of (scope?[-.5011872336272722,.5011872336272722]:[-.5,.5,-.125,.125]))if(Math.abs(v*amp)<1)
    ctx.fillRect(first*step,Math.round(y(v)*density)*step,(last-first)*step,step)
  }
  const caps=new Path2D()
  const cap=(x,peak)=>{if(peak>=1)caps.rect(x,top+step,Math.max(2,step),2)}
  if(spp<=1){
   const a=Math.max(0,Math.floor(anchor)-1),b=Math.min(r.length,Math.ceil(anchor+ctx.canvas.width*spp)+1)
   const line=new Path2D(),area=new Path2D(),dots=new Path2D(),zc=new Path2D()
   let prev=0,lastX=0
   for(let i=a;i<b;i++){
    const v=r.value(i),x=(i-anchor)/spp*step,py=y(v)
    if(i===a){line.moveTo(x,py);area.moveTo(x,mid)}
    else{
     if(scope&&pps/sr>=4&&i-1>=6&&i+5<r.length){
      for(let ph=1;ph<4;ph++){
       const vq=interpolate(r,i-1,ph),xx=lastX+(x-lastX)*ph/4
       line.lineTo(xx,y(vq));area.lineTo(xx,y(vq));cap(xx,Math.abs(vq))
      }
     }
     line.lineTo(x,py)
     if(scope&&((prev<0&&v>=0)||(prev>0&&v<=0))){
      const xx=lastX+(x-lastX)*prev/(prev-v)
      zc.rect(xx-.6,mid-3,1.2,6)
     }
    }
    area.lineTo(x,py);prev=v;lastX=x;cap(x,Math.abs(v))
    if(pps/sr>=4||r.length===1){
     const rad=Math.min(2.65,pps/sr*.3+.55)
     dots.moveTo(x+rad,py);dots.arc(x,py,rad,0,2*Math.PI)
    }
   }
   area.lineTo(lastX,mid);area.closePath()
   ctx.fillStyle=color+'20';ctx.fill(area);ctx.lineWidth=1.4;ctx.lineJoin='round'
   ctx.strokeStyle=color;ctx.stroke(line);ctx.fillStyle='#ffae62';ctx.fill(zc)
   ctx.lineWidth=1;ctx.strokeStyle='#0d1620';ctx.fillStyle='#f2fbff';ctx.fill(dots);ctx.stroke(dots)
  }else{
   const spec=spectral?bands(lane?r.R:r.L,sr):null
   const peaks=[new Path2D(),new Path2D(),new Path2D()],core=new Path2D()
   const envTop=scope?null:new Path2D(),envBot=scope?null:new Path2D()
   // Full native physical-pixel (2x Retina) horizontal sampling for crisp micro-transient detail!
   const v={}
   let hasEnv=false
   for(let k=first;k<last;k++){
    const a=edge(anchor+k*spp),b=edge(anchor+(k+1)*spp)
    if(!r.read(a,b,v))continue
    const x=k*step,hi=y(v.max),lo=y(v.min)
    if(v.min===0&&v.max===0){hasEnv=false;continue}
    const left=r.index(Math.max(0,a)),right=r.index(Math.min(b,r.length)-1)
    const band=spec?spec.range(Math.max(0,Math.min(left,right)),Math.max(left,right)+1):1
    const peak=peaks[band]
    const yTop=Math.floor(hi*density)*step
    const yBot=Math.ceil(lo*density)*step
    const barH=Math.max(step,yBot-yTop)
    peak.rect(x,yTop,step,barH)
    if(envTop){
     const cxp=x+step*.5
     if(!hasEnv){envTop.moveTo(cxp,yTop);envBot.moveTo(cxp,yTop+barH);hasEnv=true}
     else{envTop.lineTo(cxp,yTop);envBot.lineTo(cxp,yTop+barH)}
    }
    const rt=Math.max(hi,y(v.rms)),rb=Math.min(lo,y(-v.rms))
    if(v.count>=4&&rb-rt>=step)core.rect(x,rt,step,rb-rt)
    cap(x,Math.max(Math.abs(v.min),Math.abs(v.max)))
   }
   for(let i=0;i<3;i++){
    ctx.fillStyle=spectral?tint[i]:color
    ctx.globalAlpha=(t.mute?.24:1)*(scope?1:inkMode?.62:whiteMode?.62:darkMode?.72:.88)
    ctx.fill(peaks[i])
   }
   ctx.globalAlpha=t.mute?.24:1
   if(scope){
    ctx.fillStyle='#10202b73';ctx.fill(core)
   }else if(inkMode){
    ctx.fillStyle='rgba(7,10,15,0.88)';ctx.fill(core)
    ctx.lineWidth=.85;ctx.lineJoin='round';ctx.strokeStyle='rgba(6,9,14,0.92)'
    ctx.stroke(envTop);ctx.stroke(envBot)
   }else if(whiteMode){
    ctx.fillStyle='rgba(255,255,255,0.95)';ctx.fill(core)
    ctx.lineWidth=.8;ctx.lineJoin='round';ctx.strokeStyle='rgba(255,255,255,0.92)'
    ctx.stroke(envTop);ctx.stroke(envBot)
   }else if(darkMode){
    ctx.globalAlpha=(t.mute?.24:1)*.96
    ctx.fillStyle=brightColor;ctx.fill(core)
    ctx.globalAlpha=t.mute?.24:1
    ctx.lineWidth=.85;ctx.lineJoin='round';ctx.strokeStyle=brightColor
    ctx.stroke(envTop);ctx.stroke(envBot)
   }else{
    ctx.fillStyle='rgba(255,255,255,0.24)';ctx.fill(core)
    ctx.lineWidth=1.0;ctx.lineJoin='round';ctx.strokeStyle='rgba(255,255,255,0.34)'
    ctx.stroke(envTop);ctx.stroke(envBot)
   }
  }
  ctx.fillStyle='#ff4c52';ctx.fill(caps)
  if(dual&&!scope&&cw>70){ctx.fillStyle=inkMode?'rgba(10,14,20,0.68)':whiteMode?'rgba(255,255,255,0.78)':'rgba(255,255,255,0.58)';ctx.font='bold 8px monospace';ctx.fillText(lane?'R':'L',Math.max(cx+3,3),top+9)}
  if(scope&&!lane&&spp<=sr*.002){
   const right=reader(t,c,sr,1,engine)
   const from=Math.max(0,Math.floor(anchor)),to=Math.min(r.length,Math.ceil(anchor+ctx.canvas.width*spp))
   ctx.fillStyle='#ffac58'
   for(const i of attacks([r,right],from,to,sr)){
    const x=(i-anchor)/spp*step
    ctx.beginPath();ctx.moveTo(x-3,top);ctx.lineTo(x+3,top);ctx.lineTo(x,top+5);ctx.fill()
   }
  }
  ctx.restore()
 }
 ctx.restore()
}

// Read the device clock once per frame. The transport remains the authority
// during seeks, startup, pause, and on hosts without a current timestamp.
function cursor(e=engine,now=performance.now()){
 const current=e.getCurrentTime(),ctx=e.ctx
 if(!e.playing||e.pendingPlay||ctx?.state!=='running'||!ctx.getOutputTimestamp)return current
 const stamp=ctx.getOutputTimestamp()
 const age=(now-stamp.performanceTime)*.001
 if(!(stamp.contextTime>0&&age>=-.005&&age<.15))return current
 const at=stamp.contextTime+age
 if(!(ctx.currentTime-at>=0&&ctx.currentTime-at<.5))return current
 const pos=e.playOffsetSec+Math.max(0,at-e.playStartCtxTime)
 if(!Number.isFinite(pos))return current
 return e.loop&&e.duration>0?pos%e.duration:Math.min(e.duration,pos)
}
const mini=document.createElement('canvas')
let miniKey=''
function overview(ctx,t,dur,w,h,dpr,key){
 if(!t)return
 const next=[key,ctx.canvas.width,ctx.canvas.height,dur].join('|')
 if(next!==miniKey){
  mini.width=ctx.canvas.width;mini.height=ctx.canvas.height
  const m=mini.getContext('2d');m.scale(dpr,dpr)
  m.fillStyle='rgba(125,211,252,0.62)'
  for(const c of t.clips){
   const sr=engine.sampleRate,spp=sr*dur/mini.width
   const l=reader(t,c,sr,0,engine),r=reader(t,c,sr,1,engine),v={}
   const end=Math.min(mini.width,Math.ceil((l.origin+l.length)/spp))
   for(let x=Math.max(0,Math.floor(l.origin/spp));x<end;x++){
    const a=edge(x*spp-l.origin),b=edge((x+1)*spp-l.origin)
    if(!l.read(a,b,v))continue
    let p=Math.max(-v.min,v.max)
    if(r.read(a,b,v))p=Math.max(p,-v.min,v.max)
    if(p){const bh=Math.max(1.5,Math.pow(Math.min(1,p*me.waveAmp),.68)*(h-2));m.fillRect(x/dpr,(h-bh)/2,Math.max(1,1/dpr),bh)}
   }
  }
  miniKey=next
 }
 ctx.drawImage(mini,0,0,w,h)
}
return {channel,reader,edge,stereo,bands,interpolate,peak,attacks,drawPrecise,cursor,signature,overview,reset}
}
root.MS_WAVE={create}
})(globalThis)

window.MS_WAVE.bindEditor=function({engine,me,wave,setScope}){
const $=id=>document.getElementById(id)
const scopeCanvas=$('microWaveCanvas')
let pointerX=null
scopeCanvas.addEventListener('pointerdown',e=>{pointerX=e.clientX})
scopeCanvas.addEventListener('pointercancel',()=>{pointerX=null})
function preciseX(e){
 const px=pointerX!==null&&Math.abs(pointerX-e.clientX)<=1?pointerX:e.clientX
 pointerX=null
 return px
}
const info=document.createElement('output')
info.style.cssText='display:none;position:fixed;pointer-events:none;z-index:99999;color:#eef0f1;background:#0b1016f7;border:1px solid #63727d;border-radius:4px;font:600 11px/1.7 ui-monospace,monospace;padding:6px 10px;white-space:pre;box-shadow:0 4px 14px #0008'
document.body.appendChild(info)
scopeCanvas.addEventListener('pointermove',e=>{
 info.style.display='none'
 const sr=engine.sampleRate
 if(me.microPxPerSec<sr)return
 const t=engine.getTrack(engine.selectedTrackId)
 if(!t)return
 const rect=scopeCanvas.getBoundingClientRect(),x=(e.clientX-rect.left)*scopeCanvas.clientWidth/rect.width
 const n=Math.round((me.microScrollSec+x/me.microPxPerSec)*sr)
 const list=t.clips.filter(c=>n>=Math.floor(c.start*sr)&&n<Math.floor(c.start*sr)+Math.floor(c.duration*sr))
 if(!list.length)return
 let text='Clip · 4× TP · #'+n+'    '+(1000*n/sr).toFixed(4)+' ms'
 for(let c of list){
  for(let l=0;l<2;l++){
   const r=wave.reader(t,c,sr,l,engine),v=r.value(n-r.origin)
   text+='\n'+(l?'R':'L')+'   '+(v>=0?'+':'')+v.toFixed(6)+'   '+(v?(20*Math.log10(Math.abs(v))).toFixed(2):'−∞')+' dBFS'
   const tp=wave.peak(r,n-r.origin)
   text+='   '+(tp?(20*Math.log10(tp)).toFixed(2):'−∞')+' dBTP'
  }
 }
 info.textContent=text
 info.style.display='block'
 info.style.left=Math.max(0,Math.min(innerWidth-info.offsetWidth-5,e.clientX+15))+'px'
 info.style.top=Math.max(0,e.clientY-info.offsetHeight-15)+'px'
})
for(let ev of ['pointerleave','pointerdown','wheel'])scopeCanvas.addEventListener(ev,()=>info.style.display='none')

scopeCanvas.title='▲ Attack · ZC · ← / → 1 sample · 4× TP'
scopeCanvas.tabIndex=0
scopeCanvas.setAttribute('aria-label','L / R · PCM · ← −1 / → +1')
document.addEventListener('keydown',e=>{
 if(e.target!==scopeCanvas||engine.playing||e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowRight'].includes(e.key))return
 e.preventDefault();e.stopImmediatePropagation()
 const sr=engine.sampleRate,n=Math.round(engine.getCurrentTime()*sr)+(e.key==='ArrowLeft'?-1:1)
 engine.seek(Math.max(0,n)/sr)
 const x=(engine.getCurrentTime()-me.microScrollSec)*me.microPxPerSec
 if(x<10||x>scopeCanvas.clientWidth-10)setScope(me.microPxPerSec)
 info.style.display='none'
},true)

return preciseX
}
