// Shared web-only masthead. Each control delegates to its owning studio.
;(()=>{
 const doc=document,find=s=>doc.querySelector(s)
 const daw=find('#dawRoot'),lab=find('.rl-chassis'),app=find('#appView')
 if(window.KRONIX_DESKTOP||(!daw&&!lab&&!app)||find('#edition'))return
 doc.head.appendChild(doc.createElement('style')).textContent="body[data-pg=intro] #appView>.trim{display:none}\nbody[data-edition=daw] #dawRoot{height:calc((100dvh - var(--edition-height,0px)) / var(--ui-scale,1))}\nbody[data-edition] #appView>.ms-ph:not(:has(.ms-patron-engrave)),\nbody[data-edition] #appView>.ms-ph>:is(h1,.ms-ph-m,p),\nbody[data-edition=lab]>.ms-ph>:is(h1,.ms-ph-m,.ms-ph-ver){display:none!important}\nbody[data-edition] #appView>header.top,body[data-edition=lab]>.ms-top{\n background:#f6f6f4!important;border:0!important;border-bottom:1px solid #141414!important;box-shadow:none!important;color:#101010}\nbody[data-edition] #appView header.top .brand img.mslogo,body[data-edition=lab] .ms-logo-img{filter:brightness(0)!important}\nbody[data-edition] #appView header.top .vtabs,body[data-edition=lab] .ms-vtabs{background:none!important;box-shadow:none!important;border:none!important}\nbody[data-edition] #appView header.top .vtabs a,body[data-edition=lab] .ms-vtabs a{\n color:#111!important;text-shadow:none!important;border:none!important;background:transparent!important;box-shadow:none!important;font-weight:800!important}\nbody[data-edition] #appView header.top .vtabs a:is([aria-current],:hover),body[data-edition=lab] .ms-vtabs a:is([aria-current],:hover){color:#ae3500!important;box-shadow:inset 0 -2px #ff5300!important;border-radius:0!important}\nbody[data-edition=lab] .ms-top-meta,body[data-edition=lab] #labLang{background:#171717;padding:4px;border-radius:4px}\nbody:has(#pgIntro:not([hidden])) #appView>.trim{display:none!important}\nbody[data-edition] #appView>header.top>:is(.tb,#studioMenu),\nbody[data-edition] #appView>header.top .setw>#setBtn,\nbody[data-edition] #appView>header.top :is(.beta-tag,#fileBox,#fname,#finfo,#savedAt,.fdel),\nbody[data-edition=lab] .ms-vtabs .ms-beta-tag{\n color:#191919!important;text-shadow:none!important;background:transparent!important;box-shadow:none!important;border-color:#888!important}\nbody[data-edition] #appView>header.top>:is(#supBtn,#boardBtn){color:#fff!important;background:#181818!important;border:0!important}\nbody[data-edition] #appView>header.top>:is(.tb,#studioMenu):hover,body[data-edition] #appView>header.top .setw>#setBtn:hover{background:#dededb!important;color:#111!important}\n/* In an empty project keep the import actions in view above the mixer. */\nbody[data-edition=daw] #emptyDropOverlay{overflow:auto;align-items:safe center;padding:6px}\nbody[data-edition=daw] #emptyDropOverlay .empty-drop-card{padding:10px;gap:5px}\nbody[data-edition=daw] #emptyDropOverlay .empty-drop-card>svg{display:none}\nbody[data-edition=daw] #emptyDropOverlay .empty-drop-actions{margin-top:0}\nbody[data-edition=daw] #edition:not([data-compact])~#dawRoot:has(#emptyDropOverlay:not(.hidden)) #paneBottom{\n min-height:185px;max-height:clamp(185px,calc(100dvh - var(--edition-height) - 430px),55dvh)}\nbody[data-edition=daw] #edition{padding-inline:2vw}\n@media(max-width:620px){body[data-edition=daw] #edition{padding-inline:3.5vw}}\n"
 const asset=(daw?'../':lab?'../../':'./')+'intro/studio/edition/'
 const paths=['daw','quick','master','lab','analyze','tools','stems','lyric']
 const covers=['daw','d_mini','d_pro','restore','d_an','d_tools','decks','d_lyric']
 const names=['STUDIO DAW','QUICK MASTER','PRO MASTER','RESTORE','ANALYSIS','EDIT','DJ MIX','LYRIC VIDEO']
 const models=['KX-16','MS-9000 MINI','MS-9000','RL-05 MK II','QUESTRA SA-7','NOVIAN TE-4','AVANTEK XDJ-MX4','CINEVA MV-1']
 const sections=[
  daw?[['믹서','Mixer','!mixer'],['EQ · 컴프','EQ / Comp','!plugins'],['가상악기','Instruments','!synth']]:
      [['트랙','Tracks','#stTrkCnt'],['믹서','Mixer','#dawPaneMix']],
  [['음원','Audio','#qmUploadCard'],['마스터 콘솔','Console','#qmKOut'],['톤 조정','Tone','#qmLo'],['저장','Save','#qmSave']],
  [['브리지','Bridge','#v5Bridge'],['타임라인','Timeline','#tl'],['EQ · 컴프','EQ / Comp','#geqSec'],['리미터','Limiter','#m5']],
  [['복원','Restore','.rl-chassis'],['모니터','Monitor','#cvWave'],['측정','Metrics','#hMetrics'],['검증','Checks','#hGate']],
  [['분석','Analysis','#pgAnalyze'],['템포 · 조성','Tempo / Key','#anBpm'],['라우드니스','Loudness','#anI'],['파형','Waveform','#anWave']],
  [['자르기','Cut','@.ttabs [data-t=cut]'],['이어 붙이기','Join','@.ttabs [data-t=join]'],['속도 · 나누기','Speed / Split','@.ttabs [data-t=speed]']],
  [['파형','Waveform','#mxScreen'],['듀얼 덱','Dual deck','#mxDecks'],['라이브러리','Library','#mxPl']],
  [['파일','File','@#lvTabs [data-pane=lvPaneFile]'],['템플릿','Templates','@#lvTabs [data-pane=lvPaneTpl]'],['싱크 편집','Timing','@#lvTabs [data-pane=lvPaneSync]'],['AI 가사','AI lyrics','@#lvTabs [data-pane=lvPaneLrc]'],['꾸미기','Style','@#lvTabs [data-pane=lvPaneStyle]']]
 ]
 const mount=doc.createElement('div')
 mount.id='edition';mount.hidden=true
 const root=mount.attachShadow({mode:'open'}),q=s=>root.querySelector(s)
 root.innerHTML='<style>'+":host{display:block;color:#0a0a0a;background:#f6f6f4;font:700 14px/1.2 SUIT,Arial,sans-serif;text-align:left;letter-spacing:-.025em;position:relative;padding:0 2vw;box-sizing:border-box;isolation:isolate}\n:host([hidden]),[hidden]{display:none}\n.cap,.bar,h1,nav{display:flex;align-items:center}\n.cap{gap:2vw;padding:1.7vw 0;border-bottom:1px solid}\nh1{font-size:clamp(48px,min(8.6vw,13.5svh),170px);height:1em;margin:0;gap:.065em;align-items:start}\nh1 img{display:block;max-width:53vw;height:100%}\ni{width:.325em;aspect-ratio:1;border-radius:50%;background:radial-gradient(#080808 0 7%,#ff5200 8% 31%,#080808 32%)}\n.model{align-self:flex-end;line-height:1.18;letter-spacing:-.035em}\n.model strong{display:block;font-size:clamp(15px,1.5vw,28px);letter-spacing:-.05em;font-weight:900}\n.stamp{align-self:stretch;margin-left:auto;position:relative;width:20vw;isolation:isolate;background:#ff5404}\n.stamp img{position:absolute;width:100%;height:100%;object-fit:cover;filter:grayscale(1) contrast(1.1);mix-blend-mode:multiply}\n.stamp b{position:absolute;right:5%;top:4%;color:white;font:900 min(5.6vw,9svh)/1 Arial,sans-serif;letter-spacing:-.1em}\n.bar{gap:1.6vw;min-height:48px}\n.home{display:flex;align-items:center;flex-shrink:0}\n.home img{display:block;width:66px;filter:brightness(0)}\n.index{font:700 12px monospace;white-space:nowrap}\nnav{gap:1.4vw;overflow-x:auto;scrollbar-width:none;min-width:0}\nbutton{padding:0;border:none;background:none;color:inherit;cursor:pointer;font:inherit;font-weight:800;letter-spacing:inherit;white-space:nowrap;min-height:38px}\nbutton:focus-visible,a:focus-visible{outline:2px solid #ae3800;outline-offset:-2px}\nbutton:hover{color:#ac3600}\nbutton:disabled{opacity:.5;cursor:default}\n.fold{margin-left:auto}\n.fold:before{display:inline-block;content:\"\";width:8px;height:8px;border-radius:50%;background:#ff5200;margin-right:7px}\n:host([data-compact]:not([data-moving])) .cap{display:none}\n:host([data-moving]){overflow:clip;overflow-anchor:none}\n:host([data-moving]:not([data-standby])) .bar{position:absolute;bottom:0;left:2vw;right:2vw;background:#f6f6f4}\n@media(max-width:620px){\n :host([data-moving]:not([data-standby])) .bar{left:3.5vw;right:3.5vw}\n}\n:host([data-compact]) .bar{min-height:34px;font-size:12px}\n:host([data-compact]) button{min-height:34px}\n:host([data-compact]) .home img{width:54px}\n@media(max-width:900px){\n .cap{padding-block:2.5vw}.stamp{width:16vw}.model{font-size:11px}.model strong{font-size:1.7vw}\n .bar{font-size:12px;gap:2vw;min-height:42px}nav{gap:16px}.home img{width:54px}.index{display:none}\n}\n@media(max-width:620px){\n :host{padding:0 3.5vw}h1{font-size:10vw}h1 img{max-width:69vw}.cap{display:grid;grid-template-columns:auto 20vw;gap:7px 1vw;padding-block:14px 10px}\n .model{display:flex;gap:7px;align-items:center}.model strong{font-size:12px}.stamp{grid-column:2;grid-row:1/3;width:100%}.stamp b{font-size:8vw}\n .home img,:host([data-compact]) .home img{width:46px}.bar{gap:12px}.fold:before{display:none}nav{gap:13px}.fold{font-size:11px}\n}\n/* Leave the original power callout its full footprint in standby. */\n:host([data-standby]){padding-left:388px;min-height:180px;display:flex;flex-direction:column;justify-content:center}\n:host([data-standby][hidden]){display:none}\n:host([data-standby]) .cap{flex-wrap:wrap;gap:10px;padding:18px 0}\n:host([data-standby]) h1{font-size:min(8vw,11svh,calc((98vw - 390px) / 5.6))}\n:host([data-standby]) .stamp{position:absolute;inset:0 auto 0 0;width:374px}\n:host([data-standby]) .stamp b{display:none}\n:host([data-standby]) .bar{gap:12px}\n:host([data-standby]) nav{display:none}\n@media(max-width:720px){\n :host([data-standby]){padding:180px 3.5vw 0}\n :host([data-standby]) .stamp{top:0;width:100%;height:180px}\n :host([data-standby]) .cap{display:flex;flex-wrap:wrap;padding:12px 0;gap:6px}\n :host([data-standby][data-compact]:not([data-moving])) .cap{display:none}\n :host([data-standby]) h1{font-size:10vw}\n}\n:host([data-moving][data-standby]) .cap{overflow:hidden}\n"+'</style><div class="cap"><h1><img alt=""><i></i></h1><div class="model"><strong></strong><span></span></div><div class="stamp" aria-hidden="true"><img alt=""><b></b></div></div><div class="bar"><a class="home"><img alt="Master Studio"></a><div class="index"></div><nav></nav><button class="fold" type="button"></button></div>'
 const cap=q('.cap'),nav=q('nav'),fold=q('.fold')
 q('.home').href=daw?'../#intro-index':lab?'../../#intro-index':'#intro-index'
 q('.home img').src=asset+'../../v8/logo.svg'
 if(daw)daw.before(mount)
 else (lab?find('.ms-top'):find('#appView > header.top')).after(mount)
 const lang=()=>doc.documentElement.lang==='en'?1:0
 let current=-1,ready=false,active=false,held=false
 let timer=0,motion=null,manual=false
 const compact=new Set(),reduce=matchMedia('(prefers-reduced-motion: reduce)')
 function syncHeight(){
  // Never resize the DAW mixer on every frame of a title transition.
  if(daw&&!motion)doc.documentElement.style.setProperty('--edition-height',mount.offsetHeight+'px')
 }
 function settle(){
  if(!motion)return
  const old=motion
  motion=null
  old.size.cancel();old.title?.cancel()
  mount.removeAttribute('data-moving')
  syncHeight()
 }
 function drawFold(animate=false){
  settle()
  const collapsed=compact.has(current)
  const reserved=mount.hasAttribute('data-standby')
  const move=animate&&mount.animate&&!reduce.matches&&
   collapsed!==mount.hasAttribute('data-compact')&&mount.getBoundingClientRect().bottom>0
  const from=move?(reserved?cap.offsetHeight:mount.offsetHeight):0
  mount.toggleAttribute('data-compact',collapsed)
  fold.setAttribute('aria-expanded',String(!collapsed))
  fold.textContent=lang()?(collapsed?'Show title ＋':'Fold title －'):(collapsed?'제목 펼치기 ＋':'제목 접기 －')
  const to=move?(reserved?cap.offsetHeight:mount.offsetHeight):0
  if(!move||from===to){syncHeight();return}
  if(daw&&collapsed)syncHeight()
  mount.setAttribute('data-moving','')
  const opts={duration:240,easing:'cubic-bezier(.25,.8,.25,1)',fill:'both'}
  if(reserved){
   // Leave the original power message and its reserved space stationary.
   const frames=[{maxHeight:Math.max(from,to)+'px',opacity:1},{maxHeight:'0px',opacity:0,paddingBlock:'0px'}]
   const size=cap.animate(collapsed?frames:frames.reverse(),opts)
   motion={size}
   size.onfinish=()=>{if(motion?.size===size)settle()}
   return
  }
  const size=mount.animate([{height:from+'px'},{height:to+'px'}],opts)
  const frames=[{transform:'translateY(0)',opacity:1},{transform:'translateY(-100%)',opacity:0}]
  const title=cap.animate(collapsed?frames:frames.reverse(),opts)
  motion={size,title}
  size.onfinish=()=>{if(motion?.size===size)settle()}
 }
 function cancelAuto(){
  clearTimeout(timer);timer=0;ready=false
 }
 function autoFold(){
  timer=0
  if(current<0||manual||compact.has(current))return
  if(held){ready=true;return}
  compact.add(current);drawFold(true)
 }
 function schedule(){
  cancelAuto()
  if(current>=0&&!manual&&!compact.has(current))
   timer=setTimeout(autoFold,800)
 }
 fold.onclick=()=>{
  cancelAuto();manual=true
  if(compact.has(current))compact.delete(current)
  else compact.add(current)
  drawFold(true)
 }
 function begin(){
  if(current!==0&&current!==2||active)return
  if(held){ready=true;return}
  active=true
  if(!manual){cancelAuto();autoFold()}
 }
 function loaded(){
  if(current===2)return !find('#fileBox').hidden&&!!find('#fname').textContent.trim()
  if(current===0)return daw?find('#emptyDropOverlay')?.classList.contains('hidden'):parseInt(find('#stTrkCnt')?.textContent,10)>0
  return false
 }
 function onTracks(){
  if(loaded())begin()
  else if(active){active=false;ready=false;manual=false}
 }
 function scrollPanel(el){
  const head=find('header.top,.ms-top')
  const offset=(head?.offsetHeight||0)+16
  window.scrollTo({top:Math.max(0,window.scrollY+el.getBoundingClientRect().top-offset),behavior:'instant'})
 }
 function mixSection(target){
  if(current!==6)return null
  const id={'#mxScreen':'#monitor','#mxDecks':'#stage','#mxPl':'#library'}[target]
  return id?find('#mix11[data-ready]:not([data-legacy])')?.shadowRoot?.querySelector(id):null
 }
 function jump(target){
  const panel=mixSection(target)
  if(panel){
   if(!find('#pgStems').classList.contains('devon'))return
   const root=panel.getRootNode()
   if(root.host.hasAttribute('data-mobile')){
    if(target==='#mxPl')root.querySelector('[data-pos=library]').click()
    else if(target==='#mxDecks')root.querySelector('[data-pos=left]').click()
    else root.querySelector('#dock12').scrollIntoView({block:'start',behavior:'instant'})
    return
   }
   if(target==='#mxDecks')root.querySelector('#views button').click()
   if(target==='#mxPl'&&root.querySelector('#browser').hidden)root.querySelector('#toggle').click()
   scrollPanel(panel)
   return
  }
  if(target.startsWith('!')){
   const btn=find('[data-btab="'+target.slice(1)+'"]')
   if(btn&&!btn.getClientRects().length)find('#btnToggleBottom')?.click()
   btn?.click();begin();return
  }
  if(target.startsWith('@')){
   const btn=find(target.slice(1))
   if(btn&&!blocked(btn)&&btn.getClientRects().length)btn.click()
   return
  }
  const el=find(target)
  if(!el?.getClientRects().length)return
  if(current===2&&find('[data-jump="'+target+'"]')){
   find('[data-jump="'+target+'"]').click()
  }else scrollPanel(el)
 }
 function standby(){
  mount.toggleAttribute('data-standby',current===2&&!find('#pwmsg').hidden)
 }
 function blocked(el){
  return !!(el?.disabled||el?.closest('.dev:not(.devon),[inert]'))
 }
 function visibility(){
  const state=[]
  for(const b of nav.children){
   const t=b.dataset.target
   const panel=mixSection(t)
   const el=panel||(t.startsWith('!')?find('[data-btab="'+t.slice(1)+'"]'):find(t.replace(/^@/,'')))
   state.push([b,!el||(!t.startsWith('!')&&!el.getClientRects().length),
    panel?!find('#pgStems').classList.contains('devon'):t.startsWith('@')&&blocked(el)])
  }
  for(const [b,hide,disable] of state){
   if(b.hidden!==hide)b.hidden=hide
   if(b.disabled!==disable)b.disabled=disable
  }
 }
 function render(){
  const i=daw?0:lab?3:paths.indexOf(doc.body.dataset.pg)
  const changed=current!==i
  if(changed){cancelAuto();settle();active=false;manual=false}
  current=i
  mount.hidden=i<0;standby()
  if(i<0){delete doc.body.dataset.edition;return}
  if(changed){
   doc.body.dataset.edition=paths[i]
   // A reused img keeps the preceding room's pixels until the new URL decodes.
   const title=new Image()
   title.alt=names[i];title.style.width=(names[i].length*.49+.24)+'em'
   title.src=asset+'type'+i+'.svg'
   q('h1 img').replaceWith(title)
  }
  const cover=asset+'../index-hd/'+(lang()?'en-':'ko-')+covers[i]+'-small.webp'
  if(q('.stamp img').getAttribute('src')!==cover){
   const art=new Image()
   art.alt='';art.src=cover
   q('.stamp img').replaceWith(art)
  }
  q('.stamp b').textContent='0'+(i+1)
  q('.model strong').textContent=models[i]
  const ph=lab?find('.ms-ph'):find('.ms-ph[data-for="pg'+paths[i][0].toUpperCase()+paths[i].slice(1)+'"]')
  q('.model span').textContent=(lang()?['Audio & MIDI','Quick Master','Pro Mastering','Restoration','Analysis','Audio tools','DJ Mix','Lyric Video']:['오디오 · MIDI','퀵 마스터','프로 마스터링','음원 복원','곡 분석','오디오 도구','DJ 믹스','리릭비디오'])[i]
  q('.model').title=ph?.querySelector('p')?.textContent||''
  q('.index').textContent='0'+(i+1)+' / 08'
  nav.ariaLabel=lang()?'Console sections':'콘솔 바로가기'
  nav.replaceChildren()
  for(const row of sections[i]){
   const b=doc.createElement('button')
   b.type='button';b.textContent=row[lang()];b.dataset.target=row[2]
   b.onclick=()=>jump(row[2]);nav.appendChild(b)
  }
  if(daw&&innerHeight<720&&!mount.hasAttribute('data-initialized'))compact.add(0)
  mount.setAttribute('data-initialized','')
  if(changed&&loaded()){active=true;compact.add(i)}
  drawFold();visibility()
  if(changed)schedule()
 }
 const observe=(node,fn,options)=>{if(node)new MutationObserver(fn).observe(node,options)}
 observe(doc.documentElement,render,{attributes:true,attributeFilter:['lang']})
 if(app){
  observe(doc.body,render,{attributes:true,attributeFilter:['data-pg']})
  observe(find('#pwmsg'),()=>{if(current===2){settle();standby();schedule()}},{attributes:true,attributeFilter:['hidden']})
  observe(find('#fileBox'),onTracks,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']})
  observe(find('#stTrkCnt'),onTracks,{childList:true})
  observe(find('#mix11'),visibility,{attributes:true,attributeFilter:['data-ready','data-legacy']})
  for(const id of ['#anOut','#mxPerf','#qmChassis','#qmResult','#pgTools','#pgStems','#pgLyric']){
   observe(find(id),visibility,{attributes:true,attributeFilter:['hidden','class']})
  }
 }
 if(daw){
  observe(find('#emptyDropOverlay'),onTracks,{attributes:true,attributeFilter:['class']})
  new ResizeObserver(syncHeight).observe(mount)
 }
 doc.addEventListener('pointerdown',()=>{
  held=true
  if(motion){motion.size.pause();motion.title?.pause()}
 },true)
 const release=()=>{
  held=false
  if(motion){motion.size.play();motion.title?.play()}
  if(ready){cancelAuto();timer=setTimeout(autoFold,0)}
 }
 reduce.addEventListener?.('change',settle)
 window.addEventListener('pagehide',settle)
 doc.addEventListener('pointercancel',release,true)
 doc.addEventListener('pointerup',release,true)
 window.addEventListener('blur',release)
 doc.addEventListener('click',e=>{
  if(!e.isTrusted||!(e.target instanceof Element))return
  if(e.target.closest('#btnPlay,#btnRecord,#stPlay,#pgMaster .kn,#pgMaster .go,#pgMaster .play,#pgMaster .ms-fold-btn,#dawRoot [data-btab]'))begin()
 })
 // The Pro rotary controls dispatch input while dragging, without a native change.
 // Reuse the pointer-release queue so the rack stays still under the pointer.
 if(app)doc.addEventListener('input',e=>{
  if(current===2&&e.target.closest?.('#pgMaster .kd input')&&doc.activeElement===e.target)begin()
 })
 doc.addEventListener('change',e=>{
  if(e.isTrusted&&e.target.closest?.('#pgMaster input,#pgMaster select,#pgDaw input,#dawRoot input'))begin()
 })
 render()
})()
