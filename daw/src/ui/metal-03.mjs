// Web-only integration. Audition a clip before its gain, fades and mixer inserts.
const daw=window.MS_DAW_QA;
const {engine,ui,showToast}=daw;
const t=(ko,en)=>ui.lang==='en'?en:ko;
const entry=document.getElementById('btnMetal03');
const token=location.hash.match(/^#metal-([a-f0-9-]{36})$/)?.[1];
const newTab=token && window.opener;
const unique=()=>crypto.randomUUID();
function refresh(){
  daw.buildWaveCache(true);
  daw.renderTrackHeaders();daw.renderMixer();daw.renderInspector();daw.renderInserts();
  daw.refreshAllDiagnostics();
}
function blocked(){
  return engine.recording||ui.importing||window.MS_AI_V2_UI?.aiProgress?.isBusy?.();
}
export async function repair(initial={},lesson){
  if(blocked())return showToast(t('진행 중인 작업이 끝나면 열어 주세요.','Wait for the current operation.'));
  const track=engine.getTrack(engine.selectedTrackId);
  if(!track?.clips.length)return showToast(t('음원을 넣고 트랙을 선택해 주세요.','Load audio and select a track.'));
  if(track.frozen||track.synthMeta||track.locked)return showToast(t('잠금이 풀린 오디오 트랙을 선택해 주세요.','Select an unlocked audio track.'));
  const pos=engine.getCurrentTime();
  const hits=track.clips.filter(c=>pos>=c.start&&pos<c.start+c.duration);
  const clip=track.clips.length===1?track.clips[0]:hits.length===1?hits[0]:null;
  if(!clip)return showToast(t('복원할 클립 하나에 재생선을 놓아 주세요.','Place the playhead inside one clip.'));
  engine.pause();
  const {openMetal}=await import('../../../lab/ui/metal-03.mjs?v=13');
  const sr=engine.sampleRate,pcm=track.buffers,stamp=JSON.stringify(clip);
  const start=Math.floor(clip.offset*sr),count=Math.floor(clip.duration*sr);
  const transformed=window.MS_AUDIO.getClipProcessedPCM(track,clip,pcm[0],pcm[1],sr);
  const channels=transformed||pcm.map(x=>{
    const span=x.subarray(start,start+count);
    return clip.reversed?span.slice().reverse():span;
  });
  if(channels.some(c=>!c.length))return showToast(t('빈 클립이에요.','This clip is empty.'));
  await openMetal({channels,sr,lesson,offset:clip.start,label:track.name,lang:ui.lang,initial,
    apply(out,region){
      if(blocked()||engine.sampleRate!==sr||!engine.tracks.includes(track)||!track.clips.includes(clip)||
          track.buffers!==pcm||track.frozen||stamp!==JSON.stringify(clip))
        throw {publicMessage:t('클립이 바뀌었어요. 다시 열어 주세요.','The clip changed. Reopen repair.')};
      engine.pause();
      // Duplicate parameters and media together for a single undoable operation.
      // Append the rendered clip for split/overlapping sources so siblings still
      // read their identical PCM, even when several clips refer to one region.
      const session=JSON.parse(engine.serializeParams()),media=engine.mediaState();
      const i=engine.tracks.indexOf(track),a=session.tracks[i],b=structuredClone(a);
      const target=b.clips[track.clips.indexOf(clip)];
      b.id='trk_'+unique();b.name=track.name+' · B';b.color='#378c81';
      b.arm=false;a.mute=true;a.solo=false;
      for(const c of b.clips)c.id='clip_'+unique();
      const append=b.clips.length>1;
      const n=append?pcm[0].length:0;
      const buffers=out.map((x,ch)=>{
        if(!append)return x;
        const y=new Float32Array(n+x.length);y.set(pcm[ch]);y.set(x,n);return y;
      });
      target.offset=n/sr;
      if(Math.floor(target.offset*sr)<n)target.offset+=Number.EPSILON*Math.max(1,target.offset);
      target.baseDuration=target.duration;target.timeStretch=1;target.pitchSemitones=0;
      target.reversed=false;delete target.ptWindow;
      session.tracks.splice(i+1,0,b);
      media.splice(i+1,0,{...media[i],id:b.id,buffers});
      session.selectedTrackId=b.id;
      engine.restoreParams(JSON.stringify(session),media);
      engine.seek(clip.start+region.start/sr);
      engine.pushHistory('Metallic repair · Take B');
      refresh();
      showToast(t('원본을 음소거하고 복원 테이크를 선택했어요.','Original muted. Repaired take selected.'));
    }
  });
}
entry.onclick=()=>repair().catch(()=>showToast(t('복원실을 열지 못했어요.','Could not open repair.')));
if(newTab){
  const parentWindow=window.opener;
  function connect(){
    const send=type=>parentWindow.postMessage({type,token},location.origin);
    const timeout=setTimeout(()=>{
      window.removeEventListener('message',receive);
      showToast(t('전송 시간이 지났어요. 복원실에서 다시 열어 주세요.','Transfer expired. Retry from the lab.'));
    },60000);
    async function receive(e){
      if(e.source!==parentWindow||e.origin!==location.origin||e.data?.token!==token||e.data.type!=='metal-file')return;
      clearTimeout(timeout);window.removeEventListener('message',receive);
      history.replaceState(history.state,'',location.pathname+location.search);
      try{
        if(engine.tracks.length||blocked()||!(e.data.file instanceof File))throw Error('Busy');
        await document.getElementById('audioFileInput').onchange({target:{files:[e.data.file],value:''}});
        if(engine.tracks.length!==1)throw Error('Import');
        const opts=e.data.options;
        if(opts?.course&&['manual','personal','room','echo','pan','mud','fade','ride','margin'].includes(opts.course)){
          const {journal}=await import('./class-log.mjs?v=13');
          journal.select(opts.student);
          const launch=document.getElementById('btnStudioClass');
          launch.dataset.nextLesson=opts.course;launch.dataset.level=opts.level;
          await launch.onclick();
          if(!document.querySelector('#catalogue[open],#lesson:not([hidden])'))throw Error('Lesson');
          send('metal-opened');return;
        }
        await repair(opts);
        if(!document.getElementById('metal03'))throw Error('Repair');
        send('metal-opened');
      }catch{
        send('metal-error');showToast(t('복원실 전송을 확인해 주세요.','Check the transfer in Repair.'));
      }
    }
    window.addEventListener('message',receive);send('metal-ready');
  }
  if(window.KRONIX_TEST_MODE)connect();
  else window.addEventListener('ms-metal-ready',connect,{once:true});
}
