// One projection for the stage, its channel labels and pointer hit testing.
if (!window.KRONIX_DESKTOP) window.MS_WEB_STAGE = function(options) {
  'use strict';
  const {canvas, QA, pro, project3D}=options;
  const {engine,ui,ai}=QA, ctx=canvas.getContext('2d');
  const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
  let w=0,h=0,px=0,py=0,previous='',items=[],drag=null,last=0;
  const mono='ui-monospace, Menlo, monospace', sans='-apple-system, "Apple SD Gothic Neo", sans-serif';
  function line(x,y,u,v,color,width=1) {
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  function label(text,x,y,color,font,align='left'){
    ctx.font=font;ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';
    ctx.fillText(text,Math.round(x*px)/px,Math.round(y*py)/py);
  }
  function disk(x,y,r,fill,stroke){
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=1;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  function fit(s,max){
    if(ctx.measureText(s).width<=max)return s;
    const chars=Array.from(s);let lo=0,hi=chars.length;
    while(lo<hi){const m=(lo+hi+1)>>1;
      if(ctx.measureText(chars.slice(0,m).join('')+'…').width<=max)lo=m;else hi=m-1;
    }
    return chars.slice(0,lo).join('')+'…';
  }
  // Two calibrated displays of the same representative analysis as the numeric readout.
  const panel=document.getElementById('stagePhaseReadout').parentElement;
  const readout=document.getElementById('stagePhaseReadout');
  readout.style.removeProperty('font-size');readout.style.removeProperty('color');
  panel.querySelector('strong').style.removeProperty('color');
  document.querySelector('#stageClashCard strong').style.removeProperty('color');
  const pair=document.createElement('div');
  pair.className='phase-pair';
  const needles=[];
  for(const name of ['FULL BAND','LOW  < 120 Hz']){
    const meter=document.createElement('div');
    let scale='';
    const at=(deg,r)=>[100+Math.sin(deg*Math.PI/180)*r,121-Math.cos(deg*Math.PI/180)*r];
    for(let i=-20;i<=20;i++){
      const deg=i*2.35, tick=i%5===0, color=i<0?'#a43624':'#33281e';
      const [x,y]=at(deg,94),[u,v]=at(deg,tick?82:89);
      scale+='<path stroke="'+color+'" stroke-width="'+(tick?1.7:.8)+'" d="M'+x+' '+y+'L'+u+' '+v+'"/>';
      if(i%10===0){
        const [tx,ty]=at(deg,105);
        scale+='<text x="'+tx+'" y="'+(ty+3)+'" fill="'+color+'">'+(i>0?'+':'')+i/20+'</text>';
      }
    }
    meter.innerHTML='<svg viewBox="0 0 200 92" aria-hidden="true"><g text-anchor="middle" font-size="11" font-weight="700">'+scale+
      '<path fill="none" stroke="#a43624" stroke-width="2.6" d="M40 65 A82 82 0 0 1 100 39"/>'+
      '<path fill="none" stroke="#30281e" stroke-width="2.6" d="M100 39 A82 82 0 0 1 160 65"/>'+
      '<text x="100" y="57" fill="#30281e" letter-spacing="1">φ</text>'+
      '<text x="100" y="77" font-size="10" fill="#483524" letter-spacing="1.2"></text></g>'+
      '<path class="pointer" d="M99 121L99.65 19L100.35 19L101 121Z" fill="#221b16"/></svg>';
    meter.querySelector('text:last-child').textContent=name;
    pair.appendChild(meter);needles.push(meter.querySelector('.pointer'));
  }
  panel.insertBefore(pair,document.getElementById('stagePhaseReadout'));
  const channel=document.createElement('div');
  channel.className='stage-channel';
  channel.setAttribute('translate','no');
  panel.after(channel);
  function displayMeters(){
    const t=engine.getTrack(engine.selectedTrackId);
    const m=engine.tracks.length?ai.lastTelemetry:null;
    [m?.phase_correlation,m?.low_end_phase_correlation].forEach((v,i)=>{
      needles[i].style.visibility=Number.isFinite(v)?'visible':'hidden';
      needles[i].setAttribute('transform','rotate('+(clamp(v||0,-1,1)*47)+' 100 121)');
    });
    const text=t?[(engine.tracks.indexOf(t)+1).toString().padStart(2,'0')+'  '+t.name,
      'PAN  '+(Math.abs(t.pan)<.005?'C':(t.pan<0?'L':'R')+Math.round(Math.abs(t.pan)*100)),
      'DEPTH  '+Math.round(t.depth*100)+'%']:['—','PAN  —','DEPTH  —'];
    if(!channel.children.length)channel.innerHTML='<span></span><span></span><span></span>';
    text.forEach((s,i)=>{if(channel.children[i].textContent!==s)channel.children[i].textContent=s});
    channel.style.setProperty('--channel-ink',t?.color||'#aaa');
  }
  function frame(time) {
    requestAnimationFrame(frame);
    if(!ui.bottomOpen||ui.activeBTab!=='stage'||ui.mode==='simple'||document.hidden)return;
    if(!drag&&time-last<30)return;
    last=time;
    const r=canvas.getBoundingClientRect();
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(w<30||h<30||!r.width||!r.height)return;
    const ratio=Math.min(devicePixelRatio||1,8192/Math.max(r.width,r.height),Math.sqrt(8388608/(r.width*r.height)));
    const bw=Math.round(r.width*ratio),bh=Math.round(r.height*ratio);
    const clashes=ai.lastTelemetry?.stage_clashes||[];
    const key=[w,h,bw,bh,pro.orbitPitch,pro.orbitYaw,ui.stage360,ui.lang,engine.selectedTrackId,
      ...engine.tracks.map(t=>[t.id,t.pan,t.depth,t.color,t.name].join('|')),clashes.length,ai.lastTelemetry?.phase_correlation,ai.lastTelemetry?.low_end_phase_correlation].join(';');
    if(key===previous&&!clashes.length)return;
    previous=key;
    displayMeters();
    if(canvas.width!==bw||canvas.height!==bh){canvas.width=bw;canvas.height=bh;}
    px=bw/w;py=bh/h;ctx.setTransform(px,0,0,py,0,0);
    const en=document.body.dataset.lang==='en',compact=w<480,top=22,base=h-21;
    const project=(x,y,z)=>{
      const p=project3D(x,y,z,w,base-top);
      p.y+=top;
      return p;
    };
    const bg=ctx.createRadialGradient(w/2,h*.55,1,w/2,h*.55,Math.max(w/2,h*.65));
    bg.addColorStop(0,'#1b303b');bg.addColorStop(.68,'#0c161f');bg.addColorStop(1,'#070c11');
    ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
    ctx.save();ctx.beginPath();ctx.rect(0,top,w,base-top);ctx.clip();
    const path=(f,color,width=1)=>{
      ctx.beginPath();ctx.lineWidth=width;ctx.strokeStyle=color;
      for(let k=0;k<=96;k++){
        const p=f(k/96);if(k)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);
      }ctx.stroke();
    };
    for(let i=-4;i<=4;i++){
      const color=i?'#94bbcc1c':'#91c1d555';
      path(a=>project(i/4,0,2*a-1),color);
      path(a=>project(2*a-1,0,i/4),color);
    }
    for(let i=1;i<=4;i++)path(a=>project(Math.cos(2*Math.PI*a)*i/4,0,Math.sin(2*Math.PI*a)*i/4),i===4?'#86bcd580':'#9fcfdd40');
    for(let k=0;k<72;k++){
      const a=k*Math.PI/36,s=Math.sin(a),c=Math.cos(a),d=k%6?1.017:1.05;
      const p=project(c,0,s),q=project(c*d,0,s*d);
      line(p.x,p.y,q.x,q.y,k%6?'#6991ab88':'#b4d4df');
    }

    const ear=project(0,0,ui.stage360?0:.78);
    disk(ear.x,ear.y,7,'#102730','#61d6cc');
    disk(ear.x,ear.y,2.6,'#85ede2');
    const nodes=engine.tracks.map((t,i)=>{
      const angle=t.pan*Math.PI*.85,radius=.25+t.depth*.7;
      const x=ui.stage360?radius*Math.sin(angle):t.pan;
      const z=ui.stage360?-radius*Math.cos(angle):(t.depth-.5)*1.4;
      const p=project(x,.16,z),floor=project(x,0,z);
      return {t,i,x:clamp(p.x,9,w-9),y:clamp(p.y,top+9,base-9),floor,selected:t.id===engine.selectedTrackId};
    });
    // Keep reference marks out of clusters of sources.
    for(const [x,z,txt] of [[-.86,0,'L'],[.86,0,'R'],[0,.9,'REAR'],[0,-1,'FRONT']]){
      const p=project(x,0,z);
      if(!nodes.some(a=>Math.hypot(a.x-p.x,a.y-p.y)<30)&&Math.hypot(ear.x-p.x,ear.y-p.y)>16)
        label(txt,p.x,p.y,'#a8c1ce','600 10px '+mono,'center');
    }
    const byId=new Map(nodes.map(a=>[a.t.id,a]));
    for(const c of clashes){
      const a=byId.get(c.trackAId),b=byId.get(c.trackBId);if(!a||!b)continue;
      disk((a.x+b.x)/2,(a.y+b.y)/2,20+5*Math.sin(time/220),null,'#ff677bbb');
    }
    if(!compact&&!nodes.some(a=>Math.hypot(a.x-ear.x,a.y-ear.y)<42)&&ear.y<base-26){
      label(en?'LISTENER':'청취 위치',ear.x,ear.y+16,'#94ded7','600 11px '+sans,'center');
    }
    const maxRows=Math.max(1,Math.floor((base-top-8)/23));
    const sides=[[],[]];
    // Reserve a real position for the selected channel even in dense sessions.
    for(const item of nodes.slice().sort((a,b)=>Number(b.selected)-Number(a.selected)||Math.abs(b.x-w/2)-Math.abs(a.x-w/2))){
      let side=Math.abs(item.x-w/2)<10?Number(sides[0].length>sides[1].length):Number(item.x>w/2);
      if(sides[side].length>=maxRows)side=1-side;
      if(sides[side].length<maxRows)sides[side].push(item);
    }
    const font='600 '+(compact?11:12)+'px '+sans;
    for(let i=0;i<2;i++){
      const group=sides[i].sort((a,b)=>a.y-b.y);
      let y=top+14;
      group.forEach((v,k)=>{
        ctx.font=font;
        const width=Math.min(w*.28,156,Math.max(58,ctx.measureText(v.t.name).width+37));
        const x=i?w-width-9:9;
        const yy=clamp(v.y,y,base-14-(group.length-1-k)*23);
        y=yy+23;v.box={x,y:yy,width};
        const end=i?x:x+width;
        line(end,yy,v.x,v.y,v.selected?'#ffe2a9':'#82a4b99c');
      });
    }
    items=nodes.sort((a,b)=>Number(a.selected)-Number(b.selected));
    for(const a of items){
      const {x,y,t,selected,floor}=a;
      ctx.beginPath();ctx.ellipse(floor.x,floor.y,9,3,0,0,Math.PI*2);
      ctx.strokeStyle=t.color;ctx.lineWidth=1;ctx.stroke();
      line(floor.x,floor.y,x,y,t.color,1.4);
      if(selected)disk(x,y,13,null,'#ffd6999c');
      disk(x,y,selected?9:7,'#081017',selected?'#ffd698':'#07121b');
      const cap=ctx.createRadialGradient(x-2,y-3,0,x,y,7);
      cap.addColorStop(0,'#f9fbff');cap.addColorStop(.38,t.color);cap.addColorStop(1,'#101921');
      disk(x,y,5.8,cap,t.color);
    }
    for(const a of items){
      if(!a.box)continue;
      const {x,y,width}=a.box;
      ctx.fillStyle=a.selected?'#293039':'#101b24';ctx.strokeStyle=a.selected?'#f3c883':'#435461';
      ctx.beginPath();ctx.roundRect(x,y-9.5,width,19,3);ctx.fill();ctx.stroke();
      label(String(a.i+1).padStart(2,'0'),x+5,y,a.t.color,'600 10px '+mono);
      ctx.font=font;
      label(fit(a.t.name,width-27),x+22,y,a.selected?'#ffdda7':'#e5eef4',font);
    }
    ctx.restore();
    for(const y of [0,base]){ctx.fillStyle='#0c131b';ctx.fillRect(0,y,w,22)}
    line(0,top,w,top,'#344450');line(0,base,w,base,'#344450');
    label(ui.stage360?'360°  /  IMMERSIVE':'STEREO  /  STAGE',10,11,'#a7c2d3','600 10px '+mono);
    label('YAW '+Math.round(pro.orbitYaw)+'°  ·  '+Math.round(pro.orbitPitch)+'°',w-10,11,'#bed4df','11px '+mono,'right');
    label(compact?(en?'Drag to rotate':'배경 드래그로 회전'):(en?'Drag to rotate  ·  Drag a channel to move it':'배경을 드래그해 회전  ·  트랙을 드래그해 배치'),10,h-10,'#adbfcc','11px '+sans);
    label(nodes.length+' CH',w-10,h-10,'#83d6cf','600 10px '+mono,'right');
  }
  function point(e){
    const r=canvas.getBoundingClientRect();
    return [(e.clientX-r.left)*w/r.width,(e.clientY-r.top)*h/r.height];
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||!w)return;
    const [x,y]=point(e);
    if(y<22||y>h-21)return;
    const hit=items.find(a=>a.box&&x>=a.box.x&&x<=a.box.x+a.box.width&&Math.abs(y-a.box.y)<=10)
      ||items.slice().reverse().find(a=>Math.hypot(a.x-x,a.y-y)<12);
    drag={x,y,hit,offsetX:hit?hit.x-x:0,offsetY:hit?hit.y-y:0,id:e.pointerId};canvas.setPointerCapture(e.pointerId);
    if(hit){engine.selectedTrackId=hit.t.id;QA.renderTrackHeaders();QA.updateGuideStrip()}
    canvas.style.cursor='grabbing';
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id||!ui.bottomOpen||ui.activeBTab!=='stage'||ui.mode==='simple')return;
    const [x,y]=point(e),dx=x-drag.x,dy=y-drag.y;
    drag.x=x;drag.y=y;
    if(!dx&&!dy)return;
    if(!drag.hit){
      pro.orbitYaw=(pro.orbitYaw+dx*.7)%360;
      pro.orbitPitch=clamp(pro.orbitPitch+dy*.45,10,78);
      return;
    }
    const t=drag.hit.t;
    // Invert the same camera projection used for the markers.
    const yaw=pro.orbitYaw*Math.PI/180,pitch=pro.orbitPitch*Math.PI/180;
    const gh=h-43,rx=(x+drag.offsetX-w/2)/(.34*w);
    const v=(.56-(y+drag.offsetY-22)/gh)/.38,s=Math.sin(pitch),c=Math.cos(pitch);
    const rz=(.16*c*(1+v*s/3.2)-v)/(s-v*c/3.2);
    const depth=clamp(rz,-1.4,1.4),side=rx*(3.2-.16*s-depth*c)/3.2;
    if(!Number.isFinite(side+depth))return;
    const dxWorld=side*Math.cos(yaw)+depth*Math.sin(yaw),dzWorld=depth*Math.cos(yaw)-side*Math.sin(yaw);
    t.pan=clamp(ui.stage360?Math.atan2(dxWorld,-dzWorld)/(.85*Math.PI):dxWorld,-1,1);
    t.depth=clamp(ui.stage360?(Math.hypot(dxWorld,dzWorld)-.25)/.7:.5+dzWorld/1.4,.05,.95);
    t.auxReverb=Number((t.depth*.35).toFixed(2));
    drag.moved=true;engine.syncLiveParams();
  });
  function finish(e){
    if(!drag||drag.id!==e.pointerId)return;
    const done=drag;drag=null;canvas.style.cursor='grab';
    if(done.hit){
      if(done.moved)engine.pushHistory('Stage Pan '+done.hit.t.name);
      QA.renderMixer();QA.refreshAllDiagnostics();
    }
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,finish);
  requestAnimationFrame(frame);
};
