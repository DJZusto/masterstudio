import {excerpt,measure} from './class-11-audio.mjs?v=11'

const db=x=>20*Math.log10(Math.max(1e-7,x))

// Reuse aligned lesson stems only. Never silently reassign roles in another project.
export function pairBuffers(engine){
 if(engine.tracks.length!==2)return null
 const inputs=[]
 for(const [i,tr] of engine.tracks.entries()){
   const clip=tr.clips[0],channels=tr.buffers
   if(typeof tr.id!=='string'||!tr.id.endsWith(i?'_backing':'_vocal')||tr.frozen||tr.mute||tr.solo||tr.clips.length!==1||
     !channels?.[0]||clip.start||clip.offset||clip.reversed||clip.pitchSemitones||clip.locked||
     (clip.timeStretch&&clip.timeStretch!==1)||clip.gainPoints?.length||clip.duration<1)return null
   const sampleRate=engine.sampleRate
   inputs.push({sampleRate,numberOfChannels:channels.length,
     duration:Math.min(clip.duration,channels[0].length/sampleRate),getChannelData:c=>channels[c]})
 }
 return inputs
}

// Rank contiguous windows by shared activity. Sample each channel independently
// so out-of-phase stereo does not disappear in a mono sum.
export function findPassage(inputs){
 const span=Math.min(...inputs.map(x=>x.duration))
 const width=Math.min(32,Math.floor(span*4)),bins=Math.floor(span*4)
 let best=-1,start=0,total=0
 const queue=new Float64Array(width)
 for(let i=0;i<bins;i++){
   let score=1
   for(const input of inputs){
     const sr=input.sampleRate,from=Math.floor(i*sr/4),to=Math.floor((i+1)*sr/4)
     let power=0,n=0
     for(let c=0;c<input.numberOfChannels;c++){
       const data=input.getChannelData(c),hop=Math.max(1,Math.floor(sr/2200))
       for(let j=from;j<to;j+=hop){
         // Adjacent samples avoid repeatedly landing on a tone's zero crossings.
         const a=data[j],b=data[Math.min(j+1,to-1)]
         power+=a*a+b*b;n+=2
       }
     }
     score*=Math.sqrt(power/n)
   }
   const pos=i%width
   total+=Math.sqrt(score)-queue[pos]
   queue[pos]=Math.sqrt(score)
   if(i>=width-1&&total>best){best=total;start=(i-width+1)/4}
 }
 return start
}

// Band-pass energy and 100 ms level spread, not word or song-section detection.
export function inspectPart(input,start,length,freq=3200,q=1.4){
 const sr=input.sampleRate,a=Math.floor(start*sr),end=Math.floor((start+length)*sr)
 const omega=2*Math.PI*freq/sr,alpha=Math.sin(omega)/(2*q)
 const b=alpha/(1+alpha),p=2*Math.cos(omega)/(1+alpha),r=(alpha-1)/(1+alpha)
 const hop=Math.round(sr/10),levels=new Float64Array(Math.ceil((end-a)/hop))
 let power=0,band=0,peak=0
 for(let c=0;c<input.numberOfChannels;c++){
   const data=input.getChannelData(c)
   let x1=0,x2=0,y1=0,y2=0
   for(let j=a;j<end;j++){
     const x=data[j],y=b*(x-x2)+p*y1+r*y2
     x2=x1;x1=x;y2=y1;y1=y
     power+=x*x;band+=y*y
     peak=Math.max(peak,Math.abs(x))
     levels[Math.floor((j-a)/hop)]+=x*x
   }
 }
 const count=(end-a)*input.numberOfChannels
 const frames=Array.from(levels,(v,i)=>db(Math.sqrt(v/(Math.min(hop,end-a-i*hop)*input.numberOfChannels))))
 const loud=Math.max(...frames)
 const active=frames.filter(x=>x>=loud-36).sort((a,b)=>a-b)
 const at=f=>active[Math.floor((active.length-1)*f)]
 return {rms:db(Math.sqrt(power/count)),band:db(Math.sqrt(band/count)),peak:db(peak),spread:at(.9)-at(.1),loud:at(.9)}
}

export function diagnose(inputs,start,length,eq,tracks=[]){
 const [voice,backing]=inputs.map((buf,i)=>{
   const levels=inspectPart(buf,start,length,eq.freq,eq.q)
   // The compressor is upstream of the fader. Account for the prior vocal
   // mix in the band comparison without moving the suggested threshold.
   const tr=tracks[i],trim=(tr?.trimDb||0)+(tr?.clips?.[0]?.gainDb||0)
   const output=trim+(tr?.faderDb||0)
   return {...levels,peak:levels.peak+trim,loud:levels.loud+trim,
     band:levels.band+output,rms:levels.rms+output}
 })
 const quiet=voice.rms < -100 || backing.rms < -100
 const overlap=backing.band>=voice.band-3 && backing.band>backing.rms-24
 return {voice,backing,quiet,overlap,compression:voice.spread>=6&&!overlap}
}

export async function printComparison(engine,start,length,compress,original,current){
 const [vocal,bed]=engine.tracks,ctx=engine.ensureContext(),takes=[]
 const settings=[bed.faderDb,vocal.auxReverb*100]
 for(const edited of [false,true]){
   const graph=excerpt(engine,start,length,settings)
   if(!edited){
     if(compress)Object.assign(graph.tracks[0].comp,original.comp)
     else graph.tracks[1].eq[5].gainDb=original.eq
   }
   const pcm=await graph.printMix()
   if(!current())return null
   const {rms,peak}=measure(pcm)
   const buffer=ctx.createBuffer(2,pcm.L.length,pcm.sr)
   buffer.copyToChannel(pcm.L,0);buffer.copyToChannel(pcm.R,1)
   const eq=bed.eq[5]
   const stats=inspectPart(buffer,0,buffer.duration,eq.freq,eq.q)
   takes.push({buffer,rms,peak,metric:compress?stats.spread:stats.band-stats.rms})
 }
 const target=Math.min(...takes.map(t=>t.rms*Math.min(1,.89/t.peak)))
 for(const take of takes)take.trim=target/take.rms
 return takes
}
