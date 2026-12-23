import {measureLoudness,measureTruePeak} from './dsp-math.mjs'
import {phaseA} from '../processors/phase-a.mjs'
import {phaseA3} from '../processors/phase-a3.mjs'
import {analyzeAudio} from './analysis-engine.mjs'
import {evaluateQualityGate} from './quality-gate.mjs'

export function highlight(channels,sr){
 const len=channels[0].length,n=Math.min(len,5*sr),stride=Math.round(sr*.1)
 let best=-1,at=0,energy=0
 for(let i=0;i<len;i++){
  for(let c=0;c<channels.length;c++){
   const x=channels[c]
   if(!Number.isFinite(x[i]))throw Error('Invalid sample')
   energy+=x[i]*x[i]
   if(i>=n)energy-=x[i-n]*x[i-n]
  }
  if(i>=n-1&&((i+1-n)%stride===0||i===len-1)&&energy>best){
   at=i+1-n;best=energy
  }
 }
 return {startSec:at/sr,channels:channels.map(x=>x.slice(at,at+n))}
}

// Every accepted full render must pass on the actual output, not on the
// pre-mix intermediate. MNI is enabled via the existing spectral gate.
export function runPhaseA(channels,sr,options={}){
 const start=performance.now()
 const preview=options.preview===true
 if(!Number.isInteger(sr)||sr<32000||sr>192000||![1,2].includes(channels.length)||
    channels.some(x=>!(x instanceof Float32Array)||!x.length||x.length!==channels[0].length))throw Error('Invalid PCM')
 const selection=preview?highlight(channels,sr):{channels,startSec:0}
 const dry=selection.channels
 // Prime history on the original hop grid before cutting the exact preview.
 const hop=2**Math.round(Math.log2(.043*sr))/4
 const at=Math.round(selection.startSec*sr)
 const begin=Math.max(0,(Math.floor(at/hop)-48)*hop)
 const source=preview?channels.map(x=>x.subarray(begin,at+dry[0].length+4*hop)):dry
 const out=(options.revision===3?phaseA3:phaseA)(source,sr,{...options,sampleOffset:begin})
 if(preview&&out.applied){
  out.channels=out.channels.map(x=>x.slice(at-begin,at-begin+dry[0].length))
  out.applied=out.channels.some((x,c)=>x.some((v,i)=>v!==dry[c][i]))
 }
 let gate=null,metrics=null
 if(preview&&out.applied){
  const deltaLU=measureLoudness(out.channels,sr).integratedLufs-measureLoudness(dry,sr).integratedLufs
  const peak=measureTruePeak(out.channels).truePeakDbtp
  if(!(Math.abs(deltaLU)<=.25&&peak<=Math.max(-.5,measureTruePeak(dry).truePeakDbtp+.05))){
   out.applied=false
   out.reason='preview-level'
  }
 }
 if(!preview){
  const beforeAnalysis=analyzeAudio({channels:dry,sampleRate:sr})
  if(!beforeAnalysis.ok)throw Error('Invalid analysis input')
  const afterAnalysis=out.applied?analyzeAudio({channels:out.channels,sampleRate:sr}):beforeAnalysis
  gate=evaluateQualityGate({beforeAnalysis,afterAnalysis,beforeChannels:dry,afterChannels:out.channels,processorId:'R03'})
  if(afterAnalysis.ok){
   const a=beforeAnalysis.analysis,b=afterAnalysis.analysis
   const bands=a.spectral.bands31Db.map((v,i)=>b.spectral.bands31Db[i]-v)
   metrics={deltaLU:b.dynamics.integratedLufs-a.dynamics.integratedLufs,
    peak:b.dynamics.truePeakDbtp,mni:gate.musicalNoise?.mni,activeFrames:gate.musicalNoise?.activeFrames,bands,maxBandDb:Math.max(...bands.map(Math.abs))}
  }
 }
 const maxBandLim=options.revision===3?(options.tier==='active'?3.0:2.2):1.5
 const pass=preview||(gate.status==='PASS'&&metrics&&Number.isFinite(metrics.mni)&&
  Math.abs(metrics.deltaLU)<=.25&&metrics.maxBandDb<=maxBandLim)
 const modified=!!(out.applied&&pass)
 return {channels:modified?out.channels:dry,modified,preview,startSec:selection.startSec,
  stats:out.stats,reason:out.reason??(!pass?'gate':null),candidateMetrics:metrics,
  qualityGate:gate,timingMs:performance.now()-start}
}
