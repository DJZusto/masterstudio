// Shared web-only masthead. Each control delegates to its owning studio.
;(()=>{
 const doc=document,find=s=>doc.querySelector(s)
 const daw=find('#dawRoot'),lab=find('.rl-chassis'),app=find('#appView')
 if(window.KRONIX_DESKTOP||(!daw&&!lab&&!app)||find('#edition'))return
 doc.head.appendChild(doc.createElement('style')).textContent="body[data-pg=intro] #appView>.trim{display:none}\nbody[data-edition=daw] #dawRoot{height:calc((100dvh - var(--edition-height,0px)) / var(--ui-scale,1))}\nbody[data-edition] #appView>.ms-ph:not(:has(.ms-patron-engrave)),\nbody[data-edition] #appView>.ms-ph>:is(h1,.ms-ph-m,p),\nbody[data-edition=lab]>.ms-ph>:is(h1,.ms-ph-m,.ms-ph-ver){display:none!important}\nbody[data-edition] #appView>header.top,body[data-edition=lab]>.ms-top{\n background:#f6f6f4!important;border:0!important;border-bottom:1px solid #141414!important;box-shadow:none!important;color:#101010}\nbody[data-edition] #appView header.top .brand img.mslogo,body[data-edition=lab] .ms-logo-img{filter:brightness(0)!important}\nbody[data-edition] #appView header.top .vtabs,body[data-edition=lab] .ms-vtabs{background:none!important;box-shadow:none!important;border:none!important}\nbody[data-edition] #appView header.top .vtabs a,body[data-edition=lab] .ms-vtabs a{\n color:#111!important;text-shadow:none!important;border:none!important;background:transparent!important;box-shadow:none!important;font-weight:800!important}\nbody[data-edition] #appView header.top .vtabs a:is([aria-current],:hover),body[data-edition=lab] .ms-vtabs a:is([aria-current],:hover){color:#ae3500!important;box-shadow:inset 0 -2px #ff5300!important;border-radius:0!important}\nbody[data-edition=lab] .ms-top-meta,body[data-edition=lab] #labLang{background:#171717;padding:4px;border-radius:4px}\nbody:has(#pgIntro:not([hidden])) #appView>.trim{display:none!important}\nbody[data-edition] #appView>header.top>:is(.tb,#studioMenu),\nbody[data-edition] #appView>header.top .setw>#setBtn,\nbody[data-edition] #appView>header.top :is(.beta-tag,#fileBox,#fname,#finfo,#savedAt,.fdel),\nbody[data-edition=lab] .ms-vtabs .ms-beta-tag{\n color:#191919!important;text-shadow:none!important;background:transparent!important;box-shadow:none!important;border-color:#888!important}\nbody[data-edition] #appView>header.top>:is(#supBtn,#boardBtn){color:#fff!important;background:#181818!important;border:0!important}\nbody[data-edition] #appView>header.top>:is(.tb,#studioMenu):hover,body[data-edition] #appView>header.top .setw>#setBtn:hover{background:#dededb!important;color:#111!important}\n/* In an empty project keep the import actions in view above the mixer. */\nbody[data-edition=daw] #emptyDropOverlay{overflow:auto;align-items:safe center;padding:6px}\nbody[data-edition=daw] #emptyDropOverlay .empty-drop-card{padding:10px;gap:5px}\nbody[data-edition=daw] #emptyDropOverlay .empty-drop-card>svg{display:none}\nbody[data-edition=daw] #emptyDropOverlay .empty-drop-actions{margin-top:0}\nbody[data-edition=daw] #edition:not([data-compact])~#dawRoot:has(#emptyDropOverlay:not(.hidden)) #paneBottom{\n min-height:185px;max-height:clamp(185px,calc(100dvh - var(--edition-height) - 430px),55dvh)}\nbody[data-edition=daw] #edition{padding-inline:2vw}\n@media(max-width:620px){body[data-edition=daw] #edition{padding-inline:3.5vw}}\n\n@layer workrooms{\n body #appView>header.top[data-rooms09]{\n  display:flex!important;align-items:center!important;gap:14px!important;min-height:52px!important;height:auto!important;\n  flex-wrap:nowrap!important;justify-content:flex-start!important;overflow:visible!important;\n  padding:0 clamp(14px,2vw,46px)!important;background:#f5f5f2!important;border:0!important;border-bottom:1px solid #1c1e1b!important;\n  box-shadow:none!important;color:#161714!important;isolation:auto;\n  &:has(:is(#setPop,#fDelQ):not([hidden])){position:relative!important;z-index:610!important}\n  #fDelQ:not([hidden]){z-index:611!important;white-space:normal!important;max-width:calc(100vw - 18px)!important}\n  #fDelQ :is(#fDelN,#fDelY){min-height:34px!important;flex:none!important}\n  >.brand,>#studioMenu,>#appVer{display:none!important}\n  >*{order:0!important}\n  >.sp{flex:1 1 0!important;display:block!important;min-width:0!important}\n  >.setw{margin:0!important;flex:none!important}\n  #setBtn{display:flex!important;align-items:center!important;justify-content:center!important;padding:0!important;width:36px!important;height:40px!important;min-height:36px!important}\n  #setBtn svg{height:18px;width:18px}\n  >#savedAt:not([hidden]){color:#52544d!important;font:650 12px/1.3 \"SUIT Variable\",sans-serif!important}\n  >#fileBox:not([hidden]){\n   flex:0 1 auto!important;display:grid!important;width:auto!important;min-width:0!important;max-width:min(45vw,580px)!important;\n   grid-template-columns:minmax(0,1fr) 32px!important;align-items:center!important;\n   column-gap:10px!important;row-gap:1px!important;border:0!important;border-left:1px solid #c2c3be!important;\n   border-radius:0!important;height:auto!important;background:transparent!important;\n   padding:1px 0 1px 19px!important;margin:0!important;\n   :is(#fname,#finfo){grid-column:1!important;color:#1c1e19!important;overflow:hidden!important;min-width:0!important;width:100%!important;max-width:none!important;white-space:nowrap!important;text-overflow:ellipsis!important;line-height:1.3!important;text-align:left!important}\n   #fname{font-size:13px!important;font-weight:850!important}\n   #finfo{font-size:11.5px!important;color:#565853!important}\n   #fDel{grid-area:1/2/3/3!important;min-width:30px!important;min-height:32px!important}\n  }\n  #rooms09,#aiJump09{\n   appearance:none!important;border:0!important;box-shadow:none!important;background:none!important;\n   border-radius:0!important;cursor:pointer;display:flex!important;align-items:center!important;\n   min-width:0!important;flex:none!important;white-space:nowrap;gap:11px;height:50px!important;min-height:0!important;\n   padding:0!important;margin:0!important;color:#141612!important;text-shadow:none!important;\n   font:880 15px/1.2 \"SUIT Variable\",system-ui,sans-serif!important;letter-spacing:-.03em!important;\n   &:focus-visible{outline:2px solid #ed590f!important;outline-offset:-2px}\n  }\n  #rooms09{\n   img{width:86px!important;height:33px!important;filter:brightness(0);object-fit:contain}\n   i{width:7px;height:7px;border-radius:50%;background:#fe570b;margin-left:10px}\n   svg{transition:transform .17s ease}\n   &[aria-expanded=true] svg{transform:rotate(180deg)}\n   &[aria-expanded=true],&:hover{box-shadow:inset 0 -3px #ff5812!important}\n  }\n  #aiJump09{font-size:13.5px!important;gap:9px;padding:0 5px!important}\n  #aiJump09:before{content:'';width:5px;height:14px;background:#fa590f}\n  #aiJump09:hover{box-shadow:inset 0 -3px #ff5812!important}\n }\n #roomList09[hidden]{display:none!important}\n #roomList09{\n  --room-font:\"SUIT Variable\",system-ui,sans-serif;\n  position:fixed!important;inset:var(--top09,57px) auto auto var(--left09,12px)!important;\n  margin:0!important;padding:0!important;z-index:10050;color:#171915!important;\n  background:#f1f1ec!important;box-shadow:0 18px 45px #0004,0 4px 12px #0002!important;border:1px solid #191b17!important;\n  width:clamp(296px,20.5vw,352px)!important;box-sizing:border-box;border-radius:3px!important;overflow:hidden!important;\n  text-align:left!important;max-height:none!important;\n  font:760 15px/1.2 var(--room-font)!important;\n  &::backdrop{background:none;pointer-events:none}\n  .scroll09{\n    max-height:min(565px,100dvh - var(--top09,57px) - 18px);overflow-x:hidden;overflow-y:auto;\n    scrollbar-width:none;overscroll-behavior:contain;padding:0 10px 9px 0!important;scroll-padding-block:42px 8px;\n    -webkit-overflow-scrolling:touch;touch-action:pan-y\n  }\n  .scroll09::-webkit-scrollbar{display:none}\n  .track09{position:absolute;top:10px;right:0;bottom:10px;width:11px;background:linear-gradient(90deg,transparent 4px,#d7d7cf 4px 7px,transparent 7px);touch-action:none;cursor:pointer}\n  .track09 i{width:100%;display:block;background:linear-gradient(90deg,transparent 4px,#54564f 4px 7px,transparent 7px);border-radius:3px;cursor:grab}\n  .track09:hover i{background:linear-gradient(90deg,transparent 3px,#25261f 3px 8px,transparent 8px)}\n  .track09:active i{cursor:grabbing;background:linear-gradient(90deg,transparent 3px,#fb5b13 3px 8px,transparent 8px)}\n  .roomHead09{display:flex;align-items:center;justify-content:space-between;padding:0 15px 0 18px!important;\n   min-height:38px;position:sticky;top:0;z-index:2;background:#f1f1ec;color:#484b43;border-bottom:1px solid #171914}\n  .roomHead09 b{font:850 12px Menlo,monospace;letter-spacing:.08em}\n  .roomHead09 span{font:800 12px var(--room-font);color:#3c4037}\n  .roomHead09:first-child span{font:700 11px Menlo,monospace}\n  :is(.dest09,.apps09,.jumps09){padding:0 0 6px 6px!important}\n  .vtabs{\n   display:block!important;position:static!important;overflow:visible!important;border:none!important;\n   background:none!important;padding:0!important;margin:0!important;box-shadow:none!important;min-width:0!important;\n   min-height:0!important;height:auto!important;width:100%!important;max-width:none!important\n  }\n  .scroll09 :is(a,button,label[for=fileAdd]):not([hidden]){\n   display:flex!important;position:relative!important;align-items:center!important;justify-content:flex-start!important;\n   gap:0!important;box-sizing:border-box!important;cursor:pointer!important;\n   text-align:left!important;white-space:normal!important;\n   text-decoration:none!important;border:0!important;border-bottom:1px solid #17191528!important;\n   height:auto!important;min-height:43px!important;width:100%!important;max-width:none!important;min-width:0!important;\n   padding:7px 11px!important;margin:0!important;box-shadow:none!important;border-radius:0!important;\n   background:none!important;text-shadow:none!important;color:#1a1c18!important;\n   font:800 14.5px/1.3 var(--room-font)!important;letter-spacing:-.025em!important;\n   &::before{display:none!important}\n   &::after{content:attr(data-model09)!important;display:block!important;margin-left:auto!important;\n    padding-left:8px!important;color:#595a53!important;position:static!important;\n    font:650 11px/1.3 Menlo,monospace!important;letter-spacing:-.02em!important;background:none!important;\n    height:auto!important;width:auto!important;white-space:nowrap}\n   &:is(:hover,:focus-visible){background:#dfdfd8!important}\n   &:focus-visible{outline:2px solid #c95316!important;outline-offset:-2px!important}\n   &[aria-current=page]{\n     background:#1b1d19!important;color:#fffef7!important;\n     &::before{content:''!important;display:block!important;position:static!important;margin:0 9px 0 0!important;\n      height:8px!important;width:8px!important;border-radius:50%!important;background:#ff5b15!important}\n     &::after{font:850 12px var(--room-font)!important;color:#ff995e!important}\n   }\n  }\n  .scroll09 .apps09 :is(a,button,label[for=fileAdd])::after{content:'\u2197'!important;font-size:16px!important}\n  .scroll09 .jumps09 :is(a,button):not([hidden])::after{font-size:15px!important;color:#3b3f36!important}\n  .scroll09 .jumps09 [data-section09=\"#proAiDirForm\"]:not([hidden])::after{font-size:12px!important;color:#b13800!important}\n  .scroll09 .apps09 #supBtn:not([hidden]){color:#943107!important}\n  .scroll09 .vtabs .beta-tag{display:inline-block!important;background:transparent!important;border:1px solid #72766b!important;border-radius:2px!important;position:static!important;color:#494e42!important;padding:1px 4px!important;margin-left:7px!important;font:700 10px/1.3 Menlo,monospace!important}\n  .scroll09 .daw-prefix{display:inline!important}\n }\n @media(max-width:850px){\n  body #appView>header.top[data-rooms09]{\n   >#savedAt,#aiJump09{display:none!important}\n   gap:9px!important\n  }\n }\n @media(max-width:590px){\n  body #appView>header.top[data-rooms09]{\n   min-height:50px!important;gap:6px!important;padding:0 7px 0 11px!important;\n   #rooms09{min-height:48px!important;height:48px!important;font-size:13px!important;gap:6px}\n   #rooms09 i{margin-left:3px;width:5px;height:5px}\n   #rooms09 img{width:61px!important;height:24px!important}\n   #rooms09 svg{width:12px}\n   >#fileBox:not([hidden]){padding-left:9px!important;column-gap:1px!important;max-width:52vw!important;\n    #fname{font-size:12px!important}#finfo{font-size:10px!important}\n    #fDelQ:not([hidden]){position:fixed!important;top:55px!important;left:auto!important;right:9px!important;width:min(320px,100vw - 18px)!important;max-width:none!important}\n   }\n  }\n  #roomList09{width:min(380px,100vw - 16px)!important}\n  #roomList09 .scroll09{max-height:min(522px,100dvh - var(--top09,53px) - 14px)}\n  #roomList09 .scroll09 :is(a,button,label[for=fileAdd]):not([hidden]){min-height:46px!important}\n }\n @media(max-width:360px){\n  body #appView>header.top[data-rooms09]{\n   #rooms09 img{width:49px!important}#rooms09{font-size:12px!important}#rooms09 i{display:none}\n   #setBtn{width:30px!important}\n  }\n }\n @media(prefers-reduced-motion:no-preference){\n  #roomList09:not([hidden]){animation:slide09 .16s cubic-bezier(.18,.72,.24,1)}\n  @keyframes slide09{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}\n }\n}\n\n@layer workrooms{\n body:not([data-pg=master]) #appView>header.top[data-rooms09] :is(#fileBox,#aiJump09,#savedAt){display:none!important}\n body:not([data-pg=master]) #roomList09 .apps09 label[for=fileAdd],\n body:not([data-pg=master]):not([data-pg=quick]) #roomList09 .apps09 #demo2,\n #roomList09 .vtabs a>small,\n #roomList09 .vtabs a .ms-beta-tag,\n #roomList09 .apps09 :is(#btnOpenDesktopDl) .nav-tag{display:none!important}\n #roomList09 .vtabs.ms-vtabs a{flex:none!important}\n #roomList09 .dest09 .vtabs{transform:none!important;max-height:none!important}\n #roomList09 .dest09 .vtabs a>.daw-prefix{white-space:pre}\n #roomList09 .dest09 .vtabs a span:not(.beta-tag){font:inherit!important;color:inherit!important}\n #roomList09 .scroll09 .apps09 [hidden]{display:none!important}\n .ms-top[data-rooms09]{\n  height:52px!important;min-height:0!important;display:flex!important;flex-wrap:nowrap!important;align-items:center!important;justify-content:flex-start!important;\n  padding:0 2vw!important;column-gap:14px!important;background:#f5f5f2!important;box-shadow:none!important;border-bottom:1px solid #141615!important;\n  >.ms-brand{display:none!important}\n  >.ms-top-sp{display:block!important;flex:1}\n  >.ms-top-meta{flex:none!important;background:none!important}\n  #labLang{order:8!important;padding:0 9px!important;min-width:38px!important;height:32px!important;line-height:1.2!important;border-radius:2px!important;background:#171816!important;color:#fff!important}\n  .ms-top-pill{color:#383c34!important;font-size:11px!important;background:none!important;border-color:transparent!important}\n }\n .ms-top[data-rooms09] #rooms09{\n  appearance:none;border:0!important;background:none!important;display:flex!important;align-items:center!important;flex:none;gap:11px;cursor:pointer;\n  white-space:nowrap;color:#131611!important;margin:0;padding:0!important;font:850 15px/1.15 \"SUIT Variable\",system-ui,sans-serif!important;letter-spacing:-.03em;box-shadow:none!important;height:50px!important;\n  img{width:86px;filter:brightness(0)}\n  i{width:7px;height:7px;background:#ff5b16;border-radius:50%;margin-left:8px}\n  &[aria-expanded=true],&:hover{box-shadow:inset 0 -3px #ff5b16!important}\n  &[aria-expanded=true] svg{transform:rotate(180deg)}\n }\n .ms-topbar[data-rooms09] #btnStudioNav{\n  cursor:pointer;min-height:36px!important;\n  @media(pointer:coarse){min-height:42px!important}\n  &[aria-expanded=true]{box-shadow:inset 0 -3px #ff5b16!important}\n  &[aria-expanded=true] svg{transform:rotate(180deg)}\n }\n @media(max-width:700px){\n  .ms-top[data-rooms09]{height:50px!important;padding:0 11px!important;\n   >.ms-top-meta{display:none!important}\n   #rooms09{gap:7px;font-size:13px!important}\n   #rooms09 img{width:61px}\n  }\n }\n}\n"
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
 root.innerHTML='<style>'+":host{display:block;color:#0a0a0a;background:#f6f6f4;font:700 14px/1.2 SUIT,Arial,sans-serif;text-align:left;letter-spacing:-.025em;position:relative;padding:0 2vw;box-sizing:border-box;isolation:isolate}\n:host([hidden]),[hidden]{display:none}\n.cap,.bar,h1,nav{display:flex;align-items:center}\n.cap{gap:2vw;padding:1.7vw 0;border-bottom:1px solid}\nh1{font-size:clamp(48px,min(8.6vw,13.5svh),170px);height:1em;margin:0;gap:.065em;align-items:start}\nh1 img{display:block;max-width:53vw;height:100%}\ni{width:.325em;aspect-ratio:1;border-radius:50%;background:radial-gradient(#080808 0 7%,#ff5200 8% 31%,#080808 32%)}\n.model{align-self:flex-end;line-height:1.18;letter-spacing:-.035em}\n.model strong{display:block;font-size:clamp(15px,1.5vw,28px);letter-spacing:-.05em;font-weight:900}\n.stamp{align-self:stretch;margin-left:auto;position:relative;width:20vw;isolation:isolate;background:#ff5404}\n.stamp img{position:absolute;width:100%;height:100%;object-fit:cover;filter:grayscale(1) contrast(1.1);mix-blend-mode:multiply}\n.stamp b{position:absolute;right:5%;top:4%;color:white;font:900 min(5.6vw,9svh)/1 Arial,sans-serif;letter-spacing:-.1em}\n.bar{gap:1.6vw;min-height:48px}\n.home{display:flex;align-items:center;flex-shrink:0}\n.home img{display:block;width:66px;filter:brightness(0)}\n.index{font:700 12px monospace;white-space:nowrap}\nnav{gap:1.4vw;overflow-x:auto;scrollbar-width:none;min-width:0}\nbutton{padding:0;border:none;background:none;color:inherit;cursor:pointer;font:inherit;font-weight:800;letter-spacing:inherit;white-space:nowrap;min-height:38px}\nbutton:focus-visible,a:focus-visible{outline:2px solid #ae3800;outline-offset:-2px}\nbutton:hover{color:#ac3600}\nbutton:disabled{opacity:.5;cursor:default}\n.fold{margin-left:auto}\n.fold:before{display:inline-block;content:\"\";width:8px;height:8px;border-radius:50%;background:#ff5200;margin-right:7px}\n:host([data-compact]:not([data-moving])) .cap{display:none}\n:host([data-moving]){overflow:clip;overflow-anchor:none}\n:host([data-moving]:not([data-standby])) .bar{position:absolute;bottom:0;left:2vw;right:2vw;background:#f6f6f4}\n@media(max-width:620px){\n :host([data-moving]:not([data-standby])) .bar{left:3.5vw;right:3.5vw}\n}\n:host([data-compact]) .bar{min-height:34px;font-size:12px}\n:host([data-compact]) button{min-height:34px}\n:host([data-compact]) .home img{width:54px}\n@media(max-width:900px){\n .cap{padding-block:2.5vw}.stamp{width:16vw}.model{font-size:11px}.model strong{font-size:1.7vw}\n .bar{font-size:12px;gap:2vw;min-height:42px}nav{gap:16px}.home img{width:54px}.index{display:none}\n}\n@media(max-width:620px){\n :host{padding:0 3.5vw}h1{font-size:10vw}h1 img{max-width:69vw}.cap{display:grid;grid-template-columns:auto 20vw;gap:7px 1vw;padding-block:14px 10px}\n .model{display:flex;gap:7px;align-items:center}.model strong{font-size:12px}.stamp{grid-column:2;grid-row:1/3;width:100%}.stamp b{font-size:8vw}\n .home img,:host([data-compact]) .home img{width:46px}.bar{gap:12px}.fold:before{display:none}nav{gap:13px}.fold{font-size:11px}\n}\n/* Leave the original power callout its full footprint in standby. */\n:host([data-standby]){padding-left:388px;min-height:180px;display:flex;flex-direction:column;justify-content:center}\n:host([data-standby][hidden]){display:none}\n:host([data-standby]) .cap{flex-wrap:wrap;gap:10px;padding:18px 0}\n:host([data-standby]) h1{font-size:min(8vw,11svh,calc((98vw - 390px) / 5.6))}\n:host([data-standby]) .stamp{position:absolute;inset:0 auto 0 0;width:374px}\n:host([data-standby]) .stamp b{display:none}\n:host([data-standby]) .bar{gap:12px}\n:host([data-standby]) nav{display:none}\n@media(max-width:720px){\n :host([data-standby]){padding:180px 3.5vw 0}\n :host([data-standby]) .stamp{top:0;width:100%;height:180px}\n :host([data-standby]) .cap{display:flex;flex-wrap:wrap;padding:12px 0;gap:6px}\n :host([data-standby][data-compact]:not([data-moving])) .cap{display:none}\n :host([data-standby]) h1{font-size:10vw}\n}\n:host([data-moving][data-standby]) .cap{overflow:hidden}\n:host([data-rooms09]:not([data-standby])) .bar{display:none}\n:host([data-rooms09][data-compact]:not([data-standby]):not([data-moving])){padding-block:0;min-height:0;height:auto;border:none}\n"+'</style><div class="cap"><h1><img alt=""><i></i></h1><div class="model"><strong></strong><span></span></div><div class="stamp" aria-hidden="true"><img alt=""><b></b></div></div><div class="bar"><a class="home"><img alt="Master Studio"></a><div class="index"></div><nav></nav><button class="fold" type="button"></button></div>'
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
 // Keep the native links, listeners and file actions in one shared navigation.
function installWorkrooms({app,daw,lab,find,folio,ordered,syncHeight,visibility}){
 const top=find(app?'#appView>header.top':lab?'.ms-top':'.ms-topbar')
 const room=()=>lab?'lab':daw?'daw':document.body.dataset.pg
 const names09={
  intro:['작업실','Workrooms'],board:['게시판','Community'],help:['도움말','Field Guide'],
  daw:['DAW','DAW'],quick:['퀵 마스터','Quick Master'],master:['프로 마스터링','Pro Mastering'],
  lab:['음원 복원','Restoration'],analyze:['곡 분석','Analysis'],tools:['오디오 도구','Audio Tools'],
  stems:['MIXBOX','MIXBOX'],lyric:['리릭비디오','Lyric Video']
 }
 const rootPath=lab?'../../':daw?'../':'./'
 const branded=()=>['help','board','intro'].includes(room())
 const hero=()=>find('#studioHome')?.shadowRoot
 const board=()=>find('#studioBoard')?.shadowRoot
 const brandRoot=()=>room()==='board'?board():room()==='intro'?hero():find('#guideHeader')
 const bar=folio?.shadowRoot
 if(!top||!bar||top.querySelector('#rooms09'))return
 const toggle=daw?find('#btnStudioNav'):document.createElement('button'),quick=document.createElement('button'),menu=document.createElement('div')
 if(!daw)toggle.id='rooms09'
 toggle.type=quick.type='button'
 toggle.setAttribute('aria-controls','roomList09')
 toggle.setAttribute('aria-expanded','false')
 if(!daw)toggle.innerHTML='<img src="'+rootPath+'intro/v8/logo.svg" alt="Master Studio"><i></i><span></span><svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16"><path d="m3 6 5 5 5-5" stroke="currentColor" fill="none" stroke-width="1.8"/></svg>'
 quick.id='aiJump09';quick.translate=false
 menu.id='roomList09';menu.hidden=true
 menu.innerHTML='<div class="scroll09"><div class="roomHead09"><b>WORKROOMS</b><span>03 / 08</span></div><div class="dest09"></div><div class="roomHead09"><b>MS-9000</b><span></span></div><div class="jumps09"></div><div class="roomHead09"><b>STUDIO</b><span></span></div><div class="apps09"></div></div><div class="track09" aria-hidden="true"><i></i></div>'
 const scroller=menu.querySelector('.scroll09'),track=menu.querySelector('.track09'),thumb=track.firstChild
 const nav=lab?top.querySelector('.ms-vtabs'):daw?document.createElement('nav'):top.querySelector('nav.vtabs')
 const extra=lab?[...top.querySelectorAll('.ms-top-meta > :is(a,button)')]:daw?[]:[...top.querySelectorAll(':scope>label[for=fileAdd],:scope>#demo2,:scope>#supBtn,:scope>#boardBtn,:scope>#guidePopBtn,:scope>a[href="#help"]')]
 if(daw){
  const old=find('#studioNavPopover')
  // The DAW adds its download and licence actions after the workroom links.
  for(const item of old.querySelectorAll('a,button')){
   if(item.matches('a.current,a[href="../lab/"]')||['intro',...ordered].includes(item.hash?.slice(1)))nav.append(item)
   else extra.push(item)
  }
  toggle.removeAttribute('aria-haspopup')
 }
 if(daw||lab){
  nav.classList.add('vtabs')
  nav.querySelectorAll('a').forEach(a=>{
   a.dataset.v=a.hash.slice(1)||(a.getAttribute('aria-current')==='page'?room():daw?'lab':'daw')
   a.removeAttribute('role')
  })
  extra.forEach(el=>el.removeAttribute('role'))
  if(lab){
   const help=document.createElement('a')
   help.href='../../#help';help.dataset.guide09='';extra.push(help)
  }
 }
 const models={intro:'HOME',daw:'KX-16',quick:'MS-9000 MINI',master:'MS-9000',lab:'LAB',analyze:'SA-7',tools:'TE-4',stems:'2 DECK',lyric:'MV-1'}
 const en=()=>document.documentElement.lang==='en'
 const active=()=>Object.hasOwn(names09,room())
 const list=()=>[...scroller.querySelectorAll('button:not(:disabled),a[href],label[tabindex]')].filter(e=>e.getClientRects().length)
 function labels(){
  const english=en()
  const key=room(),name=names09[key][+english],ix=ordered.indexOf(key)
  menu.dataset.room=key
  if(!daw)toggle.querySelector('span').textContent=name
  if(lab)menu.querySelector('[data-guide09]').textContent=english?'Help':'도움말'
  if(app)quick.hidden=key!=='master'
  toggle.title=english?'Switch workroom or jump to equipment':'작업실 이동 · 장비 바로가기'
  toggle.setAttribute('aria-label',name+', '+toggle.title)
  scroller.setAttribute('aria-label',toggle.title)
  scroller.setAttribute('role','navigation')
  quick.textContent=english?'AI Director':'AI 디렉터'
  const names=menu.querySelectorAll('.roomHead09 span')
  names[0].textContent=ix<0?key.toUpperCase():String(ix+1).padStart(2,'0')+' / 08'
  menu.querySelectorAll('.roomHead09 b')[1].textContent=branded()?'INDEX':models[key]
  names[1].textContent=branded()?(english?'On this page':'페이지 바로가기'):(english?'Console sections':'장비 바로가기')
  names[2].textContent=english?'Session & help':'작업 · 지원'
  nav.querySelectorAll('a[data-v]').forEach(a=>{
   const here=key===a.dataset.v
   if(here)a.setAttribute('aria-current','page')
   else a.removeAttribute('aria-current')
   a.dataset.model09=here?(english?'Current':'현재'):models[a.dataset.v]||''
  })
 }
 function scrollMark(){
  const h=scroller.clientHeight,t=scroller.scrollHeight
  track.hidden=t<=h+1
  if(!track.hidden){
   const len=Math.max(25,track.clientHeight*h/t)
   thumb.style.height=len+'px'
   thumb.style.transform='translateY('+((track.clientHeight-len)*scroller.scrollTop/(t-h))+'px)'
  }
 }
 function close(back=false){
  if(menu.hidden)return
  if(menu.hidePopover&&menu.matches(':popover-open'))menu.hidePopover()
  menu.hidden=true
  toggle.setAttribute('aria-expanded','false')
  if(back)toggle.focus({preventScroll:true})
 }
 function goToDirector(){
  const ctrl=find('#pgMaster [data-jump="#proAiDirForm"]')
  if(ctrl)ctrl.click()
  else find('#proAiDirForm').scrollIntoView({block:'center'})
  requestAnimationFrame(()=>{
   const t=find('#pgMaster .pro-aidir-bar'),jump=find('#pgMaster [data-jump="#proAiDirForm"]')?.parentElement
   if(!t||!t.getClientRects().length)return
   const gap=(jump?.offsetHeight||44)+(getComputedStyle(top).position==='sticky'?top.offsetHeight:0)+16
   window.scrollTo({top:Math.max(0,scrollY+t.getBoundingClientRect().top-gap),behavior:'instant'})
  })
 }
 function build(){
  labels()
  const jumps=menu.querySelector('.jumps09')
  jumps.replaceChildren()
  const add=(label,fn,idx,key)=>{
   const button=document.createElement('button')
   button.type='button';button.textContent=label;button.dataset.model09=idx;button.dataset.section09=key;button.translate=false
   button.onclick=()=>{close(true);fn()}
   jumps.append(button)
  }
  if(branded()){
   const scope=brandRoot()
   const links=room()==='intro'?scope.querySelectorAll('#menu nav a'):(room()==='help'?find('#helpView'):scope).querySelectorAll('.fp-index a,.fp-index button:not([hidden]),.fp-links a')
   for(const item of links){
    const name=item.textContent.trim().replace(/\s+/g,' ').replace(/^(\d\d)(?=[가-힣A-Za-z])/,'$1  ')
    if(name&&!item.hasAttribute('aria-current'))add(name,()=>item.click(),'↓',item.getAttribute('href')||item.dataset.go||'page')
   }
   if(room()==='intro')add(en()?'Full menu':'전체 메뉴',()=>scope.querySelector('#burger').click(),'↗','menu')
   return
  }
  visibility()
  const action=()=>add(quick.textContent,goToDirector,'AI','#proAiDirForm')
  let inserted=false
  for(const btn of bar.querySelectorAll('nav button[data-target]')){
   if(btn.dataset.target==='#m5'){action();inserted=true}
   if(btn.disabled||btn.hidden)continue
   add(btn.textContent,()=>btn.click(),'↓',btn.dataset.target)
  }
  if(room()==='master'&&!inserted)action()
  const fold=bar.querySelector('.fold')
  add(fold.textContent,()=>fold.click(),'','title')
  const index=document.createElement('a')
  index.href=bar.querySelector('a.home').getAttribute('href')
  index.textContent='Studio Index';index.dataset.model09='↗';index.translate=false
  jumps.append(index)
 }
 function place(){
  if(menu.hidden)return
  const r=toggle.getBoundingClientRect()
  if(r.bottom<=0||r.top>=innerHeight){close();return}
  menu.style.setProperty('--top09',Math.round(r.bottom+6)+'px')
  menu.style.setProperty('--left09',Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,r.left))+'px')
  scrollMark()
 }
 function show(last=false){
  if(!active()||!menu.hidden)return
  if(daw){find('#studioPrefsPopover')?.classList.remove('open');find('#masterHandoffPopover')?.classList.remove('open')}
  if(app&&!find('#setPop').hidden)find('#setBtn').click()
  build()
  menu.hidden=false
  if(menu.showPopover)menu.showPopover()
  toggle.setAttribute('aria-expanded','true')
  place()
  const first=last?list().at(-1):list()[0]
  scroller.scrollTop=last?scroller.scrollHeight:0
  first?.focus({preventScroll:true});scrollMark()
 }
 let placed='',observed=null
 const reattach=new MutationObserver(()=>{if(branded()&&!toggle.isConnected)mount()})
 function mount(){
  const key=room()
  if(!active())return
  if(placed===key&&toggle.isConnected)return
  close()
  if(!menu.isConnected){
   menu.querySelector('.dest09').append(nav)
   menu.querySelector('.apps09').append(...extra)
   document.body.append(menu)
   if(menu.showPopover)menu.setAttribute('popover','manual')
   if(app)top.querySelector('.setw').before(quick)
  }
  top.toggleAttribute('data-rooms09',!branded())
  folio.toggleAttribute('data-rooms09',!branded())
  if(branded()){
   const scope=brandRoot()
   if(!scope)return
   if(observed!==scope){reattach.disconnect();reattach.observe(scope,{childList:true,subtree:true});observed=scope}
   const host=scope.querySelector(key==='intro'?'.margins':'.fp-bar')
   if(!host)return
   if(!scope.querySelector('style[data-nav09]')){
    const sheet=document.createElement('style')
    sheet.dataset.nav09=''
    sheet.textContent="/* Shared graphic controls on the home, community and field guide surfaces. */\n.fp-bar:has(#rooms09){display:flex!important;height:54px!important;min-height:0!important;align-items:center!important;justify-content:space-between!important;padding:0!important;gap:5px!important;flex-wrap:nowrap!important}\n.fp-bar:has(#rooms09)>:is(.fp-logo,.fp-links){display:none!important}\n.fp-bar:has(#rooms09)>.fp-side{gap:16px!important;flex-wrap:nowrap!important;margin-left:auto!important}\n.fp-bar:has(#rooms09)>.fp-side :is(.fp-lang,.fp-back){font-size:14px!important}\n:is(.margins,.fp-bar) #rooms09{background:none!important;border:0!important;padding:0!important;border-radius:0!important;box-shadow:none!important;color:#141614!important;display:inline-flex!important;align-items:center;justify-content:flex-start;gap:10px;height:52px;cursor:pointer;font:870 15px/1.1 SUIT,system-ui,sans-serif!important;white-space:nowrap;letter-spacing:-.035em;pointer-events:auto;flex:none}\n:is(.margins,.fp-bar) #rooms09 img{width:86px;filter:brightness(0)}\n:is(.margins,.fp-bar) #rooms09 i{width:7px;height:7px;background:#fe570b;border-radius:50%;margin-left:8px}\n:is(.margins,.fp-bar) #rooms09[aria-expanded=true] svg{transform:rotate(180deg)}\n:is(.margins,.fp-bar) #rooms09[aria-expanded=true],.fp-bar #rooms09:hover{box-shadow:inset 0 -3px #ff5b18!important}\n.margins #rooms09{position:absolute;top:-14px;right:58px;height:44px;color:inherit!important;gap:7px;font-size:clamp(13px,1vw,19px)!important}\n.margins #rooms09 :is(i,img){display:none}\n@media(max-width:700px){\n .margins #rooms09{right:auto;left:0;top:-5vw;font-size:12px!important}\n .fp-bar #rooms09 img{width:60px}\n .fp-bar #rooms09{font-size:13px!important;gap:7px;height:48px}\n .fp-bar #rooms09 i{margin-left:0;width:5px;height:5px}\n .fp-bar:has(#rooms09){height:50px!important}\n .fp-bar:has(#rooms09)>.fp-side{gap:10px!important}\n .fp-bar:has(#rooms09)>.fp-side :is(.fp-lang,.fp-back){font-size:12px!important}\n}\n@media(max-width:365px){\n .fp-bar #rooms09 img{width:51px}\n .fp-bar #rooms09{font-size:12px!important;gap:5px}\n .fp-bar:has(#rooms09)>.fp-side{gap:6px!important}\n .fp-bar:has(#rooms09)>.fp-side .fp-back b{display:none!important}\n}\n"
    scope.append(sheet)
   }
   host.prepend(toggle)
  }else if(!daw){
   reattach.disconnect()
   observed=null
   top.prepend(toggle)
  }else{
   syncHeight()
  }
  placed=key
  labels()
 }
 toggle.onclick=e=>{if(daw)e.stopPropagation();menu.hidden?show():close(true)}
 quick.onclick=()=>{close();goToDirector()}
 toggle.addEventListener('keydown',e=>{
  if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();show(e.key==='ArrowUp')}
 })
 menu.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return}
  const items=list(),idx=items.indexOf(document.activeElement),k=e.key
  if(k==='Tab'&&((idx===0&&e.shiftKey)||(idx===items.length-1&&!e.shiftKey))){
    e.preventDefault();close(true)
    if(!e.shiftKey){
     const next=branded()?brandRoot()?.querySelector('.fp-lang,#lang'):quick.offsetWidth?quick:find(lab?'#labLang':daw?'#btnStudioPrefs':'#setBtn')
     next?.focus()
    }
    return
  }
  if(k==='Enter'&&e.target.tagName==='LABEL')return
  if(!['ArrowDown','ArrowUp','Home','End','PageUp','PageDown'].includes(k))return
  e.preventDefault()
  const step=Math.max(1,Math.floor(scroller.clientHeight/45)-1)
  const to={ArrowUp:idx-1,ArrowDown:idx+1,Home:0,End:items.length-1,PageUp:idx-step,PageDown:idx+step}[k]
  const next=items[Math.max(0,Math.min(to,items.length-1))]
  next?.focus({preventScroll:true});next?.scrollIntoView({block:'nearest',behavior:'instant'})
 })
 menu.addEventListener('click',e=>{
  if(e.target.closest('.apps09 a,.apps09 button,.apps09 label,.dest09 a,.jumps09 a'))close(false)
 })
 const outside=e=>{if(!menu.hidden&&!menu.contains(e.target)&&!e.composedPath().includes(toggle))close(false)}
 document.addEventListener('pointerdown',outside,true)
 document.addEventListener('focusin',outside,true)
 document.addEventListener('click',outside,true)
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){close(true);e.stopPropagation()}},true)
 scroller.addEventListener('scroll',scrollMark,{passive:true})
 let offset=0
 function scrub(e){
  const range=track.clientHeight-thumb.offsetHeight
  if(range>0)scroller.scrollTop=(e.clientY-track.getBoundingClientRect().top-offset)*(scroller.scrollHeight-scroller.clientHeight)/range
 }
 track.addEventListener('pointerdown',e=>{
  if(e.button!==0||!e.isPrimary)return
  e.preventDefault()
  offset=e.target===thumb?e.clientY-thumb.getBoundingClientRect().top:thumb.offsetHeight/2
  track.setPointerCapture(e.pointerId)
  scrub(e)
 })
 track.addEventListener('pointermove',e=>{if(track.hasPointerCapture(e.pointerId))scrub(e)})
 new ResizeObserver(scrollMark).observe(scroller)
 // When the DAW title collapses, its trigger travels with the transport bar.
 if(daw)new ResizeObserver(place).observe(folio)
 addEventListener('resize',place,{passive:true})
 addEventListener('scroll',place,{passive:true})
 addEventListener('route',()=>{close(false);queueMicrotask(mount)})
 new MutationObserver(mount).observe(document.body,{attributes:true,attributeFilter:['data-pg']})
 new MutationObserver(()=>{if(active()){mount();labels();if(!menu.hidden){build();place()}}}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 new MutationObserver(()=>{if(!menu.hidden)build()}).observe(folio,{attributes:true,attributeFilter:['data-compact']})
 mount()
}

 render()
 installWorkrooms({app,daw,lab,find,folio:mount,ordered:paths,syncHeight,visibility})
})()
