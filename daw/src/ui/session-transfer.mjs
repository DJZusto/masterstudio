// Loaded only when a completed project check is opened.
const style = `
*{box-sizing:border-box}:host{display:block;white-space:normal;margin:0;color:#191917;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;letter-spacing:-.035em}
article{width:100%;display:grid;grid-template-columns:40% 60%;background:#f6f5ef;box-shadow:0 28px 90px #0009}
aside{position:relative;display:flex;flex-direction:column;justify-content:space-between;min-height:590px;background:#131312;color:white;padding:32px;isolation:isolate;overflow:hidden}
aside:before,aside:after{content:'';z-index:-1;position:absolute;inset:0}aside:before{background:url("../intro/studio/faders.jpg") center/cover;filter:grayscale(1) contrast(1.08)}aside:after{background:linear-gradient(155deg,#000a,transparent 34%),linear-gradient(0deg,#050604df,transparent 66%)}
aside img{width:91px}aside h2{font:750 77px/.9 "Helvetica Neue",Arial,sans-serif;letter-spacing:-.082em;margin:0 0 27px -4px}em{color:#ff591b;font-style:normal}
small,nav,.mono{font:600 11px/1.4 "SFMono-Regular",Menlo,monospace;letter-spacing:.075em}
aside small{display:flex;justify-content:space-between;padding-top:16px;border-top:1px solid #ffffff96}
section{padding:30px 42px 32px}
button{color:inherit;border:0;background:transparent;font:inherit;font-weight:650;letter-spacing:inherit;cursor:pointer;padding:0}button:focus-visible{outline:3px solid #217bc7;outline-offset:2px}
nav{display:flex;align-items:center;gap:11px;border-bottom:1px solid #bcbcb4;padding-bottom:19px}
nav:before{content:'';width:8px;height:8px;border-radius:50%;background:#fa5516}nav button{font:400 29px/24px Arial;width:36px;height:36px;margin:-3px -8px -3px auto}
h1{font-size:39px;line-height:1.14;letter-spacing:-.062em;font-weight:800;margin:29px 0 13px;word-break:keep-all}
p{margin:0;color:#52534e;line-height:1.6;word-break:keep-all}
header,footer,.line,.action{display:flex;align-items:center;justify-content:space-between}
.summary{margin:25px 0 20px}header{margin-bottom:9px}.tag{display:flex;align-items:center;gap:6px;font-weight:670;font-size:13px}.tag:before{content:'';display:inline-block;width:10px;height:5px;border:solid #346246;border-width:0 0 2px 2px;transform:rotate(-45deg) translateY(-2px)}
.tracks{background:#191b1c;padding:18px 18px 15px;box-shadow:inset 0 1px 3px #0005;color:#edeee9}
.tracks small{display:flex;justify-content:space-between;font-size:10px;color:#d0d1ca}
.line{height:30px;border-bottom:1px solid #ffffff20;font-size:13px;gap:6px}.line:first-of-type{margin-top:10px;border-top:1px solid #ffffff20}.line svg{width:70%;height:25px;display:block}.line b{color:#ddd;font:540 11px Menlo,monospace;letter-spacing:0}.line span{width:60px}.line i{width:3px;height:12px;background:var(--ink)}
.note{display:block;word-break:keep-all;font-size:13px;margin-top:10px;color:#5a5a54}
.action{background:#ff611f;color:#12120f;width:100%;height:54px;font-size:17px;padding:0 19px;font-weight:760;transition:background .15s}
.action:hover{background:#ff773d}.action svg{height:19px;width:23px}
footer button{font-size:14px;min-height:44px}footer{margin-top:5px}footer button:hover{text-decoration:underline}
[hidden]{display:none!important}.detail{margin:27px 0 25px;border-top:1px solid #bcbcb4}
.row{display:grid;grid-template-columns:35px 1fr;gap:10px;border-bottom:1px solid #cccac2;padding:16px 0}
.row p{font-size:14px;margin-top:4px}.row small{margin-top:4px;color:#686963}.row b{font-size:17px}

@media(max-width:840px){article{grid-template-columns:34% 66%}aside{padding:24px}aside h2{font-size:6vw}section{padding:25px 30px}h1{font-size:34px}aside small{font-size:9px}}
@media(max-width:680px){article{display:block}aside{min-height:0;height:120px;padding:20px;flex-direction:row;align-items:center}aside:before{background-position:52% 56%}aside:after{background:linear-gradient(90deg,#0009,transparent 53%,#0006)}aside img{width:74px}aside h2{margin:0;font-size:40px}aside small{display:none}section{padding:18px 20px 12px}nav{padding-bottom:10px;font-size:10px}nav button{width:44px;height:44px;margin:-6px -10px -6px auto}h1{font-size:clamp(24px,7.6vw,32px);margin:21px 0 10px}p{font-size:14px}.summary{margin:18px 0}.tracks{padding:14px 12px}.tracks small{font-size:9px}.line svg{width:62%}.line span{width:44px}.line{font-size:12px}.tag{font-size:12px}footer button{font-size:13px}.note{font-size:12px}.action{height:50px;font-size:16px}.row{grid-template-columns:25px 1fr}.row b{font-size:16px}.row p{font-size:13px}}
section,.summary,.tracks,header,header strong{min-width:0}
header strong,.line span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
header{gap:10px}.tag{flex:none}
.tracks small{flex-wrap:wrap;gap:4px}
.list{max-height:155px;overflow-y:auto;overscroll-behavior:contain;scrollbar-color:#878782 #191b1c;scrollbar-width:thin}
.list:focus-visible{outline:2px solid #ff8247;outline-offset:2px}
.line{justify-content:flex-start;gap:10px}
.line span{width:24%;flex:none}
.line svg{flex:1;min-width:0}.line b{width:36px;text-align:right}
nav button{width:44px;height:44px;margin:-7px -9px -7px auto}
@media(max-width:680px){.tracks small{font-size:9px}.line{gap:6px}.line span{width:28%}.line b{font-size:10px}.list{max-height:126px}}
@media(max-height:560px){aside{min-height:0}section{padding-block:16px}h1{margin-block:16px 10px}aside h2{font-size:40px}}
`;

// A compact source overview, aligned to each clip's timeline position.
// Reuse the DAW peak pyramid and bound work even when the cache is still building.
export function waveform(track,engine,ui){
  const bins=new Float32Array(155);
  const source=track.frozen&&track.frozenBuffers||track.buffers;
  const [left,right=left]=source;
  const cache=ui.waveMipmaps.get(track.id);
  const ready=cache&&cache.srcRef===left&&cache.srcRefR===right;
  const rate=engine.sampleRate;
  const seconds=engine.duration/bins.length;
  if(!(seconds>0))return '';
  for(const clip of track.clips){
    const start=clip.start,end=start+clip.duration;
    const speed=clip.timeStretch||1;
    const frames=rate*seconds*speed;
    const level=frames>=16384?'l3':frames>=4096?'l2':frames>=1024?'l1':'l0';
    const L=ready&&cache.L[level],R=ready&&cache.R[level];
    const block=L?L.block:1;
    for(let x=Math.max(0,Math.floor(start/seconds));x<bins.length&&x*seconds<end;x++){
      const a=Math.max(0,x*seconds-start),b=Math.min(clip.duration,(x+1)*seconds-start);
      const from=clip.offset+(clip.reversed?clip.duration-b:a)*speed;
      const to=clip.offset+(clip.reversed?clip.duration-a:b)*speed;
      const last=Math.min(Math.ceil(left.length/block),Math.ceil(to*rate/block));
      const first=Math.max(0,Math.floor(from*rate/block));
      const step=Math.max(1,Math.ceil((last-first)/48));
      for(let k=first;k<last;k+=step){
        bins[x]=L?Math.max(bins[x],Math.abs(L.min[k]),Math.abs(L.max[k]),Math.abs(R.min[k]),Math.abs(R.max[k])):
          Math.max(bins[x],Math.abs(left[k]),Math.abs(right[k]));
      }
    }
  }
  const peak=Math.max(.000001,...bins);
  let path='';
  bins.forEach((v,i)=>{
    const a=Math.round(Math.sqrt(v/peak)*10);
    if(a)path+='M'+(2*i+1)+' '+(12-a)+'v'+2*a;
  });
  return path;
}

export function openReview({engine,ui,tr,amount,projectTitle,signal}){
  const modal=document.createElement('dialog');
  modal.id='studioSession';
  modal.setAttribute('aria-label',tr('PRO 프로젝트 점검 결과','PRO project review'));
  const container=document.createElement('div');
  const root=container.attachShadow({mode:'open'});
  const shell=document.createElement('style');
  shell.textContent=`
    #studioSession{box-sizing:border-box;width:min(950px,100% - 24px);max-width:none;max-height:calc(100dvh - 24px);
      margin:auto;border:0;padding:0;overscroll-behavior:contain;background:#f6f5ef;box-shadow:0 28px 90px #0009;color-scheme:light}
    #studioSession::backdrop{background:#08090990;backdrop-filter:blur(5px)}
    @media(max-width:680px){#studioSession{max-width:462px}}
    body:has(#studioSession[open]) #bounceModal{visibility:hidden}
  `;
  modal.append(shell,container);
  const q=s=>root.querySelector(s);
  const midi=t=>!!t.synthMeta?.webScore;
  const transferable=engine.tracks.some(midi);
  const steps=[
    [tr('웹에서 프로젝트 저장','Save the web project'),tr('PRO 라이선스를 확인한 뒤 음원과 편집 정보를 함께 저장해요.','After the PRO license check, save the audio and edits together.')],
    [tr('작업할 컴퓨터로 파일 옮기기','Move the file to your computer'),tr('모바일에서 저장했다면 다운로드한 파일을 PRO가 설치된 컴퓨터로 보내세요.','If you saved on mobile, transfer the downloaded file to the computer running PRO.')],
    [tr('MASTER STUDIO PRO에서 열기','Open in MASTER STUDIO PRO'),tr('프로젝트 열기에서 저장한 파일을 선택하세요. 사용 중인 버전에 따라 지원 음색이 달라요.','Choose Open Project and select the saved file. Available sounds depend on your version.')]
  ];
  const edit=tr('웹에서 계속 편집','Keep editing here');
  const total=engine.tracks.length;
  const clips=engine.tracks.reduce((sum,t)=>sum+t.clips.length,0);
  const pad=n=>String(n).padStart(2,'0');
  const duration=Math.floor(engine.duration);
  const time=pad(Math.floor(duration/60))+':'+pad(duration%60);
  // Only fixed copy is templated. File and track names are assigned as text.
  root.innerHTML=`<style>${style}</style>
    <article>
      <aside><img src="../intro/v8/logo.svg" alt="Master Studio">
        <div><h2>Studio<br>Session<em>.</em></h2><small>MASTER STUDIO <span>BY ZUSTO</span></small></div>
      </aside>
      <section>
        <nav>MASTER STUDIO PRO<button type="button" aria-label="${tr('닫기','Close')}" data-action="close">×</button></nav>
        <div id="check">
          <h1 tabindex="-1">${tr('지금 만든 트랙을<br>PRO에서 이어가세요.','Take your tracks<br>into PRO.')}</h1>
          <p>${tr('원본 음원과 편집 설정을 한 파일에 담아요.','Keep your source audio and edits in one file.')}<br>
          ${transferable?tr('MIDI로 표시된 트랙은 노트와 음색을 다시 편집할 수 있어요.','Revisit notes and sounds on tracks marked MIDI.'):
            tr('트랙별 클립 위치와 믹스 설정을 보존해요.','Retain clip positions and mix settings for each track.')}</p>
          <div class="summary">
            <header><strong></strong><span class="tag">${tr('저장 전 점검 완료','Check complete')}</span></header>
            <div class="tracks">
              <small><span>${pad(total)} TRACK${total===1?'':'S'}　/　${pad(clips)} CLIP${clips===1?'':'S'}</span><span>${engine.sampleRate/1000} kHz　·　${time}</span></small>
              <div class="list" role="list" aria-label="${tr('프로젝트 트랙','Project tracks')}"></div>
            </div>
            <span class="note">${tr('예상 ','Est. ')}${amount}　·　${tr('저장하려면 PRO 라이선스가 필요해요.','Saving requires a PRO license.')}</span>
          </div>
          <button class="action" data-action="next">${tr('PRO로 옮기는 방법','How to move to PRO')}<svg viewBox="0 0 24 20" aria-hidden="true"><path d="M1 10H22 M13 1L22 10L13 19" stroke="currentColor" stroke-width="2" fill="none"/></svg></button>
          <footer><button data-action="edit">${edit}</button><button data-action="wav">${tr('WAV로 내보내기 ↗','Export WAV ↗')}</button></footer>
        </div>
        <div id="guide" hidden>
          <h1 tabindex="-1">${tr('프로젝트 파일 하나로<br>이어서 작업하세요.','One project file.<br>Pick up in PRO.')}</h1>
          <div class="detail">${steps.map(([title,desc],i)=>'<div class="row"><small>0'+(i+1)+'</small><div><b>'+title+'</b><p>'+desc+'</p></div></div>').join('')}</div>
          <button class="action" data-action="save">${tr('PRO 라이선스 확인 후 저장','Check PRO license and save')}<svg viewBox="0 0 24 20" aria-hidden="true"><path d="M3 18H21 M12 0V14 M5 7L12 14L19 7" stroke="currentColor" stroke-width="2" fill="none"/></svg></button>
          <footer><button data-action="back">${tr('점검 결과로 돌아가기','Back to results')}</button><button data-action="edit">${edit}</button></footer>
        </div>
      </section>
    </article>`;
  q('header strong').textContent=projectTitle||tr('현재 프로젝트','Current project');
  const list=q('.list');
  if(total>3)list.tabIndex=0;
  engine.tracks.forEach((track,i)=>{
    const row=document.createElement('div');
    row.className='line';
    row.setAttribute('role','listitem');
    row.style.setProperty('--ink',['#ff7436','#f9b679','#d5d3cb'][i%3]);
    row.innerHTML='<i></i><span></span><svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 310 24"><path stroke="var(--ink)" stroke-width="1.5" fill="none"/></svg><b></b>';
    row.querySelector('span').textContent=row.title=track.name;
    row.querySelector('b').textContent=midi(track)?'MIDI':'AUDIO';
    row.querySelector('path').setAttribute('d',waveform(track,engine,ui));
    list.append(row);
  });
  return new Promise(resolve=>{
    const abort=()=>modal.close('close');
    modal.addEventListener('close',()=>{
      signal.removeEventListener('abort',abort);
      modal.remove();
      resolve(modal.returnValue);
    },{once:true});
    modal.addEventListener('keydown',e=>e.stopPropagation());
    root.addEventListener('click',e=>{
      const action=e.target.closest('button')?.dataset.action;
      if(!action)return;
      if(action==='next'||action==='back'){
        const guide=action==='next';
        q('#check').hidden=guide;
        q('#guide').hidden=!guide;
        modal.scrollTop=0;
        q(guide?'#guide h1':'#check h1').focus({preventScroll:true});
      }else modal.close(action);
    });
    signal.addEventListener('abort',abort,{once:true});
    document.body.append(modal);
    modal.showModal();
  });
}

