/**
 * MASTER STUDIO Next-Gen AI DAW — Pro 100dvh 4-Pane UI & 60fps Canvas Controller
 * Strictly isolated from DSP math (delegates audio to MS_AUDIO & AI to MS_AI).
 */
(function () {
  'use strict';

  const engine = new window.MS_AUDIO.MSAudioEngine();
  const ai = new window.MS_AI.MSInferenceEngine(engine);

  // UI State
  const ui = {
    mode: 'pro',          // simple | guide | pro
    lang: 'ko',           // ko | en
    scale: '100',         // 85 | 100 | 115
    liteMode: false,
    bottomOpen: true,
    rightOpen: true,
    activeBTab: 'mixer',
    activeRTab: 'copilot',
    activeQaTab: 'size_place',
    activeStyleCat: 'ALL',
    selectedProfileId: null,
    watchMode: false,
    stage360: false,
    stageBackup: null,
    snapGrid: true,
    pxPerSec: 64,         // Timeline horizontal zoom
    scrollSec: 0,         // Timeline horizontal scroll
    trackHeight: 74,      // Vertical track height
    simpleDials: { vocal: 0, backing: 0, bright: 0, space: 16, magic: 0 },
    wavePeaks: new Map(), // Cached waveform min/max mipmaps for 60fps zero-alloc rendering
    vuCanvases: new Map(),
    miniVuCanvases: new Map(),
    lastWatchTick: 0,
    frameCount: 0,
  };

  // Bilingual Dictionary (Korean Default + 1-Click English)
  const I18N = {
    ko: {
      mode_simple: '심플', mode_guide: '가이드', mode_pro: '프로',
      btn_fader_reset: '페이더 0dB', btn_fader_fold: '페이더→게인',
      btn_snap: '스냅샷', btn_report: '리포트', btn_add_audio: '+ 음원',
      btn_ai_demo: 'AI구원', btn_lite: '🪶 경량',
      simple_title: '심플 모드 · 5단계 자동 세팅 & 5-다이얼 완성',
      simple_sub: '곡을 드롭하면 게인·위상·머드·공간·True Peak를 자동 분석하고, 5개 다이얼로 손쉽게 완성해요. 프로 모드로 전환해도 모든 작업이 100% 유지됩니다.',
      hdr_tracks: '트랙 헤더', tl_hint: 'Ctrl+휠 줌 · Shift+휠 스크롤 · Alt+휠 높이',
      btab_mixer: '믹서 콘솔', btab_microedit: '정밀 파형', btab_vocalai: '보컬 AI', btab_plugins: 'EQ/컴프', btab_synth: '가상악기',
      btab_quick60: '60+ 퀵', btab_stage: '3D 무대', btab_doctor: '닥터',
      btab_guide: '가이드',
    },
    en: {
      mode_simple: 'Simple', mode_guide: 'Guide', mode_pro: 'Pro',
      btn_fader_reset: 'Reset Faders 0dB', btn_fader_fold: 'Fold Fader → Gain',
      btn_snap: 'Snapshot', btn_report: 'Report', btn_add_audio: '+ Audio',
      btn_ai_demo: 'AI Rescue Demo', btn_lite: '🪶 Lite View',
      simple_title: 'Simple Mode · 5-Step Auto Setup & 5-Dial Finish',
      simple_sub: 'Drop audio for instant Gain, Phase, Mud, Space & True-Peak calibration. Switching to Pro keeps 100% of your session intact.',
      hdr_tracks: 'TRACK HEADERS', tl_hint: 'Ctrl+Wheel Zoom · Shift+Wheel Scroll · Alt+Wheel Height',
      btab_mixer: 'Mixer Console', btab_microedit: 'Micro Wave', btab_vocalai: 'Vocal AI', btab_plugins: 'EQ/Comp', btab_synth: 'Instruments',
      btab_quick60: '60+ Quick', btab_stage: '3D Stage', btab_doctor: 'Doctor',
      btab_guide: 'Guides',
    },
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('msToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    return String(m).padStart(2, '0') + ':' + rem.toFixed(2).padStart(5, '0');
  }

  function formatDb(db) {
    if (db <= -59.5) return '-∞';
    return (db >= 0 ? '+' : '') + db.toFixed(1) + ' dB';
  }

  // =========================================================================
  // 1. STANDARDIZED VERTICAL-DRAG KNOB (No Circular Drag!)
  // =========================================================================
  function createKnob(opts) {
    // opts: { id, label, min, max, value, defaultValue, step, unit, size, magic, format, onChange, onCommit }
    const wrap = document.createElement('div');
    wrap.className = 'ms-knob' + (opts.size === 'lg' ? ' lg' : '') + (opts.magic ? ' magic' : '');
    wrap.dataset.knob = opts.id || '';
    wrap.dataset.min = String(opts.min);
    wrap.dataset.max = String(opts.max);
    wrap.dataset.default = String(opts.defaultValue ?? 0);
    wrap.setAttribute('role', 'slider');
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('aria-label', opts.label || opts.id || 'Knob');
    wrap.setAttribute('aria-valuemin', String(opts.min));
    wrap.setAttribute('aria-valuemax', String(opts.max));

    const dial = document.createElement('div');
    dial.className = 'ms-knob-dial';
    const ptr = document.createElement('div');
    ptr.className = 'ms-knob-ptr';
    dial.appendChild(ptr);

    const lbl = document.createElement('span');
    lbl.className = 'ms-knob-lbl';
    lbl.textContent = opts.label || '';

    const valEl = document.createElement('span');
    valEl.className = 'ms-knob-val';
    valEl.title = '클릭하여 숫자 직접 입력 · 더블클릭 리셋 · Shift+수직드래그 미세조정';

    wrap.appendChild(dial);
    if (opts.label) wrap.appendChild(lbl);
    wrap.appendChild(valEl);

    let curVal = Number(opts.value);
    const step = opts.step || 0.1;

    function renderVal(v) {
      curVal = Math.max(opts.min, Math.min(opts.max, Number(v)));
      const norm = (curVal - opts.min) / Math.max(1e-6, opts.max - opts.min);
      const deg = -135 + norm * 270;
      ptr.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      wrap.dataset.value = String(Number(curVal.toFixed(2)));
      wrap.setAttribute('aria-valuenow', String(Number(curVal.toFixed(2))));
      valEl.textContent = opts.format ? opts.format(curVal) : (curVal.toFixed(1) + (opts.unit || ''));
    }
    renderVal(curVal);

    // Strictly Vertical Drag (Pointer + Mouse fallback)
    let dragging = false, startY = 0, startVal = curVal;
    function onMove(ev) {
      if (!dragging) return;
      const dy = startY - ev.clientY; // Drag UP increases value
      const range = opts.max - opts.min;
      const sensitivity = ev.shiftKey ? 0.0012 : 0.0065; // Shift = fine 0.1 adjustment
      let next = startVal + dy * range * sensitivity;
      const qStep = ev.shiftKey ? Math.min(0.1, step) : step;
      next = Math.round(next / qStep) * qStep;
      renderVal(next);
      if (opts.onChange) opts.onChange(curVal);
    }
    function onUp() {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (opts.onCommit) opts.onCommit(curVal);
    }
    dial.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      startY = ev.clientY;
      startVal = curVal;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    dial.addEventListener('mousedown', (ev) => {
      if (dragging) return;
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      startY = ev.clientY;
      startVal = curVal;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    // Double-Click -> Instant Reset to Default
    dial.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      renderVal(opts.defaultValue ?? 0);
      if (opts.onChange) opts.onChange(curVal);
      if (opts.onCommit) opts.onCommit(curVal);
    });

    // Click numeric readout -> Direct Keyboard Entry
    valEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.className = 'ms-knob-input';
      inp.step = String(step);
      inp.value = String(Number(curVal.toFixed(2)));
      valEl.replaceWith(inp);
      inp.focus();
      inp.select();
      const finish = (commit) => {
        if (commit && inp.value !== '') {
          renderVal(parseFloat(inp.value));
          if (opts.onChange) opts.onChange(curVal);
          if (opts.onCommit) opts.onCommit(curVal);
        }
        inp.replaceWith(valEl);
      };
      inp.addEventListener('keydown', (ke) => {
        if (ke.key === 'Enter') finish(true);
        if (ke.key === 'Escape') finish(false);
      });
      inp.addEventListener('blur', () => finish(true));
    });

    wrap._setValue = renderVal;
    return wrap;
  }

  // =========================================================================
  // 2. LOG-SCALE VERTICAL dB FADER (-inf ~ +6 dB, dblclick = 0.0 dB)
  // =========================================================================
  function createVerticalFader(dbVal, onChange, onCommit) {
    const wrap = document.createElement('div');
    wrap.className = 'v-fader-wrap';
    const track = document.createElement('div');
    track.className = 'v-fader-track';
    const zeroLine = document.createElement('div');
    zeroLine.className = 'v-fader-zero';
    const cap = document.createElement('div');
    cap.className = 'v-fader-cap';
    track.appendChild(zeroLine);
    track.appendChild(cap);
    wrap.appendChild(track);

    let curDb = dbVal;
    function setPos(db) {
      curDb = Math.max(-60, Math.min(6, Number(db)));
      const t = window.MS_AUDIO.dbToFaderPos(curDb);
      cap.style.bottom = (t * 100).toFixed(1) + '%';
    }
    setPos(curDb);

    let dragging = false;
    function updateFromClientY(clientY) {
      const rect = track.getBoundingClientRect();
      const t = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      const db = window.MS_AUDIO.faderPosToDb(t);
      setPos(db);
      if (onChange) onChange(curDb);
    }
    function onMove(ev) { if (dragging) updateFromClientY(ev.clientY); }
    function onUp() {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (onCommit) onCommit(curDb);
    }
    track.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      updateFromClientY(ev.clientY);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    track.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      setPos(0.0);
      if (onChange) onChange(0.0);
      if (onCommit) onCommit(0.0);
    });
    wrap._setDb = setPos;
    return wrap;
  }

  // =========================================================================
  // 3. WAVEFORM MIPMAP CACHE (Fast 60fps Canvas Drawing)
  // =========================================================================
  function buildWaveCache() {
    ui.wavePeaks.clear();
    const bins = 640;
    for (const t of engine.tracks) {
      const L = t.buffers[0], R = t.buffers[1];
      const step = Math.max(1, Math.floor(L.length / bins));
      const peaks = new Float32Array(bins);
      for (let b = 0; b < bins; b++) {
        let mx = 0;
        const s0 = b * step;
        const s1 = Math.min(L.length, s0 + step);
        for (let i = s0; i < s1; i += 4) {
          const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
          if (a > mx) mx = a;
        }
        peaks[b] = mx;
      }
      ui.wavePeaks.set(t.id, peaks);
    }
  }

  // =========================================================================
  // 4. RENDER UI PANELS (DOM Updates only on state change — NEVER in 60fps loop)
  // =========================================================================
  function renderSimpleDials() {
    const box = $('simpleDials');
    if (!box) return;
    box.innerHTML = '';
    const specs = [
      { key: 'vocal', title: '보컬', sub: '리드 보컬 존재감·레벨', min: -6, max: 6, def: 0, unit: ' dB', magic: false },
      { key: 'backing', title: '반주', sub: '악기·리듬 그룹 밸런스', min: -6, max: 6, def: 0, unit: ' dB', magic: false },
      { key: 'bright', title: '밝기', sub: '에어감 개방 (4-8kHz 보호)', min: -4, max: 4, def: 0, unit: ' dB', magic: false },
      { key: 'space', title: '공간', sub: '스튜디오 룸 AUX 잔향', min: 0, max: 50, def: 16, unit: '%', magic: false },
      { key: 'magic', title: '✦ 매직', sub: '마스 시그니처 종합 밸런스', min: 0, max: 100, def: 0, unit: '%', magic: true },
    ];
    for (const sp of specs) {
      const slot = document.createElement('div');
      slot.className = 'simple-dial-slot' + (sp.magic ? ' magic' : '');
      const title = document.createElement('div');
      title.className = 'simple-dial-title';
      title.textContent = sp.title;
      const knob = createKnob({
        id: 'simple_' + sp.key,
        min: sp.min, max: sp.max, value: ui.simpleDials[sp.key], defaultValue: sp.def,
        step: sp.key === 'magic' || sp.key === 'space' ? 1 : 0.2,
        unit: sp.unit, size: 'lg', magic: sp.magic,
        onChange: (v) => {
          ui.simpleDials[sp.key] = v;
          applySimpleDialValue(sp.key, v);
        },
        onCommit: () => {
          engine.pushHistory('Simple Dial: ' + sp.title);
          refreshAllDiagnostics();
        },
      });
      const sub = document.createElement('div');
      sub.className = 'simple-dial-sub';
      sub.textContent = sp.sub;
      slot.appendChild(title);
      slot.appendChild(knob);
      slot.appendChild(sub);
      box.appendChild(slot);
    }
  }

  function applySimpleDialValue(key, v) {
    if (key === 'vocal') {
      const vox = engine.tracks.find((t) => t.role === 'vocal');
      if (vox) engine.setTrackFader(vox.id, v);
    } else if (key === 'backing') {
      engine.mixBus.faderDb = v;
      engine.syncLiveParams();
    } else if (key === 'space') {
      for (const t of engine.tracks) {
        if (t.role !== 'bass') t.auxReverb = (v / 100) * (t.role === 'drums' ? 0.5 : 1.0);
      }
      engine.syncLiveParams();
    } else if (key === 'bright') {
      // Uses safe 11.5 kHz Air Shelf (MS Ear Fatigue Guardrail)
      engine.master.inserts = engine.master.inserts.filter((x) => x.domainId !== 'simple_bright');
      if (Math.abs(v) > 0.1) {
        engine.addInsert('master', 'MS Simple Air', { eq: [{ type: 'highshelf', freq: 11500, q: 0.7, gainDb: v * 0.65 }] }, 'simple_bright');
      }
    } else if (key === 'magic') {
      engine.master.inserts = engine.master.inserts.filter((x) => x.domainId !== 'simple_magic');
      if (v > 2) {
        const s = v / 100;
        engine.addInsert('master', 'MS Signature Magic', {
          hpfHz: 28,
          monoBelowHz: 120,
          eq: [
            { type: 'peaking', freq: 290, q: 1.3, gainDb: Number((-2.4 * s).toFixed(2)) },
            { type: 'highshelf', freq: 11500, q: 0.7, gainDb: Number((1.8 * s).toFixed(2)) },
          ],
          ceilingDbtp: -1.0,
        }, 'simple_magic');
      }
    }
  }

  function renderTrackHeaders() {
    const list = $('trackHeaderList');
    if (!list) return;
    list.innerHTML = '';
    ui.miniVuCanvases.clear();

    for (const t of engine.tracks) {
      const row = document.createElement('div');
      row.className = 'trk-row' + (t.id === engine.selectedTrackId ? ' selected' : '');
      row.dataset.trackId = t.id;
      row.style.setProperty('--trk-h', ui.trackHeight + 'px');
      row.addEventListener('click', () => {
        engine.selectedTrackId = t.id;
        renderTrackHeaders();
        renderMixer();
        renderInserts();
        updateGuideStrip();
        if (window.MS_PRO_UI) window.MS_PRO_UI.onTrackSelected();
      });
      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        engine.selectedTrackId = t.id;
        renderTrackHeaders();
        if (window.MS_PRO_UI) window.MS_PRO_UI.openTrackContextMenu(t.id, ev.clientX, ev.clientY);
      });

      const bar = document.createElement('div');
      bar.className = 'trk-color';
      bar.style.background = t.color;

      const body = document.createElement('div');
      body.className = 'trk-body';

      const top = document.createElement('div');
      top.className = 'trk-top';
      const nm = document.createElement('span');
      nm.className = 'trk-name';
      nm.innerHTML = `${t.name}${t.inserts.length ? ` <small style="color:var(--gold);">(${t.inserts.length})</small>` : ''}${t.frozen ? ' <span class="frozen-tag">❄</span>' : ''}`;

      const msr = document.createElement('div');
      msr.className = 'trk-msr';

      const bM = document.createElement('button');
      bM.className = 'mini-btn m' + (t.mute ? ' on' : ''); bM.textContent = 'M';
      bM.onclick = (e) => { e.stopPropagation(); engine.toggleTrackMute(t.id); renderTrackHeaders(); renderMixer(); };

      const bS = document.createElement('button');
      bS.className = 'mini-btn s' + (t.solo ? ' on' : ''); bS.textContent = 'S';
      bS.onclick = (e) => { e.stopPropagation(); engine.toggleTrackSolo(t.id); renderTrackHeaders(); renderMixer(); };

      const bR = document.createElement('button');
      bR.className = 'mini-btn r' + (t.arm ? ' on' : ''); bR.textContent = 'R';
      bR.onclick = (e) => { e.stopPropagation(); t.arm = !t.arm; renderTrackHeaders(); };

      const bL = document.createElement('button');
      bL.className = 'mini-btn lnk' + (engine.linkedTrackIds.has(t.id) ? ' on' : ''); bL.textContent = 'L';
      bL.title = '트랙 링크 (Cmd/Ctrl+L)';
      bL.onclick = (e) => { e.stopPropagation(); engine.toggleTrackLink(t.id); renderTrackHeaders(); };

      msr.append(bM, bS, bR, bL);
      top.append(nm, msr);

      const mid = document.createElement('div');
      mid.className = 'trk-mid';
      const bAn = document.createElement('button');
      bAn.className = 'mini-btn ai'; bAn.textContent = '✨분석';
      bAn.onclick = (e) => {
        e.stopPropagation();
        engine.selectedTrackId = t.id;
        analyzeSingleTrack(t);
      };
      const bSat = document.createElement('button');
      bSat.className = 'mini-btn sat' + (t.satOn ? ' on' : ''); bSat.textContent = 'SAT';
      bSat.onclick = (e) => {
        e.stopPropagation();
        t.satOn = !t.satOn;
        if (t.satOn && t.sat < 0.1) t.sat = 0.22;
        engine.restartPlayback();
        renderTrackHeaders();
        renderMixer();
      };
      const fdr = document.createElement('input');
      fdr.type = 'range'; fdr.className = 'trk-fader-mini';
      fdr.min = '-60'; fdr.max = '6'; fdr.step = '0.2'; fdr.value = String(t.faderDb);
      fdr.onclick = (e) => e.stopPropagation();
      fdr.oninput = (e) => {
        engine.setTrackFader(t.id, parseFloat(e.target.value));
        syncMixerFaderDisplays();
      };
      fdr.ondblclick = (e) => {
        e.stopPropagation();
        engine.setTrackFader(t.id, 0);
        fdr.value = '0';
        syncMixerFaderDisplays();
      };
      mid.append(bAn, bSat, fdr);

      const vuWrap = document.createElement('div');
      vuWrap.className = 'trk-vu-bar';
      const vuC = document.createElement('canvas');
      vuC.width = 200; vuC.height = 6;
      vuWrap.appendChild(vuC);
      ui.miniVuCanvases.set(t.id, vuC);

      body.append(top, mid, vuWrap);
      row.append(bar, body);
      list.appendChild(row);
    }

    const sel = engine.getTrack(engine.selectedTrackId);
    if ($('selTrackIndicator') && sel) {
      $('selTrackIndicator').textContent = (ui.lang === 'ko' ? '선택: ' : 'Selected: ') + sel.name;
    }
  }

  function renderMixer() {
    const rack = $('mixerRack');
    if (!rack) return;
    rack.innerHTML = '';
    ui.vuCanvases.clear();

    // 1. Track Channel Strips
    for (const t of engine.tracks) {
      const strip = document.createElement('div');
      strip.className = 'ch-strip' + (t.id === engine.selectedTrackId ? ' selected' : '');
      strip.dataset.trackId = t.id;
      strip.addEventListener('click', () => {
        engine.selectedTrackId = t.id;
        renderTrackHeaders();
        renderMixer();
        renderInserts();
        updateGuideStrip();
      });

      // Top Analog VU Needle Canvas
      const vuBox = document.createElement('div');
      vuBox.className = 'ch-vu-box';
      const vuC = document.createElement('canvas');
      vuC.width = 104; vuC.height = 42;
      vuBox.appendChild(vuC);
      ui.vuCanvases.set(t.id, vuC);

      // [✨분석] + [SAT] 1-click buttons
      const actRow = document.createElement('div');
      actRow.className = 'ch-actions-row';
      const bAn = document.createElement('button');
      bAn.className = 'mini-btn ai'; bAn.textContent = '✨분석';
      bAn.onclick = (e) => { e.stopPropagation(); analyzeSingleTrack(t); };
      const bSat = document.createElement('button');
      bSat.className = 'mini-btn sat' + (t.satOn ? ' on' : ''); bSat.textContent = 'SAT';
      bSat.onclick = (e) => {
        e.stopPropagation();
        t.satOn = !t.satOn;
        if (t.satOn && t.sat < 0.1) t.sat = 0.22;
        engine.restartPlayback();
        renderTrackHeaders(); renderMixer();
      };
      actRow.append(bAn, bSat);

      // Vertical-Drag Pan & Trim Knobs
      const knobRow = document.createElement('div');
      knobRow.className = 'ch-knobs-row';
      const kPan = createKnob({
        id: 'pan_' + t.id, label: 'PAN', min: -100, max: 100, value: Math.round(t.pan * 100), defaultValue: 0, step: 1,
        format: (v) => (Math.abs(v) < 2 ? 'C' : (v < 0 ? 'L' + Math.round(-v) : 'R' + Math.round(v))),
        onChange: (v) => { t.pan = v / 100; engine.syncLiveParams(); },
        onCommit: () => { engine.pushHistory('Pan ' + t.name); },
      });
      const kTrim = createKnob({
        id: 'trim_' + t.id, label: 'GAIN', min: -18, max: 18, value: t.trimDb, defaultValue: 0, step: 0.2, unit: 'dB',
        format: (v) => (v >= 0 ? '+' : '') + v.toFixed(1),
        onChange: (v) => { t.trimDb = v; engine.syncLiveParams(); },
        onCommit: () => { engine.pushHistory('Trim ' + t.name); refreshAllDiagnostics(); },
      });
      knobRow.append(kPan, kTrim);

      // Log-Scale Vertical dB Fader
      const faderArea = document.createElement('div');
      faderArea.className = 'ch-fader-area';
      const dbLbl = document.createElement('div');
      dbLbl.className = 'v-fader-db';
      dbLbl.dataset.faderDb = t.id;
      dbLbl.textContent = formatDb(t.faderDb);

      const fader = createVerticalFader(
        t.faderDb,
        (db) => {
          engine.setTrackFader(t.id, db);
          syncMixerFaderDisplays();
        },
        () => { engine.pushHistory('Fader ' + t.name); refreshAllDiagnostics(); }
      );
      faderArea.appendChild(fader);

      const lbl = document.createElement('div');
      lbl.className = 'ch-label';
      lbl.style.borderBottom = '2px solid ' + t.color;
      lbl.textContent = t.name;

      strip.append(vuBox, actRow, knobRow, faderArea, dbLbl, lbl);
      rack.appendChild(strip);
    }

    // 2. MixBus 1 Strip
    const busStrip = document.createElement('div');
    busStrip.className = 'ch-strip bus-strip';
    const busDb = document.createElement('div');
    busDb.className = 'v-fader-db';
    busDb.textContent = formatDb(engine.mixBus.faderDb);
    const busFader = createVerticalFader(engine.mixBus.faderDb, (db) => {
      engine.mixBus.faderDb = db; busDb.textContent = formatDb(db); engine.syncLiveParams();
    }, () => { engine.pushHistory('MixBus Fader'); refreshAllDiagnostics(); });
    const busFWrap = document.createElement('div'); busFWrap.className = 'ch-fader-area'; busFWrap.appendChild(busFader);
    busStrip.innerHTML = `<div style="font-size:10px;color:var(--teal);text-align:center;font-weight:700;">MIXBUS 1</div>
      <div class="ch-actions-row"><button type="button" class="mini-btn sat on" id="btnBusGlue">GLUE</button></div>`;
    busStrip.append(busFWrap, busDb, Object.assign(document.createElement('div'), { className: 'ch-label', textContent: 'MixBus 1' }));
    rack.appendChild(busStrip);

    // 3. AUX Space Strip
    const auxStrip = document.createElement('div');
    auxStrip.className = 'ch-strip bus-strip';
    const auxDb = document.createElement('div');
    auxDb.className = 'v-fader-db';
    auxDb.textContent = formatDb(engine.aux.reverbDb);
    const auxFader = createVerticalFader(engine.aux.reverbDb, (db) => {
      engine.aux.reverbDb = db; auxDb.textContent = formatDb(db); engine.syncLiveParams();
    }, () => engine.pushHistory('AUX Return'));
    const auxFWrap = document.createElement('div'); auxFWrap.className = 'ch-fader-area'; auxFWrap.appendChild(auxFader);
    auxStrip.innerHTML = `<div style="font-size:10px;color:var(--teal);text-align:center;font-weight:700;">AUX SPACE</div>
      <div style="font-size:9.5px;color:var(--tx-3);text-align:center;">320Hz-7.5kHz</div>`;
    auxStrip.append(auxFWrap, auxDb, Object.assign(document.createElement('div'), { className: 'ch-label', textContent: 'AUX Rev/Dly' }));
    rack.appendChild(auxStrip);

    // 4. MASTER Strip
    const mStrip = document.createElement('div');
    mStrip.className = 'ch-strip master-strip';
    const mVuBox = document.createElement('div');
    mVuBox.className = 'ch-vu-box';
    const mVuC = document.createElement('canvas'); mVuC.width = 190; mVuC.height = 42;
    mVuBox.appendChild(mVuC);
    ui.vuCanvases.set('MASTER', mVuC);

    const mInfo = document.createElement('div');
    mInfo.className = 'num';
    mInfo.id = 'mixerMasterReadout';
    mInfo.style.cssText = 'display:flex;justify-content:space-between;font-size:10.5px;color:var(--gold);background:#090b0f;padding:4px 6px;border-radius:4px;';
    mInfo.textContent = 'LUFS -- | TP --';

    const mRow = document.createElement('div');
    mRow.style.cssText = 'display:flex;align-items:stretch;flex:1;gap:8px;';
    const mDb = document.createElement('div'); mDb.className = 'v-fader-db'; mDb.textContent = formatDb(engine.master.faderDb);
    const mFader = createVerticalFader(engine.master.faderDb, (db) => {
      engine.master.faderDb = db; mDb.textContent = formatDb(db); engine.syncLiveParams();
    }, () => { engine.pushHistory('Master Fader'); refreshAllDiagnostics(); });

    const mKnobs = document.createElement('div');
    mKnobs.style.cssText = 'flex:1;display:flex;flex-direction:column;justify-content:space-around;align-items:center;';
    const kCeil = createKnob({
      id: 'master_ceil', label: 'CEIL', min: -3.0, max: -0.1, value: engine.master.ceilingDbtp, defaultValue: -1.0, step: 0.1, unit: 'dB',
      format: (v) => v.toFixed(1),
      onChange: (v) => { engine.master.ceilingDbtp = v; },
      onCommit: () => { engine.pushHistory('Master Ceiling'); refreshAllDiagnostics(); },
    });
    const kWidth = createKnob({
      id: 'master_width', label: 'WIDTH', min: 0, max: 160, value: Math.round(engine.master.stereoWidth * 100), defaultValue: 100, step: 1, unit: '%',
      format: (v) => Math.round(v) + '%',
      onChange: (v) => { engine.master.stereoWidth = v / 100; },
      onCommit: () => { engine.pushHistory('Master Width'); refreshAllDiagnostics(); },
    });
    mKnobs.append(kCeil, kWidth);
    mRow.append(mFader, mKnobs);

    mStrip.append(mVuBox, mInfo, mRow, mDb, Object.assign(document.createElement('div'), { className: 'ch-label', textContent: 'MASTER OUT (-1.0 dBTP)' }));
    rack.appendChild(mStrip);
  }

  function syncMixerFaderDisplays() {
    for (const t of engine.tracks) {
      const el = document.querySelector(`[data-fader-db="${t.id}"]`);
      if (el) el.textContent = formatDb(t.faderDb);
    }
  }

  function renderQuickActions() {
    const qa = window.MS_KNOWLEDGE.quick_actions;
    const tabsEl = $('qaTabs');
    const gridEl = $('qaGrid');
    if (!tabsEl || !gridEl) return;

    tabsEl.innerHTML = '';
    for (const tab of qa.tabs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (tab.id === ui.activeQaTab ? ' gold active' : '');
      b.textContent = ui.lang === 'ko' ? tab.label_ko : tab.label_en;
      b.onclick = () => { ui.activeQaTab = tab.id; renderQuickActions(); };
      tabsEl.appendChild(b);
    }

    gridEl.innerHTML = '';
    const items = qa.actions.filter((a) => a.tab === ui.activeQaTab);
    for (const act of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'qa-btn';
      b.innerHTML = `<strong>${ui.lang === 'ko' ? act.label_ko : act.label_en}</strong><small>${act.plugin_name}</small>`;
      b.onclick = () => executeQuickAction(act);
      gridEl.appendChild(b);
    }
  }

  function executeQuickAction(act) {
    const p = act.patch || {};
    if (p.monitorAction) {
      if (p.monitorAction === 'toggle_lufs_ab') {
        toggleAbMode();
        return;
      }
      const modeMap = {
        toggle_mono: engine.master.monitorMode === 'mono' ? 'full' : 'mono',
        toggle_side: engine.master.monitorMode === 'side' ? 'full' : 'side',
        band_low: 'band_low', band_mid: 'band_mid', band_high: 'band_high',
        sim_phone: 'sim_phone', sim_aac128: 'sim_aac128', sim_ogg160: 'sim_ogg160',
        reset_monitor: 'full',
      };
      engine.master.monitorMode = modeMap[p.monitorAction] || 'full';
      engine.restartPlayback();
      syncCodecButtons();
      showToast('모니터 모드: ' + act.label_ko);
      return;
    }
    if (p.revertTrackAi) {
      const t = engine.getTrack(engine.selectedTrackId);
      if (t) { t.inserts = []; engine.recomputeLufsAbTrim(); engine.restartPlayback(); }
      renderTrackHeaders(); renderInserts(); refreshAllDiagnostics();
      showToast('선택 트랙 AI 인서트를 모두 원복했어요.');
      return;
    }
    const target = (act.tab === 'song_tone' || act.tab === 'cleanup') ? 'master' : engine.selectedTrackId;
    const report = ai.applyAndVerify(target, act.plugin_name, p, act.id);
    if (engine.playing) engine.restartPlayback();
    renderTrackHeaders();
    renderInserts();
    refreshAllDiagnostics();
    showToast(`${act.label_ko} 적용 완료 · TP ${report.after.tp} dBTP (LUFS A/B ${report.lufsMatchedAbTrimDb >= 0 ? '+' : ''}${report.lufsMatchedAbTrimDb} dB)`);
  }

  function renderInserts() {
    const list = $('insertList');
    if (!list) return;
    list.innerHTML = '';
    const sel = engine.getTrack(engine.selectedTrackId);
    const all = [
      ...engine.master.inserts.map((x) => ({ scope: 'master', label: 'MASTER', ins: x })),
      ...(sel ? sel.inserts.map((x) => ({ scope: sel.id, label: sel.name, ins: x })) : []),
    ];
    if (!all.length) {
      list.innerHTML = '<div style="font-size:11px;color:var(--tx-3);padding:8px 0;">아직 적용된 AI 인서트가 없어요. 퀵 액션이나 AI 추천을 누르면 이곳에 이름 있는 플러그인으로 기록됩니다.</div>';
      return;
    }
    for (const row of all) {
      const item = document.createElement('div');
      item.className = 'ins-item' + (row.ins.bypass ? ' bypassed' : '');
      item.innerHTML = `<div><strong style="font-size:11px;color:var(--tx-1);">${row.ins.name}</strong><div style="font-size:9.5px;color:var(--tx-3);">${row.label} · ${row.ins.createdAt}</div></div>`;
      const btns = document.createElement('div');
      btns.style.display = 'flex'; btns.style.gap = '3px';
      const bByp = document.createElement('button');
      bByp.className = 'mini-btn' + (row.ins.bypass ? '' : ' on');
      bByp.textContent = row.ins.bypass ? 'OFF' : 'ON';
      bByp.onclick = () => { engine.toggleInsertBypass(row.scope, row.ins.id); if (engine.playing) engine.restartPlayback(); renderInserts(); refreshAllDiagnostics(); };
      const bDel = document.createElement('button');
      bDel.className = 'mini-btn'; bDel.textContent = '✕';
      bDel.onclick = () => { engine.removeInsert(row.scope, row.ins.id); if (engine.playing) engine.restartPlayback(); renderTrackHeaders(); renderInserts(); refreshAllDiagnostics(); };
      btns.append(bByp, bDel);
      item.appendChild(btns);
      list.appendChild(item);
    }
  }

  function renderDoctor() {
    const grid = $('doctorCards');
    if (!grid) return;
    const { issues } = ai.runAudioDoctor();
    grid.innerHTML = '';
    for (const iss of issues) {
      const card = document.createElement('div');
      card.className = 'studio-card ' + iss.status;
      const badgeTxt = iss.status === 'ok' ? '정상' : (iss.status === 'critical' ? '긴급 복원 필요' : '정리 권장');
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${iss.label_ko}</strong>
          <span class="badge ${iss.status}">${badgeTxt}</span>
        </div>
        <div class="num" style="color:var(--teal);font-size:12px;">실측값: ${iss.measured}</div>
      `;
      if (iss.status !== 'ok') {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'btn gold';
        btn.textContent = iss.fixPlugin + ' 적용';
        btn.onclick = () => {
          ai.applyAndVerify('master', iss.fixPlugin, iss.fixPatch, iss.id);
          if (engine.playing) engine.restartPlayback();
          renderInserts(); refreshAllDiagnostics();
          showToast(iss.label_ko + ' 복원 완료');
        };
        card.appendChild(btn);
      }
      grid.appendChild(card);
    }
  }

  function renderInstrumentGuides() {
    const grid = $('guideCards');
    if (!grid) return;
    grid.innerHTML = '';
    for (const g of window.MS_AI.INSTRUMENT_GUIDES) {
      const card = document.createElement('div');
      card.className = 'studio-card';
      card.innerHTML = `
        <strong style="color:var(--gold);">${ui.lang === 'ko' ? g.title_ko : g.title_en}</strong>
        <p style="font-size:11px;color:var(--tx-2);">${g.summary_ko}</p>
        <ul style="padding-left:15px;font-size:10.5px;color:var(--tx-3);display:flex;flex-direction:column;gap:2px;">
          ${g.checklist_ko.map((c) => `<li>${c}</li>`).join('')}
        </ul>
      `;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn teal';
      btn.textContent = '내 트랙에 바로 시범 적용';
      btn.onclick = () => {
        const targetTrk = engine.tracks.find((t) => t.role === g.role) || engine.getTrack(engine.selectedTrackId);
        if (targetTrk) {
          ai.applyAndVerify(targetTrk.id, g.demoPlugin, g.demoPatch, 'guide_' + g.role);
          if (engine.playing) engine.restartPlayback();
          renderTrackHeaders(); renderInserts(); refreshAllDiagnostics();
          showToast(`${targetTrk.name} 트랙에 '${g.demoPlugin}' 시범 적용 완료!`);
        }
      };
      card.appendChild(btn);
      grid.appendChild(card);
    }
  }

  function updateGuideStrip() {
    const sel = engine.getTrack(engine.selectedTrackId);
    const guide = window.MS_AI.INSTRUMENT_GUIDES.find((g) => g.role === sel?.role) || window.MS_AI.INSTRUMENT_GUIDES[0];
    if ($('guideStripText') && sel) {
      $('guideStripText').textContent = `[${sel.name} 가이드] ${guide.summary_ko}`;
    }
    const btn = $('btnGuideQuickApply');
    if (btn && sel) {
      btn.onclick = () => {
        ai.applyAndVerify(sel.id, guide.demoPlugin, guide.demoPatch, 'guide_' + guide.role);
        if (engine.playing) engine.restartPlayback();
        renderTrackHeaders(); renderInserts(); refreshAllDiagnostics();
        showToast(`${sel.name}에 가이드 처방을 바로 적용했어요.`);
      };
    }
  }

  function renderMasterProfiles() {
    const profiles = window.MS_KNOWLEDGE.master_profiles.profiles;
    const catSel = $('selStyleCat');
    if (catSel && catSel.options.length === 0) {
      const cats = ['ALL', ...Array.from(new Set(profiles.map((p) => p.category)))];
      for (const c of cats) {
        const opt = document.createElement('option');
        opt.value = c; opt.textContent = c === 'ALL' ? '전체 거장 스타일 (30종)' : c;
        catSel.appendChild(opt);
      }
      catSel.onchange = () => { ui.activeStyleCat = catSel.value; renderMasterProfiles(); };
    }
    const list = $('masterProfileList');
    if (!list) return;
    list.innerHTML = '';
    const filtered = ui.activeStyleCat === 'ALL' ? profiles : profiles.filter((p) => p.category === ui.activeStyleCat);
    $('styleCountBadge').textContent = filtered.length + '종';
    for (const p of filtered) {
      const row = document.createElement('div');
      row.className = 'profile-row' + (p.id === ui.selectedProfileId ? ' active' : '');
      row.innerHTML = `
        <div>
          <strong style="font-size:11px;">${ui.lang === 'ko' ? p.name_ko : p.name_en}</strong>
          <div class="num" style="font-size:9.5px;color:var(--tx-3);">${p.category} · ${p.target_lufs} LUFS · LRA ${p.target_lra} · ${p.sat_mode}</div>
        </div>
        <button type="button" class="mini-btn ai">매칭</button>
      `;
      row.onclick = () => {
        ui.selectedProfileId = p.id;
        const m = ai.matchMasterProfile(p.id);
        if (m) {
          ai.applyAndVerify('master', 'MS Style: ' + p.name_ko, m.patch, 'style_' + p.id);
          if (engine.playing) engine.restartPlayback();
          $('mixmapMaster').innerHTML = `${p.name_ko}<br>LUFS ${p.target_lufs} · Width ${(p.target_width * 100).toFixed(0)}%<br>Mud ${p.target_7band_dbfs.mud} / Air ${p.target_7band_dbfs.air}`;
          renderMasterProfiles(); renderInserts(); refreshAllDiagnostics();
          showToast(`거장 스타일 '${p.name_ko}' 매칭 적용 완료!`);
        }
      };
      list.appendChild(row);
    }
  }

  function refreshAllDiagnostics() {
    const { telemetry: m, findings } = ai.diagnose();

    // Update top/right real telemetry tiles
    const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    setTxt('rtLufs', m.integrated_lufs.toFixed(1) + ' LU');
    setTxt('rtTp', m.true_peak_dbtp.toFixed(2) + ' dBTP');
    setTxt('rtLowPhase', (m.low_end_phase_correlation >= 0 ? '+' : '') + m.low_end_phase_correlation.toFixed(2));
    setTxt('mLufsI', m.integrated_lufs.toFixed(1));
    setTxt('mLufsS', m.short_term_lufs.toFixed(1));
    setTxt('mLra', m.lra_lu.toFixed(1));
    setTxt('mPlr', m.plr_db.toFixed(1) + '/' + m.psr_db.toFixed(1));
    setTxt('mCrest', m.crest_factor_db.toFixed(1));
    setTxt('mMonoLoss', m.mono_sum_loss_db.toFixed(1) + ' dB');
    setTxt('mixerMasterReadout', `LUFS ${m.integrated_lufs.toFixed(1)} | TP ${m.true_peak_dbtp.toFixed(2)}`);
    setTxt('simpleMetricsLine', `LUFS ${m.integrated_lufs.toFixed(1)} | True Peak ${m.true_peak_dbtp.toFixed(2)} dBTP | Phase ${m.phase_correlation.toFixed(2)} | Clip ${m.clipping_count}`);
    setTxt('stagePhaseReadout', `Phase: ${m.phase_correlation >= 0 ? '+' : ''}${m.phase_correlation.toFixed(2)} | Low(<120Hz): ${m.low_end_phase_correlation >= 0 ? '+' : ''}${m.low_end_phase_correlation.toFixed(2)} | Mono Loss: ${m.mono_sum_loss_db.toFixed(1)} dB`);

    // MIX MAP 2-Layer Scores (Right: Mix [Balance/Clarity/Space], Left: Master [Tone/Punch/Dynamics])
    const mm = ai.computeMixMap2Layer(m);
    const barRow = (lbl, val, col) => `<div class="score-row"><span>${lbl}</span><div class="score-bar"><i style="width:${val}%;background:${col};"></i></div><b class="num">${val}</b></div>`;
    if ($('mixmapMix')) {
      $('mixmapMix').innerHTML =
        barRow('밸런스', mm.mix.balance, 'var(--teal)') +
        barRow('선명함', mm.mix.clarity, 'var(--teal)') +
        barRow('공간감', mm.mix.space, 'var(--teal)') +
        (mm.aiPreBaked ? '<div style="margin-top:4px;color:var(--gold);font-size:9.5px;">🤖 AI 소스 감지: 잔향·압축 중복 방지 활성</div>' : '');
    }
    if ($('mixmapMaster') && !ui.selectedProfileId) {
      $('mixmapMaster').innerHTML =
        barRow('음색', mm.master.tone, 'var(--gold)') +
        barRow('펀치', mm.master.punch, 'var(--gold)') +
        barRow('다이내믹', mm.master.dynamics, 'var(--gold)');
    }

    // AI Copilot Findings List (17 Domains + MS Guardrails)
    const fList = $('aiFindingsList');
    if (fList) {
      fList.innerHTML = '';
      if (!findings.length) {
        fList.innerHTML = '<div class="studio-card ok"><strong style="color:var(--ok);">17대 도메인 점검 통과</strong><div style="font-size:11px;color:var(--tx-2);">현재 LUFS·위상·스펙트럼·True Peak가 안전 범위입니다.</div></div>';
      } else {
        for (const f of findings.slice(0, 4)) {
          const card = document.createElement('div');
          card.className = 'studio-card ' + (f.severity === 'critical' ? 'critical' : (f.severity === 'high' ? 'warn' : ''));
          card.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
              <strong style="font-size:11px;">${f.symptomKo}</strong>
              <span class="badge ${f.severity === 'critical' ? 'critical' : 'warn'}">${f.domainTitleKo.split(' ')[0]}</span>
            </div>
            <div style="font-size:10.5px;color:var(--tx-2);">${f.rationaleKo}</div>
            ${f.guardrailNotes.length ? `<div style="font-size:9.5px;color:var(--gold);">🛡 ${f.guardrailNotes[0]}</div>` : ''}
          `;
          const actRow = document.createElement('div');
          actRow.style.cssText = 'display:flex;gap:5px;margin-top:2px;';
          const bFix = document.createElement('button');
          bFix.type = 'button'; bFix.className = 'btn gold'; bFix.style.flex = '1';
          bFix.textContent = '맞추기 (' + f.pluginName + ')';
          bFix.onclick = () => {
            const rep = ai.applyAndVerify('master', f.pluginName, f.patch, f.domainId);
            if (engine.playing) engine.restartPlayback();
            renderInserts(); refreshAllDiagnostics();
            showToast(`적용 및 재검증 완료 (TP ${rep.after.tp} dBTP · 클리핑 ${rep.after.clip})`);
          };
          const bRej = document.createElement('button');
          bRej.type = 'button'; bRej.className = 'btn'; bRej.textContent = '건너뛰기';
          bRej.onclick = () => {
            ai.recordTasteFeedback(false, f.patch);
            card.remove();
            showToast('취향 메모리에 반영했어요 (로컬 학습)');
          };
          actRow.append(bFix, bRej);
          card.appendChild(actRow);
          fList.appendChild(card);
        }
      }
    }

    // Dynamic Masking Heatmap
    const mh = $('maskingHeatmap');
    if (mh) {
      mh.innerHTML = '';
      if (!m.masking_conflicts.length) {
        mh.innerHTML = '<div style="color:var(--ok);">현재 심각한 주파수 마스킹 충돌이 없어요.</div>';
      } else {
        for (const c of m.masking_conflicts.slice(0, 5)) {
          const pct = Math.round(c.severity * 100);
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
          row.innerHTML = `<span>${c.trackA} ↔ ${c.trackB} <em style="color:var(--gold);font-style:normal;">(${c.band})</em></span>
            <div style="width:72px;height:6px;background:#0a0c11;border-radius:3px;overflow:hidden;"><div style="width:${pct}%;height:100%;background:${pct > 65 ? 'var(--coral)' : 'var(--gold)'};"></div></div>`;
          mh.appendChild(row);
        }
      }
    }

    // 3D Stage Clashes
    const sc = $('stageClashList');
    if (sc) {
      if (!m.stage_clashes.length) {
        sc.innerHTML = '<span style="color:var(--ok);">무대 내 동일 위치·동일 주파수 충돌 0건 (안전)</span>';
      } else {
        sc.innerHTML = m.stage_clashes.map((c) => `<div style="color:var(--coral);">⚠ 붉은 파동 경고: <b>${c.trackA}</b> ↔ <b>${c.trackB}</b> (${c.band} 대역 겹침 — 좌/우 또는 앞/뒤로 분리 권장)</div>`).join('');
      }
    }

    // Platform Forecast Table
    const pt = $('platformTblBody');
    if (pt) {
      const rows = ai.computePlatformForecast(m);
      pt.innerHTML = rows.map((r) => `
        <tr>
          <td>${ui.lang === 'ko' ? r.name_ko : r.name_en}</td>
          <td class="num">${r.targetLufs}</td>
          <td class="num" style="color:${r.gainAdjDb < -3 ? 'var(--warn)' : 'var(--teal)'};">${r.gainAdjDb >= 0 ? '+' : ''}${r.gainAdjDb} dB</td>
          <td class="num" style="color:${r.tpRisk === 'warn' ? 'var(--coral)' : 'var(--ok)'};">${r.projectedTp}</td>
        </tr>
      `).join('');
    }

    renderDoctor();
    drawSpectrum(m);
  }

  function analyzeSingleTrack(track) {
    const tb = engine.renderMixBuffers({ maxSec: 4.0, onlyTrackId: track.id, bypassAi: false });
    const tm = window.MS_METRICS_CORE.analyzeStereoBuffer(tb.L, tb.R, tb.sr);
    const mudDiff = tm.band_energy_7band.mud.dbfs - tm.band_energy_7band.presence.dbfs;
    let msg = `[${track.name} 실측] LUFS ${tm.integrated_lufs} | TP ${tm.true_peak_dbtp} dBTP | Low Phase ${tm.low_end_phase_correlation}`;
    if (mudDiff > 6.5) msg += ' → 280 Hz 머드 정리 권장';
    else if (tm.low_end_phase_correlation < 0.5) msg += ' → 저역 위상 모노 복원 권장';
    else msg += ' → 밸런스 양호';
    showToast(msg);
  }

  function toggleAbMode() {
    engine.master.abBypass = !engine.master.abBypass;
    if (engine.playing) engine.restartPlayback();
    const btn = $('btnAbLufs');
    if (btn) {
      btn.classList.toggle('active', !engine.master.abBypass);
      btn.textContent = engine.master.abBypass
        ? 'A/B (A · 원본 바이패스)'
        : `A/B (B · LUFS 매칭 ${engine.master.abTrimDb >= 0 ? '+' : ''}${engine.master.abTrimDb}dB)`;
    }
    showToast(engine.master.abBypass ? 'A 모드: 원본 바이패스 청취' : 'B 모드: LUFS 동일 음량 매칭 청취');
  }

  function openReportModal() {
    const body = $('reportModalBody');
    const m = ai.lastTelemetry || ai.extractTelemetry();
    const rep = ai.lastReport;
    let html = `
      <div class="studio-card">
        <strong style="color:var(--gold);">현재 마스터 실측 요약 (ITU-R BS.1770-4 · 4× True Peak)</strong>
        <div class="num" style="font-size:11.5px;color:var(--teal);margin-top:4px;">
          Integrated LUFS: ${m.integrated_lufs} LUFS | Short-Term Max: ${m.short_term_lufs} LUFS | LRA: ${m.lra_lu} LU<br>
          True Peak: ${m.true_peak_dbtp} dBTP | Crest: ${m.crest_factor_db} dB | PLR: ${m.plr_db} dB<br>
          Phase Corr: ${m.phase_correlation} | Low-End(&lt;120Hz) Phase: ${m.low_end_phase_correlation} | Mono Loss: ${m.mono_sum_loss_db} dB<br>
          Clipping Count: ${m.clipping_count} | DC Offset: ${m.dc_offset} | Active AI Inserts: ${engine.master.inserts.length}
        </div>
      </div>
    `;
    if (rep) {
      html += `
        <div class="studio-card ${rep.verified ? 'ok' : 'warn'}">
          <strong style="color:var(--ok);">최근 AI 적용 전/후 사후 재분석 검증 — ${rep.pluginName} (${rep.timestamp})</strong>
          <table class="data-tbl num" style="margin-top:4px;">
            <thead><tr><th>항목</th><th>적용 전 (Before)</th><th>적용 후 (After)</th><th>검증</th></tr></thead>
            <tbody>
              <tr><td>Integrated LUFS</td><td>${rep.before.lufs}</td><td>${rep.after.lufs}</td><td>A/B Trim ${rep.lufsMatchedAbTrimDb >= 0 ? '+' : ''}${rep.lufsMatchedAbTrimDb} dB</td></tr>
              <tr><td>True Peak (dBTP)</td><td>${rep.before.tp}</td><td>${rep.after.tp}</td><td>${rep.after.tp <= -0.95 ? 'PASS (≤ -1.0)' : 'CHECK'}</td></tr>
              <tr><td>Low Phase (&lt;120Hz)</td><td>${rep.before.lowPhase}</td><td>${rep.after.lowPhase}</td><td>${rep.after.lowPhase >= rep.before.lowPhase ? 'OK' : 'SHIFT'}</td></tr>
              <tr><td>Mud (200-400Hz)</td><td>${rep.before.mud} dBFS</td><td>${rep.after.mud} dBFS</td><td>${(rep.after.mud - rep.before.mud).toFixed(2)} dB</td></tr>
              <tr><td>Sibilance (3-8kHz)</td><td>${rep.before.sib} dBFS</td><td>${rep.after.sib} dBFS</td><td>${(rep.after.sib - rep.before.sib).toFixed(2)} dB</td></tr>
              <tr><td>Clipping Samples</td><td>${rep.before.clip}</td><td>${rep.after.clip}</td><td>${rep.after.clip === 0 ? 'PASS (0)' : 'CLIP'}</td></tr>
            </tbody>
          </table>
        </div>
      `;
    }
    html += `
      <div class="studio-card">
        <strong style="color:var(--tx-2);">7대역 스펙트럼 실측 (4096-pt Hann FFT)</strong>
        <div class="num" style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;font-size:10px;margin-top:4px;">
          ${Object.entries(m.band_energy_7band).map(([k, v]) => `<div style="background:#0a0c11;padding:4px;border-radius:3px;"><div style="color:var(--tx-3);">${k.toUpperCase()}</div><div style="color:var(--gold);">${v.dbfs}</div><div>${v.share_pct}%</div></div>`).join('')}
        </div>
      </div>
    `;
    body.innerHTML = html;
    $('reportModal').classList.add('open');
  }

  // =========================================================================
  // 5. 60FPS CANVAS ISOLATED RENDERING (Timeline, VU Needles, Spectrum, Stage)
  // =========================================================================
  function drawTimeline() {
    if (window.MS_MICRO_EDIT && window.MS_MICRO_EDIT.drawFrame) {
      window.MS_MICRO_EDIT.drawFrame();
      return;
    }
    const canvas = $('timelineCanvas');
    const wrap = $('timelineWrap');
    if (!canvas || !wrap || ui.mode === 'simple') return;
    const dpr = Math.min(window.devicePixelRatio || 1, ui.liteMode ? 1 : 2);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (w < 10 || h < 10) return;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#0c0e13';
    ctx.fillRect(0, 0, w, h);

    const rulerH = 22;
    ctx.fillStyle = '#141820';
    ctx.fillRect(0, 0, w, rulerH);

    // Grid & Ruler (Beat = 60/bpm)
    const beatSec = 60 / engine.bpm;
    const barSec = beatSec * 4;
    const startSec = ui.scrollSec;
    const endSec = startSec + w / ui.pxPerSec;

    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.fillStyle = '#8b96a9';
    ctx.font = '10px ui-monospace, Menlo, monospace';
    const firstBar = Math.max(0, Math.floor(startSec / barSec));
    for (let bar = firstBar; bar * barSec <= endSec + barSec; bar++) {
      const x = (bar * barSec - startSec) * ui.pxPerSec;
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255,255,255,0.11)';
      ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.fillText(String(bar + 1) + '.1', x + 4, 14);
      for (let b = 1; b < 4; b++) {
        const bx = ((bar * barSec + b * beatSec) - startSec) * ui.pxPerSec;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255,255,255,0.035)';
        ctx.moveTo(bx, rulerH); ctx.lineTo(bx, h); ctx.stroke();
      }
    }

    // Track Rows & Clips + Cached Waveforms
    const scrollY = $('trackHeaderList') ? $('trackHeaderList').scrollTop : 0;
    for (let idx = 0; idx < engine.tracks.length; idx++) {
      const t = engine.tracks[idx];
      const y = rulerH + idx * ui.trackHeight - scrollY;
      const th = ui.trackHeight;
      if (y + th < rulerH || y > h) continue;

      ctx.fillStyle = t.id === engine.selectedTrackId ? 'rgba(232,184,86,0.05)' : (idx % 2 ? 'rgba(255,255,255,0.015)' : 'transparent');
      ctx.fillRect(0, y, w, th);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(0, y + th); ctx.lineTo(w, y + th); ctx.stroke();

      const peaks = ui.wavePeaks.get(t.id);
      for (const c of t.clips) {
        const cx = (c.start - startSec) * ui.pxPerSec;
        const cw = c.duration * ui.pxPerSec;
        if (cx + cw < 0 || cx > w) continue;

        ctx.fillStyle = 'rgba(26, 31, 42, 0.92)';
        ctx.strokeStyle = t.color;
        ctx.lineWidth = t.id === engine.selectedTrackId ? 1.5 : 1;
        ctx.fillRect(cx, y + 3, cw, th - 6);
        ctx.strokeRect(cx + 0.5, y + 3.5, cw - 1, th - 7);

        // Clip Header Strip
        ctx.fillStyle = t.color;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(cx, y + 3, cw, 14);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#eceff4';
        ctx.font = '10px -apple-system, sans-serif';
        ctx.fillText(t.name, cx + 6, y + 13);

        // Waveform (scales visually with Clip Gain ±24 dB!)
        const clipLin = window.MS_AUDIO.dbToLin(c.gainDb || 0);
        if (peaks) {
          const midY = y + 17 + (th - 22) / 2;
          const amp = (th - 26) * 0.48;
          ctx.fillStyle = t.color;
          ctx.globalAlpha = t.mute ? 0.28 : 0.82;
          const drawCols = Math.max(8, Math.min(Math.floor(cw), 600));
          const bufDur = t.buffers[0].length / engine.sampleRate;
          for (let px = 0; px < drawCols; px++) {
            const frac = (c.offset + (px / drawCols) * c.duration) / Math.max(0.01, bufDur);
            const bi = Math.min(peaks.length - 1, Math.max(0, Math.floor(frac * peaks.length)));
            const v = Math.min(amp, peaks[bi] * clipLin * amp);
            const xPos = cx + (px / drawCols) * cw;
            ctx.fillRect(xPos, midY - v, Math.max(1, cw / drawCols), Math.max(1.5, v * 2));
          }
          ctx.globalAlpha = 1;
        }
        // Clip Gain Horizontal Gold Line (±24 dB)
        const gainNorm = ((c.gainDb || 0) + 24) / 48;
        const gy = y + th - 6 - gainNorm * (th - 26);
        ctx.strokeStyle = 'rgba(232,184,86,0.75)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(cx + 2, gy); ctx.lineTo(cx + cw - 2, gy); ctx.stroke();

        // Fade In / Out Corner Triangles
        const fiPx = Math.min(cw * 0.3, Math.max(8, (c.fadeIn || 0.02) * ui.pxPerSec));
        const foPx = Math.min(cw * 0.3, Math.max(8, (c.fadeOut || 0.05) * ui.pxPerSec));
        ctx.fillStyle = 'rgba(232,184,86,0.35)';
        ctx.beginPath(); ctx.moveTo(cx, y + 17); ctx.lineTo(cx + fiPx, y + 17); ctx.lineTo(cx, y + 29); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx + cw, y + 17); ctx.lineTo(cx + cw - foPx, y + 17); ctx.lineTo(cx + cw, y + 29); ctx.fill();
      }
    }

    // Playhead
    const cur = engine.getCurrentTime();
    const px = (cur - startSec) * ui.pxPerSec;
    if (px >= 0 && px <= w) {
      ctx.strokeStyle = '#f06578';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
      ctx.fillStyle = '#f06578';
      ctx.beginPath(); ctx.moveTo(px - 5, 0); ctx.lineTo(px + 5, 0); ctx.lineTo(px, 8); ctx.fill();
    }

    // Active Lyric Ribbon Sync
    const lyr = engine.lyrics.find((l) => cur >= l.start && cur <= l.end);
    if ($('activeLyricText')) {
      $('activeLyricText').textContent = lyr ? lyr.text : engine.lyrics[0].text;
    }

    ctx.restore();
  }

  function drawAnalogVu(canvas, level) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#ede1c8';
    ctx.fillRect(0, 0, w, h);

    // Scale Arc
    const cx = w / 2, cy = h + 8, r = h - 2;
    ctx.strokeStyle = '#3c3428';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI * 0.80, -Math.PI * 0.35); ctx.stroke();
    ctx.strokeStyle = '#c83333';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI * 0.35, -Math.PI * 0.20); ctx.stroke();

    // VU Text
    ctx.fillStyle = '#4a3f31';
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VU', cx, h - 10);

    // Needle
    const clamped = Math.max(0, Math.min(1, level));
    const ang = -Math.PI * 0.80 + clamped * (Math.PI * 0.60);
    ctx.strokeStyle = '#1b1611';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * (r + 3), cy + Math.sin(ang) * (r + 3));
    ctx.stroke();
  }

  function drawAllMeters() {
    engine.sampleMeters();
    let masterSum = 0;
    for (const t of engine.tracks) {
      masterSum = Math.max(masterSum, t.vuLevel);
      const vuC = ui.vuCanvases.get(t.id);
      if (vuC && ui.bottomOpen && ui.activeBTab === 'mixer') {
        drawAnalogVu(vuC, t.vuLevel);
      }
      const miniC = ui.miniVuCanvases.get(t.id);
      if (miniC) {
        const ctx = miniC.getContext('2d');
        const w = miniC.width, h = miniC.height;
        ctx.fillStyle = '#090b0f';
        ctx.fillRect(0, 0, w, h);
        const fillW = Math.min(1, t.vuLevel) * w;
        ctx.fillStyle = t.vuLevel > 0.86 ? '#f06578' : (t.vuLevel > 0.65 ? '#e8b856' : '#38d9c8');
        ctx.fillRect(0, 0, fillW, h);
      }
    }
    const mC = ui.vuCanvases.get('MASTER');
    if (mC && ui.bottomOpen && ui.activeBTab === 'mixer') {
      drawAnalogVu(mC, masterSum);
    }
  }

  function drawSpectrum(m) {
    const canvas = $('spectrumCanvas');
    if (!canvas) return;
    const tele = m || ai.lastTelemetry;
    if (!tele) return;
    const w = canvas.clientWidth || 280, h = canvas.clientHeight || 96;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(0, 0, w, h);

    const keys = ['sub', 'bass', 'mud', 'box', 'presence', 'sibilance', 'air'];
    const labels = ['SUB', 'BASS', 'MUD', 'BOX', 'PRES', 'SIB', 'AIR'];
    const barW = (w - 16) / keys.length;
    for (let i = 0; i < keys.length; i++) {
      const db = tele.band_energy_7band[keys[i]].dbfs;
      const norm = Math.max(0.05, Math.min(1, (db + 55) / 50));
      const bh = norm * (h - 22);
      const x = 8 + i * barW;
      ctx.fillStyle = i === 2 ? '#e8b856' : (i === 5 ? '#f06578' : '#38d9c8');
      ctx.fillRect(x + 4, h - 16 - bh, barW - 8, bh);
      ctx.fillStyle = '#8b96a9';
      ctx.font = '9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(labels[i], x + barW / 2, h - 4);
    }
  }

  function drawPanningStage() {
    const canvas = $('stageCanvas');
    if (!canvas || ui.activeBTab !== 'stage' || !ui.bottomOpen) return;
    const box = canvas.parentElement;
    const w = box.clientWidth, h = box.clientHeight;
    if (w < 20 || h < 20) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2, cy = ui.stage360 ? h / 2 : h - 16;
    const rad = Math.min(w * 0.44, ui.stage360 ? h * 0.44 : h * 0.85);

    // Stage Grid (2D Fan vs 360 Circular Immersive)
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    for (let r = 1; r <= 3; r++) {
      ctx.beginPath();
      if (ui.stage360) ctx.arc(cx, cy, (rad * r) / 3, 0, Math.PI * 2);
      else ctx.arc(cx, cy, (rad * r) / 3, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(cx, 8); ctx.lineTo(cx, h - 8); ctx.stroke();

    // 3D Frequency Clash Red Pulse Rings
    const clashes = ai.lastTelemetry?.stage_clashes || [];
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 220);
    for (const cl of clashes) {
      const tA = engine.getTrack(cl.trackAId), tB = engine.getTrack(cl.trackBId);
      if (!tA || !tB) continue;
      const pA = trackToStageXY(tA, w, h), pB = trackToStageXY(tB, w, h);
      const mx = (pA.x + pB.x) / 2, my = (pA.y + pB.y) / 2;
      ctx.strokeStyle = `rgba(240, 101, 120, ${(0.35 + 0.5 * pulse).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mx, my, 18 + pulse * 14, 0, Math.PI * 2); ctx.stroke();
    }

    // Track Nodes
    for (const t of engine.tracks) {
      const pt = trackToStageXY(t, w, h);
      ctx.fillStyle = t.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, t.id === engine.selectedTrackId ? 11 : 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0b0d11'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#eceff4';
      ctx.font = 'bold 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t.name, pt.x, pt.y - 14);
    }
  }

  function trackToStageXY(t, w, h) {
    if (ui.stage360) {
      const ang = t.pan * Math.PI * 0.85 - Math.PI / 2;
      const r = (0.25 + t.depth * 0.7) * Math.min(w, h) * 0.42;
      return { x: w / 2 + Math.cos(ang) * r, y: h / 2 + Math.sin(ang) * r };
    }
    return {
      x: w * 0.5 + t.pan * (w * 0.40),
      y: h - 22 - t.depth * (h - 46),
    };
  }

  function animationLoop() {
    ui.frameCount++;
    const step = ui.liteMode ? 3 : 1; // Lite mode throttles to 20fps
    if (ui.frameCount % step === 0) {
      if ($('oledTime')) $('oledTime').textContent = formatTime(engine.getCurrentTime());
      drawTimeline();
      drawAllMeters();
      drawPanningStage();
    }
    requestAnimationFrame(animationLoop);
  }

  // =========================================================================
  // 6. INTERACTIVE EVENTS, SPLITTERS, WHEEL CONTROLS & KEYBOARD SHORTCUTS
  // =========================================================================
  function bindSplitters() {
    function dragH(splitter, onDrag) {
      let active = false;
      splitter.addEventListener('pointerdown', (e) => { active = true; splitter.classList.add('dragging'); e.preventDefault(); });
      window.addEventListener('pointermove', (e) => { if (active) onDrag(e); });
      window.addEventListener('pointerup', () => { if (active) { active = false; splitter.classList.remove('dragging'); } });
    }
    dragH($('splitLeft'), (e) => {
      const w = Math.max(210, Math.min(320, e.clientX));
      document.documentElement.style.setProperty('--left-w', w + 'px');
    });
    dragH($('splitRight'), (e) => {
      const w = Math.max(270, Math.min(460, window.innerWidth - e.clientX));
      document.documentElement.style.setProperty('--right-w', w + 'px');
    });
    dragH($('splitBottom'), (e) => {
      const h = Math.max(170, Math.min(window.innerHeight * 0.55, window.innerHeight - e.clientY));
      document.documentElement.style.setProperty('--bottom-h', h + 'px');
    });
  }

  function bindTimelineInteractions() {
    const canvas = $('timelineCanvas');
    const wrap = $('timelineWrap');
    if (!canvas || !wrap) return;

    canvas.addEventListener('click', (e) => {
      if (window.MS_MICRO_EDIT) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rawSec = ui.scrollSec + x / ui.pxPerSec;
      const beatSec = 60 / engine.bpm;
      const sec = ui.snapGrid ? Math.round(rawSec / (beatSec / 2)) * (beatSec / 2) : rawSec;
      engine.seek(sec);
      if (y > 22) {
        const scrollY = $('trackHeaderList') ? $('trackHeaderList').scrollTop : 0;
        const idx = Math.floor((y - 22 + scrollY) / ui.trackHeight);
        if (engine.tracks[idx]) {
          engine.selectedTrackId = engine.tracks[idx].id;
          renderTrackHeaders(); renderMixer(); renderInserts(); updateGuideStrip();
        }
      }
    });

    // Pro DAW Wheel Controls: Ctrl/Cmd+Wheel = cursor zoom, Shift+Wheel = horiz scroll, Alt+Wheel = track height
    wrap.addEventListener('wheel', (e) => {
      if (window.MS_MICRO_EDIT) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const anchorSec = ui.scrollSec + cursorX / ui.pxPerSec;
        const factor = e.deltaY < 0 ? 1.18 : 0.85;
        ui.pxPerSec = Math.max(24, Math.min(320, ui.pxPerSec * factor));
        ui.scrollSec = Math.max(0, anchorSec - cursorX / ui.pxPerSec);
        $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
      } else if (e.altKey) {
        e.preventDefault();
        ui.trackHeight = Math.max(54, Math.min(120, ui.trackHeight + (e.deltaY < 0 ? 8 : -8)));
        renderTrackHeaders();
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const delta = e.shiftKey ? e.deltaY : e.deltaX;
        ui.scrollSec = Math.max(0, Math.min(Math.max(0, engine.duration - 2), ui.scrollSec + delta / ui.pxPerSec));
      }
    }, { passive: false });
  }

  function bindStageDrag() {
    const canvas = $('stageCanvas');
    if (!canvas) return;
    let dragTrk = null;
    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      for (const t of engine.tracks) {
        const pt = trackToStageXY(t, canvas.width, canvas.height);
        if (Math.hypot(pt.x - x, pt.y - y) < 16) {
          dragTrk = t;
          engine.selectedTrackId = t.id;
          break;
        }
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragTrk) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(12, Math.min(rect.width - 12, e.clientX - rect.left));
      const y = Math.max(12, Math.min(rect.height - 12, e.clientY - rect.top));
      dragTrk.pan = Math.max(-1, Math.min(1, ((x / rect.width) - 0.5) / 0.40));
      dragTrk.depth = Math.max(0.05, Math.min(0.95, 1 - (y / rect.height)));
      dragTrk.auxReverb = Number((dragTrk.depth * 0.35).toFixed(2));
      engine.syncLiveParams();
    });
    window.addEventListener('pointerup', () => {
      if (dragTrk) {
        engine.pushHistory('Stage Pan ' + dragTrk.name);
        dragTrk = null;
        renderMixer();
        refreshAllDiagnostics();
      }
    });
  }

  function syncCodecButtons() {
    document.querySelectorAll('#codecSimBtns button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mon === engine.master.monitorMode);
    });
  }

  function applyLanguage() {
    document.body.dataset.lang = ui.lang;
    document.documentElement.lang = ui.lang;
    const dict = I18N[ui.lang];
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.dataset.i18n;
      if (dict[k]) el.textContent = dict[k];
    });
    $('btnLang').textContent = ui.lang === 'ko' ? 'EN' : 'KO';
    renderQuickActions();
    renderMasterProfiles();
    renderInstrumentGuides();
    refreshAllDiagnostics();
  }

  function toggleBottom(force) {
    ui.bottomOpen = force !== undefined ? force : !ui.bottomOpen;
    $('paneBottom').classList.toggle('collapsed', !ui.bottomOpen);
    $('splitBottom').classList.toggle('collapsed', !ui.bottomOpen);
    $('btnToggleBottom').classList.toggle('active', ui.bottomOpen);
  }

  function toggleRight(force) {
    ui.rightOpen = force !== undefined ? force : !ui.rightOpen;
    $('paneRight').classList.toggle('collapsed', !ui.rightOpen);
    $('splitRight').classList.toggle('collapsed', !ui.rightOpen);
    $('btnToggleRight').classList.toggle('active', ui.rightOpen);
  }

  function setMode(m) {
    ui.mode = m;
    document.body.dataset.mode = m;
    document.querySelectorAll('[data-set-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.setMode === m);
    });
    if (m === 'simple') renderSimpleDials();
    updateGuideStrip();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function bindControls() {
    // Mode Switching (Zero Data Loss)
    document.querySelectorAll('[data-set-mode]').forEach((b) => {
      b.addEventListener('click', () => setMode(b.dataset.setMode));
    });

    // Transport
    $('btnPlay').onclick = () => {
      if (engine.playing) { engine.pause(); $('btnPlay').textContent = '▶'; $('btnPlay').classList.remove('playing'); }
      else { engine.play(); $('btnPlay').textContent = '❚❚'; $('btnPlay').classList.add('playing'); }
    };
    $('btnStop').onclick = () => {
      engine.stop(); $('btnPlay').textContent = '▶'; $('btnPlay').classList.remove('playing');
    };
    $('btnLoop').onclick = () => {
      engine.loop = !engine.loop; $('btnLoop').classList.toggle('active', engine.loop);
      if (engine.playing) engine.restartPlayback();
    };
    $('btnMetro').onclick = () => {
      engine.metronome = !engine.metronome; $('btnMetro').classList.toggle('active', engine.metronome);
    };
    $('oledBpm').onclick = () => {
      const next = engine.bpm === 120 ? 128 : (engine.bpm === 128 ? 96 : 120);
      engine.bpm = next; $('oledBpm').textContent = next + ' BPM';
    };

    // Gain Staging
    $('btnResetFaders').onclick = () => {
      engine.resetFadersToZero(); renderTrackHeaders(); renderMixer(); refreshAllDiagnostics();
      showToast('모든 페이더를 0.0 dB로 초기화했어요.');
    };
    $('btnFoldGain').onclick = () => {
      engine.foldFadersToGain(); renderTrackHeaders(); renderMixer(); refreshAllDiagnostics();
      showToast('페이더 값을 입력 게인(Trim)으로 접고 0.0 dB로 정렬했어요.');
    };

    // LUFS A/B, Undo/Redo, Snapshot, Report
    $('btnAbLufs').onclick = toggleAbMode;
    $('btnUndo').onclick = () => {
      if (engine.undo()) { renderTrackHeaders(); renderMixer(); renderInserts(); refreshAllDiagnostics(); showToast('실행 취소됨'); }
    };
    $('btnRedo').onclick = () => {
      if (engine.redo()) { renderTrackHeaders(); renderMixer(); renderInserts(); refreshAllDiagnostics(); showToast('다시 실행됨'); }
    };
    $('btnSnap').onclick = () => {
      engine.saveSnapshot(); showToast(`스냅샷 저장 완료 (총 ${engine.snapshots.length}개)`);
    };
    $('btnReport').onclick = openReportModal;
    $('btnCloseReport').onclick = () => $('reportModal').classList.remove('open');

    // Audio Load & AI Rescue Demo
    $('btnLoadAudio').onclick = () => $('audioFileInput').click();
    $('audioFileInput').onchange = async (e) => {
      if (e.target.files.length) {
        await engine.loadAudioFiles(e.target.files);
        buildWaveCache(); renderTrackHeaders(); renderMixer(); refreshAllDiagnostics();
        showToast(`${e.target.files.length}개 오디오 트랙을 불러왔어요.`);
      }
    };
    $('btnLoadAiDemo').onclick = () => {
      engine.initDemoProject('ai_rescue');
      buildWaveCache(); renderTrackHeaders(); renderMixer(); renderInserts(); refreshAllDiagnostics();
      showToast('AI 생성 음원 구원 데모 로드 — 저역 위상 붕괴 & 고역 쉬머가 검출되었어요!');
    };

    // Scale, Lite Mode, Language, Docking Toggles
    $('selScale').onchange = (e) => { ui.scale = e.target.value; document.body.dataset.scale = ui.scale; };
    $('btnLiteMode').onclick = () => {
      ui.liteMode = !ui.liteMode;
      document.body.classList.toggle('lite-mode', ui.liteMode);
      $('btnLiteMode').classList.toggle('active', ui.liteMode);
      showToast(ui.liteMode ? '🪶 가벼운 화면 활성화 (저사양 20fps 절전)' : '표준 60fps 모드 복귀');
    };
    $('btnLang').onclick = () => { ui.lang = ui.lang === 'ko' ? 'en' : 'ko'; applyLanguage(); };
    $('btnToggleBottom').onclick = () => toggleBottom();
    $('btnCollapseBottom').onclick = () => toggleBottom(false);
    $('btnToggleRight').onclick = () => toggleRight();
    $('btnCollapseRight').onclick = () => toggleRight(false);

    // Track Link & 5-Track Stem Layering Preset
    $('btnLinkSel').onclick = () => {
      if (engine.selectedTrackId) {
        engine.toggleTrackLink(engine.selectedTrackId);
        renderTrackHeaders();
        showToast('트랙 링크 상태 변경 (' + engine.linkedTrackIds.size + '개 연동)');
      }
    };
    $('btnStemLayer').onclick = () => {
      engine.apply5TrackStemLayeringPreset();
      renderTrackHeaders(); renderMixer(); refreshAllDiagnostics();
      showToast('5-Track 스템 레이어링 버스 프리셋을 적용했어요.');
    };

    // Timeline Tools
    if ($('btnSnapGrid')) $('btnSnapGrid').onclick = () => { ui.snapGrid = !ui.snapGrid; $('btnSnapGrid').classList.toggle('active', ui.snapGrid); };
    $('btnSplitClip').onclick = () => {
      if (engine.splitSelectedAtPlayhead()) showToast('현재 플레이헤드 위치에서 클립을 분할했어요.');
      else showToast('클립 내부 위치로 플레이헤드를 이동한 뒤 분할해 주세요.');
    };
    $('btnDupClip').onclick = () => { if (engine.duplicateSelectedClip()) showToast('선택 클립을 복제했어요.'); };
    $('btnZoomIn').onclick = () => { ui.pxPerSec = Math.min(320, ui.pxPerSec * 1.25); $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%'; };
    $('btnZoomOut').onclick = () => { ui.pxPerSec = Math.max(24, ui.pxPerSec * 0.8); $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%'; };

    // Bottom Drawer Tabs
    document.querySelectorAll('[data-btab]').forEach((b) => {
      b.onclick = () => {
        ui.activeBTab = b.dataset.btab;
        document.querySelectorAll('[data-btab]').forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.drawer-panel').forEach((p) => p.classList.toggle('active', p.id === 'btab-' + ui.activeBTab));
        if (ui.activeBTab === 'doctor') renderDoctor();
      };
    });

    // Right Dock Tabs
    document.querySelectorAll('[data-rtab]').forEach((b) => {
      b.onclick = () => {
        ui.activeRTab = b.dataset.rtab;
        document.querySelectorAll('[data-rtab]').forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.right-pane-tab').forEach((p) => p.classList.toggle('active', p.id === 'rtab-' + ui.activeRTab));
        if (ui.activeRTab === 'meters') drawSpectrum();
      };
    });

    // Clear AI Inserts
    $('btnClearAiInserts').onclick = () => {
      engine.master.inserts = [];
      for (const t of engine.tracks) t.inserts = [];
      engine.recomputeLufsAbTrim();
      if (engine.playing) engine.restartPlayback();
      renderTrackHeaders(); renderInserts(); refreshAllDiagnostics();
      showToast('모든 AI 인서트를 원본 상태로 복구했어요.');
    };

    // Stage Controls
    $('btnStage2D').onclick = () => {
      ui.stage360 = false;
      $('btnStage2D').classList.add('active'); $('btnStage360').classList.remove('active');
      if (ui.stageBackup) {
        for (const t of engine.tracks) {
          if (ui.stageBackup[t.id]) { t.pan = ui.stageBackup[t.id].pan; t.depth = ui.stageBackup[t.id].depth; }
        }
        engine.syncLiveParams();
      }
    };
    $('btnStage360').onclick = () => {
      if (!ui.stage360) {
        ui.stageBackup = {};
        for (const t of engine.tracks) ui.stageBackup[t.id] = { pan: t.pan, depth: t.depth };
      }
      ui.stage360 = true;
      $('btnStage360').classList.add('active'); $('btnStage2D').classList.remove('active');
      showToast('360° 이머시브 뷰 활성화 (일반 복귀 시 기존 배치 원복)');
    };
    $('btnStagePresetPop').onclick = () => {
      const map = { drums: [0, 0.25], bass: [0, 0.3], keys: [-0.45, 0.55], synth: [0.48, 0.50], vocal: [0, 0.12] };
      for (const t of engine.tracks) { const v = map[t.role]; if (v) { t.pan = v[0]; t.depth = v[1]; } }
      engine.syncLiveParams(); renderMixer(); refreshAllDiagnostics();
    };
    $('btnStagePresetWide').onclick = () => {
      const map = { drums: [0, 0.25], bass: [0, 0.3], keys: [-0.72, 0.65], synth: [0.75, 0.60], vocal: [0, 0.10] };
      for (const t of engine.tracks) { const v = map[t.role]; if (v) { t.pan = v[0]; t.depth = v[1]; } }
      engine.syncLiveParams(); renderMixer(); refreshAllDiagnostics();
    };
    $('btnStageReset').onclick = () => {
      for (const t of engine.tracks) { t.pan = 0; t.depth = 0.25; }
      engine.syncLiveParams(); renderMixer(); refreshAllDiagnostics();
    };

    // Audio Doctor Fix All
    $('btnRunDoctor').onclick = () => { renderDoctor(); showToast('오디오 닥터 재진단 완료'); };
    $('btnDoctorFixAll').onclick = () => {
      const { issues } = ai.runAudioDoctor();
      const fixable = issues.filter((x) => x.status !== 'ok');
      if (!fixable.length) { showToast('모든 항목이 이미 정상 상태예요!'); return; }
      for (const iss of fixable) {
        ai.applyAndVerify('master', iss.fixPlugin, iss.fixPatch, iss.id);
      }
      if (engine.playing) engine.restartPlayback();
      renderInserts(); refreshAllDiagnostics();
      showToast(`오디오 닥터: ${fixable.length}건 자동 복원 및 사후 검증 완료!`);
    };

    // Auto Sidechain Ducking
    $('btnAutoSidechain').onclick = () => {
      const bass = engine.tracks.find((t) => t.role === 'bass') || engine.getTrack(engine.selectedTrackId);
      if (bass) {
        ai.applyAndVerify(bass.id, 'MS Auto Sidechain Duck', { eq: [{ type: 'peaking', freq: 105, q: 1.8, gainDb: -2.4 }], sidechainDuckDb: -2.8 }, 'auto_sc');
        if (engine.playing) engine.restartPlayback();
        renderTrackHeaders(); renderInserts(); refreshAllDiagnostics();
        showToast(`${bass.name}에 킥 포켓 다이내믹 덕킹을 적용했어요.`);
      }
    };

    // Reference Track Match
    $('btnLoadRef').onclick = () => $('refFileInput').click();
    $('refFileInput').onchange = async (e) => {
      if (e.target.files[0]) {
        const rm = await engine.loadReferenceFile(e.target.files[0]);
        const matched = ai.matchReferenceTrack();
        $('refMatchStatus').textContent = `레퍼런스: ${engine.referenceName} (LUFS ${rm.integrated_lufs}, Width ${(rm.stereo_width * 100).toFixed(0)}%)`;
        if (matched) {
          ai.applyAndVerify('master', 'MS Reference Match', matched.patch, 'ref_match');
          if (engine.playing) engine.restartPlayback();
          renderInserts(); refreshAllDiagnostics();
          showToast(`'${engine.referenceName}' 톤 매칭 완료!`);
        }
      }
    };

    // AI Chat & Voice & Watch Mode & BYOK
    async function sendChat() {
      const inp = $('aiChatInput');
      if (!inp.value.trim()) return;
      const entry = await ai.askCopilot(inp.value.trim());
      inp.value = '';
      const log = $('aiChatLog');
      const b = document.createElement('div');
      b.className = 'chat-bubble ai';
      b.innerHTML = `<div style="color:var(--tx-3);font-size:10px;margin-bottom:2px;">Q: ${entry.user}</div><div>${entry.reply}</div>`;
      if (entry.suggestedAction) {
        const ab = document.createElement('button');
        ab.type = 'button'; ab.className = 'btn gold'; ab.style.marginTop = '6px';
        ab.textContent = entry.suggestedAction.label;
        ab.onclick = () => {
          ai.applyAndVerify(entry.suggestedAction.target, entry.suggestedAction.plugin, entry.suggestedAction.patch, 'chat_action');
          if (engine.playing) engine.restartPlayback();
          renderTrackHeaders(); renderInserts(); refreshAllDiagnostics();
          showToast(entry.suggestedAction.label + ' 적용 완료!');
        };
        b.appendChild(ab);
      }
      log.prepend(b);
    }
    $('btnAiSend').onclick = sendChat;
    $('aiChatInput').onkeydown = (e) => { if (e.key === 'Enter') sendChat(); };
    $('btnVoiceChat').onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { showToast('이 브라우저에서는 음성 인식을 지원하지 않아 텍스트 입력을 사용해 주세요.'); return; }
      const rec = new SR(); rec.lang = ui.lang === 'ko' ? 'ko-KR' : 'en-US';
      rec.onresult = (ev) => { $('aiChatInput').value = ev.results[0][0].transcript; sendChat(); };
      rec.start();
      showToast('음성 입력 대기 중...');
    };
    $('btnWatchMode').onclick = () => {
      ui.watchMode = !ui.watchMode;
      $('btnWatchMode').classList.toggle('on', ui.watchMode);
      showToast(ui.watchMode ? '보면서 모드 활성화: 단계별 실시간 진단 강조' : '보면서 모드 해제');
    };
    $('btnByokOpen').onclick = () => $('byokModal').classList.add('open');
    $('btnCloseByok').onclick = () => $('byokModal').classList.remove('open');
    $('btnSaveByok').onclick = () => {
      ai.byok.endpoint = $('byokEndpoint').value.trim();
      ai.byok.model = $('byokModel').value.trim();
      ai.byok.apiKey = $('byokKey').value.trim();
      $('byokModal').classList.remove('open');
      showToast('BYOK 키가 현재 브라우저 세션에 안전하게 적용됐어요.');
    };

    // Codec Sim & WAV Export
    document.querySelectorAll('#codecSimBtns button').forEach((b) => {
      b.onclick = () => {
        engine.master.monitorMode = b.dataset.mon;
        if (engine.playing) engine.restartPlayback();
        syncCodecButtons();
        showToast('실시간 모니터/코덱 시뮬: ' + b.textContent);
      };
    });
    $('btnExportMix').onclick = () => {
      downloadBlob(engine.exportWavBlob(null), 'MASTER_STUDIO_MIX.wav');
      showToast('마스터 믹스 WAV 내보내기 완료!');
    };
    $('btnSimpleExport').onclick = $('btnExportMix').onclick;
    $('btnExportStems').onclick = () => {
      const sel = engine.getTrack(engine.selectedTrackId);
      if (sel) {
        downloadBlob(engine.exportWavBlob(sel.id), `STEM_${sel.name.replace(/\s+/g, '_')}_BUS_MASTER.wav`);
        showToast(`${sel.name} (버스+마스터 통과) 스템 WAV 내보내기 완료!`);
      }
    };
    $('btnSimpleAutoSetup').onclick = () => {
      const { findings } = ai.diagnose();
      for (const f of findings.slice(0, 2)) ai.applyAndVerify('master', f.pluginName, f.patch, f.domainId);
      ui.simpleDials.magic = 55;
      applySimpleDialValue('magic', 55);
      renderSimpleDials(); renderInserts(); refreshAllDiagnostics();
      showToast('✦ 5단계 자동 세팅 및 LUFS 매칭 완료!');
    };

    // Global Pro DAW Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'r') { e.preventDefault(); openReportModal(); return; }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) $('btnRedo').click();
        else $('btnUndo').click();
        return;
      }
      if (mod && e.key.toLowerCase() === 'l') { e.preventDefault(); $('btnLinkSel').click(); return; }
      if (e.code === 'Space') { e.preventDefault(); $('btnPlay').click(); }
      else if (e.key.toLowerCase() === 'm') toggleBottom();
      else if (e.key.toLowerCase() === 'a') toggleRight();
      else if (e.key.toLowerCase() === 'l') $('btnLoop').click();
      else if (e.key.toLowerCase() === 'k') $('btnMetro').click();
      else if (e.key.toLowerCase() === 'g') { if ($('btnSnapGrid')) $('btnSnapGrid').click(); else if (window.MS_PRO_UI) window.MS_PRO_UI.cycleSnap(); }
      else if (e.key.toLowerCase() === 's' || e.key.toLowerCase() === 'b') $('btnSplitClip').click();
      else if (e.key.toLowerCase() === 'z' && !mod) { if ($('btnFitAll')) $('btnFitAll').click(); }
    });
  }

  // Expose safe QA & Companion Module Hooks
  window.MS_DAW_QA = {
    engine,
    ai,
    ui,
    setMode,
    toggleBottom,
    toggleRight,
    refreshAllDiagnostics,
    buildWaveCache,
    renderTrackHeaders,
    renderMixer,
    renderInserts,
    updateGuideStrip,
    showToast,
    downloadBlob,
    createKnob,
    openReportModal,
  };

  // Boot
  buildWaveCache();
  renderSimpleDials();
  renderTrackHeaders();
  renderMixer();
  renderQuickActions();
  renderInserts();
  renderMasterProfiles();
  renderInstrumentGuides();
  updateGuideStrip();
  bindSplitters();
  bindTimelineInteractions();
  bindStageDrag();
  bindControls();
  refreshAllDiagnostics();
  requestAnimationFrame(animationLoop);
})();
