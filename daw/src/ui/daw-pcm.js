// Source sample inspector. Files are never added to the project.
(function(){
'use strict'
const qa=window.MS_DAW_QA
if(!qa?.wave)return
const {engine,wave}=qa,$=id=>document.getElementById('pcm-'+id)
document.body.insertAdjacentHTML('beforeend',`<dialog id="pcm-precision" aria-label="PCM">
 <header><strong>MASTER STUDIO <b>${document.currentScript.dataset.product==='pro'?'PRO':'DAW'}</b></strong><span>PCM</span><select id="pcm-source" aria-label="Track"></select><button id="pcm-choose">내 음원 열기</button><input hidden id="pcm-local" type="file" accept="audio/*,.wav,.aiff,.flac,.m4a"><button id="pcm-closeScope" aria-label="Close">✕</button></header>
 <main>
 <div class="wave-tools"><div><button id="pcm-stereo">L / R</button><button id="pcm-mono">MONO</button></div><div><button id="pcm-power">RMS</button><button id="pcm-vertical">×1</button></div>
 <div><button id="pcm-fit">전체</button><button id="pcm-out">−</button><button id="pcm-in">＋</button><button id="pcm-dots">샘플</button></div><output id="pcm-scale"></output></div>
 <div class="wave-over"><canvas id="pcm-summary" aria-label="Overview"></canvas></div>
 <div id="pcm-scopeBox"><canvas id="pcm-display" tabindex="0" aria-label="PCM waveform"></canvas></div>
 <div class="wave-values"><div><small>POSITION</small><output id="pcm-pos"></output></div><div><small>TIME</small><output id="pcm-time"></output></div><div><small id="pcm-lc">L</small><output id="pcm-left"></output></div><div id="pcm-rightGroup"><small>R</small><output id="pcm-right"></output></div>
 <div><small>4× TP · dBTP</small><output id="pcm-tp"></output></div><div class="jump"><button id="pcm-prev">‹ ZC</button><button id="pcm-next">ZC ›</button></div></div>
 <footer><span id="pcm-hint"></span><output id="pcm-rate"></output></footer>
 </main>
</dialog>
`)
function crossing(data,from,direction){
  for(let i=from+direction;i>=0&&i<data.count;i+=direction){
    const y=data.read(i),z=data.read(i-direction)
    if(y===0&&z!==0)return i
    if(y*z<0){
      const nearest=Math.abs(z)<=Math.abs(y)?i-direction:i
      if(nearest!==from)return nearest
    }
  }
  return from
}
function plot(ctx,data,x0,y0,width,h,first,step,opt={}){
  if(!data.count||width<=0||h<1)return
  const gain=opt.zoom||1,center=y0+h*.5,half=h*.46,ink=opt.ink||'#a5eddf',ratio=opt.ratio||1
  const y=v=>center-Math.min(1,Math.max(-1,v*gain))*half
  const zero=Math.floor(center)
  ctx.save()
  ctx.beginPath();ctx.rect(x0,y0,width,h);ctx.clip()
  ctx.fillStyle='#e4eff13d';ctx.fillRect(x0,zero,width,1)
  if(h>=64*ratio){
    ctx.fillStyle='#ddede819'
    for(const a of [1,.5011872336272722,-.5011872336272722,-1])ctx.fillRect(x0,Math.floor(center-half*a),width,1)
  }
  if(step<=1){
    const begin=Math.max(0,Math.floor(first)-1),end=Math.min(data.count,Math.ceil(first+width*step)+1)
    const dots=1/step>=4*ratio
    ctx.beginPath()
    for(let i=begin;i<end;i++){
      const x=x0+(i-first)/step,v=data.read(i)
      if(i===begin)ctx.moveTo(x,y(v));else {
        if(dots&&i>=7&&i+5<data.count)for(let ph=1;ph<4;ph++){
          const q=wave.interpolate(data,i-1,ph)
          ctx.lineTo(x-(1-ph/4)/step,y(q))
          if(Math.abs(q)>=1){ctx.fillStyle='#ff5141';ctx.fillRect(x-(1-ph/4)/step,q>0?y0:y0+h-3*ratio,ratio,3*ratio)}
        }
        ctx.lineTo(x,y(v))
      }
    }
    ctx.lineWidth=Math.max(1,1.3*ratio);ctx.strokeStyle=ink;ctx.stroke()
    for(let i=begin;i<end;i++){
      const x=x0+(i-first)/step,v=data.read(i)
      if(dots){
        ctx.fillStyle=Math.abs(v)>=1?'#ff5141':ink
        ctx.beginPath();ctx.arc(x,y(v),2.35*ratio,0,Math.PI*2);ctx.fill()
        if(i>0){
          const p=data.read(i-1)
          if(p*v<0||(v===0&&p!==0)){
            const cross=x-(v/(v-p))/step
            ctx.fillStyle='#ffc477';ctx.fillRect(cross-.5*ratio,center-4*ratio,ratio,8*ratio)
          }
        }
      }
      if(Math.abs(v)>=1){ctx.fillStyle='#ff5141';ctx.fillRect(x,v>0?y0:y0+h-3*ratio,ratio,3*ratio)}
    }
  }else{
    const peaks=new Path2D(),power=new Path2D(),red=new Path2D()
    columns(data,first,step,width,(x,a,b,v)=>{
      if(v.lo===0&&v.hi===0)return
      const top=Math.floor(y(v.hi)),bottom=Math.ceil(y(v.lo))
      peaks.rect(x0+x,top,1,Math.max(1,bottom-top))
      const yt=Math.max(top,y(v.rms)),yb=Math.min(bottom,y(-v.rms))
      if(opt.rms!==false&&b-a>=8&&yb-yt>=1)power.rect(x0+x,yt,1,yb-yt)
      if(v.hi>=1)red.rect(x0+x,y0,1,Math.max(2,2*ratio))
      if(v.lo<=-1)red.rect(x0+x,y0+h-Math.max(2,2*ratio),1,Math.max(2,2*ratio))
    })
    ctx.fillStyle=ink;ctx.fill(peaks)
    ctx.fillStyle='#11212670';ctx.fill(power)
    ctx.fillStyle='#ff5141';ctx.fill(red)
  }
  ctx.restore()
}
// Little-endian linear PCM and 32-bit float RIFF. Rates and frame counts are preserved.
function readWave(buffer){
  const v=new DataView(buffer)
  if(v.byteLength<12||v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645)return null
  const end=v.getUint32(4,true)+8
  if(end>v.byteLength)throw RangeError('RIFF length')
  let format=0,channels,alignment,sr,bits,payload=0,size=0
  for(let at=12;at+8<=end;){
    const tag=v.getUint32(at),n=v.getUint32(at+4,true)
    at+=8
    if(at+n>end)throw RangeError('RIFF chunk')
    if(tag===0x666d7420&&n>=16){
      format=v.getUint16(at,true)
      channels=v.getUint16(at+2,true)
      sr=v.getUint32(at+4,true)
      alignment=v.getUint16(at+12,true)
      bits=v.getUint16(at+14,true)
      if(format===65534&&n>=40)format=v.getUint32(at+24,true)
    }
    if(tag===0x64617461){
      if(payload)throw RangeError('multiple chunks')
      payload=at;size=n
    }
    at+=n+n%2
  }
  if(format!==1&&format!==3)return null
  const bytes=bits/8
  if(!size||!sr||![1,2].includes(channels)||!([16,24,32].includes(bits))||
     (format===3&&bits!==32)||alignment!==bytes*channels||size%alignment)throw RangeError('WAVE layout')
  const frames=size/alignment
  const a=new Float32Array(frames),b=channels===1?a:new Float32Array(frames)
  function sample(i){
    if(format===3)return v.getFloat32(i,true)
    if(bits===16)return v.getInt16(i,true)/32768
    if(bits===24)return (v.getUint16(i,true)+v.getInt8(i+2)*65536)/8388608
    return v.getInt32(i,true)/2147483648
  }
  for(let i=0;i<frames;i++){
    const offset=payload+alignment*i
    a[i]=sample(offset);if(channels===2)b[i]=sample(offset+bytes)
    if(!Number.isFinite(a[i])||!Number.isFinite(b[i]))throw RangeError('invalid sample')
  }
  return {buffers:[a,b],rate:sr,raw:true}
}

function columns(data,first,step,width,fn){
 const out={}
 for(let x=0;x<width;x++){
  const a=Math.max(0,wave.edge(first+x*step)),b=Math.min(data.count,wave.edge(first+(x+1)*step))
  if(a>=b)continue
  data.span(a,b,out)
  out.lo=out.min;out.hi=out.max;out.rms=Math.sqrt(out.ss/(b-a))
  fn(x,a,b,out)
 }
}
const W={crossing,plot,get(l,r=l){
 const a=wave.channel(l,r)
 return {count:l.length,length:l.length,span:a.span,read:a.at,value:a.at}
}}
 const dlg=$('precision'),list=$('source'),display=$('display'),overview=$('summary')
 let sr,N,L,R,channels,pos,first,length,raw=false,mono=false,rms=true,zoom=1,file=null,serial=0
 const ko=()=>document.body.dataset.lang!=='en',say=(k,e)=>ko()?k:e
 const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
 const select=(id,on)=>$(id).setAttribute('aria-pressed',on)
 const fmt=i=>i.toLocaleString('en-US')
 const clock=i=>{const sec=i/sr;return Math.floor(sec/60)+':'+(sec%60).toFixed(6).padStart(9,'0')}
 function setLength(n,center=pos,p=.5){
   length=clamp(n,Math.min(N,Math.max(4,(display.clientWidth-58)/18)),N)
   first=clamp(center-p*length,0,N-length);draw()
 }
 function setup(canvas){
   const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(window.devicePixelRatio||1,3)
   const pixelW=Math.round(w*r),pixelH=Math.round(h*r)
   if(canvas.width!==pixelW||canvas.height!==pixelH){canvas.width=pixelW;canvas.height=pixelH}
   const ctx=canvas.getContext('2d')
   ctx.clearRect(0,0,pixelW,pixelH)
   return [ctx,pixelW,pixelH,r]
 }
 let summaryKey='',summaryCanvas=document.createElement('canvas')
 function mini(){
   const [ctx,w,h,r]=setup(overview)
   const key=[w,h,serial].join('/')
   if(key!==summaryKey){
     summaryKey=key;summaryCanvas.width=w;summaryCanvas.height=h
     const g=summaryCanvas.getContext('2d')
     for(let k=0;k<2;k++)W.plot(g,k?R:L,0,k*h/2,w,h/2,0,N/w,{ratio:r,ink:k?'#7ca3ba':'#7ab9ac'})
   }
   ctx.drawImage(summaryCanvas,0,0)
   const a=first*w/N,b=Math.max(2,w*length/N)
   ctx.fillStyle='#030707aa';ctx.fillRect(0,0,a,h);ctx.fillRect(a+b,0,w-a-b,h)
   ctx.strokeStyle='#ff7d39';ctx.lineWidth=1.5*r;ctx.strokeRect(a+r,r,Math.max(1,b-r*2),h-2*r)
   ctx.fillStyle='#fff4e6';ctx.fillRect(Math.floor(pos*w/N),0,1,h)
 }
 function draw(){
   if(!dlg.open||!N)return
   const [ctx,w,h,r]=setup(display)
   const margin=Math.round(58*r),head=Math.round(26*r),width=w-margin,step=length/width
   if(width<=0)return
   const scale=width/length/r
   channels=mono?[W.get(current[0],current[1])]:[L,R]
   const size=(h-head)/channels.length
   ctx.fillStyle='#0d1415';ctx.fillRect(0,0,w,h)
   ctx.fillStyle='#202626';ctx.fillRect(0,0,w,head);ctx.fillStyle='#191e1d';ctx.fillRect(0,head,margin,h)
   ctx.font='500 '+Math.round(10.5*r)+'px Menlo,monospace'
   const stepTarget=step*108*r,unit=10**Math.floor(Math.log10(stepTarget))
   const stride=Math.max(1,Math.round(unit*[1,2,5,10].find(k=>k*unit>=stepTarget)))
   ctx.save();ctx.beginPath();ctx.rect(margin,0,width,h);ctx.clip()
   for(let i=Math.ceil(first/stride)*stride;i<first+length;i+=stride){
     const x=margin+Math.round((i-first)/step)
     ctx.fillStyle='#b7c8cb1c';ctx.fillRect(x,0,1,h)
     ctx.fillStyle='#d0d6d5'
     ctx.fillText(scale>=1?'#'+fmt(i):(i/sr).toFixed(length<sr/10?5:3)+' s',x+5*r,17*r)
     for(let j=1;j<5;j++){ctx.fillStyle='#b7c8cb55';ctx.fillRect(x+Math.round(j*stride/5/step),head-4*r,1,4*r)}
   }
   ctx.restore()
   for(let k=0;k<channels.length;k++){
     const y=head+k*size,mid=y+size/2,ink=k?'#91caff':'#91ead4'
     ctx.fillStyle=ink;ctx.fillText(mono?'M':k?'R':'L',8*r,y+14*r)
     ctx.fillStyle='#bbc4c1';ctx.textAlign='right'
     for(const v of [1,.5011872336272722,0,-.5011872336272722,-1]){
       if(size<148*r&&Math.abs(v)!==0&&Math.abs(v)!==1)continue
       const label=v===0?'0':(v/zoom).toFixed(2)
       ctx.fillText(label,margin-4*r,clamp(mid-v*.46*size+3*r,y+11*r,y+size-4*r))
     }
     ctx.textAlign='left'
     if(k){ctx.fillStyle='#45524e';ctx.fillRect(0,y,w,1)}
     W.plot(ctx,channels[k],margin,y,width,size,first,step,{ratio:r,ink,rms,zoom})
   }
   if(pos>=first&&pos<first+length){
     const x=margin+Math.floor((pos-first)/step)
     ctx.fillStyle='#ff8042';ctx.fillRect(x,head,Math.max(1,r),h-head)
     ctx.beginPath();ctx.moveTo(x-6*r,head-6*r);ctx.lineTo(x+6*r,head-6*r);ctx.lineTo(x,head+2*r);ctx.fill()
   }
   $('pos').textContent='#'+fmt(pos);$('time').textContent=clock(pos)
   const amp=v=>(v>=0?'+':'')+v.toFixed(6)
   $('lc').textContent=mono?'M':'L'
   $('left').textContent=amp(channels[0].read(pos));$('rightGroup').hidden=mono
   $('right').textContent=amp(R.read(pos))
   $('tp').textContent=channels.map(ch=>{
     const tp=wave.peak(ch,pos)
     return tp?(20*Math.log10(tp)).toFixed(2):'−∞'
   }).join(' / ')
   $('scale').textContent=scale>=1?scale.toFixed(1)+' px / '+say('샘플','sample'):(1/scale).toFixed(2)+' '+say('샘플','samples')+' / px'
   $('rate').textContent=(raw?'PCM':'DEC')+' · '+fmt(sr)+' Hz · '+fmt(N)
   $('vertical').textContent='×'+zoom;select('stereo',!mono);select('mono',mono);select('power',rms)
   select('dots',scale>=4);select('fit',length===N)
   $('hint').textContent=say((raw?'원본':'48 kHz 디코딩')+' 기준 · 클릭으로 위치 선택 · 휠로 확대 · ← → 한 샘플 · ZC는 왼쪽 또는 모노 기준',(raw?'Source':'Decoded 48 kHz')+' · click to position · wheel to zoom · ← → one sample · ZC uses L or mono')
   mini()
 }
 let current
 function load(){
   const t=engine.tracks.find(t=>t.id===list.value)
   const src=t?{buffers:t.buffers,rate:engine.sampleRate,raw:true}:file
   if(!src)return
   raw=src.raw;sr=src.rate;current=src.buffers
   L=W.get(current[0]);R=W.get(current[1]||current[0]);N=Math.min(L.count,R.count)
   serial++;mono=false;zoom=1
   const time=engine.getCurrentTime()
   const clip=t?.clips.find(c=>time>=c.start&&time<c.start+c.duration)
   const local=clip?(clip.offset||0)+(clip.reversed?clip.duration-(time-clip.start):time-clip.start)*(clip.timeStretch||1):time
   pos=t?clamp(Math.round(local*sr)-(clip?.reversed?1:0),0,N-1):Math.floor(N*.5)
   setLength(t?Math.min(N,sr*2.25):N)
 }
 const btn=document.createElement('button')
 btn.id='waveInspect';btn.className='mini-btn';btn.type='button'
 document.getElementById('btnMicroSample').after(btn)
 const label=()=>{btn.textContent=say('샘플 검사','Inspect')}
 new MutationObserver(label).observe(document.body,{attributes:true,attributeFilter:['data-lang']})
 label()
 btn.onclick=()=>{
   list.replaceChildren(...engine.tracks.filter(t=>t.buffers?.[0]?.length).map(t=>new Option(t.name,t.id)))
   if(file)list.add(new Option(say('로컬 파일','Local file'),'local'))
   if(engine.selectedTrackId)list.value=engine.selectedTrackId
   if(list.selectedIndex<0&&list.length)list.selectedIndex=0
   $('dots').textContent=say('샘플','Samples');$('fit').textContent=say('전체','Fit')
   $('choose').textContent=say('내 음원 열기','Open audio')
   dlg.showModal()
   if(!list.options.length){
     $('hint').textContent=say('내 음원 열기로 파일을 선택해 주세요.','Choose a file with Open audio.')
     $('choose').focus()
   }else{load();display.focus()}
 }
 $('closeScope').onclick=()=>dlg.close()
 dlg.onclose=()=>{file=current=L=R=channels=null;N=0;serial++;summaryCanvas.width=0
   for(const el of [display,overview])el.width=0
   for(const id of ['left','right','time','pos','scale','rate','tp'])$(id).textContent=''
   list.replaceChildren()}
 list.onchange=load
 $('fit').onclick=()=>setLength(N)
 $('dots').onclick=()=>setLength((display.clientWidth-58)/12)
 $('in').onclick=()=>setLength(length/2)
 $('out').onclick=()=>setLength(length*2)
 $('vertical').onclick=()=>{zoom=zoom===8?1:zoom*2;draw()}
 $('power').onclick=()=>{rms=!rms;draw()}
 for(const id of ['stereo','mono'])$(id).onclick=()=>{mono=id==='mono';draw()}
 function seek(i,center=false){
   pos=clamp(i,0,N-1)
   if(center||pos<first||pos>=first+length)setLength(length);else draw()
 }
 $('prev').onclick=()=>seek(W.crossing(channels[0],pos,-1))
 $('next').onclick=()=>seek(W.crossing(channels[0],pos,1))
 dlg.addEventListener('click',e=>{if(!N&&e.target.closest('.wave-tools,.jump'))e.stopImmediatePropagation()},true)
 dlg.addEventListener('keydown',e=>{
   e.stopPropagation()
   if(!N||e.target===list)return
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(pos+(e.key==='ArrowLeft'?-1:1))}
 })
 function fraction(e,el,pad){
   const rect=el.getBoundingClientRect()
   return clamp((e.clientX-rect.left-pad)/(rect.width-pad),0,1)
 }
 for(const el of [overview,display]){
   function move(e){
     if(!N)return
     if(el===display){
       const target=first+fraction(e,display,58)*length
       seek(clamp(Math.round(target),W.edge(first),W.edge(first+length)-1))
     }
     else seek(Math.floor(fraction(e,overview,0)*N),true)
   }
   el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);move(e)}
   el.onpointermove=e=>{if(el.hasPointerCapture(e.pointerId))move(e)}
 }
 display.addEventListener('wheel',e=>{
   e.preventDefault();e.stopPropagation();if(!N)return
   const p=fraction(e,display,58)
   setLength(length*(e.deltaY>0?1.4:1/1.4),first+p*length,p)
 },{passive:false})
 new ResizeObserver(draw).observe(display)
 $('choose').onclick=()=>$('local').click()
 $('local').onchange=async e=>{
   const item=e.target.files[0];e.target.value=''
   if(!item)return
   const token=++serial
   try{
     if(item.size>128*1024*1024)throw Error()
     const buf=await item.arrayBuffer()
     if(!dlg.open||serial!==token)return
     const wav=readWave(buf)
     if(wav){file=wav}
     else {
     const pcm=await new OfflineAudioContext(2,1,48000).decodeAudioData(buf)
     if(!dlg.open||serial!==token)return
     if(pcm.numberOfChannels>2)throw Error()
     file={buffers:[pcm.getChannelData(0),pcm.getChannelData(pcm.numberOfChannels-1)],rate:pcm.sampleRate,raw:false}
     }
     if(!dlg.open||serial!==token)return
     if(!list.querySelector('[value=local]'))list.add(new Option(say('로컬 파일','Local file'),'local'))
     list.value='local';load()
   }catch{if(token===serial)$('hint').textContent=say('128MB 이하의 모노 또는 스테레오 파일을 열어 주세요.','Use a supported mono or stereo file up to 128 MB.')}
 }
})()
