// Both consoles audition the same sample windows. Preview gain is never printed.
const time = seconds => {
  const n=Math.round(seconds*100),pad=x=>String(x).padStart(2,'0');
  return `${pad(Math.floor(n/6000))}:${pad(Math.floor(n/100)%60)}.${pad(n%100)}`;
};
const percent = x => Math.min(100,Math.max(0,Math.round(x)));

export async function openMetal({channels,sr,label,lang,offset=0,initial={},apply,send,lesson}){
  if(document.getElementById('metal03'))return;
  const t=(ko,en)=>lang==='en'?en:ko;
  const host=document.createElement('div');
  host.id='metal03';
  const root=host.attachShadow({mode:'open'});
  const $=id=>root.getElementById(id), all=q=>[...root.querySelectorAll(q)];
  const title=t('금속성 정밀 복원','Metallic repair');
  const protect={breath:true,harmonics:true,drums:true,...initial.protect};
  const length=channels[0].length;
  let amount=percent(initial.amount??50),regions=[],pick=0,mode=1,match=true,loop=true,busy=false;
  let worker,ctx,source,clock,animation,detached=false;
  let openProject=false,playId=0,coach=null,analysis='pending',onEnd=null;
  const listen=()=>`<button class="key play" aria-label="${t('구간 재생','Play region')}">▶</button>
    ${[t('A　원본','A　Original'),t('B　복원','B　Repair'),t('Δ　차이만','Δ　Difference')].map((s,i)=>`<button class="key" data-monitor="${i}">${s}</button>`).join('')}`;
  const track=(id,color,caption)=>`<div class="track ${id==='original'?'picked':''}" style="--track:${color}"><div><time>${caption}</time><strong id="${id}Name"></strong></div><canvas id="${id}"></canvas></div>`;
  root.innerHTML=`<link rel="stylesheet" href="${new URL('./metal-03.css?v=10',import.meta.url)}">
   <dialog aria-label="${title}" data-mode="lab">
    <nav><img src="${new URL('../../intro/v8/logo.svg',import.meta.url)}" alt="Master Studio">
    <div class="line"><button id="labTab">01　${t('정밀 복원','Repair')}</button><button id="dawTab">02　${t('테이크 비교','Takes')}</button></div>
    <button id="learn10" style="color:#171715;border-bottom:3px solid #ff5c19;font:800 12px monospace">STUDIO CLASS</button>
    <button id="exit" aria-label="${t('닫기','Close')}">×</button></nav>
    <main><div id="lab">
    <header><h1>${title}<span>.</span></h1><p>${t('표시된 구간을 듣고, 남기고 싶은 소리를 확인하세요.','Listen to the marked passages before applying a change.')}</p></header>
    <div class="rack"><div class="plate line"><i></i><b>RL-05</b><small>MK II　/　PRECISION RESTORATION</small><div class="grow"></div><small>LOCAL AUDIO　·　${sr/1000} kHz</small><i></i></div>
    <div class="bay"><div id="head"><div class="screen">
    <div class="line top"><span id="filename"></span><small>${channels.length===1?'MONO':'ST'}</small><time id="current"></time></div>
    <div class="wave"><canvas id="source"></canvas></div>
    <div class="listen" id="monitor">${listen()}<span class="grow"></span><button class="key" id="match"></button><button class="key" id="loop"></button></div></div>
    <div class="list"><div class="line"><h2>${t('확인할 구간','Regions')} <em id="count"></em></h2><div class="grow"></div><span class="sub" id="note" role="status"></span></div><div id="rows"></div></div></div>
    <aside><div class="line"><h2>${t('제거 강도','Reduction')}</h2><div class="grow"></div><small>AM　/　01</small></div>
    <div class="ctrl"><div class="dial" id="dial"><div class="ring"></div><div class="knob"></div></div><div><small>AMOUNT</small><br><output id="amt" for="power"></output></div></div>
    <input id="power" type="range" aria-label="${t('제거 강도','Amount')}">
    <section><div class="line"><h2>${t('원음 보호','Extra protection')}</h2><div class="grow"></div><div class="flag" style="color:var(--m)">SAFE</div></div>
    ${[['breath',t('보컬 숨결','Breath')],['harmonics',t('악기 배음','Harmonics')],['drums',t('드럼 타격감','Transients')]].map(([key,name])=>`<label class="meter">${name}<button class="switch" role="switch" aria-label="${name}" data-protect="${key}"></button></label>`).join('')}</section>
    <section><p id="hint"></p></section>
    <button class="commit ${send?'':'hot'}" id="choose">${t('복원 테이크 비교','Compare takes')}<span>→</span></button>
    ${send?`<button class="commit hot" id="send">${t('DAW에서 이어서 편집','Continue in DAW')}<span>↗</span></button>`:''}
    </aside></div></div></div>
    <div id="daw"><header><h1>${t('클립에서 바로 복원','Repair a clip')}<span>.</span></h1><p>${t('원본을 유지하고 선택한 구간만 비교해요.','Compare a region with the original intact.')}</p></header>
    <div class="rack"><div class="plate line"><i></i><b>${send?'RL-05':'MASTER STUDIO DAW'}</b><span class="grow"></span><small>${sr/1000} kHz</small><i></i></div>
    <div class="tracks" style="margin-top:9px"><canvas id="ruler"></canvas>
    ${track('original','#ee895c','01 / ORIGINAL')}${track('repair','#91d5bf','02 / TAKE B')}</div>
    <div class="list"><div class="line"><h2>${t('오디오 닥터　/　금속성 복원','Audio Doctor　/　Metallic repair')}</h2><div class="grow"></div><small>LOCAL　/　03</small></div>
    <div class="card"><div class="line"><div class="flag">TAKE B</div><strong id="region"></strong><span class="grow"></span><button class="key paper" id="back">${t('복원실에서 세부 조정','Fine-tune in Repair')} ↗</button></div>
    <div class="wave" style="height:97px;margin:16px 0"><canvas id="zoom"></canvas></div>
    <div class="listen" id="audition" style="padding:12px 0 0">${listen()}<div class="grow"></div><span id="msg">${t('원본 보존','Original kept')}</span>
    <button id="apply" class="key hot">${send?t('복원실 B에 적용','Apply to B'):t('복원 테이크 선택','Use repaired take')} →</button></div></div></div></div></div>
    <footer><span id="status" role="status"></span><span class="mono">MASTER STUDIO　/　BY ZUSTO</span></footer>
    </main></dialog>`;
  const dlg=root.querySelector('dialog'),sheet=root.querySelector('link');
  const loaded=new Promise((resolve,reject)=>{sheet.onload=resolve;sheet.onerror=reject});
  document.body.append(host);
  try{await loaded}catch(e){host.remove();throw e}
  $('filename').textContent=$('originalName').textContent=label;
  $('repairName').textContent=t('복원 테이크','Repaired take');
  const reg=()=>regions[pick];
  const stamp=s=>time(offset+s/sr);
  function buttons(){
    all('[data-monitor]').forEach(b=>{
      const active=Number(b.dataset.monitor)===mode;
      b.classList.toggle('active',active); b.setAttribute('aria-pressed',String(active));
    });
    all('[data-protect]').forEach(b=>{
      const active=protect[b.dataset.protect];b.classList.toggle('active',active);b.setAttribute('aria-checked',String(active));
    });
    for(const [id,name,on] of [['match',t('음량 맞춤','Match'),match],['loop',t('구간 반복','Loop'),loop]]){
      $(id).classList.toggle('active',on);$(id).setAttribute('aria-pressed',String(on));$(id).textContent=name+(on?'　ON':'　OFF');
    }
    for(const b of all('.play')){b.textContent=source?'Ⅱ':'▶';b.setAttribute('aria-label',source?t('정지','Stop'):t('구간 재생','Play region'))}
    for(const b of all('#apply,#send,#choose,#dawTab,.listen button'))b.disabled=busy||!reg()||(!amount&&['send','apply'].includes(b.id));
    for(const b of all('.switch,#power,#back,#labTab,#exit,#learn10'))b.disabled=busy;
  }
  function setView(takes){
    if(!takes)openProject=false;
    dlg.dataset.mode=takes?'daw':'lab';
    $('labTab').classList.toggle('active',!takes);
    $('dawTab').classList.toggle('active',takes);
    (takes?$('dawTab'):$('labTab')).focus({preventScroll:true});
    dlg.scrollTop=0;draw();
  }
  // Cache the waveform layer. The playhead moves without rescanning PCM.
  const cursor=document.createElement('div');
  cursor.style.cssText='position:absolute;top:0;bottom:0;width:1px;background:#fff;pointer-events:none';
  function draw(){
    const r=reg(),takes=dlg.dataset.mode==='daw';
    $(takes?'zoom':'source').parentNode.append(cursor);
    for(const id of takes?['original','repair','ruler','zoom']:['source']){
      const canvas=$(id),ratio=Math.min(2,window.devicePixelRatio||1);
      const w=canvas.width=Math.round(canvas.clientWidth*ratio),h=canvas.height=Math.round(canvas.clientHeight*ratio);
      if(!w||!h)continue;
      const g=canvas.getContext('2d'),zoom=id==='zoom'&&r;
      const start=zoom?r.start:0,end=zoom?r.end:length,scale=w/(end-start);
      if(id==='ruler'){
        g.font=`${11*ratio}px monospace`;g.fillStyle='#eedfc9';
        const n=Math.max(1,Math.floor(w/(94*ratio)));
        for(let i=0;i<n;i++)g.fillText(stamp(length*i/n),w*i/n+6,h*.68);
        continue;
      }
      if(!zoom)for(const q of regions){
        g.fillStyle=q===r?'#f76a2f47':'#f76a2f20';g.fillRect(q.start*scale,0,(q.end-q.start)*scale,h);
      }
      const wet=id==='repair'||(zoom&&mode!==0);
      const c=channels[0],a=amount/100;
      g.fillStyle=id==='original'?'#ebae8b':'#8cdac9';
      for(let x=0;x<w;x++){
        let lo=0,hi=0;
        const last=Math.min(end,start+Math.ceil((x+1)/scale));
        for(let i=start+Math.floor(x/scale);i<last;i++){
          let v=c[i];
          if(wet&&r&&i>=r.start&&i<r.end){
            const d=(r.wet[0][i-r.start]-v)*a;
            v=zoom&&mode===2?-d:v+d;
          }
          lo=Math.min(lo,v);hi=Math.max(hi,v);
        }
        g.fillRect(x,(1-hi)*h/2,1,Math.max(1,(hi-lo)*h/2));
      }
      if(id==='source')regions.forEach((q,i)=>{
        const x=q.start*scale;
        g.fillStyle=q===r?'#ff712e':'#ebad81';g.fillRect(x,0,ratio,h);
        g.font=`bold ${12*ratio}px monospace`;g.fillText(String(i+1).padStart(2,'0'),x+3,16*ratio);
      });
    }
    if(!source)position(0);
  }
  function position(k){
    const r=reg(),frame=(r?.start||0)+k;
    cursor.hidden=!r;
    if(r)cursor.style.left=100*(dlg.dataset.mode==='daw'?k/(r.end-r.start):frame/length)+'%';
    $('current').textContent=stamp(frame);
  }
  function stop(){
    playId++;onEnd=null;
    cancelAnimationFrame(animation);
    const nodes=source;source=null;
    if(nodes)for(const {node,gain} of nodes){
      node.onended=null;node.stop();node.disconnect();gain.disconnect();
    }
    position(0);buttons();
  }
  function gains(instant=false){
    if(!source)return;
    const r=reg(),a=amount/100;
    // RMS of x+a*(y-x) from dot products. Delta is always the unmatched difference.
    const m=match?Math.min(1.2,Math.sqrt(r.dry/Math.max(1e-16,r.dry+2*a*r.cross+a*a*r.diff))):1;
    const weights=mode===0?[1,0]:mode===1?[(1-a)*m,a*m]:[a,-a];
    source.forEach(({gain},i)=>{
      if(instant)gain.gain.value=weights[i];
      else gain.gain.setTargetAtTime(weights[i],ctx.currentTime,0.006);
    });
  }
  async function play(){
    const ticket=++playId;
    if(source){stop();return}
    const r=reg();
    if(!r||busy)return;
    try{
      ctx ||= new AudioContext();
      await ctx.resume();
      if(ticket!==playId||source||reg()!==r||detached||busy)return;
      const n=r.end-r.start;
      source=[channels,r.wet].map((xs,i)=>{
        const b=ctx.createBuffer(xs.length,n,sr);
        xs.forEach((x,ch)=>b.copyToChannel(i?x:x.subarray(r.start,r.end),ch));
        const node=ctx.createBufferSource(),gain=ctx.createGain();
        node.buffer=b;node.loop=loop;node.connect(gain).connect(ctx.destination);
        return {node,gain};
      });
      gains(true);
      clock=ctx.currentTime+.012;
      source[0].node.onended=()=>{const completed=onEnd;stop();completed?.()};
      source.forEach(({node})=>node.start(clock));
      buttons();
      function tick(){
        if(!source)return;
        position(Math.round(Math.max(0,ctx.currentTime-clock)*sr)%n);
        animation=requestAnimationFrame(tick);
      }
      tick();
    }catch{stop();notice(t('구간을 재생할 수 없어요.','Could not start playback.'))}
  }
  function notice(s){
    $('status').textContent=s;
    $('hint').textContent=s;
    $('msg').textContent=s;
  }
  function select(i){
    stop();pick=i;
    if(reg())$('note').textContent=t('선택한 구간만 복원해요.','Selected region only.');
    all('.row').forEach((row,j)=>{
      row.classList.toggle('active',j===pick);
      row.setAttribute('aria-pressed',String(j===pick));
    });
    const r=reg();
    $('region').textContent=r?stamp(r.start)+' – '+stamp(r.end):'';
    buttons();draw();
  }
  function scan(target=initial){
    stop();worker?.terminate();analysis='pending';
    regions=[];$('rows').replaceChildren();$('count').textContent='…';
    const wait=t('금속성 떨림을 분석하고 있어요.','Checking for metallic modulation…');
    $('note').textContent=wait;notice(wait);buttons();draw();
    const task=worker=new Worker(new URL('../workers/metal-03.mjs?v=03',import.meta.url),{type:'module'});
    task.onerror=()=>{
      if(worker!==task)return;
      task.terminate();$('count').textContent='—';analysis='error';coach?.ready();
      $('note').textContent='';notice(t('분석하지 못했어요. 창을 닫고 다시 시도해 주세요.','Analysis failed. Close and retry.'));
    };
    task.onmessage=({data})=>{
      if(worker!==task||detached)return;
      task.terminate();regions=data.regions;
      $('count').textContent=String(regions.length).padStart(2,'0');
      const msg=regions.length?t('선택한 구간만 복원해요.','Selected region only.'):
        data.reason==='insufficient'?t('분석에 필요한 길이나 샘플레이트가 부족해요.','Too short or sample rate too low.'):
        ['peak','preserve'].includes(data.reason)?t('원음 보호를 위해 보정을 취소했어요.','Safety check kept the original.'):
        t('뚜렷한 금속성 떨림이 없어 원본을 유지해요.','No clear metallic modulation. Original kept.');
      $('note').textContent=msg;
      $('hint').textContent=regions.length?t('차이만 듣기에서 목소리가 선명하면 강도를 낮춰요. 보호 스위치는 추가 보호 범위를 조절해요.','If you hear a clear voice in Difference, lower the amount. Switches add extra protection.'):msg;
      $('msg').textContent=t('원본 보존','Original kept');$('status').textContent='';
      // Decoding into a different project rate may change window boundaries.
      // Never silently replace a missing selection with an unrelated passage.
      const constrained=Number.isFinite(target.at)&&Number.isFinite(target.until);
      let closest=constrained?-1:0,score=0;
      regions.forEach((q,i)=>{
        if(constrained){
          const overlap=Math.min(q.end/sr,target.until)-Math.max(q.start/sr,target.at);
          const fraction=overlap/Math.max((q.end-q.start)/sr,target.until-target.at);
          if(fraction>=.5&&fraction>score){score=fraction;closest=i}
        }
        const row=document.createElement('button');
        row.className='row';
        row.innerHTML=`<small>${String(i+1).padStart(2,'0')}</small><time>${stamp(q.start)} – ${stamp(q.end)}</time><strong>${(q.hz/1000).toFixed(1)} kHz</strong><span class="sub">${t('금속성 떨림','Metallic modulation')}</span><span>→</span>`;
        row.onclick=()=>select(i);
        $('rows').append(row);
      });
      select(closest);
      if(closest===-1&&regions.length){
        $('note').textContent=t('이전 구간이 달라졌어요. 다시 선택해 주세요.','Region changed. Select a passage again.');
      }
      if(initial.compare&&reg())setView(true);
      initial={};
      analysis='ready';coach?.ready();
    };
    task.postMessage({channels,sr,protect});
  }
  function adjust(x){
    if(busy)return;
    amount=percent(x);
    $('power').value=amount;$('amt').innerHTML=amount+'<i> %</i>';
    dial.style.setProperty('--arc',2.7*amount+'deg');
    dial.setAttribute('aria-valuenow',amount);
    coach?.changed(amount);
    gains();buttons();
  }
  let drag;
  const dial=$('dial');
  dial.setAttribute('aria-label',t('제거 강도','Reduction'));
  dial.setAttribute('aria-valuemin','0');dial.setAttribute('aria-valuemax','100');
  dial.setAttribute('role','slider');dial.tabIndex=0;
  dial.onkeydown=e=>{
    const dir={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[e.key];
    if(dir){e.preventDefault();adjust(amount+dir)}
  };
  dial.onpointerdown=e=>{
    dial.setPointerCapture(e.pointerId);drag={y:e.clientY,start:amount};
    (coach?dial:$('power')).focus({preventScroll:true});
  };
  dial.onpointermove=e=>{if(drag)adjust(drag.start+(drag.y-e.clientY)*(e.shiftKey ? 0.1 : 0.65))};
  dial.onlostpointercapture=()=>{drag=null};
  dial.ondblclick=()=>adjust(50);
  dial.onwheel=e=>{e.preventDefault();adjust(amount-Math.sign(e.deltaY))};
  $('power').oninput=e=>adjust(+e.target.value);
  all('.switch').forEach(b=>b.onclick=()=>{
    const key=b.dataset.protect;
    protect[key]=!protect[key];
    scan(reg()?{at:reg().start/sr,until:reg().end/sr}:{});
  });
  $('source').onclick=e=>{
    const k=e.offsetX*length/e.target.clientWidth;
    const idx=regions.findIndex(q=>q.start<=k&&k<q.end);
    if(idx>=0&&!busy)select(idx);
  };
  $('loop').onclick=()=>{loop=!loop;source?.forEach(({node})=>node.loop=loop);buttons()};
  $('match').onclick=()=>{match=!match;gains();buttons()};
  all('.play').forEach(b=>b.onclick=play);
  all('[data-monitor]').forEach(b=>b.onclick=()=>{
    mode=+b.dataset.monitor;gains();buttons();if(dlg.dataset.mode==='daw')draw();
  });
  $('choose').onclick=$('dawTab').onclick=()=>setView(true);
  $('back').onclick=$('labTab').onclick=()=>setView(false);
  async function commit(forDAW){
    const r=reg();
    if(!r||busy||!amount)return;
    busy=true;stop();
    notice(forDAW?t('DAW를 열고 있어요.','Opening DAW…'):t('선택한 구간을 적용하고 있어요.','Applying the region…'));
    try{
      const opts={at:r.start/sr,until:r.end/sr,amount,protect:{...protect},compare:true};
      if(forDAW){
        await send(opts);
        notice(t('DAW에서 복원 테이크를 확인해요.','Compare the take in DAW.'));
      }else{
        const out=channels.map((x,ch)=>{
          const y=x.slice(),wet=r.wet[ch],a=amount/100;
          for(let i=r.start;i<r.end;i++)y[i]+=a*(wet[i-r.start]-x[i]);
          return y;
        });
        await apply(out,{...opts,start:r.start,end:r.end,hz:r.hz});
        dlg.close();
        if(openProject&&!send)requestAnimationFrame(()=>{
          document.getElementById('btnOpenBounce')?.click();
          document.getElementById('projectTransfer')?.scrollIntoView({block:'nearest'});
        });
      }
    }catch(e){notice(e.publicMessage||t('적용하지 못했어요. 원본을 확인하고 다시 시도해 주세요.','Could not apply. Check the source and retry.'))}
    finally{busy=false;buttons()}
  }
  $('apply').onclick=()=>commit(false);
  if(send)$('send').onclick=()=>commit(true);
  $('exit').onclick=()=>dlg.close();
  dlg.oncancel=e=>{if(busy)e.preventDefault()};
  const onVisibility=()=>{if(document.hidden)stop()};
  const onKey=e=>{
    if(!dlg.open||coach)return;
    e.stopPropagation();
    if(e.key==='Escape'&&!busy){e.preventDefault();dlg.close()}
  };
  function dispose(){
    if(detached)return;
    detached=true;coach?.exit();stop();worker?.terminate();ctx?.close();
    window.removeEventListener('resize',draw);window.removeEventListener('pagehide',dispose);
    document.removeEventListener('visibilitychange',onVisibility);
    window.removeEventListener('keydown',onKey,true);
    host.remove();
  }
  dlg.onclose=dispose;
  window.addEventListener('resize',draw);window.addEventListener('pagehide',dispose);
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('keydown',onKey,true);
  // Lend the actual RL-05 dial and audition bus to the class. No second
  // detector, gain model or rendered copy is needed for blind playback.
  const mount=dial.parentNode;
  function instrument(){
    const saved={mode,loop,match};
    stop();
    return {
      channels,sr,label,offset,protect,dial,send,
      get status(){return analysis},get regions(){return regions},get index(){return pick},
      get amount(){return amount},get playing(){return !!source},
      select,adjust,stop,
      attach(listener){coach=listener;if(analysis!=='pending')coach.ready()},
      async audition(kind,completed){
        stop();mode=kind;match=true;loop=false;onEnd=completed;
        await play();return !!source;
      },
      release(){
        stop();coach=null;mount.prepend(dial);drag=null;
        mode=saved.mode;loop=saved.loop;match=saved.match;
        adjust(amount);draw();
      },
      close(){dlg.close();dispose()},
      locate(){
        setView(false);dial.scrollIntoView({block:'center',inline:'nearest'});
        dial.focus({preventScroll:true});
        notice(t('이 노브를 위아래로 끌면 제거 강도가 바뀌어요.','Drag this dial vertically to set reduction.'));
      },
      transfer(){commit(true)},
      takes(pro=false){
        openProject=pro;setView(true);
        if(pro)notice(t('복원 테이크를 선택하면 PRO 프로젝트 저장 창이 열려요.','Choose the repaired take to open project export.'));
      }
    };
  }
  $('learn10').onclick=async()=>{
    if(busy||coach)return;
    try{
      const {openClass}=await import('../../daw/src/ui/class-10.mjs?v=18-2');
      if(!busy&&!detached&&!coach)await openClass({lang,gear:instrument()});
    }catch{notice(t('수업을 열 수 없어요.','Could not open class.'))}
  };
  dlg.showModal();adjust(amount);setView(false);scan();
  if(lesson)lesson(instrument());
}
