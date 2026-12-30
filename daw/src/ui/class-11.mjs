import {journal,recommend} from './class-log.mjs?v=11'
import {decodePart,startPair,excerpt,matchedPair} from './class-11-audio.mjs?v=11'

const logo=new URL('../../../intro/v8/logo.svg',import.meta.url)
const stylesheet=new URL('./class-11.css?v=11',import.meta.url)

// A journal retry can reuse this exact pair until the user edits or changes projects.
const lastPractice=new WeakMap()

export async function openVocal({qa,solo=false,hub,onCourse}){
 if(document.getElementById('class11'))return
 const engine=qa.engine,host=document.createElement('div')
 host.id='class11';host.translate=false
 const root=host.attachShadow({mode:'open'})
 root.innerHTML=`<link rel="stylesheet" href="${stylesheet}"><dialog aria-label="Vocal Mix">
 <div class="page"><header><button id="logo"><img src="${logo}" alt="Master Studio"><b>STUDIO CLASS</b></button>
 <nav></nav><aside><small>VOL. 11</small><button id="lang"></button><button id="quit">×</button></aside></header>
 <main></main><footer><small>MASTER STUDIO　/　BY ZUSTO</small><span></span></footer></div>
 <input id="file" type="file" hidden accept="audio/*,.wav,.mp3,.m4a,.flac"></dialog>`
 const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)],t=(ko,en)=>eng?en:ko
 const dialog=$('dialog')
 const loaded=new Promise((ok,fail)=>{$('link').onload=ok;$('link').onerror=fail})
 document.body.append(host)
 try{await loaded}catch(err){host.remove();throw err}
 let eng=qa.ui.lang==='en',step=0,track=0,demo=null,offset=0,busy=false,heard=[false,false],active=-1
 let closed=false,started=false,controls=[],watch,preview=false,choice=0
 const listeners=new AbortController(),options={signal:listeners.signal}
const arrow='<svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true"><path d="M1 10H24M15 1L24 10L15 19" stroke="currentColor" stroke-width="2.5" fill="none"/></svg>'
const files=[null,null],defaults=[0,8],practice=[-3,18]
let values=defaults.slice(),touched=[false,false],ctx,source,script,run=0,outputs=null
const length=()=>Math.min(8,duration()), num=x=>String(x).padStart(2,'0'),time=x=>{
 const n=Math.round(x*100)
 return num(Math.floor(n/6000))+':'+num(Math.floor(n/100)%60)+'.'+num(n%100)
}
const label=i=>i?t('보컬 리버브 전송','Vocal reverb send'):t('반주 페이더','Backing fader')
const value=(i,n=values[i])=>i?n+'%':(n>0?'+':'')+n.toFixed(1)+' dB'
const button=(id,what,cl='')=>`<button id="${id}" class="${cl}">${what}</button>`
const real=()=>started&&!preview
const duration=()=>real()?Math.min(...files.map(f=>f.buffer.duration)):24
const available=()=>!engine.tracks.length&&!qa.ui.importing&&!engine.recording&&!window.MS_RECORDER?.isRecording()

function retry(){
 const prev=lastPractice.get(engine)
 return solo && prev && prev.slot===journal.slot && !qa.ui.importing && !engine.recording &&
   !window.MS_RECORDER?.isRecording() && engine.tracks.length===2 &&
   engine.tracks.every((tr,i)=>prev.refs[i].has(tr)) && prev.params===engine.serializeParams()?prev:null
}
function release(){
 if(closed)return
 stop();endDemo();closed=true;watch?.disconnect();listeners.abort()
 controls.forEach(el=>{el.inert=false;el.classList.remove('control')})
 dialog.close();host.remove()
 if(real()){
   qa.renderTrackHeaders();qa.renderMixer();qa.renderInspector()
   qa.refreshAllDiagnostics()
 }
}
function close(){
 if(busy)return
 if(real()){
   release()
   if(qa.ui.mode==='simple')qa.setMode('guide')
   qa.toggleBottom(true)
   document.querySelector('[data-btab="mixer"]')?.click()
   document.querySelector('#mixerRack .ch-strip.selected')?.scrollIntoView({block:'nearest',inline:'nearest'})
 }else release()
}
dialog.oncancel=ev=>{ev.preventDefault();close()}
dialog.onkeydown=ev=>ev.stopPropagation()
dialog.onkeyup=ev=>ev.stopPropagation()
dialog.ondrop=ev=>{ev.stopPropagation();ev.preventDefault()}
dialog.ondragover=ev=>ev.preventDefault()
window.addEventListener('pagehide',release,options)
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();endDemo();if(step===1||step===2)update()}},options)
$('#quit').onclick=close
$('#logo').onclick=()=>{if(!busy){release();hub()}}
$('#lang').onclick=()=>{
 if(busy)return
 eng=!eng
 if((qa.ui.lang==='en')!==eng)document.getElementById('btnLang').click()
 draw()
}
function draw(){
 $('#logo').disabled=$('#lang').disabled=$('#quit').disabled=false
 stop();endDemo()
 watch?.disconnect()
 dialog.lang=eng?'en':'ko'
 dialog.classList.toggle('mute',!real())
 $('#quit').setAttribute('aria-label',t('닫기','Close'))
 $('#logo').title=t('전체 레슨','All lessons')
 $('#lang').textContent=t('EN','KO')
 $('nav').innerHTML=[t('트랙 준비','Tracks'),t('음량 균형','Balance'),t('공간감','Space'),t('비교 청취','Compare'),t('세션 기록','Review')].map((name,i)=>`<button class="${step===i?'on':''}" data-step="${i}" ${i>step?'disabled':''}><small>${num(i+1)}</small>${name}</button>`).join('')
 all('[data-step]').forEach(b=>b.onclick=()=>go(+b.dataset.step))
 $('footer span').textContent=real()?t('DAW에서 이어서 편집할 수 있어요.','Continue editing in the DAW.'):t('음원은 기기 안에서만 처리해요.','Audio stays on your device.')
 if(!step)home()
 else if(step===4)review()
 else work()
}
function go(i){
 stop();endDemo()
 if(i===step){if(step===1||step===2)update();return}
 if(i===0&&real()){release();hub();return}
 if(i===0){
   preview=false;started=false;controls=[];offset=0
   values=defaults.slice();touched=[false,false]
 }
 outputs=null;heard=[false,false];step=i
 draw();dialog.scrollTop=0
}
function hero(caption,number){
 return `<section class="art"><small><i></i>MIX SESSION　 /　 ${number}</small><div class="title">${caption}<em>.</em></div><div class="credit"><b>KX-16</b><small>STUDIO CLASS　®　VOL. 11</small></div></section>`
}
function home(){
 $('main').innerHTML=`<div class="spread">${hero('Vocal<br>Mix','01')}
 <section class="brief"><small><i></i> ${t('실전 레슨','HANDS ON')}　/　02 TRACKS</small>
 <h1>${t('반주에 묻힌 보컬을 <br>앞으로 꺼내요.','Bring the vocal <br>forward.')} </h1>
 <p>${t('반주를 살짝 내리고 목소리에 공간을 더해요. 같은 구간을 비교해 어떤 쪽에서 가사가 더 잘 들리는지 확인해 보세요.','Lower the backing track and add space to the voice. Compare the same passage and listen for clearer words.')}</p>
 <div class="files">${files.map((f,i)=>`<button data-track="${i}"><small>0${i+1}</small><span>${i?t('반주','Backing'):t('보컬','Vocal')}</span><b></b><strong>${f?'↗':'+'}</strong></button>`).join('')}</div>
 <p id="message" role="status">${t('시작점이 같은 두 파일을 넣어 주세요. 실습을 시작하면 DAW에 두 트랙이 생겨요.','Choose two files with the same start time. Starting adds both tracks to the DAW.')}</p>
 <div class="learner"><select id="learner" aria-label="${t('학습자','Learner')}">${['1','2','3'].map(n=>`<option value="${n}" ${n===journal.slot?'selected':''}>${t('학습자','Learner')} 0${n}</option>`).join('')}</select>
 <label><input id="save" type="checkbox" ${journal.state().keep&&!journal.state().temporary?'checked':''} ${journal.state().temporary?'disabled':''}> ${journal.state().temporary?t('이번 창에만 기록','Session only'):t('학습 기록 기억하기','Remember progress')}</label></div>
 ${button('begin',(files.every(Boolean)?t('내 트랙으로 시작','Start with my tracks'):t('무음으로 둘러보기','Explore without audio'))+arrow,'primary')}
 </section></div>`
 $('#learner').onchange=e=>{journal.select(e.target.value);solo=false;home()}
 $('#save').onchange=e=>{journal.remember(e.target.checked);home()}
 const saved=retry()
 if(!available()&&!saved){
   $('.files').hidden=true
   $('#message').textContent=t('기존 작업은 이 창에 그대로 두고 새 탭에서 두 트랙 실습을 시작해요.','Keep your current project here and start the two-track lesson in a new tab.')
   const link=document.createElement('a')
   link.href='./?lesson=1&course='+(solo?'vocal-solo':'vocal')+'&student='+journal.slot
   link.id='newClass';link.target='_blank';link.rel='noopener';link.className='primary'
   link.innerHTML=t('새 탭에서 실습 시작','Open lesson in new tab')+arrow
   $('#begin').replaceWith(link)
   return
 }
 if(saved){
   $('.files').hidden=true
   $('#message').textContent=t('방금 사용한 두 트랙으로 다시 해요. 시작하면 반주 음량과 보컬 SEND만 처음 값으로 돌아가요.','Retry with the same tracks. Starting resets just the backing level and the vocal send.')
   $('#begin').innerHTML=t('같은 트랙으로 힌트 없이 다시','Retry without hints')+arrow
 }
 all('[data-track]').forEach((b,i)=>{
   b.querySelector('b').textContent=files[i]?.name??t('파일 선택','Choose file')
   b.onclick=()=>{track=i;$('#file').click()}
 })
 const count=files.filter(Boolean).length
 if(count===1){
   $('#begin').textContent=files[0]?t('반주 파일 선택','Choose backing'):t('보컬 파일 선택','Choose vocal')
   $('#begin').onclick=()=>all('[data-track]')[files[0]?1:0].click()
 }else $('#begin').onclick=async()=>{
   if(busy)return
   preview=!count&&!saved
   block(t('트랙을 준비하고 있어요.','Preparing your tracks.'))
   try{
     if(!preview){
       if(saved){
         if(retry()!==saved)throw Error('changed')
         engine.stop()
         engine.tracks.forEach((tr,i)=>{files[i]={track:tr,buffer:tr._audioBuf}})
         offset=saved.offset
         qa.renderMixer()
       }else await startPair(qa,files)
       if(closed)return
       ctx=engine.ensureContext()
       const [vocal,backing]=engine.tracks
       // Move the existing controls, including their native DAW handlers, into the lesson.
       controls=[document.querySelector(`#mixerRack [data-track-id="${backing.id}"] .v-fader-wrap`),
                 document.querySelector(`#mixerRack [data-knob="auxReverb_${vocal.id}"]`)]
       if(!controls.every(Boolean))throw Error('mixer')
     }else{
       offset=8
       controls=[qa.createVerticalFader(0,()=>{},()=>{}),
         qa.createKnob({id:'preview-send',min:0,max:100,step:1,value:8,defaultValue:8,label:'SEND'})]
       controls[1].onkeydown=e=>{
        if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();controls[1]._setValue(values[1]+(e.key==='ArrowUp'?1:-1))}
       }
     }
     started=true;busy=false
     if(saved)reset([0,1])
     go(1)
   }catch{
     busy=false
     if(!closed){home();$('#message').textContent=t('트랙을 열지 못했어요. 현재 DAW 작업을 확인해 주세요.','Check the current DAW session and try again.')}
   }
 }
}
function block(text){
 busy=true
 $('#message').textContent=text
 all('button,select,#save').forEach(b=>b.disabled=true)
}
function unblock(){
 busy=false
 draw()
}
$('#file').onchange=async e=>{
 const f=e.target.files[0];e.target.value=''
 if(!f||busy||started)return
 files[track]=null
 block(t('음원을 읽고 있어요.','Reading audio.'))
 try{
  files[track]=await decodePart(engine,f,track)
  if(!closed)unblock()
 }catch{
  if(closed)return
  unblock()
  $('#message').textContent=t('0.5초 이상 재생되는 음원을 다시 선택해 주세요.','Choose a playable audio file at least half a second long.')
 }
}
function wave(index){
 const a=files[index]?.buffer, data=real()?a.getChannelData(0):null
 const right=data&&a.numberOfChannels>1?a.getChannelData(1):data
 const span=length()/640
 let path='',seed=index+318
 function noise(){seed=seed*16807%2147483647;return seed/2147483647}
 for(let i=0;i<640;i++){
  let y=0
  if(data){
   const n=Math.floor((offset+i*span)*a.sampleRate)
   for(let j=0;j<a.sampleRate*span;j++)y=Math.max(y,Math.abs(data[n+j]||0),Math.abs(right[n+j]||0))
   y=19*Math.min(1,y*1.25)
  }else{
   const u=i%80
   y=index?(6+13*Math.exp(-u%20/3)+3*Math.sin(i*.1))*(.4+.6*noise()):18*(.35+.65*noise())*Math.abs(Math.sin(i*.036))*Math.abs(Math.cos(i*.011))**.6
  }
  path+='M'+i+' '+(20-y).toFixed(1)+'V'+(20+y).toFixed(1)
 }
 return `<svg viewBox="0 0 640 40" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" stroke="currentColor" stroke-width=".88"/></svg>`
}
function slider(i){
 return `<div class="unit ${step===i+1&&!solo?'focus':''} ${i?'send':'level'}">
 <div class="strip"><span class="thumb"></span><div><small>CH 0${i?1:2}</small><b>${i?t('보컬','Vocal'):t('반주','Backing')}</b></div><span class="read"></span></div>
 <div class="hardware"><div class="meter"><div></div></div></div>
 <small class="engraved">${i?'SEND　/　REVERB':'FADER　/　LEVEL'}</small></div>`
}
function playLabel(){
 return '<span class="triangle"></span>'+(step===3?t('A 재생','Play A'):t('구간 재생','Play loop'))
}
function work(){
 $('main').innerHTML=`<div class="bench"><div class="desk">
 <div class="metal"><i></i><strong>KX-16</strong><small>MASTER STUDIO DAW</small><small>CH　01 / 02</small><i></i></div>
 <div class="lcd"><div class="head"><small>${real()?'AUDIO':'PREVIEW　/　'+t('무음','MUTED')}</small><small id="clock">${time(offset)} — ${time(offset+length())}</small></div>
 <div class="waveLanes"><small>01　VOC</small>${wave(0)}<small>02　BKG</small>${wave(1)}<div id="line"></div></div></div>
 <div class="transport">${button('play',playLabel())}
 <small>${t('시작점','START')}</small><input type="range" aria-label="${t('구간 시작점','Loop start')}" id="seek" min="0" max="${duration()-length()}" step="0.1" value="${offset}" ${duration()<=8?'disabled':''}></div>
 <div class="console">${slider(0)}${slider(1)}</div></div>
 <section class="guide"><div class="black"><small><i></i>${solo?'SOLO PRACTICE':'STUDIO CLASS'}</small><small>0${step}　/　03</small></div>
 <div class="copy">${step===3?compare():coach()}</div></section></div>`
 $('#play').onclick=()=>active>=0?stop():play(step===3?0:2)
 $('#seek').oninput=e=>{
  stop();offset=Math.min(duration()-length(),+e.target.value);outputs=null;heard=[false,false]
  $('.waveLanes').querySelectorAll('svg').forEach((svg,i)=>svg.outerHTML=wave(i))
  $('#clock').textContent=time(offset)+' — '+time(offset+length());if(step===3)refreshCompare()
 }
 mountControls()
 if(step===3){
  all('[data-take]').forEach((b,i)=>b.onclick=()=>play(i))
  all('[data-vote]').forEach((b,i)=>b.onclick=()=>{
    if(!heard.every(Boolean)||closed)return
    choice=i
    if(real())journal.record('vocal',solo?2:1,'compared',{
      solo,choice,backing:values[0],send:values[1],start:offset,end:offset+length()
    })
    go(4)
  })
  refreshCompare()
 }else{
  if($('#demo'))$('#demo').onclick=demonstrate
  $('#next').onclick=()=>go(step+1)
  $('#restore').onclick=()=>reset([step-1])
 }
 update()
}
function coach(){
 const i=step-1
 return `<small class="route">${solo?'BY EAR':i?'01　VOCAL　/　SEND':'02　BACKING　/　FADER'}</small>
 <h2>${solo?(i?t('목소리에 깊이를 <br>더해 보세요.','Give the vocal <br>some depth.'):t('가사가 들리도록 <br>균형을 잡아 봐요.','Balance the mix <br>by ear.')):(i?t('보컬의 SEND를 <br>올려 보세요.','Turn up the <br>vocal send.'):t('반주 페이더를 <br>3 dB 내려요.','Lower the backing <br>by 3 dB.'))}</h2>
 <p>${solo?t('같은 구간을 반복해서 듣고 내 귀로 결정해요.','Loop the passage and decide by ear.'):i?t('마지막 음절이 끝날 때 잔향을 들어 보세요. 다음 단어를 덮으면 조금 줄여요.','Listen to the tail of each word. Pull back if it obscures the next one.'):t('보컬을 키우지 않고도 단어의 첫소리가 또렷해지는 지점을 찾아요.','Listen for the start of each word to come through without raising the vocal.')}</p>
 ${solo?'':`<div class="target"><span>${t('현재','Now')}<b id="now"></b></span>${arrow}<span>${t('연습값','Practice')}<b>${value(i,practice[i])}</b></span></div>`}
 <div id="tip" role="status"></div>
 <div class="actions">${button('restore',t('조절 전으로 복원','Reset control'),'reset')}
 ${solo?'':button('demo',t('시범 보기','Watch demo')+'<span class="triangle"></span>','secondary')}
 ${button('next',(i?t('같은 구간 비교','Compare takes'):t('보컬에 공간 더하기','Add vocal space'))+arrow,'primary')}</div>`
}
function display(i,v){
 if(i)controls[1]._setValue(v)
 else controls[0]._setDb(v)
}
function mountControls(){
 controls.forEach((el,i)=>{
   el.classList.add('control')
   el.setAttribute('aria-label',label(i))
   el.inert=step===3
   $('.'+(i?'send':'level')+' .hardware').prepend(el)
 })
 if(!$('.dialnames')){
   controls[1].insertAdjacentHTML('beforeend','<div class="dialnames"><small>0</small><small>100%</small></div>')
   const rail=$('.v-fader-track')
   for(const db of [6,0,-6,-12,-24,-60]){
     const mark=document.createElement('span')
     mark.textContent=db===-60?'−∞':db>0?'+'+db:db
     mark.style.bottom=window.MS_AUDIO.dbToFaderPos(db)*100+'%'
     rail.append(mark)
   }
 }
 if(step===3)return
 // A knob may be turned by pointer, keyboard, direct entry or a double-click.
 // Read the actual track after the DAW subscriber has applied the change.
 watch=new MutationObserver(changes=>{
   if(closed||demo||step===3)return
   for(const el of new Set(changes.map(x=>x.target))){
     const i=controls.indexOf(el)
     if(i===-1)continue
     const n=real()?(i?Math.round(engine.tracks[0].auxReverb*1000)/10:engine.tracks[1].faderDb):+el.getAttribute('aria-valuenow')
     if(n===values[i])continue
     values[i]=n
     if(i===step-1)touched[i]=n!==defaults[i]
     else touched[i]=false
     outputs=null
     update(i)
   }
 })
 for(const el of controls)watch.observe(el,{attributes:true,attributeFilter:['aria-valuenow']})
}
function reset(indices){
 stop();endDemo()
 for(const i of indices){
   values[i]=defaults[i];touched[i]=false
   display(i,values[i])
   if(real()){
     if(i){engine.tracks[0].auxReverb=values[1]/100;controls[i]._syncSend()}
     else engine.setTrackFader(engine.tracks[1].id,values[0])
   }
 }
 if(real()){
   engine.pushHistory('Vocal Mix · Reset')
   qa.renderTrackHeaders();qa.renderInspector()
 }
 outputs=null;heard=[false,false]
 if(step===1||step===2)update()
}
function update(which){
 controls.forEach((el,i)=>{
   const box=el.closest('.unit')
   box.querySelector('.read').textContent=value(i)
   box.style.setProperty('--rot',values[1]*2.7+'deg')
   el.inert=!!demo||step===3
 })
 if(source?.live)source.live()
 if(step===3)return
 const i=step-1
 if($('#now'))$('#now').textContent=value(i)
 const ready=touched[i]&&!demo&&(i===0||values[0]!==defaults[0])
 $('#next').disabled=!ready
 if($('#demo'))$('#demo').disabled=!!demo
 $('#play').disabled=!!demo
 $('#tip').textContent=demo?t('시범이 끝나면 원래 값으로 돌아가요.','The control resets after this demo.'):
 i===1&&values[0]===defaults[0]?t('음량 균형 단계에서 반주를 다시 맞춰요.','Revisit Balance to adjust the backing.'):
 !solo&&which!=null&&which!==i?t('다른 조절기를 움직였어요. ','You moved a different control. ')+label(i):
 ready?(values[i]===practice[i]&&!solo?t('연습값에 도착했어요. 소리를 확인해 보세요.','Practice value reached. Listen again.'):t('변화를 듣고 원하는 값으로 정해요.','Listen and choose your own setting.')):
 solo?t('직접 움직여 보고 다음으로 넘어가요.','Adjust by ear to continue.'):
 i?t('오른쪽 노브를 잡고 위로 끌어요.','Drag the right knob up.'):t('왼쪽 은색 손잡이를 아래로 끌어요.','Drag the silver handle down.')
}
function endDemo(){
 if(!demo)return
 cancelAnimationFrame(demo.id)
 values=demo.before
 display(step-1,values[step-1])
 demo=null
}
function demonstrate(){
 if(demo)return
 stop()
 demo={before:values.slice(),start:performance.now()}
 update()
 function tick(ts){
   if(!demo)return
   const p=(ts-demo.start)/1000,i=step-1
   if(p>2){endDemo();update();return}
   const v=demo.before[i]+(practice[i]-demo.before[i])*Math.min(1,Math.max(0,p))
   values[i]=i?Math.round(v):Math.round(v*2)/2
   display(i,values[i]);update()
   demo.id=requestAnimationFrame(tick)
 }
 demo.id=requestAnimationFrame(tick)
}
function compare(){
 return `<small class="route">A / B　　${real()?'RMS MATCH':'SILENT PREVIEW'}</small>
 <h2>${t('어느 쪽에서 가사가 <br>더 잘 들리나요?','Where do the words <br>sound clearer?')}</h2>
 <p>${real()?t('같은 구간의 평균 신호 레벨을 맞췄어요. 단어의 시작과 끝에 집중해 보세요.','RMS levels are matched. Focus on the beginning and end of each word.'):t('무음으로 비교 순서를 체험해요. 두 파일을 넣으면 소리를 들으며 비교할 수 있어요.','Silent walkthrough. Add both files to listen to the comparison.')}</p>
 <div class="takes">${[t('조절 전','Original'),t('내 믹스','My mix')].map((s,i)=>`<button data-take="${i}"><b>${'AB'[i]}<em>.</em></b>${s}<span class="triangle"></span></button>`).join('')}</div>
 <div id="tip" role="status"></div><div class="actions votes">${['A','B',t('비슷해요','Similar')].map((s,i)=>`<button data-vote="${i}">${s}</button>`).join('')}</div>`
}
function refreshCompare(){
 const done=heard.every(Boolean)
 all('[data-take]').forEach((b,i)=>{b.classList.toggle('done',heard[i]);b.classList.toggle('playing',active===i)})
 all('[data-vote]').forEach(b=>b.disabled=!done)
 $('#tip').textContent=done?t('내 귀에 더 잘 들린 쪽을 선택해요.','Choose the clearer take.'):t('A와 B를 한 번씩 끝까지 재생해요.','Play both A and B through to the end.')
}
function review(){
 $('main').innerHTML=`<div class="spread">${hero('Session<br>Notes','02')}
 <section class="brief"><small><i></i> ${real()?t('세션 기록','SESSION NOTES'):t('무음 체험 · 예시 기록','SILENT PREVIEW')}</small>
 <h1>${choice===1&&solo?t('이제 좌우 배치를 <br>연습해 볼까요?','Try placing the tracks <br>in stereo.'):choice===1?t('이번엔 힌트 없이 <br>해 볼까요?','Ready to mix <br>without hints?'):t('음량부터 다시 <br>맞춰 볼까요?','Try the balance <br>once more.')} </h1>
 <p>${t('청취 선택은 취향의 기록이에요. 수치보다 목소리와 반주가 함께 들리는지 확인해요.','This choice reflects your preference. Listen to how the voice and backing sit together.')}</p>
 <div class="files">${[0,1,2].map(i=>`<div class="record"><small>0${i+1}</small>${i===2?t('청취 선택','Choice'):label(i)}<b>${i===2?['A','B',t('비슷해요','Similar')][choice]:value(i,defaults[i])+'　→　'+value(i)}</b></div>`).join('')}</div>
 ${button('again',t('힌트 없이 다시','Retry without hints')+arrow,'primary')}
 <div class="footlinks">${button('help',t('안내와 함께 복습','Repeat with hints'),'reset')}
 ${real()?button('journal',t('학습 기록','Journal'),'reset')+button('edit',t('DAW에서 이어서 편집','Edit in DAW'),'reset'):button('startOver',t('내 음원 넣기','Add my audio'),'reset')}</div>
 </section></div>`
 for(const id of ['again','help'])$('#'+id).onclick=()=>{
   reset([0,1]);solo=id==='again';go(1)
 }
 if(!real()){
   $('#startOver').onclick=()=>{solo=false;go(0)}
   return
 }
 $('#journal').onclick=()=>{
   lastPractice.set(engine,{slot:journal.slot,offset,params:engine.serializeParams(),
     refs:engine.tracks.map(tr=>new WeakSet([tr]))})
   release();hub('history')
 }
 $('#edit').onclick=close
 const code=recommend(journal.state().rows)
 if(code==='vocal-solo'){
   $('#again').prepend(t('다음 추천　/　','Up next　/　'))
 }else{
   const name=code==='pan'?t('좌우 배치','Panning'):t('두 트랙 균형','Track balance')
   $('#again').insertAdjacentHTML('beforebegin',button('suggest',t('다음 추천　/　','Up next　/　')+name+arrow,'primary'))
   $('#again').className='secondary'
   $('#suggest').onclick=()=>{release();onCourse(code,1)}
 }
}
function stop(){
 run++;cancelAnimationFrame(script);active=-1
 source?.stop();source=null
 $('#line')?.style.setProperty('--play','0%')
 if($('#play'))$('#play').innerHTML=playLabel()
 dialog.classList.remove('playing')
 all('.meter div').forEach(m=>m.style.height='')
 if($('.takes'))refreshCompare()
}
async function play(i){
 if(demo||closed)return
 stop()
 const id=run,current=()=>!closed&&run===id
 try{
   active=i
   if($('.takes'))refreshCompare()
   $('#play').innerHTML='<span class="square"></span>'+t('정지','Stop')
   if(real()){
     await ctx.resume()
     if(!current())return
     if(i===2){
       const graph=excerpt(engine,offset,length(),values)
       source={stop:()=>graph.stop(),graph,live(){
         graph.tracks[0].auxReverb=values[1]/100
         graph.setTrackFader(graph.tracks[1].id,values[0])
       }}
       await graph.play()
       if(!current())return
       if(!graph.playing)throw Error('play')
     }else{
       if(!outputs){
         $('#tip').textContent=t('같은 구간을 렌더링하고 음량을 맞추고 있어요.','Matching both takes at the same level…')
         const pair=await matchedPair(engine,offset,length(),defaults,values,current)
         if(!current())return
         outputs=pair
         refreshCompare()
       }
       const node=ctx.createBufferSource(),volume=ctx.createGain()
       volume.gain.value=outputs[i].gain
       node.buffer=outputs[i].buffer
       node.connect(volume).connect(ctx.destination)
       source={start:ctx.currentTime,stop(){
         node.onended=null;node.stop();volume.disconnect()
       }}
       node.onended=()=>{if(current()){heard[i]=true;stop()}}
       node.start()
     }
   }
   dialog.classList.add('playing')
   const start=performance.now(),meters=all('.meter div')
   function frame(ts){
     if(!current())return
     let ratio
     if(!real())ratio=(ts-start)/2000
     else if(source.graph){
       const graph=source.graph
       ratio=graph.getCurrentTime()/length()
       graph.sampleMeters()
       for(let k=0;k<2;k++)meters[k].style.height=Math.min(100,graph.tracks[1-k].vuLevel*100)+'%'
     }else ratio=(ctx.currentTime-source.start)/length()
     if(!real()&&i===2)ratio%=1
     $('#line').style.setProperty('--play',Math.min(100,Math.max(0,ratio*100))+'%')
     if(!real()&&ratio>=1){heard[i]=true;stop();return}
     script=requestAnimationFrame(frame)
   }
   script=requestAnimationFrame(frame)
 }catch(error){
   if(!current())return
   stop()
   $('#tip').textContent=error.message==='quiet'?t('소리가 있는 구간으로 시작점을 옮겨 주세요.','Choose a passage with audible sound.'):t('재생을 시작할 수 없어요. 다시 시도해 주세요.','Playback failed. Try again.')
 }
}
dialog.showModal()
draw()
}
