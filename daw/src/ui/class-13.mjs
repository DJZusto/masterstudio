import {journal} from './class-log.mjs?v=18'
import {decodePart,startPair,excerpt,measure} from './class-11-audio.mjs?v=11'
import {findPassage,diagnose,pairBuffers} from './class-12-audio.mjs?v=12'

export async function openEar({qa,hub,course='ear'}){
 if(document.getElementById('class13'))return
 const {engine}=qa,pro=window.MS_PRO_UI
 const host=document.createElement('div')
 host.id='class13';host.translate=false
 const root=host.attachShadow({mode:'open'})
 const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)]
 const logo=new URL('../../../intro/v8/logo.svg',import.meta.url)
 const css=new URL('./class-13.css?v=18',import.meta.url)
 root.innerHTML=`<link rel="stylesheet" href="${css}"><dialog class="shell" aria-label="By Ear">
 <div class="page"><header><button id="logo" aria-label="Studio Class"><img src="${logo}" alt="Master Studio"><b>STUDIO CLASS</b></button>
 <nav></nav><aside><small>VOL. 13</small><button id="files"></button><button id="lang"></button><button id="quit">×</button></aside></header>
 <main></main><footer><small>MASTER STUDIO　/　BY ZUSTO</small><span></span></footer></div>
 <dialog id="tracks"></dialog></dialog>`
 const shell=$('.shell')
 const loaded=new Promise((ok,fail)=>{$('link').onload=ok;$('link').onerror=fail})
 document.body.append(host)
 try{await loaded}catch(err){host.remove();throw err}
 engine.stop()

 const listeners=new AbortController(),opts={signal:listeners.signal}
 let series,cover
 let busy=false,initial=null,dirty=false,controls=[]
 const keys=['thresholdDb','ratio','attackMs','releaseMs']
 const ids=['plg_thr','plg_rat','plg_atk','plg_rel']
const t=(a,b)=>en?b:a
const arrow='<svg viewBox="0 0 32 24" aria-hidden="true"><path d="M0 12H30M19 1L30 12L19 23" fill="none" stroke="currentColor" stroke-width="2.8"/></svg>'
const dot=label=>`<small class="dot">${label}</small>`
const action=(text,id='go')=>`<button class="action" id="${id}">${text}${arrow}</button>`
const links=(a,b)=>`<div class="links"><button id="back">${a}</button><button id="other">${b}</button></div>`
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

let en=qa.ui.lang==='en',step=0,offset=42,inputs=[],ctx,serial=0,source,raf=0
const actual=()=>inputs.length===2,span=()=>actual()?Math.min(...inputs.map(x=>x.duration)):154
const length=()=>Math.min(span(),8)
const time=x=>{
 const n=Math.round(x*100),pad=v=>String(v).padStart(2,'0')
 return pad(Math.floor(n/6000))+':'+pad(Math.floor(n/100)%60)+(n%100?'.'+pad(n%100):'')
}
const region=()=>time(offset)+' – '+time(offset+length())
const hz=[110,280,3200]
const specs=[['THR',-36,0,.5,'dB'],['RATIO',1,12,.1,': 1'],['ATTACK',1,80,1,'ms'],['RELEASE',25,500,5,'ms']]
const defaults=[-16,2.5,18,100]
let params=defaults.slice(),focus=2,byEar=course==='ear-solo',answer=-1,band=2,heard=[false,false],winner=-1,edited=0,attempts=[],last=[],pair=null
const hzLabel=i=>hz[i]>=1000?hz[i]/1000+' kHz':hz[i]+' Hz'
const knobValue=i=>params[i].toFixed(i<=1?1:0)+' '+specs[i][4]
const cap=(msg,r)=>`<div class="cap">${dot(msg)}<small>${r}</small></div>`
const poster=(title,tag,end=false)=>`<section class="portrait ${end?'end':''}"><div class="tag"><small>${tag}</small></div><div class="cover">${title}<span>.</span></div><div class="line"><b>KX-16</b><small>STUDIO CLASS　 /　13</small></div></section>`
const record=(k,v)=>`<div class="row"><span>${k}</span><b>${v}</b></div>`
const label=i=>[t('저음의 울림','Low rumble'),t('답답한 소리','Boxy tone'),t('날카로운 소리','Sharp edge')][i]
const tip=i=>[t('베이스의 끝이 길게 번지는지 들어요.','Listen for the tail of the bass.'),t('소리가 작은 방 안에 갇힌 듯한지 들어요.','Listen for a small-room resonance.'),t('목소리 앞에서 반주가 날카롭게 튀는지 들어요.','Listen for an edge in front of the voice.')][i]
function invalidate(){
 series?.changed()
 stop();pair=null;heard=[false,false];winner=-1;edited=Math.random()<.5?0:1
}
function nextBand(){
 invalidate()
 band=actual()?(band+1+Math.floor(Math.random()*2))%3:2
 answer=-1
}
function go(n){
 stop()
 if(!series&&n===3&&actual()&&!engine.tracks[0].comp.on)n=2
 if(!series&&n===4&&actual()&&!last.length)n=2
 if(n!==step){
   pair=null
   if(n===3)invalidate()
   if(n===1&&answer<0)heard=[false,false]
 }
 step=n;shell.scrollTop=0;draw()
}
function draw(){
 unmount()
 if(step===2&&!cover){
   cover=new Image()
   cover.decoding='async'
   cover.src=new URL('../../../intro/studio/covers/responsive/2-1600.webp',import.meta.url)
 }
 shell.lang=en?'en':'ko'
 $('#files').textContent=t('내 음원','My tracks')
 $('#lang').textContent=t('EN','KO')
 $('footer span').textContent='STUDIO CLASS　/　13　·　'+(actual()?(journal.state().keep&&!journal.state().temporary?t('기기 내 학습 기록','Local journal'):t('이 창에서만','This tab only')):t('예시 화면 · 무음 체험','Sample session · Silent'))
 $('nav').innerHTML=[t('오늘의 수업','Session'),t('주파수 훈련','Ear Training'),t('압축 실습','Dynamics'),t('실전 비교','Blind Mix'),t('연습 노트','Review')].map((s,i)=>`<button data-tab="${i}" class="${step===i?'on':''}"><small>0${i+1}</small>${s}</button>`).join('')
 all('nav button').forEach((b,i)=>b.onclick=()=>go(i))
 if(series){
   if(step===0)home()
   series.show(step)
 }else [home,ear,rack,blind,review][step]()
 all('[data-audio]').forEach(b=>b.onclick=()=>play(+b.dataset.audio,b))
}
function home(){
 $('main').innerHTML=`<div class="spread">
 ${poster('By <br>Ear','01　 /　 EAR TRAINING')}
 <section class="brief">${cap(t('오늘의 레슨','TODAY’S SESSION'),'01　/　05')}
 <h1>${t('먼저 귀로 찾고, <br>손으로 다듬어요.','Listen first. <br>Then shape it.')}</h1>
 <p>${t('반주에서 튀는 소리를 찾아보세요. 다음은 보컬의 첫소리를 살리는 압축 연습이에요.','Find the frequency that stands out in the backing, then keep the start of each word clear as you compress the vocal.')}</p>
 <div class="card"><div class="row"><button class="play" data-audio="0" aria-label="Play"></button><b>${actual()?t('선택 구간','Selection'):t('예시 구간 · 무음','Silent preview')}</b><small id="region">${region()}</small></div>
 <div class="overview panel" tabindex="0" role="slider" aria-label="Start" aria-valuemin="0" aria-valuemax="${span()-length()}">${wave(0,600,true)}<i id="sel"></i></div>
 <div class="time"><small>00:00</small><small>${t('파형에서 구간 선택','CHOOSE A PASSAGE')}</small><small>${time(span())}</small></div></div>
 ${action(actual()?t('주파수 훈련 시작','Start ear training'):t('보컬과 반주 넣기','Load vocal and backing'))}
 ${links(actual()?t('힌트 없이 시작','Try by ear'):t('무음으로 둘러보기','Silent walkthrough'),t('압축 실습으로','Go to dynamics'))}</section></div>`
 const field=$('.overview')
 function mark(s){
  offset=Math.min(Math.max(0,Math.round(s*4)/4),span()-length())
  field.setAttribute('aria-valuenow',offset)
  $('#region').textContent=region()
  if(series)series.home()
  $('#sel').style.cssText='left:'+offset/span()*100+'%;width:'+length()/span()*100+'%'
 }
 mark(offset)
 field.onclick=e=>{nextBand();mark((e.clientX-field.getBoundingClientRect().left)*span()/field.clientWidth-length()/2)}
 field.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){nextBand();mark(offset+(e.key==='ArrowRight'?1:-1))}}
 $('#go').onclick=()=>actual()?go(1):files()
 $('#back').onclick=()=>{byEar=actual();go(1)}
 $('#other').onclick=()=>go(2)
 if(series)series.home()
}
const strip=label=>`<div class="chrome"><i></i><b>KX-16</b><small>MASTER STUDIO DAW</small><small>${label}</small><i></i></div>`
const lanes=()=>`<div class="lanes">${[t('보컬','Vocal'),t('반주','Backing')].map((n,i)=>`<div class="track ${i===(step===1?1:0)?'mark':''}"><small>0${i+1}</small>${n}</div><div class="panel">${wave(i)}</div>`).join('')}</div>`
const guide=(n,content)=>`<section class="guide"><div class="row">${dot(n)}<button id="earMode">${byEar?t('힌트 보기','Show hints'):t('힌트 숨기기','Hide hints')}</button></div><div class="copy">${content}</div></section>`
const transport=(a,b)=>`<div class="transport"><button data-audio="0"><i></i>${a}</button><button data-audio="1"><i></i>${b}</button><span class="mono">${region()}</span></div>`
function ear(){
 const done=answer>=0
 $('main').innerHTML=`<div class="bench ear"><section class="desk">${strip('02　/　BACKING')}${lanes()}
 ${transport(t('원래 소리','Original'),t('바꾼 소리','Changed'))}
 <div class="rack"><div class="plate"><b>8-Band Parametric EQ</b><small>${done?'REVEAL': 'FIND THE BAND'}</small></div>
 <div id="bands"><svg viewBox="0 0 720 216" preserveAspectRatio="none"></svg></div>
 <div class="choices">${hz.map((v,i)=>`<button data-band="${i}" class="${done&&i===band?'found':answer===i?'miss':''}"><small>0${[2,3,6][i]}</small><b>${hzLabel(i)}</b><span>${byEar&&!done?'—':label(i)}</span></button>`).join('')}</div></div>
 </section>${guide('FREQUENCY　/　02',`<div><div class="mono">${done?t('청취 결과','RESULT'):t('02 반주　/　EQ　/　두 소리 비교','02 BACKING　/　EQ　/　LISTEN')}</div>
 <h2>${done?(answer===band?t('정확히 찾았어요.','You found it.'):t('다시 들어 봐요.','Listen again.')):t('어느 소리가 <br>앞으로 나왔나요?','Which sound <br>stands out?')}</h2>
 <p>${done?t('반주의 '+hzLabel(band)+' 대역을 강조했어요. ','We boosted '+hzLabel(band)+' in the backing. ')+tip(band):t('원래 소리와 바꾼 소리를 듣고, 달라진 대역을 장비 아래에서 골라요.','Listen to both versions, then pick the band that changed.')}</p></div>
 <div class="base"><div class="number"><div><label>${t('들은 버전','Heard')}</label><b id="count">${heard.filter(Boolean).length} / 2</b></div>${arrow}<div class="right"><label>${done?t('강조한 대역','Boosted band'):t('선택지','Choices')}</label><b>${done?hzLabel(band):'02 · 03 · 06'}</b></div></div>
 <div class="status" id="status" role="status">${done?t('연습용 강조는 다음 단계에서 사라져요.','The training boost ends here.'):t('두 소리를 끝까지 들으면 선택할 수 있어요.','Listen to both takes to unlock the choices.')}</div>
 ${links(t('다시 듣기','Listen again'),t('새 문제','New trial'))}${action(t('보컬 압축 연습','Practice dynamics'))}</div>`)}</div>`
 const x=f=>28+Math.log10(f/20)/3*664,frequencies=[45,110,280,560,1800,3200,6600,11500]
 let line=''
 for(let p=0;p<=664;p+=2){
   const f=20*1000**(p/664),r=f/hz[band],db=done?6/(1+4*(r-1/r)**2):0
   line+=(p?'L':'M')+(28+p)+' '+(113-db*12)
 }
 $('#bands svg').innerHTML=`<defs><linearGradient id="glow" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff642e" stop-opacity=".44"/><stop offset="1" stop-color="#ff642e" stop-opacity="0"/></linearGradient></defs>${[41,77,113,149,185].map(y=>`<path d="M28 ${y}H692" stroke="#35413d"/>`).join('')}${frequencies.map(f=>`<path d="M${x(f)} 15V190" stroke="#323c38"/>`).join('')}<path d="${line} L692 190H28Z" fill="url(#glow)"/><path d="${line}" fill="none" stroke="#a0edde" stroke-width="3"/>`
 for(const [i,f] of frequencies.entries()){
  const glow=done?f===hz[band]:hz.includes(f)
  $('#bands').insertAdjacentHTML('beforeend',`<span class="point ${glow?'active':''}" style="left:${x(f)/7.2}%;top:${(done&&glow?41:113)/2.16}%">${i+1}</span>`)
 }
 all('[data-band]').forEach((b,i)=>b.onclick=()=>{
   if(answer>=0||!heard.every(Boolean))return
   stop();answer=i
   if(actual()){
    attempts.push({band,answer})
    journal.record('ear',byEar?2:1,answer===band?'yes':'no',{band,pick:answer})
   }
   draw()
 })
 update()
 $('#earMode').onclick=()=>{byEar=!byEar;stop();draw()}
 $('#back').onclick=()=>play(1,$('[data-audio="1"]'))
 $('#other').onclick=()=>{nextBand();draw()}
 $('#go').onclick=()=>go(2)
}


function rack(){
 if(series)params=keys.map((k,i)=>engine.tracks[0].comp[k]??defaults[i])
 $('main').innerHTML=`<div class="bench mix"><section class="desk">
 ${strip('01　/　VOCAL')}${lanes()}${transport(t('압축 전','Bypass'),t('압축 후','Processed'))}
 <div class="rack">
 <div class="plate"><b>VCA Compressor</b><small>01　/　VOCAL INSERT</small></div>
 <div class="scope"><svg viewBox="0 0 640 176" preserveAspectRatio="none"></svg><small>${t('반응 곡선 예시','ENVELOPE MODEL')}</small><span>●　IN　 <b>●　OUT</b></span></div>
 <div class="face">${specs.map(([name,min,max],i)=>`<div class="assembly"><b>${name}</b>
 <button class="dial" role="slider" aria-label="${name}" aria-valuemin="${min}" aria-valuemax="${max}" data-knob="${i}"><span><i></i></span></button>
 <output></output></div>`).join('')}</div></div></section>
 ${guide('DYNAMICS　/　03',`<div><div class="mono" id="route"></div><h2 id="title"></h2><p id="tip"></p></div>
 <div class="base"><div id="readout"></div><div class="status" id="status" role="status"></div>
 ${links(t('처음 값으로','Reset'),t('다음 노브','Next knob'))}${action(t('블라인드 믹스 비교','Compare blind'))}</div>`)}
 </div>`
 if(actual())mount()
 else all('.dial').forEach((k,i)=>{
  const [,min,max,inc]=specs[i]
  function change(v){
   focus=i
   const next=+Math.min(max,Math.max(min,Math.round(v/inc)*inc)).toFixed(1)
   if(params[i]!==next){params[i]=next;invalidate()}
   meter()
  }
  k.onpointerdown=e=>{
   e.preventDefault();k.setPointerCapture(e.pointerId);focus=i;meter()
   const start=e.clientY,init=params[i]
   k.onpointermove=ev=>{
    if(k.hasPointerCapture(ev.pointerId))change(init+(start-ev.clientY)*(max-min)/(ev.shiftKey?660:165))
   }
  }
  k.onkeydown=e=>{
   if(!e.key.startsWith('Arrow'))return
   e.preventDefault();change(params[i]+(['ArrowUp','ArrowRight'].includes(e.key)?inc:-inc))
  }
  k.ondblclick=()=>change(defaults[i])
  k.onfocus=()=>{focus=i;meter()}
 })
 $('#back').onclick=reset
 $('#other').onclick=()=>{focus=(focus+1)%4;meter()}
 $('#earMode').onclick=()=>{byEar=!byEar;stop();draw()}
 $('#go').onclick=()=>go(3)
 meter()
}
function meter(){
 const [th,ratio,attack,release]=params
 all('.dial').forEach((k,i)=>{
  const [,min,max]=specs[i]
  k.classList.toggle('active',focus===i)
  k.setAttribute('aria-valuenow',params[i])
  k.setAttribute('aria-valuetext',knobValue(i))
  if(actual())k._setValue(params[i]);else k.firstElementChild.style.transform='rotate('+(-135+(params[i]-min)/(max-min)*270)+'deg)'
  k.nextElementSibling.textContent=knobValue(i)
 })
 const titles=[t('큰 음절만 골라 <br>눌러 보세요.','Catch the <br>loud syllables.'),t('얼마나 눌러야 <br>자연스러울까요?','Find a natural <br>balance.'),t('첫소리를 <br>살려 보세요.','Keep the first <br>consonant.'),t('다음 음절 전에 <br>힘을 풀어요.','Let go before <br>the next word.')]
 const tips=[t('THR을 내리며 힘이 센 음절과 숨소리가 어떻게 달라지는지 들어요.','Lower THR. Listen to louder words and breaths.'),t('RATIO를 올리면 큰 소리가 더 눌려요. 힘을 주는 부분이 남아 있는지 들어요.','Raise the ratio. Does the emphasis remain?'),t('ATTACK을 위로 끌어 시간을 늘려요. 자음이 선명해지는 순간에 멈춰 보세요.','Drag ATTACK up. Stop when the start of each word sounds clear.'),t('RELEASE를 내려 보세요. 두 음절 사이에서 소리가 들쭉날쭉해지면 조금 올려요.','Lower RELEASE. If the level pulses between words, raise it slightly.')]
 const heads=[th< -29,ratio>6,attack<6,release<55||release>370]
 const warnings=[t('작은 호흡도 눌릴 수 있어요. THR을 올려 보세요.','Raise THR if breathing is compressed.'),t('강약이 비슷해질 수 있어요. 비율을 낮춰 비교해요.','Try a gentler ratio to preserve contrast.'),t('첫소리가 뭉개지면 ATTACK을 올려 보세요.','Increase ATTACK if consonants sound dull.'),t('소리가 들썩이거나 다음 음절까지 눌리는지 들어요.','Listen for pumping or compression into the next word.')]
 $('#title').innerHTML=byEar?t('숫자를 가리고 <br>귀로 정해요.','Work by ear.'):titles[focus]
 $('#tip').textContent=byEar?t('앞뒤 소리를 여러 번 바꿔 들으며 본인이 가장 좋아하는 균형을 찾아요.','Alternate both sounds and find the balance you prefer.'):tips[focus]
 $('#route').textContent='01 VOCAL　/　VCA　/　'+specs[focus][0]
 $('#readout').innerHTML=byEar?'':`<div class="number"><div><label>${t('현재 값','Now')}</label><b>${knobValue(focus)}</b></div>${arrow}<div class="right"><label>${t('연습 예시','Try')}</label><b>${['−20 dB','3 : 1','28 ms','140 ms'][focus]}</b></div></div>`
 $('.guide').classList.toggle('warn',!byEar&&heads[focus])
 $('.mix').classList.toggle('hiddenTargets',byEar)
 $('#status').textContent=byEar?t('힌트 없이 실전 믹스','Practice without hints'):heads[focus]?warnings[focus]:t('노브를 위아래로 끌고 압축 전후를 비교해요.','Drag vertically, then compare both versions.')
 $('#go').disabled=actual()&&!engine.tracks[0].comp.on
 if($('#go').disabled)$('#status').textContent=t('노브를 직접 움직여 압축을 켜세요.','Move a knob to enable compression.')
 if(series)series.gate()
 let a='',b='',gr=0
 for(let j=0;j<=640;j++){
   const pos=j%210,env=[1,.69,.84,.48][Math.floor(j/210)]
   const peak=env*(.18+(pos>14&&pos<151?.53+.33*Math.exp(-(pos-14)/16)+.042*Math.sin(j*.2):.05))
   const goal=Math.max(0,20*Math.log10(peak)-th)*(1-1/ratio)
   gr+=(goal-gr)*(1-Math.exp(-2.8/(goal>gr?attack:release)))
   a+=(j?'L':'M')+j+' '+(159-124*peak)
   b+=(j?'L':'M')+j+' '+(159-124*peak*10**(-gr/20))
 }
 $('.scope svg').innerHTML=`<path d="${a}" fill="none" stroke="#989a91" stroke-width="1.6" stroke-dasharray="5 4"/><path d="${b}V176H0Z" fill="#8bdcce18"/><path d="${b}" fill="none" stroke="#8bdcce" stroke-width="2.6"/>`
}
function blind(){
 $('main').innerHTML=`<div class="spread">${poster('Blind <br>Mix','04　 /　 BY EAR',true)}
 <section class="brief listen">${cap('A / B　·　'+(actual()?'RMS MATCH':'PREVIEW'),region())}
 <h1>${t('첫마디가 더 <br>자연스러운 쪽은요?','Which opening <br>sounds natural?')}</h1>
 <p>${actual()?t('같은 구간에서 압축 전후의 평균 음량을 맞춰요. 더 편하게 들리는 쪽을 골라요.','Compare the same passage at matched RMS. Choose the version you prefer.'):t('화면 흐름을 확인하는 무음 체험이에요. 내 음원을 넣으면 두 소리를 비교할 수 있어요.','Silent walkthrough. Load two tracks to listen.')}</p>
 <div class="duo">${['A','B'].map((s,i)=>`<button data-audio="${i}"><div class="row"><b>${s}<span>.</span></b><small>0${i+1}</small></div><div class="status"></div><div class="row">${actual()?t('구간 듣기','Listen'):t('무음 시연','Preview')}<span>▶</span></div></button>`).join('')}</div>
 <div class="votes">${['A','B',t('비슷해요','Similar')].map((s,i)=>`<button data-vote="${i}">${s}</button>`).join('')}</div>
 ${links(t('노브 다시 조절','Adjust again'),t('순서 섞기','Shuffle'))}</section></div>`
 all('[data-vote]').forEach((b,i)=>b.onclick=()=>{
  if(!heard.every(Boolean))return
  winner=i
  if(series){series.vote(winner,edited);go(4);return}
  if(actual()){
   last.push({v:params.slice(),winner,edited,byEar})
   journal.record('ear-comp',byEar?2:1,'compared',{attack:params[2],release:params[3],choice:winner,order:edited})
  }
  go(4)
 })
 $('#other').onclick=()=>{invalidate();draw()}
 $('#back').onclick=()=>go(2)
 update()
}


function review(){
 const n=last.length,round=last[n-1]
 const v=params
 const same=last.filter(r=>r.v[2]<6).length
 const lean=last.filter(r=>r.edited===r.winner).length
 const errors=attempts.filter(r=>r.answer!==r.band)
 const recommend=errors.length>0&&attempts.at(-1)?.answer!==attempts.at(-1)?.band
 const fast=n>=2&&same*2>=n
 const blurb=!actual()?t('예시 노트예요. 음원을 넣고 두 번 이상 비교하면 직접 고른 설정에서 반복되는 습관을 찾아요.','Sample notes. Load your tracks and compare at least twice to spot habits.'):n<2?
 t('한 번 더 비교하면 반복해서 고른 설정을 확인할 수 있어요.','Try another comparison to look for patterns.'):fast?t('짧은 어택을 자주 사용했어요. 어택 시간을 늘려 첫소리가 어떻게 바뀌는지 확인해요.','You often used a quick attack. Try a longer one and listen to the start of each word.'):
 t(`${n}번 중 ${lean}번 압축한 쪽을 골랐어요. 다른 구간에서도 같은 설정이 어울리는지 확인해요.`,`You preferred compression in ${lean} of ${n} rounds. Check these settings in another passage.`)
 const pref=round?round.winner:winner,which=round?round.edited:edited
 const result=pref<0?'—':pref===2?t('비슷해요','Similar'):'AB'[pref]+(pref===which?t(' · 압축 후',' · Processed'):t(' · 압축 전',' · Original'))
 $('main').innerHTML=`<div class="spread summary">${poster('Mix <br>Notes','05　 /　 SESSION LOG')}
 <section class="brief">${cap(actual()?t('최근 연습 기록','RECENT PRACTICE'):t('예시 노트 · 무음','SAMPLE NOTES'),region())}
 <h1>${recommend?t('헷갈린 대역을 <br>다시 들어요.','Revisit that <br>frequency.'):fast?t('첫소리에 시간을 <br>더 줘 볼까요?','Try a slower <br>attack.'):t('내가 선택한 <br>소리를 돌아봐요.','What did you <br>prefer?')}</h1>
 <p>${blurb}</p>
 <div class="records">
 ${record(t('주파수 구별','Band identification'),actual()?attempts.filter(r=>r.band===r.answer).length+' / '+attempts.length:answer<0?'—':answer===band?'1 / 1':'0 / 1')}
 ${record(t('블라인드 선택','Preference'),result)}
 ${record('ATTACK　/　RELEASE',(round?.v[2]??v[2])+' ms　/　'+(round?.v[3]??v[3])+' ms')}
 ${record(t('다음 추천','Up next'),recommend?hzLabel(errors.at(-1).band):t('힌트 없이 압축','Compress by ear'))}</div>
 ${action(t('추천 실습 다시 하기','Practice again'))}${links(t('다른 구간 고르기','Pick a passage'),t('PRO로 이어가기','Continue in PRO'))}</section></div>`
 $('#go').onclick=()=>{
   invalidate()
   if(recommend){band=errors.at(-1).band;answer=-1;go(1)}
   else{byEar=true;go(2)}
 }
 $('#back').onclick=()=>go(0)
 $('#other').onclick=()=>{
   const d=$('#tracks')
   d.innerHTML=`<small>MASTER STUDIO PRO　/　PROJECT</small><h2>${t('이어서 작업하기','Continue in PRO')}</h2>
   <p>${t('실제 웹 DAW의 바운스 창에서 프로젝트를 저장하고, PRO에서 열어 작업을 이어가는 흐름이에요.','Save a project from the web DAW bounce panel, then open it in PRO.')}</p>
   <div class="records">${record('01　VOCAL','VCA')+record('02　BACKING','EQ')+record('THR / RATIO',v[0]+' dB / '+v[1]+' : 1')+record('ATK / REL',v[2]+' ms / '+v[3]+' ms')}</div>
   <p>${actual()?t('바운스에서 PRO 프로젝트 저장을 눌러요.','Choose Save PRO Project in Bounce.'):t('음원을 넣으면 프로젝트를 저장할 수 있어요.','Load audio to save your project.')}</p>
   ${action(actual()?t('바운스 열기','Open Bounce'):t('연습 노트로 돌아가기','Return to notes'),'close')}<button id="cancel">${t('닫기','Close')}`
   $('#cancel').onclick=()=>d.close()
   $('#close').onclick=()=>{d.close();if(actual()){release('edit');document.getElementById('btnOpenBounce').click()}}
   d.showModal()
 }
}
function update(){
 all('[data-audio]').forEach((b,i)=>b.classList.toggle('done',!!heard[i]))
 all('[data-vote]').forEach(b=>b.disabled=!heard.every(Boolean))
 if(step===1){
  $('#count').textContent=heard.filter(Boolean).length+' / 2'
  all('[data-band]').forEach(b=>b.disabled=answer>=0||!heard.every(Boolean))
  if(answer<0&&heard.every(Boolean))$('#status').textContent=t('반주에서 달라진 소리를 골라요.','Select the band you heard.')
  $('#go').disabled=answer<0
 }
}
function stop(){
 ++serial;cancelAnimationFrame(raf)
 if(source){source.onended=null;source.stop();source.disconnect();source=null}
 all('[data-audio]').forEach(b=>{b.classList.remove('on','stop','wait');b.style.removeProperty('--progress')})
 shell.style.removeProperty('--pos')
}

// Both takes use the same DAW print graph as the editor. The quiz EQ is
// scoped to an isolated excerpt and never modifies the user's backing track.
async function render(token){
 const takes=[]
 for(const changed of [false,true]){
   const [v,b]=engine.tracks
   const graph=excerpt(engine,offset,length(),[b.faderDb,v.auxReverb*100])
   if(step===1&&changed){
     graph.tracks[1].eq=[...graph.tracks[1].eq,{freq:hz[band],type:'peaking',q:2,gainDb:6}]
   }
   if(step===2||step===3){
     if(series)series.apply(graph,changed)
     else graph.tracks[0].comp.on=changed
   }
   const pcm=await graph.printMix()
   if(serial!==token)return null
   const {rms,peak}=measure(pcm)
   const buffer=ctx.createBuffer(2,pcm.L.length,pcm.sr)
   buffer.copyToChannel(pcm.L,0);buffer.copyToChannel(pcm.R,1)
   takes.push({rms,peak,buffer})
   if(step===0)break
 }
 const target=Math.min(...takes.map(x=>x.rms*Math.min(1,.85/x.peak)))
 for(const x of takes)x.trim=target/x.rms
 return takes
}
async function play(i,b){
 const pause=b.classList.contains('on')
 stop();if(pause)return
 const id=serial
 b.classList.add('on','stop')
 const finish=()=>{
   if(id!==serial)return
   stop()
   if(step===1||step===3)heard[i]=true
   update()
 }
 try{
   if(actual()){
     b.classList.add('wait')
     await ctx.resume()
     if(id!==serial)return
     const takes=pair||await render(id)
     if(id!==serial)return
     pair=takes
     const take=pair[step===3?+(edited===i):i]
     const gain=ctx.createGain();gain.gain.value=take.trim
     source=ctx.createBufferSource();source.buffer=take.buffer;source.connect(gain).connect(ctx.destination)
     b.classList.remove('wait');source.onended=finish;source.start()
   }
   const start=performance.now()
   function tick(now){
    if(id!==serial)return
    const amount=Math.min(1,Math.max(0,now-start)/(actual()?length()*1000:950))
    b.style.setProperty('--progress',100*amount+'%')
    shell.style.setProperty('--pos',100*amount+'%')
    if(amount<1)raf=requestAnimationFrame(tick)
    else if(!actual())finish()
   }
   raf=requestAnimationFrame(tick)
 }catch{
  if(id!==serial)return
  stop();($('#status')||$('footer span')).textContent=t('소리가 들리는 다른 구간을 선택해 주세요.','Please select another audible passage.')
 }
}

function adopt(data,position=findPassage(data)){
 inputs=data;offset=position;ctx=engine.ensureContext()
 series?.ready()
 initial={...engine.tracks[0].comp}
 params=keys.map((k,i)=>initial[k]??defaults[i])
 attempts=[];last=[]
 for(const row of journal.state().rows.slice().reverse()){
   if(row.id==='ear')attempts.push({band:row.band,answer:row.pick})
   if(row.id==='ear-comp')last.push({winner:row.choice,edited:row.order,v:[null,null,row.attack,row.release]})
 }
 nextBand()
}
function commit(){
 if(!dirty)return
 dirty=false
 engine.pushHistory('Vocal dynamics')
}
function reset(){
 if(actual()){
   const comp=engine.tracks[0].comp
   if(keys.some(k=>comp[k]!==initial[k])||comp.on!==initial.on){
     Object.assign(comp,initial)
     dirty=true;commit()
   }
 }
 params=keys.map((k,i)=>initial?.[k]??defaults[i])
 invalidate();meter()
}
function mount(){
 const track=engine.tracks[0]
 engine.selectedTrackId=track.id
 pro.renderPluginRackKnobs()
 const targets=all('.dial')
 ids.forEach((name,i)=>{
   const k=document.querySelector('[data-knob="'+name+'"]')
   const mark=document.createComment('By Ear')
   k.replaceWith(mark);targets[i].replaceWith(k)
   k.classList.add('dial')
   controls.push({k,mark})
   const change=v=>{
     focus=i
     track.comp[keys[i]]=params[i]=+v.toFixed(2)
     track.comp.on=true;dirty=true
     invalidate();meter()
   }
   k._lesson={change,commit}
   k.onkeydown=e=>{
     if(!e.key.startsWith('Arrow'))return
     e.preventDefault()
     const [,min,max,inc]=specs[i]
     change(Math.max(min,Math.min(max,params[i]+(['ArrowUp','ArrowRight'].includes(e.key)?inc:-inc))))
     commit()
   }
   k.onfocus=()=>{focus=i;meter()}
   k.addEventListener('pointerdown',k.onfocus,true)
 })
}
function unmount(){
 series?.clean()
 commit()
 for(const {k,mark} of controls){
   k.removeEventListener('pointerdown',k.onfocus,true)
   k.onfocus=k.onkeydown=null
   k.classList.remove('dial','active')
   delete k._lesson
   mark.replaceWith(k)
 }
 controls=[]
}
function files(){
 stop();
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
   const stamp=++serial
   try{
     note.textContent=t('두 파일을 읽고 있어요.','Reading both files.')
     ctx=engine.ensureContext()
     await ctx.resume()
     const data=[]
     for(const f of files){
       const part=await decodePart(engine,f,data.length)
       if(stamp!==serial||!dlg.open)return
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
   finally{busy=false;if(dlg.open&&stamp===serial)$('#apply').disabled=$('#cancel').disabled=false}
 }
}

function release(where){
 if(busy||!host.isConnected)return
 stop();unmount()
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
   const mixer=series?.number>=16&&series.number<=17
   document.querySelector(mixer?'[data-btab="mixer"]':'[data-btab="plugins"]')?.click()
   pro.renderEq8Canvas()
   const selector=series?.number===14?'#eq8Canvas':mixer?'#mixerRack':'[data-knob="'+ids[focus]+'"]'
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
 stop();en=!en
 if((qa.ui.lang==='en')!==en)document.getElementById('btnLang').click()
 draw()
}
$('#quit').onclick=()=>release('edit')
$('#files').onclick=files
$('#logo').onclick=()=>release('hub')
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!$('#tracks').open)stop()},opts)
window.addEventListener('pagehide',stop,opts)
try{
 if(/^mix1[4-8]$/.test(course)){
   const {mixSeries}=await import('./class-series.mjs?v=18')
   series=mixSeries({course,qa,pro,journal,$,all,t,arrow,action,links,guide,strip,lanes,transport,cap,poster,record,region,
     open:files,stop,invalidate,leave:release,solo:()=>byEar,toggle:()=>{byEar=!byEar;stop();draw()},
     redraw:draw,hasPair:actual,go,lock:v=>{busy=v;$('.page').inert=v},rack,blind,
     checkRegion:()=>!diagnose(inputs,offset,length(),engine.tracks[1].eq[5],engine.tracks).quiet})
   shell.ariaLabel='Mix Lab'
 }
 const pair=pairBuffers(engine)
 if(pair)adopt(pair)
 $('#quit').ariaLabel='DAW'
 if(!series&&course!=='ear')step=2
 shell.showModal();draw()
}catch(err){release('edit');throw err}
}
