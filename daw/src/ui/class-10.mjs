import {journal,recommend} from './class-log.mjs?v=18';

const asset=path=>new URL('../../../intro/'+path,import.meta.url).href;
const art={face:asset('studio/covers/responsive/9-1600.webp'),room:asset('studio/covers/13.webp'),logo:asset('v8/logo.svg')};

// Both workspaces mount the same lesson. The console owns PCM, analysis,
// playback and the actual amount knob. A silent tour has no recording path.
export async function openClass({lang,gear=null,hasTrack=()=>false,begin,onDaw,showHistory=false}){
 if(document.getElementById('class10'))return;
 const host=document.createElement('div');
 host.id='class10';host.translate=false;
 const root=host.attachShadow({mode:'open'});
 root.innerHTML=`<link rel="stylesheet" href="${new URL('./class-10.css?v=10-2',import.meta.url)}">
 <dialog aria-label="STUDIO CLASS"><div id="root"></div><input hidden type="file" id="file" accept="audio/*,.flac,.wav,.mp3,.m4a"></dialog>`;
 const $=id=>root.getElementById(id),all=q=>[...root.querySelectorAll(q)];
 const dialog=root.querySelector('dialog'),css=root.querySelector('link');
 const readyCSS=new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject});
 document.body.append(host);
 try{await readyCSS}catch(err){host.remove();throw err}
 const daw=!!document.getElementById('btnStudioClass');
 const listeners=new AbortController(),options={signal:listeners.signal};
 let en=lang==='en',step=showHistory?4:0,level=journal.state().rows[0]?.level||0;
 let regions=[],idx=0,pcm=null,sr=1,duration=0,offset=0,filename='',tour=false;
 let amount=50,baseline=50,mode=1,moved=false,heard=[false,false],order=0,answer=-1;
 let timer=0,starting=0,busy=false,closed=false,serial=0,buttonPlaying=null;
 const saved=()=>journal.state().rows,hasAudio=()=>!!gear||hasTrack();
 const demo=()=>tour;
 const setStepText=()=>['입문','실전','전문가'].map((label,i)=>en?['Beginner','Practice','Expert'][i]:label);
 const lessonName=id=>({
   mix14:ko('EQ 심화','Advanced EQ'),mix15:ko('압축','Dynamics'),mix16:ko('공간','Space'),mix17:ko('밸런스','Balance'),mix18:ko('실전 완곡','Finish a mix'),
   ear:ko('주파수 훈련','Ear training'),'ear-comp':ko('압축 실습','Dynamics'),'ear-solo':ko('압축 · 힌트 없이','Dynamics · By ear'),
   'coach-eq':ko('반주 EQ','Backing EQ'),'coach-comp':ko('보컬 압축','Vocal compression'),
   'coach-eq-solo':ko('반주 EQ · 힌트 없이','Backing EQ · By ear'),
   'coach-comp-solo':ko('보컬 압축 · 힌트 없이','Compression · By ear'),
   vocal:ko('보컬 믹스','Vocal Mix'),'vocal-solo':ko('보컬 믹스 · 힌트 없이','Vocal Mix · No hints'),
   metal:ko('금속성 정밀 복원','Metallic repair'),room:ko('리버브 전송','Reverb send'),
   echo:ko('딜레이 전송','Delay send'),pan:ko('좌우 배치','Panning'),
   margin:ko('출력 여유','Headroom'),mud:ko('중저음 정리','Low mids'),
   ride:ko('구간 음량','Volume ride'),fade:ko('페이드 아웃','Fade out'),
   intro:ko('페이드 인','Fade in'),mix:ko('트랙 균형','Balance'),cut:ko('클립 게인','Clip gain'),
   reverse:ko('역재생','Reverse'),low:ko('저음 정리','Low cut'),air:ko('고음','Air'),
   comp:ko('컴프레서','Compression'),sat:ko('배음','Harmonics'),duck:ko('덕킹','Ducking'),
   width:ko('스테레오 폭','Width'),sweep:ko('좌우 이동','Pan motion'),throw:ko('딜레이 연출','Delay throw')
 })[id];

const ko=(a,b)=>en?b:a
const labels=()=>en?['Start','Find','Practice','Listen','Journal']:['시작','구간 찾기','직접 조작','청취 훈련','학습 기록']
const demoRegions=[{start:23.2,end:25.3,hz:6800},{start:72.4,end:74.06,hz:7800},{start:106.18,end:107.02,hz:12400}]
const reg=()=>regions[idx]

const time=s=>{const n=Math.round(s*100);return String(Math.floor(n/6000)).padStart(2,'0')+':'+String(Math.floor(n/100)%60).padStart(2,'0')+'.'+String(n%100).padStart(2,'0')}
const stamp=()=>time(offset+reg().start/sr)+' – '+time(offset+reg().end/sr)
const khz=r=>(r.hz/1000).toFixed(1)+' kHz'
const next=(label,action,cls='hot',arr='→')=>`<button class="btn ${cls}" data-do="${action}">${label}<span>${arr}</span></button>`
const dot=name=>`<small class="dot">${name}</small>`
const mast=(n,title,desc)=>`<section class="mast"><div>${dot(n)}<h1>${title}<em>.</em></h1></div><p>${desc}</p></section>`
const heading=()=>`<header class="top">
<button class="brand" data-do="0"><img class="logo" src="${art.logo}" alt="Master Studio"><b>STUDIO CLASS</b></button>
<nav class="nav">${labels().map((a,i)=>`<button data-do="${i}" class="${i===step?'on':''}" ${i===step?'aria-current="step"':''}><small>0${i+1}</small>${a}</button>`).join('')}</nav>
<div class="tools"><small>${daw&&!gear&&step===0?'01 – 18':'VOL. 10'}</small><button data-do="lang">${en?'KO':'EN'}</button><button class="quit" data-do="close" aria-label="${ko('닫기','Close')}">×</button></div></header>`
function home(){
 const arr=en?[['Beginner','See the controls in action'],['Practice','Shape a passage and compare'],['Expert','Test your ears without labels']]:[['입문','노브 위치부터 따라 하기'],['실전','내 곡을 직접 보정하기'],['전문가','소리만 듣고 차이 찾기']]
 const choose=daw&&!gear
 const path=(action,n,label,detail)=>`<button data-do="${action}"><small>${n}</small><span>${label}<span>${detail}</span></span><b aria-hidden="true">↗</b></button>`
 const paths=choose?`<div class="paths">
  ${path('personal','01',ko('파일 하나로 맞춤 분석','Analyze one track'),ko('추천 구간 듣기 · 시범 보기','Listen and try the demo'))}
  ${path('mix14','02',ko('보컬과 반주로 한 곡 완성','Mix vocals and backing'),ko('EQ · 압축 · 공간 · 밸런스 · WAV','EQ · Dynamics · Space · Balance · WAV'))}
 </div>`:''
 const restore=choose?ko('음원 복원 실습','Learn restoration'):ko('내 음원으로 시작','Open my audio')
 return `<div class="start"><section class="intro">${dot(choose?'MASTER STUDIO DAW　 /　 01 – 18':'MASTER STUDIO DAW　 /　 LESSON 10')}
 <h1 class="big">Studio<br>Class<em>.</em></h1>
 <h2>${choose?ko('어떤 음원으로 시작할까요?','What are you working with?'):ko('내 곡이 첫 번째 교재가 됩니다.','Your track. Your first lesson.')}</h2>
 <p>${choose?ko('내 파일을 넣고, 표시된 장비를 직접 조절하며 배워요.','Bring your tracks and learn on the highlighted controls.'):[ko('거슬리는 소리를 찾고, 장비에서 어디를 어떻게 조절하는지 직접 배워요.','Find a distracting sound and learn exactly which control to move.'),ko('필요한 만큼만 보정하고 같은 구간에서 원음과 비교해요.','Repair a passage and compare it with the original.'),ko('화면의 단서를 가리고 금속성 떨림이 줄어든 쪽을 찾아요.','Identify the clip with less metallic flutter by ear.')][level]}</p>
 ${paths}
 <div class="actions">${next(hasAudio()?ko('현재 음원으로 시작','Use current audio'):restore,'upload','hot','↗')}${gear?next(ko('장비로 돌아가기','Back to repair'),'close','ghost'):next(ko('예시로 둘러보기','Explore preview'),'tour','ghost')}</div>
 <div class="shortcuts">${choose?`<button data-do="ear"><em>13</em>　${ko("청취 실습","By Ear")} ↗</button><button data-do="coach"><em>12</em>　${ko("믹스 코치","Mix Coach")} ↗</button><button data-do="vocal"><em>11</em>　${ko('보컬 믹스 실습','Vocal Mix')} ↗</button>`:''}<button id="manual06" data-do="manual">${ko('DAW 실습 18개','18 DAW lessons')} ↗</button>
 ${choose?'':`<button data-do="personal">${ko('내 곡 맞춤 분석','Track analysis')} ↗</button>`}
 ${saved().length?`<button data-do="more">${ko('다음','Next')} · ${lessonName(suggestion())} →</button>`:''}</div></section>
 <div class="cover"><img src="${art.face}" alt="">${choose?`<div class="over"><small class="tag">01 – 18</small><small>MASTER STUDIO DAW</small></div>
 <div class="coverFoot"><b>Listen.<br>Mix<em>.</em></b><small>STUDIO CLASS<br>01 — 18</small></div>`:`<div class="over"><small class="tag">VOL. 10</small><small>LISTENING SERIES　/　01</small></div>
 <div class="coverFoot"><b>Fine<br>Listening<em>.</em></b><small>METALLIC REPAIR<br>ENGINEERING CLASS</small></div>`}</div></div>
 <section class="levels">${arr.map(([title,sub],i)=>`<button class="${i===level?'on':''}" aria-pressed="${i===level}" data-do="lv${i}"><small>0${i+1}</small><b>${title}</b><p>${sub}</p></button>`).join('')}</section>`
}
function wave(whole){
 const a=whole?0:reg().start/sr,b=whole?duration:reg().end/sr
 return `<div class="track"><div class="line"><small>${whole?'OVERVIEW　/　'+String(regions.length).padStart(2,'0'):'REGION　'+String(idx+1).padStart(2,'0')+'　 /　 '+khz(reg())}</small><time>${stamp()}</time></div><canvas class="wave" data-whole="${whole?1:0}"></canvas>
 <div class="line ticks">${[0,.25,.5,.75,1].map(i=>'<span>'+time(offset+a+(b-a)*i).slice(0,whole?5:8)+'</span>').join('')}</div></div>`
}
function find(){
 return mast('02　/　FIND THE SOUND',ko('쇳소리가 나는 순간','Find the shimmer'),ko('주황색 구간을 하나 고르세요. 높은 소리 뒤에 얇은 떨림이 따라오는지 들어 보세요.','Pick an orange passage. Listen for a fine ripple after the high notes.'))+`
 <section class="album line"><img class="thumb" src="${art.face}" alt=""><div class="name"><h3 id="name"></h3><span class="mono">${demo()?'PREVIEW':sr/1000+' kHz'}　 ·　 ${time(duration)}</span></div><button class="upload" data-do="${tour?'upload':'close'}">${tour?ko('내 음원으로 시작','Use my audio'):ko('장비로 돌아가기','Back to repair')} ↗</button></section>${wave(true)}
 <section class="detail"><div><h3>${ko('확인할 구간','Marked passages')}<em>　${String(regions.length).padStart(2,'0')}</em></h3><div style="max-height:246px;overflow:auto">${regions.map((r,i)=>`<button data-do="r${i}" class="row ${i===idx?'on':''}"><small>${String(i+1).padStart(2,'0')}</small><time>${time(offset+r.start/sr)} – ${time(offset+r.end/sr)}</time><strong>${khz(r)}</strong><span class="arr">${i===idx?'↗':'→'}</span></button>`).join('')}</div></div>
 <section class="detailText">${dot(ko('추천 레슨　/　금속성 정밀 복원','RECOMMENDED　/　METALLIC REPAIR'))}<h2>${ko('숨결은 남기고, <br>떨림만 줄이기.','Keep the air.<br>Reduce the flutter.')}</h2>
 <p>${ko('선택한 구간의 '+khz(reg())+' 부근에서 반복되는 떨림을 확인해요. 원래 있던 배음은 남겨야 해요.','Check the ripple near '+khz(reg())+'. Keep the instrument’s own harmonics.')}</p>
 <div class="actions">${next(ko('구간 듣기','Listen'),'hear','ghost','▶')}${next(ko('장비에서 연습','Practice'),'2')}</div></section></section>`
}
const target=()=>baseline===30?45:30
function practice(){
 return `<div class="practice">
 <section class="console">
 <div class="silver line"><i></i><b>RL-05</b><small>MK II　/　PRECISION RESTORATION</small><small>MASTER STUDIO</small><i></i></div>
 ${wave(false)}
 <div class="keys"><button class="key play" data-do="hear" aria-label="Play">▶</button>${[ko('A　원본','A　Dry'),ko('B　복원','B　Wet'),ko('Δ　차이만','Δ　Diff')].map((x,i)=>`<button data-do="m${i}" class="key ${mode===i?'on':''}">${x}</button>`).join('')}<small>${demo()?ko('예시 파형','PREVIEW'):ko('구간 재생','EXCERPT')}</small></div>
 <div class="controls"><div class="dialBox"><h3>${ko('제거 강도','Reduction')}</h3>
 <div class="line"><div class="dial" role="slider" aria-label="${ko('제거 강도','Reduction')}" aria-valuemin="0" aria-valuemax="100" tabindex="0" id="dial"><div class="ring"></div><div class="knob"></div><div class="bubble" id="bubble"></div></div>
 <div><small>AMOUNT</small><div class="amount"><span id="val"></span><em>%</em></div></div></div></div>
 <div class="protect"><h3>${ko('원음 보호','Protection')}</h3>
 ${[ko('보컬 숨결','Breath'),ko('악기 배음','Harmonics'),ko('드럼 타격감','Transients')].map((x,i)=>`<div class="line"><i></i><b>${x}</b><small style="margin-left:auto;color:var(--mint)">${protectedAt(i)?'ON':'OFF'}</small></div>`).join('')}
 <p>${ko('현재 복원실의 보호 설정을 유지해요.','Current protection settings are kept.')}</p></div></div></section>
 <aside class="coach"><div class="coachTop">${dot('STUDIO CLASS')}<small>${[ko('입문','BEGINNER'),ko('실전','PRACTICE'),ko('전문가','EXPERT')][level]}　 /　 03</small></div>
 <div class="stripes"><span style="width:60%"></span></div>
 <div class="coachBody"><div class="route">${ko('복원실　›　금속성 정밀 복원　›','Repair　›　Metallic　›')} <b>${ko('제거 강도','Amount')}</b></div>
 <h2 id="moveTitle">${ko('노브를 잡고 아래로 끌어 보세요.','Drag the dial down slowly.')}</h2>
 <p>${level===2?ko('원음과 복원음을 번갈아 들어요. 어디까지 줄여야 자연스러운가요?','Alternate takes. Where does the tone change?'):ko('주황색 테두리 안쪽을 잡아요. 숨소리까지 사라진다면 제거 강도를 조금 더 낮춰 보세요.','Start inside the orange ring. If you lose the breath, ease back a little more.')}</p>
 <div class="cue"><small>${ko('현재값 → 연습값','MOVE　/　NOW → TRY')}</small><b id="move"></b></div>
 <p id="hint"></p><div class="compareActions">${next(ko('시범 보기','Watch demo'),'show','ghost','▶')}${next(ko('같은 구간 비교하기','Compare by ear'),'3')}</div></div></aside></div>
 <div class="pair"><p>${ko('차이만 듣기에서 목소리가 또렷하다면 원음도 함께 줄어들고 있어요.','If you hear a clear voice in Difference, dial it back.')}</p>${tour?'':`<button class="upload" data-do="reveal">${ko('복원실에서 위치 보기','Locate in repair')} ↗</button>`}<button class="upload" data-do="reset">${ko('조절 전으로 복원','Reset amount')} ↺</button></div>`
}
function listen(){
 const title=answer<0?ko('덜 거친 소리를 찾아요','Find the smoother take'):answer===order?ko('차이를 찾아냈어요','You heard it'):ko('떨리는 끝음을 다시 들어요','Listen to the tail')
 const feedback=answer<0?ko('두 소리를 모두 듣고, 떨림이 덜 느껴지는 쪽을 골라요.','Listen to both versions, then choose the one with less flutter.'):ko('복원한 쪽은 '+['A','B'][order]+'예요. 소리가 끝나는 순간을 다시 비교해 보세요.','The repaired take is '+['A','B'][order]+'. Compare the tail once more.')
 return mast('04　/　BLIND LISTENING',title,demo()?ko('무음 예시예요. 내 음원을 넣으면 원본과 복원본의 순서를 섞어서 들려 드려요.','Silent preview. Open your own audio to compare two takes in random order.'):ko('같은 구간을 비슷한 음량으로 맞췄어요. 어느 쪽이 원본인지는 선택한 뒤 알려 드려요.','Both excerpts are level matched. The labels are revealed after your choice.'))+
 `<div class="listen">${['A','B'].map((s,i)=>`<div class="test ${answer===i?'on':''}"><div class="line between"><div class="side">${s}<em>.</em></div><small>${answer<0?'TAKE 0'+(i+1):order===i?ko('복원','REPAIRED'):ko('원본','ORIGINAL')}</small></div>
 <canvas class="wave"></canvas>${next(heard[i]?ko('다시 듣기','Replay'):ko('듣기','Listen'),'ear'+i,'ghostSound','▶')}
 <button class="btn ghostSound" data-do="answer${i}" ${!heard.every(Boolean)||answer>=0?'disabled':''}>${ko(s+' 선택','Pick '+s)}</button></div>`).join('')}</div>
 <div class="pair"><p>${feedback}</p><div class="actions">${next(ko('다시 섞기','Shuffle'),'shuffle','ghost','↺')}${next(ko('학습 기록','Journal'),'4')}</div></div>`
}

function protectedAt(i){return tour||!!gear?.protect[['breath','harmonics','drums'][i]]}
function resultLabel(x){
 if(x.id==='mix18')return ko('전곡 검사','Full mix check')+' · '+x.verdict
 if(/^mix1[4-7]$/.test(x.id))return (x.level===2?ko('힌트 없이','By ear'):ko('직접 조작','Hands on'))+' · '+(x.choice===2?ko('비슷해요','Similar'):x.choice===x.order?ko('조절 후','After'):ko('조절 전','Before'))
 if(x.id==='ear')return [110,280,3200][x.band]+' Hz · '+(x.result==='yes'?ko('구별 성공','Correct'):ko('다시 듣기','Retry'))
 if(x.id==='ear-comp')return x.attack+' / '+x.release+' ms · '+(x.choice===2?ko('비슷해요','Similar'):x.choice===x.order?ko('압축 후','Processed'):ko('압축 전','Original'))
 if(x.id.startsWith('coach-'))return (x.solo?ko('힌트 없이','By ear'):ko('안내 실습','Guided'))+' · '+
   (x.choice===2?ko('비슷해요','Similar'):(x.choice?'B':'A')+' / '+(x.choice===x.order?ko('조절 후','Edited'):ko('조절 전','Original')))
 if(x.id==='vocal')return (x.solo?ko('힌트 없이','No hints'):ko('안내 실습','Guided'))+' · '+[ko('A 선택','Chose A'),ko('B 선택','Chose B'),ko('비슷해요','Similar')][x.choice]

 return ({yes:ko('구별 성공','Correct'),no:ko('다시 듣기','Retry'),unsure:ko('보류','Unsure'),compared:ko('전후 비교 완료','Compared')})[x.result]
}
function suggestion(){
 if(gear&&!reg())return 'room'
 if(!tour&&answer>=0&&answer!==order)return 'metal'
 return recommend(saved())
}
function historyView(){
 const {keep,rows,temporary}=journal.state(),last=rows[0],code=suggestion()
 const active=!!gear&&!!reg()&&answer!==-1
 const title=last?lessonName(last.id):ko('첫 수업을 시작해요','Your first lesson')
 const field=(k,v)=>`<div class="record"><span>${k}</span><b>${v}</b></div>`
 const retry=code===last?.id&&['no','unsure'].includes(last.result)
 const why=retry?ko('지난번에 구별하기 어려웠던 소리예요. 순서를 섞어 한 번 더 들어요.','Try the last listening challenge in a different order.'):
   /^mix1[4-8]$/.test(code)?ko('같은 보컬과 반주로 다음 실습을 이어가요.','Continue with the same two tracks.'):
   code.startsWith('ear')?(code==='ear'?ko('강조된 대역을 다시 들어요.','Listen for the boosted band again.'):ko('보컬의 첫소리와 끝맺음을 조절해요.','Shape the attack and release.')):
   code.startsWith('coach-')?(last?.warn?ko('조절 폭을 줄이고 다시 비교해요.','Try a gentler change.'):
     code.endsWith('-solo')?ko('같은 장비를 힌트 없이 다시 조절해요.','Practice again by ear.'):ko('이제 보컬의 큰 음절을 다듬어요.','Shape louder syllables next.')):
   code==='vocal-solo'?ko('연습값을 가리고 귀로 반주 음량과 잔향을 다시 맞춰요.','Repeat the vocal mix by ear without target values.'):
   code==='mix'?ko('두 트랙을 하나씩 들어 보고 반주 음량부터 다시 맞춰요.','Listen to each part and revisit the balance.'):
   code==='room'?ko('믹서에서 리버브 전송을 조절하고 목소리 뒤에 남는 잔향을 들어요.','Move the mixer reverb send and listen to the tail.'):
   code==='echo'?ko('딜레이 전송을 움직여 잔향과 반복음의 차이를 들어요.','Compare a repeating echo with a reverb tail.'):
   code==='pan'?ko('두 트랙의 위치를 바꾸며 중심이 어떻게 달라지는지 들어요.','Place two tracks and check the center.'):
   ko('높은 소리가 끝날 때 따라오는 떨림을 찾아요.','Listen for flutter as a high note fades.')
 const storage=temporary?ko('기기 저장 제한 · 이 창에서만','Storage unavailable · This tab only'):keep?ko('이 기기에 저장','Remember here'):ko('이 창에서만','This tab only')
 return `<div class="journal"><div class="photo"><img src="${art.room}" alt=""><div class="over"><small class="tag">STUDIO CLASS</small><small>SESSION　/　10</small></div><div class="coverFoot"><b>Session<br>Notes<em>.</em></b><small>BY ZUSTO</small></div></div>
 <section>${dot(ko('학습 기록','YOUR JOURNAL')+'　/　'+storage)}<h2 style="margin-top:15px">${title}<em>.</em></h2>
 <div class="student">
 <select id="student" aria-label="${ko('학습자','Learner')}">${['1','2','3'].map(n=>`<option value="${n}" ${n===journal.slot?'selected':''}>${ko('학습자','Learner')} 0${n}</option>`).join('')}</select>
 <label><input type="checkbox" id="keep" ${keep&&!temporary?'checked':''} ${temporary?'disabled':''}> ${ko('기록 기억하기','Remember progress')}</label>
 <button data-do="erase">${ko('기록 지우기','Clear history')}</button>
 <small>${ko('최근 60회 · 이 브라우저에만 저장해요. 음원과 파일명은 남기지 않아요.','Last 60 attempts in this browser. No audio or filenames.')}</small></div>
 ${last?field(ko('최근 레슨','Last lesson'),setStepText()[last.level]+' · '+resultLabel(last)):''}
 ${last?.id.startsWith('coach-')?field(last.id==='coach-eq'?'EQ 06':'THR',last.from+' → '+last.to+' dB')+field(ko('연습 구간','Region'),time(last.start)+' – '+time(last.end))+field(ko('보정 점검','Check'),last.warn?ko('조절 폭 확인','Review adjustment'):ko('비교 완료','Compared')):''}
 ${last?.id==='vocal'?field(ko('반주 음량','Backing'),last.backing+' dB')+field(ko('보컬 리버브','Vocal send'),last.send+'%')+field(ko('연습 구간','Region'),time(last.start)+' – '+time(last.end)):''}
 ${last?.id==='metal'?field(ko('연습 구간','Region'),time(last.start)+' – '+time(last.end))+field(ko('제거 강도','Amount'),last.from+'%　→　'+last.to+'%'):''}
 ${field(ko('다음 추천','Up next'),lessonName(code))}
 <p>${why}</p>
 <div class="actions">${next(ko('다음 연습','Next practice'),'more')}${active?next(ko('테이크 비교','Compare takes'),'takes','ghost'):!gear?next(ko('DAW 실습 18개','18 DAW lessons'),'manual','ghost'):''}
 ${gear&&reg()?next(daw?ko('PRO 이어가기','Continue in PRO'):ko('DAW로 전송','Send to DAW'),'pro','ghost','↗'):''}</div>
 <details><summary>${ko('전체 기록','History')}　/　${rows.length}</summary><div class="history">${rows.map(r=>field(new Date(r.time).toLocaleDateString(en?'en-US':'ko-KR')+' · '+lessonName(r.id),setStepText()[r.level]+' · '+resultLabel(r)+(r.id==='vocal'?' · '+r.backing+' dB / '+r.send+'%':'')+(r.id==='metal'?' · '+r.from+' → '+r.to+'%':''))).join('')}</div></details>
 </section></div>`
}
function empty(){
 const pending=busy||gear?.status==='pending',error=gear?.status==='error'
 return `<section class="unavailable" role="status">${dot('STUDIO CLASS　/　RL-05')}
 <h2>${pending?ko('음원을 확인하고 있어요.','Checking your audio.'):error?ko('분석을 마치지 못했어요.','Analysis failed.'):ko('원음을 유지해요.','Keep the original.')}</h2>
 <p>${pending?ko('선택한 음원을 기기에서 분석해요.','Local analysis is in progress.'):error?ko('복원실을 닫고 다시 시도해 주세요.','Close repair and try again.'):ko('이 구간에는 안전하게 줄일 수 있는 금속성 떨림이 없어요. 보정 없이 다른 레슨을 연습해 보세요.','No safe reduction found. Try a different lesson without changing the sound.')}</p>
 ${pending?'':`<div class="actions">${next(ko('DAW 리버브 연습','DAW reverb lesson'),'room')}${next(ko('장비로 돌아가기','Back to repair'),'close','ghost')}</div>`}</section>`
}
function canCompare(){return moved&&amount>0&&!timer}
function render(scroll=true){
 if(closed)return
 dialog.lang=en?'en':'ko'
 dialog.classList.toggle('chooser',daw&&!gear&&step===0&&!busy)
 const body=busy||step===1&&!reg()?empty():[home,find,practice,listen,historyView][step]()
 $('root').innerHTML=`<div class="shell">${heading()}<main>${body}</main>
 <div class="note" role="status" id="note"></div><div class="bottom"><small>MASTER STUDIO　/　BY ZUSTO</small><span>${tour?ko('무음 예시 · 내 음원을 넣으면 청취 훈련과 기록이 열려요.','Silent tour · Open your audio for training and history.'):ko('음원은 기기에서만 처리해요.','Audio stays on this device.')}</span></div></div>`
 if($('name'))$('name').textContent=filename||ko('보컬 테이크 03　/　예시','Vocal take 03　/　Demo')
 if($('dial'))bind()
 if($('student')){
  $('student').onchange=e=>{
   journal.select(e.target.value);level=saved()[0]?.level??0
   reset();render(false)
  }
  $('keep').onchange=e=>{journal.remember(e.target.checked);render(false)}
 }
 all('nav [data-do]').forEach(b=>{
   const n=+b.dataset.do
   b.disabled=busy||n===1&&!tour&&!gear||n===2&&!reg()||n===3&&!canCompare()
 })
 if(tour&&step===3){
   all('.test button,[data-do="shuffle"]').forEach(b=>b.disabled=true)
   const record=root.querySelector('.pair [data-do="4"]')
   record.dataset.do='upload';record.textContent=ko('내 음원으로 시작','Open my audio')
 }
 if(busy)all('button').forEach(b=>b.disabled=true)
 draw()
 if(scroll)dialog.scrollTop=0
}

function draw(){
 for(const c of all('.wave')){
  const g=c.getContext('2d'),w=c.width=Math.round(c.clientWidth*2),h=c.height=Math.round(c.clientHeight*2),whole=c.dataset.whole==='1'
  const r=reg(),start=whole?0:r.start,end=whole?duration*sr:r.end
  g.fillStyle='#19322d';for(let x=0;x<w;x+=w/16)g.fillRect(x,0,1,h)
  for(let y=0;y<h;y+=h/4)g.fillRect(0,y,w,1)
  const range=whole?regions:[r]
  if(step!==3)for(const a of range){
   const x=(a.start-start)/(end-start)*w,W=(a.end-a.start)/(end-start)*w
   g.fillStyle=a===r?'#ff68251f':'#ffffff07';g.fillRect(x,0,Math.max(W,6),h)
  }
  let seed=34
  const rand=()=>((seed=Math.imul(16807,seed)>>>0)%1000)/1000
  const bars=Math.floor(w/5)
  for(let j=0;j<bars;j++){
    const u=j/bars,index=start+u*(end-start),x=j*5
    let z=(.12+.88*Math.abs(Math.sin(u*9+.6))**.7)*(.24+.76*Math.abs(Math.sin(48*u))**.7)*(.3+.7*rand())
    if(pcm){
      const last=Math.floor(Math.min(index+(end-start)/bars,end))
      z=0
      for(let k=Math.floor(index);k<last;k+=Math.max(1,Math.floor((last-index)/300)))z=Math.max(z,Math.abs(pcm[0][k]))
      z=Math.min(1,z*1.45)
    }
    g.fillStyle=step===3?'#e4e3d9':whole&&index>=r.start&&index<r.end?'#ff7837':'#8cdac9'
    g.fillRect(x,(1-z*.85)*h/2,3,Math.max(3,z*h*.85))
  }
  if(whole)c.onclick=e=>{
   const at=e.offsetX*end/c.clientWidth
   idx=regions.reduce((best,item,k)=>Math.abs(at-(item.start+item.end)/2)<Math.abs(at-(regions[best].start+regions[best].end)/2)?k:best,0)
   pick(idx)
  }
  if(whole)regions.forEach((a,i)=>{
    const X=a.start/end*w
    g.fillStyle=a===r?'#ff691d':'#ebebe3';g.fillRect(X,0,3,h)
    g.font='bold 20px monospace';g.fillText(String(i+1).padStart(2,'0'),Math.min(X+6,w-28),21)
  })
 }
}
function note(s){$('note').textContent=s}

function stop(){
 serial++
 gear?.stop()
 buttonPlaying?.classList.remove('playNow')
 buttonPlaying=null
}
async function audition(kind,btn,ear=-1){
 if(tour){note(ko('무음 예시예요. 내 음원을 넣고 들어 보세요.','This tour is silent. Load your own audio.'));return}
 const again=btn===buttonPlaying
 stop()
 if(!gear||again||timer)return
 const current=serial
 buttonPlaying=btn;btn.classList.add('playNow')
 const started=await gear.audition(kind,()=>{
  if(closed||serial!==current)return
  btn.classList.remove('playNow');buttonPlaying=null
  if(ear<0)return
  heard[ear]=true
  btn.firstChild.textContent=ko('다시 듣기','Replay')
  if(heard.every(Boolean)&&answer<0)all('[data-do^="answer"]').forEach(b=>b.disabled=false)
 })
 if(!started&&serial===current){stop();note(ko('재생할 수 없어요. 다시 눌러 주세요.','Playback unavailable. Try again.'))}
}
function shuffle(){
 order=Math.random()<.5?0:1;heard=[false,false];answer=-1
}
function reset(){
 clearDemo();stop();moved=false;shuffle()
 amount=baseline;gear?.adjust(baseline);mode=1
}
function pick(i){
 reset();idx=i;gear?.select(i);go(1)
}
function go(n){
 clearDemo();stop()
 if(n===3&&!canCompare()||n===2&&!reg()||n===1&&!gear&&!tour)return
 step=n;render()
}
function update(){
 if(!$('dial'))return
 const delta=amount-target()
 $('dial').style.setProperty('--arc',amount*2.7+'deg')
 $('dial').setAttribute('aria-valuenow',String(amount))
 $('val').textContent=amount
 $('bubble').hidden=level>0
 $('bubble').textContent=delta===0?ko('여기서 들어요','Listen here'):delta>0?ko('아래로 ↓','Down ↓'):ko('위로 ↑','Up ↑')
 $('moveTitle').textContent=level===2?ko('숨결과 떨림을 구분해요.','Separate breath from flutter.'):level===1?ko('귀로 강도를 맞춰 보세요.','Set the amount by ear.'):delta===0?ko('이제 같은 구간을 들어 보세요.','Listen to the same passage.'):delta<0?ko('노브를 조금 올려 보세요.','Raise the dial a little.'):ko('노브를 잡고 아래로 끌어 보세요.','Drag the dial down slowly.')
 $('move').parentElement.hidden=level>0
 $('move').textContent=amount+'%　→　'+target()+'%'
 $('hint').textContent=timer?ko('시범이 끝나면 원래 값으로 돌아가요.','Your setting returns after the demo.'):amount>70?ko('보정이 강해요. 차이만 듣기로 숨소리가 잘리는지 확인해요.','Strong reduction. Check for lost breath in Difference.'):!moved||!amount?ko('시범을 보거나 강조된 노브를 직접 움직여요.','Watch the demo or move the highlighted dial.'):ko('같은 구간에서 원음과 비교해 보세요.','Compare the same passage before and after.')
 all('[data-do="3"]').forEach(b=>b.disabled=!canCompare())
}
function changed(v){
 // Only user gestures on the borrowed control can unlock comparison.
 if(step!==2||timer||!$('dial')||amount===v)return
 stop();amount=v;moved=v!==baseline;shuffle();update()
}
function clearDemo(){
 if(!timer)return
 cancelAnimationFrame(timer);timer=0
 amount=starting;gear?.adjust(amount);update()
}
function demonstrate(){
 clearDemo();stop();starting=amount
 const began=performance.now(),reduced=matchMedia('(prefers-reduced-motion:reduce)').matches
 const goal=target()===starting?Math.min(100,starting+12):target()
 const tick=now=>{
   const u=(now-began)/1550
   if(u>=1.55){clearDemo();return}
   amount=Math.round(starting+(goal-starting)*(reduced?1:(1-Math.cos(Math.min(u,1)*Math.PI))/2))
   $('dial').style.setProperty('--arc',amount*2.7+'deg')
   // Animate the visible scale only. Never write a demo value to the console.
   update();timer=requestAnimationFrame(tick)
 }
 timer=requestAnimationFrame(tick);update()
}
function bind(){
 let d=$('dial')
 if(gear){
   const bubble=$('bubble')
   d.replaceWith(gear.dial);d=gear.dial
   d.querySelector('.bubble')?.remove()
   d.append(bubble)
   d.setAttribute('aria-label',ko('제거 강도','Reduction'))
 }else{
   // The tour is silent and disposable. It cannot save progress or apply audio.
   let drag
   const move=v=>changed(Math.max(0,Math.min(100,Math.round(v))))
   d.onpointerdown=e=>{d.setPointerCapture(e.pointerId);drag=[amount,e.clientY]}
   d.onpointermove=e=>{if(drag)move(drag[0]+(drag[1]-e.clientY)*.65)}
   d.onlostpointercapture=()=>drag=null
   d.onkeydown=e=>{
     const dir={ArrowUp:1,ArrowDown:-1,ArrowLeft:-1,ArrowRight:1}[e.key]
     if(dir){e.preventDefault();move(amount+dir)}
   }
   d.onwheel=e=>{e.preventDefault();move(amount-Math.sign(e.deltaY))}
   d.ondblclick=()=>move(baseline)
 }
 update()
}
function attach(instrument){
 if(closed){instrument.close();return}
 gear=instrument;busy=false;tour=false;step=1;regions=[];idx=0
 pcm=gear.channels;sr=gear.sr;duration=pcm[0].length/sr;offset=gear.offset
 filename=gear.label;amount=baseline=gear.amount
 moved=false;shuffle()
 // The repair dialog was just added to the top layer.
 if(dialog.open)dialog.close()
 dialog.showModal();render()
 gear.attach({exit,changed,ready(){
   regions=gear.regions;idx=gear.index
   if(idx<0&&regions.length){idx=0;gear.select(0)}
   if(!closed&&step===1)render()
 }})
}
async function startFile(file){
 if(busy||closed)return
 if(gear){go(1);return}
 if(!file&&!hasTrack()){$('file').click();return}
 clearDemo();stop();busy=true;render()
 try{
   await begin(file,attach)
   if(!gear)throw Error('Unavailable')
 }catch{
   busy=false;step=0;render()
   note(ko('음원을 열 수 없어요. 잠금이 풀린 오디오 클립 하나에 재생선을 놓거나 다른 파일을 선택해 주세요.','Select one unlocked audio clip at the playhead or choose a playable file.'))
 }
}
function exit(){
 if(closed)return
 closed=true;clearDemo();stop();listeners.abort()
 if(gear){
   gear.dial.querySelector('.bubble')?.remove()
   gear.release()
 }
 dialog.close();host.remove()
}


async function toDaw(id){
 if(!daw){
   if(/^mix1[4-8]$/.test(id)||id.startsWith('ear')||id.startsWith('coach')||id==='vocal-solo'||id==='mix'){
     const url=new URL('../../',import.meta.url)
     url.search=new URLSearchParams({lesson:1,course:id,student:journal.slot})
     window.open(url.href,'_blank','noopener')
     return
   }
   if(gear?.send){
     stop()
     busy=true
     try{
       await gear.send({course:id,level,student:journal.slot})
       note(ko('새 DAW 창에서 계속해요. 원본은 복원실에 남아 있어요.','Continue in the DAW window. Your original remains here.'))
     }catch(e){note(e.publicMessage||ko('팝업을 허용하고 다시 시도해 주세요.','Allow pop-ups and retry.'))}
     finally{busy=false}
   }else{
     const url=new URL('../../',import.meta.url)
     url.searchParams.set('lesson','1');url.searchParams.set('course',id);url.searchParams.set('level',level)
     window.open(url.href,'_blank','noopener')
   }
   return
 }
 exit();gear?.close()
 if(onDaw)onDaw(id,level)
 else{
   const button=document.getElementById('btnStudioClass')
   button.dataset.nextLesson=id;button.dataset.level=level;button.click()
 }
}
function nextLesson(){
 const code=suggestion()
 if(code!=='metal')return toDaw(code)
 if(!gear){if(!hasTrack())go(0);startFile();return}
 if(moved&&amount&&answer!==order){shuffle();go(3);return}
 if(regions.length>1)pick((idx+1)%regions.length)
 else go(1)
}
$('file').onchange=e=>{
 const file=e.target.files[0];e.target.value=''
 if(file)startFile(file)
}
root.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-do]')
 if(!btn||btn.disabled||busy)return
 const cmd=btn.dataset.do
 if(cmd==='close'){exit();return}
 if(cmd==='lang'){
   en=!en
   if(daw&&(window.MS_DAW_QA.ui.lang==='en')!==en)document.getElementById('btnLang').click()
   if(!daw&&(document.documentElement.lang==='en')!==en)document.getElementById('labLang')?.click()
   go(step);return
 }
 if(cmd==='mix14'){await toDaw('mix14');return}
 if(cmd==='ear'){await toDaw('ear');return}
 if(cmd==='coach'){await toDaw('coach');return}
 if(cmd==='vocal'){await toDaw('vocal');return}
 if(cmd==='upload'){await startFile();return}
 if(cmd==='tour'&&!gear){
   tour=true;regions=demoRegions;idx=1;sr=1;duration=143.6;offset=0;pcm=null;baseline=50
   reset();go(1);return
 }
 if(cmd.startsWith('lv')){
   const selected=Number(cmd.slice(2))
   if(level!==selected){level=selected;shuffle();moved=false}
   render(false);return
 }
 if(/^r[0-9]/.test(cmd)){pick(Number(cmd.slice(1)));return}
 if(cmd==='reveal'&&gear){exit();gear.locate();return}
 if(cmd==='show'){demonstrate();return}
 if(cmd==='reset'){reset();go(2);return}
 if(/^m[0-2]$/.test(cmd)){
   mode=+cmd[1]
   all('.key[data-do^=m]').forEach(c=>c.classList.toggle('on',c===btn))
   await audition(mode,btn);return
 }
 if(cmd==='hear'){await audition(step===1?0:mode,btn);return}
 if(cmd.startsWith('ear')){
   const i=+cmd.slice(-1)
   await audition(i===order?1:0,btn,i);return
 }
 if(cmd.startsWith('answer')&&answer<0&&heard.every(Boolean)&&gear&&canCompare()){
   answer=+cmd.slice(-1);stop()
   journal.record('metal',level,answer===order?'yes':'no',{
     from:baseline,to:amount,start:offset+reg().start/sr,end:offset+reg().end/sr})
   render(false);return
 }
 if(cmd==='shuffle'){shuffle();go(3);return}
 if(cmd==='erase'){
   if(!btn.dataset.confirm){btn.dataset.confirm='1';btn.textContent=ko('한 번 더 눌러 지우기','Confirm clear');return}
   journal.clear();shuffle();render(false);return
 }
 if(['manual','personal','room'].includes(cmd)){await toDaw(cmd);return}
 if(cmd==='more'){await nextLesson();return}
 if(cmd==='takes'||cmd==='pro'){
   exit()
   if(cmd==='pro'&&!daw){gear.transfer();return}
   gear.takes(cmd==='pro');return
 }
 if(/^\d$/.test(cmd))go(+cmd)
})
for(const type of ['pointerdown','keydown','wheel'])root.addEventListener(type,ev=>{
 if(ev.target.closest('#dial'))clearDemo()
},true)
dialog.oncancel=e=>{e.preventDefault();if(!busy)exit()}
dialog.onkeydown=e=>e.stopPropagation()
dialog.ondragover=e=>e.preventDefault()
dialog.ondrop=e=>{
 e.preventDefault();e.stopPropagation()
 if(step===0&&!hasAudio()&&e.dataTransfer.files.length===1)startFile(e.dataTransfer.files[0])
}
window.addEventListener('resize',draw,options)
window.addEventListener('pagehide',exit,options)
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearDemo();stop()}
},options)
if(gear)attach(gear)
else{dialog.showModal();render()}
}
