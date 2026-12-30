// Staging keeps a failed second decode out of the current project's history.
export async function decodePart(engine, file, index) {
  const part = new window.MS_AUDIO.MSAudioEngine({empty:true})
  part.ctx = engine.ensureContext()
  const name = index ? 'Backing' : 'Vocal'
  await part.loadAudioFiles([{name, arrayBuffer:()=>file.arrayBuffer()}])
  const track = part.tracks[0]
  if (!track || track.clips[0].duration < .5) throw Error('short')
  track.id += index ? '_backing' : '_vocal'
  track.clips[0].id = track.id + '_c1'
  track.color = index ? '#996a3a' : '#2f7a62'
  if (index) track.auxReverb = 0
  return {name:file.name, track, buffer:track._audioBuf}
}

export async function startPair(qa, parts) {
  const {engine,ui} = qa
  if (engine.tracks.length || ui.importing || window.MS_RECORDER?.isRecording()) throw Error('occupied')
  ui.importing = true
  try {
    engine.stop()
    if (engine.historyIdx < 0) engine.pushHistory('Empty')
    engine.tracks = parts.map(p=>p.track)
    engine.selectedTrackId = engine.tracks[0].id
    engine.duration = Math.max(...parts.map(p=>p.buffer.duration))
    engine.pushHistory('Vocal Mix')
    await qa.prepareWaveCache()
    qa.renderTrackHeaders()
    qa.renderMixer()
    qa.renderInspector()
    qa.renderInserts()
    qa.refreshAllDiagnostics()
    qa.updateGuideStrip()
  } finally { ui.importing = false }
}

// Use the DAW's own realtime/print graph and intact source buffers. Restrict the
// transport to the shared excerpt instead of bouncing both full-length files.
export function excerpt(engine, offset, length, settings) {
  const render = new window.MS_AUDIO.MSAudioEngine({empty:true})
  render.ctx = engine.ensureContext()
  render.sampleRate = engine.sampleRate
  render.restoreParams(engine.serializeParams(), engine.mediaState())
  render._customIrPCM = engine._customIrPCM
  render.duration = length
  render.master.monitorMode = 'full'
  render.master.abBypass = false
  render.master.dim = false
  render.loop = true
  render.tracks.forEach((track,i)=>{
    const original = engine.tracks[i]
    track._audioBuf = original._audioBuf
    track._audioBufSrc = original._audioBufSrc
    track._audioBufRight = original._audioBufRight
    const clip = track.clips[0]
    clip.offset += offset
    clip.duration = length
    if (i === 0) track.auxReverb = settings[1] / 100
    else track.faderDb = settings[0]
  })
  return render
}

export function measure({L,R}) {
  let energy=0,peak=0
  for(let i=0;i<L.length;i++){
    const l=L[i], r=R[i]
    energy+=l*l+r*r
    peak=Math.max(peak,Math.abs(l),Math.abs(r))
  }
  const rms=Math.sqrt(energy/(2*L.length))
  if(!Number.isFinite(rms)||rms<1e-7)throw Error('quiet')
  return {rms,peak}
}

export async function matchedPair(engine, offset, length, a, b, current) {
  const takes=[]
  const ctx=engine.ensureContext()
  for(const setting of [a,b]){
    const graph=excerpt(engine,offset,length,setting)
    const pcm=await graph.printMix()
    if(!current())return null
    const {peak,rms}=measure(pcm)
    const buffer=ctx.createBuffer(2,pcm.L.length,pcm.sr)
    buffer.copyToChannel(pcm.L,0)
    buffer.copyToChannel(pcm.R,1)
    takes.push({buffer,peak,rms})
  }
  // Apply attenuation only. Keep the same common target even for a high peak.
  const target=Math.min(...takes.map(t=>t.rms*Math.min(1,Math.pow(10,-1/20)/t.peak)))
  for(const take of takes)take.gain=target/take.rms
  return takes
}
