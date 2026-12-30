// The five studies share one DAW project. A comparison restores only the
// parameters taught in this study and only on the temporary print graph.
export function mixSeries({course,qa,pro,journal,$,all,t,arrow,action,links,guide,strip,lanes,transport,cap,poster,record,region,
  open,stop,invalidate,leave,solo,toggle,redraw,hasPair,go,lock,rack,blind,checkRegion}){
 const {engine}=qa
 const titles=()=>[t('EQ 심화','EQ'),t('압축','Dynamics'),t('공간','Space'),t('밸런스','Balance'),t('완곡','Finish')]
 let correction=null
 let number=Number(course.slice(3)),index=1,dispose=null,audit=null,checking=false,submitted=null
 const name=()=>titles()[number-14]
 const initial=new Map()
 const slots=[1,2,5]
 const value=(x,suffix=' dB')=>Number(x.toFixed(1))+suffix
 const read=(n,tracks=engine.tracks)=>{
   const [v,b]=tracks
   if(n===14)return slots.map(k=>b.eq[k].gainDb)
   if(n===15)return [v.comp.thresholdDb,v.comp.ratio,v.comp.attackMs,v.comp.releaseMs,v.comp.on]
   if(n===16)return [v.auxReverb||0,v.auxDelay||0]
   return [v.faderDb,b.faderDb]
 }
 function revert(tracks,n=number){
   const [v,b]=tracks,base=initial.get(n)
   if(n===14)slots.forEach((k,i)=>b.eq[k].gainDb=base[i])
   if(n===15)[v.comp.thresholdDb,v.comp.ratio,v.comp.attackMs,v.comp.releaseMs,v.comp.on]=base
   if(n===16)[v.auxReverb,v.auxDelay]=base
   if(n===17)[v.faderDb,b.faderDb]=base
 }
 function differs(){
   return read(number).some((v,i)=>v!==initial.get(number)[i])
 }
 function select(n){
   if(checking)return
   if(n!==17)correction=null
   number=n;index=n===16?0:1
   submitted=null;invalidate()
   go(hasPair()&&checkRegion()?2:0)
 }
 function ready(){
   for(let n=14;n<=17;n++)initial.set(n,read(n))
 }
 function nav(){
   $('aside small').textContent='VOL. '+number
   $('footer span').textContent='STUDIO CLASS　/　14 – 18　·　'+(hasPair()?t('내 음원','My tracks'):t('음원을 넣어 시작해요','Add your tracks'))
   $('nav').innerHTML=titles().map((title,i)=>`<button data-lesson="${14+i}" class="${14+i===number?'on':''}"><small>${14+i}</small>${title}</button>`).join('')
   all('[data-lesson]').forEach(b=>b.onclick=()=>select(+b.dataset.lesson))
 }
 function home(){
   $('.cover').innerHTML='Mix<br>Lab<span>.</span>'
   $('.portrait small').textContent='14 – 18　 /　 MIX LAB'
   $('.line small').textContent='STUDIO CLASS　 /　14 – 18'
   $('.cap').outerHTML=cap(t('한 곡 완성하기','FINISH A MIX'),number+' / 18')
   $('h1').textContent=t('두 트랙으로 한 곡을 완성해요.','Two tracks. One finished mix.')
   const missing=hasPair()&&!checkRegion()
   $('.brief p').textContent=missing?t('파형을 눌러 보컬과 반주가 함께 들리는 곳을 골라요.','Choose a passage where both tracks play.'):t('같은 보컬과 반주로 EQ와 압축, 공간과 음량을 다듬고 전곡을 검사해요. 위에서 원하는 수업을 골라도 돼요.','Use the same two tracks to work on tone, dynamics, space and balance. Pick any lesson above.')
   $('#go').innerHTML=(hasPair()?number+'　'+name()+t(' 시작',' · Start'):t('보컬과 반주 넣기','Load both tracks'))+arrow
   $('#go').disabled=missing
   $('#go').onclick=()=>hasPair()?select(number):open()
   $('#back').textContent=t('학습 기록','Journal');$('#back').onclick=()=>leave('history')
   $('#other').textContent=t('DAW로 돌아가기','Return to DAW');$('#other').onclick=()=>leave('edit')
 }
 function clean(){dispose?.();dispose=null}
 function baseGuide(){
   return guide('MIX LAB　/　'+number,`<div><div class="mono" id="route"></div><h2 id="title"></h2><p id="tip"></p></div>
    <div class="base"><div id="readout"></div><div class="status" role="status" id="status"></div>
    ${links(t('수업 시작값으로','Reset'),t('다른 구간','Change passage'))}${action(t('블라인드 비교','Compare blind'))}</div>`)
 }
 function bench(){
   if(number===18){finish();return}
   if(number===15){
     rack()
     $('.guide .dot').textContent='MIX LAB　/　15'
     $('.transport button').lastChild.textContent=t('조절 전','Before')
     all('.transport button')[1].lastChild.textContent=t('조절 후','After')
     $('#back').textContent=t('수업 시작값으로','Reset')
     gate()
     return
   }
   const eq=number===14,space=number===16
   const head=eq?'02　/　BACKING':space?'01　/　VOCAL':'01 + 02　/　MIXER'
   const labels=eq?slots.map(k=>engine.tracks[1].eq[k].freq+' Hz'):space?['REVERB','DELAY']:[t('보컬','Vocal'),t('반주','Backing')]
   $('main').innerHTML=`<div class="bench mix lab"><section class="desk">${strip(head)}${lanes()}
   ${transport(t('조절 전','Before'),t('조절 후','After'))}
   <div class="rack"><div class="plate"><b>${eq?'8-Band Parametric EQ':space?'Vocal Sends':'Channel Faders'}</b><small>${head}</small></div>
   ${eq?'<div id="bands"><i id="eqPoint"></i></div>':''}
   <div class="choices ${eq?'':'pair'}">${labels.map((label,i)=>`<div class="unit"><button data-target="${i}">${label}</button><div class="gear"></div><output></output></div>`).join('')}</div>
   </div></section>${baseGuide()}</div>`
   $('#earMode').onclick=toggle
   $('#back').onclick=()=>{
     if(!differs())return
     stop();revert(engine.tracks)
     engine.pushHistory('Mix Lab · '+number+' reset');invalidate();redraw()
   }
   $('#other').onclick=()=>go(0)
   $('#go').onclick=()=>go(3)
   const buttons=all('[data-target]')
   const controls=eq?mountEq():mountMixer(space)
   buttons.forEach((b,i)=>b.onclick=()=>{
     index=i;paint()
     controls[eq?0:i].focus({preventScroll:true})
   })
   paint()
 }
 function gate(){
   $('#go').disabled=!differs()
   if(!differs())$('#status').textContent=t('장비를 직접 조절하면 비교가 열려요.','Adjust the equipment to unlock comparison.')
 }
 function paint(){
   const eq=number===14,space=number===16
   const values=read(number),v=values[index],before=initial.get(number)[index]
   const title=eq?[t('저음의 무게를 찾아요.','Check the low end.'),t('먹먹함을 덜어 봐요.','Clear the low mids.'),t('목소리에 자리를 내요.','Make room for words.')][index]:
     space?(index?t('다음 음절을 비워요.','Leave space for words.'):t('잔향을 살짝 더해요.','Add a little depth.')):
     (index?t('반주를 한 걸음 뒤로.','Step the backing back.'):t('목소리를 중심에 둬요.','Center the vocal.'))
   const hint=eq?[t('베이스가 번지면 2번 점을 조금 내려요. 킥의 무게가 줄면 되돌려요.','Lower point 2 if the bass blooms. Keep the kick full.'),t('3번 점을 아래로 끌고 반주가 얇아지기 전에 멈춰요.','Drag point 3 down. Stop before the mix gets thin.'),t('6번 점을 살짝 내려 발음이 선명해지는지 들어요.','Lower point 6 slightly. Listen for clearer words.')][index]:
    space?(index?t('DELAY를 올려 반복음을 들어요. 다음 말과 겹치면 다시 줄여요.','Turn DELAY up. Back off if repeats mask the next word.'):t('REVERB를 위로 끌어 목소리 뒤에 남는 잔향을 들어요.','Drag REVERB up and listen for the tail behind the vocal.')):
    (index?t('반주 페이더를 살짝 내리고 가사와 리듬이 함께 들리는지 확인해요.','Ease the backing down. Keep both rhythm and words clear.'):t('보컬 페이더를 위아래로 끌어 조용한 음절이 들리는 곳을 찾아요.','Move the vocal fader until soft words are clear.'))
   const warn=eq?Math.abs(v)>4:space?v>.4:v>3||Math.abs(values[0]-values[1])>12
   const format=x=>space?value(x*100,'%'):value(x)
   $('.mix').classList.toggle('hiddenTargets',solo())
   $('.guide').classList.toggle('warn',warn&&!solo())
   $('#title').textContent=solo()?t('귀로 균형을 찾아요.','Balance by ear.'):title
   $('#tip').textContent=solo()?t('같은 구간을 비교해 더 자연스러운 쪽을 골라요.','Compare the same passage and pick the natural one.'):hint
   if(correction&&!solo()){
     $('#title').textContent=t('두 페이더를 함께 내려요.','Lower both faders.')
     $('#tip').textContent=t('보컬과 반주를 각각 '+correction+' dB 정도 내려요. 밸런스를 듣고 완곡에서 다시 검사해요.','Try lowering both by about '+correction+' dB. Check the balance and run Finish again.')
   }
   $('#route').textContent=eq?'02 BACKING　/　EQ　0'+(slots[index]+1):space?'01 VOCAL　/　SEND':'MIXER　/　0'+(index+1)
   $('#readout').innerHTML=solo()?'':`<div class="number"><div><label>${t('조절 전','Before')}</label><b>${format(before)}</b></div>${arrow}<div><label>${t('현재','Now')}</label><b>${format(v)}</b></div></div>`
   $('#status').textContent=warn&&!solo()?t('조절 폭이 커요. 조금 줄여 다시 들어요.','Try a smaller change and compare.'):t('조절 전후를 같은 음량으로 들어요.','Compare both at matched levels.')
   all('.unit').forEach((el,i)=>{
     el.classList.toggle('selected',i===index)
     el.querySelector('output').textContent=solo()?'—':format(values[i])
     el.querySelector('button').setAttribute('aria-pressed',i===index)
   })
   all('.track').forEach((el,i)=>el.classList.toggle('mark',i===(eq?1:space?0:index)))
   if(eq)showPoint()
   gate()
 }
 function showPoint(){
   const canvas=$('#eq8Canvas'),b=engine.tracks[1].eq[slots[index]]
   pro.renderEq8Canvas()
   const x=14+Math.log10(b.freq/20)/3*(canvas.clientWidth-28)
   $('#eqPoint').style.cssText='left:'+x+'px;top:'+(50-b.gainDb*100/30)+'%'
   $('#eqPoint').textContent=slots[index]+1
   canvas.setAttribute('aria-valuenow',b.gainDb)
   canvas.setAttribute('aria-label','EQ '+(slots[index]+1)+' · '+b.freq+' Hz')
 }
 function mountEq(){
   const b=engine.tracks[1]
   engine.selectedTrackId=b.id
   const c=document.querySelector('#eq8Canvas'),mark=document.createComment('EQ')
   c.replaceWith(mark);$('#bands').prepend(c)
   let dirty=false
   const active=()=>b.eq[slots[index]]
   const change=()=>{dirty=true;invalidate();paint()}
   const commit=()=>{if(dirty){dirty=false;engine.pushHistory('Backing EQ '+(slots[index]+1))}}
   function edit(v){active().gainDb=+Math.min(12,Math.max(-12,v)).toFixed(1);change();commit()}
   c._lesson={band:()=>slots[index],value:()=>active().gainDb,hints:()=>!solo(),change,commit,reset:()=>edit(initial.get(14)[index])}
   c.setAttribute('role','slider');c.tabIndex=0
   c.setAttribute('aria-valuemin','-12');c.setAttribute('aria-valuemax','12')
   c.onkeydown=e=>{
     if(!e.key.startsWith('Arrow'))return
     e.preventDefault()
     edit(active().gainDb+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1)*(e.shiftKey?.1:.5))
   }
   const observer=new ResizeObserver(()=>{if(c._lesson)showPoint()})
   observer.observe(c)
   dispose=()=>{
     observer.disconnect();c.finishBandEdit?.();commit();delete c._lesson;c.onkeydown=null
     for(const key of ['tabindex','role','aria-label','aria-valuenow','aria-valuemin','aria-valuemax'])c.removeAttribute(key)
     mark.replaceWith(c)
   }
   return [c]
 }
 function mountMixer(space){
   qa.renderMixer()
   const [v,b]=engine.tracks
   const knobs=space?['auxReverb','auxDelay'].map(attr=>document.querySelector(`#mixerRack [data-knob="${attr}_${v.id}"]`)):
     [v,b].map(tr=>document.querySelector(`#mixerRack [data-track-id="${tr.id}"] .v-fader-wrap`))
   let last=read(number)
   const watcher=new MutationObserver(()=>{
     const next=read(number)
     const i=next.findIndex((val,i)=>val!==last[i])
     if(i<0)return
     index=i;last=next;invalidate();paint()
   })
   const activate=e=>{index=knobs.indexOf(e.currentTarget);paint()}
   knobs.forEach((k,i)=>{
     if(space)k.classList.add('dial')
     else k.setAttribute('aria-label',(i?'Backing':'Vocal')+' dB')
     all('.gear')[i].append(k)
     k.addEventListener('pointerdown',activate,true)
     k.addEventListener('focus',activate)
     watcher.observe(k,{attributes:true,attributeFilter:['aria-valuenow']})
   })
   dispose=()=>{watcher.disconnect();qa.renderMixer()}
   return knobs
 }


 function vote(choice,order){
   submitted={choice,order}
   journal.record('mix'+number,solo()?2:1,'compared',{choice,order})
 }
 function review(){
   const {choice,order}=submitted
   const picked=choice===order,similar=choice===2
   const next=titles()[number-13]
   const current=read(number)
   const recap=number===14?current.map(x=>value(x,'')).join(' / ')+' dB':number===15?current[2]+' / '+current[3]+' ms':
     number===16?current.map(x=>value(x*100,'%')).join(' / '):current.map(x=>value(x)).join(' / ')
   const question=similar?t('차이가 작았나요?','Subtle change?'):picked?t('바꾼 쪽을 골랐어요.','You chose the edit.'):t('처음이 더 좋았어요.','You preferred the original.')
   $('main').innerHTML=`<div class="spread summary">${poster('Mix<br>Notes',number+'　 /　 MIX LAB')}
   <section class="brief">${cap(name(),region())}<h1>${question}</h1>
   <p>${picked?t('다른 구간에서도 같은 균형이 유지되는지 확인하세요.','Check the balance in a different passage.'):t('조절한 값이 남아 있어요. 다시 조절하거나 처음 값으로 돌린 뒤 이어가세요.','Your edits remain active. Retry or restore the original settings before moving on.')}</p>
   <div class="records">${record(['EQ 02 / 03 / 06','ATK / REL','REVERB / DELAY','VOCAL / BACKING'][number-14],recap)}
    ${record(t('조절한 버전','Edited take'),'AB'[order])}${record(t('다음 수업','Next lesson'),next)}</div>
   ${action(next+t(' 이어가기',' · Continue'))}
   ${links(t('다시 조절','Retry'),t('처음 값으로 복원','Restore original'))}</section></div>`
   $('#go').onclick=()=>select(number+1)
   $('#back').onclick=()=>{invalidate();go(2)}
   $('#other').onclick=()=>{
     revert(engine.tracks)
     engine.pushHistory('Mix Lab · restore '+number)
     select(number+1)
   }
 }
 function finish(){
   const done=!!audit,ok=audit?.verdict==='SAFE',over=audit?.verdict==='OVERLOAD'
   const correct=()=>{
     if(done&&!ok&&audit.truePeakDbtp> -1)correction=Math.max(1,Math.ceil(audit.truePeakDbtp+1.5))
     select(17)
   }
   $('main').innerHTML=`<div class="spread summary">${poster('Final<br>Mix','18　 /　 OUTPUT',true)}
   <section class="brief">${cap(t('실전 완곡','FULL MIX'),engine.duration.toFixed(1)+' s')}
   <h1>${!done?t('곡 전체를 점검해요.','Check the full mix.'):ok?t('저장할 준비가 됐어요.','Ready to export.'):t('출력을 다시 확인해요.','Check the output.')}</h1>
   <p>${!done?t('작업한 두 트랙의 처음부터 끝까지 피크와 클리핑을 검사해요.','Check both tracks for peaks and clipping across the full song.'):ok?
   t('바운스에서 WAV를 저장하거나 PRO 프로젝트로 계속 작업할 수 있어요.','Save a WAV or continue with a PRO project in Bounce.'):
   t('피크가 높으면 페이더를 낮춰요. 저음 위상도 비교하고 다시 검사해요.','Lower the faders for hot peaks. Check low-end phase before retesting.')}</p>
   <div class="records">${done?record('TRUE PEAK',value(audit.truePeakDbtp,' dBTP'))+record('CLIP',audit.clippingSamples)+record('OUTPUT',audit.verdict):
     record('VOCAL / BACKING',read(17).map(x=>value(x)).join(' / '))+record('REVERB / DELAY',read(16).map(x=>value(x*100,'%')).join(' / '))+record('COMP',engine.tracks[0].comp.on?'ON':'OFF')}</div>
   ${action(over?t('페이더로 돌아가 조절','Adjust the faders'):done?t('바운스 열기','Open Bounce'):t('전곡 안전 검사','Check entire mix'))}
   ${links(over?t('다시 검사','Check again'):t('밸런스로 돌아가기','Back to balance'),t('학습 기록','Journal'))}
   <div id="notice" role="status"></div></section></div>`
   $('#back').onclick=over?()=>{audit=null;finish();$('#go').click()}:correct
   $('#other').onclick=()=>leave('history')
   $('#go').onclick=async()=>{
     if(checking)return
     if(audit){
       if(over){correct();return}
       leave('edit')
       document.getElementById('selBounceScope').value='master'
       document.getElementById('btnOpenBounce').click()
       return
     }
     checking=true;stop();lock(true)
     try{
       $('#go').textContent=t('전곡 검사 중…','Checking full mix…')
       const result=await qa.runFullSongSafetyAudit(false)
       if(!result||!Number.isFinite(result.truePeakDbtp))throw Error('audit')
       audit=result
       journal.record('mix18',2,'compared',{verdict:audit.verdict})
       finish()
     }catch{
       $('#go').textContent=t('다시 검사','Retry')
       $('#notice').textContent=t('검사하지 못했어요. 두 트랙을 확인해 주세요.','Check both tracks and retry.')
     }finally{checking=false;lock(false)}
   }
 }
 function show(step){
   nav()
   if(step===2)bench()
   if(step===3){
     blind()
     $('.brief h1').textContent=t('어떤 쪽이 더 자연스러워요?','Which feels more natural?')
     $('.brief p').textContent=t('같은 구간의 평균 음량을 맞췄어요. 두 버전을 끝까지 듣고 골라요.','Listen to both level-matched versions before choosing.')
     $('#back').textContent=t('다시 조절','Retry')
   }
   if(step===4)review()
   const line=$('.line small')
   if(line)line.textContent='STUDIO CLASS　 /　'+number
   const tag=$('.tag small')
   if(tag&&step===3)tag.textContent=number+'　/　BLIND MIX'
 }
 return {nav,show,home,select,ready,clean,vote,gate,
   get number(){return number},
   apply(graph,changed){if(!changed)revert(graph.tracks)},
   changed(){audit=null},
 }
}
