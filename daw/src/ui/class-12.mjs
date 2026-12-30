import {journal} from './class-log.mjs?v=12'
import {decodePart,startPair} from './class-11-audio.mjs?v=11'
import {findPassage,diagnose,pairBuffers,printComparison} from './class-12-audio.mjs?v=12'

export async function openCoach({qa,hub,course='coach'}){
 if(document.getElementById('class12'))return
 const {engine}=qa,pro=window.MS_PRO_UI
 const host=document.createElement('div')
 host.id='class12';host.translate=false
 const root=host.attachShadow({mode:'open'})
 const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)]
 const logo=new URL('../../../intro/v8/logo.svg',import.meta.url)
 const css=new URL('./class-12.css?v=12',import.meta.url)
 root.innerHTML=`<link rel="stylesheet" href="${css}"><dialog class="shell" aria-label="Mix Coach">
 <div class="page"><header><button id="logo" aria-label="Studio Class"><img src="${logo}" alt="Master Studio"><b>STUDIO CLASS</b></button>
 <nav></nav><aside><small>VOL. 12</small><button id="files"></button><button id="lang"></button><button id="quit">×</button></aside></header>
 <main></main><footer><small>MASTER STUDIO　/　BY ZUSTO</small><span></span></footer></div>
 <dialog id="tracks"></dialog></dialog>`
 const shell=$('.shell')
 const loaded=new Promise((ok,fail)=>{$('link').onload=ok;$('link').onerror=fail})
 document.body.append(host)
 try{await loaded}catch(err){host.remove();throw err}
 engine.stop()
 let original,analysis,control,placeholder,observer,busy=false,answered=false,dirty=false,byEar=false
 const listeners=new AbortController(),opts={signal:listeners.signal}
 let preferred=course.includes('comp'),solo=course.endsWith('solo')
 const namedCourse=course!=='coach'

const t=(a,b)=>en?b:a
const arrow='<svg viewBox="0 0 32 24" aria-hidden="true"><path d="M0 12H30M19 1L30 12L19 23" fill="none" stroke="currentColor" stroke-width="2.8"/></svg>'
const dot=label=>`<small class="dot">${label}</small>`
const action=(text,id='go')=>`<button class="action" id="${id}">${text}${arrow}</button>`
const links=(a,b)=>`<div class="links"><button id="back">${a}</button><button id="other">${b}</button></div>`
let step=0,en=qa.ui.lang==='en',compress=false,hints=true,setting=0,demo=0,inputs=[],offset=42,order=1,heard=[false,false],choice=2
let ctx,source,gen=0,anim,prints,pre=null
const actual=()=>inputs.length===2,span=()=>actual()?Math.min(...inputs.map(x=>x.duration)):144
const length=()=>Math.min(span(),8)
const clock=s=>{
 const n=Math.round(s*100),pad=v=>String(v).padStart(2,'0')
 return pad(Math.floor(n/6000))+':'+pad(Math.floor(n/100)%60)+(n%100?'.'+pad(n%100):'')
}
const region=()=>clock(offset)+' – '+clock(offset+length())
const sign=v=>(v>0?'+':'')+v.toFixed(1).replace('-','−')
const base=()=>compress?(original?.comp.thresholdDb??-16):(original?.eq??0)
function target(){
 if(compress){
   const suggested=Math.max(-34,Math.min(-6,Math.round((analysis?.voice.loud??-16)-4)))
   return suggested===base()?suggested-1:suggested
 }
 if(base()<=-3)return -1.5
 return Math.min(0,base())-(analysis?.overlap===false ? .8 : 1.5)
}
const current=()=>compress?engine.tracks[0].comp.thresholdDb:engine.tracks[1].eq[5].gainDb
const adjusted=()=>setting!==base()
const excessive=()=>compress?(analysis?
   ((analysis.voice.loud-setting)*(1-1/engine.tracks[0].comp.ratio)>7 ||
     (setting< -26 && analysis.voice.peak>setting+8) ||
     (prints&&prints[0].metric-prints[1].metric>5)):
   setting< -26):
   (Math.abs(setting-base())>3||Math.abs(setting)>4)
function analyze(){
 if(!actual())return
 analysis=diagnose(inputs,offset,length(),engine.tracks[1].eq[5],engine.tracks)
 preferred=namedCourse?course.includes('comp'):analysis.compression
}
function adopt(data,position=findPassage(data)){
 inputs=data
 const [vocal,bed]=engine.tracks
 original={eq:bed.eq[5].gainDb,comp:{on:vocal.comp.on,thresholdDb:vocal.comp.thresholdDb}}
 offset=position
 ctx=engine.ensureContext()
 analyze()
 compress=preferred;setting=current();hints=!solo;invalidate()
}
const unit=()=>compress?'THR':'EQ　06'
const play=()=>`<button class="play" aria-label="${t('구간 재생','Play excerpt')}"></button>`
const poster=(title,tag,cl='')=>`<section class="portrait ${cl}"><div class="tag"><small>${tag}</small></div><div class="cover">${title}<span>.</span></div><div class="line"><b>KX-16</b><small>PERSONAL ENGINEERING　 /　12</small></div></section>`
function draw(){
 stop();endDemo()
 unmount()
 shell.lang=en?'en':'ko'
 $('#quit').ariaLabel=t('DAW로 돌아가기','Return to DAW')
 $('#lang').textContent=t('EN','KO')
 $('#files').textContent=t('내 음원','My tracks')
 $('nav').innerHTML=[t('오늘의 레슨','My lesson'),t('직접 조작','Hands on'),t('비교 청취','Blind A/B'),t('연습 노트','Review')].map((v,i)=>`<button data-page="${i}" class="${step===i?'on':''}"><small>0${i+1}</small>${v}</button>`).join('')
 all('nav button').forEach((b,i)=>b.onclick=()=>go(i))
 $('footer span').textContent=actual()?t('내 음원 · 기기 내 처리','On-device audio'):t('무음 체험 · 기록되지 않아요','Silent preview · Not saved')
 ;[home,bench,listen,notes][step]()
 all('.play').forEach(b=>b.onclick=()=>playback(1,b))
}
function go(i){
 stop();endDemo()
 if(i===step&&i!==0){if(i===1)paint();return}
 if(i>1&&(!adjusted()||analysis?.quiet||step===0))i=1
 if(i===3&&!answered)i=2
 if(i===2&&answered)invalidate()
 if(i===1&&step===0){
   byEar=false;compress=preferred
   if(!actual())setting=base()
 }
 if(i===1&&actual())setting=current()
 step=i;draw();shell.scrollTop=0
}
function changeCourse(next){
 stop();endDemo()
 unmount()
 byEar=false;preferred=compress=next;setting=actual()?current():base();hints=!solo;invalidate();go(1)
}
function invalidate(){
 answered=false;prints=null;heard=[false,false];choice=2;order=Math.random()<.5?0:1
}
function wave(i,w=640,full=false){
 const data=actual()?inputs[i]:null
 let path='',seed=i+80
 for(let x=0;x<w;x++){
   let y=0
   if(data){
     const a=full?0:offset,s=full?span():length()
     const first=Math.floor((a+x*s/w)*data.sampleRate),last=Math.floor((a+(x+1)*s/w)*data.sampleRate)
     const skip=Math.max(1,Math.floor((last-first)/150))
     for(let c=0;c<data.numberOfChannels;c++){
       const arr=data.getChannelData(c)
       for(let j=first;j<last;j+=skip)y=Math.max(y,Math.abs(arr[j]||0))
     }
     y=Math.min(1,1.45*y)
   }else{
     seed=seed*16807%2147483647
     y=(.34+.66*seed/2147483647)*(i?(.55+.45*Math.exp(-(x%29)/6)):(.12+.88*Math.pow(Math.abs(Math.sin(.024*x+.6)*Math.cos(.051*x)),.53)))
     if(full)y*=.68+.32*Math.sin(.018*x)
   }
   const h=(y*47).toFixed(1)
   path+='M'+x+' '+(50-h)+'v'+2*h
 }
 return `<svg class="wf" viewBox="0 0 ${w} 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" stroke="${i?'#ecad74':'#8bdcce'}" stroke-width=".82"/></svg>`
}
function home(){
 $('main').innerHTML=`<div class="spread">${poster('Mix<br>Coach','01　/　PERSONAL SESSION')}
 <section class="brief"><div class="cap">${dot(t('학습자 ','LEARNER ')+'0'+journal.slot+'　/　'+(actual()?t('내 음원','MY TRACKS'):t('믹스 코치','MIX COACH')))}<small>01　/　04</small></div>
 <h1>${actual()?t('목소리와 반주가 <br>겹치는 곳을 골라요.','Pick a passage <br>to work on.'):t('반주에 묻힌 첫마디를 <br>찾아볼까요?','Can you hear the <br>first word?')}</h1>
 <p id="summary" role="status"></p>
 <div class="card"><div class="row">${play()}<b>${actual()?t('연습 구간','Practice excerpt'):t('예시 구간 · 무음','Silent preview')}</b><small id="timer">${region()}</small></div>
 <div class="panel overview" tabindex="0" role="slider" aria-label="${t('구간 선택','Loop start')}">${wave(0,480,true)}<div id="sel"></div></div><div class="time"><small>00:00</small><small>${t('파형을 눌러 구간 이동','SELECT A PASSAGE')}</small><small>${clock(span())}</small></div></div>
 ${action('')}
 ${links(t('이전 레슨 기록','Previous session'),t('다른 연습 · 보컬 압축','Try vocal compression'))}</section></div>`
 const field=$('.overview')
 function locate(seconds){
   stop()
   offset=Math.max(0,Math.min(span()-length(),Math.round(seconds*4)/4))
   analyze()
   const msg=$('#summary')
   const name=comp=>comp?t('보컬 압축','Vocal compression'):t('반주 EQ','Backing EQ')
   msg.textContent=t('시작점이 같은 보컬과 반주를 넣어 보세요. 두 소리가 함께 들리는 구간에서 EQ와 컴프레서를 직접 조절해요.','Load aligned vocal and backing tracks to practice using the EQ and compressor.')
   if(actual()){
     const {quiet,voice,backing,overlap}=analysis
     const freq=engine.tracks[1].eq[5].freq/1000
     const gap=sign(backing.band-voice.band)
     msg.textContent=quiet?t('한 트랙이 너무 조용해요. 두 트랙이 함께 들리는 구간을 골라요.','Pick a passage where both tracks are audible.'):
       t(`보컬 강약 차이 ${voice.spread.toFixed(1)} dB · ${freq} kHz에서 보컬 대비 반주 ${gap} dB. `,`Vocal level spread ${voice.spread.toFixed(1)} dB · Backing vs. vocal at ${freq} kHz ${gap} dB. `)+
       (preferred?t('큰 음절과 작은 음절이 어떻게 들리는지 비교해요.','Compare loud and soft syllables.'):
       overlap?t('반주를 살짝 줄이면 가사가 또렷해지는지 들어요.','Try a slight cut and listen for clearer words.'):t('가사가 이미 잘 들리면 처음 소리를 유지해도 좋아요.','If the words are clear, you can keep the original.'))
   }
   $('#go').innerHTML=(actual()?name(preferred)+(solo?t(' · 힌트 없이',' · By ear'):t(' 연습 시작',' practice')):t('보컬과 반주 넣기','Load both tracks'))+arrow
   if(!actual()){
     const last=journal.state().rows[0]
     if(last?.id==='vocal'&&last.choice===2)msg.textContent=t('지난 보컬 믹스에서 두 버전이 비슷하게 들렸어요. 이번에는 반주의 6번 점으로 목소리가 들릴 자리를 내 봐요.','Your last vocal mixes sounded similar. Try making space for the voice with point 6.')
   }
   $('#other').textContent=actual()?name(!preferred):t('무음으로 둘러보기','Silent preview')
   $('#go').disabled=$('#other').disabled=!!analysis?.quiet
   invalidate()
   $('#sel').style.cssText='position:absolute;top:0;height:100%;border:2px solid #ff702b;background:#ff601d50;left:'+offset/span()*100+'%;width:'+length()/span()*100+'%;min-width:4px;box-shadow:0 0 0 2000px #0b0f0f36'
   $('#timer').textContent=region();$('.card b').textContent=actual()||offset!==42?t('연습 구간','Practice excerpt'):t('예시 구간 · 무음','Silent preview')
   field.setAttribute('aria-valuenow',offset);field.setAttribute('aria-valuemax',span()-length())
 }
 locate(offset)
 field.onclick=e=>locate((e.clientX-field.getBoundingClientRect().left)*span()/field.clientWidth-length()/2)
 field.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')locate(offset+(e.key==='ArrowLeft'?-1:1))}
 $('#go').onclick=()=>actual()?changeCourse(preferred):openTracks()
 $('#other').onclick=()=>{solo=false;changeCourse(actual()?!preferred:preferred)}
 $('#back').onclick=()=>release('history')
}
const record=(title,v)=>`<div class="row"><span>${title}</span><b>${v}</b></div>`
const rows=()=>`<div class="lanes">${[t('보컬','Vocal'),t('반주','Backing')].map((s,i)=>`<div class="track ${(compress?!i:i)?'mark':''}"><small>0${i+1}</small>${s}</div><div class="panel">${wave(i)}</div>`).join('')}</div>`
function bench(){
 const comp=actual()?engine.tracks[0].comp:{ratio:2.5,attackMs:18,releaseMs:100}
 const band=actual()?engine.tracks[1].eq[5]:{freq:3200,q:1.4}
 const route=compress?t('01 보컬　/　EQ·컴프　/　THR','01 VOCAL　/　EQ·COMP　/　THR'):t('02 반주　/　EQ·컴프　/　6번 점','02 BACKING　/　EQ·COMP　/　POINT 6')
 $('main').innerHTML=`<div class="bench"><section class="desk">
 <div class="chrome"><i></i><b>KX-16</b><small>MASTER STUDIO DAW</small><small>CHANNEL STRIP　/　${compress?'01':'02'}</small><i></i></div>
 ${rows()}
 <div class="transport">${play()}<b>${t('구간 듣기','Play excerpt')}</b><small>${actual()?'LOCAL':'PREVIEW'}</small><span class="mono">${region()}</span></div>
 <div class="rack"><div class="plate"><b>${compress?'VCA Compressor':'8-Band Parametric EQ'}</b><small>${compress?'01　VOCAL':'02　BACKING'}</small></div>
 <div id="graph"></div><div class="legend">${(compress?['RATIO','ATTACK','THR','RELEASE']:['BAND','FREQ','GAIN','Q']).map((v,i)=>`<span><small>${v}</small><b>${(compress?[comp.ratio+' : 1',comp.attackMs+' ms','',comp.releaseMs+' ms']:['06',band.freq/1000+' kHz','',band.q.toFixed(2)])[i]}</b></span>`).join('')}</div></div></section>
 <section class="guide"><div class="row">${dot('MIX COACH　/　02')}<button id="hint">${hints?t('힌트 숨기기','Hide hints'):t('힌트 보기','Show hints')}</button></div>
 <div class="copy"><div><div class="mono">${hints?route:'BY EAR'}</div>
 <h2>${compress?t('큰 음절만 살짝 <br>눌러 봐요.','Tame the <br>loud syllables.'):t('반주에 목소리가 <br>들릴 자리를 내요.','Make room <br>for the voice.')}</h2>
 <p>${!hints?t('같은 구간을 듣고 내 귀로 결정해요.','Repeat the passage and choose by ear.'):compress?t('THR 노브를 아래로 끌어요. 첫소리는 그대로 두고 큰 음절만 부드러워지는지 들어요.','Drag THR down. Keep the attack intact and listen for smoother loud notes.'):t('반주의 6번 점을 아래로 살짝 끌어 보세요. 가사가 또렷해져도 반주의 선명함이 남아 있는지 들어요.','Pull point 6 down slightly. Listen for clearer words while keeping the backing bright.')}</p></div>
 <div class="base"><div id="advice"></div><div class="status" role="status"></div>
 ${links(t('처음 값으로','Reset'),hints?t('시범 보기','Show me'):t('구간 다시 듣기','Replay'))}
 ${action(t('음량 맞춰 비교하기','Compare at equal RMS'))}</div></div></section></div>`
 const g=$('#graph')
 g.innerHTML=(compress?'<div class="comp">':'')+'<svg aria-hidden="true"></svg><button aria-label="'+unit+'" role="slider" id="'+(compress?'knob':'pin')+'">'+(compress?'':'6')+'</button>'+(compress?'</div>':'')
 if(actual())mount()
 const k=$('#knob,#pin')
 const change=v=>{if(demo)return;stop();invalidate();setting=Math.round(Math.min(compress?0:6,Math.max(compress?-36:-6,v))*(compress?2:10))/(compress?2:10);paint()}
 if(!actual())k.onpointerdown=e=>{
   if(demo)return
   e.preventDefault();k.setPointerCapture(e.pointerId)
   const start=e.clientY,v=setting
   k.onpointermove=ev=>{if(k.hasPointerCapture(ev.pointerId))change(v+(start-ev.clientY)*(compress?.12:12/(g.clientHeight*.80)))}
 }
 if(!actual())k.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();change(setting+(['ArrowUp','ArrowRight'].includes(e.key)?.5:-.5))}}
 if(!actual())k.ondblclick=()=>change(base())
 $('#hint').onclick=()=>{hints=!hints;if(hints)byEar=false;invalidate();draw()}
 $('#back').onclick=()=>actual()?reset():change(base())
 $('#go').onclick=()=>go(2)
 $('#other').onclick=()=>{
   if(!hints){playback(1,$('.play'));return}
   if(demo)return
   stop();pre=setting
   const ts=performance.now()
   function tick(at){
     const ratio=Math.min(1,(at-ts)/840)
     setting=Math.round((pre+(target()-pre)*Math.max(0,ratio))*10)/10
     if(at-ts>2000){endDemo();paint();return}
     demo=requestAnimationFrame(tick);paint()
   }
   demo=requestAnimationFrame(tick)
 }
 paint()
 observer=new ResizeObserver(()=>{if(step===1&&$('#graph'))paint()})
 observer.observe(g)
}
function endDemo(){if(demo){cancelAnimationFrame(demo);setting=pre;demo=0}}

function paint(){
 const g=$('#graph'),svg=$('#graph svg')
 const w=svg?.clientWidth||400,h=svg?.clientHeight||220,unitSize=w<400?9:12
 const x=f=>24+Math.log10(f/20)/3*(w-48)
 const y=d=>h*.48-d*h*.8/12
 const line=(a,b,c,d,color='#343b39')=>`<path d="M${a} ${b}L${c} ${d}" fill="none" stroke="${color}"/>`
 const text=(a,b,s,col='#bcbfb3')=>`<text x="${a}" y="${b}" font-size="${unitSize}" font-family="monospace" text-anchor="middle" fill="${col}">${s}</text>`
 let out=''
 if(control)control.inert=!!demo
 if(actual()&&!compress){
   pro.renderEq8Canvas()
   const freq=engine.tracks[1].eq[5].freq
   const left=14+Math.log10(freq/20)/3*(control.clientWidth-28)
   const top=control.clientHeight*(.5-setting/30)
   $('#pin').style.cssText='left:'+left+'px;top:'+top+'px'
 }else if(!compress){
   for(const d of [6,3,0,-3,-6])out+=line(26,y(d),w-12,y(d),d===0?'#696d68':'#333936')+text(13,y(d)+4,(d>0?'+':'')+d)
   for(const f of [50,100,250,500,1000,2000,4000,8000,16000]){
     out+=line(x(f),8,x(f),h-21)
     if(w>430||![100,500,2000,8000].includes(f))out+=text(x(f),h-5,f>=1000?f/1000+'k':f)
   }
   const p=x(3200)
   let curve=''
   for(let i=0;i<=260;i++){
     const f=20*Math.pow(1000,i/260),ratio=f/3200
     const db=setting/(1+1.4**2*(ratio-1/ratio)**2)
     curve+=(i?'L':'M')+x(f)+' '+y(db)
   }
   out+=`<defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#ff7733" stop-opacity=".31"/><stop offset="1" stop-color="#ff7733" stop-opacity=".04"/></linearGradient></defs><path d="${curve} V${y(0)} H24 Z" fill="url(#wash)"/><path d="${curve}" stroke="#92e7d8" stroke-width="2.2" fill="none"/>`
   if(hints)out+=line(p,9,p,h-19,'#ff7a38')+text(p,20,'3.2k','#ff995a')
   ;[45,110,280,560,1800,3200,6600,11500].forEach((f,i)=>{
     if(i===5)return
     out+=`<circle cx="${x(f)}" cy="${y(0)}" r="${unitSize*.83}" fill="#161c1b" stroke="#7c938b"/>`+text(x(f),y(0)+unitSize*.32,i+1,'#d1e3dc')
   })
   $('#pin').style.cssText='left:'+p+'px;top:'+y(setting)+'px'
 }else{
   const ratio=actual()?engine.tracks[0].comp.ratio:2.5
   const px=d=>20+(w-36)*(1+d/48),py=d=>16-(h-40)*d/48
   for(const v of [-48,-36,-24,-12,0])out+=line(px(v),16,px(v),h-24)+line(20,py(v),w-16,py(v))+text(px(v),h-6,v)
   out+=line(20,h-24,w-16,16,'#77776e')+line(px(setting),h-24,px(setting),16,'#e6834b')
   out+=`<path d="M20 ${h-24} L${px(setting)} ${py(setting)} L${w-16} ${py(setting*(1-1/ratio))}" fill="none" stroke="#8bdcce" stroke-width="2.5"/><circle cx="${px(setting)}" cy="${py(setting)}" r="6" fill="#ff601d"/>`
   if(actual())control._setValue(setting)
   else $('#knob').style.transform='rotate('+(setting*7.5+135)+'deg)'
 }
 if(svg)svg.innerHTML=out
 const k=control||$('#knob,#pin')
 k.setAttribute('aria-valuenow',setting);k.setAttribute('aria-valuemin',compress?-36:actual()?-12:-6);k.setAttribute('aria-valuemax',compress?0:actual()?12:6)
 $('.legend>span:nth-child(3) b').textContent=sign(setting)+' dB'
 const excessiveChange=!!excessive()
 $('.guide').classList.toggle('warn',excessiveChange&&hints)
 $('#advice').innerHTML=!hints?'':`<div class="number"><div><label>${t('현재','Now')}</label><b>${sign(setting)} dB</b></div>${arrow}<div class="right"><label>${t('연습 예시','Try')}</label><b>${sign(target())} dB</b></div></div>`
 $('.status').textContent=demo?t('시범이 끝나면 원래 값으로 돌아가요.','The setting resets after the demo.'):!hints?t('숫자보다 소리에 집중해요.','Focus on the sound.'):excessiveChange?(compress?t('호흡까지 크게 들리면 THR을 올려 보세요.','If breaths stand out, raise THR.'):(setting<base()?t('반주가 흐려질 수 있어요. 6번 점을 조금 올려 보세요.','Lift point 6 to keep the backing clear.'):t('반주가 더 튈 수 있어요. 6번 점을 조금 내려 보세요.','Lower point 6 to avoid a harsh boost.'))):setting===base()?t('주황색 조절기를 직접 움직여 보세요.','Move the orange control.'):t('바꾼 소리를 원래 소리와 비교해 보세요.','Compare your change with the original.')
 $('#go').disabled=!!demo||!adjusted()||!!analysis?.quiet
 if(actual()&&hints&&!demo&&!excessiveChange&&compress&&adjusted()&&analysis.voice.peak<setting-3)
   $('.status').textContent=t('보컬이 문턱값에 거의 닿지 않아요. THR을 조금 내려 보세요.','The voice is below threshold. Lower THR slightly.')
 if(analysis?.quiet)$('.status').textContent=t('오늘의 레슨에서 다른 구간을 골라요.','Select a different passage in My lesson.')
 $('#back').disabled=$('#other').disabled=$('.play').disabled=!!demo
}

// Borrow the desk controls, including their existing pointer handlers. A preview
// never edits a track and a visual demo never pushes an undo snapshot.
function mount(){
 const track=engine.tracks[compress?0:1]
 engine.selectedTrackId=track.id
 pro.renderPluginRackKnobs()
 control=document.querySelector(compress?'[data-knob="plg_thr"]':'#eq8Canvas')
 placeholder=document.createComment('lesson control')
 control.replaceWith(placeholder)
 if(compress){
   $('#knob').replaceWith(control)
   control.id='knob'
 }else{
   $('#graph svg').replaceWith(control)
   const pin=$('#pin')
   pin.tabIndex=-1;pin.setAttribute('aria-hidden','true')
   control.tabIndex=0;control.setAttribute('role','slider')
   control.setAttribute('aria-label',t('반주 EQ 6번 게인','Backing EQ band 6 gain'))
 }
 control._lesson={value:()=>setting,hints:()=>hints,change,commit,reset}
 control.onkeydown=ev=>{
   if(demo||!ev.key.startsWith('Arrow'))return
   ev.preventDefault()
   const dir=['ArrowUp','ArrowRight'].includes(ev.key)?1:-1
   edit(setting+dir*(ev.shiftKey?.1:.5))
 }
}
function change(value){
 if(compress&&value===base())engine.tracks[0].comp.on=original.comp.on
 if(value===setting)return
 byEar=!hints && (setting===base()||byEar)
 stop();invalidate();dirty=true;setting=value;paint()
}
function commit(){
 if(!dirty)return
 dirty=false
 engine.pushHistory(compress?'Vocal THR':'Backing EQ 06')
}
function edit(value,restore=false){
 const next=+Math.max(compress?-36:-12,Math.min(compress?0:12,value)).toFixed(1)
 if(compress){
   const comp=engine.tracks[0].comp
   comp.thresholdDb=next
   comp.on=restore||next===base()?original.comp.on:true
 }else engine.tracks[1].eq[5].gainDb=next
 if(next===setting&&restore){stop();invalidate()}
 change(next);commit()
}
function reset(){if(!demo)edit(base(),true)}
function unmount(){
 observer?.disconnect()
 if(!control)return
 control.finishBandEdit?.()
 commit()
 control.onkeydown=null
 delete control._lesson
 control.inert=false
 if(compress)control.removeAttribute('id')
 else for(const attr of ['tabindex','role','aria-label','aria-valuenow','aria-valuemin','aria-valuemax'])control.removeAttribute(attr)
 placeholder.replaceWith(control)
 control=null
}

function listen(){
 $('main').innerHTML=`<div class="spread">${poster('Blind<br>Test','03　/　LISTENING','end')}
 <section class="brief listen"><div class="cap">${dot('A / B　·　'+(actual()?'RMS MATCH':'PREVIEW'))}<small>${region()}</small></div>
 <h1>${compress?t('어느 쪽이 더 <br>자연스러운가요?','Which feels <br>more natural?'):t('첫 단어가 더 잘 <br>들리는 쪽은요?','Where is the <br>first word clearer?')}</h1>
 <p>${actual()?t('같은 구간의 평균 레벨을 맞췄어요. 순서를 가린 두 소리를 끝까지 듣고 선택해요.','Compare the same passage at matched RMS. Listen to both takes before choosing.'):t('무음으로 순서를 살펴봐요. 내 음원을 넣으면 음량을 맞춘 두 버전을 들을 수 있어요.','Silent preview. Add your tracks to compare the two versions at matched RMS.')}</p>
 <div class="duo">${['A','B'].map((v,i)=>`<button data-take="${i}" class="${heard[i]?'done':''}"><div class="row"><b>${v}<span>.</span></b><small>0${i+1}</small></div><div class="status"></div><div class="row">${actual()?t('구간 듣기','Listen'):t('무음 시연','Preview')}<span>▶</span></div></button>`).join('')}</div>
 <div class="votes">${['A','B',t('비슷해요','Similar')].map((v,i)=>`<button data-vote="${i}" ${heard.every(Boolean)?'':'disabled'}>${v}</button>`).join('')}</div>
 <div id="note" role="status"></div>
 ${links(t('다시 조절하기','Adjust again'),t('순서 섞기','Shuffle takes'))}</section></div>`
 all('[data-take]').forEach((b,i)=>b.onclick=()=>playback(i===order?1:0,b,i))
 all('[data-vote]').forEach((b,i)=>b.onclick=()=>{
   if(answered||!heard.every(Boolean))return
   choice=i;answered=true
   if(actual())journal.record(compress?'coach-comp':'coach-eq',byEar?2:1,'compared',{
     from:base(),to:setting,solo:byEar,choice,order,warn:excessive(),start:offset,end:offset+length()
   })
   go(3)
 })
 $('#back').onclick=()=>go(1);$('#other').onclick=()=>{invalidate();draw()}
}
function notes(){
 const picked=heard.every(Boolean),different=choice!==2&&picked
 const better=different&&choice===order
 const advance=better&&!compress&&!excessive()
 const storage=journal.state()
 const delta=prints?sign(prints[1].metric-prints[0].metric)+' dB':''
 const after=compress?t('믹스 강약 폭 변화','Mix level spread Δ'):t('믹스 내 대역 비중 변화','Relative band level Δ')
 const title=excessive()?t('조절 폭을 줄여 <br>다시 들어 봐요.','Try a gentler <br>adjustment.'):better?(compress?t('힌트를 끄고 <br>한 번 더 해 봐요.','Repeat it <br>by ear.'):t('다음은 목소리의 <br>강약이에요.','Next, shape <br>the dynamics.')):different?t('이번엔 조금만 <br>바꿔 보세요.','Try a subtler <br>change.'):t('한 번 더 귀로 <br>찾아볼까요?','Try it again <br>by ear?')
 const result=!picked?t('비교 전','Pending'):different?['A','B'][choice]+'　/　'+(better?t('조절 후','Adjusted'):t('조절 전','Original')):t('비슷해요','Similar')
 $('main').innerHTML=`<div class="spread">${poster('Session<br>Notes','04　/　REVIEW')}
 <section class="brief"><div class="cap">${dot(t('이번 연습','THIS SESSION'))}<small>${region()}</small></div>
 <h1>${title}</h1>
 <p>${excessive()?(compress?t('보컬 강약이 납작해질 수 있어요. THR을 올려 큰 음절만 눌리는지 확인해요.','Raise THR to preserve the vocal dynamics.'):t('반주의 음색이 크게 바뀔 수 있어요. 처음 값에 조금 더 가깝게 맞춰요.','Move closer to the starting value to preserve the tone.')):better?t('조절한 쪽을 골랐어요. 다른 구간에서도 같은 느낌이 드는지 확인해 보세요.','You chose the adjusted take. Check another part of the song.'):different?t('처음 소리가 더 좋았어요. 조절 폭을 줄여서 다시 들어 봐요.','You preferred the original. Try a smaller change.'):t('소리 차이가 작다면 첫 음절에만 집중해서 다시 비교해 보세요.','Focus on just the first syllable and listen again.')}</p>
 <div class="records">${record(unit(),sign(base())+' dB → '+sign(setting)+' dB')+record(t('내 선택','My choice'),result)+record(t('조절한 버전','Adjusted take'),picked?['A','B'][order]:'—')+(prints?record(after,delta):'')+record(t('다음 추천','Up next'),advance?t('보컬 압축','Vocal compression'):t('힌트 없이 복습','Repeat by ear'))}</div>
 ${action(advance?t('컴프레서로 이어서 연습','Try compression'):t('힌트 없이 다시','Retry without hints'))}
 ${links(t('다시 비교하기','Compare again'),t('오늘의 레슨','My lesson'))}</section></div>`
 if(actual()){
   $('.brief').insertAdjacentHTML('beforeend',`<div class="links"><button id="history">${t('학습 기록','Journal')} ↗</button><button id="edit">${t('DAW에서 이어서 편집','Edit in DAW')} ↗</button></div>`)
   $('#history').onclick=()=>release('history')
   $('#edit').onclick=()=>release('edit')
   $('footer span').textContent=storage.keep&&!storage.temporary?t('학습 기록을 이 기기에 저장했어요.','Saved to this device.'):t('이 창에서만 기록해요.','Saved in this tab only.')
 }
 $('#go').onclick=()=>{
   if(advance){solo=false;changeCourse(true)}
   else{hints=false;invalidate();go(1);if(actual())reset();else{setting=base();paint()}}
 }
 $('#back').onclick=()=>go(2);$('#other').onclick=()=>go(0)
}

function stop(){
 ++gen;cancelAnimationFrame(anim)
 if(source){source.onended=null;source.stop();source.disconnect();source=null}
 all('.play,.duo button').forEach(b=>{b.removeAttribute('aria-busy');b.classList.remove('on','stop');b.style.removeProperty('--progress')})
 shell.style.removeProperty('--pos')
 if($('#sel'))$('#sel').style.background='#ff601d50'
}
async function playback(which,b,idx){
 const toggle=b.classList.contains('on')
 stop();if(toggle||demo)return
 const id=gen
 b.classList.add('on','stop')
 function finish(){
   if(gen!==id)return
   stop()
   if(idx!=null){
     heard[idx]=true;b.classList.add('done')
     if(heard.every(Boolean))all('[data-vote]').forEach(el=>el.disabled=false)
   }
 }
 try{
  if(actual()){
    await ctx.resume()
    if(gen!==id)return
    if(!prints){
      b.setAttribute('aria-busy','true')
      const result=await printComparison(engine,offset,length(),compress,original,()=>id===gen)
      if(id===gen)prints=result
      b.removeAttribute('aria-busy')
    }
    if(gen!==id)return
    const out=ctx.createGain(),part=prints[which]
    out.gain.value=part.trim
    source=ctx.createBufferSource();source.buffer=part.buffer
    source.connect(out).connect(ctx.destination);source.onended=finish;source.start()
  }
  const start=performance.now()
  function tick(now){
    if(gen!==id)return
    const progress=Math.max(0,Math.min(1,(now-start)/(actual()?length()*1000:1250)))
    shell.style.setProperty('--pos',100*progress+'%')
    b.style.setProperty('--progress',100*progress+'%')
    if(step===0)$('#sel').style.background='linear-gradient(to right,#ff702bcc '+(progress*100)+'%,#ff601d50 0)'
    if(progress===1&&!actual())finish()
    else if(progress<1)anim=requestAnimationFrame(tick)
  }
  anim=requestAnimationFrame(tick)
 }catch(e){
   if(id!==gen)return
   stop()
   const note=$('#note,.copy .status')||$('footer span')
   note.textContent=t('다른 구간이나 재생 가능한 음원을 선택해 주세요.','Choose an audible passage or try another file.')
 }
}
function openTracks(){
 stop();if(demo){endDemo();paint()}
 const dlg=$('#tracks')
 if(engine.tracks.length){
   dlg.innerHTML=`<h2>${t('새 창에서 연습하기','Practice in a new window')}</h2>
   <p>${t('현재 작업은 그대로 두고, 빈 DAW에서 보컬과 반주를 새로 넣어요.','Keep this project intact and load two tracks in an empty DAW.')}</p>
   <div class="row"><button id="cancel">${t('취소','Cancel')}</button>
   <a target="_blank" rel="noopener" href="./?lesson=1&course=${course}&student=${journal.slot}">${t('새 창 열기','Open new window')} ↗</a></div>`
   $('#cancel').onclick=()=>dlg.close();dlg.showModal();return
 }
 dlg.innerHTML=`<small>LOCAL AUDIO　 /　02 TRACKS</small><h2>${t('내 음원 넣기','Load tracks')}</h2>
 <p>${t('시작점이 같은 보컬과 반주를 선택해요. 두 트랙을 DAW에서 바로 편집할 수 있어요.','Choose two aligned files, then edit the tracks in the DAW.')}</p>
 <label>01　${t('보컬','Vocal')}<input type="file" id="voc" accept="audio/*"></label>
 <label>02　${t('반주','Backing')}<input type="file" id="bed" accept="audio/*"></label>
 <p role="status">${t('최소 1초 · 비교 구간 최대 8초','1 second minimum · Up to 8 seconds per take')}</p>
 <div class="row"><button id="cancel">${t('취소','Cancel')}</button><button id="apply">${t('이 음원으로 연습','Practice')}</button></div>`
 dlg.showModal()
 $('#cancel').onclick=()=>dlg.close()
 $('#apply').onclick=async()=>{
   const files=[$('#voc').files[0],$('#bed').files[0]],note=dlg.querySelector('[role=status]')
   if(!files.every(Boolean)){note.textContent=t('파일 두 개를 선택해 주세요.','Choose both files.');return}
   $('#apply').disabled=true
   const stamp=++gen
   try{
     note.textContent=t('두 파일을 읽고 있어요.','Reading both files.')
     ctx=engine.ensureContext()
     await ctx.resume()
     const data=[]
     for(const f of files){
       const part=await decodePart(engine,f,data.length)
       if(stamp!==gen||!dlg.open)return
       if(part.buffer.duration<1)throw Error('short')
       data.push(part)
     }
     const buffers=data.map(part=>part.buffer)
     const duration=Math.min(8,...buffers.map(part=>part.duration))
     const position=findPassage(buffers)
     if(diagnose(buffers,position,duration,data[1].track.eq[5]).quiet){
       note.textContent=t('두 파일이 함께 들리는 구간을 찾지 못했어요. 무음과 시작점을 확인해 주세요.','Check the files for silence or misaligned start points.')
       return
     }
     busy=true;$('#cancel').disabled=true
     await startPair(qa,data)
     adopt(buffers,position)
     dlg.close();go(0)
   }catch(e){note.textContent=t('1초 이상 재생 가능한 음원을 선택해 주세요.','Choose two playable files at least one second long.')}
   finally{busy=false;if(dlg.open&&stamp===gen)$('#apply').disabled=$('#cancel').disabled=false}
 }
}

function release(where){
 if(busy||!host.isConnected)return
 stop();endDemo();unmount()
 listeners.abort()
 shell.close();host.remove()
 if(actual()){
   qa.renderTrackHeaders();qa.renderMixer();qa.renderInspector();qa.renderInserts()
   qa.refreshAllDiagnostics()
   pro.onTrackSelected()
 }
 if(where==='hub'||where==='history'){hub(where==='history'?'history':undefined);return}
 if(actual()){
   if(qa.ui.mode==='simple')qa.setMode('guide')
   qa.toggleBottom(true)
   document.querySelector('[data-btab="plugins"]')?.click()
   pro.renderEq8Canvas()
   const selector=compress?'[data-knob="plg_thr"]':'#eq8Canvas'
   requestAnimationFrame(()=>document.querySelector(selector)?.scrollIntoView({block:'nearest',inline:'center'}))
 }
}
shell.oncancel=ev=>{ev.preventDefault();release('edit')}
$('#tracks').oncancel=ev=>{ev.stopPropagation();if(busy)ev.preventDefault()}
for(const name of ['keydown','keyup','drop','dragover'])shell.addEventListener(name,ev=>{
 ev.stopPropagation()
 if(ev.type==='drop'||ev.type==='dragover')ev.preventDefault()
})
$('#lang').onclick=()=>{
 en=!en
 if((qa.ui.lang==='en')!==en)document.getElementById('btnLang').click()
 draw()
}
$('#quit').onclick=()=>release('edit')
$('#files').onclick=openTracks
$('#logo').onclick=()=>release('hub')
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!$('#tracks').open)stop()},opts)
window.addEventListener('pagehide',stop,opts)
try{
 const pair=pairBuffers(engine)
 if(pair)adopt(pair)
 shell.showModal();draw()
}catch(err){release('edit');throw err}
}

