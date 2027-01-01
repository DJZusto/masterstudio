/**
 * MASTER STUDIO Next-Gen AI DAW — Pro Companion Modules
 * Wires:
 *   1. 6-Engine Virtual Instrument Suite + Interactive Piano Roll + 16-Step Drum Sequencer + 25-Key Keyboard
 *   2. Interactive Draggable 8-Band Parametric EQ + VCA/FET/Opto/Tube Comp + 4x SAT Rack
 *   3. True 3D Orbit Camera Panning Stage (Drag background/listener to orbit Yaw/Pitch without changing sound)
 *   4. Right-Click Track Context Menu + Animated 3-Step Watch Mode («체인 AI 조율 — 보면서»)
 *   5. «믹스 다 해줘» Full Auto-Mix w/ Elapsed Time & 1-Click Pre-Mix Restore
 *   6. 5 Color Themes, Interactive Lyrics Ribbon (Click Play / DblClick Edit), Clip Gain Drag, Snap Grid, Bounce Modal (Cmd+B)
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  const SYNTH = window.MS_SYNTH;
  if (!QA || !SYNTH) return;
  const { engine, ai, ui } = QA;
  const $ = (id) => document.getElementById(id);

  // Module State
  const pro = {
    viEngineId: 'analog_poly',
    viPresetIdx: 0,
    viView: 'piano', // piano | drum
    midiNotes: SYNTH.createDefaultMidiNotes(),
    drumPattern: JSON.parse(JSON.stringify(SYNTH.DRUM_PATTERNS.pop)),
    drumSwing: 12,
    snapDiv: 8, // 0(off), 4, 8, 16
    orbitYaw: 0,    // degrees (-180..180)
    orbitPitch: 34, // degrees (10..78)
    lastAutoMixSnapId: null,
    ctxTrackId: null,
    watchTimer: null,
  };

  // =========================================================================
  // 1. 5 STUDIO COLOR THEMES, SNAP GRID, FIT ALL, BOUNCE MODAL (Cmd+B)
  // =========================================================================
  if ($('selTheme')) {
    $('selTheme').onchange = (e) => {
      document.body.dataset.theme = e.target.value;
      QA.showToast('테마 변경: ' + e.target.options[e.target.selectedIndex].text);
    };
  }

  if ($('selSnapGrid')) {
    $('selSnapGrid').onchange = (e) => {
      const v = e.target.value;
      if (v === 'off') { ui.snapGrid = false; pro.snapDiv = 0; }
      else { ui.snapGrid = true; pro.snapDiv = parseInt(v, 10); }
    };
  }

  if ($('btnFitAll')) {
    $('btnFitAll').onclick = () => {
      const wrap = $('timelineWrap');
      if (!wrap) return;
      ui.scrollSec = 0;
      ui.pxPerSec = Math.max(24, Math.min(260, (wrap.clientWidth - 20) / Math.max(4, engine.duration)));
      $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
      QA.showToast('전체 곡 보기 (Z)');
    };
  }

  // Bounce Modal (Cmd/Ctrl+B)
  const syncBounceFormatUi = () => {
    const isMp3 = $('selBounceBits')?.value === 'mp3';
    if ($('chkBounceDither')) {
      $('chkBounceDither').disabled = isMp3;
      if ($('chkBounceDither').parentElement) $('chkBounceDither').parentElement.style.opacity = isMp3 ? '0.45' : '';
    }
    if ($('btnRunBounce')) {
      const en = ui.lang === 'en';
      $('btnRunBounce').textContent = isMp3
        ? (en ? 'Bounce MP3' : 'MP3 바운스 실행')
        : (en ? 'Bounce WAV' : 'WAV 바운스 실행');
    }
  };
  if ($('selBounceBits')) $('selBounceBits').onchange = syncBounceFormatUi;
  const openBounce = () => { syncBounceFormatUi(); $('bounceModal')?.classList.add('open'); };
  if ($('btnOpenBounce')) $('btnOpenBounce').onclick = openBounce;
  if ($('btnCloseBounce')) $('btnCloseBounce').onclick = () => $('bounceModal').classList.remove('open');
  $('btnCancelBounce').onclick=$('btnCloseBounce').onclick;
  $('btnRunBounce').onclick=async () => {
    const scope=$('selBounceScope').value, bitsRaw=$('selBounceBits').value;
    const isMp3 = bitsRaw === 'mp3';
    const bits = isMp3 ? 'mp3' : Number(bitsRaw);
    const ext = isMp3 ? 'mp3' : 'wav';
    const lufsRaw=$('selBounceLufs') ? $('selBounceLufs').value : 'none';
    const targetLufs=lufsRaw && lufsRaw !== 'none' ? Number(lufsRaw) : null;
    const dither=!isMp3 && ($('chkBounceDither') ? !!$('chkBounceDither').checked : (bits === 16));
    const bounceOpts=isMp3 ? { format: 'mp3', kbps: 320, targetLufs } : { targetLufs, dither };
    const sel=engine.getTrack(engine.selectedTrackId);
    let jobs=[[null,null,`MASTER_STUDIO_DAW_MIX.${ext}`]];
    if (scope==='mixbus') jobs=[[null,'MixBus 1',`MASTER_STUDIO_DAW_BUS.${ext}`]];
    if (['Drums Bus','Bass Bus','Vocal Bus','Inst Bus'].includes(scope)) jobs=[[null,scope,`MASTER_STUDIO_DAW_${scope.replace(/\s+/g,'_')}.${ext}`]];
    if (scope==='selected_stem') jobs=sel?[[sel.id,null,`STEM_${sel.name}.${ext}`]]:[];
    if (scope==='all_stems') jobs=engine.tracks.map((t,i)=>[t.id,null,`STEM_${i+1}_${t.name}.${ext}`]);
    if (!jobs.length) return QA.showToast('먼저 트랙을 선택해 주세요.');
    const tailFrames=engine.includeBounceTail?engine.bounceTailFrames():0;
    $('btnRunBounce').disabled=true;
    try {
      for (const job of jobs) {
        if (!$('bounceModal').classList.contains('open') || !await QA.bounceFile(...job,bits,tailFrames,bounceOpts)) return;
      }
      $('btnCloseBounce').click();
    } finally { $('btnRunBounce').disabled=false; }
  };

  // =========================================================================
  // 2. INTERACTIVE CLIP GAIN LINE DRAG ON TIMELINE (±24 dB)
  // =========================================================================
  (function bindClipGainDrag() {
    const canvas = $('timelineCanvas');
    if (!canvas) return;
    let draggingGain = false, startY = 0, startDb = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.altKey) return; // Alt+Drag vertically on timeline adjusts Clip Gain ±24 dB
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t || !t.clips.length) return;
      e.preventDefault();
      draggingGain = true;
      startY = e.clientY;
      startDb = t.clips[0].gainDb || 0;
    });
    window.addEventListener('pointermove', (e) => {
      if (!draggingGain) return;
      const next = Math.max(-24, Math.min(24, startDb + (startY - e.clientY) * 0.25));
      engine.setSelectedClipGain(next);
      if ($('clipGainReadout')) $('clipGainReadout').textContent = (next >= 0 ? '+' : '') + next.toFixed(1) + ' dB';
    });
    window.addEventListener('pointerup', () => {
      if (draggingGain) {
        draggingGain = false;
        engine.pushHistory('Clip Gain Adjust');
        QA.refreshAllDiagnostics();
      }
    });
  })();

  // =========================================================================
  // 3. INTERACTIVE LYRICS RIBBON (Click -> Play Phrase, DblClick -> Inline Edit)
  // =========================================================================
  function renderLyricChips() {
    const box = $('lyricChips');
    if (!box) return;
    box.innerHTML = '';
    for (const l of engine.lyrics) {
      const chip = document.createElement('span');
      chip.className = 'lyr-chip';
      chip.title = '클릭: 해당 구간 바로 재생 · 더블클릭: 가사 직접 수정';
      chip.textContent = `${l.start.toFixed(1)}s · ${l.text}`;
      chip.onclick = () => {
        engine.playRange(l.start, l.end);
        QA.showToast(`가사 구간 재생: "${l.text}"`);
      };
      chip.ondblclick = (e) => {
        e.stopPropagation();
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = l.text;
        inp.style.cssText = 'height:19px;font-size:10.5px;background:#090b10;color:var(--gold);border:1px solid var(--gold);border-radius:3px;padding:0 5px;width:190px;';
        chip.replaceWith(inp);
        inp.focus(); inp.select();
        const done = (save) => {
          if (save && inp.value.trim()) l.text = inp.value.trim();
          renderLyricChips();
        };
        inp.onkeydown = (ke) => { if (ke.key === 'Enter') done(true); if (ke.key === 'Escape') done(false); };
        inp.onblur = () => done(true);
      };
      box.appendChild(chip);
    }
  }
  if ($('btnAddLyric')) {
    $('btnAddLyric').onclick = () => {
      const t0 = Number(engine.getCurrentTime().toFixed(1));
      engine.lyrics.push({ id: 'l_' + Date.now(), start: t0, end: Math.min(engine.duration, t0 + 3.0), text: document.body.dataset.lang==='en'?'New lyric (double-click to edit)':'새 가사 구간 (더블클릭 편집)' });
      engine.lyrics.sort((a, b) => a.start - b.start);
      renderLyricChips();
      QA.showToast(`${t0}초 위치에 가사 구간을 추가했어요.`);
    };
  }

  // =========================================================================
  // 4. «믹스 다 해줘» FULL AUTO-MIX + 1-CLICK REVERT
  // =========================================================================
  if ($('btnFullAutoMix')) {
    $('btnFullAutoMix').onclick = () => {
      const rep = ai.runFullAutoMix();
      pro.lastAutoMixSnapId = rep.preSnapId;
      if ($('autoMixTime')) $('autoMixTime').textContent = `${rep.elapsedSec}초 완료`;
      if ($('btnRevertAutoMix')) $('btnRevertAutoMix').disabled = false;
      if (engine.playing) engine.restartPlayback();
      QA.renderTrackHeaders();
      QA.renderMixer();
      QA.renderInserts();
      QA.refreshAllDiagnostics();
      renderEq8Canvas();
      QA.showToast(`«AI 믹스를 마쳤습니다 (${rep.elapsedSec}초 · ${rep.appliedCount}단계)» TP ${rep.after.tp} dBTP`);
    };
  }
  if ($('btnRevertAutoMix')) {
    $('btnRevertAutoMix').onclick = () => {
      if (pro.lastAutoMixSnapId && engine.loadSnapshot(pro.lastAutoMixSnapId)) {
        if (engine.playing) engine.restartPlayback();
        QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts(); QA.refreshAllDiagnostics();
        renderEq8Canvas();
        if ($('autoMixTime')) $('autoMixTime').textContent = '원복 완료';
        QA.showToast('AI 믹스 직전 원본 상태로 100% 되돌렸어요.');
      }
    };
  }

  // =========================================================================
  // 5. RIGHT-CLICK TRACK CONTEXT MENU & STEP-BY-STEP WATCH MODE («보면서»)
  // =========================================================================
  function openTrackContextMenu(trackId, x, y) {
    pro.ctxTrackId = trackId;
    const menu = $('trkCtxMenu');
    if (!menu) return;
    menu.style.left = Math.min(window.innerWidth - 230, x) + 'px';
    menu.style.top = Math.min(window.innerHeight - 190, y) + 'px';
    menu.classList.add('open');
  }
  window.addEventListener('click', () => $('trkCtxMenu')?.classList.remove('open'));

  function runTrackWatchMode(trackId) {
    const plan = ai.buildTrackWatchPlan(trackId);
    if (!plan.length) return;
    const banner = $('watchBanner');
    const txt = $('watchBannerText');
    if (banner) banner.classList.add('active');
    clearInterval(pro.watchTimer);
    let idx = 0;
    function execStep() {
      if (idx >= plan.length) {
        clearInterval(pro.watchTimer);
        if (txt) txt.textContent = '보면서 AI 체인 조율 완료 — 모든 단계가 되돌릴 수 있는 인서트로 기록되었습니다.';
        return;
      }
      const st = plan[idx++];
      if (txt) txt.textContent = `${st.title} — ${st.reason}`;
      ai.applyAndVerify(trackId, st.plugin, st.patch, 'watch_step_' + st.step);
      if (engine.playing) engine.restartPlayback();
      QA.renderTrackHeaders(); QA.renderInserts(); QA.refreshAllDiagnostics();
      renderEq8Canvas();
    }
    execStep();
    pro.watchTimer = setInterval(execStep, 650);
  }
  if ($('btnStopWatch')) $('btnStopWatch').onclick = () => { clearInterval(pro.watchTimer); $('watchBanner').classList.remove('active'); };

  document.querySelectorAll('#trkCtxMenu button').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      $('trkCtxMenu').classList.remove('open');
      const id = pro.ctxTrackId || engine.selectedTrackId;
      const act = btn.dataset.ctx;
      if (act === 'watch') runTrackWatchMode(id);
      else if (act === 'guide') {
        document.querySelector('[data-btab="guide"]')?.click();
        QA.toggleBottom(true);
      } else if (act === 'freeze') {
        Promise.resolve(engine.toggleTrackFreezeAsync ? engine.toggleTrackFreezeAsync(id) : engine.toggleTrackFreeze(id)).then((frozen) => {
          QA.renderTrackHeaders(); QA.renderMixer(); QA.refreshAllDiagnostics();
          QA.showToast(frozen ? '트랙 프리즈 완료 (EQ·컴프·4×SAT 완전 정합 · CPU 절감)' : '트랙 프리즈 해제 (실시간 편집 복원)');
        });
      } else if (act === 'link') {
        engine.toggleTrackLink(id); QA.renderTrackHeaders();
      } else if (act === 'dup') {
        engine.duplicateTrack(id); QA.buildWaveCache(); QA.renderTrackHeaders(); QA.renderMixer();
      }
    };
  });

  // =========================================================================
  // 6. INTERACTIVE 8-BAND PARAMETRIC EQ + COMP TOPOLOGY + SAT RACK
  // =========================================================================
  const eqFreqToX = (f, w) => (Math.log10(Math.max(20, Math.min(20000, f)) / 20) / Math.log10(1000)) * (w - 28) + 14;
  const eqXToFreq = (x, w) => 20 * Math.pow(1000, Math.max(0, Math.min(1, (x - 14) / Math.max(1, w - 28))));
  const eqDbToY = (db, h) => h / 2 - (Math.max(-12, Math.min(12, db)) / 12) * (h * 0.40);
  const eqYToDb = (y, h) => Math.max(-12, Math.min(12, ((h / 2 - y) / Math.max(1, h * 0.40)) * 12));

  // The coach borrows this exact canvas. Keep the reference while it is in the lesson shadow root.
  const eqCanvas = $('eq8Canvas');
  function renderEq8Canvas() {
    const canvas = eqCanvas;
    if (!canvas) return;
    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) return;
    if ($('eqTrackName')) $('eqTrackName').textContent = t.name + (t.frozen ? ' [FROZEN]' : '');
    const lesson = canvas._lesson;
    const bands = lesson ? t.eq.map((b,i)=>i===(lesson.band?.()??5) ? {...b,gainDb:lesson.value()} : b) : t.eq;
    const w = canvas.clientWidth || 420, h = canvas.clientHeight || 165;
    if (w < 20 || h < 20) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(0, 0, w, h);

    // Log Frequency Grid
    const gridHz = [50, 100, 250, 500, 1000, 2000, 4000, 8000, 16000];
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.fillStyle = '#6f7c91';
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    if (lesson) {
      ctx.strokeStyle='#333936';ctx.fillStyle='#c5c8be';
      ctx.font=(w>460?'12':'10')+'px ui-monospace,monospace';
      for (const db of [-9,-6,-3,0,3,6,9]) {
        const y=eqDbToY(db,h);
        ctx.beginPath();ctx.moveTo(22,y);ctx.lineTo(w-12,y);ctx.stroke();
        if (w>460||db%6===0)ctx.fillText((db>0?'+':'')+db,12,y+3);
      }
    }
    for (const f of gridHz) {
      if (lesson && w<460 && [100,500,2000,8000].includes(f))continue;
      const x = eqFreqToX(f, w);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.fillText(f >= 1000 ? (f / 1000) + 'k' : String(f), x, h - (lesson?7:4));
    }
    // 0 dB center line
    ctx.strokeStyle = 'rgba(232,184,86,0.28)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    // Composite EQ Curve (RBJ magnitude approximation across pixels)
    ctx.beginPath();
    ctx.strokeStyle = '#38d9c8';
    ctx.lineWidth = 2;
    for (let px = 14; px <= w - 14; px += 3) {
      const f = eqXToFreq(px, w);
      let dbSum = 0;
      if (f < t.hpfHz) dbSum -= Math.min(18, 12 * Math.log2(t.hpfHz / Math.max(10, f)));
      for (const b of bands) {
        if (Math.abs(b.gainDb) < 0.05) continue;
        const oct = Math.log2(f / b.freq);
        if (b.type === 'lowshelf') dbSum += b.gainDb / (1 + Math.exp(oct * 3.5));
        else if (b.type === 'highshelf') dbSum += b.gainDb / (1 + Math.exp(-oct * 3.5));
        else dbSum += b.gainDb * Math.exp(-Math.pow(oct * (b.q || 1.2) * 1.4, 2));
      }
      const py = eqDbToY(dbSum, h);
      if (px === 14) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 8 Draggable EQ Band Nodes
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const bx = eqFreqToX(b.freq, w);
      const by = eqDbToY(b.gainDb, h);
      if (lesson && i===(lesson.band?.()??5)) {
        if (lesson.hints()) {
          ctx.strokeStyle='#ff7829';
          ctx.beginPath();ctx.moveTo(bx,0);ctx.lineTo(bx,h);ctx.stroke();
        }
        continue; // The larger numbered label is drawn above this exact hit point.
      }
      ctx.fillStyle = lesson ? '#353f40' : Math.abs(b.gainDb) > 0.1 ? '#e8b856' : '#58647a';
      ctx.beginPath(); ctx.arc(bx, by, lesson?(w>460?10:8):6.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0b0d11'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#0b0d11'; ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center';
      if (lesson) {
        ctx.fillStyle='#e3eae5';
        ctx.font=w>460?'bold 12px monospace':'bold 10px monospace';
      }
      ctx.fillText(String(i + 1), bx, by + 3);
    }
  }

  (function bindEq8Drag() {
    const canvas = $('eq8Canvas');
    if (!canvas) return;
    let activeBand = -1, pointer = null, anchor = 0;
    function finishEdit(e) {
      if (activeBand < 0 || (pointer!==null && e && e.pointerId!==pointer)) return;
      activeBand = -1;
      pointer = null;
      if (canvas._lesson) return canvas._lesson.commit();
      if (engine.playing) engine.restartPlayback();
      engine.pushHistory('8-Band EQ Edit');
      QA.refreshAllDiagnostics();
    }
    canvas.finishBandEdit = finishEdit;
    canvas.addEventListener('pointerdown', (e) => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      if (canvas._lesson) {
        const index=canvas._lesson.band?.()??5, b=t.eq[index], by=eqDbToY(b.gainDb,rect.height);
        if (pointer===null && !canvas.inert && Math.hypot(eqFreqToX(b.freq,rect.width)-x,by-y)<24) {
          activeBand=index; pointer=e.pointerId; anchor=y-by;
          canvas.setPointerCapture(pointer);
        }
        return;
      }
      for (let i = 0; i < t.eq.length; i++) {
        if (Math.hypot(eqFreqToX(t.eq[i].freq, rect.width) - x, eqDbToY(t.eq[i].gainDb, rect.height) - y) < 14) {
          activeBand = i;
          break;
        }
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (activeBand < 0) return;
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      const rect = canvas.getBoundingClientRect();
      const b = t.eq[activeBand];
      if (canvas._lesson) {
        if (pointer!==e.pointerId) return;
        b.gainDb=Number(eqYToDb(e.clientY-rect.top-anchor,rect.height).toFixed(1));
        canvas._lesson.change(b.gainDb);
        return;
      }
      b.freq = Math.round(eqXToFreq(e.clientX - rect.left, rect.width));
      b.gainDb = Number(eqYToDb(e.clientY - rect.top, rect.height).toFixed(1));
      renderEq8Canvas();
    });
    window.addEventListener('pointerup', finishEdit);
    window.addEventListener('pointercancel', finishEdit);
    canvas.addEventListener('dblclick', (e) => {
      if (canvas._lesson) return canvas._lesson.reset();
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      for (let i = 0; i < t.eq.length; i++) {
        if (Math.hypot(eqFreqToX(t.eq[i].freq, rect.width) - x, eqDbToY(t.eq[i].gainDb, rect.height) - y) < 16) {
          t.eq[i].gainDb = 0;
          renderEq8Canvas();
          if (engine.playing) engine.restartPlayback();
          QA.refreshAllDiagnostics();
          break;
        }
      }
    });
  })();

  function renderSidechainPanel() {
    const t = engine.getTrack(engine.selectedTrackId);
    const sel = $('selTrackScSource');
    const btn = $('btnTrackScToggle');
    if (!t || !sel || !btn) return;
    const sc = t.sidechain || { enabled: false, sourceTrackId: null, thresholdDb: -24, depthDb: 6, attackMs: 8, releaseMs: 140, hpfHz: 60 };
    const candidates = engine.tracks.filter((x) => x.id !== t.id);
    sel.innerHTML = `<option value="">— 트리거 선택 —</option>` + candidates.map((x) =>
      `<option value="${x.id}"${x.id === sc.sourceTrackId ? ' selected' : ''}>${x.name}</option>`
    ).join('');
    btn.textContent = sc.enabled ? '사이드체인: ON' : '사이드체인: OFF';
    btn.classList.toggle('active', !!sc.enabled);
    if ($('rngScDepth')) $('rngScDepth').value = String(sc.depthDb ?? 6);
    if ($('valScDepth')) $('valScDepth').textContent = Number(sc.depthDb ?? 6).toFixed(1) + ' dB';
    if ($('rngScThr')) $('rngScThr').value = String(sc.thresholdDb ?? -24);
    if ($('valScThr')) $('valScThr').textContent = Math.round(sc.thresholdDb ?? -24) + ' dB';
    if ($('rngScRel')) $('rngScRel').value = String(sc.releaseMs ?? 140);
    if ($('valScRel')) $('valScRel').textContent = Math.round(sc.releaseMs ?? 140) + ' ms';
    if ($('scGrReadout')) {
      const gr = typeof t.scGrDb === 'number' ? t.scGrDb : 0;
      $('scGrReadout').textContent = (gr <= -0.05 ? gr.toFixed(1) : '-0.0') + ' dB';
    }
  }

  function renderPluginRackKnobs() {
    const box = $('pluginRackKnobs') || $('dynKnobsHost');
    const t = engine.getTrack(engine.selectedTrackId);
    if (!box || !t) return;
    if ($('eqTrackTitle')) $('eqTrackTitle').textContent = `8-Band Parametric EQ · ${t.name}${t.frozen ? ' [FRZ]' : ''}`;
    box.innerHTML = '';
    const knobs = [
      { id: 'plg_hpf', label: 'HPF', min: 20, max: 300, value: t.hpfHz, def: 28, step: 2, unit: 'Hz', fmt: (v) => Math.round(v) + 'Hz', set: (v) => { t.hpfHz = Math.round(v); } },
      { id: 'plg_thr', label: 'THR', min: -36, max: 0, value: t.comp.thresholdDb, def: -16, step: 0.5, unit: 'dB', fmt: (v) => v.toFixed(1), set: (v) => { t.comp.thresholdDb = v; t.comp.on = true; } },
      { id: 'plg_rat', label: 'RATIO', min: 1, max: 12, value: t.comp.ratio, def: 2.5, step: 0.1, unit: ':1', fmt: (v) => v.toFixed(1) + ':1', set: (v) => { t.comp.ratio = v; t.comp.on = true; } },
      { id: 'plg_atk', label: 'ATK', min: 1, max: 80, value: t.comp.attackMs, def: 18, step: 1, unit: 'ms', fmt: (v) => Math.round(v) + 'ms', set: (v) => { t.comp.attackMs = v; } },
      { id: 'plg_rel', label: 'REL', min: 25, max: 500, value: t.comp.releaseMs ?? 100, def: 100, step: 5, unit: 'ms', fmt: v => Math.round(v) + 'ms', set: v => { t.comp.releaseMs = v; } },
      { id: 'plg_sat', label: 'SAT', min: 0, max: 100, value: Math.round(t.sat * 100), def: 15, step: 1, unit: '%', fmt: (v) => Math.round(v) + '%', set: (v) => { t.sat = v / 100; t.satOn = v > 1; } },
    ];
    for (const k of knobs) {
      const knob=QA.createKnob({
        id: k.id, label: k.label, min: k.min, max: k.max, value: k.value, defaultValue: k.def, step: k.step, format: k.fmt,
        onChange: (v) => { if(!knob.isConnected)return; k.set(v); if(knob._lesson) knob._lesson.change(v); else renderEq8Canvas(); },
        onCommit: () => { if(knob._lesson) return knob._lesson.commit(); if (engine.playing) engine.restartPlayback(); QA.refreshAllDiagnostics(); },
      });
      box.appendChild(knob);
    }
    if ($('btnTrackCompToggle')) {
      $('btnTrackCompToggle').textContent = `컴프레서 (${t.comp.topology || 'VCA'}): ${t.comp.on ? 'ON' : 'OFF'}`;
      $('btnTrackCompToggle').classList.toggle('active', !!t.comp.on);
    }
    if ($('btnTrackFreeze')) {
      $('btnTrackFreeze').textContent = t.frozen ? '프리즈 해제' : '프리즈';
      $('btnTrackFreeze').classList.toggle('active', !!t.frozen);
    }
    document.querySelectorAll('#compTopoBtns button, #compTopoSeg button').forEach((b) => {
      b.classList.toggle('on', b.dataset.topo === (t.comp.topology || 'VCA'));
      b.classList.toggle('active', b.dataset.topo === (t.comp.topology || 'VCA'));
    });
    renderSidechainPanel();
  }

  document.querySelectorAll('#compTopoBtns button, #compTopoSeg button').forEach((b) => {
    b.onclick = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      t.comp.topology = b.dataset.topo;
      t.comp.on = true;
      if (b.dataset.topo === 'FET') { t.comp.attackMs = 5; t.comp.ratio = 4.0; }
      else if (b.dataset.topo === 'Opto') { t.comp.attackMs = 15; t.comp.releaseMs = 180; t.comp.ratio = 2.5; }
      else if (b.dataset.topo === 'Tube') { t.comp.attackMs = 24; t.comp.ratio = 2.0; t.satMode = 'tube'; t.satOn = true; }
      else { t.comp.attackMs = 18; t.comp.ratio = 2.2; }
      renderPluginRackKnobs();
      if (engine.playing) engine.restartPlayback();
      QA.showToast(`${t.name} 컴프레서 토폴로지: ${b.dataset.topo}`);
    };
  });
  if ($('btnTrackScToggle')) $('btnTrackScToggle').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) return;
    const sc = t.sidechain || {};
    let srcId = ($('selTrackScSource') && $('selTrackScSource').value) || sc.sourceTrackId;
    if (!srcId) {
      const def = engine.tracks.find((x) => x.id !== t.id && x.role === 'drums') || engine.tracks.find((x) => x.id !== t.id);
      srcId = def ? def.id : null;
    }
    if (!srcId) return QA.showToast('사이드체인 트리거로 사용할 다른 트랙이 필요해요.');
    const nextOn = !sc.enabled;
    engine.setTrackSidechain(t.id, { enabled: nextOn, sourceTrackId: srcId });
    renderSidechainPanel();
    QA.refreshAllDiagnostics();
    const srcName = engine.getTrack(srcId)?.name || '트랙';
    QA.showToast(nextOn ? `${srcName} → ${t.name} 사이드체인 덕킹 ON` : `${t.name} 사이드체인 덕킹 OFF`);
  };
  if ($('selTrackScSource')) $('selTrackScSource').onchange = (e) => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) return;
    const srcId = e.target.value || null;
    engine.setTrackSidechain(t.id, { sourceTrackId: srcId, enabled: !!srcId });
    renderSidechainPanel();
    QA.refreshAllDiagnostics();
  };
  const bindScRange = (id, valId, key, fmt) => {
    const el = $(id);
    if (!el) return;
    el.oninput = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      const v = Number(el.value);
      if ($(valId)) $(valId).textContent = fmt(v);
      engine.setTrackSidechain(t.id, { [key]: v }, true);
    };
    el.onchange = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      engine.setTrackSidechain(t.id, { [key]: Number(el.value) }, false);
      QA.refreshAllDiagnostics();
    };
  };
  bindScRange('rngScDepth', 'valScDepth', 'depthDb', (v) => v.toFixed(1) + ' dB');
  bindScRange('rngScThr', 'valScThr', 'thresholdDb', (v) => Math.round(v) + ' dB');
  bindScRange('rngScRel', 'valScRel', 'releaseMs', (v) => Math.round(v) + ' ms');
  if ($('btnApplyTrackRack')) $('btnApplyTrackRack').onclick = () => {
    if (engine.playing) engine.restartPlayback();
    QA.renderMixer(); QA.refreshAllDiagnostics(true);
    QA.showToast('트랙 EQ·컴프·사이드체인 랙을 반영하고 재검증했어요.');
  };
  if ($('btnEqFlat')) $('btnEqFlat').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) { t.eq.forEach((b) => { b.gainDb = 0; }); renderEq8Canvas(); if (engine.playing) engine.restartPlayback(); QA.refreshAllDiagnostics(); }
  };
  if ($('btnTrackCompToggle')) $('btnTrackCompToggle').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) { t.comp.on = !t.comp.on; renderPluginRackKnobs(); if (engine.playing) engine.restartPlayback(); }
  };
  if ($('btnTrackFreeze')) $('btnTrackFreeze').onclick = async () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) {
      const frozen = engine.toggleTrackFreezeAsync ? await engine.toggleTrackFreezeAsync(t.id) : engine.toggleTrackFreeze(t.id);
      QA.renderTrackHeaders(); QA.renderMixer(); renderPluginRackKnobs(); renderEq8Canvas(); QA.refreshAllDiagnostics();
      QA.showToast(frozen ? '트랙 프리즈 완료 (EQ·컴프·4×SAT 완전 정합)' : '트랙 프리즈 해제');
    }
  };
  if ($('btnTrackWatchAi')) $('btnTrackWatchAi').onclick = () => runTrackWatchMode(engine.selectedTrackId);

  // =========================================================================
  // 7. 6-ENGINE VIRTUAL INSTRUMENTS + PIANO ROLL + 16-STEP DRUM SEQUENCER
  // =========================================================================
  const viWeb = !window.KRONIX_DESKTOP && $('viWebPanel');
  const voiceNames = {strings:['스트링','Strings'],choir:['콰이어','Choir'],warm_pad:['패드','Pad']};
  const viText = (ko,en) => ui.lang==='en'?en:ko;
  let audition, resumed=false;
  function stopVoicePreview(){
    if(audition){audition.stop();audition=null}
    if(viPreviewSrc){
      viPreviewSrc.stop();viPreviewSrc=null;
      $('btnViPreview').textContent=viText('▶ 프리뷰','▶ Preview');
    }
  }
  function refreshVoices(){
    if(!viWeb)return;
    const current=SYNTH.sharedPreset(pro);
    const panel=$('viTry'),list=$('viResume');
    $('viCompare').textContent=viText('음색 비교 ↗','Compare sounds ↗');
    panel.previousElementSibling.textContent=viText('가상악기 · PRO 음색 체험','Instruments · Try PRO sounds');
    for(const button of panel.querySelectorAll('[data-voice]')){
      const active=current?.id===button.dataset.voice&&pro.viView==='piano';
      button.textContent=viText(...voiceNames[button.dataset.voice]);
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    }
    list.setAttribute('aria-label',viText('트랙의 MIDI 이어서 편집','Resume MIDI from a track'));
    const tracks=engine.tracks.filter(t=>t.synthMeta?.webScore);
    list.replaceChildren(new Option(viText('이어서 편집 · '+tracks.length+'개 트랙',
      'Resume · '+tracks.length+(tracks.length===1?' track':' tracks')),''));
    for(const t of tracks)list.add(new Option((engine.tracks.indexOf(t)+1)+' · '+t.name,t.id));
    list.hidden=!tracks.length;
  }
  function selectVoice(id){
    const eng=SYNTH.INSTRUMENTS.find(e=>e.presets.some(p=>p.id===id));
    if(!eng)return;
    stopVoicePreview();
    pro.viEngineId=eng.id;
    pro.viPresetIdx=eng.presets.findIndex(p=>p.id===id);
    pro.viSoundVersion=2;
    setViView('piano');populateViSelectors();
    // Audition one existing pitch, without replacing the score or starting transport.
    if(engine.playing||engine.recording)return;
    const ctx=engine.ensureContext();
    const {preset}=getActiveVi();
    const src=SYNTH.playLiveNote(ctx,eng.id,preset,pro.midiNotes[0]?.pitch??60,.55,.72);
    audition=src;
    src.onended=()=>{if(audition===src)audition=null};
  }
  if(viWeb){
    viWeb.replaceWith(viWeb.content);
    const compare=$('viCompare');
    compare.onclick=async()=>{
      if(compare.disabled||document.querySelector('dialog[open]'))return;
      if(engine.playing||engine.recording||window.MS_RECORDER?.isRecording()){
        QA.showToast(viText('재생이나 녹음을 멈춘 뒤 비교해 주세요.','Stop playback or recording to compare sounds.'));
        return;
      }
      compare.disabled=true;
      try{
        stopVoicePreview();
        const {openSoundCheck}=await import('./sound-check.mjs?v=05');
        if(!compare.isConnected||!compare.getClientRects().length||engine.playing||engine.recording||
            document.querySelector('dialog[open],.modal.open')||document.body.inert)return;
        const action=await openSoundCheck({engine,ui,initial:SYNTH.sharedPreset(pro)?.id});
        if(action==='check'&&engine.tracks.length){
          openBounce();
          // The bounce dialog updates its summary in a mutation observer.
          queueMicrotask(()=>{if($('bounceModal').classList.contains('open'))$('projectCheck').click()});
        }
      }catch{
        QA.showToast(viText('음색 비교를 열지 못했어요. 다시 시도해 주세요.','Could not open sound comparison. Please try again.'));
      }finally{
        compare.disabled=false;
        if(!$('bounceModal').classList.contains('open'))compare.focus({preventScroll:true});
      }
    };
    $('viTry').addEventListener('click',event=>{
      const id=event.target.closest('[data-voice]')?.dataset.voice;
      if(id)selectVoice(id);
    });
    const list=$('viResume');
    list.onchange=()=>{
      const t=engine.tracks.find(x=>x.id===list.value);
      list.value='';
      const score=t?.synthMeta?.webScore;
      if(!score)return;
      if(!confirm(viText('현재 패턴을 이 트랙의 MIDI로 바꿀까요? 기존 오디오는 그대로 남아요.',
        'Replace the current pattern with this track’s MIDI? Existing audio stays intact.')))return;
      window.MS_PRO_UI.loadProjectState(structuredClone(score));
      resumed=true;
      QA.showToast(viText('MIDI를 불러왔어요. 렌더하면 새 트랙에 추가돼요.',
        'MIDI restored. Rendering will add a new track.'));
    };
    // Update the list on undo, removal or rename without watching the playback animation.
    list.addEventListener('pointerdown',refreshVoices);
    list.addEventListener('keydown',e=>{if(e.key==='Enter'&&!list.value)refreshVoices()});
  }

  function getActiveVi() {
    const eng = SYNTH.INSTRUMENTS.find((x) => x.id === pro.viEngineId) || SYNTH.INSTRUMENTS[0];
    const preset = eng.presets[pro.viPresetIdx] || eng.presets[0];
    if(viWeb&&SYNTH.sharedPreset(pro))return {eng,preset:getShapedPreset({...preset,sharedVoice:true})};
    return { eng, preset };
  }

  function populateViSelectors() {
    const sEng = $('selViEngine');
    const sPre = $('selViPreset');
    if (!sEng) return;
    if (sEng.options.length === 0) {
      for (const inst of SYNTH.INSTRUMENTS) {
        const o = document.createElement('option');
        o.value = inst.id; o.textContent = inst.name_ko;
        sEng.appendChild(o);
      }
    }
    sEng.value=pro.viEngineId;
    sEng.onchange = () => {
        stopVoicePreview();delete pro.viSoundVersion;
        pro.viEngineId = sEng.value;
        pro.viPresetIdx = 0;
        if (pro.viEngineId === 'drum_kit') setViView('drum');
        else setViView('piano');
        populateViSelectors();
    };
    if (!sPre) return;
    const { eng } = getActiveVi();
    sPre.innerHTML = '';
    eng.presets.forEach((p, idx) => {
      const o = document.createElement('option');
      o.value = String(idx); o.textContent = p.name;
      if (idx === pro.viPresetIdx) o.selected = true;
      sPre.appendChild(o);
    });
    const shared=SYNTH.sharedPreset(pro);
    if(viWeb&&(shared||pro.viSoundVersion>1||eng.id!==pro.viEngineId||!eng.presets[pro.viPresetIdx])){
      const name=shared?viText(...voiceNames[shared.id]):viText('원본 유지','Original retained');
      const item=new Option('PRO · '+name,'pro',true,true);
      item.disabled=true;
      sPre.add(item);
    }
    sPre.onchange = () => {
      stopVoicePreview();delete pro.viSoundVersion;
      pro.viPresetIdx = parseInt(sPre.value,10)||0;
      populateViSelectors();
    };
    refreshVoices();
  }

  function setViView(v) {
    pro.viView = v;
    refreshVoices();
    $('btnViModeRoll')?.classList.toggle('active', v === 'piano');
    $('btnViModeDrum')?.classList.toggle('active', v === 'drum');
    if ($('pianoRollCanvas')) $('pianoRollCanvas').style.display = v === 'piano' ? 'block' : 'none';
    if ($('pianoVelCanvas')) $('pianoVelCanvas').style.display = v === 'piano' ? 'block' : 'none';
    $('drumGridWrap')?.classList.toggle('active', v === 'drum');
    if ($('viQuickChords')) $('viQuickChords').hidden = v !== 'piano';
    if ($('viDrumPresets')) $('viDrumPresets').hidden = v !== 'drum';
    if (v === 'piano') { drawPianoRoll(); drawVelocityLane(); }
    else renderDrumGrid();
  }
  if ($('btnViModeRoll')) $('btnViModeRoll').onclick = () => setViView('piano');
  if ($('btnViModeDrum')) $('btnViModeDrum').onclick = () => setViView('drum');

  // Expressive Piano Roll Canvas (C3=48 .. C5=72 x 16 Beats + Drag Move + Right-Edge Resize + Velocity Lane)
  const PR_MIN = 48, PR_MAX = 72, PR_BEATS = 16;
  pro.viGrid = 0.5;
  pro.viTone = 1.0;
  pro.viRel = 1.0;
  let prDrag = null;

  function drawVelocityLane() {
    const canvas = $('pianoVelCanvas');
    if (!canvas || pro.viView !== 'piano') return;
    const w = canvas.clientWidth || 540, h = canvas.clientHeight || 42;
    if (w < 20 || h < 12) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, 0, 32, h);
    ctx.fillStyle = '#7e899c';
    ctx.font = 'bold 8px ui-monospace, monospace';
    ctx.fillText('VEL', 5, h * 0.58);
    const colW = (w - 32) / PR_BEATS;
    for (let b = 0; b <= PR_BEATS; b++) {
      const x = 32 + b * colW;
      ctx.strokeStyle = b % 4 === 0 ? 'rgba(232,184,86,0.22)' : 'rgba(255,255,255,0.04)';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    const { eng } = getActiveVi();
    for (const nt of pro.midiNotes) {
      const vel = Math.max(0.15, Math.min(1.0, nt.vel ?? 0.85));
      const x = 32 + nt.startBeat * colW + 4;
      const barH = Math.max(4, vel * (h - 8));
      const y = h - barH - 2;
      ctx.fillStyle = eng.color;
      ctx.globalAlpha = 0.45 + vel * 0.55;
      ctx.fillRect(x - 2, y, 5, barH);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(x + 0.5, y, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawPianoRoll() {
    const canvas = $('pianoRollCanvas');
    if (!canvas || pro.viView !== 'piano') return;
    const w = canvas.clientWidth || 540, h = canvas.clientHeight || 120;
    if (w < 20 || h < 20) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);

    const rows = PR_MAX - PR_MIN + 1;
    const rowH = h / rows;
    const colW = (w - 32) / PR_BEATS;
    const blackKeys = new Set([1, 3, 6, 8, 10]);

    for (let p = PR_MIN; p <= PR_MAX; p++) {
      const y = (PR_MAX - p) * rowH;
      const isB = blackKeys.has(p % 12);
      ctx.fillStyle = isB ? '#0d1017' : '#121620';
      ctx.fillRect(32, y, w - 32, rowH - 0.5);
      ctx.fillStyle = isB ? '#1a1f29' : '#c7d0df';
      ctx.fillRect(0, y, 30, rowH - 0.5);
      if (p % 12 === 0) {
        ctx.fillStyle = '#111'; ctx.font = 'bold 8px monospace';
        ctx.fillText('C' + (Math.floor(p / 12) - 1), 4, y + rowH - 1);
      }
    }
    // Vertical Beat & Sub-Grid Lines
    const step = Math.max(0.25, pro.viGrid || 0.5);
    for (let b = 0; b <= PR_BEATS; b += step) {
      const x = 32 + b * colW;
      const isBar = Math.abs(b % 4) < 1e-4;
      const isBeat = Math.abs(b % 1) < 1e-4;
      ctx.strokeStyle = isBar ? 'rgba(232,184,86,0.32)' : (isBeat ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.03)');
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    // Expressive Velocity-Shaded Notes with Right-Edge Resize Grip
    const { eng } = getActiveVi();
    for (const nt of pro.midiNotes) {
      if (nt.pitch < PR_MIN || nt.pitch > PR_MAX) continue;
      const x = 32 + nt.startBeat * colW;
      const y = (PR_MAX - nt.pitch) * rowH + 0.5;
      const nw = Math.max(8, nt.durBeat * colW - 2);
      const nh = Math.max(4, rowH - 1.5);
      const vel = Math.max(0.15, Math.min(1.0, nt.vel ?? 0.85));
      ctx.fillStyle = eng.color;
      ctx.globalAlpha = 0.42 + vel * 0.58;
      ctx.fillRect(x + 1, y, nw, nh);
      ctx.globalAlpha = 1;
      // Right-edge resize handle tick
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(x + nw - 2, y + 1, 2, Math.max(2, nh - 2));
      ctx.strokeStyle = '#090b10'; ctx.strokeRect(x + 1, y, nw, nh);
    }
    drawVelocityLane();
  }

  function hitTestPianoNote(x, y, rect) {
    const rows = PR_MAX - PR_MIN + 1;
    const rowH = rect.height / rows;
    const colW = Math.max(1, rect.width - 32) / PR_BEATS;
    for (let i = pro.midiNotes.length - 1; i >= 0; i--) {
      const nt = pro.midiNotes[i];
      const nx = 32 + nt.startBeat * colW;
      const ny = (PR_MAX - nt.pitch) * rowH;
      const nw = Math.max(8, nt.durBeat * colW - 2);
      if (x >= nx && x <= nx + nw + 3 && y >= ny && y <= ny + rowH) {
        return { idx: i, note: nt, mode: (x >= nx + nw - 7) ? 'resize' : 'move' };
      }
    }
    return null;
  }

  const snapViBeat = (b) => Math.max(0, Math.min(PR_BEATS - 0.25, Math.round(b / (pro.viGrid || 0.5)) * (pro.viGrid || 0.5)));

  $('pianoRollCanvas')?.addEventListener('pointerdown', (e) => {
    const canvas = $('pianoRollCanvas');
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const rows = PR_MAX - PR_MIN + 1;
    const pitch = Math.max(PR_MIN, Math.min(PR_MAX, PR_MAX - Math.floor((y / rect.height) * rows)));
    if (x < 32) {
      const { eng, preset } = getActiveVi();
      SYNTH.playLiveNote(engine.ensureContext(), eng.id, preset, pitch, 0.4, 0.85);
      return;
    }
    const hit = hitTestPianoNote(x, y, rect);
    const colW = Math.max(1, rect.width - 32) / PR_BEATS;
    const beatRaw = (x - 32) / colW;
    if (hit) {
      prDrag = {
        mode: hit.mode,
        note: hit.note,
        origStart: hit.note.startBeat,
        origDur: hit.note.durBeat,
        origPitch: hit.note.pitch,
        anchorBeat: beatRaw,
        moved: false,
      };
      return;
    }
    const startBeat = snapViBeat(Math.floor(beatRaw / (pro.viGrid || 0.5)) * (pro.viGrid || 0.5));
    const nt = { id: 'n_' + Date.now(), pitch, startBeat, durBeat: Math.max(0.25, pro.viGrid || 0.5), vel: 0.85 };
    pro.midiNotes.push(nt);
    const { eng, preset } = getActiveVi();
    SYNTH.playLiveNote(engine.ensureContext(), eng.id, preset, pitch, 0.45, 0.85);
    prDrag = { mode: 'resize', note: nt, origStart: nt.startBeat, origDur: nt.durBeat, origPitch: nt.pitch, anchorBeat: startBeat + nt.durBeat, moved: false };
    drawPianoRoll();
  });

  $('pianoRollCanvas')?.addEventListener('dblclick', (e) => {
    const canvas = $('pianoRollCanvas');
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestPianoNote(e.clientX - rect.left, e.clientY - rect.top, rect);
    if (hit) {
      pro.midiNotes.splice(hit.idx, 1);
      drawPianoRoll();
    }
  });

  window.addEventListener('pointermove', (e) => {
    const canvas = $('pianoRollCanvas');
    if (canvas && !prDrag) {
      const rect = canvas.getBoundingClientRect();
      if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const hit = hitTestPianoNote(e.clientX - rect.left, e.clientY - rect.top, rect);
        canvas.style.cursor = hit ? (hit.mode === 'resize' ? 'ew-resize' : 'grab') : 'crosshair';
      }
    }
    if (!prDrag || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const colW = Math.max(1, rect.width - 32) / PR_BEATS;
    const beatRaw = (x - 32) / colW;
    if (prDrag.mode === 'resize') {
      const grid = Math.max(0.25, pro.viGrid || 0.5);
      const nextDur = Math.max(grid, Math.min(PR_BEATS - prDrag.note.startBeat, Math.round((beatRaw - prDrag.note.startBeat) / grid) * grid));
      if (nextDur !== prDrag.note.durBeat) { prDrag.note.durBeat = nextDur; prDrag.moved = true; drawPianoRoll(); }
    } else if (prDrag.mode === 'move') {
      const rows = PR_MAX - PR_MIN + 1;
      const nextPitch = Math.max(PR_MIN, Math.min(PR_MAX, PR_MAX - Math.floor((y / rect.height) * rows)));
      const nextStart = snapViBeat(prDrag.origStart + (beatRaw - prDrag.anchorBeat));
      if (nextPitch !== prDrag.note.pitch || nextStart !== prDrag.note.startBeat) {
        if (nextPitch !== prDrag.note.pitch) {
          const { eng, preset } = getActiveVi();
          SYNTH.playLiveNote(engine.ensureContext(), eng.id, preset, nextPitch, 0.25, prDrag.note.vel ?? 0.85);
        }
        prDrag.note.pitch = nextPitch;
        prDrag.note.startBeat = nextStart;
        prDrag.moved = true;
        drawPianoRoll();
      }
    }
  });
  window.addEventListener('pointerup', () => { prDrag = null; });

  // Interactive Velocity Lane Drag Sculpting (#pianoVelCanvas)
  (function bindVelocityLane() {
    const canvas = $('pianoVelCanvas');
    if (!canvas) return;
    let draggingVel = false;
    function sculpt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left, y = clientY - rect.top;
      if (x < 32) return;
      const colW = Math.max(1, rect.width - 32) / PR_BEATS;
      const beat = (x - 32) / colW;
      const vel = Number(Math.max(0.15, Math.min(1.0, 1 - (y / Math.max(1, rect.height - 4)))).toFixed(2));
      let touched = false;
      for (const nt of pro.midiNotes) {
        if (Math.abs(nt.startBeat - beat) <= 0.45) {
          nt.vel = vel;
          touched = true;
        }
      }
      if (touched) drawPianoRoll();
    }
    canvas.addEventListener('pointerdown', (e) => { draggingVel = true; sculpt(e.clientX, e.clientY); });
    window.addEventListener('pointermove', (e) => { if (draggingVel) sculpt(e.clientX, e.clientY); });
    window.addEventListener('pointerup', () => { draggingVel = false; });
  })();

  if ($('selViGrid')) $('selViGrid').onchange = (e) => { pro.viGrid = parseFloat(e.target.value) || 0.5; drawPianoRoll(); };
  if ($('btnViQuantize')) $('btnViQuantize').onclick = () => {
    pro.midiNotes = SYNTH.quantizeMidiNotes(pro.midiNotes, pro.viGrid || 0.5);
    drawPianoRoll();
    QA.showToast(`MIDI 퀀타이즈 완료 (그리드 1/${Math.round(4 / (pro.viGrid || 0.5))}박)`);
  };
  if ($('btnViHumanize')) $('btnViHumanize').onclick = () => {
    pro.midiNotes = SYNTH.humanizeMidiNotes(pro.midiNotes, Date.now() & 0xfffffff);
    drawPianoRoll();
    QA.showToast('MIDI 휴머나이즈 완료 (미세 타이밍·벨로시티 자연화)');
  };
  if ($('btnViExportMidi')) $('btnViExportMidi').onclick = () => {
    if (!pro.midiNotes.length) return QA.showToast('내보낼 MIDI 음표가 없어요.');
    const blob = SYNTH.exportMidiFileBlob(pro.midiNotes, engine.bpm || 120);
    QA.downloadBlob(blob, `MASTER_STUDIO_DAW_${pro.viEngineId}_${Math.round(engine.bpm || 120)}BPM.mid`);
    QA.showToast(`표준 MIDI(.mid) 저장 요청 완료 (${pro.midiNotes.length}음표 · ${Math.round(engine.bpm || 120)} BPM)`);
  };

  function renderViKnobs() {
    const host = $('viKnobsHost');
    if (!host) return;
    host.innerHTML = '';
    const defs = [
      { id: 'vi_swing', label: 'SWING', min: 0, max: 35, value: pro.drumSwing || 0, def: 12, step: 1, fmt: (v) => Math.round(v) + '%', set: (v) => { pro.drumSwing = Math.round(v); } },
      { id: 'vi_tone', label: 'TONE', min: 0.4, max: 1.6, value: pro.viTone || 1.0, def: 1.0, step: 0.05, fmt: (v) => Math.round(v * 100) + '%', set: (v) => { pro.viTone = v; } },
      { id: 'vi_rel', label: 'REL', min: 0.4, max: 2.0, value: pro.viRel || 1.0, def: 1.0, step: 0.05, fmt: (v) => v.toFixed(2) + '×', set: (v) => { pro.viRel = v; } },
    ];
    for (const k of defs) {
      host.appendChild(QA.createKnob({
        id: k.id, label: k.label, min: k.min, max: k.max, value: k.value, defaultValue: k.def, step: k.step, format: k.fmt,
        onChange: (v) => k.set(v),
      }));
    }
  }
  renderViKnobs();

  // Quick Chord Generators
  document.querySelectorAll('#viQuickChords button').forEach((b) => {
    b.onclick = () => {
      const c = b.dataset.chord;
      if (c === 'clear') pro.midiNotes = [];
      else if (c === 'pop') pro.midiNotes = SYNTH.createDefaultMidiNotes();
      else if (c === 'rnb') {
        pro.midiNotes = [
          { id: 'r1', pitch: 53, startBeat: 0, durBeat: 4, vel: 0.85 }, { id: 'r2', pitch: 57, startBeat: 0, durBeat: 4, vel: 0.78 },
          { id: 'r3', pitch: 60, startBeat: 0, durBeat: 4, vel: 0.75 }, { id: 'r4', pitch: 64, startBeat: 0, durBeat: 4, vel: 0.75 },
          { id: 'r5', pitch: 52, startBeat: 4, durBeat: 4, vel: 0.85 }, { id: 'r6', pitch: 55, startBeat: 4, durBeat: 4, vel: 0.78 },
          { id: 'r7', pitch: 59, startBeat: 4, durBeat: 4, vel: 0.75 }, { id: 'r8', pitch: 62, startBeat: 4, durBeat: 4, vel: 0.75 },
          { id: 'r9', pitch: 50, startBeat: 8, durBeat: 4, vel: 0.85 }, { id: 'r10', pitch: 53, startBeat: 8, durBeat: 4, vel: 0.78 },
          { id: 'r11', pitch: 57, startBeat: 8, durBeat: 4, vel: 0.75 }, { id: 'r12', pitch: 60, startBeat: 8, durBeat: 4, vel: 0.75 },
          { id: 'r13', pitch: 55, startBeat: 12, durBeat: 4, vel: 0.85 }, { id: 'r14', pitch: 59, startBeat: 12, durBeat: 4, vel: 0.78 },
          { id: 'r15', pitch: 62, startBeat: 12, durBeat: 4, vel: 0.75 }, { id: 'r16', pitch: 65, startBeat: 12, durBeat: 4, vel: 0.75 },
        ];
      } else if (c === 'arp') {
        const seq = [60, 64, 67, 71, 67, 64, 60, 64, 57, 60, 64, 67, 64, 60, 57, 60];
        pro.midiNotes = seq.map((p, i) => ({ id: 'a' + i, pitch: p, startBeat: i, durBeat: 0.8, vel: 0.8 }));
      }
      drawPianoRoll();
    };
  });

  // 16-Step 8-Pad Drum Sequencer
  function renderDrumGrid() {
    const wrap = $('drumGridWrap');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const pad of SYNTH.DRUM_PADS) {
      const row = document.createElement('div');
      row.className = 'drum-row';
      const pBtn = document.createElement('button');
      pBtn.type = 'button'; pBtn.className = 'drum-pad-btn';
      pBtn.style.borderLeft = '3px solid ' + pad.color;
      pBtn.textContent = pad.name;
      pBtn.onclick = () => SYNTH.playLiveDrumPad(engine.ensureContext(), pad.id, getActiveVi().preset, 0.9);
      row.appendChild(pBtn);

      const arr = pro.drumPattern[pad.id] || new Array(16).fill(0);
      pro.drumPattern[pad.id] = arr;
      for (let s = 0; s < 16; s++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'drum-step' + (s % 4 === 0 ? ' beat4' : '') + (arr[s] ? ' on' : '');
        cell.onclick = () => {
          arr[s] = arr[s] ? 0 : 1;
          cell.classList.toggle('on', !!arr[s]);
          if (arr[s]) SYNTH.playLiveDrumPad(engine.ensureContext(), pad.id, getActiveVi().preset, 0.85);
        };
        row.appendChild(cell);
      }
      wrap.appendChild(row);
    }
  }
  document.querySelectorAll('#viDrumPresets button').forEach((b) => {
    b.onclick = () => {
      const pat = SYNTH.DRUM_PATTERNS[b.dataset.dpat];
      if (pat) { pro.drumPattern = JSON.parse(JSON.stringify(pat)); renderDrumGrid(); }
    };
  });

  // 25-Key Playable Audition Keyboard (C3..C5)
  function renderPianoKeys() {
    const bar = $('pianoKeysBar');
    if (!bar) return;
    bar.innerHTML = '';
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    for (let m = 48; m <= 72; m++) {
      const nm = names[m % 12];
      const isBlack = nm.includes('#');
      const k = document.createElement('button');
      k.type = 'button';
      k.className = 'p-key' + (isBlack ? ' black' : '');
      k.textContent = m % 12 === 0 ? 'C' + (Math.floor(m / 12) - 1) : '';
      k.onpointerdown = () => {
        k.classList.add('hit');
        const { eng, preset } = getActiveVi();
        if (eng.id === 'drum_kit') {
          const pad = SYNTH.DRUM_PADS[(m - 48) % SYNTH.DRUM_PADS.length];
          SYNTH.playLiveDrumPad(engine.ensureContext(), pad.id, preset, 0.9);
        } else {
          SYNTH.playLiveNote(engine.ensureContext(), eng.id, preset, m, 0.5, 0.88);
        }
      };
      k.onpointerup = k.onpointerleave = () => k.classList.remove('hit');
      bar.appendChild(k);
    }
  }

  function getShapedPreset(preset) {
    if(preset.sharedVoice&&preset.shaped)return preset;
    const p = Object.assign({}, preset);
    if(p.sharedVoice)p.shaped=true;
    const tone = pro.viTone || 1.0;
    const rel = pro.viRel || 1.0;
    if (typeof p.cutoff === 'number') p.cutoff = Math.max(250, Math.min(14000, Math.round(p.cutoff * tone)));
    if (typeof p.bright === 'number') p.bright = Math.max(0.15, Math.min(1.0, p.bright * tone));
    if (typeof p.tone === 'number') p.tone = Math.max(0.4, Math.min(1.8, p.tone * tone));
    if (typeof p.rel === 'number') p.rel = Math.max(0.05, Math.min(2.4, p.rel * rel));
    return p;
  }

  // Wire Sidebar VI Preview / Clear / Quick Pattern Presets (Zero Dead Buttons!)
  let viPreviewSrc = null;
  if ($('btnViPreview')) {
    $('btnViPreview').onclick = () => {
      if(audition){audition.stop();audition=null}
      if(viWeb&&pro.viSoundVersion>1&&!SYNTH.sharedPreset(pro)){
        QA.showToast(viText('이 악기는 PRO에서 재생하거나 원본 트랙을 들어 주세요.',
          'Play this sound in PRO or listen to the rendered track.'));
        return;
      }
      if (viPreviewSrc) {
        try { viPreviewSrc.stop(); } catch (_) {}
        viPreviewSrc = null;
        $('btnViPreview').textContent = '▶ 프리뷰';
        return;
      }
      const ctx = engine.ensureContext();
      const { eng, preset } = getActiveVi();
      const shaped = getShapedPreset(preset);
      const prevSec = Math.min(8.0, (60 / (engine.bpm || 120)) * 8); // 2 bars live audition
      const bufs = (pro.viView === 'drum' || eng.id === 'drum_kit')
        ? SYNTH.renderDrumPattern(pro.drumPattern, shaped, engine.bpm, pro.drumSwing, prevSec, ctx.sampleRate)
        : SYNTH.renderMidiSequence(eng.id, shaped, pro.midiNotes, engine.bpm, prevSec, ctx.sampleRate);
      const ab = ctx.createBuffer(2, bufs[0].length, ctx.sampleRate);
      ab.getChannelData(0).set(bufs[0]); ab.getChannelData(1).set(bufs[1]);
      const src = ctx.createBufferSource();
      src.buffer = ab; src.connect(ctx.destination);
      src.onended = () => { if (viPreviewSrc === src) { viPreviewSrc = null; $('btnViPreview').textContent = '▶ 프리뷰'; } };
      viPreviewSrc = src;
      $('btnViPreview').textContent = '■ 정지';
      src.start();
    };
  }
  if ($('btnViClear')) {
    $('btnViClear').onclick = () => {
      if (pro.viView === 'drum') {
        for (const pad of SYNTH.DRUM_PADS) pro.drumPattern[pad.id] = new Array(16).fill(0);
        renderDrumGrid();
      } else {
        pro.midiNotes = [];
        drawPianoRoll();
      }
      QA.showToast('가상악기 패턴을 비웠어요.');
    };
  }
  if ($('btnViPresetChord')) {
    let chordStyleIdx = 0;
    $('btnViPresetChord').onclick = () => {
      if (pro.viView === 'drum') {
        const keys = Object.keys(SYNTH.DRUM_PATTERNS);
        const k = keys[chordStyleIdx++ % keys.length];
        pro.drumPattern = JSON.parse(JSON.stringify(SYNTH.DRUM_PATTERNS[k]));
        renderDrumGrid();
        QA.showToast(`드럼 패턴 적용: ${SYNTH.DRUM_PATTERNS[k].name}`);
      } else {
        pro.midiNotes = SYNTH.createDefaultMidiNotes();
        drawPianoRoll();
        QA.showToast('Cmaj7-Am7-Fmaj7-G7 코드 프리셋 적용');
      }
    };
  }
  if ($('btnViPresetArp')) {
    $('btnViPresetArp').onclick = () => {
      if (pro.viView === 'drum') {
        pro.drumPattern = JSON.parse(JSON.stringify(SYNTH.DRUM_PATTERNS.hiphop));
        renderDrumGrid();
        QA.showToast('힙합 808 드럼 그루브 적용');
      } else {
        const seq = [60, 64, 67, 71, 67, 64, 60, 64, 57, 60, 64, 67, 64, 60, 57, 60];
        pro.midiNotes = seq.map((p, i) => ({ id: 'a' + i, pitch: p, startBeat: i, durBeat: 0.85, vel: 0.82 }));
        drawPianoRoll();
        QA.showToast('16비트 아르페지오 패턴 적용');
      }
    };
  }
  if ($('btnViPresetBass')) {
    $('btnViPresetBass').onclick = () => {
      if (pro.viView === 'drum') {
        pro.drumPattern = JSON.parse(JSON.stringify(SYNTH.DRUM_PATTERNS.house));
        renderDrumGrid();
        QA.showToast('하우스 4/4 클럽 그루브 적용');
      } else {
        pro.midiNotes = [
          { id: 'b1', pitch: 48, startBeat: 0, durBeat: 1.5, vel: 0.9 },
          { id: 'b2', pitch: 48, startBeat: 2.5, durBeat: 1.2, vel: 0.82 },
          { id: 'b3', pitch: 57, startBeat: 4, durBeat: 1.5, vel: 0.88 },
          { id: 'b4', pitch: 55, startBeat: 6.5, durBeat: 1.2, vel: 0.82 },
          { id: 'b5', pitch: 53, startBeat: 8, durBeat: 1.5, vel: 0.9 },
          { id: 'b6', pitch: 53, startBeat: 10.5, durBeat: 1.2, vel: 0.82 },
          { id: 'b7', pitch: 55, startBeat: 12, durBeat: 2.0, vel: 0.9 },
          { id: 'b8', pitch: 59, startBeat: 14.5, durBeat: 1.2, vel: 0.85 },
        ];
        drawPianoRoll();
        QA.showToast('베이스 라인 패턴 적용');
      }
    };
  }

  // Render Virtual Instrument MIDI or Drum Pattern -> Live DAW Track!
  if ($('btnViRenderTrack')) {
    $('btnViRenderTrack').onclick = async () => {
      const { eng, preset } = getActiveVi();
      const shaped = getShapedPreset(preset);
      if (typeof SYNTH.ensureInstrumentReady === 'function') {
        await SYNTH.ensureInstrumentReady(eng.id, shaped, engine.ensureContext()).catch(() => {});
      }
      let bufs, role, label;
      if (pro.viView === 'drum' || eng.id === 'drum_kit') {
        bufs = SYNTH.renderDrumPattern(pro.drumPattern, shaped, engine.bpm, pro.drumSwing, engine.duration, engine.sampleRate);
        role = 'drums';
        label = 'KX Drum Kit';
      } else {
        bufs = SYNTH.renderMidiSequence(eng.id, shaped, pro.midiNotes, engine.bpm, engine.duration, engine.sampleRate);
        role = eng.id === 'bass_pro' ? 'bass' : (eng.id === 'keys_ep' ? 'keys' : 'synth');
        label = preset.name.slice(0, 18);
      }
      const meta={slotKey:eng.id+'_'+pro.viView,engineId:eng.id,presetId:preset.id};
      if(viWeb){
        // The PCM stays playable in older clients. The editable score belongs to this take.
        meta.webScore=structuredClone(window.MS_PRO_UI.projectState());
        if(preset.sharedVoice||resumed){
          meta.slotKey='web_'+crypto.randomUUID();
          if(preset.sharedVoice)label='PRO · '+viText(...voiceNames[preset.id]);
        }
      }
      engine.addOrUpdateSynthTrack(label,role,eng.color,bufs,meta);
      refreshVoices();
      QA.buildWaveCache();
      QA.renderTrackHeaders();
      QA.renderMixer();
      QA.refreshAllDiagnostics();
      const sb = typeof SYNTH.getSampleBankStatus === 'function' ? SYNTH.getSampleBankStatus() : null;
      const srcTag = !preset.sharedVoice && sb && sb.available && sb.loadedBanks.length ? ' (24-bit WAV 멀티샘플)' : '';
      QA.showToast(`가상악기 '${label}' 트랙에 오디오 렌더링 완료${srcTag}`);
    };
  }

  // =========================================================================
  // 8. TRUE 3D ORBIT CAMERA PROJECTION ON PANNING STAGE («손으로 돌려 보기»)
  // =========================================================================
  (function upgrade3DOrbitStage() {
    const canvas = $('stageCanvas');
    if (!canvas) return;
    if(!window.KRONIX_DESKTOP && window.MS_WEB_STAGE){
      window.MS_WEB_STAGE({canvas,QA,pro,project3D});
      return;
    }
    let orbiting = false, lastX = 0, lastY = 0;

    function project3D(px, py, pz, w, h) {
      const yaw = (pro.orbitYaw * Math.PI) / 180;
      const pitch = (pro.orbitPitch * Math.PI) / 180;
      const rx = px * Math.cos(yaw) - pz * Math.sin(yaw);
      const rz1 = px * Math.sin(yaw) + pz * Math.cos(yaw);
      const ry = py * Math.cos(pitch) - rz1 * Math.sin(pitch);
      const rz = py * Math.sin(pitch) + rz1 * Math.cos(pitch);
      const persp = 3.2 / Math.max(1.2, 3.2 - rz);
      return {
        x: w / 2 + rx * (w * 0.34) * persp,
        y: h * 0.56 - ry * (h * 0.38) * persp,
        scale: persp,
      };
    }

    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      // Check if clicking empty space/listener center -> orbit camera!
      let hitOrb = false;
      for (const t of engine.tracks) {
        const pt = project3D(t.pan, 0.05, (t.depth - 0.5) * 1.4, rect.width, rect.height);
        if (Math.hypot(pt.x - x, pt.y - y) < 16) { hitOrb = true; break; }
      }
      if (!hitOrb) {
        orbiting = true; lastX = e.clientX; lastY = e.clientY;
        canvas.style.cursor = 'grabbing';
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!orbiting) return;
      pro.orbitYaw = ((pro.orbitYaw + (e.clientX - lastX) * 0.7) % 360);
      pro.orbitPitch = Math.max(10, Math.min(78, pro.orbitPitch + (e.clientY - lastY) * 0.45));
      lastX = e.clientX; lastY = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      if (orbiting) { orbiting = false; canvas.style.cursor = 'grab'; }
    });

    function draw3DOverlay() {
      if (ui.activeBTab === 'stage' && ui.bottomOpen) {
        const w = canvas.width, h = canvas.height;
        if (w > 20 && h > 20) {
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#090b10';
          ctx.fillRect(0, 0, w, h);

          // 3D Floor Grid Rings
          ctx.strokeStyle = 'rgba(255,255,255,0.09)';
          ctx.lineWidth = 1;
          for (let ring = 1; ring <= 3; ring++) {
            const rad = ring * 0.36;
            ctx.beginPath();
            for (let a = 0; a <= 36; a++) {
              const th = (a / 36) * Math.PI * 2;
              const p = project3D(Math.cos(th) * rad, 0, Math.sin(th) * rad, w, h);
              if (a === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
            }
            ctx.stroke();
          }
          // Listener Head Marker at Center-Front
          const lis = project3D(0, 0, -0.75, w, h);
          ctx.fillStyle = '#38d9c8';
          ctx.beginPath(); ctx.arc(lis.x, lis.y, 7, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#8b96a9'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(document.body.dataset.lang==="en" ? `Listener · yaw ${Math.round(pro.orbitYaw)}° · tilt ${Math.round(pro.orbitPitch)}° · Drag to rotate` : `청취자 (회전 ${Math.round(pro.orbitYaw)}° · 틸트 ${Math.round(pro.orbitPitch)}° · 배경 드래그 회전)`, w / 2, h - 7);

          // 3D Frequency Clash Red Pulse Rings
          const clashes = ai.lastTelemetry?.stage_clashes || [];
          const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 220);
          for (const cl of clashes) {
            const tA = engine.getTrack(cl.trackAId), tB = engine.getTrack(cl.trackBId);
            if (!tA || !tB) continue;
            const pA = project3D(tA.pan, 0.1, (tA.depth - 0.5) * 1.4, w, h);
            const pB = project3D(tB.pan, 0.1, (tB.depth - 0.5) * 1.4, w, h);
            ctx.strokeStyle = `rgba(240,101,120,${(0.35 + 0.5 * pulse).toFixed(2)})`;
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc((pA.x + pB.x) / 2, (pA.y + pB.y) / 2, 16 + pulse * 12, 0, Math.PI * 2); ctx.stroke();
          }

          // Instrument 3D Orbs + Floor Drop Stems
          for (const t of engine.tracks) {
            const floor = project3D(t.pan, 0, (t.depth - 0.5) * 1.4, w, h);
            const orb = project3D(t.pan, 0.16, (t.depth - 0.5) * 1.4, w, h);
            ctx.strokeStyle = 'rgba(255,255,255,0.22)';
            ctx.beginPath(); ctx.moveTo(floor.x, floor.y); ctx.lineTo(orb.x, orb.y); ctx.stroke();
            ctx.fillStyle = t.color;
            ctx.beginPath(); ctx.arc(orb.x, orb.y, Math.max(6, 9 * orb.scale), 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#0b0d11'; ctx.lineWidth = 1.6; ctx.stroke();
            ctx.fillStyle = '#eceff4'; ctx.font = 'bold 10px -apple-system, sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(t.name, orb.x, orb.y - 12);
          }
        }
      }
      requestAnimationFrame(draw3DOverlay);
    }
    requestAnimationFrame(draw3DOverlay);
  })();

  // Refresh EQ/Piano Roll when switching bottom tabs
  document.querySelectorAll('[data-btab]').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.btab === 'plugins') { renderPluginRackKnobs(); renderEq8Canvas(); }
      if (b.dataset.btab === 'synth') { populateViSelectors(); setViView(pro.viView); }
    });
  });

  const initialScore=JSON.stringify([pro.midiNotes,pro.drumPattern]);
  window.MS_PRO_UI = {
    refreshVoices,
    hasScoreEdits:()=>!!pro.viSoundVersion||initialScore!==JSON.stringify([pro.midiNotes,pro.drumPattern]),
    projectState() {
      const {viEngineId,viPresetIdx,viView,midiNotes,drumPattern,drumSwing,snapDiv}=pro;
      const state={viEngineId,viPresetIdx,viView,midiNotes,drumPattern,drumSwing,snapDiv};
      if(pro.viSoundVersion!=null)state.viSoundVersion=pro.viSoundVersion;
      if(pro.viTone!==1||pro.viRel!==1||pro.viSoundVersion!=null)
        state.scoreKnobs={tone:pro.viTone,release:pro.viRel};
      if(pro.viGrid!==.5)state.viGrid=pro.viGrid;
      return state;
    },
    loadProjectState(state) {
      stopVoicePreview();
      resumed=false;
      for(const k of ['viEngineId','viPresetIdx','viView','midiNotes','drumPattern','drumSwing','snapDiv'])
        if(Object.hasOwn(state,k))pro[k]=state[k];
      pro.viSoundVersion=state.viSoundVersion;
      pro.viTone=state.scoreKnobs?.tone??1;
      pro.viRel=state.scoreKnobs?.release??1;
      pro.viGrid=state.viGrid??.5;
      $('selViGrid').value=String(pro.viGrid);
      renderViKnobs();
      populateViSelectors(); setViView(pro.viView); renderLyricChips();
    },
    openTrackContextMenu,
    runTrackWatchMode,
    renderEq8Canvas,
    renderPluginRackKnobs,
    renderLyricChips,
    drawPianoRoll,
    cycleSnap: () => {
      const sel = $('selSnapGrid');
      if (!sel) return;
      sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
      sel.dispatchEvent(new Event('change'));
    },
    onTrackSelected: () => {
      renderPluginRackKnobs();
      renderEq8Canvas();
      const t = engine.getTrack(engine.selectedTrackId);
      if (t && t.clips[0] && $('clipGainReadout')) {
        const g = t.clips[0].gainDb || 0;
        $('clipGainReadout').textContent = (g >= 0 ? '+' : '') + g.toFixed(1) + ' dB';
      }
    },
  };

  // Boot Companion Pro Modules
  renderLyricChips();
  populateViSelectors();
  renderPianoKeys();
  renderDrumGrid();
  renderPluginRackKnobs();
  renderEq8Canvas();
})();
