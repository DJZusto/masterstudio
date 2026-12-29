// Loaded only by the web instrument panel. Auditions never modify the score.
import {waveform} from './session-transfer.mjs?v=05'

const style=`
:host{display:block;--paper:#f6f5ee;--ink:#191917;--muted:#56564f;--orange:#ff631c;--rule:#c5c4bb;--mono:ui-monospace,Menlo,Consolas,monospace}
*{box-sizing:border-box}:host{margin:0;color:var(--ink);background:#111211;font:15px/1.55 "SUIT Variable",-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",system-ui,sans-serif;letter-spacing:-.02em;word-break:keep-all}
article{width:min(1032px,100%);display:grid;grid-template-columns:42% 58%;background:var(--paper);box-shadow:0 22px 85px #0007}
aside{isolation:isolate;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;color:white;background:#20201f;padding:34px 36px 31px}
aside:before,aside:after{content:"";position:absolute;inset:0;z-index:-1}
aside:before{background:url(../intro/studio/covers/6.webp) 55% 50%/cover}
.map aside:before{background-image:url(../intro/studio/covers/9.webp);background-position:34% center}
aside:after{background:linear-gradient(135deg,#0008,transparent 33%),linear-gradient(0deg,#080808e6,transparent 55%)}
aside img{width:92px}h2{margin:0 0 30px -5px;font:700 clamp(65px,7.6vw,96px)/.88 "Helvetica Neue",Arial,sans-serif;letter-spacing:-.064em}h2 i{color:var(--orange);font-style:normal}
.credits,.eyebrow,.micro,.readout,small{font:650 11px/1.3 var(--mono);letter-spacing:.065em}
.credits,.top,footer,.row,.readout,.choice,header,.cta{display:flex;align-items:center;justify-content:space-between}
.credits{padding-top:17px;border-top:1px solid #ffffff8a;font-size:10px;letter-spacing:.12em}
section{padding:24px 40px 20px;min-width:0;display:flex;flex-direction:column}
header{padding-bottom:12px;border-bottom:1px solid var(--rule)}
.eyebrow{display:flex;align-items:center;gap:10px;letter-spacing:.1em}
.eyebrow:before{display:block;content:"";width:8px;height:8px;background:var(--orange);border-radius:50%}
button{font:inherit;font-weight:700;letter-spacing:-.015em;border:none;border-radius:0;background:none;padding:0;cursor:pointer;color:inherit;touch-action:manipulation;min-height:44px;-webkit-tap-highlight-color:transparent}button:focus-visible{outline:3px solid #1470a9;outline-offset:3px;z-index:5}
button svg{display:block}button:hover{color:#944008}
header button{display:grid;place-items:center;width:44px;margin-right:-10px}
#lang{font:650 12px var(--mono);letter-spacing:.05em;margin-left:auto;margin-right:5px}
h1{font-size:clamp(30px,3.2vw,40px);line-height:1.15;margin:27px 0 9px;letter-spacing:-.047em;word-spacing:.06em;font-weight:760}
p{margin:0;color:var(--muted);font-size:15px;line-height:1.6}
.console{background:linear-gradient(167deg,#292a29,#151614 68%);border:1px solid #070808;box-shadow:inset 0 1px #ffffff36,0 2px 0 #0e0f10;color:#f8f7ef;margin-top:25px;padding:17px 17px 13px;position:relative}
.readout{color:#dbdcd6;letter-spacing:.08em;font-size:10px;min-height:16px}.readout b{color:#ff8849;font-weight:600}.screen{display:flex;align-items:center;gap:19px;padding:15px 0 14px}
#listen{display:grid;place-items:center;border-radius:50%;background:var(--orange);width:48px;height:48px;color:#141413;flex:none}
#listen:hover,.cta:hover{color:black;background:#ff793f}
.wave{flex:1;min-width:0;position:relative;overflow:hidden;background:linear-gradient(transparent 49.5%,#ededdb40 49.5% 50.5%,transparent 50.5%),repeating-linear-gradient(90deg,#e4e3de18 0 1px,transparent 1px 12.5%)}
canvas{width:100%;height:70px;display:block}
#playhead{position:absolute;inset:0 auto 0 0;width:1px;background:var(--orange);pointer-events:none}
#keys{display:flex;position:relative;border:1px solid #121212;isolation:isolate}
#keys button{position:relative;display:flex;align-items:end;justify-content:center;flex:1;min-width:0;height:65px;padding:0 0 6px;background:linear-gradient(#aaa99e,#f6f4e8 28%,#d6d4ca 97%);border-right:1px solid #222;border-radius:0 0 2px 2px;box-shadow:inset 0 -3px #9a998e;color:#55554d;font:600 9px var(--mono)}
#keys .black{position:absolute;top:0;width:4.4%;height:60%;min-height:0;z-index:1;background:linear-gradient(to right,#121314,#393a3a 17%,#191b1c 88%,#070708);box-shadow:0 3px 3px #0007,inset 0 -3px #010202;border-bottom:2px solid #161719}
#keys button:hover{filter:brightness(.84)}
#keys [aria-pressed=true],#keys .black[aria-pressed=true]{background:linear-gradient(#bf4508,var(--orange) 62%);box-shadow:inset 0 -3px #a53a09;color:black}
.choice{border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);margin:21px 0 15px}
.choice button{flex:1;position:relative;min-height:53px;display:flex;justify-content:center;align-items:center;gap:9px;font-size:15px;color:#5d5d57}
.choice button[aria-pressed=true]{color:var(--ink);font-weight:800}
.choice button[aria-pressed=true]:after{content:"";background:var(--orange);height:3px;position:absolute;bottom:-1px;inset-inline:0}
.choice small{font-size:10px}
.hint{font-size:13px;min-height:22px;margin:0 0 22px}.hint b{color:var(--ink);margin-right:8px}
.cta{background:var(--orange);color:#151514;margin-top:auto;padding:0 20px;min-height:56px;font-size:17px;width:100%;font-weight:800}
footer{margin-top:6px;font-size:13px}footer span{color:var(--muted);font-size:12px}
[hidden]{display:none!important}
.meta{margin-top:27px;background:#1b1c1b;color:#fafaf5;padding:14px 17px}
.row{padding:17px 1px;gap:12px;border-bottom:1px solid var(--rule)}
.row small{color:var(--muted);font-weight:500}.row strong{letter-spacing:-.03em;font-size:16px}
.row div{flex:1}.row p{font-size:13px}.row b{font:700 11px var(--mono);letter-spacing:.06em}
.row svg{width:96px;height:34px;overflow:visible}
#tracks .hint{margin:16px 0 26px}
@media (max-width:960px){article{grid-template-columns:37% 63%}aside{padding:25px}section{padding:19px 28px 14px}.credits{font-size:9px}.row svg{width:68px}}
@media (max-width:740px){article{display:block}
aside{height:clamp(122px,32vw,164px);padding:18px 20px;flex-direction:row;align-items:center}
aside:before{background-position:41% 46%}.map aside:before{background-position:45% 44%}
aside:after{background:linear-gradient(90deg,#08080897,transparent 41%,#080808a8)}
aside img{width:68px}.credits{display:none}h2{font-size:clamp(40px,11.7vw,54px);margin:0 2px 0 0}
section{padding:9px 19px 10px}header{padding-bottom:3px}.eyebrow{font-size:10px}
h1{font-size:clamp(24px,7vw,33px);margin:20px 0 7px}p{font-size:14px}.console{margin-top:17px;padding:13px 12px 10px}
.screen{gap:14px;padding:10px 0 12px}#listen{width:44px;height:44px}canvas{height:59px}#keys button{height:72px}#keys .black{height:60%}
.choice{margin:16px 0 11px}.choice button{min-height:47px;font-size:14px;gap:6px}.choice small{font-size:9px}
.hint{font-size:13px;margin-bottom:15px}.cta{font-size:15px;min-height:50px;padding:0 15px}footer{margin-top:2px;font-size:12px}footer span{font-size:11px}
.meta{padding:13px 11px;margin-top:18px;font-size:9px}.row{gap:8px;padding:15px 0}.row strong{font-size:14px}.row p{font-size:13px}.row svg{width:54px}.row b{font-size:10px}
}
@media (max-width:370px){.choice small,.row svg{display:none}section{padding-inline:14px}.readout{font-size:9px}}

#list{max-height:clamp(180px,32dvh,350px);overflow:auto;overscroll-behavior:contain}
.row div{min-width:0}
.row strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
h1:focus{outline:none}
.meta{gap:8px;flex-wrap:wrap}
#try .hint{overflow-wrap:anywhere}
button:disabled{opacity:.55;cursor:default}
`
const markup=`<article>
<aside><img src="../intro/v8/logo.svg" alt="Master Studio">
<div><h2 aria-hidden="true"><span id="cover">Sound<br>Check</span><i>.</i></h2><div class="credits"><span>MASTER STUDIO</span><span>BY ZUSTO</span></div></div></aside>
<section>
<header><span class="eyebrow">MASTER STUDIO PRO</span><button id="lang">EN</button><button id="close" aria-label="닫기"><svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 3L17 17M3 17L17 3" stroke="currentColor" stroke-width="2.6"/></svg></button></header>
<div id="try">
<h1 tabindex="-1"></h1><p></p>
<div class="console">
<div class="readout"><b id="patch"></b><span id="pitch"></span></div>
<div class="screen"><button id="listen" aria-label="미리 듣기"></button><div class="wave"><canvas width="920" height="140"></canvas><div id="playhead"></div></div></div>
<div id="keys"></div></div>
<div class="choice"></div><p class="hint" aria-live="polite"></p>
</div>
<div id="tracks" hidden>
<h1 tabindex="-1"></h1><p></p>
<div class="readout meta"><b>MASTER STUDIO DAW</b><span></span></div>
<div id="list"></div><p class="hint"></p>
</div>
<button class="cta" id="next"><span></span><svg width="25" height="24" viewBox="0 0 25 24"><path d="M1 12H23M14 3L23 12L14 21" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>
<footer><button id="back"></button><span></span></footer></section>
</article>`

function scoreMarks(notes){
 const shown=notes.slice(0,96)
 let length=1,low=128,high=0
 for(const n of shown){
  length=Math.max(length,n.startBeat+n.durBeat)
  low=Math.min(low,n.pitch);high=Math.max(high,n.pitch)
 }
 return shown.map(n=>{
  const x=2+n.startBeat*92/length
  const y=high===low?16:4+(high-n.pitch)*23/(high-low)
  return 'M'+x+' '+y+'h'+Math.max(1,n.durBeat*92/length-1)
 }).join('')
}

export function openSoundCheck({engine:audio,ui,initial}){
 const modal=document.createElement('dialog')
 modal.id='soundCheck'
 const shell=document.createElement('style')
 shell.textContent=`
 #soundCheck{width:min(1032px,100% - 24px);max-width:none;max-height:calc(100dvh - 24px);
  margin:auto;box-sizing:border-box;border:0;padding:0;color-scheme:light;background:#f6f5ee;
  box-shadow:0 22px 85px #0007;overscroll-behavior:contain}
 #soundCheck::backdrop{background:#08090993;backdrop-filter:blur(5px)}
 @media(max-width:740px){#soundCheck{max-width:520px}}
 `
 const host=document.createElement('div')
 modal.append(shell,host)
 const root=host.attachShadow({mode:'open'})
 root.innerHTML='<style>'+style+'</style>'+markup
 const $=s=>root.querySelector(s)
 const sounds=new Map(),controller=new AbortController(),{signal}=controller
const labels=['Strings','Choir','Warm Pad'],ko=['스트링','콰이어','웜 패드']
const keyNames=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
const names=i=>keyNames[i%12]+(4+Math.floor(i/12))
const sr=48000,engine=window.MS_SYNTH
const patches=['strings','choir','warm_pad'].map(id=>{
  const e=engine.INSTRUMENTS.find(o=>o.presets.some(p=>p.id===id))
  const p=engine.sharedPreset({viEngineId:e.id,viPresetIdx:e.presets.findIndex(o=>o.id===id),viSoundVersion:2})
  return {id:e.id,p:{...p,sharedVoice:true}}
})
let en=ui.lang==='en',step=0,voice=Math.max(0,patches.findIndex(a=>a.p.id===initial)),note=0,ctx,source,gain,anim=0,pcm,started,playing=false
const say=(k,e)=>en?e:k
const keys=$('#keys')
const button=(parent,cb)=>{
 const b=document.createElement('button');b.type='button'
 b.addEventListener('click',cb);parent.append(b);return b
}
const compact=matchMedia('(max-width:740px)')
function keyboard(){
 const count=compact.matches?13:25, whites=compact.matches?8:15
 if(note>=count)note%=12
 keys.replaceChildren()
 for(let i=0,w=0;i<count;i++){
 const b=button(keys,()=>pick(voice,i))
 b.setAttribute('aria-label',names(i))
 if(names(i).includes('♯')){b.className='black';b.style.width=(compact.matches?8.5:4.4)+'%';b.style.left=(w*100/whites-(compact.matches?4.25:2.2))+'%'}
 else {w++;if(i%12===0)b.textContent=names(i)}
}
}
keyboard()
compact.addEventListener('change',()=>{stop();keyboard();generate();render()},{signal})
labels.forEach((_,i)=>button($('.choice'),()=>pick(i,note)))
function draw(){
 const c=$('canvas'),g=c.getContext('2d'),w=c.width,h=c.height
 const mono=pcm[0],n=Math.floor(w/6),peaks=[]
 let max=.0001
 for(let i=0;i<n;i++){
  let p=0
  for(let j=Math.floor(i*mono.length/n);j<(i+1)*mono.length/n;j++)p=Math.max(p,Math.abs(mono[j]))
  peaks.push(p);max=Math.max(max,p)
 }
 g.clearRect(0,0,w,h)
 peaks.forEach((peak,i)=>{
   const height=Math.max(1,peak/max*(h-8))
   g.fillStyle='#efdfc4';g.fillRect(i*6+1,(h-height)*.5,4,height)
 })
}
function symbol(){
 $('#listen').innerHTML='<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor">'+(playing?'<rect x="5" y="5" width="14" height="14"/>':'<path d="M6 3L21 12L6 21Z"/>')+'</svg>'
 $('#listen').setAttribute('aria-label',playing?say('정지','Stop'):say('미리 듣기','Play sample'))
}
function stop(){
 if(source){
  const t=ctx.currentTime
  gain.gain.cancelScheduledValues(t);gain.gain.setTargetAtTime(.00001,t,.005)
  source.onended=null;source.stop(t+.028);source=null
 }
 cancelAnimationFrame(anim);playing=false;symbol();$('#playhead').style.left='0%'
}
function generate(){
 const a=patches[voice]
 const key=voice*25+note
 if(!sounds.has(key)){
  if(sounds.size>=6)sounds.delete(sounds.keys().next().value)
  sounds.set(key,engine.synthInstrumentNoteToBuffer(a.id,a.p,note+60,1.25,.76,sr))
 }
 pcm=sounds.get(key)
 draw()
}
function play(){
 stop()
 try{
  if(!ctx)ctx=audio.ensureContext()
  if(ctx.state==='suspended')ctx.resume().catch(audioError)
  const buffer=ctx.createBuffer(2,pcm[0].length,sr)
  pcm.forEach((x,i)=>buffer.copyToChannel(x,i))
  source=ctx.createBufferSource();source.buffer=buffer
  gain=ctx.createGain();gain.gain.value=.61;source.connect(gain).connect(ctx.destination)
  source.onended=()=>{source=null;stop()};started=ctx.currentTime;source.start(started)
  playing=true;symbol()
  const tick=()=>{if(!playing)return;$('#playhead').style.left=Math.min(99.9,(ctx.currentTime-started)*100/buffer.duration)+'%';anim=requestAnimationFrame(tick)}
  tick()
 }catch(e){audioError()}
}
function pick(v,n){
 stop();voice=v;note=n;generate();render();play()
}
function render(){
 modal.lang=en?'en':'ko'
 $('article').classList.toggle('map',!!step)
 $('#try').hidden=!!step;$('#tracks').hidden=!step
 $('#cover').innerHTML=step?'Track<br>List':'Sound<br>Check'
 $('#close').setAttribute('aria-label',say('닫기','Close'));$('#lang').textContent=en?'KO':'EN'
 $('#try h1').textContent=say('같은 음, 세 가지 질감.','One note, three textures.')
 $('#try p').textContent=say('건반을 누르고 음색을 바꿔 들어보세요. 원본은 바뀌지 않아요.','Play a key and switch sounds. Your original track stays intact.')
 $('#patch').textContent='0'+(voice+1)+'  /  '+labels[voice].toUpperCase()
 $('#pitch').textContent=names(note)+'  ·  48 kHz'
 Array.from(keys.children).forEach((b,i)=>b.setAttribute('aria-pressed',i===note))
 Array.from($('.choice').children).forEach((b,i)=>{
  b.innerHTML='<small>0'+(i+1)+'</small>'+say(ko[i],labels[i])
  b.setAttribute('aria-pressed',i===voice)
 })
 $('#try .hint').innerHTML='<b>'+say('무료 체험','Free preview')+'</b>'+say('세 음색 모두 웹에서 쓸 수 있어요.','Play and edit all three sounds on the web.')
 modal.setAttribute('aria-label',say('음색 비교와 PRO 트랙 정보','Sound comparison and PRO tracks'))
 $('#next span').textContent=step?say('저장 전 점검으로 이동','Go to project check'):say('PRO로 옮길 트랙 확인','Review tracks for PRO')
 $('#back').textContent=step?say('음색 비교로 돌아가기','Back to sounds'):say('웹에서 계속 편집','Keep editing on the web')
 $('footer span').textContent=step?say('현재 프로젝트','Current project'):say('체험용 건반','Preview keyboard')
 $('#next').disabled=!!step&&!audio.tracks.length
 if(step)renderTracks()
 symbol()
}
function renderTracks(){
 const tracks=audio.tracks
 const midi=tracks.some(t=>t.synthMeta?.webScore)
 $('#tracks h1').textContent=say('PRO에서 이어갈 작업','What carries over to PRO?')
 $('#tracks p').textContent=!tracks.length?
  say('웹에서 음원을 넣거나 가상악기를 트랙으로 렌더하면 여기에 표시돼요.','Import audio or render an instrument track in the editor to see it here.'):
  midi?say('MIDI 트랙은 노트와 음색을 다시 편집할 수 있어요. 오디오 트랙은 편집한 상태로 옮겨요.','Revisit notes and sounds on MIDI tracks. Audio tracks retain the edits you made.'):
  say('원본 음원과 편집 정보를 함께 옮겨요.','Bring your source audio and edits together.')
 $('.meta span').textContent=String(tracks.length).padStart(2,'0')+(tracks.length===1?' TRACK':' TRACKS')+' / '+(audio.sampleRate/1000)+' kHz'
 $('#tracks .hint').textContent=say('프로젝트 저장에는 PRO 라이선스가 필요해요. 설치 버전에 따라 편집할 수 있는 음색이 달라요.','Saving a project requires a PRO license. Editable sounds vary by installed version.')
 const list=$('#list')
 list.replaceChildren()
 for(const [i,track] of tracks.entries()){
  const row=document.createElement('div'),score=track.synthMeta?.webScore
  row.className='row'
  row.innerHTML='<small></small><div><strong></strong><p></p></div><svg aria-hidden="true" preserveAspectRatio="none"><path fill="none"/></svg><b></b>'
  row.querySelector('small').textContent=String(i+1).padStart(2,'0')
  row.querySelector('strong').textContent=row.title=track.name
  row.querySelector('b').textContent=score?'MIDI':'AUDIO'
  row.querySelector('p').textContent=score?say('노트와 음색 설정','Notes and sound settings'):say('원본 음원과 편집 정보','Source audio and edits')
  const notes=score?.viView!=='drum'&&score?.midiNotes
  const hasNotes=notes?.length>0
  const path=row.querySelector('path')
  path.setAttribute('stroke',score?i%2?'#986537':'#c44912':'#52524e')
  path.setAttribute('stroke-width',hasNotes?'3':'2')
  path.setAttribute('d',hasNotes?scoreMarks(notes):waveform(track,audio,ui))
  row.querySelector('svg').setAttribute('viewBox',hasNotes?'0 0 96 34':'0 0 310 24')
  list.append(row)
 }
}
function audioError(){
 if(signal.aborted)return
 stop()
 $('#try .hint').textContent=say('브라우저의 소리 재생 설정을 확인해 주세요.','Check your browser audio settings.')
}
function show(n){
 stop();step=n;render();modal.scrollTop=0
 $(step?'#tracks h1':'#try h1').focus({preventScroll:true})
}
$('#next').onclick=()=>step?modal.close('check'):show(1)
$('#back').onclick=()=>step?show(0):modal.close()
$('#lang').onclick=()=>{en=!en;render()}
$('#close').onclick=()=>modal.close()
$('#listen').onclick=()=>playing?stop():play()
modal.addEventListener('keydown',e=>e.stopPropagation())
modal.addEventListener('cancel',e=>{if(step){e.preventDefault();show(0)}})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()},{signal})
return new Promise((resolve,reject)=>{
 function dispose(){
  controller.abort();stop();sounds.clear();modal.remove()
 }
 modal.addEventListener('close',()=>{dispose();resolve(modal.returnValue)},{once:true})
 try{
  generate();render()
  document.body.append(modal);modal.showModal()
  $('#try h1').focus({preventScroll:true})
 }catch(error){dispose();reject(error)}
})
}
