// Web adapter for the existing MASTER STUDIO PRO v1 document.
// Loaded only on a project action. Never convert the source audio to WAV or JSON.
(() => {
  'use strict';
  const magic='KRONIX01', headerSize=12, maxJSON=16*1024**2, maxBytes=4*1024**3;
  const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
  const valid=ok=>{if(!ok)throw new Error('Invalid project')};
  const finite=Number.isFinite, integer=Number.isSafeInteger, list=Array.isArray;
  const bounded=(n,min,max)=>finite(n)&&n>=min&&n<=max;
  const object=v=>v!==null&&typeof v==='object'&&!list(v);
  const identifier=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(s);
  const parse=text=>JSON.parse(text,(k,v)=>{
    valid(!['__proto__','constructor','prototype'].includes(k));
    if(typeof v==='number')valid(finite(v));
    if(typeof v==='string')valid(!/[<>]/.test(v));
    return v;
  });

  function validateScore(vi){
    valid(object(vi)&&identifier(vi.viEngineId)&&integer(vi.viPresetIdx)&&vi.viPresetIdx>=0&&
      ['piano','drum'].includes(vi.viView)&&list(vi.midiNotes)&&object(vi.drumPattern));
    valid(finite(vi.drumSwing)&&finite(vi.snapDiv));
    valid(vi.midiNotes.every(n=>bounded(n.pitch,0,127)&&finite(n.startBeat)&&n.durBeat>0&&finite(n.durBeat)&&finite(n.vel)));
    valid(Object.entries(vi.drumPattern).every(([key,row])=>key==='name'?typeof row==='string':list(row)&&row.every(finite)));
    if(vi.scoreKnobs!=null)valid(bounded(vi.scoreKnobs.tone,.4,1.6)&&bounded(vi.scoreKnobs.release,.4,2));
    if(vi.viGrid!=null)valid([.25,.5,1].includes(vi.viGrid));
    if(vi.viSoundVersion!=null)valid(integer(vi.viSoundVersion)&&vi.viSoundVersion>=1);
    if(vi.viSoundVersion===2)valid(vi.midiNotes.every(n=>n.startBeat>=0&&n.durBeat<=64&&bounded(n.vel,0,1)));
  }

  function validate(m,bytes){
    valid(m.version===1&&m.rate===48000&&typeof m.loop==='boolean');
    const {params:p,lengths,media,vi,rate}=m;
    valid(list(lengths)&&lengths.length<=1026&&lengths.every(n=>integer(n)&&n>0&&n<=rate*7200));
    valid(lengths.reduce((sum,n)=>sum+n*4,0)===bytes);
    valid(bounded(p.bpm,1,999)&&bounded(p.duration,1/rate,7200)&&list(p.tracks)&&p.tracks.length<=256);
    valid(list(media)&&media.length===p.tracks.length&&object(p.mixBus)&&object(p.master)&&list(p.master.inserts)&&object(p.aux));
    valid(list(p.lyrics)&&p.lyrics.every(l=>finite(l.start)&&typeof l.text==='string')&&list(p.linked));
    validateScore(vi);
    const pair=a=>list(a)&&a.length===2&&a.every(j=>integer(j)&&j>=0&&j<lengths.length)&&lengths[a[0]]===lengths[a[1]];
    if(m.irChannels!=null||p.aux.irId==='custom')
      valid(p.aux.irId==='custom'&&pair(m.irChannels)&&lengths[m.irChannels[0]]<=rate*8);
    const ids=new Set();
    for(const [i,t] of p.tracks.entries()){
      const ref=media[i];
      const score=t.synthMeta?.webScore;
      if(score!=null){
        validateScore(score);
        valid(score.viEngineId===t.synthMeta.engineId);
        const bank=window.MS_SYNTH?.INSTRUMENTS.find(x=>x.id===score.viEngineId);
        if(bank)valid(bank.presets[score.viPresetIdx]?.id===t.synthMeta.presetId);
      }
      valid(identifier(t.id)&&!ids.has(t.id)&&ref.id===t.id&&pair(ref.channels)&&(ref.frozen===null||pair(ref.frozen)));
      ids.add(t.id);
      valid(typeof t.name==='string'&&typeof t.color==='string'&&list(t.clips)&&list(t.eq)&&list(t.inserts));
      valid(!['buffers','frozenBuffers','_audioBuf','_audioBufSrc','frozen'].some(k=>Object.hasOwn(t,k)));
      for(const k of ['frozenIncludesSat','frozenIncludesTrim'])valid(ref[k]==null||typeof ref[k]==='boolean');
      valid(ref.frozenTrimDb==null||finite(ref.frozenTrimDb));
      for(const lane of ['volume','pan','auxReverb','auxDelay']){
        const points=t.automation?.[lane];
        if(points!=null)valid(list(points)&&points.every(pt=>finite(pt.time)&&pt.time>=0&&finite(pt.value)));
      }
      valid(t.sidechain?.sourceTrackId==null||typeof t.sidechain.sourceTrackId==='string');
      const frames=lengths[ref.channels[0]];
      for(const c of t.clips){
        const speed=c.timeStretch??1,base=c.baseDuration??c.duration*speed;
        valid(typeof c.id==='string'&&/^[A-Za-z0-9_.:-]+$/.test(c.id)&&bounded(c.start,0,7200)&&bounded(c.duration,1/rate,7200)&&bounded(c.offset,0,7200));
        valid(bounded(speed,.5,2)&&bounded(c.pitchSemitones??0,-12,12)&&finite(base)&&base>0&&c.offset+base<=frames/rate+.005);
        if(c.gainPoints!=null)valid(list(c.gainPoints)&&c.gainPoints.every(pt=>finite(pt.t)&&finite(pt.db)));
        const w=c.ptWindow;
        if(w)valid(w.sr===rate&&integer(w.first)&&w.first>=0&&integer(w.count)&&w.count>0&&w.first+w.count<=frames+1&&
          integer(w.from)&&w.from>=0&&integer(w.length)&&w.length>0&&w.from+w.length<=Math.round(w.count/speed)+1);
      }
    }
  }

  // The native file bridge appends a raw SHA-256 digest to the v1 payload.
  const trailer=32;
  const checksum=async blob=>new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));

  // The check and writer share validation and channel deduplication.
  function prepare(e,vi,dials){
    const arrays=[],ids=new Map();
    function index(a){
      valid(a instanceof Float32Array);
      if(!ids.has(a)){ids.set(a,arrays.length);arrays.push(a)}
      return ids.get(a);
    }
    const media=e.mediaState().map(t=>({id:t.id,channels:t.buffers.map(index),
      frozen:t.frozen?t.frozenBuffers.map(index):null,frozenIncludesSat:!!t.frozenIncludesSat,
      frozenIncludesTrim:!!t.frozenIncludesTrim,frozenTrimDb:t.frozenTrimDb??0}));
    const ir=e.aux.irId==='custom'?e._customIrPCM:null;
    const meta={version:1,rate:e.sampleRate,params:JSON.parse(e.serializeParams()),media,
      irChannels:ir?[index(ir.L),index(ir.R)]:null,lengths:arrays.map(a=>a.length),loop:!!e.loop,vi,webDials:dials};
    const text=JSON.stringify(meta,(k,v)=>{
      if(typeof v==='number')valid(finite(v));
      return k==='_ptCache'?undefined:v;
    });
    const manifest=enc.encode(text),bytes=arrays.reduce((sum,a)=>sum+a.byteLength,0);
    valid(manifest.length<=maxJSON&&headerSize+manifest.length+bytes<=maxBytes);
    validate(parse(text),bytes);
    return {manifest,arrays,size:headerSize+manifest.length+bytes+trailer};
  }

  // Read immutable PCM in place, yielding between blocks on longer projects.
  // A preview never builds a file, requests a license or starts a download.
  async function inspect(e,vi,dials,signal){
    const {arrays,size}=prepare(e,vi,dials);
    let last=performance.now();
    for(const samples of arrays){
      for(let pos=0;pos<samples.length;pos+=262144){
        if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
        const end=Math.min(samples.length,pos+262144);
        for(let i=pos;i<end;i++)valid(finite(samples[i]));
        if(performance.now()-last>=8){
          await new Promise(resolve=>setTimeout(resolve,0));
          last=performance.now();
        }
      }
    }
    return {size};
  }

  async function encode(e,vi,dials){
    const {manifest,arrays}=prepare(e,vi,dials);
    const header=new Uint8Array(headerSize);
    header.set(enc.encode(magic));new DataView(header.buffer).setUint32(8,manifest.length,true);
    const payload=new Blob([header,manifest,...arrays]);
    return new Blob([payload,await checksum(payload)],{type:'application/octet-stream'});
  }

  async function decode(document){
    valid(document.size>=headerSize+trailer&&document.size<=maxBytes+trailer);
    const file=document.slice(0,-trailer);
    valid(file.size>=headerSize&&file.size<=maxBytes);
    const header=await file.slice(0,headerSize).arrayBuffer();
    valid(dec.decode(new Uint8Array(header,0,8))===magic);
    const size=new DataView(header).getUint32(8,true);
    let pos=headerSize+size;
    valid(size>0&&size<=maxJSON&&pos<=file.size);
    const meta=parse(dec.decode(await file.slice(headerSize,pos).arrayBuffer()));
    validate(meta,file.size-pos);
    const recorded=new Uint8Array(await document.slice(-trailer).arrayBuffer());
    valid((await checksum(file)).every((byte,i)=>byte===recorded[i]));
    const arrays=[];
    for(const n of meta.lengths){
      const a=new Float32Array(n);
      const chunk=1024*1024;
      for(let start=0;start<n;start+=chunk){
        const end=Math.min(start+chunk,n);
        const part=new Float32Array(await file.slice(pos+4*start,pos+4*end).arrayBuffer());
        valid(part.length===end-start);
        for(let i=0;i<part.length;i++)valid(finite(part[i]));
        a.set(part,start);
      }
      arrays.push(a);pos+=4*n;
    }
    const load=i=>arrays[i];
    const media=meta.media.map(t=>({id:t.id,buffers:t.channels.map(load),frozen:!!t.frozen,
      frozenBuffers:t.frozen&&t.frozen.map(load),frozenIncludesTrim:!!t.frozenIncludesTrim,
      frozenIncludesSat:!!t.frozenIncludesSat,frozenTrimDb:t.frozenTrimDb??0}));
    const ir=meta.irChannels?{L:load(meta.irChannels[0]),R:load(meta.irChannels[1]),sr:meta.rate}:null;
    return {params:JSON.stringify(meta.params),media,ir,loop:meta.loop,vi:meta.vi,dials:meta.webDials};
  }
  window.MS_WEB_PROJECT={encode,decode,inspect};
})();

