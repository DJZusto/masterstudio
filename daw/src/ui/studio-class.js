import {openClass} from './class-10.mjs?v=18-2';
import {journal} from './class-log.mjs?v=18';
(()=>{
'use strict';
// Loaded only when the web user opens Studio Class. Keep the normal project,
// import, recovery, recorder and export paths in place.
let progressKey=journal.legacyKey;
const progressStore={load:()=>localStorage.getItem(progressKey),save:v=>localStorage.setItem(progressKey,v),erase:()=>localStorage.removeItem(progressKey)};
document.body.insertAdjacentHTML('beforeend',`<div id="school" translate="no">
<dialog tabindex="-1" autofocus id="catalogue" aria-label="MASTER STUDIO DAW">
 <div class="paperbar"><div class="wordmark" aria-label="Master Studio"></div><span class="mono">DAW　/　STUDIO CLASS</span><button class="locale">EN</button><button class="shut" aria-label="닫기">×</button></div>
 <input hidden type="file" id="file06" accept="audio/*,.mp3,.wav,.flac,.m4a"><div id="chooser"></div>
</dialog>
<dialog id="studio07" translate="no" aria-label="Studio Class 10">
<header id="head07"><span class="grip07"></span><b>STUDIO CLASS <i>/</i> 10</b><span id="gripText"></span><button id="center07">⌖</button><button id="close07">×</button></header>
<div id="page07"></div>
</dialog>
</div>
<aside id="lesson" translate="no" hidden aria-label="Studio Class">
 <div id="band"><button class="grip07" id="float07" aria-label="Move"></button><button id="courses">STUDIO CLASS</button><button class="locale">EN</button><button id="separate09" title="별도 창으로 열기" aria-label="별도 창으로 열기"><svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4H3v13h13v-5M8 12l9-9M10 3h7v7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></button><button id="dock07">⇄</button><button id="minify" aria-label="접기">−</button><button class="shut" aria-label="닫기">×</button></div>
 <div id="tools05"><div id="difficulty"></div><button id="watch"></button></div><div id="bar"></div>
 <div id="lessonBody"><div id="copy" aria-live="polite"></div><div id="extra"></div><div id="list"></div></div>
<div id="edge08" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="lessonBody"></div><div id="grow07"></div></aside>
<button translate="no" id="resume" hidden>STUDIO CLASS</button>
<div translate="no" id="locator" hidden aria-hidden="true"><span></span></div>
<dialog id="demoStage" translate="no" aria-labelledby="demoTitle">
 <div id="light" aria-hidden="true"></div>
 <svg id="gesture" aria-hidden="true" width="100%" height="100%">
  <path id="eqGuide" fill="none" stroke="#ff7833" stroke-width="2.4"/>
  <path id="trail" fill="none" stroke="#ff702f" stroke-width="3" stroke-dasharray="4 4"/>
  <circle id="goalDot" fill="#ff621622" r="10" stroke="#ffd2ad" stroke-dasharray="3 3" stroke-width="2"/>
  <circle id="ghost" r="8" fill="#ff641b" stroke="white" stroke-width="2"/>
  <g id="clockFace"><circle r="17" fill="#1b1b1be8" stroke="#ff762c" stroke-width="2"/><path id="needle" d="M0 -6V-14" stroke="#ff8644" stroke-width="4" stroke-linecap="round"/></g>
  <g id="demoPointer">
   <circle id="pulse" r="12" stroke="#ff8039" fill="#ff6b2333" stroke-width="2"/>
   <path d="M1 1L5 32L12 24L19 38L26 34L18 21L30 20Z" stroke="#191a19" fill="#fff" stroke-width="2.1" stroke-linejoin="round"/>
  </g>
 </svg>
 <div id="demoValue"></div>
 <section id="demoCard">
  <div id="demoTop"><span class="grip07"></span><b id="demoCounter"></b><span id="demoMode"></span><button id="endDemo">×</button></div>
  <div aria-live="polite"><h2 id="demoTitle"></h2><p id="demoLine"></p></div>
  <div id="demoTrack"><div id="demoMeter"></div></div>
  <div id="demoKeys"><button id="tempo">1×</button><button id="pauseDemo"></button><button id="again"></button><button id="tryNow"></button></div>
 </section>
</dialog>
`);
let lessonTimer,lessonInput,lessonTracks=[];
function detachControls(){lessonInput?.abort();lessonInput=null}
function watchLesson(){
 clearInterval(lessonTimer);
 lessonTracks=e.tracks.slice();
 lessonTimer=setInterval(()=>{
  if(panel.hidden||dialog.open)return;
  if(step!=='load'&&(lessonTracks.length!==e.tracks.length||lessonTracks.some((t,i)=>t!==e.tracks[i]||!t.clips.length))){
   compare='';snap=null;route='';task=null;profile=null;hide();return;
  }
  if(step==='load')lessonTracks=e.tracks.slice();
  tick()
 },100)
}

let classWindow=null;
const $=id=>document.getElementById(id)||classWindow?.document.getElementById(id),
 q=s=>document.querySelector(s)||classWindow?.document.querySelector(s),
 all=s=>[...document.querySelectorAll(s),...(classWindow?.document.querySelectorAll(s)||[])];
const QA=window.MS_DAW_QA,e=QA.engine,ui=QA.ui,dialog=$('catalogue'),panel=$('lesson'),box=$('locator');
let en=ui.lang==='en',route='',step='',mode='',target='',short='',snap=null,slice=null,tests=[],compare='',heard='',timer=0,objectURL='',lastAudit=null,finished=false,busy=false,langLast='',observed=null;
const T=(a,b)=>en?b:a,arrow='<svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21 21 3M4 3h17v17"/></svg>';
const enc=s=>String(s).replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';');
function art(n){
 if(n>2)return print(n);
 let paths='',seed=93,rand=()=>((seed=1664525*seed+1013904223>>>0)/4294967296);
 const line=(x,y,a,b,col,w=1)=>'<path d="M'+x+' '+y+'L'+a+' '+b+'" stroke="'+col+'" stroke-width="'+w+'"/>';
 const rect=(x,y,w,h,col,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+col+'"/>';
 const text=(x,y,s,c)=>'<text x="'+x+'" y="'+y+'" font-family="monospace" font-weight="bold" font-size="12" fill="'+c+'">'+s+'</text>';
 const ink='#151614',paper='#f4f2e9',hot='#ff641d';
 if(n===1){
 paths+=rect(0,0,480,324,'#242421')+'<g transform="translate(25 -62) rotate(-13 240 162)">';
 for(let j=0;j<5;j++){
 const x=7+101*j,y=[192,288,120,235,160][j],accent=j===2;
 paths+=rect(x,0,97,500,'url(#panel)',3)+line(x+12,0,x+12,500,'#fff1');
 for(let k=0;k<41;k++){
 const v=k*11;
 paths+=line(x+14,v,x+(k%4?24:30),v,'#aaa9a0',1.3);
 if(k%4===0)paths+=text(x+67,v+4,12-k,'#e3ded6')
 }
 paths+=rect(x+40,0,11,500,'#080908',5)+rect(x+17,y-35,61,94,'#09090899',6)+rect(x+15,y-43,61,86,'#0b0b0b',5)+rect(x+17,y-41,57,79,accent?'url(#fire)':'url(#cap)',4)+rect(x+17,y-4,57,5,'#0c0c0c')+rect(x+18,y+2,55,1,'#fff8');
 for(let k=0;k<6;k++)paths+=line(x+20,y+(k<3?-33+k*4:16+k*4),x+71,y+(k<3?-33+k*4:16+k*4),'#0003');
 }
 paths+='</g>';
 }else{
 const cut=n===0;
 paths=rect(0,0,480,324,cut?'#171916':'#181b1c');
 for(let i=0;i<480;i+=24)paths+=line(i,0,i,324,'#ffffff14');
 for(let i=0;i<324;i+=36)paths+=line(0,i,480,i,'#ffffff12');
 if(cut)paths+=rect(141,0,174,324,'#ff5d1627');
 for(let i=0;i<480;i+=3){
 const size=cut?(.45+.55*Math.sin(i*.043)**2)*(i>140&&i<315?130:66):Math.pow((480-i)/480,.66)*147;
 let h=size*(.35+.7*rand()),color=cut?(i>140&&i<315?hot:paper):'#93cecf';
 paths+=line(i,166-h,i,166+h*(.72+.5*rand()),color,2.15);
 }
 if(cut){
 for(const x of [141,315])paths+=line(x,0,x,324,hot,2.5)+'<path d="M'+(x-10)+' 0h20v26l-10 13-10-13Z" fill="'+hot+'"/>';
 paths+=text(154,302,'IN',hot)+text(277,302,'OUT',hot)+line(154,269,302,269,hot,2);
 }else paths+='<path d="M-4 43H97Q353 43 415 271H488" stroke="#ff6621" stroke-width="4" fill="none"/>'+[97,415].map((x,i)=>rect(x-8,i?263:35,16,16,hot)).join('')+text(285,302,'FADE OUT',paper);
 }
 return '<svg aria-hidden="true" viewBox="0 0 480 324" preserveAspectRatio="xMidYMid slice"><defs>'+[['panel','#222320','#353635','#272826','#141514'],['cap','#858582','#fbfbf1','#999995','#edece4'],['fire','#b73602','#ff9a4d','#eb4915','#ff7421']].map(([key,...c])=>'<linearGradient id="'+key+'" x2="0" y2="1">'+c.map((s,i)=>'<stop offset="'+[0,.39,.6,1][i]+'" stop-color="'+s+'"/>').join('')+'</linearGradient>').join('')+'</defs>'+paths+'</svg>'
}
function print(n){
 const hot='#ff6424',mint='#9ad7cf',ivory='#f4f2e6',gold='#f1c56c',color=[mint,gold,ivory][n%3];
 let p='',seed=42;
 const path=(d,c,w=2,f='none')=>p+='<path d="'+d+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+w+'"/>';
 const line=(x,y,u,v,c,w)=>path('M'+x+' '+y+'L'+u+' '+v,c,w);
 const dot=(x,y,c=hot,r=7)=>p+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
 const label=(x,y,s,c=ivory)=>p+='<text x="'+x+'" y="'+y+'" font-size="14" letter-spacing="1" font-family="monospace" fill="'+c+'">'+s+'</text>';
 const random=()=>((seed=1664525*seed+1013904223>>>0)/4294967296);
 const wave=(x,y,w,a,g,c)=>{for(let i=0;i<w;i+=3){let h=g(i/w)*a*(.2+.8*random());line(x+i,y-h,x+i,y+h,c,2.1)}};
 for(let i=0;i<=480;i+=24)line(i,0,i,324,'#ffffff16',1);
 for(let i=0;i<=324;i+=24)line(0,i,480,i,'#ffffff16',1);
 if(n<=5){
 wave(0,167,480,132,t=>n===3?Math.sqrt(t):n===4?Math.exp(-3*(1-t)):t>.3&&t<.7?.33:.64,color);
 const points=[[[0,283],[120,110],[312,47],[480,47]],[[380,55],[96,55],[128,31],[96,55],[128,79]],[[0,156],[125,156],[174,52],[308,52],[361,156],[480,156]]][n-3];
 path('M'+points.join('L'),hot,4);points.forEach(([x,y])=>dot(x,y));
 }else if(n<=8){
 for(let i=0;i<480;i+=5){const y=140+60*Math.sin(i*.017)**2+50*random()+i/7;line(i,324,i,y,color,3)}
 let d='';for(let x=0;x<=480;x++){
 const y=n===6?98+190*Math.exp(-x*x/19000):n===7?99+112*Math.exp(-((x-188)**2)/5900):151-93/(1+Math.exp(-(x-324)/20));
 d+=(x?'L':'M')+x+' '+y;if(x===[132,188,324][n-6]){line(x,0,x,324,hot,1);dot(x,y)}
 }
 path(d,hot,4);label(28,304,'20 Hz');label(400,304,'20 kHz');
 }else if(n<12){
 if(n===10){wave(0,83,480,60,t=>t>.27&&t<.66?1:.03,mint);wave(0,227,480,73,t=>t>.27&&t<.66?.28:.9,color);path('M0 151H125L145 197H314Q338 151 377 151H480',hot,4)}
 else {line(32,300,448,24,color);path(n===9?'M32 300L222 174L448 116':'M16 265C265 265 215 59 464 59',hot,5);dot(n===9?222:240,n===9?174:162,ivory,8);label(26,76,'OUT');label(425,293,'IN')}
 }else if(n<=14){
 for(let r=60;r<=210;r+=50)p+='<circle cx="240" cy="244" r="'+r+'" stroke="#fff3" fill="none"/>';
 line(240,0,240,244,ivory,1);
 if(n===13){for(let i=0;i<540;i++){let a=random()*2-1;dot(240+a*160,157+(random()-.5)*225*(1-a*a),i%5?color:hot,1.8)}}
 else{path('M75 177Q240 -68 405 177',color,3);for(let x of [75,405]){line(x,177,240,244,hot);dot(x,177,hot,14)}if(n===14)path('M205 30L266 54L205 77Z',hot,1,hot)}
 label(43,182,'L');label(425,182,'R')
 }else{
 wave(28,161,80,125,t=>Math.exp(-2*t),hot);
 if(n===15)wave(111,161,362,109,t=>Math.exp(-3*t),color);
 else for(let j=1;j<5;j++)wave(28+j*92,161,80,125*Math.pow(.71,j),t=>Math.exp(-2*t),color);
 if(n===17){path('M0 270H28V50H108V270H480',hot,3);dot(28,50);dot(108,50)}
 }
 return '<svg aria-hidden="true" viewBox="0 0 480 324" preserveAspectRatio="xMidYMid slice"><rect width="480" height="324" fill="#171b1a"/>'+p+'</svg>'
}
const groups=[['첫 믹스','First mix'],['편집·연출','Edits'],['음색·EQ','Tone & EQ'],['다이내믹','Dynamics'],['스테레오','Stereo'],['공간·효과','Space & FX']];
const library={};
function lesson(id,name,ko,en,desc,detail,params=[],tip='',why=''){
 library[id]={id,name,title:()=>T(ko,en),desc:()=>T(desc,detail),params,tip:()=>T(tip,why)}
}
const P=(ko,en,min,max,step,val,unit)=>({label:()=>T(ko,en),min,max,step,val,unit});
const pct=(ko,en,min,max,v)=>P(ko,en,min,max,1,v,'%'),db=(ko,en,min,max,v)=>P(ko,en,min,max,.5,v,' dB');
lesson('cut','CLIP GAIN','튀는 구간 줄이기','Tame a loud part','큰 소리가 나는 곳을 찾아 그 부분만 작게 만들어요.','Split out a loud section and lower just that part.');
lesson('mix','BALANCE','두 트랙 섞기','Mix two tracks','한 트랙씩 따로 듣고 두 소리의 균형을 맞춰요.','Solo each part and balance the two faders.');
lesson('fade','FADE OUT','끝부분 다듬기','Fade the ending','마지막 음이 자연스럽게 사라지는 길이를 찾아요.','Find a fade that fits the last note.');
lesson('intro','FADE IN','첫 음을 부드럽게','Soften the opening','첫 소리가 서서히 커지게 해요. 첫 박자가 살아 있는지 들어요.','Ease into the opening without losing the first beat.',[P('시작 길이','Fade length',.01,4,.01,.65,' s')],'첫 박자가 약해지면 길이를 줄여요. 시작에 무음이 길면 차이가 작아요.','Shorten the fade for a stronger first hit. Leading silence can hide the effect.');
lesson('reverse','REVERSE','거꾸로 쌓이는 소리','Reverse a sound','짧은 악기 소리를 뒤집고 끝을 살짝 줄여 전환 효과를 만들어요.','Reverse a short hit and soften the tail for a transition.',[P('재생 방향','Direction',0,1,1,1,'dir'),P('끝 페이드','End fade',0,500,5,80,' ms')],'클립 전체가 뒤집혀요. 심벌이나 긴 잔향이 있는 소리로 실험해 보세요.','The whole clip flips. Try a cymbal hit or a sound with a long decay.');
lesson('ride','VOLUME RIDE','한 소절만 키우기','Lift a phrase','원하는 구간에 볼륨 곡선을 그려 약한 한 소절을 앞으로 꺼내요.','Draw a volume lift around a phrase that gets lost.',[db('음량 변화','Level change',-6,6,2),pct('경사 길이','Ramp length',5,45,20)],'구간 앞뒤에 점을 찍어 원래 음량으로 돌아와요. 경사가 길수록 변화가 부드러워요.','Four points return the fader to its starting value. Longer ramps soften the move.');
lesson('low','HIGH PASS','저음 울림 정리','Roll off rumble','발소리나 바람이 거슬리면 낮은 주파수부터 덜어 내요.','Filter low rumble from footsteps or wind.',[P('차단 주파수','Cutoff',20,240,5,120,' Hz')],'음이 가늘어지는 지점에서 조금 되돌려요. 킥과 베이스는 저음이 핵심이에요.','Back off as soon as the sound thins out. Bass and kick need their low end.');
lesson('mud','BELL EQ','답답한 중저음 열기','Clear the low mids','소리가 뭉치는 대역을 찾아 조금씩 깎아 봐요.','Find a boxy band and try a small cut.',[P('중심 주파수','Frequency',160,550,5,280,' Hz'),db('줄이는 양','Cut',-8,0,-3)],'목소리의 두께도 이 대역에 있어요. 얇게 들리면 1 dB씩 되돌려요.','Body lives here too. Add 1 dB back at a time if the result sounds thin.');
lesson('air','HIGH SHELF','고음에 빛 더하기','Open the top end','숨소리와 심벌을 들으며 밝기와 날카로움 사이의 균형을 찾아요.','Balance breath and cymbal detail against harshness.',[P('시작 주파수','Frequency',4000,15000,100,8500,' Hz'),db('밝기','Gain',-5,5,2)],'치찰음이 먼저 튀면 게인을 낮추거나 시작 주파수를 높여요.','If S sounds jump forward, reduce gain or raise the frequency.');
lesson('comp','COMPRESSOR','강약 차이 좁히기','Control dynamics','큰 소리를 얼마나 누를지 기준과 비율을 정해요.','Choose when to compress loud notes and by how much.',[db('기준 음량','Threshold',-48,-4,-24),P('압축 비율','Ratio',1,8,.5,3,'∶1')],'기준을 낮출수록 더 자주 작동해요. 소리 크기보다 첫 타격과 숨의 변화를 들어요.','Lower thresholds catch more notes. Listen for softened attacks and breath, as loudness can change.');
lesson('duck','SIDECHAIN','보컬에 자리 내주기','Duck the backing','보컬이 나올 때만 반주를 낮추고 빈 곳에서 다시 올려요.','Let the lead dip the backing only when it comes in.',[db('최대 감소','Max reduction',1,10,4),db('감지 기준','Threshold',-48,-8,-32)],'S로 골랐던 트랙이 기준이에요. 반주가 출렁이면 최대 감소를 줄이고, 반응이 없으면 기준을 낮춰요.','The soloed track triggers the dip. Ease the depth if it pumps or lower threshold if nothing happens.');
lesson('sat','SATURATION','배음으로 질감 더하기','Add harmonics','작은 스피커에서도 악기 윤곽이 들리도록 배음을 더해 봐요.','Bring out an instrument’s outline with gentle saturation.',[pct('드라이브','Drive',1,80,18),db('음량 보정','Trim',-8,0,-1)],'더 커진 소리를 더 좋다고 느끼기 쉬워요. 음량을 비슷하게 맞춘 뒤 거친 느낌을 비교해요.','Match levels by ear with Trim before judging the extra texture.');
lesson('pan','PAN PAIR','악기를 좌우로 나누기','Place two parts','두 연주를 왼쪽과 오른쪽에 배치해 서로 구분해 들어요.','Separate two performances by moving them to opposite sides.',[pct('첫 트랙','Track 1',-95,95,-40),pct('둘째 트랙','Track 2',-95,95,40)],'음수는 왼쪽, 양수는 오른쪽이에요. 다른 테이크를 넣고 중앙에 얼마나 공간이 생기는지 들어요.','Negative moves left, positive moves right. Use different takes and listen to the center.');
lesson('width','STEREO WIDTH','공간의 폭 조절','Shape stereo width','중앙을 기준으로 양옆의 소리를 좁히거나 넓혀요.','Narrow or widen the sides around a stable center.',[pct('스테레오 폭','Width',5,150,120)],'100%가 기본이에요. 좌우가 똑같은 모노 파일은 차이가 거의 없어요.','100% is unity. A mono source has little or no side information.');
lesson('sweep','PAN MOTION','좌우로 이동시키기','Move across the mix','한 구간 안에서 소리가 왼쪽에서 오른쪽으로 지나가게 해요.','Move a sound across the field during one passage.',[pct('이동 폭','Travel',10,90,60),P('이동 방향','Direction',0,1,1,0,'way')],'시작과 끝은 원래 위치로 돌아와요. 헤드폰으로 움직임과 중심을 함께 확인해요.','The pan returns to its starting point. Check the movement on headphones.');
lesson('room','REVERB','목소리에 공간 만들기','Give vocals space','목소리 뒤에 남는 잔향의 양을 조절해 거리감을 만들어요.','Use a reverb send to place the voice nearer or farther away.',[pct('리버브 전송','Reverb send',0,65,22)],'단어와 단어 사이의 여백에 집중해요. 발음이 흐려지기 직전까지 줄여 보세요.','Listen between words. Back off until the consonants stay clear.');
lesson('echo','DELAY','박자 사이에 메아리','Add an echo','한 음이 지나간 뒤 반복되는 소리를 원음과 섞어요.','Blend repeats into the gaps between notes.',[pct('딜레이 전송','Delay send',0,65,24)],'다음 음을 덮지 않도록 반복음의 크기를 줄여요. 짧고 간격이 있는 소리가 좋아요.','Short notes with gaps work well. Keep repeats below the next note.');
lesson('throw','DELAY THROW','한 단어에만 메아리','Echo one word','원하는 단어가 나올 때만 딜레이로 보내고 곧바로 닫아요.','Send one word to the delay and close the send immediately.',[P('전송 길이','Send length',.1,1.8,.05,.45,' s'),pct('딜레이 전송','Delay send',5,80,45)],'구간 시작점을 단어 앞에 맞춰요. 다음 단어까지 울리면 전송 길이를 줄여요.','Place the start just before a word. Shorten the send if it catches the next word.');
const routes=Object.keys(library),course=()=>library[route],custom=()=>!!course()?.params.length;
const two=(id=route)=>['mix','pan','duck'].includes(id),soloTask=()=>['mix','duck'].includes(route);
const number=i=>String(i+1).padStart(2,'0');
let group=0;
const done=new Set();
function catalogue(){
 stopOriginal();
 if(personalView){profileScreen();return}
 $('chooser').innerHTML=top06()+'<div class="headline"><h1 tabindex="-1" autofocus>'+T('내 곡, 어디부터 손볼까요','What needs work')+'<i>?</i></h1><span>'+T('내 음원으로 배우는 18가지 작업. <br>막히면 시범 보기를 눌러요.','18 lessons with your audio. <br>Watch a demo at any step.')+'</span></div><div id="courseLevels"></div><nav id="subjects">'+[...groups,['전체 보기','All 18']].map(([a,b],i)=>'<button data-group="'+i+'" aria-pressed="'+(group===i)+'">'+T(a,b)+'</button>').join('')+'</nav><div class="covers">'+routes.map((r,i)=>{
 const c=library[r];if(group!==6&&Math.floor(i/3)!==group)return '';
 return '<button data-route="'+r+'" class="choice"><span class="plate">'+art(i)+'<span class="idtag">'+number(i)+'</span></span><span class="mono">'+c.name+'　/　'+(two(r)?'2 FILES':'1 FILE')+'</span><strong>'+c.title()+arrow+'</strong><span class="desc">'+c.desc()+'</span>'+(done.has(r)?'<small>'+T('비교 완료','Compared')+'</small>':'')+'</button>'
 }).join('')+'</div><div class="actions"><small>'+T('MASTER STUDIO DAW · 웹','MASTER STUDIO DAW · Web')+'</small><button id="free">'+T('안내 없이 둘러보기','Explore without tips')+'</button><a href="https://masterstudio.work/daw/" rel="noopener noreferrer" target="_blank">'+T('웹 DAW 열기','Open web DAW')+arrow+'</a></div>';
 link06();modes($("courseLevels"),true);
 all('[data-route]').forEach(b=>b.onclick=()=>start(b.dataset.route));
 all('[data-group]').forEach(b=>b.onclick=()=>{group=+b.dataset.group;catalogue();q('[data-group="'+group+'"]').focus({preventScroll:true})});
 $('free').onclick=hide;
}
let values=[],original=null,committed=false;
const autoKey=()=>({ride:'volume',sweep:'pan',throw:'auxDelay'})[route];
function capture(){
 const t=first(),c=slot();
 switch(route){
 case 'margin':return [c.gainDb];
 case 'intro':return [c.fadeIn];
 case 'reverse':return [c.reversed,c.fadeOut];
 case 'low':return [t.hpfHz];
 case 'mud':case 'air':return [{...t.eq[route==='mud'?2:7]}];
 case 'comp':return [{...t.comp}];
 case 'duck':return [{...tracks()[1-selected].sidechain}];
 case 'sat':return [t.satOn,t.sat,t.trimDb];
 case 'pan':return tracks().map(x=>x.pan);
 case 'width':return [e.master.stereoWidth];
 case 'room':return [t.auxReverb];
 case 'echo':return [t.auxDelay];
 default:return [t.automation[autoKey()].map(x=>({...x}))];
 }
}
function restoreState(v){
 const t=first(),c=slot();
 if(!v||!c)return;
 switch(route){
 case 'margin':c.gainDb=v[0];break;
 case 'intro':c.fadeIn=v[0];break;
 case 'reverse':[c.reversed,c.fadeOut]=v;break;
 case 'low':t.hpfHz=v[0];break;
 case 'mud':case 'air':t.eq[route==='mud'?2:7]={...v[0]};break;
 case 'comp':t.comp={...v[0]};break;
 case 'duck':if(tracks()[1-selected])tracks()[1-selected].sidechain={...v[0]};break;
 case 'sat':[t.satOn,t.sat,t.trimDb]=v;break;
 case 'pan':tracks().forEach((x,i)=>x.pan=v[i]);break;
 case 'width':e.master.stereoWidth=v[0];break;
 case 'room':t.auxReverb=v[0];break;
 case 'echo':t.auxDelay=v[0];break;
 default:t.automation[autoKey()]=v[0].map(x=>({...x}));
 }
}
function createPatch(){
 const [x,y]=values,t=first(),clip=slot(),span=windowEnd-windowStart;
 switch(route){
 case 'margin':return [x];
 case 'intro':return [Math.min(clip.duration,x)];
 case 'reverse':return [!!x,Math.min(clip.duration,y/1000)];
 case 'low':return [x];
 case 'mud':case 'air':return [{...original[0],freq:x,gainDb:y}];
 case 'comp':return [{...original[0],on:true,thresholdDb:x,ratio:y}];
 case 'duck':return [{...original[0],enabled:true,sourceTrackId:tracks()[selected].id,depthDb:x,thresholdDb:y}];
 case 'sat':return [true,x/100,original[2]+y];
 case 'pan':return [x/100,y/100];
 case 'width':return [x/100];
 case 'room':case 'echo':return [x/100];
 default:{
 const key=autoKey(),home=t[key==='volume'?'faderDb':key],start=windowStart,end=route==='throw'?start+Math.min(span,x):windowEnd;
 if(task&&route==='ride'){
 const begin=task.focus,last=task.stop;
 const ramp=Math.min((last-begin)*.4,(last-begin)*y/100);
 return [[{time:begin,value:home},{time:begin+ramp,value:home+x},{time:last-ramp,value:home+x},{time:last,value:home}]]
 }
 const ramp=(end-start)*(route==='ride'?y/100:route==='sweep'?.2:.09);
 const amount=route==='ride'?Math.min(6,home+x):route==='throw'?y/100:x/100*(y?1:-1);
 return [[{time:start,value:home},{time:start+ramp,value:amount},{time:end-ramp,value:route==='sweep'?-amount:amount},{time:end,value:home}]]
 }
 }
}
// Demo playback and other controls must never count as practicing a send.
let practicedSend=null;
document.addEventListener('daw-send-commit',ev=>{
 if(panel.hidden||showing||step!=='edit'||!sendLesson()||ev.detail.trackId!==first()?.id)return;
 if(ev.detail.key!==(route==='room'?'auxReverb':'auxDelay'))return;
 practicedSend=ev.detail.value;
 follow()
});
const changed=()=>sendLesson()
 ? practicedSend!==null && practicedSend===capture()[0] && practicedSend!==original?.[0]
 : JSON.stringify(capture())!==JSON.stringify(original);
function stage(){
 original=capture();values=course().params.map(x=>x.val);committed=false;
}
function describe(v,p){
 if(p.unit==='dir')return v?T('역방향','Reverse'):T('정방향','Forward');
 if(p.unit==='way')return v?'R → L':'L → R';
 return +v.toFixed(2)+p.unit
}
function sliders(host,params,arr,update){
 params.forEach((p,i)=>{
 const label=document.createElement('label');label.className='parameter';
 label.innerHTML='<span>'+p.label()+'</span><output></output><input type="range" min="'+p.min+'" max="'+p.max+'" step="'+p.step+'">';
 const input=label.querySelector('input'),out=label.querySelector('output');input.value=arr[i];
 const refresh=()=>{out.textContent=describe(arr[i],p);input.setAttribute('aria-valuetext',out.textContent)};
 refresh();input.oninput=()=>{arr[i]=+input.value;refresh();update()};
 host.append(label)
 })
}
function editor(act,add){
 const params=course().params.map(p=>({...p}));
 if(route==='intro'||route==='reverse'||route==='throw'){
 const i=route==='reverse'?1:0,p=params[i];
 p.max=Math.min(p.max,Math.floor((windowEnd-windowStart)*(i?1000:1)/p.step)*p.step);
 values[i]=Math.min(values[i],p.max)
 }
 const apply=()=>{
 stopTest();stop();restoreState(createPatch());redraw();committed=false;
 if(rack()){window.MS_PRO_UI.renderPluginRackKnobs();window.MS_PRO_UI.renderEq8Canvas()}
 if(route==='margin')$('rngMicroClipGain').value=values[0];
 if(route==='intro')$('numFadeInMs').value=Math.round(values[0]*1000);
 if(route==='reverse')$('numFadeOutMs').value=values[1];
 tell();
 accept.disabled=!changed();
 preview.textContent=level?T('내 설정 듣기','Play settings'):T('이 값으로 듣기','Listen again')
 };
 const hands=nativeTab() && route!=='sat';
 if(!hands)sliders(act,params,values,apply);
 if(nativeTab())guide09(act);
 const preview=add(T('연습값으로 듣기','Hear example'),()=>{
 if((level||hands)&&!changed())return;
 if(!changed()){values.splice(0,values.length,...aims);params.forEach((p,i)=>values[i]=Math.max(p.min,Math.min(p.max,values[i])));apply();paint()}
 else if(!nativeTab())apply();
 audition('P')
 },'preview','minor');
 const accept=add(T('비교하러 가기','Compare changes'),()=>{
 stopTest();stop();if(!changed())return;
 if(!committed&&!sendLesson())e.pushHistory(course().name);
 committed=true;go('compare')
 },'accept');
 accept.disabled=!changed();if(changed())preview.textContent=T('이 값으로 듣기','Play settings');
 add(T('조절 전으로 복원','Restore previous'),()=>{stopTest();stop();restoreState(original);redraw();if(committed||sendLesson()&&practicedSend!==null)e.pushHistory('Restore '+course().name);stage();beginCoach();showStation();paint()},'restore','minor')
}
function passage(act){
 if(!custom()||['intro','reverse'].includes(route))return;
 const end=Math.min(...tracks().map(t=>t.buffers[0].length/e.sampleRate)),dur=Math.min(end,5);
 if(end<.4)return;
 const adjust=['ride','sweep'].includes(route),length=[windowEnd-windowStart];
 const params=[P('시작 위치','Start',0,Math.floor((end-.26)*100)/100,.01,0,' s')];
 sliders(act,params,[windowStart],function(){
 stop();
 windowStart=+act.querySelector('input').value;windowEnd=Math.min(end,windowStart+(adjust?length[0]:dur));
 seek(windowStart);const fig=q('#lesson figure');fig.querySelector('svg').outerHTML=shape();
 fig.querySelector('b').textContent=seconds(windowStart)+' – '+seconds(windowEnd)
 });
 if(adjust){
 sliders(act,[P('구간 길이','Duration',.25,Math.min(end,7),.05,0,' s')],length,()=>{
 stop();windowEnd=Math.min(end,windowStart+length[0]);q('#lesson figure svg').outerHTML=shape();
 q('#lesson figcaption b').textContent=seconds(windowStart)+' – '+seconds(windowEnd)
 })
 }
}
const EQ=()=>route==='mud'||route==='air';
const rack=()=>['mud','air','comp','low','sat','duck'].includes(route);
const sendLesson=()=>route==='room'||route==='echo';
const nativeTab=()=>sendLesson()?'mixer':rack()?'plugins':['pan','width'].includes(route)?'mixer':['reverse','intro','fade','cut','margin'].includes(route)?'microedit':'';
let exercise=0,aims=[],startValues=[],coachKey='',moving=false;
function readLive(){
 if(!custom())return [getter()];
 const t=first(),c=slot();
 switch(route){
 case 'mud':case 'air':{const b=t.eq[route==='mud'?2:7];return [b.freq,b.gainDb]}
 case 'margin':return [c.gainDb];
 case 'intro':return [c.fadeIn];
 case 'reverse':return [+c.reversed,c.fadeOut*1000];
 case 'low':return [t.hpfHz];
 case 'comp':return [t.comp.thresholdDb,t.comp.ratio];
 case 'sat':return [t.sat*100,t.trimDb-original[2]];
 case 'pan':return tracks().map(x=>x.pan*100);
 case 'duck':{const sc=tracks()[1-selected].sidechain;return [sc.depthDb,sc.thresholdDb]}
 case 'width':return [e.master.stereoWidth*100];
 case 'room':return [t.auxReverb*100];
 case 'echo':return [t.auxDelay*100];
 default:return values;
 }
}
function beginCoach(){
 practicedSend=null;
 exercise=0;coachKey='';
 if(!custom()){
 aims=[route==='fade'?Math.min(slot().duration,1):base[0]-3];startValues=base.slice();customAims();return
 }
 aims=course().params.map(p=>p.val);
 const t=first();
 const initial={ride:[0,20],sweep:[10,0],throw:[.45,5]};
 startValues=[...(initial[route]||readLive())];
 if(route==='intro')aims[0]=Math.min(aims[0],slot().duration*.8);
 if(route==='reverse')aims[0]=1-startValues[0];
 if(route==='throw')aims[0]=Math.min(aims[0],windowEnd-windowStart);
 values=startValues.slice();customAims();
 if(aims.every((v,i)=>Math.abs(v-startValues[i])<.001)){
 const p=course().params[0];aims[0]=Math.max(p.min,p.val-Math.max(p.step,Math.round((p.max-p.min)/8/p.step)*p.step))
 }
}
function showStation(){
 if(step!=='edit')return;
 const tab=nativeTab();
 document.body.dataset.practice=route;
 if(!tab)return;
 e.selectedTrackId=tracks()[route==='duck'?1-selected:0].id;
 if(ui.mode==='simple')QA.setMode('guide');
 if(sendLesson())QA.renderMixer();
 QA.toggleBottom(true);q('[data-btab="'+tab+'"]').click();
 if(rack()){
 window.MS_PRO_UI.renderPluginRackKnobs();
 requestAnimationFrame(()=>window.MS_PRO_UI.renderEq8Canvas())
 }
}
function plans(){
 const dial=id=>'[data-knob="'+id+'"] .ms-knob-dial';
 const item=(i,key,ko,en,type='dial')=>({i,key,name:T(ko,en),type});
 const pick=i=>'#act .parameter:nth-of-type('+(i+1)+') input';
 switch(route){
 case 'margin':case 'cut':return [item(0,'#rngMicroClipGain','정밀 파형 · 클립 게인','Clip gain','slide')];
 case 'mix':return [item(0,'.trk-row:nth-child('+(2-selected)+') .trk-fader-mini',(2-selected)+'번 트랙 · 음량','Track '+(2-selected)+' · Level','slide')];
 case 'fade':return [item(0,'#numFadeOutMs','정밀 파형 · 뒤쪽 페이드','Fade out','field')];
 case 'intro':return [item(0,'#numFadeInMs','정밀 파형 · 앞쪽 페이드','Fade in','field')];
 case 'reverse':return [item(0,'#btnMicroReverse','정밀 파형 · 역재생','Reverse','tap'),item(1,'#numFadeOutMs','끝 페이드','Fade out','field')];
 case 'mud':case 'air':{const n=route==='mud'?3:8;return [item(1,'#eq8Canvas','EQ · '+n+'번 점','EQ · Point '+n,'eq')]}
 case 'low':return [item(0,dial('plg_hpf'),'EQ/컴프 · HPF','EQ/Comp · HPF')];
 case 'comp':return [item(0,dial('plg_thr'),'압축 기준 · THR','Threshold · THR'),item(1,dial('plg_rat'),'압축 비율 · RATIO','Compression · RATIO')];
 case 'sat':return [item(0,dial('plg_sat'),'드라이브 · SAT','Drive · SAT'),item(1,pick(1),'음량 보정','Trim','local')];
 case 'pan':return tracks().map((t,i)=>item(i,dial('pan_'+t.id),(i+1)+'번 트랙 · PAN','Track '+(i+1)+' · PAN','pan'));
 case 'duck':return [item(0,'#rngScDepth','반주 · 감소량','Backing · Depth','slide'),item(1,'#rngScThr','반주 · 문턱','Backing · Threshold','slide')];
 case 'room':return [item(0,dial('auxReverb_'+first().id),'리버브 전송 · REVERB','Reverb send · REVERB')];
 case 'echo':return [item(0,dial('auxDelay_'+first().id),'딜레이 전송 · DELAY','Delay send · DELAY')];
 case 'width':return [item(0,dial('master_width'),'출력 · WIDTH','Output · WIDTH')];
 default:return course().params.map((p,i)=>item(i,pick(i),p.label(),p.label(),'local')).filter(x=>aims[x.i]!==startValues[x.i]);
 }
}
function gainText(v,i,type){
 if(type==='field')return Math.round(v*(route==='reverse'?1:1000))+' ms';
 if(!custom())return v.toFixed(1)+' dB';
 return describe(v,course().params[i])
}
function tell(){
 if(showing||panel.hidden||dialog.open||step!=='edit'||!$('coach')||!first()||!slot()||two()&&tracks().length!==2)return;
 const rows=plans(),now=readLive();
 if(!rows.length||!Number.isFinite(now[rows[0].i]))return;
 const native=custom()&&nativeTab();
 if(native&&!compare){
 now.forEach((v,i)=>{
 if(Math.abs(values[i]-v)<.0001)return;
 values[i]=v;
 const input=all('#act .parameter input')[i];if(!input)return;
 input.value=v;input.previousElementSibling.textContent=describe(v,course().params[i]);input.setAttribute('aria-valuetext',input.previousElementSibling.textContent)
 });
 const edited=changed();
 $('accept').disabled=!edited;
 if(route==='sat'&&!level)$('preview').textContent=edited?T('이 값으로 듣기','Play settings'):T('연습값으로 듣기','Hear example');
 }
 if(level===1){
 const active=rows.findIndex(r=>Math.abs(now[r.i]-startValues[r.i])<.0001);
 exercise=active<0?rows.length-1:active
 }
 if(custom()&&(level>0||native&&route!=='sat')){
  const preview=$('preview'),label=T('내 설정 듣기','Play settings');
  preview.disabled=!changed();
  if(preview.textContent!==label)preview.textContent=label;
 }
 if(modeFeedback(rows,now))return;
 const close=x=>Math.abs(now[x.i]-aims[x.i])<=({eq:.45,dial:route==='comp'?(x.i?.1:.5):2,pan:3,slide:.5,field:route==='reverse'?5:.02,local:course().params[x.i]?.step*.51}[x.type]||.001);
 if(!moving){const wanted=rows.findIndex(x=>!close(x));exercise=wanted===-1?rows.length:wanted}
 const finish=exercise===rows.length&&(!sendLesson()||changed());
 const {key,i,name,type}=rows[Math.min(exercise,rows.length-1)];
 const v=now[i],goal=aims[i],positive=v<goal;
 const current=gainText(v,i,type),to=gainText(goal,i,type);
 let move=type==='field'?T('숫자를 입력해요','Enter the value'):type==='tap'?T('버튼을 눌러요','Press the button'):
 type==='eq'||type==='dial'?positive?T('위로 드래그','Drag up'):T('아래로 드래그','Drag down'):
 positive?T('오른쪽으로','Slide right'):T('왼쪽으로','Slide left');
 const isHere=type==='local'||!q(key)?.getClientRects().length;
 let fallback=isHere;
 if(fallback&&native&&type!=='local')move=T('조작 위치 다시 찾기','Show control in DAW');
 else if(fallback&&custom()&&!['tap','field'].includes(type))move=positive?T('오른쪽으로','Slide right'):T('왼쪽으로','Slide left');
 const cue=finish?T('연습값에 도착했어요','On target'):name;
 const itemKey=[cue,move,current,to,exercise,en,finish,fallback].join('/');
 if(itemKey===coachKey)return;
 coachKey=itemKey;
 const instruction=$('coach');
 instruction.classList.toggle('achieved',finish);
 instruction.innerHTML='<b>'+(!finish&&rows.length>1?(exercise+1)+' / '+rows.length+'　':'')+cue+'</b><strong>'+(finish?T('이제 소리를 비교해요','Compare the sound'):move+'　'+to)+'</strong><span>'+T('현재 ','Now ')+current+'　/　'+T('연습값 ','Try ')+to+'</span>';
 const row=all('#act .parameter');
 if(row[i]){
 const input=row[i].lastElementChild;
 row[i].style.setProperty('--pos',(input.value-input.min)/(input.max-input.min));
 row[i].classList.toggle('localTarget',fallback);
 }
 row.forEach((x,j)=>{x.classList.toggle('pointHere',!finish&&j===i);x.style.setProperty('--goal',Math.max(0,Math.min(1,(aims[j]-x.lastElementChild.min)/(x.lastElementChild.max-x.lastElementChild.min))))});
 target=finish?'':fallback?'':key;
 short=type==='tap'?move:type==='eq'?name+' · '+move+' '+to:move+' '+to;
 box.classList.toggle('pin',type==='eq'||type==='dial'||type==='pan'||type==='slide');
 box.dataset.motion=type==='eq'||type==='dial'?positive?'up':'down':type==='pan'||type==='slide'?positive?'right':'left':'';
 $('accept').classList.toggle('pointNow',finish);
 if(finish||fallback)box.hidden=true;
}
function pinpoint(node){
 const r=node.getBoundingClientRect();
 if(node.type==='range'&&step==='edit'){
 const pos=(node.value-node.min)/(node.max-node.min);
 return new DOMRect(r.x+7+(r.width-14)*pos-10,r.y+r.height/2-10,20,20)
 }
 if(node.id!=='eq8Canvas'||!EQ())return r;
 const b=first().eq[route==='mud'?2:7];
 return new DOMRect(r.x+14+Math.log10(Math.max(20,b.freq)/20)/3*(r.width-28)-10,r.y+r.height/2-b.gainDb*r.height/30-10,20,20)
}
function follow(){
 coachKey='';tell();locate(true)
}
window.addEventListener('pointerdown',ev=>{
 if(showing||panel.hidden||step!=='edit'||ev.target.closest('#lesson'))return;
 if(compare)stopTest();
 moving=true
},true);
window.addEventListener('pointerup',()=>{if(moving){moving=false;requestAnimationFrame(follow)}});
window.addEventListener('pointercancel',()=>{moving=false});
document.addEventListener('input',ev=>{
 if(showing||panel.hidden||step!=='edit'||!custom())return;
 const id=ev.target.id;
 if(route==='margin'&&id==='rngMicroClipGain'){slot().gainDb=+ev.target.value;QA.refreshAllDiagnostics()}
 if(route==='intro'&&id==='numFadeInMs'||route==='reverse'&&id==='numFadeOutMs'){
 const n=+ev.target.value;
 if(ev.target.value&&n>=0&&n<=3000)slot()[route==='intro'?'fadeIn':'fadeOut']=Math.min(slot().duration,n/1000)
 }
 if(route==='duck'&&['rngScDepth','rngScThr'].includes(id)){
 Object.assign(tracks()[1-selected].sidechain,{enabled:true,sourceTrackId:tracks()[selected].id})
 }
 tell()
});
let base=[],windowStart=0,windowEnd=0,selected=0,startCount=0,didUndo=false,cut1=0,cut2=0,peak=0,energiesByTrack=[],notice='',fileCount=0,editId='',stepOrder=[],bound=null,marked='',invalid=false;
const seconds=v=>Math.max(0,v).toFixed(2)+' s',tracks=()=>e.tracks,first=()=>tracks()[0],slot=()=>route==='cut'?first()?.clips.find(c=>c.id===editId):first()?.clips.at(-1);
const onSmall=()=>matchMedia('(max-width:1080px),(max-height:600px)').matches;
const getter=()=>custom()?capture():route==='mix'?tracks()[1-selected]?.faderDb:route==='cut'?slot()?.gainDb:slot()?.fadeOut;
function stop(){if(e.playing)$('btnPlay').click()}
function seek(t){
 e.seek(Math.max(0,t));
 const span=$('timelineWrap').clientWidth/Math.max(1,ui.pxPerSec);
 ui.scrollSec=Math.max(0,Math.min(Math.max(0,e.duration-span),t-span*.38))
}
function redraw(){
 QA.renderTrackHeaders();QA.renderMixer();QA.renderInserts();
 if(sendLesson())QA.renderInspector();
 QA.refreshAllDiagnostics()
}
function write(v){
 if(custom()){restoreState(v);return}
 if(route==='mix'){
  const tr=tracks()[1-selected];if(tr)e.setTrackFader(tr.id,v)
 }else{
  if(!slot())return;
  if(route==='cut')slot().gainDb=v;else slot().fadeOut=v;
 }
}
function stopTest(){
 clearTimeout(timer);ui.lessonPreview=false;
 if(compare){compare="";stop();if(snap!==null){write(snap);redraw()}snap=null}
 if($('playPrint'))$('playPrint').pause()
}
function listen(at){
 stop();seek(at);$('btnPlay').click()
}
let loggedComparison=false;
function audition(which){
 stopTest();stop();snap=which==='P'?null:getter();compare=which;
 if(which==='A'){ui.lessonPreview=true;write(custom()?original:base[0])}
 redraw();if(which!=="P")paint();listen(Math.max(0,windowStart-(task||route==='mix'?0:.45)));
 const deadline=performance.now()+14000;
 let began=0;
 const tick=()=>{
 if(compare!==which)return;
 if(e.playing&&!e.pendingPlay&&e.ctx?.state==='running'){
 if(!began)began=performance.now();
 if(which!=='P'&&performance.now()-began>Math.min(170,e.duration*220)){heard=which==='A'?'A':heard==='A'||heard==='AB'?'AB':'';if(heard==='AB'&&!loggedComparison){
   loggedComparison=true;
   journal.record(route,level,'compared');
  }
  for(const key of ['toSave','next'])if($(key))$(key).disabled=heard!=='AB'}
 if(e.getCurrentTime()>=windowEnd-.02||e.getCurrentTime()<windowStart-.6||performance.now()-began>8300){stopTest();paint();return}
 }
 if(performance.now()>deadline||(!e.playing&&began)){stopTest();paint();return}
 timer=setTimeout(tick,35)
 };
 tick()
}
function analyze(){
 const len=Math.min(...tracks().map(t=>t.buffers[0].length)),sr=e.sampleRate;
 const span=len/sr,bin=Math.max(1,Math.floor(len/192));
 const energies=tracks().map(t=>{
  const [L,R]=t.buffers,arr=[];
  for(let a=0;a<192;a++){
   const k=a*bin,step=Math.max(1,Math.floor(bin/2304));let sum=0,n=0;
   for(let i=k;i<k+bin&&i<len;i+=step){sum+=L[i]*L[i]+R[i]*R[i];n++}
   arr.push(sum/Math.max(1,2*n))
  }return arr
 });
 const width=Math.max(1,Math.min(60,Math.round(192*(route==='cut'?1.7:5)/span)));
 let best=0,max=-1;
 for(let i=2;i<=190-width;i++){
  const power=energies.map(row=>row.slice(i,i+width).reduce((a,x)=>a+x,0)/width);
  const score=two()?Math.sqrt(power[0]*power[1]):power[0];
  if(score>max){max=score;best=i}
 }
 peak=max;windowStart=best*span/192;windowEnd=(best+width)*span/192;
 if(custom()){windowStart=Math.max(0,Math.min(span-5,(windowStart+windowEnd)/2-2.5));if(route==='intro'||route==='reverse')windowStart=0;windowEnd=Math.min(span,windowStart+5)}
 if(route==='fade'){windowEnd=span;windowStart=Math.max(0,span-6)}
 energiesByTrack=energies.map(row=>Math.sqrt(row.slice(best,best+width).reduce((a,x)=>a+x,0)/width));
 slice=energies.map(row=>row.map(x=>Math.sqrt(x)));
 if(two()&&!max){windowStart=0;windowEnd=Math.min(6,span)}
}
function compatible(id){
 const single=['cut','intro','reverse','fade','margin'].includes(id);
 if(single&&tracks().some(t=>t.clips.length!==1))return false;
 const key={room:'auxReverb',echo:'auxDelay',throw:'auxDelay',sweep:'pan',pan:'pan',mix:'volume',ride:'volume'}[id];
 return !key||!tracks().some(t=>t.automation?.[key]?.length)
}
function ready(){
 const required=two()?2:1;
 if(e.tracks.length!==required){go('load');return}
 if(!compatible(route)||!tracks().every(t=>t.clips.length&&t.buffers?.[0]?.length/e.sampleRate>.25)){go('invalid');return}
 original=null;selected=0;startCount=first().clips.length;didUndo=false;cut1=cut2=0;
 e.selectedTrackId=first().id;
 analyze();base=[route==='mix'?tracks()[1].faderDb:route==='fade'?slot().fadeOut:0];fileCount=tracks().length;
 stop();seek(windowStart);redraw();go('play')
}
function start(r){
 task=null;
 stopTest();stop();
 if(r===route&&step&&tracks().length&&step!=='finish'){show();paint();return}
 if(tracks().length&&(!compatible(r)||tracks().length>(two(r)?2:1))){
 $('chooser').innerHTML='<div class="headline"><h1>'+T('기존 작업을 유지할게요','Keep your current work')+'<i>.</i></h1></div><p>'+T('이 과정은 새 음원으로 시작해요. 현재 작업은 그대로 두고 새 탭에서 레슨을 열 수 있어요.','This lesson starts with fresh audio. Open another tab to keep this session intact.')+'</p><div class="actions"><button id="returnClass">'+T('돌아가기','Back')+'</button><a href="./?lesson=1" target="_blank" rel="noopener">'+T('새 레슨 열기','New session')+arrow+'</a></div>';
 $('returnClass').onclick=catalogue;return
 }
 route=r;heard='';lastAudit=null;finished=false;notice='';show();
 $('audioFileInput').accept='audio/*,.wav,.mp3,.m4a,.flac';$('audioFileInput').multiple=two(r);
 if(tracks().length)ready();else go('load');
}
function go(k){
 document.body.dataset.practice='';box.classList.remove('pin');box.dataset.motion='';coachKey='';
 const again=step==='compare';
 started=false;step=k;panel.dataset.step=k;marked='';bound=null;
 if(k==='edit'&&custom()){stop();if(!original)stage();seek(windowStart)}
 if(k==='edit'&&!custom()){
 detachControls();
 e.selectedTrackId=first().id;
 stop();seek(route==='cut'?(cut1+cut2)/2:route==='fade'?Math.max(.01,e.duration-.1):windowStart);
 if(route!=='mix'){
  QA.toggleBottom(true);q('[data-btab="microedit"]').click()
 }
 }
 if(k==='compare'&&task)dockClass09();
 if(k==='compare'){stop();heard='';loggedComparison=false;if(onSmall())QA.toggleBottom(false)}
 if(k==='save')stopTest();
 if(k==='edit'){if(!again||!aims.length)beginCoach();showStation()}
 paint();$('lessonBody').scrollTop=0;if(task&&k==='compare')review07();
}
function findControl(){
 const node=target&&q(target);
 if(!node||node.ownerDocument!==document||!node.getClientRects().length)return null;
 return node
}
function locate(force=false){
 if(showing||level===2){box.hidden=true;return}
 const node=findControl();
 if(!node||panel.hidden||dialog.open||q('.modal-backdrop.open')||compare){box.hidden=true;return}
 if(bound!==node||force){
 bound=node;
 let parent=node.parentElement;
 while(parent&&parent!==document.body){
 if(parent.scrollWidth>parent.clientWidth+2&&['scroll','auto'].includes(getComputedStyle(parent).overflowX)){
 const rect=parent.getBoundingClientRect(),r=node.getBoundingClientRect();
 if(r.left<rect.left||r.right>rect.right)parent.scrollLeft+=r.left-rect.left-rect.width/2+r.width/2;
 }
 if(parent.scrollHeight>parent.clientHeight+2&&['scroll','auto'].includes(getComputedStyle(parent).overflowY)){
 const rect=parent.getBoundingClientRect(),r=node.getBoundingClientRect();
 if(r.top<rect.top||r.bottom>rect.bottom)parent.scrollTop+=r.top-rect.top-rect.height/2+r.height/2;
 }
 parent=parent.parentElement
 }
 }
 const r=pinpoint(node),v=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 if(!r.width||!node.contains(v)){box.hidden=true;return}
 box.classList.toggle('edge',box.dataset.motion==='left'&&r.left<55||box.dataset.motion==='right'&&r.right>innerWidth-55);
 const key=[r.x,r.y,r.width,r.height,short].join('/');
 if(!box.hidden&&marked===key)return;
 marked=key;box.hidden=false;box.classList.toggle('up',r.bottom>innerHeight-74||box.dataset.motion==='down'&&r.top>90);
 Object.assign(box.style,{left:r.x-3+'px',top:r.y-3+'px',width:r.width+6+'px',height:r.height+6+'px'});
 const tag=box.firstElementChild;tag.textContent=short;tag.style.marginLeft='0px';
 const t=tag.getBoundingClientRect(),dx=Math.max(5-t.x,Math.min(0,innerWidth-t.right-5));
 tag.style.marginLeft=dx+'px';tag.style.setProperty('--stem',-dx+'px');
}
function shape(){
 if(!slice||!tracks().length)return art(routes.indexOf(route));
 const d=Math.min(...tracks().map(t=>t.buffers[0].length/e.sampleRate)),s=windowStart/d*300,w=Math.max(2,(windowEnd-windowStart)/d*300);
 const wavePaths=slice.map((row,j)=>{
 const mid=slice.length===2?26+48*j:50,max=Math.max(1e-5,...row);
 return '<path stroke="'+(j?'#9acbc8':'#fbe1b8')+'" stroke-width="1" d="'+row.map((v,i)=>{
 const y=Math.max(.5,(slice.length===2?20:40)*v/max);return 'M'+(i*300/192).toFixed(1)+' '+(mid-y).toFixed(1)+'v'+(y*2).toFixed(1)
 }).join('')+'"/>'
 }).join('');
 return '<svg viewBox="0 0 300 100" aria-hidden="true">'+wavePaths+'<rect fill="#ff5c193c" x="'+s+'" width="'+w+'" height="100"/><path stroke="#ff621d" stroke-width="2" d="M'+s+' 0V100M'+(s+w)+' 0V100"/></svg>'
}
function paint(){
 detachControls();
 const mix=route==='mix',cut=route==='cut',fade=route==='fade',count=two()?2:1;
 const phases=['load','play',...(cut?['left','undo','redo','right']:soloTask()?['solo','together']:[]),'edit','compare','save','finish'];
 const i=phases.indexOf(step),num=n=>String(n).padStart(2,'0');
 const labels={load:T('음원 넣기','Import audio'),play:T('기준 구간 듣기','Find the passage'),left:T('시작점 분할','Split at start'),undo:T('실행 취소','Undo'),redo:T('다시 실행','Redo'),right:T('끝점 분할','Split at end'),solo:T('한 트랙만 듣기','Solo one track'),together:T('다시 함께 듣기','Listen together'),edit:cut?T('구간 게인','Clip gain'):mix?T('음량 균형','Balance'):T('페이드아웃','Fade out'),compare:T('같은 구간 비교','Compare'),save:T('출력 검사 · WAV','Check & bounce'),finish:T('결과 확인','Review WAV')};
 const row=(k,title,body,control,tag,btn,fn,tip)=>({k,title,body,control,tag,btn,fn,tip});
 const press=id=>()=>$(id).click();
 const lists={
 load:row('IMPORT',T('내 음원을 넣어 보세요.','Bring in your audio.'),two()?T('같은 시점에서 시작하는 두 파일을 선택해요. 보컬과 반주처럼 따로 조절할 수 있는 파일이 좋아요.','Choose two files with the same starting point, such as vocals and backing.'):T('상단의 + 음원을 눌러 직접 편집할 곡 한 개를 선택해요.','Use the audio button at the top to choose one track.'),'#btnLoadAudio',T('여기서 불러오기','Import here'),T('내 파일 선택','Choose audio'),press('btnLoadAudio'),T('원본 파일은 바뀌지 않아요.','Your originals are unchanged.')),
 play:row('LISTEN',fade?T('마지막 음을 들어요.','Hear the last note.'):T('이 부분을 들어 보세요.','Listen to this passage.'),(fade?T('곡 끝 쪽으로 재생선을 옮겼어요.','The playhead is near the end.'):mix?(peak?T('두 트랙이 함께 들리는 구간을 찾았어요.','Listen for both parts here.'):T('두 트랙의 시작 부분을 확인해요.','Check where the two parts start.')):(peak?T('음량이 큰 구간을 찾았어요.','Here is a louder passage.'):T('소리가 거의 없는 구간이에요.','This passage is quiet.')))+' '+T('재생을 눌러 확인해요.','Press Play to check.'),'#btnPlay',T('재생','Play'),T('구간 듣기','Play passage'),()=>listen(windowStart),T('스페이스바로 재생하거나 멈출 수 있어요. 음량부터 확인해 주세요.','Space starts or pauses playback. Check your volume first.')),
 left:row('SPLIT',T('첫 경계를 만들어요.','Make the first cut.'),T('추천 구간 앞에 재생선을 놓았어요. 분할을 누르면 소리는 그대로 두고 클립만 둘로 나눠요.','The playhead is set. Split makes two editable clips without removing audio.'),'#btnSplitClip',T('분할','Split'),T('시작점 다시 잡기','Locate start'),()=>{stop();seek(windowStart)},T('클립은 파형 위에서 따로 움직이고 다듬을 수 있는 소리 조각이에요.','A clip is a piece of audio you can move and edit.')),
 undo:row('UNDO',T('방금 자른 곳을 되돌려요.','Undo the split.'),T('실행 취소를 눌러 파형이 다시 한 덩어리가 되는지 확인해요.','Press Undo to join the clip back together.'),'#btnUndo',T('실행 취소','Undo'),T('실행 취소','Undo'),press('btnUndo'),'⌘ Z　/　Ctrl Z'),
 redo:row('REDO',T('다시 나눠 볼까요?','Restore the cut.'),T('다시 실행을 눌러 처음 자른 위치를 복원해요.','Press Redo to restore the edit at the exact same point.'),'#btnRedo',T('다시 실행','Redo'),T('다시 실행','Redo'),press('btnRedo'),'⌘ ⇧ Z　/　Ctrl Shift Z'),
 right:row('SPLIT',T('끝 경계도 잘라요.','Split the other end.'),T('분할을 한 번 더 누르세요. 가운데 조각만 따로 조절할 수 있어요.','Split again. Now you can change just the middle clip.'),'#btnSplitClip',T('한 번 더 분할','Split again'),T('끝점 다시 잡기','Locate end'),()=>{stop();seek(windowEnd)},T('제대로 잘렸다면 파형이 세 조각으로 보여요.','Look for three clips in the timeline.')),
 solo:row('SOLO',T('앞에 둘 소리를 골라요.','Pick the lead.'),T('잘 들리게 할 트랙의 S를 누르세요. 그 트랙만 따로 들려요.','Press S on the track you want to bring forward. Listen to it alone.'),'.trk-row .s',T('S · 따로 듣기','Solo'),T('구간 다시 듣기','Replay'),()=>listen(windowStart),T('S는 이 트랙만 재생하고, M은 이 트랙만 조용하게 만들어요.','S isolates a track. M silences it.')),
 together:row('SOLO',T('다시 함께 들어요.','Bring both back.'),T('켜진 S를 다시 눌러요. 방금 들은 소리가 어디서 묻히는지 들어 보세요.','Turn off Solo. Listen for the places where the lead gets lost.'),'.trk-row .s.on',T('S 끄기','Unsolo'),T('솔로 해제','Unsolo'),()=>q('.trk-row .s.on')?.click(),T('두 트랙을 함께 들어야 어느 쪽을 줄일지 판단할 수 있어요.','Judge the balance with both tracks playing.')),
 edit:mix?row('BALANCE',T('다른 트랙을 낮춰요.','Lower the other track.'),T('표시된 트랙의 손잡이를 왼쪽으로 움직여요. 먼저 2~3 dB만 내려 보세요.','Move the highlighted fader left. Try a 2–3 dB cut first.'),'.trk-row:nth-child('+(2-selected)+') .trk-fader-mini',T('왼쪽으로','Move left'),null,null,T('주인공을 키우기 전에 다른 소리를 조금 줄이면 출력에도 여유가 생겨요.','Lowering the backing first leaves headroom.')):cut?
 row('CLIP GAIN',T('가운데만 낮춰요.','Lower just the middle.'),T('정밀 파형에서 클립 게인을 왼쪽으로 움직여요. 양옆은 그대로 두고 가운데만 줄여요.','Move Clip Gain to the left. Only the middle clip gets quieter.'),'#rngMicroClipGain',T('클립 게인','Clip gain'),null,null,T('트랙 페이더는 트랙 전체에, 클립 게인은 선택한 조각에만 적용돼요.','A fader changes the whole track. Clip gain changes one piece.')):
 row('FADE OUT',T('끝에 여운을 남겨요.','Shape the ending.'),T('정밀 파형에서 페이드아웃 시간을 늘려요. 1,000 ms는 1초예요.','Increase the fade-out length. 1,000 ms is one second.'),'#numFadeOutMs',T('뒤쪽 페이드','Fade out'),null,null,T('마지막 박자가 너무 빨리 사라진다면 시간을 줄여 보세요.','Shorten the fade if the last beat disappears too quickly.')),
 compare:row('A / B',T('같은 대목으로 비교해요.','Compare the same part.'),T('A에서 조절 전 소리를 듣고 B로 바꿔요. 시작점과 길이는 같아요.','Play A first, then B. Both start at the same point and play the same passage.'),'','',null,null,T('이 비교는 이번 실습에서 바꾼 값만 전환해요. 상단 A/B는 별도 기능이에요.','This compares just your lesson adjustment. The toolbar A/B works separately.')),
 save:row('BOUNCE',T('내 믹스를 파일로 만들어요.','Print your mix.'),T('바운스를 열고 전곡 안전 검사를 눌러요. 결과를 확인한 뒤 WAV로 내보내요.','Open Bounce and run the full check. Review it before exporting WAV.'),onSmall()?'[data-panel="btnOpenBounce"]':'#btnOpenBounce',T('바운스','Bounce'),T('바운스 열기','Open Bounce'),press('btnOpenBounce'),T('WAV는 듣고 공유하는 음원이에요. 편집 가능한 프로젝트는 포함되지 않아요.','A WAV is for listening and sharing. It is not an editable project.')),
 finish:row('PRINT',T('첫 작업을 끝냈어요.','Your mix is ready.'),T('WAV 다운로드를 요청했어요. 저장 위치는 브라우저에서 확인해 주세요.','WAV download requested. Check your browser for its location.'),'','',null,null,T('완성한 WAV를 프로 마스터링에 불러와 음량과 음색을 다듬을 수 있어요.','Open your WAV in Pro Mastering to adjust tone and level.')),
 invalid:row('SESSION',T('새 실습을 열어 주세요.','Start a fresh lesson.'),T('0.25초보다 긴 음원과 새 실습 창을 사용해 주세요. 기존 작업은 그대로 남겨둘게요.','Open a new session with audio longer than 0.25 seconds. Your edits stay here.'),'','',T('새 탭에서 열기','Open new tab'),()=>window.open('./?lesson=1','_blank','noopener'),'')
 };
 if(custom()){
 const c=course();labels.edit=c.title();
 lists.load.title=c.title()+'.';
 lists.load.body=two()?T('시작이 맞는 두 파일을 넣어요. '+(route==='duck'?'보컬과 반주를 따로 준비해요.':'서로 다른 연주가 좋아요.'),'Use two aligned files. '+(route==='duck'?'Try vocals and backing.':'Try two different takes.')):T('내 파일 한 개를 넣어요. ','Choose one audio file. ')+c.desc();
 lists.play.title=T('어디를 들어 볼까요?','Choose a passage.');
 lists.play.body=(['intro','reverse'].includes(route)?T('처음부터 들어요.','Listen from the start.'):T('시작 위치를 조절하고 구간 듣기를 눌러요.','Set the start and play the passage.'))+' '+c.desc();
 lists.play.tip=c.tip();
 lists.edit=row(c.name,c.title()+'.',c.desc(),'','',null,null,c.tip());
 lists.compare.body=T('A는 이번 작업 직전, B는 조절한 소리예요. ','A is before this edit. B is after. ')+c.tip();
 if(route==='duck'){lists.solo.title=T('보컬의 S를 눌러요.','Solo the lead.');lists.solo.body=T('반주를 낮추는 기준이 될 트랙을 골라요.','Choose the track that will trigger the dip.')}
 }
 const item=lists[step];if(!item)return;
 const demoTarget=item.control;
 target=item.control;short=item.tag;
 if(step==='edit'&&custom()){
 item.body=EQ()?T('아래 그래프에서 주황색으로 표시한 점을 잡아요. 좌우로 움직이면 주파수가 바뀌어요.','Grab the marked dot. Moving sideways changes frequency.'):nativeTab()?T('DAW에서 주황색으로 표시된 조절부를 직접 움직여요.','Use the highlighted control in the DAW.'):T('주황색 슬라이더를 눈금까지 움직여요.','Move the marked slider to the tick.');
 if(nativeTab())target='#lesson';
 if(sendLesson()){
   const name=route==='room'?'REVERB':'DELAY';
   item.body=T('아래 믹서의 SEND에서 '+name+' 노브를 잡고 위아래로 움직여요.','In the mixer below, drag the '+name+' knob up or down in SEND.');
 }
 if(route==='pan')item.body=T('왼쪽으로 끌면 왼쪽 귀에 더 크게 들려요. 두 트랙을 반대쪽으로 옮겨요.','Drag left to favor the left ear. Move the tracks apart.');
 if(route==='comp')item.body=T('아래 THR 노브로 기준을 낮춘 뒤 RATIO로 누르는 정도를 정해요.','Lower THR, then adjust RATIO to set the compression strength.');
 if(route==='duck')item.body=T('보컬이 나올 때 반주를 얼마나 줄일지 정해요.','Choose how far the backing dips under the lead.');
 if(route==='sat')item.body=T('SAT를 올린 뒤 안내창에서 음량을 보정해요.','Turn SAT up, then trim the level here.');
 }
 levelHints(item);
 if(task&&step==='edit'){
 item.title=name06(route)+'.';
 item.body=scope06(route)+' · '+(level===2?listenFor():route==='ride'?T('앞뒤는 두고 튀는 부분의 음량만 내려 봐요.','Lower just the highlighted phrase.'):route==='margin'?T('원본 피크가 높아요. 클립 전체를 살짝 낮춰요.','Lower clip gain slightly to leave room.'):item.body);
 if(route==='ride')item.tip=T('가장 크게 튀는 부분만 줄여요. 경사가 길수록 음량 변화가 부드러워요.','Only the loud phrase changes. Longer ramps make smoother transitions.')
 }
 $('watch').dataset.control=demoTarget||"";
 if(step==='edit')coachKey='';
 $('bar').style.setProperty('--done',Math.max(0,100*(i+1)/phases.length)+'%');
 $('copy').innerHTML='<div class="meta mono">'+num(i+1)+' / '+num(phases.length)+'　'+item.k+'</div><h2>'+item.title+'</h2><p>'+enc(notice||item.body)+'</p>';
 if(step==='edit'&&sendLesson()&&level!==2)$('copy').insertAdjacentHTML('beforeend','<div class="where09">'+T('믹서','Mixer')+' <i>›</i> SEND 01 <i>›</i> <b>'+(route==='room'?'REVERB':'DELAY')+'</b></div>');
 const fig=step==='edit'?'<div id="coach" role="status"></div>':step==='finish'?'': '<figure>'+shape()+'<figcaption><strong>'+enc(step==='load'?'WAV · MP3 · FLAC · M4A':(tracks()[soloTask()?1-selected:0]?.name||''))+'</strong><b>'+(step==='load'?count+' FILE'+(two()?'S':''):seconds(windowStart)+' – '+seconds(windowEnd))+'</b></figcaption></figure>';
 $('extra').innerHTML=fig+'<div id="act"></div><div class="alinks"><button id="learn">'+T('왜 이렇게 하나요?','Why?')+'</button>'+(target?'<button id="reveal">'+T('위치 찾기','Locate')+'</button>':'')+'</div><p class="tip" id="tip" hidden>'+item.tip+'</p>';
 $('learn').onclick=()=>$('tip').hidden=!$('tip').hidden;
 if($('reveal'))$('reveal').onclick=()=>{if(step==='edit'){showStation();follow()}else locate(true)};
 $('list').innerHTML=phases.map((k,j)=>'<div class="unit '+(j<i?'done':i===j?'active':'')+'"><b>'+num(j+1)+'</b>'+labels[k]+'</div>').join('');
 const act=$('act'),add=(label,fn,id='doit',cls='do')=>{const b=document.createElement('button');b.textContent=label;b.id=id;b.className=cls;b.onclick=fn;act.append(b);return b};
 if(step==='play')passage(act);
 if(item.btn)add(item.btn,item.fn);
 paintActions(add,act);addTools();personalBar();tools07();if(step==='edit'){
 if(onSmall())$('copy').append($('coach'));
 tell();requestAnimationFrame(follow)
 }requestAnimationFrame(()=>locate(true));
}
let started=false;
let previousValue=null;
function paintActions(add,act){
 if(step==='edit'&&custom()){editor(act,add)}else if(step==='edit'){
 const fade=route==='fade',mix=route==='mix';
 function sync(v){
 if(!Number.isFinite(v))return;
 if(mix){v=Math.max(-60,Math.min(6,v));write(v);QA.renderTrackHeaders();QA.renderMixer()}
 else {
 const input=$(fade?'numFadeOutMs':'rngMicroClipGain');
 v=fade?Math.min(3,slot().duration,Math.max(0,v)):Math.min(24,Math.max(-24,v));
 write(v);input.value=fade?v*1000:v;QA.refreshAllDiagnostics();
 }
 if($('adjusted'))$('adjusted').textContent=fade?Math.round(v*1000)+' ms':v.toFixed(1)+' dB';
 verify()
 }
 const opts=fade?[.5,1,2]:[-1,-3,-6];
 act.innerHTML='<div class="pairs">'+opts.map(v=>'<button data-value="'+v+'">'+v+(fade?' s':' dB')+'</button>').join('')+'</div>';
 all('#act [data-value]').forEach(b=>b.onclick=()=>sync(fade?+b.dataset.value:base[0]+(+b.dataset.value)));
 let accept=add(T('비교하러 가기','Compare changes'),()=>{
  if(getter()===base[0])return;
  if(!mix)e.pushHistory(fade?'Fade out':'Clip gain');
  go('compare')
 },'accept');
 const out=document.createElement('output');out.id='adjusted';act.append(out);
 function verify(){
 const v=getter();
 accept.disabled=!Number.isFinite(v)||(fade?v<=base[0]:v>=base[0]);
 if($('adjusted')&&Number.isFinite(v))out.textContent=(fade?Math.round(v*1000)+' ms':v.toFixed(1)+' dB')+'　'+(accept.disabled?T('조절해 보세요','Adjust'):T('적용됨','Applied'))
 }
 observed=verify;verify();
 if(!mix){
 const input=$(fade?'numFadeOutMs':'rngMicroClipGain');
 lessonInput=new AbortController();
 input.addEventListener('input',()=>{if(step!=='edit'||panel.hidden||!input.value)return;const val=+input.value/(fade?1000:1);if(fade&&(val>3||val<0))return;write(fade?Math.min(slot().duration,val):val);verify()},{signal:lessonInput.signal});
 input.addEventListener('change',()=>{if(step==='edit'&&!panel.hidden)sync(+input.value/(fade?1000:1))},{signal:lessonInput.signal})
 }
 }else if(step==='compare'){

 act.innerHTML='<div class="pairs"><button id="before" aria-pressed="'+(compare==='A')+'">'+T('A 이전','A Before')+'</button><button id="after" aria-pressed="'+(compare==='B')+'">'+T('B 변경','B After')+'</button></div>';
 if(task)add(T('편집 후 재분석','Analyze edit'),review07,'again07');
 $('before').onclick=()=>audition('A');$('after').onclick=()=>audition('B');
 add(T('저장 단계로','Save mix'),()=>{done.add(route);if(task)profile.compared.add(route);go('save')},'toSave').disabled=heard!=='AB';
 add(T('학습 기록 · 다음 추천','Progress & next lesson'),()=>{done.add(route);if(task)profile.compared.add(route);hub('history')},'next','minor').disabled=heard!=='AB';
 add(T('다시 조절','Back to edit'),()=>{stopTest();go('edit')},'revisit','minor')
 }else if(step==='finish'){
 const m=e.lastBounceMetrics;
 if(objectURL){
 const aud=document.createElement('audio');aud.id='playPrint';aud.src=objectURL;aud.controls=true;act.append(aud);
 }
 if(m){const metrics=document.createElement('p');metrics.textContent=m.bits+' bit · '+m.sampleRate+' Hz · '+m.truePeakDbtp.toFixed(1)+' dBTP';act.append(metrics)}
 add(T('학습 기록 · 다음 추천','Progress & next lesson'),()=>hub('history'),'next','minor');add(T('작업 계속하기','Keep editing'),hide);
 const anchor=document.createElement('a');anchor.href='https://masterstudio.work/#master';anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.textContent=T('프로 마스터링 열기','Open Pro Mastering');anchor.className='do';act.append(anchor)
 }
}
const resetNotice=()=>notice='';
function tick(){
 if(showing||panel.hidden||!route||dialog.open)return;
 if(step==='load'&&!ui.importing&&tracks().length===(two()?2:1)){resetNotice();ready();return}
 if(!tracks().length&&step!=='load'){stopTest();go('load');return}
 if(step==='play'&&custom()&&e.playing&&!soloTask()&&!e.pendingPlay)started=true;
 if(step==='play'&&started&&!e.playing&&!e.pendingPlay)go('edit');
 if(step==='play'&&e.playing&&!e.pendingPlay&&e.ctx?.state==='running'){
 if(soloTask())go('solo');
 else if(custom()&&e.getCurrentTime()>=windowEnd-Math.min(.16,e.duration*.1)){stop();go('edit')}
 else if(route==='cut'&&e.getCurrentTime()>=windowEnd-Math.min(.1,e.duration*.04)){stop();seek(windowStart);go('left')}
 else if(route==='fade'&&e.getCurrentTime()>=Math.max(.02,windowEnd-.22)){stop();go('edit')}
 }
 if(step==='solo'&&tracks().filter(t=>t.solo).length===1){selected=tracks().findIndex(t=>t.solo);base=[tracks()[1-selected].faderDb];go('together')}
 if(step==='together'&&!tracks().some(t=>t.solo))go('edit');
 if(step==='left'&&first().clips.length===2){cut1=first().clips[1].start;go('undo')}
 if(step==='undo'&&first().clips.length===1)go('redo');
 if(step==='redo'&&first().clips.length===2){stop();seek(Math.min(e.duration-.02,Math.max(cut1+.1,windowEnd)));go('right')}
 if(step==='right'&&first().clips.length===3){
 cut1=first().clips[1].start;cut2=first().clips[2].start;editId=first().clips[1].id;
 windowStart=cut1;windowEnd=cut2;base=[slot().gainDb||0];go('edit')
 }
 if(step==='edit')tell();
 if(step==='edit'&&!custom()&&getter()!==previousValue){previousValue=getter();observed?.()}
 if(step==='right'&&first().clips.length===1)go('redo');
 if(step==='redo'&&first().clips.length===3){go('right');return}
 if(step==='compare'&&!compare&&!custom()&&getter()===base[0])go('edit');
 if(step==='compare'&&level===0){for(const id of ['before','after'])$(id)?.classList.toggle('pointNow',!compare&&(heard===''&&id==='before'||heard==='A'&&id==='after'))}
 if(step==='save'&&$('bounceModal').classList.contains('open')){box.hidden=true;return}
 locate()
}
function bounceNote(){
 if(panel.hidden||!route)return;
 let note=$('checknote');
 if(!note){note=document.createElement('div');note.id='checknote';q('#bounceModal .modal-box').prepend(note)}
 $('bounceModal').classList.toggle('audited',!!lastAudit);
 note.textContent=lastAudit?.verdict==='HEADROOM_WARN'?T('출력 여유나 위상에 주의가 필요해요. 아래 측정값을 보고 필요하면 취소 후 음량을 낮춰요.','Check headroom and phase below. Cancel and adjust levels if needed.'):lastAudit?(lastAudit.verdict==='OVERLOAD'?T('출력 과부하가 감지됐어요. 취소하고 음량을 낮춰 주세요.','Overload. Cancel and lower the level.'):T('검사 결과를 확인한 뒤 아래에서 WAV 바운스를 실행해요.','Review the measurements and choose WAV bounce.')):T('먼저 전곡 안전 검사를 눌러 피크와 클리핑을 확인해요.','Check the full mix for peaks and clipping before export.');
}
const audit=$('btnBounceSafetyCheck').onclick;
$('btnBounceSafetyCheck').onclick=async function(){
 const result=await audit.call(this);lastAudit=result||QA.ai.lastSafetyAudit;bounceNote();return result
};
new MutationObserver(()=>{if($('bounceModal').classList.contains('open')){if(!$('checknote')){lastAudit=null;bounceNote()}}else if($('checknote')){$('checknote').remove();$('bounceModal').classList.remove('audited')}}).observe($('bounceModal'),{attributeFilter:['class']});
const render=e.exportWavWithMetrics.bind(e);
e.exportWavWithMetrics=async function(...args){
 const res=await render(...args);
 if(!panel.hidden&&route&&$('btnRunBounce').disabled&&$('selBounceScope').value==='master'){
 if(objectURL)URL.revokeObjectURL(objectURL);objectURL=URL.createObjectURL(res.blob)
 }
 return res
};
const send=QA.bounceFile;
QA.bounceFile=async(...args)=>{
 const ok=await send(...args);
 if(ok&&!panel.hidden&&route&&$('btnRunBounce').disabled&&$('selBounceScope').value==='master'){stop();go('finish')}
 return ok
};
function validate(ev,files){
 if(!files?.length||panel.hidden||!route)return;
 const n=two()?2:1;
 if(step!=='load'||files.length+tracks().length>n||[...files].some(f=>/\.kronix$/i.test(f.name))){
 ev.preventDefault();ev.stopImmediatePropagation();
 if(ev.type==='change')ev.target.value='';
 notice=T('이 과정에서는 음원 '+n+'개를 사용해요.','Choose '+n+' audio file(s) for this lesson.');paint();return
 }
 if(files.length+tracks().length<n){notice=T('한 파일을 더 넣어 주세요.','Add one more file.');paint()}
}
$('audioFileInput').addEventListener('change',ev=>validate(ev,ev.target.files),true);
window.addEventListener('drop',ev=>validate(ev,ev.dataTransfer?.files),true);
document.addEventListener('click',ev=>{
 if(compare&&ev.isTrusted&&!ev.target.closest('#lesson')){stopTest();paint()}
 if(!panel.hidden&&route&&ev.target.closest('#btnOpenBounce'))stop();
 if(!panel.hidden&&route&&ev.target.closest('#btnLang'))setTimeout(()=>{en=ui.lang==='en';all('.locale').forEach(b=>b.textContent=en?'KO':'EN');if(route)paint()},0);
},true);
// Restore the actual edit before the normal pagehide recovery snapshot.
window.addEventListener('pagehide',()=>{stopTest();if(objectURL)URL.revokeObjectURL(objectURL)},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&compare)stopTest()},true);

let level=0,showing=false;
const levels=()=>[
 [T('입문','Beginner'),T('위치와 연습값을 따라 해요','Follow the markers and values')],
 [T('실전','Practice'),T('위치를 보고 귀로 맞춰요','Use the markers and your ears')],
 [T('전문가','Expert'),T('힌트 없이 직접 해결해요','Work from a listening brief')]
];
const ears={
 cut:['앞뒤 음절과 크기가 자연스럽게 이어지나요?','Does the phrase sit naturally between its neighbors?'],
 mix:['작게 들어도 주인공이 또렷하고 반주가 살아 있나요?','At low volume, can you hear both the lead and the backing?'],
 fade:['마지막 박자가 사라지기 전에 소리가 뚝 끊기지 않나요?','Does the last beat ring out without an abrupt stop?'],
 intro:['첫 음의 시작이 부드럽고 첫 박자도 살아 있나요?','Is the opening gentle without losing the first beat?'],
 reverse:['소리가 점점 차오른 뒤 끝에서 잡음 없이 멈추나요?','Does the swell end without a click?'],
 ride:['약했던 한 소절이 또렷해지고 앞뒤가 자연스럽게 이어지나요?','Does the quiet phrase stand out without a sudden jump?'],
 low:['낮은 울림이 줄면서도 목소리의 두께가 남아 있나요?','Is the rumble gone while the voice still sounds full?'],
 mud:['답답함은 줄고 목소리의 두께는 남아 있나요?','Is the boxiness gone without thinning out the sound?'],
 air:['숨결은 선명하고 ㅅ 발음은 날카롭지 않나요?','Are breaths clearer without making S sounds harsh?'],
 comp:['큰 음과 작은 음이 고르게 들리면서 첫 타격은 살아 있나요?','Are levels steadier without softening the first hit?'],
 duck:['보컬이 끝날 때 반주가 자연스럽게 돌아오나요?','Does the backing return smoothly between vocal lines?'],
 sat:['비슷한 음량으로 비교해도 작은 악기 소리가 또렷한가요?','At matching levels, do the quieter parts sound clearer?'],
 pan:['두 연주가 구분되고 중심이 한쪽으로 쏠리지 않나요?','Can you distinguish both parts without pulling the mix to one side?'],
 width:['양옆이 열리면서도 중앙의 소리가 단단한가요?','Do the sides open up while the center stays firm?'],
 sweep:['소리가 좌우로 부드럽게 움직인 뒤 제자리로 돌아오나요?','Is the movement smooth, with a steady return to center?'],
 room:['말끝의 잔향이 다음 단어를 가리지 않나요?','Can you hear the tail without losing the next word?'],
 echo:['반복되는 소리가 다음 박자를 가리지 않나요?','Do the repeats leave space for the next beat?'],
 throw:['고른 단어만 반복되고 다음 가사는 깨끗하게 들리나요?','Does just the chosen word repeat while the next line stays clear?']
};
const listenFor=()=>T(...ears[route]);
function modes(el,long=false){
 el.className='modes'+(long?' full':'');
 el.setAttribute('role','group');el.setAttribute('aria-label',T('난이도','Difficulty'));
 el.innerHTML=levels().map(([title,hint],i)=>'<button type="button" data-level="'+i+'" aria-pressed="'+(level===i)+'"><span><i aria-hidden="true"><b></b><b></b><b></b></i>'+title+'</span>'+(long?'<small>'+hint+'</small>':'')+'</button>').join('');
 el.querySelectorAll('button').forEach(b=>b.onclick=()=>{
 if(showing)return;
 level=+b.dataset.level;
 panel.dataset.level=level;
 box.hidden=true;coachKey='';marked='';bound=null;
 modes(el,long);
 if(route&&!panel.hidden){stopTest();paint()}
 el.querySelector('[aria-pressed=true]').focus({preventScroll:true})
 })
}
function levelHints(item){
 if(level===0)return;
 if(step==='edit'){
 item.body=level===1?course().desc():listenFor();
 item.title=course().title()+'.';
 if(level===2){item.k=T('청취 과제','Listening brief');target=''}
 }
 if(level===2){
 target='';
 const cues={
 left:['구간 시작점을 분할해요.','Split at the start.'],right:['구간 끝점을 분할해요.','Split at the end.'],
 undo:['직전 편집을 되돌려요.','Undo your edit.'],redo:['편집을 복원해요.','Redo your edit.'],
 solo:['주인공이 될 트랙을 단독으로 들어요.','Isolate the lead track.'],together:['다시 두 트랙을 함께 들어요.','Bring both tracks back.']
 };
 if(cues[step]){item.body=T(...cues[step]);item.btn=null}
 }
 if(step==='compare')item.body=listenFor()
}
function modeFeedback(rows,now){
 if(!level)return false;
 const el=$('coach'),was=custom()?changed():getter()!==base[0];
 const names=rows.map(r=>r.name).join('  /  ');
 const key=[level,names,was,en,exercise].join('|');if(key===coachKey)return true;
 coachKey=key;
 el.innerHTML=level===2?'<b>'+T('스스로 점검해요','Self-check')+'</b><strong>'+T('같은 구간을 전후로 비교해요.','Compare the same passage.')+'</strong>':'<b>'+T('들어볼 포인트','Listen for')+'</b><strong>'+listenFor()+'</strong>';
 if(level===2){target='';box.hidden=true;return true}
 const next=rows[Math.min(exercise,rows.length-1)];
 const local=next.type==='local'||!q(next.key)?.getClientRects().length;
 target=local?'':next.key;short=next.name;
 box.dataset.motion='';
 box.classList.toggle('pin',['dial','pan','eq','slide'].includes(next.type));
 all('#act .parameter').forEach((x,j)=>x.classList.toggle('freePick',local&&next.i===j));
 if(!target)box.hidden=true;
 return true
}
function addTools(){
 modes($('difficulty'));panel.dataset.level=level;
 const watch=$('watch');
 watch.hidden=['finish','invalid'].includes(step);
 watch.innerHTML='<svg aria-hidden="true" viewBox="0 0 18 18"><path fill="currentColor" d="M4 2L16 9L4 16Z"/></svg>'+T('시범 보기','Watch demo');
 watch.onclick=startDemo;
 if(level>0&&step==='edit'){
 if(custom()){
 const button=$('preview');button.disabled=!changed();button.textContent=T('내 설정 듣기','Play settings')
 }else q('#act .pairs').hidden=true
 }
 if(level===2&&step==='edit')$('learn').hidden=true;
 if(level>0&&step==='edit'&&!custom()){
 const out=$('adjusted');if(out)out.className='readout'
 }
}
const stageView=$('demoStage'),frame=$('demoCard');
let job=null,anim=0,pace=1;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),mix=(a,b,t)=>a+(b-a)*t,ease=t=>t*t*(3-2*t);
const quietMotion=matchMedia('(prefers-reduced-motion: reduce)');
function demoSteps(){
 if(step==='edit'){
 const live=readLive();
 return plans().map(x=>({...x,from:live[x.i],to:aims[x.i]}));
 }
 const tap=(key,name,verb)=>({key,name,verb,type:'button'});
 if(step==='compare')return [tap('#before',T('A · 조절 전','A · Before'),T('먼저 조절하기 전의 소리를 기억해요.','Listen to the starting sound first.')),tap('#after',T('B · 조절 후','B · After'),listenFor())];
 const verbs={
 load:T('여기를 눌러 기기에 있는 음원을 골라요.','Select your own audio here.'),
 play:T('기준이 될 구간을 들어요. 소리가 너무 크지 않은지 먼저 확인해요.','Check your listening volume, then play the passage.'),
 solo:T('앞에 둘 트랙의 S를 눌러 그 소리만 들어요.','Tap S on the lead track to hear it on its own.'),
 together:T('켜져 있는 S를 한 번 더 눌러 두 소리를 함께 들어요.','Tap the lit S again to bring both parts back.'),
 left:T('이 버튼을 누르면 재생선 앞뒤로 클립이 나뉘어요.','Split the clip at the playhead.'),
 right:T('한 번 더 나누면 가운데만 조절할 수 있어요.','Split again to isolate the middle.'),
 undo:T('방금 만든 경계가 사라지는지 확인해요.','Watch the last split disappear.'),
 redo:T('다시 실행하면 같은 위치에 경계가 돌아와요.','Restore the split at the same point.'),
 save:T('바운스를 열고 전곡 안전 검사 후 WAV로 저장해요.','Open Bounce, check the mix and export WAV.')
 };
 return [tap($('watch').dataset.control||'#doit',q('#copy h2').textContent,verbs[step])]
}
function closeDemo(){
 if(!showing)return;
 cancelAnimationFrame(anim);showing=false;job=null;
 stageView.close();document.body.classList.remove('showcase');
 if(!panel.hidden){$('watch').focus({preventScroll:true});follow()}
}
function startDemo(){
 if(classWindow){
  if(step!=='edit'||plans().some(x=>x.type==='local'))dockClass09();
  window.focus()
 }
 if(showing||moving)return;
 stopTest();stop();
 if(step==='edit')showStation();
 const seq=demoSteps();
 if(!seq.length)return;
 showing=true;box.hidden=true;
 document.body.classList.add('showcase');
 job={seq,index:-1,at:0,paused:false,ended:false,prev:0,part:0};
 $('endDemo').setAttribute('aria-label',T('시범 닫기','Close demo'));
 $('again').textContent=T('다시 보기','Replay');
 $('tryNow').textContent=task?T('직접 해결하기','Try it'):T('직접 해보기','Try it');
 $('tempo').setAttribute('aria-label',T('시범 속도 변경','Change demo speed'));
 $('demoMode').textContent=T('설정은 그대로 유지돼요','Your settings stay intact');
 stageView.showModal();playDemo()
}
function playDemo(){
 if(!job)return;
 cancelAnimationFrame(anim);
 job.at=0;job.index=-1;job.prev=0;job.ended=false;job.paused=false;
 $('pauseDemo').disabled=false;
 $('pauseDemo').textContent=T('일시 정지','Pause');
 anim=requestAnimationFrame(demoFrame)
}
function prepDemo(index){
 const x=job.seq[index];
 let node=q(x.key);
 if(!node?.getClientRects().length){
 node=q('#act .parameter:nth-of-type('+(x.i+1)+') input')||$('doit')||$('watch');
 if(node.type==='range')x.type='local'
 }
 node.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 const rect=pinpoint(node),r=node.getBoundingClientRect();
 let sx=rect.x+rect.width/2,sy=rect.y+rect.height/2,dx=0,dy=0;
 const {from,to,type}=x,delta=to-from,dial=['dial','pan'].includes(type),range=['slide','local'].includes(type);
 const wrap=node.closest('.ms-knob');
 let lo=0,hi=1;
 if(dial&&wrap){
 lo=+wrap.dataset.min;hi=+wrap.dataset.max;
 const dist=delta/((hi-lo)*.0065);
 if(type==='pan')dx=dist;else dy=-dist;
 }else if(range){
 lo=+node.min;hi=+node.max;
 dx=r.x+7+clamp((to-lo)/(hi-lo),0,1)*(r.width-14)-sx
 }else if(type==='eq')dy=-delta*r.height/30;
 const ex=clamp(sx+dx,12,innerWidth-14),ey=clamp(sy+dy,16,innerHeight-24);
 const top=Math.max(0,Math.min(sy,ey)-Math.max(33,rect.height/2+9)),bottom=Math.min(innerHeight,Math.max(sy,ey)+Math.max(36,rect.height/2+8));
 const left=Math.max(0,Math.min(sx,ex)-Math.max(43,rect.width/2+10)),right=Math.min(innerWidth,Math.max(sx,ex)+Math.max(42,rect.width/2+10));
 Object.assign($('light').style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
 const amount=type==='button'?'':gainText(to,x.i,type);
 const speech=type==='button'?x.verb:type==='tap'?T('한 번 눌러 재생 방향을 바꿔요.','Press once to change direction.'):
 type==='field'?T('입력칸을 눌러 '+amount+'로 바꿔요.','Select the field and enter '+amount+'.'):
 Math.abs(delta)<.0001?T('이미 연습값이에요. 바꾼 소리를 비교해 보세요.','Already there. Compare your sound.'):
 (Math.abs(dx)>Math.abs(dy)?dx<0?T('왼쪽으로','left'):T('오른쪽으로','right'):dy<0?T('위로','up'):T('아래로','down'));
 x.action=type==='button'||type==='tap'||type==='field'||Math.abs(delta)<.0001?speech:T(speech+' 천천히 끌어 '+amount+'에서 놓아요.','Drag slowly '+speech+' and release at '+amount+'.');
 $('demoCounter').textContent=T('시범','DEMO')+'　'+number(index)+' / '+number(job.seq.length-1);
 $('demoTitle').textContent=x.name;
 const hint={
 mud:T('좌우 위치는 유지해요.','Keep the frequency steady.'),
 air:T('날카로워지면 조금 내려요.','Back off if it sounds sharp.'),
 comp:index===0?T('큰 소리부터 눌러 볼게요.','Catch the loud notes first.'):T('누르는 강도를 정해요.','Set how firmly to compress.'),
 duck:index===0?T('반주가 줄어드는 양이에요.','Set how far the backing dips.'):T('작은 목소리에도 반응하게 해요.','Let softer words trigger it.'),
 sat:index===0?T('배음을 조금 더해요.','Add some harmonics.'):T('커진 음량을 보정해요.','Match the original level.'),
 cut:T('가운데 조각만 줄여요.','Only the middle clip changes.'),
 mix:T('주인공을 위한 공간을 남겨요.','Make space for the lead.'),
 low:T('저음부터 조금씩 덜어 내요.','Roll off the low end gently.'),
 room:T('단어 사이의 여백을 들어요.','Listen between the words.'),
 pan:index?T('이번엔 두 번째 악기예요.','Now place the second part.'):T('첫 악기의 자리를 정해요.','Place the first part.'),
 width:T('중앙이 흐려지면 되돌려요.','Back off if the center blurs.')
 };
 $('demoLine').textContent=(step==='edit'&&hint[route]?hint[route]+' ':'')+x.action;
 const w=frame.offsetWidth,h=frame.offsetHeight;

 let cx=clamp(sx-w/2,12,innerWidth-w-12),cy=top>h+76?top-h-56:bottom+54;
 if(cy+h>innerHeight-8){
 if(left>w+28){cx=left-w-20;cy=sy-h/2}
 else if(innerWidth-right>w+28){cx=right+20;cy=sy-h/2}
 else cy=sy>innerHeight/2?8:innerHeight-h-8
 }
 if(!frame.dataset.placed)Object.assign(frame.style,{left:cx+'px',top:clamp(cy,8,innerHeight-h-8)+'px'});
 const badge=$('demoValue');
 badge.hidden=type==='button';badge.textContent=amount;
 const bw=Math.max(badge.offsetWidth,90);
 let centerX=right+14+bw/2;
 if(centerX+bw/2>innerWidth-6)centerX=left-14-bw/2;
 if(centerX-bw/2<4)centerX=sx;
 Object.assign(badge.style,{left:clamp(centerX,bw/2+6,innerWidth-bw/2-6)+'px',top:(Math.abs(centerX-sx)<38?Math.max(18,top-16):sy)+'px'});
 $('goalDot').setAttribute('cx',ex);$('goalDot').setAttribute('cy',ey);
 $('trail').setAttribute('d','M'+sx+' '+sy+'L'+ex+' '+ey);
 $('clockFace').style.display=dial?'':'none';
 $('clockFace').setAttribute('transform','translate('+sx+' '+sy+')');
 $('ghost').style.display=range||type==='eq'?'':'none';
 $('goalDot').style.display=Math.abs(dx)+Math.abs(dy)>3?'':'none';
 $('eqGuide').setAttribute('d','');
 job.geo={sx,sy,ex,ey,dial,lo,hi,x,r}
}
function drawDemo(t){
 const {sx,sy,ex,ey,dial,lo,hi,x}=job.geo;
 const reduced=quietMotion.matches;
 const approach=reduced?1:ease(clamp(t/.20,0,1));
 const drag=reduced?+(t>.54):ease(clamp((t-.3)/.46,0,1));
 const gx=mix(sx,ex,drag),gy=mix(sy,ey,drag);
 if(x.type==='eq'){
 const r=job.geo.r,mid=r.y+r.height/2;
 const spread=clamp(r.width*.075,24,62),a=Math.max(r.x+14,sx-spread*1.6),b=Math.min(r.right-14,sx+spread*1.6);
 const path='M'+a+' '+mid+' C'+mix(a,sx,.52)+' '+mid+' '+mix(a,sx,.6)+' '+gy+' '+sx+' '+gy;
 $('eqGuide').setAttribute('d',path+(route==='air'?' H'+b:' C'+mix(sx,b,.4)+' '+gy+' '+mix(sx,b,.48)+' '+mid+' '+b+' '+mid));
 }
 const px=mix(sx+(sx>innerWidth/2?-84:84),gx,approach),py=mix(sy+(sy>innerHeight/2?-60:60),gy,approach);
 const flip=px>innerWidth-36?-1:1;
 $('demoPointer').setAttribute('transform','translate('+px+' '+py+') scale('+flip+' 1)');
 $('pulse').setAttribute('r',t>.2&&t<.76?15:8);
 $('pulse').style.opacity=t>.19&&t<.8?'1':'0';
 $('ghost').setAttribute('cx',gx);$('ghost').setAttribute('cy',gy);
 const value=['tap','field'].includes(x.type)?(drag>.2?x.to:x.from):mix(x.from,x.to,drag);
 if(dial)$('needle').setAttribute('transform','rotate('+(-135+270*(value-lo)/(hi-lo))+')');
 if(x.type!=='button'){
 const str=gainText(Math.round(value*(x.type==='local'?100:10))/(x.type==='local'?100:10),x.i,x.type);
 const val=x.type==='field'||x.type==='tap'?gainText(value,x.i,x.type):str;
 if($('demoValue').textContent!==val)$('demoValue').textContent=val
 }
 $('demoMeter').style.transform='scaleX('+((job.index+t)/job.seq.length)+')';
}
function demoFrame(tm){
 if(!job||job.paused||job.ended)return;
 if(job.prev)job.at+=Math.min(120,tm-job.prev)*pace;
 job.prev=tm;
 const dur=step==='edit'?4400:3100;
 const i=Math.min(job.seq.length-1,Math.floor(job.at/dur));
 if(job.index!==i){job.index=i;prepDemo(i)}
 drawDemo(clamp(job.at/dur-i,0,1));
 if(job.at>=job.seq.length*dur){
 job.ended=true;
 $('demoTitle').textContent=T('이제 직접 해보세요.','Your turn.');
 $('demoLine').textContent=step==='edit'?listenFor():job.seq[i].action;
 $('demoCounter').textContent=T('시범 완료','YOUR TURN');
 const cr=frame.getBoundingClientRect();
 if(cr.bottom>innerHeight-8)frame.style.top=Math.max(8,innerHeight-8-cr.height)+'px';
 $('pauseDemo').disabled=true;$('demoPointer').style.opacity='0';
 return
 }
 $('demoPointer').style.opacity='1';
 anim=requestAnimationFrame(demoFrame)
}
$('endDemo').onclick=$('tryNow').onclick=closeDemo;
$('again').onclick=playDemo;
$('tempo').onclick=()=>{pace=pace===1?.5:1;$('tempo').textContent=pace+'×'};
$('pauseDemo').onclick=()=>{
 if(!job||job.ended)return;
 job.paused=!job.paused;
 $('pauseDemo').textContent=job.paused?T('계속','Resume'):T('일시 정지','Pause');
 cancelAnimationFrame(anim);
 if(!job.paused){job.prev=0;anim=requestAnimationFrame(demoFrame)}
};
stageView.oncancel=ev=>{ev.preventDefault();closeDemo()};
window.addEventListener('keydown',ev=>{
 if(!showing)return;
 ev.stopImmediatePropagation();
 if(ev.key==='Escape'){ev.preventDefault();closeDemo()}
 else if(ev.key===' '&&ev.target.tagName!=='BUTTON'){ev.preventDefault();$('pauseDemo').click()}
},true);
window.addEventListener('resize',()=>{if(showing)closeDemo()});
document.addEventListener('visibilitychange',()=>{if(job&&document.hidden&&!job.ended&&!job.paused)$('pauseDemo').click()});
// Read decoded PCM in small batches, keeping only 100 ms summaries and a waveform.
async function inspectAudio(t,sr,progress){
 const [left,right=left]=t.buffers,n=left.length,duration=n/sr;
 if(!n||!isFinite(duration))throw Error('empty');
 const bins=new Float32Array(640),hop=Math.round(sr*.1),blocks=[];
 let top=0,peakAt=0,lastSum=0,stamp=performance.now();
 const tail=Math.max(0,n-Math.round(sr*.05));
 // Constant peak band-pass, center and Q match the third EQ band.
 const w=2*Math.PI*280/sr,alpha=Math.sin(w)/(2*1.3),b=alpha/(1+alpha),a1=-2*Math.cos(w)/(1+alpha),a2=(1-alpha)/(1+alpha);
 let l1=0,l2=0,r1=0,r2=0;
 for(let i=0;i<n;i+=hop){
 const end=Math.min(n,i+hop);let power=0,mid=0;
 for(let j=i;j<end;j++){
 const l=left[j],r=right[j],p=Math.max(Math.abs(l),Math.abs(r)),k=Math.floor(j*640/n);
 if(p>top){top=p;peakAt=j}
 if(p>bins[k])bins[k]=p;
 const v=l*l+r*r;
 power+=v;if(j>=tail)lastSum+=v;
 const yl=b*l+l1,yr=b*r+r1;
 l1=l2-a1*yl;l2=-b*l-a2*yl;r1=r2-a1*yr;r2=-b*r-a2*yr;
 mid+=yl*yl+yr*yr
 }
 blocks.push({power:power/(2*(end-i)),band:mid/Math.max(power,1e-18),s:i/sr,e:end/sr});
 if(performance.now()-stamp>12){progress(end/n);await new Promise(r=>setTimeout(r,0));stamp=performance.now()}
 }
 const db=v=>10*Math.log10(Math.max(1e-16,v));
 const median=xs=>xs.length?xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)]:0;
 const peakDb=db(top*top),lastDb=db(lastSum/(2*(n-tail)));
 const max=blocks.reduce((a,x)=>Math.max(a,x.power),0);
 const active=blocks.filter(x=>x.power>Math.max(1e-10,max*.00032)&&x.e-x.s>.075);
 const norm=median(active.map(x=>db(x.power))),color=median(active.map(x=>x.band));
 const recs=[],quiet=peakDb< -65,short=duration<1;
 function add(id,at,to,measure,amount,priority){
 const focus=Math.min(duration,Math.max(0,at)),stop=Math.min(duration,to);
 const length=Math.min(duration,Math.max(4,Math.min(6,stop-focus+2)));
 const start=Math.max(0,Math.min(duration-length,(focus+stop-length)/2));
 recs.push({id,focus,stop,start,end:start+length,measure,amount,priority})
 }
 if(!quiet&&!short){
 if(peakDb>=-1)add('margin',peakAt/sr,peakAt/sr+.015,peakDb,Math.max(-6,Math.min(-1,Math.round((-3-peakDb)*2)/2)),90);
 if(active.length>=15){
 // Select a sustained local contrast against active material, ignoring brief hits.
 const region=(test,score)=>{
 let best=null,run=0;
 for(let j=0;j<blocks.length;j++){
 const x=blocks[j];
 if(x.power<max*.00032||!test(x)){run=0;continue}
 run++;
 if(run<5)continue;
 const start=j-4;
 let val=0;
 for(let k=start;k<=j;k++)val+=score(blocks[k])*.2;
 if(!best||val>best.val)best={val,start,last:j}
 }
 if(!best)return null;
 let {start,last,val}=best;
 while(start>0&&last-start<27&&test(blocks[start-1])&&blocks[start-1].power>=max*.00032)start--;
 while(last+1<blocks.length&&last-start<27&&test(blocks[last+1])&&blocks[last+1].power>=max*.00032)last++;
 return {at:blocks[start].s,to:blocks[last].e,val}
 };
 const high=region(x=>db(x.power)>norm+4,x=>db(x.power)-norm);
 if(high&&high.val>=6)add('ride',high.at,high.to,high.val,-Math.min(4,Math.round(high.val)/2),80);
 const band=region(x=>x.band>Math.max(.42,color+.16)&&db(x.power)>norm-10,x=>x.band);
 if(band&&band.val>color+.21)add('mud',band.at,band.to,band.val,band.val>.7?-2.5:-1.5,65)
 }
 const endAbs=Math.max(Math.abs(left[n-1]),Math.abs(right[n-1]));
 if(lastDb>-36&&endAbs>.018&&lastDb>db(max)-16)add('fade',duration-.15,duration,lastDb,Math.min(.5,duration*.25),70)
 }
 recs.sort((x,y)=>y.priority-x.priority);
 return {source:t.id,duration,peakDb,peakAt:peakAt/sr,top,bins,norm,color,quiet,short,recs,selected:0,compared:new Set()}
}
let profile=null,personalView=true,task=null,scanBusy=false,scanError=false,player=null,playToken=0,playFrame=0;
lesson('margin','HEADROOM','출력 여유 만들기','Leave headroom','클립 게인을 내려 가장 큰 소리에 여유를 줘요.','Lower clip gain to leave room at the loudest sample.',[db('클립 게인','Clip gain',-12,0,-3)],'이미 깨진 소리는 게인을 내려도 복구되지 않아요. 저장 전 전곡 안전 검사로 출력 피크도 확인해요.','Lowering gain cannot repair clipped sound. Check output peaks before bouncing.');
ears.margin=['큰 소리가 거칠지 않은가요? 저장 전 출력 피크도 확인해요.','Does the loudest part sound clean? Check the output peak before saving.'];
const stamp06=v=>{const tenths=Math.round(v*10);return String(Math.floor(tenths/600)).padStart(2,'0')+':'+((tenths%600)/10).toFixed(1).padStart(4,'0')};
const span06=r=>stamp06(r.start)+' – '+stamp06(r.end);
const Pick=()=>profile?.recs[profile.selected];
const name06=id=>({
 ride:T('튀는 한 소절 다듬기','Ease a loud phrase'),
 mud:T('중저음이 뭉치는지 듣기','Check the low mids'),
 margin:T('가장 큰 소리에 여유 주기','Leave peak headroom'),
 fade:T('마지막 음 부드럽게 닫기','Soften the ending')
})[id];
const scope06=id=>id==='ride'?T('선택 구간','Passage'):id==='fade'?T('곡 끝','Ending'):T('곡 전체','Whole track');
const metric06=r=>r.id==='ride'?'+'+r.measure.toFixed(1)+' dB':r.id==='mud'?'280 Hz':r.measure.toFixed(1)+(r.id==='margin'?' dBFS':' dBFS');
function finding(r){
 const time=stamp06(r.focus),v=metric06(r);
 switch(r.id){
 case 'ride':return T(time+'부터 '+stamp06(r.stop)+'까지 들어보세요. 가장 큰 0.5초의 평균 레벨이 소리 있는 구간의 중앙값보다 '+r.measure.toFixed(1)+' dB 높아요. 앞뒤 소절과 비교해 보세요.','Near '+time+', the loudest half second averages '+r.measure.toFixed(1)+' dB above the median active level. Compare nearby phrases.');
 case 'mud':return T(time+' 부근에서 280 Hz 필터를 통과한 에너지 비율이 약 '+Math.round(r.measure*100)+'%예요. 평소 '+Math.round(profile.color*100)+'%보다 높아요. 의도한 두께라면 그대로 두세요.','Near '+time+', the 280 Hz band-pass energy ratio reaches '+Math.round(r.measure*100)+'% versus a median of '+Math.round(profile.color*100)+'%. Keep it if the fullness fits.');
 case 'margin':return T(stamp06(profile.peakAt)+'의 원본 샘플 피크가 '+v+'예요. 추가 보정을 앞두고 있다면 클립 게인을 조금 낮춰 보세요.','The source sample peak is '+v+' at '+stamp06(profile.peakAt)+'. Consider lowering clip gain before further processing.');
 case 'fade':return T('마지막 50 ms의 평균 음량이 '+r.measure.toFixed(1)+' dBFS RMS이고 끝에 신호가 남아 있어요. 갑자기 끊기는 느낌이 있는지 확인해요.','The last 50 ms measure '+r.measure.toFixed(1)+' dBFS RMS and the last sample is active. Listen for an abrupt cutoff.')
 }
}
function stopOriginal(){
 playToken++;cancelAnimationFrame(playFrame);
 if(player){player.onended=null;try{player.stop()}catch{}player.disconnect();player=null}
 if($('excerpt')){$('excerpt').textContent=T('해당 구간 듣기','Play passage');$('excerpt').setAttribute('aria-pressed','false')}
 $('needle06')?.setAttribute('visibility','hidden')
}
async function playOriginal(){
 if(player){stopOriginal();return}
 const token=++playToken,ctx=e.ensureContext(),r=Pick(),t=first();
 try{
 if(ctx.state!=='running')await ctx.resume();
 if(token!==playToken||!dialog.open)return;
 const sr=e.sampleRate,from=Math.floor(sr*r.start),len=Math.min(t.buffers[0].length-from,Math.round(sr*(r.end-r.start)));
 if(len<=0)throw Error('range');
 const pcm=ctx.createBuffer(2,len,sr);
 for(let ch=0;ch<2;ch++)pcm.copyToChannel((t.buffers[ch]||t.buffers[0]).subarray(from,from+len),ch);
 const source=ctx.createBufferSource(),vol=ctx.createGain();source.buffer=pcm;source.connect(vol);vol.connect(ctx.destination);
 const begin=ctx.currentTime+.035;
 const g=.8/Math.max(profile.top,1);vol.gain.setValueAtTime(0,begin);vol.gain.linearRampToValueAtTime(g,begin+.005);
 vol.gain.setValueAtTime(g,begin+len/sr-.004);vol.gain.linearRampToValueAtTime(0,begin+len/sr);
 player=source;source.onended=()=>{if(player===source)stopOriginal();vol.disconnect()};source.start(begin);
 $('excerpt').textContent=T('듣기 정지','Stop');$('excerpt').setAttribute('aria-pressed','true');
 function draw(){
 if(!player||token!==playToken)return;
 const x=1000*(r.start+clamp(ctx.currentTime-begin,0,len/sr))/profile.duration;
 const n=$('needle06');if(n){n.setAttribute('visibility','visible');n.setAttribute('transform','translate('+x+' 0)')}
 playFrame=requestAnimationFrame(draw)
 }
 draw()
 }catch{stopOriginal();if($('listenFail'))$('listenFail').textContent=T('재생을 시작하지 못했어요. 다시 눌러 주세요.','Playback failed. Please try again.')}
}
function wave06(r){
 const {bins,top,duration}=profile;
 let stroke='';
 for(let k=0;k<bins.length;k++){
 const h=Math.max(.8,Math.pow(bins[k]/Math.max(1e-7,top),.76)*46);
 stroke+='M'+(k*1000/bins.length).toFixed(1)+' '+(50-h).toFixed(1)+'v'+(2*h).toFixed(1)
 }
 const x=r.start*1000/duration,w=Math.max(1,(r.end-r.start)*1000/duration);
 return '<svg id="overview" aria-hidden="true" viewBox="0 0 1000 100" preserveAspectRatio="none"><defs><clipPath id="audible"><rect x="'+x+'" width="'+w+'" height="100"/></clipPath></defs><path d="'+stroke+'" stroke="#9db6b7" stroke-width="1.1"/><rect x="'+x+'" width="'+w+'" height="100" fill="#ff5d162f" stroke="#ff7635"/><path clip-path="url(#audible)" d="'+stroke+'" stroke="#ff813d" stroke-width="1.2"/><path id="needle06" visibility="hidden" d="M0 0V100" stroke="#fff" stroke-width="3"/></svg>'
}
function top06(){
 return '<div id="switch06"><button id="hub10">CLASS 10</button><button id="auto06"  aria-pressed="'+personalView+'">'+T('개인별 레슨','Personal lessons')+'</button><button id="manual06" aria-pressed="'+!personalView+'">'+T('전체 실습','All lessons')+' <small>18</small></button><button id="records07">'+T('맞춤 기록','Track log')+'</button><span>MASTER STUDIO DAW　 /　 10</span></div>'
}
function link06(){
 $('hub10').onclick=()=>{if(!scanBusy){hide();hub()}};
 $('records07').onclick=()=>{if(!scanBusy){stopOriginal();openJournal()}};
 $('auto06').onclick=()=>{if(scanBusy)return;personalView=true;catalogue();dialog.scrollTop=0};
 $('manual06').onclick=()=>{if(scanBusy)return;stopOriginal();personalView=false;catalogue();dialog.scrollTop=0}
}
function profileScreen(){
 const c=$('chooser');
 const valid=tracks().length===1&&!!first().buffers?.[0]?.length&&first().clips.length===1;
 const active=valid&&profile?.source===first().id&&profile.track===first();
 const h=T('내 음원으로 시작해요','Start with your sound');
 if(scanBusy){
 c.innerHTML=top06()+'<div id="scan06" role="status"><b class="mono">LOCAL ANALYSIS</b><h1>'+T('음원을 살펴보고 있어요','Reading your audio')+'</h1><progress id="read06" max="1"></progress><p>'+T('음량, 주파수 분포, 피크와 마지막 음을 확인해요.','Checking levels, frequency balance, peaks and the ending.')+'</p></div>';return
 }
 if(!active){
 c.innerHTML=top06()+'<div class="headline"><h1>'+h+'<i>.</i></h1><span>'+T('내 기기에서 분석해요. <br>음원을 서버에 보내지 않아요.','Analysis stays on this device. <br>No audio uploads.')+'</span></div><div id="landing06"><div><small class="mono">01　/　LISTEN FIRST</small><strong>'+T('내가 바꾼 소리,<br>어떻게 달라졌을까요?','Hear what<br>you changed.')+'</strong><p>'+T('들을 구간을 고르고 직접 조절해요. 바꾸기 전과 후를 다시 측정하고 귀로 확인해요.','Pick a passage, edit it and compare the two renders by ear.')+'</p>'+(tracks().length&&!valid?'<a href="./?lesson=1" target="_blank" rel="noopener">'+T('새 창에서 한 곡 분석하기','Analyze one file in a new tab')+arrow+'</a>':'<button id="pick06">'+(valid?T('현재 트랙 원본 분석','Analyze current source'):T('내 음원 선택','Choose audio'))+arrow+'</button>')+'<small>'+(valid?enc(first().name):T('한 파일을 여기에 놓아도 돼요.','Or drop one file here.'))+'</small></div><div class="grooves" aria-hidden="true"><div><b>MS</b><span>STUDIO CLASS　/　10</span></div></div></div><p id="error06" role="alert">'+(scanError?T('음원을 열지 못했어요. 재생 가능한 오디오 파일 한 개를 골라 주세요.','Choose one decodable audio file.'):'' )+'</p><div class="path06">'+[T('구간 선택','Select'),T('편집 · 재분석','Edit & review'),T('청취 훈련','Ear training')].map((s,i)=>'<div><b>0'+(i+1)+'</b>'+s+'</div>').join('')+'</div><div class="actions"><small>WAV　MP3　M4A　FLAC</small><button id="other06">'+T('실습 직접 고르기','Browse lessons')+'</button></div>';
 link06();
 $('other06').onclick=()=>$('manual06').click();
 if($('pick06'))$('pick06').onclick=()=>{if(valid)analyze06();else $('file06').click()};
 const drop=$('landing06');
 drop.ondragover=ev=>{ev.preventDefault();drop.classList.add('drop')};
 drop.ondragleave=()=>drop.classList.remove('drop');
 drop.ondrop=ev=>{ev.preventDefault();drop.classList.remove('drop');if(!tracks().length)analyze06(ev.dataTransfer.files)};
 return
 }
 results06()
}
async function analyze06(files){
 if(scanBusy||ui.importing)return;
 if(files&&(files.length!==1||/\.kronix$/i.test(files[0].name))){scanError=true;profileScreen();return}
 scanBusy=true;scanError=false;stopOriginal();stopTest();stop();profileScreen();
 try{
 if(files&&!tracks().length)await $('audioFileInput').onchange({target:{files,value:''}});
 if(!first()||tracks().length!==1||!first().buffers?.[0]?.length||first().clips.length!==1)throw Error('decode');
 const track=first();profile=await inspectAudio(track,e.sampleRate,p=>{if($('read06'))$('read06').value=p});profile.track=track;
 }catch{scanError=true;profile=null}
 finally{scanBusy=false;if(personalView)profileScreen()}
}
window.addEventListener('keydown',ev=>{
 if(dialog.open&&personalView&&ev.code==='Space'&&ev.target.tagName!=='BUTTON'){
 ev.preventDefault();ev.stopImmediatePropagation();if($('excerpt'))playOriginal()
 }
},true);
$('file06').onchange=ev=>{const files=Array.from(ev.target.files);ev.target.value='';if(files.length)analyze06(files)};
dialog.addEventListener('close',stopOriginal);
window.addEventListener('pagehide',stopOriginal);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopOriginal()});
function results06(){
 const {recs,duration,quiet,short,peakDb}=profile;
 const r=Pick()||{start:0,end:Math.min(duration,5)};
 const intro=quiet?T('소리가 거의 없어요.','Almost silent.'):short?T('조금 더 긴 음원이 필요해요.','Try a longer file.'):T('뚜렷한 조정 후보가 없어요.','No clear adjustments.');
 const c=$('chooser');
 c.innerHTML=top06()+'<div class="headline" id="head06"><h1>'+T('내 곡의 레슨','Your lessons')+'<i>.</i></h1><span>'+T('원본 기준으로 추천해요. <br>수정 여부는 듣고 결정해요.','Suggestions use the source. <br>Listen before making changes.')+'</span></div>'+
 '<div id="scope06"><div><strong>'+enc(first().name)+'</strong><span>'+stamp06(duration)+'　 /　'+(quiet&&peakDb<-120?'−∞':peakDb.toFixed(1))+' dBFS '+T('샘플 피크','sample peak')+'</span></div>'+wave06(r)+'<div><span>00:00</span><b>'+T('듣는 구간　','LISTEN　')+span06(r)+'</b><span>'+stamp06(duration)+'</span></div></div>'+
 (recs.length?'<div id="board06"><div id="queue06"><h3>'+T('추천 작업','Suggested lessons')+' <b>'+recs.length+'</b></h3>'+recs.map((it,j)=>'<button data-pick="'+j+'" aria-pressed="'+(it===r)+'"><b>'+number(j)+'</b><span>'+name06(it.id)+'<small>'+stamp06(it.focus)+'　 /　'+(profile.compared.has(it.id)?T('비교 완료','Compared'):library[it.id].name)+'</small></span><em>'+metric06(it)+'</em></button>').join('')+'</div><div id="card06"><small>'+library[r.id].name+'　 /　'+T('적용 범위 · ','Scope · ')+scope06(r.id)+'</small><h2>'+name06(r.id)+'</h2><p>'+finding(r)+'</p><div id="listenFail" role="status"></div><div id="act06"><button id="excerpt" aria-pressed="false">'+T('해당 구간 듣기','Play passage')+'</button><button id="show06">'+T('시범 보기','Watch demo')+'</button><button id="solve06">'+T('직접 해결하기','Try it')+arrow+'</button></div></div></div><div id="myLevels"></div>':
 '<div id="neutral06"><h2>'+intro+'</h2><p>'+ (quiet||short?T('다른 파일을 골라 다시 들어보세요.','Choose a different source.'):T('현재 네 가지 기준에서는 권할 수정이 없어요. 원하시면 전체 실습에서 원하는 작업을 선택해요.','No flags in these four checks. Explore the lessons if you have a different goal.'))+'</p><button id="neutralBtn">'+T('전체 실습 열기','Explore lessons')+arrow+'</button></div>')+
 '<div class="actions"><small>'+T('기기 내 분석 · 원본 파일 유지','On-device · Original file preserved')+'</small><a id="new06" href="./?lesson=1" target="_blank" rel="noopener">'+T('다른 곡은 새 창에서','Another song')+arrow+'</a></div>';
 link06();
 if(!recs.length){$('neutralBtn').onclick=()=>$('manual06').click();return}
 modes($('myLevels'),false);adjustRange07(r);
 all('#queue06 [data-pick]').forEach(el=>el.onclick=()=>{
 stopOriginal();profile.selected=Number(el.dataset.pick);results06();
 if(innerWidth<=740)$('card06').scrollIntoView({block:'nearest',behavior:'instant'});
 else q('#queue06 [aria-pressed=true]').focus({preventScroll:true})
 });
 $('excerpt').onclick=playOriginal;$('show06').onclick=()=>enter06(true);$('solve06').onclick=()=>enter06(false)
}
function enter06(demo){
 const r=Pick();stopOriginal();stopTest();stop();
 if(!r||!first()||profile.source!==first().id)return;
 const sameTask=task===r&&route===r.id&&['edit','compare','save','finish'].includes(step);
 if(!sameTask&&((!compatible(r.id)&&!(r.id==='ride'&&r.ownPoints===JSON.stringify(first().automation.volume)))||first().clips.length!==1||tracks().length!==1)){
 $('listenFail').textContent=T('기존 편집을 보호하려면 새 창에서 시작해 주세요.','Use a new tab to keep your edits.');return
 }
 task=r;show();
 if(sameTask){windowStart=r.start;windowEnd=r.end;step='edit';panel.dataset.step=step;seek(windowStart);showStation();paint();$('lessonBody').scrollTop=0}
 else{
 route=r.id;step='';notice='';heard='';original=null;lastAudit=null;selected=0;
 e.selectedTrackId=first().id;
 analyze();windowStart=r.start;windowEnd=r.end;
 base=[route==='fade'?slot().fadeOut:0];
 seek(windowStart);redraw();go('edit')
 }
 if(demo)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!panel.hidden&&task===r&&step==='edit')startDemo()}))
}
function customAims(){
 if(!task||task.id!==route)return;
 if(route==='ride')aims=[task.amount,15];
 if(route==='mud')aims=[280,task.amount];
 if(route==='margin'||route==='fade')aims=[task.amount]
}
function personalBar(){
 if(!task||!['edit','compare','finish','save'].includes(step))return;
 const button=document.createElement('button');button.id='back06';
 button.textContent=T('레슨 목록','Lessons')+'　/　'+span06(task);
 button.onclick=()=>{if(step==='compare'&&heard==='AB')profile.compared.add(task.id);personalView=true;menu()};
 $('copy').prepend(button)
}
const studio=$('studio07'),page07=$('page07');
let check07=null,epochs=0,voice07=null,frame07=0,trial07=null;
const d07=v=>v<=-120?'−∞':v.toFixed(1),change07=v=>(v>0?'+':'')+v.toFixed(1)+' dB';
function stats07(L,R,sr,start,end,hz){
 const wave=new Float32Array(320),n=L.length;
 const a=Math.max(0,Math.round(start*sr)),z=Math.min(n,Math.round(end*sr));
 if(z<=a)throw Error('range');
 const w=2*Math.PI*hz/sr,k=Math.sin(w)/2.6,b=k/(1+k),p=-2*Math.cos(w)/(1+k),q0=(1-k)/(1+k);
 let x1=0,x2=0,y1=0,y2=0,energy=0,top=0;
 for(let i=0;i<n;i++){
  const l=L[i],r=R[i],m=Math.max(Math.abs(l),Math.abs(r));
  const u=b*l+x1,v=b*r+y1;x1=x2-p*u;x2=-b*l-q0*u;y1=y2-p*v;y2=-b*r-q0*v;
  const j=Math.floor(i*320/n);if(m>wave[j])wave[j]=m;
  if(i>=a&&i<z){energy+=route==='mud'?u*u+v*v:l*l+r*r;top=Math.max(top,m)}
 }
 const val=route==='margin'?top:Math.sqrt(energy/(2*(z-a)));
 if(!Number.isFinite(val))throw Error('no value');
 return {L,R,wave,peak:wave.reduce((x,y)=>Math.max(x,y),0),metric:20*Math.log10(Math.max(1e-6,val))}
}
async function render07(before,job){
 const engine=new e.constructor({empty:true});engine.restoreParams(e.serializeParams(),e.mediaState());
 engine.sampleRate=e.sampleRate;engine._customIrPCM=e._customIrPCM;
 const t=engine.tracks[0],c=t.clips.at(-1);
 if(before){
 if(route==='fade')c.fadeOut=base[0];
 if(route==='margin')c.gainDb=original[0];
 if(route==='mud')t.eq[2]={...original[0]};
 if(route==='ride')t.automation.volume=original[0].map(x=>({...x}))
 }
 const {L,R,sr}=await engine.printMix();
 if(job.number!==epochs)return;
 const left=Math.round(job.start*sr),right=Math.min(L.length,Math.round(job.end*sr));
 return stats07(L.slice(left,right),R.slice(left,right),sr,job.a-job.start,job.b-job.start,job.hz)
}
function show07(){
 $('gripText').textContent=T('드래그로 이동','Drag to move');
 $('center07').title=T('가운데로','Center');$('close07').title=T('닫기','Close');
 if(!studio.open)studio.showModal();page07.scrollTop=0
}
function stop07(){
 cancelAnimationFrame(frame07);
 if(voice07){voice07.onended=null;voice07.stop();voice07.disconnect();voice07=null}
 all('#studio07 [data-play]').forEach(x=>x.setAttribute('aria-pressed','false'));
 all('#studio07 .head07').forEach(x=>x.style.opacity='0')
}
function exit07(){
 ++epochs;stop07();studio.close();check07=trial07=null;page07.replaceChildren()
}
$('close07').onclick=exit07;
studio.oncancel=ev=>{ev.preventDefault();exit07()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop07()});
window.addEventListener('keydown',ev=>{if(studio.open&&ev.key!=='Escape')ev.stopImmediatePropagation()},true);
async function review07(){
 stopTest();stop();stopOriginal();stop07();heard='';
 const s=task,r=route;
 if(!s||!first())return;
 if(r==='ride')s.ownPoints=JSON.stringify(first().automation.volume);
 const job={number:++epochs,start:s.start,end:s.end,hz:first().eq[2].freq||280};
 job.a=r==='ride'?s.focus:r==='fade'?Math.max(s.start,s.end-.15):s.start;
 job.b=r==='ride'?s.stop:s.end;
 job.setting=r==='mud'?first().eq[2].gainDb:r==='ride'?values[0]:r==='margin'?slot().gainDb:slot().fadeOut;
 job.label=({margin:T('구간 샘플 피크','Passage sample peak'),fade:T('마지막 150 ms 평균','Final 150 ms RMS'),ride:T('선택한 소절 평균','Phrase RMS'),mud:Math.round(job.hz)+T(' Hz 대역 평균',' Hz band RMS')})[r];
 page07.innerHTML='<section class="loading07"><small>01　/　PRINT & CHECK</small><h2>'+T('같은 구간을 다시 듣고 있어요.','Checking the same passage.')+'</h2><p>'+T('조절 전과 후를 따로 렌더링해요.','Rendering two versions independently.')+'</p><progress></progress></section>';show07();
 try{
 const prior=e.serializeParams();
 if(tracks().length!==1||first().clips.length!==1||first().id!==profile.source)throw Error('track');
 job.pre=await render07(true,job);if(job.number!==epochs)return;
 job.post=await render07(false,job);if(job.number!==epochs)return;
 if(prior!==e.serializeParams())throw Error('changed');
 job.delta=job.post.metric-job.pre.metric;
 job.warn=r==='mud'?job.delta<=-4.5:r==='margin'?job.post.metric< -7&&job.delta< -2:r==='fade'?job.setting>Math.min(1.25,profile.duration*.25)&&job.delta< -6:job.delta< -4.5||job.delta>1;
 job.text=guidance07(job);
 if(job.post.peak>1&&job.post.peak>job.pre.peak)job.text=[T('출력 피크를 확인해요.','Check the output peak.'),T('이 구간의 샘플 피크가 0 dBFS를 넘어요. 출력 레벨을 낮추고 저장 전 전곡을 점검해요.','A sample exceeds 0 dBFS. Lower the level and check the entire mix before export.')];
 check07=job;trial07=null;drawReview07()
 }catch(err){if(job.number===epochs){page07.innerHTML='<section class="loading07"><h2>'+T('다시 측정하지 못했어요.','Could not measure this edit.')+'</h2><p>'+T('하나의 트랙과 클립으로 다시 시도해 주세요. 기존 비교 기능도 쓸 수 있어요.','Retry with a single clip and track, or use the regular comparison.')+'</p><button id="quit07">'+T('비교로 돌아가기','Back')+'</button></section>';$('quit07').onclick=exit07}}
}
function guidance07(j){
 if(Math.abs(j.delta)<.15)return [T('차이가 작아요.','A subtle change.'),T('조절한 곳이 듣는 구간 안에 있는지 먼저 확인해요. 더 세게 보정할 필요는 없어요.','Check that the edit is inside the passage. A stronger correction may be unnecessary.')];
 if(j.warn)return ({
 mud:[T('소리가 얇아지지 않았나요?','Does it sound thin?'),T('같은 음의 두께에 집중해요. 답답함과 함께 힘까지 빠졌다면 덜 깎은 버전도 들어봐요.','Focus on the body of the same note. If it lost weight, try a smaller cut.')],
 ride:[T('앞뒤 소절과 이어지나요?','Does the phrase fit?'),T('첫 음이 갑자기 튀거나 뒤로 숨는지 들어요. 음량 변화를 절반으로 줄여 비교해 봐요.','Listen for a jump or a sudden dip. Compare a smaller move.')],
 margin:[T('여유를 많이 뒀어요.','Plenty of headroom.'),T('다음 작업에 이만큼 여유가 필요한지 확인해요. 작아진 소리를 더 깨끗하다고 느낄 수도 있어요.','Check how much room the next step needs. Quieter can be misleading.')],
 fade:[T('마지막 음이 남아 있나요?','Can you hear the last note?'),T('소리가 일찍 사라지면 마지막 박자가 잘려 들릴 수 있어요. 페이드를 짧게 줄여 봐요.','A long fade can hide the ending. Try a shorter one.')]} )[route];
 return [T('한 번 더 들어볼까요?','One more listen?'),({
 mud:T('답답함이 줄어도 음의 중심은 남아 있나요? 앞뒤와 비교하고 원래 두께가 더 좋다면 되돌려요.','Check for lost body. Undo the cut if the original feels fuller.'),
 fade:T('마지막 음이 끝까지 들리고 여운이 부드럽게 사라지는지 확인해요.','Listen for the note and the decay that follows it.'),
 margin:T('피크가 낮아졌어요. 확보한 여유가 충분한지 저장 전 전곡 점검으로도 확인해요.','Check the entire mix for headroom before saving.'),
 ride:T('앞 소절에서 넘어올 때 첫 음이 자연스럽게 들리는지 비교해요.','Check the transition into the first note of the phrase.')})[route]]
}
function soften07(){
 const j=check07;exit07();go('edit');
 if(route==='fade'){
 const input=$('numFadeOutMs');input.value=Math.round(1000*(base[0]+j.setting)/2);input.dispatchEvent(new Event('change',{bubbles:true}))
 }else if(route==='mud'){
 const band=first().eq[2];
 band.gainDb=Number(((original[0].gainDb+j.setting)/2).toFixed(1));
 window.MS_PRO_UI.renderEq8Canvas();redraw();tell()
 }else{
 const param=route==='margin'?$('rngMicroClipGain'):q('#act input[type=range]');
 param.value=(j.setting+(route==='margin'?original[0]:0))/2;
 param.dispatchEvent(new Event('input',{bubbles:true}))
 }
 if(custom())committed=false;
 $('accept').click()
}
let log07=[],keep07=false;
function loadLog(){
  progressKey=journal.legacyKey;
  log07=[];keep07=false;
try{const data=JSON.parse(progressStore?.load()||'null');if(Array.isArray(data)){keep07=journal.state().keep;log07=data.filter(x=>['margin','fade','ride','mud'].includes(x?.id)&&Number.isFinite(x.delta)&&Number.isFinite(x.time)&&[0,1,2].includes(x.level)).slice(0,60)}}catch{}
}
loadLog();
document.addEventListener('ms-student-change',()=>{
 loadLog();done.clear();task=null;profile=null;route='';check07=null;trial07=null;
 $('resume').hidden=true;
});
document.addEventListener('ms-progress-pref',()=>{
 if(!journal.state().keep)keep07=false
});
function persist07(){
 try{if(keep07)progressStore.save(JSON.stringify(log07));else progressStore?.erase();return true}
 catch{keep07=false;return false}
}
const button07=(id,label,cls='')=>`<button id="${id}" class="${cls}">${label}</button>`;
function nav07(k){
 return '<nav>'+[T('편집 후 재분석','Review'),T('청취 훈련','Ear training'),T('학습 기록','Progress')].map((x,i)=>`<button data-tab07="${i}" aria-pressed="${i===k}" ${!check07&&i!==2?'disabled':''}><i>0${i+1}</i>${x}</button>`).join('')+'</nav>'
}
function navEvents07(){
 all('[data-tab07]').forEach((x,i)=>x.onclick=[drawReview07,train07,openJournal][i]);show07()
}
function scope07(j,x){
 const scale=Math.max(.00001,j.pre.peak,j.post.peak);
 const path=Array.from(x.wave,(v,i)=>{const h=Math.max(.55,v/scale*44);return 'M'+(i*3+1)+' '+(50-h).toFixed(1)+'v'+(2*h).toFixed(1)}).join('');
 return `<svg viewBox="0 0 960 100" preserveAspectRatio="none"><rect fill="#ffffff10" x="${960*(j.a-j.start)/(j.end-j.start)}" width="${960*(j.b-j.a)/(j.end-j.start)}" height="100"/><path stroke="currentColor" stroke-width="2" d="${path}"/></svg>`
}
function drawReview07(){
 stop07();const j=check07;
 page07.innerHTML=nav07(0)+`<main><small>${library[route].name}　/　${span06(task)}</small>
 <h1>${j.text[0]}</h1>
 <div class="desk07"><section class="meter07"><div><small>${j.label}　·　dBFS</small><b>${change07(j.delta)}</b></div>
 ${[j.pre,j.post].map((x,i)=>`<button data-play="${i}"><span>${i?T('조절 후','After'):T('조절 전','Before')}</span><div>${scope07(j,x)}<i class="head07"></i></div><strong>${d07(x.metric)}</strong></button>`).join('')}
 <footer><span>${stamp06(j.start)}</span><span>${T('같은 재생 게인','COMMON GAIN')}</span><span>${stamp06(j.end)}</span></footer></section>
 <section class="note07"><small>${j.warn?T('변화가 커요 · 과보정 확인','CHECK FOR OVERCORRECTION'):T('엔지니어의 청취 포인트','LISTEN FOR')}</small><p>${j.text[1]}</p>
 ${j.warn?button07('softer07',T('보정량 절반으로 재측정','Halve change & check'),'black07'):''}
 ${button07('edit07',T('직접 다시 조절','Adjust again'))}</section></div>
 <footer>${button07('ordinary07',T('기존 비교로 돌아가기','Standard comparison'))}${button07('train07',T('귀로 차이 찾기','Train your ears')+arrow,'orange07')}</footer></main>`;
 all('#studio07 [data-play]').forEach((el,i)=>el.onclick=()=>play07(i,el));
 if($('softer07'))$('softer07').onclick=soften07;
 $('edit07').onclick=()=>{exit07();go('edit')};$('ordinary07').onclick=exit07;$('train07').onclick=train07;navEvents07()
}
async function play07(i,btn){
 const prev=btn.getAttribute('aria-pressed')==='true';stop07();if(prev)return;
 const j=check07,ctx=e.ensureContext();if(ctx.state!=='running')await ctx.resume();
 if(!btn.isConnected||voice07||!j||check07!==j)return;
 const x=i?j.post:j.pre,d=ctx.createBuffer(2,x.L.length,e.sampleRate);d.copyToChannel(x.L,0);d.copyToChannel(x.R,1);
 const g=ctx.createGain(),src=ctx.createBufferSource();src.buffer=d;src.connect(g);g.connect(ctx.destination);
 const t=ctx.currentTime+.015,amp=.78/Math.max(1,j.pre.peak,j.post.peak);
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(amp,t+.004);g.gain.setValueAtTime(amp,t+d.duration-.004);g.gain.linearRampToValueAtTime(0,t+d.duration);
 src.start(t);voice07=src;btn.setAttribute('aria-pressed','true');
 const line=btn.querySelector('.head07');
 const listened=()=>{
 if(!trial07||!btn.dataset.ear)return;
 trial07.listened.add(i);btn.classList.add('played07');
 if(trial07.listened.size===2)all('[data-answer]').forEach(b=>b.disabled=false)
 };
 src.onended=()=>{if(voice07===src){listened();stop07()}g.disconnect()};
 function run(){
 if(voice07!==src)return;
 const dur=ctx.currentTime-t;
 line.style.opacity='1';line.style.left=clamp(dur/d.duration*100,0,100)+'%';
 frame07=requestAnimationFrame(run)
 }run()
}
function train07(restart=false){
 stop07();
 const j=check07;
 if(Math.abs(j.delta)<.15){page07.innerHTML=nav07(1)+'<main><h2>'+T('두 버전이 거의 같아요.','The versions are too close.')+'</h2>'+button07('skip07',T('재분석으로 돌아가기','Return to review'),'orange07')+'</main>';$('skip07').onclick=drawReview07;navEvents07();return}
 if(!trial07||restart===true)trial07={first:Math.random()<.5?0:1,listened:new Set(),answer:null};
 const t=trial07,answered=t.answer!==null;
 const correct=t.first===(j.delta<0?1:0)?0:1;
 const question=({mud:T('어느 쪽이 '+j.hz+' Hz에서 더 약한가요?','Which has less energy at '+j.hz+' Hz?'),fade:T('어느 쪽의 끝음이 더 작나요?','Which ending is quieter?'),margin:T('어느 쪽의 피크가 낮나요?','Which peak is lower?'),ride:T('어느 쪽의 소절이 더 작나요?','Which phrase is quieter?')})[route];
 page07.innerHTML=nav07(1)+`<main><small>BLIND A / B　 ·　 ${span06(task)}</small><h1>${question}</h1>
 <p>${answered?T('측정값으로 확인해요. 어떤 소리를 쓸지는 직접 결정해요.','The measurement is a clue. You decide which version to keep.'):T('두 버전을 끝까지 들어보세요. 순서는 무작위예요. 차이를 모르겠다면 그렇게 답해도 좋아요.','Hear both versions to the end in random order. It is fine to be unsure.')}</p>
 <div class="blind07">${[t.first,1-t.first].map((v,i)=>`<button data-ear="yes" data-play="${i}" class="${t.listened.has(v)?'played07':''}"><b>${'AB'[i]}</b><span>${answered?(v?T('조절 후','After'):T('조절 전','Before'))+'　'+d07(v?j.post.metric:j.pre.metric)+' dBFS':T('듣기','Listen')}</span><i class="head07"></i></button>`).join('')}</div>
 ${answered?`<h2>${t.answer===correct?T('차이를 짚었어요.','You heard it.'):T('여기를 다시 들어봐요.','Focus here.')}　${'AB'[correct]} · −${Math.abs(j.delta).toFixed(1)} dB</h2><p>${j.text[1]}</p><footer>${button07('retry07',T('다시 섞어 듣기','Reshuffle'))}${button07('progress07',T('내 기록과 다음 레슨','Progress & next lesson')+arrow,'orange07')}</footer>`:`<div class="choices07">${[T('A 선택','Pick A'),T('B 선택','Pick B'),T('잘 모르겠어요','Unsure')].map((s,i)=>`<button data-answer="${i}" ${t.listened.size<2?'disabled':''}>${s}</button>`).join('')}</div>`}</main>`;
 all('[data-ear]').forEach((el,i)=>el.onclick=()=>play07(i?1-t.first:t.first,el));
 all('[data-answer]').forEach((btn,i)=>btn.onclick=()=>{
 if(t.answer!==null||t.listened.size!==2)return;
 t.answer=i;heard='AB';profile.compared.add(route);done.add(route);
 log07.unshift({id:route,time:Date.now(),level,delta:j.delta,flag:j.warn,result:i===2?'unsure':i===correct?'yes':'no'});log07.length=Math.min(log07.length,60);
 journal.record(route,level,log07[0].result);
 if(keep07&&journal.state().keep)persist07();paint();train07()
 });
 if(answered){$('retry07').onclick=()=>train07(true);$('progress07').onclick=openJournal}
 navEvents07()
}
function openJournal(){
 stop07();
 const j=check07,available=profile?.source===first()?.id&&profile&&tracks().length===1&&first().clips.length===1?profile.recs:[];
 const attempts=id=>log07.filter(x=>x.id===id);
 const score=x=>{const past=attempts(x.id);return (profile.compared.has(x.id)?-100:0)+(past.length&&past[0].result!=='yes'?55:0)-past.length*3+x.priority};
 const recommended=available.filter(x=>x!==task||!j).sort((a,b)=>score(b)-score(a))[0];
 const retry=j&&log07[0]?.id===route&&log07[0].result!=='yes'&&trial07?.answer!=null;
 const next=retry?task:recommended;
 const head=next?name06(next.id):T('원하는 실습 고르기','Browse the lessons');
 const desc=retry?T('방금 구별하기 어려웠던 두 버전을 순서를 바꿔 다시 들어봐요.','Listen to the same pair in a fresh order.'):next?(attempts(next.id).length&&attempts(next.id)[0].result!=='yes'?T('지난번에 헷갈렸던 작업이에요. 이번 곡에서 다시 시도해요.','Revisit a task you found tricky.'):T('이 곡에서 확인할 구간이에요. ','Check this passage. ')+span06(next)):T('전체 실습 18개에서 골라 보세요.','Choose from all 18 lessons.');
 page07.innerHTML=nav07(2)+`<main><small>STUDIO LOG　/　${keep07?T('기기에 저장','SAVED HERE'):T('이번 창에서만','THIS WINDOW')}</small>
 <h1>${T('나의 청취 기록','Listening log')}<i>.</i></h1>
 <section class="rec07"><div><small>${retry?T('추천 복습','REVISIT'):T('추천 레슨','UP NEXT')}</small><h2>${head}</h2><p>${desc}</p></div>${button07('next07',(retry?T('다시 듣기','Retry'):T('레슨 열기','Open lesson'))+arrow,'orange07')}</section>
 <div class="totals07">${[T('청취 훈련','Trials'),T('구별 성공','Correct'),T('다시 들을 항목','To review')].map((l,i)=>`<span>${l}<b>${log07.filter(x=>i===0||(x.result==='yes')===(i===1)).length}</b></span>`).join('')}</div>
 <div class="rows07">${log07.length?log07.map(x=>`<div><small>${new Date(x.time).toLocaleDateString(en?'en-US':'ko-KR',{month:'2-digit',day:'2-digit'})}</small><strong>${name06(x.id)}</strong><span>${levels()[x.level][0]}</span><small>${change07(x.delta)}</small><b>${x.result==='yes'?T('구별 성공','Correct'):x.result==='no'?T('다시 듣기','Retry'):T('보류','Unsure')}</b></div>`).join(''):'<p>'+T('내 곡에서 레슨을 고르고 두 버전을 들어본 뒤 답하면 여기에 기록돼요.','Answer a listening question to start your log.')+'</p>'}</div>
 <p class="fine07">${T('최근 60회까지 · 음원과 파일명은 기록하지 않아요.','Last 60 trials · No audio or filenames stored.')}</p>
 <footer><label><input type="checkbox" id="keep07" ${keep07?'checked':''}>${T('이 브라우저에 기억하기','Remember here')}</label>${button07('clear07',T('기록 지우기','Clear log'))}</footer>
 <footer>${button07('exit07',j?T('조절 전후 비교로','Back to comparison'):T('목록으로','Back'))}${j&&heard==='AB'?button07('save07',T('이 설정으로 저장 단계로','Go to export'),'black07'):''}</footer></main>`;
 $('keep07').onchange=ev=>{keep07=ev.target.checked;journal.remember(keep07);const ok=persist07();openJournal();if(!ok)q('.fine07').textContent=T('기기 저장이 제한돼 이번 창에만 남아요.','Storage unavailable. Session only.')};
 $('clear07').onclick=()=>{$('clear07').textContent=T('한 번 더 눌러 삭제','Confirm clear');$('clear07').onclick=()=>{log07=[];persist07();openJournal()}};
 $('exit07').onclick=exit07;
 if($('save07'))$('save07').onclick=()=>{exit07();go('save')};
 $('next07').onclick=()=>{
 if(retry){train07(true);return}
 exit07();if(next)profile.selected=profile.recs.indexOf(next);
 if(!dialog.open)menu();personalView=!!next;catalogue();dialog.scrollTop=0
 };
 navEvents07()
}
function place07(el,x,y){
 el.dataset.placed='1';el.style.left=clamp(x,4,innerWidth-el.offsetWidth-4)+'px';el.style.top=clamp(y,4,innerHeight-el.offsetHeight-4)+'px'
}
function handle07(handle,el,size=false){
 handle.onpointerdown=ev=>{
 if(el===panel&&classWindow)return;
 if(ev.button!==0||ev.target.closest('button')&&handle!==ev.target&&handle.id!=='band'||handle.id==='band'&&ev.target.closest('button:not(#float07)'))return;
 const {x,y,width,height}=el.getBoundingClientRect(),sx=ev.clientX,sy=ev.clientY;
 ev.preventDefault();handle.setPointerCapture(ev.pointerId);
 handle.onpointermove=p=>{
  if(!handle.hasPointerCapture(ev.pointerId))return;
  const dx=p.clientX-sx,dy=p.clientY-sy;
  if(el===panel&&!panel.classList.contains('free07'))float07(x,y,width,Math.min(height,innerHeight-88));
  if(size){el.style.width=clamp(width+dx,Math.min(310,innerWidth-8),innerWidth-x-4)+'px';el.style.height=clamp(height+dy,210,innerHeight-y-4)+'px'}
  else place07(el,x+dx,y+dy)
 };
 handle.onlostpointercapture=()=>handle.onpointermove=null
 }
}
function float07(x,y,w,h){
 panel.classList.add('free07');panel.style.width=w+'px';panel.style.height=h+'px';place07(panel,x,y)
}
function reset07(el){el.style.left=el.style.top='';delete el.dataset.placed}
function prepareDock07(){
 prepareWidth08();
 handle07($('head07'),studio);handle07($('demoTop'),$('demoCard'));handle07($('band'),panel);handle07($('grow07'),panel,true);
 $('center07').onclick=()=>reset07(studio);
 $('float07').onkeydown=ev=>{
 if(!ev.key.startsWith('Arrow'))return;
 ev.stopPropagation();ev.preventDefault();const r=panel.getBoundingClientRect();
 float07(r.x+({ArrowLeft:-20,ArrowRight:20}[ev.key]||0),r.y+({ArrowUp:-20,ArrowDown:20}[ev.key]||0),r.width,r.height)
 };
 $('float07').onclick=ev=>{if(!ev.detail&&!panel.classList.contains('free07'))float07(20,82,Math.min(470,innerWidth-40),Math.min(600,innerHeight-96))};
 $('dock07').onclick=()=>{
 if(panel.classList.contains('free07')){
 panel.classList.remove('free07');panel.style.width=panel.style.height='';reset07(panel);panel.style.order=''
 }else panel.style.order=panel.style.order?'':(onSmall()?'10':'-1');
 panel.classList.toggle('onLeft08',panel.style.order==='-1');requestAnimationFrame(()=>locate(true))
 };
 $('band').ondblclick=ev=>{if(classWindow)return;if(ev.target.closest('button:not(#float07)'))return;if(panel.classList.contains('free07'))$('dock07').click();else float07(20,82,Math.min(470,innerWidth-40),Math.min(600,innerHeight-96))};
 window.addEventListener('resize',()=>{for(const el of [studio,panel,$('demoCard')])if(el.dataset.placed&&el.offsetWidth)place07(el,el.offsetLeft,el.offsetTop)});
 new ResizeObserver(()=>{if(studio.open&&studio.dataset.placed)place07(studio,studio.offsetLeft,studio.offsetTop)}).observe(studio)
}
function tools07(){
 const split=$('separate09');
 split.title=classWindow?T('DAW에 다시 붙이기','Dock in DAW'):T('별도 창으로 열기','Open in separate window');
 split.setAttribute('aria-label',split.title);
 if(classWindow)classWindow.document.documentElement.lang=en?'en':'ko';
 $('edge08').title=T('드래그로 폭 조절 · 두 번 눌러 기본 폭으로','Drag to resize · double-click to reset');$('edge08').setAttribute('aria-label',$('edge08').title);
 $('float07').title=T('여기를 끌어 이동 · 모서리로 크기 변경','Drag to move · resize at corner');
 $('float07').setAttribute('aria-label',$('float07').title);
 $('dock07').title=T('위치 전환 · 원위치','Swap side or dock');
 if(task&&step==='edit'&&$('accept'))$('accept').textContent=T('편집 후 재분석','Review edit')
}
function adjustRange07(r){
 const board=$('scope06'),duration=profile.duration;
 if(!r.initial)r.initial=[r.start,r.end];
 const bar=document.createElement('div');bar.id='range07';board.after(bar);
 bar.innerHTML=`<span>${T('듣는 위치','Listen at')}</span><input id="offset07" type="range" min="0" step=".05" aria-label="${T('듣는 구간 시작','Start')}" max="${Math.max(0,duration-(r.end-r.start))}" value="${r.start}"><input id="time07" aria-label="${T('시작 초','Start seconds')}" type="number" step=".05" min="0" value="${r.start.toFixed(2)}"><span>s</span>${button07('original07',T('추천 위치','Reset'))}`;
 const shift=start=>{
 stopOriginal();const len=r.end-r.start;r.start=clamp(start,0,duration-len);r.end=Math.min(duration,r.start+len);
 $('time07').value=r.start.toFixed(2);$('offset07').value=r.start;
 $('overview').outerHTML=wave06(r);board.querySelector('b').textContent=T('듣는 구간　','LISTEN　')+span06(r);
 };
 const slider=$('offset07');
 slider.oninput=()=>shift(+slider.value);
 $('time07').onchange=e=>shift(+e.target.value);$('original07').onclick=()=>shift(r.initial[0]);
 board.onclick=ev=>{const rect=$('overview').getBoundingClientRect();if(ev.clientY>=rect.top&&ev.clientY<=rect.bottom)shift((ev.clientX-rect.x)/rect.width*duration-(r.end-r.start)/2)};
 const update=()=>{const fixed=r.id==='ride'&&(r.start>r.focus+.001||r.end<r.stop-.001)||r.id==='fade'&&r.end<duration-.001;
 $('solve06').disabled=$('show06').disabled=fixed;
 $('listenFail').textContent=fixed?T('이 작업은 추천 구간을 포함해야 해요. 추천 위치로 돌아가세요.','Restore the recommended position for this edit.'):''};
 ['input','click','change'].forEach(type=>{bar.addEventListener(type,update);board.addEventListener(type,update)});update()
}
function prepareWidth08(){
 const grip=$('edge08');
 const maxWidth=()=>Math.floor(Math.min(innerWidth*.44,680));
 const update=()=>{
  if(onSmall()||panel.hidden||panel.classList.contains('free07'))return;
  grip.setAttribute('aria-valuemin',312);grip.setAttribute('aria-valuemax',maxWidth());
  grip.setAttribute('aria-valuenow',panel.offsetWidth);
  grip.setAttribute('aria-valuetext',panel.offsetWidth+' px');
  bound=null;locate(true);
 };
 const apply=v=>{
  if(v===null)panel.style.removeProperty('--width08');
  else panel.style.setProperty('--width08',clamp(Math.round(v),312,maxWidth())+'px')
 };
 new ResizeObserver(update).observe(panel);
 grip.onpointerdown=ev=>{
  if(ev.button!==0)return;
  ev.preventDefault();grip.setPointerCapture(ev.pointerId);grip.classList.add('active');
  const start=panel.offsetWidth,x=ev.clientX,side=panel.classList.contains('onLeft08')?1:-1;
  grip.onpointermove=p=>{if(grip.hasPointerCapture(p.pointerId))apply(start+side*(p.clientX-x))};
  grip.onlostpointercapture=()=>{grip.classList.remove('active');grip.onpointermove=null}
 };
 grip.ondblclick=()=>apply(null);
 grip.onkeydown=ev=>{
  if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(ev.key))return;
  const inc=(panel.classList.contains('onLeft08')?1:-1)*(ev.shiftKey?40:12);
  ev.preventDefault();ev.stopPropagation();
  apply(({ArrowLeft:panel.offsetWidth-inc,ArrowRight:panel.offsetWidth+inc,Home:312,End:maxWidth(),Enter:null})[ev.key])
 }
}
$('proWorkspace').append(panel);prepareDock07();
// The DAW keeps ownership of transport, history and all lesson state.
// Move the existing interactive panel, preserving all its listeners.
const splitWindow = $('separate09');
function dockClass09(close=true){
 const w=classWindow;
 if(!w)return;
 classWindow=null;
 $('proWorkspace').append(panel);
 splitWindow.title=T('별도 창으로 열기','Open in separate window');
 splitWindow.setAttribute('aria-label',splitWindow.title);
 if(close&&!w.closed)w.close();
 requestAnimationFrame(()=>{window.dispatchEvent(new Event('resize'));follow()});
}
function separateClass09(){
 if(classWindow){dockClass09();window.focus();return}
 let w;
 try { w=window.open('','_blank','popup=yes,width=458,height=780,resizable=yes,scrollbars=yes') }
 catch { w=null }
 if(!w||w.closed){
   float07(16,72,Math.min(innerWidth-32,458),Math.min(innerHeight-90,740));
   splitWindow.title=T('팝업이 차단돼 화면 안에 열었어요.','Popup blocked. Floating here instead.');
   splitWindow.setAttribute('aria-label',splitWindow.title);
   splitWindow.focus();
   return
 }
 classWindow=w;
 const d=w.document;
 d.title='STUDIO CLASS  /  MASTER STUDIO DAW';d.documentElement.lang=en?'en':'ko';
 d.body.className='lesson-popout';
 const link=d.createElement('link'); link.rel='stylesheet';
 link.href=document.querySelector('link[href*="studio-class.css"]').href;
 link.onerror=()=>{if(classWindow===w)dockClass09()};
 const base=d.createElement('base'); base.href=link.href; d.head.append(base);
 try {
   const css=d.createElement('style');
   const sheet=[...document.styleSheets].find(s=>s.href===link.href);
   css.textContent=[...sheet.cssRules].filter(r=>r.type!==CSSRule.FONT_FACE_RULE).map(r=>r.cssText).join('\n');
   d.head.append(css);
   fetch(new URL('../../assets/lesson.woff2', link.href)).then(r=>r.arrayBuffer()).then(data=>{
    if(classWindow!==w||w.closed)return;
    const face=new w.FontFace('MSlesson',data,{weight:'100 1000'});
    d.fonts.add(face);
    return face.load();
   }).catch(()=>{});
 } catch { d.head.append(link) }
 d.body.append(panel);
 splitWindow.title=T('DAW에 다시 붙이기','Dock in DAW');
 splitWindow.setAttribute('aria-label',splitWindow.title);
 w.addEventListener('pagehide',()=>{if(classWindow===w)dockClass09(false)},{once:true});
 window.dispatchEvent(new Event('resize'));
 requestAnimationFrame(follow);
}
splitWindow.onclick=separateClass09;
window.addEventListener('pagehide',()=>dockClass09());
function guide09(act){
 if($('reveal'))$('reveal').remove();
 const where=document.createElement('button');
 where.id='reveal09';where.type='button';
 const label=T('조작 위치 다시 찾기','Show control in DAW');
 where.textContent=label;
 where.onclick=()=>{
   stopTest();showStation();
   if(panel.classList.contains('free07')&&!classWindow)$('dock07').click();
   window.focus();
   requestAnimationFrame(()=>{
     follow();
     const rows=plans(),r=rows[Math.min(exercise,rows.length-1)];
     const node=r&&q(r.key);
     if(!node)return;
     node.scrollIntoView({block:'nearest',inline:'center'});
     (node.closest('[role="slider"]')||node).focus({preventScroll:true});
     locate(true);
   });
 };
 act.prepend(where);
}

function hide(){
 dockClass09();
 detachControls();clearInterval(lessonTimer);document.body.removeAttribute('data-practice');
 $('checknote')?.remove();$('bounceModal').classList.remove('audited');
 dialog.close();panel.hidden=true;box.hidden=true;document.body.classList.remove('tutor');$('resume').hidden=!route;
 stopOriginal();if(typeof stopTest==='function')stopTest()
}
function show(){
 dialog.close();panel.hidden=false;document.body.classList.add('tutor');$('resume').hidden=true;
 watchLesson();QA.setMode('guide');if(innerWidth<=1080)QA.toggleBottom(false);
}
function menu(){
 dockClass09();
 en=ui.lang==='en';
 all('.locale').forEach(b=>b.textContent=en?'KO':'EN');
 if(task)personalView=true;if(engineReady()){stopTest();stop()}catalogue();dialog.showModal();dialog.scrollTop=0}
function engineReady(){return Boolean(e.tracks.length&&route)}
all('.shut').forEach(b=>b.onclick=hide);
$('minify').onclick=hide;
$('courses').onclick=hub;
dialog.oncancel=ev=>{ev.preventDefault();hide()};
$('resume').onclick=()=>{if(!route)menu();else{show();showStation();paint()}};
all('.locale').forEach(b=>b.onclick=()=>{en=!en;if((ui.lang==='en')!==en)$('btnLang').click();all('.locale').forEach(x=>x.textContent=en?'KO':'EN');catalogue();if(!panel.hidden)paint()});
async function launchVocal(solo){
 if(ui.importing||e.recording||window.MS_RECORDER?.isRecording())return;
 try{
   const {openVocal}=await import('./class-11.mjs?v=18');
   await openVocal({qa:QA,solo,hub,onCourse:enterCourse});
 }catch{QA.showToast(T('보컬 믹스를 열지 못했어요.','Could not open Vocal Mix.'))}
}
function enterCourse(id,selectedLevel){
 if(['mix14','mix15','mix16','mix17','mix18','ear','ear-comp','ear-solo'].includes(id)){
   if(ui.importing||e.recording||window.MS_RECORDER?.isRecording())return;
   return import('./class-13.mjs?v=18').then(({openEar})=>openEar({qa:QA,hub,course:id}))
     .catch(()=>QA.showToast(T('청취 실습을 열지 못했어요.','Could not open By Ear.')));
 }
 if(id.startsWith('coach')){
   if(ui.importing||e.recording||window.MS_RECORDER?.isRecording())return;
   return import('./class-12.mjs?v=18').then(({openCoach})=>openCoach({qa:QA,hub,course:id}))
     .catch(()=>QA.showToast(T('믹스 코치를 열지 못했어요.','Could not open Mix Coach.')));
 }
 if(id==='vocal'||id==='vocal-solo')return launchVocal(id==='vocal-solo');
 level=selectedLevel;panel.dataset.level=level;
 personalView=id==='personal';
 menu();
 if(Object.hasOwn(library,id))start(id);
}
async function hub(page){
 if(scanBusy||ui.importing||e.recording||showing)return;
 const entry=$('btnStudioClass'),course=entry.dataset.nextLesson;
 delete entry.dataset.nextLesson;
 if(!panel.hidden)hide();
 stopOriginal();stopTest();stop();
 if(course){
   const url=new URL(location.href);
   if(url.searchParams.get('course')===course){
     const student=url.searchParams.get('student');
     if(student)journal.select(student);
     url.searchParams.delete('student');url.searchParams.delete('course');
     history.replaceState(history.state,'',url);
   }
   enterCourse(course,Number(entry.dataset.level)||0);return
 }
 try{
  await openClass({lang:ui.lang,showHistory:page==='history',hasTrack:()=>!!tracks().length,
   onDaw:enterCourse,
   async begin(file,lesson){
    if(file&&tracks().length===0){
     await $('audioFileInput').onchange({target:{files:[file],value:''}});
    }
    if(!tracks().length)throw Error('No audio');
    const {repair}=await import('./metal-03.mjs?v=18');
    await repair({},lesson);
   }
  });
 }catch{QA.showToast(T('수업을 열지 못했어요.','Could not open class.'))}
}
document.addEventListener('studio-class-open',hub);
 $('resume').addEventListener('click',ev=>{
  if(route&&(lessonTracks.length!==tracks().length||lessonTracks.some((t,i)=>t!==tracks()[i]||!t.clips.length))){
   ev.stopImmediatePropagation();route='';task=null;profile=null;menu()
  }
 },true);
 for(const el of [dialog,studio,$('demoStage'),panel])el.addEventListener('keydown',ev=>ev.stopPropagation());
 hub();
})();
