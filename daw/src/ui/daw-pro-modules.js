/**
 * MASTER STUDIO Next-Gen AI DAW — Pro Companion Modules
 * Wires:
 *   1. 6-Engine Virtual Instrument Suite + Interactive Piano Roll + 16-Step Drum Sequencer + 25-Key Keyboard
 *   2. Interactive Draggable 8-Band Parametric EQ + VCA/FET/Opto/Tube Comp + 4x SAT Rack
 *   3. True 3D Orbit Camera Panning Stage (Drag background/listener to orbit Yaw/Pitch without changing sound)
 *   4. Right-Click Track Context Menu + Animated 3-Step Watch Mode («체인 AI 조율 — 보면서»)
 *   5. «✦ 믹스 다 해줘» Full Auto-Mix w/ Elapsed Time & 1-Click Pre-Mix Restore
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
  const openBounce = () => $('bounceModal')?.classList.add('open');
  if ($('btnOpenBounce')) $('btnOpenBounce').onclick = openBounce;
  if ($('btnCloseBounce')) $('btnCloseBounce').onclick = () => $('bounceModal').classList.remove('open');
  $('btnCancelBounce').onclick=$('btnCloseBounce').onclick;
  $('btnRunBounce').onclick=async () => {
    const scope=$('selBounceScope').value, bits=Number($('selBounceBits').value);
    const sel=engine.getTrack(engine.selectedTrackId);
    let jobs=[[null,null,'KRONIX_MIX.wav']];
    if (scope==='mixbus') jobs=[[null,'MixBus 1','KRONIX_BUS.wav']];
    if (scope==='selected_stem') jobs=sel?[[sel.id,null,'STEM_'+sel.name+'.wav']]:[];
    if (scope==='all_stems') jobs=engine.tracks.map((t,i)=>[t.id,null,'STEM_'+(i+1)+'_'+t.name+'.wav']);
    if (!jobs.length) return QA.showToast('먼저 트랙을 선택해 주세요.');
    $('btnRunBounce').disabled=true;
    try {
      for (const job of jobs) {
        if (!$('bounceModal').classList.contains('open') || !await QA.bounceFile(...job,bits)) return;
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
      engine.lyrics.push({ id: 'l_' + Date.now(), start: t0, end: Math.min(engine.duration, t0 + 3.0), text: '새 가사 구간 (더블클릭 편집)' });
      engine.lyrics.sort((a, b) => a.start - b.start);
      renderLyricChips();
      QA.showToast(`${t0}초 위치에 가사 구간을 추가했어요.`);
    };
  }

  // =========================================================================
  // 4. «✦ 믹스 다 해줘» FULL AUTO-MIX + 1-CLICK REVERT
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
        if (txt) txt.textContent = '✦ 보면서 AI 체인 조율 완료 — 모든 단계가 되돌릴 수 있는 인서트로 기록되었습니다.';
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
        const frozen = engine.toggleTrackFreeze(id);
        QA.renderTrackHeaders(); QA.refreshAllDiagnostics();
        QA.showToast(frozen ? '❄ 트랙 프리즈 완료 (인서트 굽기 · CPU 절감)' : '트랙 프리즈 해제 (실시간 편집 복원)');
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

  function renderEq8Canvas() {
    const canvas = $('eq8Canvas');
    if (!canvas) return;
    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) return;
    if ($('eqTrackName')) $('eqTrackName').textContent = t.name + (t.frozen ? ' [FROZEN]' : '');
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
    for (const f of gridHz) {
      const x = eqFreqToX(f, w);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.fillText(f >= 1000 ? (f / 1000) + 'k' : String(f), x, h - 4);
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
      for (const b of t.eq) {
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
    for (let i = 0; i < t.eq.length; i++) {
      const b = t.eq[i];
      const bx = eqFreqToX(b.freq, w);
      const by = eqDbToY(b.gainDb, h);
      ctx.fillStyle = Math.abs(b.gainDb) > 0.1 ? '#e8b856' : '#58647a';
      ctx.beginPath(); ctx.arc(bx, by, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0b0d11'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#0b0d11'; ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), bx, by + 3);
    }
  }

  (function bindEq8Drag() {
    const canvas = $('eq8Canvas');
    if (!canvas) return;
    let activeBand = -1;
    canvas.addEventListener('pointerdown', (e) => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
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
      b.freq = Math.round(eqXToFreq(e.clientX - rect.left, rect.width));
      b.gainDb = Number(eqYToDb(e.clientY - rect.top, rect.height).toFixed(1));
      renderEq8Canvas();
    });
    window.addEventListener('pointerup', () => {
      if (activeBand >= 0) {
        activeBand = -1;
        if (engine.playing) engine.restartPlayback();
        engine.pushHistory('8-Band EQ Edit');
        QA.refreshAllDiagnostics();
      }
    });
    canvas.addEventListener('dblclick', (e) => {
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

  function renderPluginRackKnobs() {
    const box = $('pluginRackKnobs');
    const t = engine.getTrack(engine.selectedTrackId);
    if (!box || !t) return;
    box.innerHTML = '';
    const knobs = [
      { id: 'plg_hpf', label: 'HPF', min: 20, max: 300, value: t.hpfHz, def: 28, step: 2, unit: 'Hz', fmt: (v) => Math.round(v) + 'Hz', set: (v) => { t.hpfHz = Math.round(v); } },
      { id: 'plg_thr', label: 'THR', min: -36, max: 0, value: t.comp.thresholdDb, def: -16, step: 0.5, unit: 'dB', fmt: (v) => v.toFixed(1), set: (v) => { t.comp.thresholdDb = v; t.comp.on = true; } },
      { id: 'plg_rat', label: 'RATIO', min: 1, max: 12, value: t.comp.ratio, def: 2.5, step: 0.1, unit: ':1', fmt: (v) => v.toFixed(1) + ':1', set: (v) => { t.comp.ratio = v; t.comp.on = true; } },
      { id: 'plg_atk', label: 'ATK', min: 1, max: 80, value: t.comp.attackMs, def: 18, step: 1, unit: 'ms', fmt: (v) => Math.round(v) + 'ms', set: (v) => { t.comp.attackMs = v; } },
      { id: 'plg_sat', label: 'SAT', min: 0, max: 100, value: Math.round(t.sat * 100), def: 15, step: 1, unit: '%', fmt: (v) => Math.round(v) + '%', set: (v) => { t.sat = v / 100; t.satOn = v > 1; } },
      { id: 'plg_cg', label: 'CLIP G', min: -24, max: 24, value: (t.clips[0] && t.clips[0].gainDb) || 0, def: 0, step: 0.5, unit: 'dB', fmt: (v) => (v >= 0 ? '+' : '') + v.toFixed(1), set: (v) => { engine.setSelectedClipGain(v); if ($('clipGainReadout')) $('clipGainReadout').textContent = (v >= 0 ? '+' : '') + v.toFixed(1) + ' dB'; } },
    ];
    for (const k of knobs) {
      box.appendChild(QA.createKnob({
        id: k.id, label: k.label, min: k.min, max: k.max, value: k.value, defaultValue: k.def, step: k.step, format: k.fmt,
        onChange: (v) => { k.set(v); renderEq8Canvas(); },
        onCommit: () => { if (engine.playing) engine.restartPlayback(); QA.refreshAllDiagnostics(); },
      }));
    }
    if ($('btnTrackCompToggle')) {
      $('btnTrackCompToggle').textContent = `컴프레서 (${t.comp.topology || 'VCA'}): ${t.comp.on ? 'ON' : 'OFF'}`;
      $('btnTrackCompToggle').classList.toggle('active', !!t.comp.on);
    }
    if ($('btnTrackFreeze')) {
      $('btnTrackFreeze').textContent = t.frozen ? '❄ 프리즈 해제' : '❄ 트랙 프리즈';
      $('btnTrackFreeze').classList.toggle('active', !!t.frozen);
    }
    document.querySelectorAll('#compTopoBtns button').forEach((b) => {
      b.classList.toggle('on', b.dataset.topo === (t.comp.topology || 'VCA'));
    });
  }

  document.querySelectorAll('#compTopoBtns button').forEach((b) => {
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
  if ($('btnEqFlat')) $('btnEqFlat').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) { t.eq.forEach((b) => { b.gainDb = 0; }); renderEq8Canvas(); if (engine.playing) engine.restartPlayback(); QA.refreshAllDiagnostics(); }
  };
  if ($('btnTrackCompToggle')) $('btnTrackCompToggle').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) { t.comp.on = !t.comp.on; renderPluginRackKnobs(); if (engine.playing) engine.restartPlayback(); }
  };
  if ($('btnTrackFreeze')) $('btnTrackFreeze').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) { engine.toggleTrackFreeze(t.id); QA.renderTrackHeaders(); renderPluginRackKnobs(); renderEq8Canvas(); }
  };
  if ($('btnTrackWatchAi')) $('btnTrackWatchAi').onclick = () => runTrackWatchMode(engine.selectedTrackId);

  // =========================================================================
  // 7. 6-ENGINE VIRTUAL INSTRUMENTS + PIANO ROLL + 16-STEP DRUM SEQUENCER
  // =========================================================================
  function getActiveVi() {
    const eng = SYNTH.INSTRUMENTS.find((x) => x.id === pro.viEngineId) || SYNTH.INSTRUMENTS[0];
    const preset = eng.presets[pro.viPresetIdx] || eng.presets[0];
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
    sPre.onchange = () => { pro.viPresetIdx = parseInt(sPre.value, 10) || 0; };
  }

  function setViView(v) {
    pro.viView = v;
    $('btnViModeRoll')?.classList.toggle('active', v === 'piano');
    $('btnViModeDrum')?.classList.toggle('active', v === 'drum');
    if ($('pianoRollCanvas')) $('pianoRollCanvas').style.display = v === 'piano' ? 'block' : 'none';
    $('drumGridWrap')?.classList.toggle('active', v === 'drum');
    if ($('viQuickChords')) $('viQuickChords').hidden = v !== 'piano';
    if ($('viDrumPresets')) $('viDrumPresets').hidden = v !== 'drum';
    if (v === 'piano') drawPianoRoll();
    else renderDrumGrid();
  }
  if ($('btnViModeRoll')) $('btnViModeRoll').onclick = () => setViView('piano');
  if ($('btnViModeDrum')) $('btnViModeDrum').onclick = () => setViView('drum');

  // Piano Roll Canvas (2 Octaves C3=48 .. B4=71 x 16 Beats)
  const PR_MIN = 48, PR_MAX = 72, PR_BEATS = 16;
  function drawPianoRoll() {
    const canvas = $('pianoRollCanvas');
    if (!canvas || pro.viView !== 'piano') return;
    const box = canvas.parentElement;
    const w = box.clientWidth || 540, h = box.clientHeight || 150;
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
    // Vertical Beat Grid
    for (let b = 0; b <= PR_BEATS; b++) {
      const x = 32 + b * colW;
      ctx.strokeStyle = b % 4 === 0 ? 'rgba(232,184,86,0.28)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    // Notes
    const { eng } = getActiveVi();
    for (const nt of pro.midiNotes) {
      if (nt.pitch < PR_MIN || nt.pitch > PR_MAX) continue;
      const x = 32 + nt.startBeat * colW;
      const y = (PR_MAX - nt.pitch) * rowH + 0.5;
      const nw = Math.max(8, nt.durBeat * colW - 2);
      ctx.fillStyle = eng.color;
      ctx.fillRect(x + 1, y, nw, Math.max(4, rowH - 1.5));
      ctx.strokeStyle = '#090b10'; ctx.strokeRect(x + 1, y, nw, Math.max(4, rowH - 1.5));
    }
  }

  $('pianoRollCanvas')?.addEventListener('click', (e) => {
    const canvas = $('pianoRollCanvas');
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const rows = PR_MAX - PR_MIN + 1;
    const pitch = PR_MAX - Math.floor((y / rect.height) * rows);
    if (x < 32) {
      const { eng, preset } = getActiveVi();
      SYNTH.playLiveNote(engine.ensureContext(), eng.id, preset, pitch, 0.4, 0.85);
      return;
    }
    const beat = Math.floor(((x - 32) / Math.max(1, rect.width - 32)) * PR_BEATS);
    const existingIdx = pro.midiNotes.findIndex((n) => n.pitch === pitch && beat >= n.startBeat && beat < n.startBeat + n.durBeat);
    if (existingIdx >= 0) {
      pro.midiNotes.splice(existingIdx, 1);
    } else {
      pro.midiNotes.push({ id: 'n_' + Date.now(), pitch, startBeat: beat, durBeat: 1.0, vel: 0.85 });
      const { eng, preset } = getActiveVi();
      SYNTH.playLiveNote(engine.ensureContext(), eng.id, preset, pitch, 0.45, 0.85);
    }
    drawPianoRoll();
  });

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

  // Wire Sidebar VI Preview / Clear / Quick Pattern Presets (Zero Dead Buttons!)
  let viPreviewSrc = null;
  if ($('btnViPreview')) {
    $('btnViPreview').onclick = () => {
      if (viPreviewSrc) {
        try { viPreviewSrc.stop(); } catch (_) {}
        viPreviewSrc = null;
        $('btnViPreview').textContent = '▶ 프리뷰';
        return;
      }
      const ctx = engine.ensureContext();
      const { eng, preset } = getActiveVi();
      const prevSec = Math.min(8.0, (60 / (engine.bpm || 120)) * 8); // 2 bars live audition
      const bufs = (pro.viView === 'drum' || eng.id === 'drum_kit')
        ? SYNTH.renderDrumPattern(pro.drumPattern, preset, engine.bpm, pro.drumSwing, prevSec, ctx.sampleRate)
        : SYNTH.renderMidiSequence(eng.id, preset, pro.midiNotes, engine.bpm, prevSec, ctx.sampleRate);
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
      if (typeof SYNTH.ensureInstrumentReady === 'function') {
        await SYNTH.ensureInstrumentReady(eng.id, preset, engine.ensureContext()).catch(() => {});
      }
      let bufs, role, label;
      if (pro.viView === 'drum' || eng.id === 'drum_kit') {
        bufs = SYNTH.renderDrumPattern(pro.drumPattern, preset, engine.bpm, pro.drumSwing, engine.duration, engine.sampleRate);
        role = 'drums';
        label = 'KX Drum Kit';
      } else {
        bufs = SYNTH.renderMidiSequence(eng.id, preset, pro.midiNotes, engine.bpm, engine.duration, engine.sampleRate);
        role = eng.id === 'bass_pro' ? 'bass' : (eng.id === 'keys_ep' ? 'keys' : 'synth');
        label = preset.name.slice(0, 18);
      }
      engine.addOrUpdateSynthTrack(label, role, eng.color, bufs, { slotKey: eng.id + '_' + pro.viView, engineId: eng.id, presetId: preset.id });
      QA.buildWaveCache();
      QA.renderTrackHeaders();
      QA.renderMixer();
      QA.refreshAllDiagnostics();
      const sb = typeof SYNTH.getSampleBankStatus === 'function' ? SYNTH.getSampleBankStatus() : null;
      const srcTag = sb && sb.available && sb.loadedBanks.length ? ' (24-bit WAV 멀티샘플)' : '';
      QA.showToast(`🎹 가상악기 '${label}' 트랙에 오디오 렌더링 완료!${srcTag}`);
    };
  }

  // =========================================================================
  // 8. TRUE 3D ORBIT CAMERA PROJECTION ON PANNING STAGE («손으로 돌려 보기»)
  // =========================================================================
  (function upgrade3DOrbitStage() {
    const canvas = $('stageCanvas');
    if (!canvas) return;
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
          ctx.fillText(`청취자 (회전 ${Math.round(pro.orbitYaw)}° · 틸트 ${Math.round(pro.orbitPitch)}° · 배경 드래그 회전)`, w / 2, h - 7);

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

  window.MS_PRO_UI = {
    projectState() {
      const {viEngineId,viPresetIdx,viView,midiNotes,drumPattern,drumSwing,snapDiv}=pro;
      return {viEngineId,viPresetIdx,viView,midiNotes,drumPattern,drumSwing,snapDiv};
    },
    loadProjectState(state) {
      for (const k of Object.keys(this.projectState())) if (Object.hasOwn(state,k)) pro[k]=state[k];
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
