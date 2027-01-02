/**
 * MASTER STUDIO Next-Gen AI DAW — Pro 100dvh 4-Pane UI & 60fps Canvas Controller
 * Strictly isolated from DSP math (delegates audio to MS_AUDIO & AI to MS_AI).
 */
(function () {
  'use strict';

  const engine = new window.MS_AUDIO.MSAudioEngine({ empty: true });
  const ai = new window.MS_AI.MSInferenceEngine(engine);

  const web = !window.KRONIX_DESKTOP;
  if (web) {
    const row=document.getElementById('projectRow');
    row.replaceWith(row.content);
    document.getElementById('audioFileInput').accept='audio/*,.kronix';
    document.querySelectorAll('[data-set-mode="console"],#kxConsoleView').forEach(el=>el.remove());
    document.querySelectorAll('[data-i18n="mode_pro"]').forEach(el=>el.textContent='믹스');
    document.querySelectorAll('[data-i18n="simple_mixer"]').forEach(el=>el.textContent='믹스 열기 →');
    document.querySelectorAll('[data-i18n="btab_mixer"]').forEach(el=>el.textContent='믹서');
  }

  // UI State
  const ui = {
    mode: web ? 'guide' : 'pro',          // simple | guide | pro
    lang: 'ko',           // ko | en
    scale: '100',         // 85 | 100 | 115
    liteMode: false,
    bottomOpen: true,
    rightOpen: true,
    inspectorOpen: true,
    activeBTab: 'mixer',
    activeRTab: 'copilot',
    activeQaTab: 'size_place',
    activeStyleCat: 'ALL',
    selectedProfileId: null,
    watchMode: false,
    stage360: false,
    stageBackup: null,
    snapGrid: true,
    pxPerSec: 96,         // Timeline horizontal zoom (crisp studio detail by default)
    scrollSec: 0,         // Timeline horizontal scroll
    trackHeight: (window.innerWidth >= 3200 ? 160 : (window.innerWidth >= 2200 ? 132 : 116)),
    manualTrackHeight: false,
    simpleDials: { vocal: 0, backing: 0, bright: 0, space: 16, magic: 0 },
    wavePeaks: new Map(),   // Legacy compact overview
    waveMipmaps: new Map(), // High-res 3-level asymmetric Min/Max/RMS mipmap pyramid (128/1024/4096)
    vuCanvases: new Map(),
    miniVuCanvases: new Map(),
    inspLedCanvas: null,
    lastWatchTick: 0,
    frameCount: 0,
  };

  // Curated Desaturated Studio Region Palette (Zero Neon Web Saturation)
  const STUDIO_TRACK_COLORS = web ? {
    drums: '#ff8247', bass: '#57bfb0', keys: '#e7be75',
    synth: '#9a9ded', vocal: '#ef9485', other: '#79adc7',
  } : {
    drums: '#3c6ea3',
    bass: '#2f7a62',
    keys: '#61579c',
    synth: '#996a3a',
    vocal: '#9b4863',
    other: '#4c7591',
  };
  function harmonizeTrackColors() {
    const fallback = Object.values(STUDIO_TRACK_COLORS);
    engine.tracks.forEach((t, i) => {
      t.color = STUDIO_TRACK_COLORS[t.role] || fallback[i % fallback.length];
    });
  }
  harmonizeTrackColors();

  const PLAY_SVG = '<svg class="ico solid" viewBox="0 0 16 16"><polygon points="4.5,3 13,8 4.5,13"/></svg>';
  const PAUSE_SVG = '<svg class="ico solid" viewBox="0 0 16 16"><rect x="3.5" y="3" width="3.2" height="10" rx="0.8"/><rect x="9.3" y="3" width="3.2" height="10" rx="0.8"/></svg>';

  // Bilingual Dictionary (Korean Default + 1-Click English)
  const I18N = {
    ko: {
      mode_simple: '심플', mode_guide: '가이드', mode_pro: window.KRONIX_DESKTOP ? '프로' : '믹스', mode_console: '콘솔',
      btn_fader_reset: '0dB', btn_fader_fold: '→게인',
      btn_snap: '스냅샷 저장', btn_report: '리포트', btn_add_audio: '+ 음원', btn_new_session: '새 작업', btn_add_track: '+ 트랙',
      btn_ai_demo: 'AI구원 데모', btn_lite: '가벼운 화면',
      project_copy:'편집 가능한 프로젝트 · .kronix', project_open:'열기', project_save:'저장 · PRO',
      send_master: '마스터링 ↗', direct_download: '다운로드 ▾', simple_load: '음원 불러오기', simple_setup: '자동 세팅', simple_mixer: web ? '믹스 열기 →' : '믹서 열기 →', simple_export: 'WAV 내보내기', simple_export_mp3: 'MP3 내보내기',
      simple_title: '다섯 개의 다이얼로 믹스 조절', simple_sub: '음원을 불러온 뒤 보컬과 반주의 균형을 맞추고 밝기와 공간감을 조절하세요.',
      hdr_tracks: '트랙 헤더', tl_hint: 'Ctrl+휠 줌 · Shift+휠 스크롤 · Alt+휠 높이',
      btab_mixer: web ? '믹서' : '믹서 콘솔', btab_microedit: '정밀 파형', btab_vocalai: '보컬 AI', btab_plugins: 'EQ/컴프', btab_synth: '가상악기',
      btab_quick60: '60+ 퀵', btab_stage: '3D 무대', btab_doctor: '닥터',
      btab_guide: '가이드',
    },
    en: {
      mode_simple: 'Simple', mode_guide: 'Guide', mode_pro: window.KRONIX_DESKTOP ? 'Pro' : 'Mix', mode_console: 'Console',
      btn_fader_reset: '0 dB', btn_fader_fold: '→ Trim',
      btn_snap: 'Snapshot', btn_report: 'Report', btn_add_audio: '+ Audio', btn_new_session: 'New Song', btn_add_track: '+ Track',
      btn_ai_demo: 'AI Rescue Demo', btn_lite: 'Lite View',
      project_copy:'Editable project · .kronix', project_open:'Open', project_save:'Save · PRO',
      send_master: 'Master ↗', direct_download: 'Download ▾', simple_load: 'Load audio', simple_setup: 'Auto setup', simple_mixer: web ? 'Open Mix →' : 'Open mixer →', simple_export: 'Export WAV', simple_export_mp3: 'Export MP3',
      simple_title: 'Mix with five dials', simple_sub: 'Load audio, balance vocals against instruments, then adjust brightness and space.',
      hdr_tracks: 'TRACKS', tl_hint: 'Ctrl+Wheel Zoom · Shift+Wheel Scroll · Alt+Wheel Height',
      btab_mixer: web ? 'Mixer' : 'Mixer Console', btab_microedit: 'Micro Wave', btab_vocalai: 'Vocal AI', btab_plugins: 'EQ/Comp', btab_synth: 'Instruments',
      btab_quick60: '60+ Quick', btab_stage: '3D Stage', btab_doctor: 'Doctor',
      btab_guide: 'Guides',
    },
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    displayNotice($('msToast') || (web && !handoff ? $('toast') : null), msg, 2200);
  }

  function displayNotice(el, msg, duration) {
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    if (duration) el._t = setTimeout(() => el.classList.remove('show'), duration);
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    return String(m).padStart(2, '0') + ':' + rem.toFixed(2).padStart(5, '0');
  }

  function formatBarBeat(sec, bpm) {
    const beatSec = 60 / (bpm || 120);
    const totalBeats = Math.max(0, sec) / beatSec;
    const bar = Math.floor(totalBeats / 4) + 1;
    const beat = Math.floor(totalBeats % 4) + 1;
    const sub = Math.floor((totalBeats % 1) * 100);
    return String(bar).padStart(3, '0') + '.' + beat + '.' + String(sub).padStart(2, '0');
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

    const shell = document.createElement('div');
    shell.className = 'ms-knob-shell';

    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ms-knob-arc');
    svg.setAttribute('viewBox', '0 0 36 36');
    const bgArc = document.createElementNS(ns, 'path');
    bgArc.setAttribute('fill', 'none');
    bgArc.setAttribute('stroke', 'rgba(255,255,255,0.11)');
    bgArc.setAttribute('stroke-width', '2');
    bgArc.setAttribute('stroke-linecap', 'round');
    const valArc = document.createElementNS(ns, 'path');
    valArc.setAttribute('fill', 'none');
    valArc.setAttribute('stroke', opts.magic ? '#6da3e8' : '#5894dc');
    valArc.setAttribute('stroke-width', '2');
    valArc.setAttribute('stroke-linecap', 'round');
    svg.append(bgArc, valArc);

    const polarArc = (a1Deg, a2Deg) => {
      const r = 15.5, cx = 18, cy = 18;
      const rad = (d) => ((d - 90) * Math.PI) / 180;
      const x1 = cx + r * Math.cos(rad(a1Deg)), y1 = cy + r * Math.sin(rad(a1Deg));
      const x2 = cx + r * Math.cos(rad(a2Deg)), y2 = cy + r * Math.sin(rad(a2Deg));
      const sweep = a2Deg >= a1Deg ? 1 : 0;
      const large = Math.abs(a2Deg - a1Deg) > 180 ? 1 : 0;
      return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
    };
    bgArc.setAttribute('d', polarArc(-135, 135));

    const dial = document.createElement('div');
    dial.className = 'ms-knob-dial';
    const ptr = document.createElement('div');
    ptr.className = 'ms-knob-ptr';
    dial.appendChild(ptr);
    shell.append(svg, dial);

    const lbl = document.createElement('span');
    lbl.className = 'ms-knob-lbl';
    lbl.textContent = opts.label || '';

    const valEl = document.createElement('span');
    valEl.className = 'ms-knob-val';
    valEl.title = '클릭하여 숫자 직접 입력 · 더블클릭 리셋 · Shift+수직드래그 미세조정';

    wrap.appendChild(shell);
    if (opts.label) wrap.appendChild(lbl);
    wrap.appendChild(valEl);

    let curVal = Number(opts.value);
    const step = opts.step || 0.1;
    const isBipolar = opts.min < 0 && opts.max > 0;

    function renderVal(v) {
      curVal = Math.max(opts.min, Math.min(opts.max, Number(v)));
      const norm = (curVal - opts.min) / Math.max(1e-6, opts.max - opts.min);
      const deg = -135 + norm * 270;
      ptr.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      const startDeg = isBipolar ? 0 : -135;
      if (Math.abs(deg - startDeg) < 2) {
        valArc.setAttribute('d', '');
      } else {
        valArc.setAttribute('d', polarArc(startDeg, deg));
      }
      wrap.dataset.value = String(Number(curVal.toFixed(2)));
      wrap.setAttribute('aria-valuenow', String(Number(curVal.toFixed(2))));
      valEl.textContent = opts.format ? opts.format(curVal) : (curVal.toFixed(1) + (opts.unit || ''));
    }
    renderVal(curVal);

    // PAN accepts the dominant drag axis. Lock it until release to avoid diagonal jumps.
    const isPan = opts.label === 'PAN';
    let startX = 0, axis = '';
    if (isPan) {
      dial.style.cursor = 'ew-resize';
      dial.title = 'PAN · ← L / R → · Shift 미세 조절';
    }
    let dragging = false, startY = 0, startVal = curVal;
    function onMove(ev) {
      if (!dragging) return;
      const dx = ev.clientX - startX, vertical = startY - ev.clientY;
      if (isPan && !axis) {
        if (Math.max(Math.abs(dx), Math.abs(vertical)) < 2) return;
        axis = Math.abs(dx) > Math.abs(vertical) ? 'x' : 'y';
      }
      const dy = axis === 'x' ? dx : vertical;
      const range = opts.max - opts.min;
      const sensitivity = ev.shiftKey ? 0.0012 : 0.0065; // Shift = fine 0.1 adjustment
      let next = startVal + dy * range * sensitivity;
      const qStep = ev.shiftKey ? Math.min(0.1, step) : step;
      next = isPan
        ? startVal + Math.sign(dy) * Math.round(Math.abs(dy) * range * sensitivity / qStep) * qStep
        : Math.round(next / qStep) * qStep;
      renderVal(next);
      if (opts.onChange) opts.onChange(curVal);
    }
    function onUp() {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (opts.onCommit) opts.onCommit(curVal);
    }
    dial.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      startX = ev.clientX;
      axis = '';
      startY = ev.clientY;
      startVal = curVal;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
    dial.addEventListener('mousedown', (ev) => {
      if (dragging) return;
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      startX = ev.clientX;
      axis = '';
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
      let finished = false;
      const finish = (commit) => {
        // Removing a focused input can synchronously fire blur after Enter or Escape.
        if (finished) return;
        finished = true;
        if (commit && Number.isFinite(inp.valueAsNumber)) {
          renderVal(inp.valueAsNumber);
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

    wrap.tabIndex=0;
    wrap.setAttribute('role','slider');
    wrap.setAttribute('aria-orientation','vertical');
    wrap.setAttribute('aria-valuemin','-60');
    wrap.setAttribute('aria-valuemax','6');
    wrap.setAttribute('aria-label','Level (dB)');
    let curDb = dbVal;
    function setPos(db) {
      curDb = Math.max(-60, Math.min(6, Number(db)));
      wrap.setAttribute('aria-valuenow',curDb.toFixed(1));
      wrap.setAttribute('aria-valuetext',curDb.toFixed(1)+' dB');
      const t = window.MS_AUDIO.dbToFaderPos(curDb);
      cap.style.bottom = (t * 100).toFixed(1) + '%';
    }
    setPos(curDb);

    let dragging = false;
    let originY, originPos, pointer;
    function commit(db) {
      setPos(db); onChange?.(curDb); onCommit?.(curDb);
    }
    wrap.addEventListener('pointerdown',ev=>{
      if(ev.button!==0||dragging)return;
      ev.preventDefault();ev.stopPropagation();
      wrap.focus({preventScroll:true});
      pointer=ev.pointerId;wrap.setPointerCapture(pointer);
      dragging=true;originY=ev.clientY;originPos=window.MS_AUDIO.dbToFaderPos(curDb);
    });
    wrap.addEventListener('pointermove',ev=>{
      if(!dragging||ev.pointerId!==pointer)return;
      const delta=(originY-ev.clientY)/Math.max(1,track.clientHeight);
      const pos=Math.max(0,Math.min(1,originPos+delta*(ev.shiftKey?0.15:1)));
      setPos(window.MS_AUDIO.faderPosToDb(pos));onChange?.(curDb);
    });
    wrap.addEventListener('lostpointercapture',ev=>{
      if(dragging&&ev.pointerId===pointer){dragging=false;onCommit?.(curDb)}
    });
    wrap.addEventListener('click',e=>e.stopPropagation());
    wrap.addEventListener('dblclick',e=>{e.stopPropagation();commit(0)});
    wrap.addEventListener('keydown',e=>{
      const step=e.shiftKey?0.1:1;
      const db={ArrowUp:curDb+step,ArrowDown:curDb-step,Home:-60,End:6,'0':0}[e.key];
      if(db===undefined)return;
      e.preventDefault();e.stopPropagation();commit(db);
    });
    wrap._setDb = setPos;
    return wrap;
  }

  // =========================================================================
  // 3. ULTRA-PRECISION 4-LEVEL STEREO L/R WAVEFORM MIPMAP PYRAMID (64/256/1024/4096)
  // =========================================================================
  function buildMipLevel(srcMin, srcMax, srcRms, srcZcr, factor, blockSamples) {
    const outLen = Math.max(1, Math.ceil(srcMax.length / factor));
    const min = new Float32Array(outLen);
    const max = new Float32Array(outLen);
    const rms = new Float64Array(outLen);
    const zcr = new Uint8Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const s0 = i * factor;
      const s1 = Math.min(srcMax.length, s0 + factor);
      let mn = Infinity, mx = -Infinity, rSum = 0, zSum = 0;
      for (let j = s0; j < s1; j++) {
        if (srcMin[j] < mn) mn = srcMin[j];
        if (srcMax[j] > mx) mx = srcMax[j];
        rSum += srcRms[j] * srcRms[j];
        zSum += srcZcr[j];
      }
      const n = Math.max(1, s1 - s0);
      min[i] = mn; max[i] = mx;
      rms[i] = Math.sqrt(rSum / n);
      zcr[i] = Math.round(zSum / n);
    }
    return { min, max, rms, zcr, block: blockSamples };
  }

  function channelBuilder(len, b0) {
    const n0 = Math.max(1, Math.ceil(len / b0));
    const min0 = new Float32Array(n0);
    const max0 = new Float32Array(n0);
    const rms0 = new Float64Array(n0);
    const zcr0 = new Uint8Array(n0);
    let globalMax = 0.001;

    // Exact sample-accurate scan (stride = 1 -> zero missed 1ms transients!)
    let prevPos = false;
    // Transfer chunks end at a block boundary. Carry the previous sign
    // across chunks so the crossing count is identical to a single pass.
    function add(buf, start) {
      const end = Math.max(1, Math.ceil((start + buf.length) / b0));
      for (let b = start / b0; b < end; b++) {
        const s0 = b * b0;
        const s1 = Math.min(len, s0 + b0);
        let mn = Infinity, mx = -Infinity, sq = 0, zc = 0;
        for (let i = s0; i < s1; i++) {
          const v = buf[i - start];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
          sq += v * v;
          const pos = v >= 0;
          if (pos !== prevPos) { zc++; prevPos = pos; }
        }
        const cnt = Math.max(1, s1 - s0);
        min0[b] = mn;
        max0[b] = mx;
        rms0[b] = Math.sqrt(sq / cnt);
        // Normalized spectral zero-crossing brightness (0 = deep sub/bass, 255 = crisp hi-hat/air)
        zcr0[b] = Math.min(255, Math.round((zc / cnt) * 420));
        const a = Math.max(Math.abs(mn), Math.abs(mx));
        if (a > globalMax) globalMax = a;
      }
    }
    function finish() {
      const l0 = { min: min0, max: max0, rms: rms0, zcr: zcr0, block: b0 };
      const l1 = buildMipLevel(min0, max0, rms0, zcr0, 4, b0 * 4);       // 256 samples
      const l2 = buildMipLevel(l1.min, l1.max, l1.rms, l1.zcr, 4, b0 * 16); // 1024 samples
      const l3 = buildMipLevel(l2.min, l2.max, l2.rms, l2.zcr, 4, b0 * 64); // 4096 samples

      // Robust 98.5th-percentile peak reference so 1 stray pop doesn't shrink the entire track visually
      const hist = new Uint32Array(256);
      let activeBlocks = 0;
      for (let k = 0; k < l1.max.length; k++) {
        const pk = Math.max(Math.abs(l1.min[k]), Math.abs(l1.max[k]));
        if (pk > 0.004) {
          hist[Math.min(255, Math.floor(pk * 255))]++;
          activeBlocks++;
        }
      }
      let p99Peak = globalMax;
      if (activeBlocks > 16) {
        const tgt = Math.floor(activeBlocks * 0.985);
        let acc = 0;
        for (let bi = 0; bi < 256; bi++) {
          acc += hist[bi];
          if (acc >= tgt) { p99Peak = Math.max(0.01, (bi + 1) / 255); break; }
        }
      }

      return { l0, l1, l2, l3, maxAbs: globalMax, p99Peak };
    }
    return { add, finish };
  }

  function buildChannelPyramid(buf, b0) {
    const builder = channelBuilder(buf.length, b0);
    builder.add(buf, 0);
    return builder.finish();
  }

  function waveWorker() {
    let builder;
    self.onmessage = ({data: {block, start, length}}) => {
      if (start === 0) builder = channelBuilder(length, 64);
      builder.add(block, start);
      if (start + block.length < length) {
        self.postMessage({block}, [block.buffer]);
        return;
      }
      const result = builder.finish();
      builder = null;
      const transfer = [];
      for (const level of ['l0','l1','l2','l3']) {
        for (const field of ['min','max','rms','zcr']) transfer.push(result[level][field].buffer);
      }
      self.postMessage({result}, transfer);
    };
  }

  // One analysis job at a time. Transfer a copy, never detach the playback view.
  async function prepareWaveCache() {
    if (!window.Worker || !engine.tracks.some(t=>t.buffers[0].length>=480000)) {
      buildWaveCache();return;
    }
    let worker,url;
    try {
      const source = [buildMipLevel, channelBuilder, waveWorker].join('\n') + '\nwaveWorker();';
      url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      worker=new Worker(url);
      function channel(input){
        return new Promise((resolve,reject)=>{
          const length = input.length;
          let start = 0, timeout;
          function fail(err) { clearTimeout(timeout); reject(err); }
          function send(scratch) {
            try {
              const count = Math.min(scratch.length, length - start);
              const block = scratch.subarray(0,count);
              block.set(input.subarray(start,start+count));
              worker.postMessage({block,start,length},[block.buffer]);
              start += count;
              timeout = setTimeout(()=>fail(Error('wave timeout')),30000);
            } catch (err) { fail(err); }
          }
          worker.onmessage=({data})=>{
            clearTimeout(timeout);
            if (data.block) send(data.block);
            else resolve(data.result);
          };
          worker.onerror=event=>{event.preventDefault();fail(Error('wave'));};
          worker.onmessageerror=()=>fail(Error('wave transfer'));
          // One transferable 1 MiB scratch buffer, even for a long recording.
          send(new Float32Array(Math.min(length,262144)));
        });
      }
      for(const t of [...engine.tracks]){
        const [L,R]=t.buffers;
        const cached=ui.waveMipmaps.get(t.id);
        if(cached?.srcRef===L && cached.srcRefR===R) continue;
        const a=await channel(L),b=L===R?a:await channel(R);
        if(engine.tracks.includes(t)&&t.buffers[0]===L&&t.buffers[1]===R) buildWaveCache(false,{t,a,b});
      }
      ui.waveBackend='worker';
    } catch(err) {ui.waveBackend='local';}
    finally {worker?.terminate();if(url)URL.revokeObjectURL(url);}
    buildWaveCache();
  }

  function buildWaveCache(force,prepared) {
    if(force) window.MS_DAW_QA?.wave?.reset()
    // Prune deleted tracks from cache; keep existing tracks cached (incremental build!)
    const activeIds = new Set(engine.tracks.map((t) => t.id));
    for (const k of Array.from(ui.waveMipmaps.keys())) {
      if (force || !activeIds.has(k)) { ui.waveMipmaps.delete(k); ui.wavePeaks.delete(k); }
    }
    const b0 = 64; // 1.45ms ultra-fine base resolution!
    for (const t of engine.tracks) {
      if(prepared && prepared.t!==t)continue;
      const L = t.buffers[0], R = t.buffers[1] || L;
      const existing = ui.waveMipmaps.get(t.id);
      if (!force && existing && existing.srcRef === L && existing.srcRefR === R) continue;
      const len = L.length;

      // A single non-identical frame can carry a transient on the right.
      let isStereo = L.length !== R.length;
      if (L !== R && !isStereo) {
        for (let i=0;i<len;i++) if (L[i] !== R[i]) {isStereo=true;break;}
      }

      const chL = prepared?.a || buildChannelPyramid(L, b0);
      const chR = isStereo ? (prepared?.b || buildChannelPyramid(R, b0)) : chL;
      const maxAbs = Math.max(chL.maxAbs, chR.maxAbs);
      const p99Peak = Math.max(chL.p99Peak, chR.p99Peak);

      ui.waveMipmaps.set(t.id, {
        isStereo,
        L: chL,
        R: chR,
        l0: chL.l0, l1: chL.l1, l2: chL.l2, l3: chL.l3,
        len,
        maxAbs,
        p99Peak,
        srcRef: L,
        srcRefR: R,
      });

      const ovBins = 1200;
      const peaks = new Float32Array(ovBins);
      const srcOv = chL.l3;
      const srcOvR = chR.l3;
      for (let k = 0; k < ovBins; k++) {
        const idx = Math.min(srcOv.max.length - 1, Math.floor((k / ovBins) * srcOv.max.length));
        const pkL = Math.max(Math.abs(srcOv.min[idx]), Math.abs(srcOv.max[idx]));
        const pkR = Math.max(Math.abs(srcOvR.min[idx]), Math.abs(srcOvR.max[idx]));
        peaks[k] = Math.max(pkL, pkR);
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
      { key: 'magic', title: '매직', sub: '마스 시그니처 종합 밸런스', min: 0, max: 100, def: 0, unit: '%', magic: true },
    ];
    for (const sp of specs) {
      const slot = document.createElement('div');
      slot.className = 'simple-dial-slot' + (sp.magic ? ' magic' : '');
      const title = document.createElement('div');
      title.className = 'simple-dial-title';
      const en = { vocal:['Vocals','Lead level'], backing:['Backing','Instruments and rhythm'], bright:['Brightness','High frequencies'], space:['Space','Room reverb'], magic:['Magic','Overall balance'] }[sp.key];
      title.textContent = ui.lang === 'en' ? en[0] : sp.title;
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
      sub.textContent = ui.lang === 'en' ? en[1] : sp.sub;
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
    const savedTop=list.scrollTop;
    list.innerHTML = '';
    ui.miniVuCanvases.clear();

    if ($('leftTrackCount')) $('leftTrackCount').textContent = `TRACKS · ${engine.tracks.length}`;
    for (let idx = 0; idx < engine.tracks.length; idx++) {
      const t = engine.tracks[idx];
      const row = document.createElement('div');
      row.className = 'trk-row' + (t.id === engine.selectedTrackId ? ' selected' : '');
      row.dataset.trackId = t.id;
      if(web)row.style.setProperty('--trk-color',t.color);
      row.style.setProperty('--trk-h', ui.trackHeight + 'px');
      row.addEventListener('click', () => {
        engine.selectedTrackId = t.id;
        renderTrackHeaders();
        renderMixer();
        renderInserts();
        updateGuideStrip();
        revealChannel();
        if (window.MS_PRO_UI) window.MS_PRO_UI.onTrackSelected();
      });

      const bar = document.createElement('div');
      bar.className = 'trk-color';
      bar.style.background = t.color;

      const body = document.createElement('div');
      body.className = 'trk-body';

      const top = document.createElement('div');
      top.className = 'trk-top';
      const tNum = document.createElement('span');
      tNum.className = 'trk-idx';
      tNum.textContent = String(idx + 1).padStart(2, '0');
      const nm = document.createElement('span');
      nm.className = 'trk-name';
      nm.title=t.name;nm.textContent=t.name;nm.insertAdjacentHTML('beforeend',`${t.inserts.length ? ` <small style="color:var(--accent-hi);">(${t.inserts.length})</small>` : ''}${t.frozen ? ' <span class="frozen-tag" title="Freeze">F</span>' : ''}`);

      const msr = document.createElement('div');
      msr.className = 'trk-btns';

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
      top.append(tNum, nm, msr);

      const mid = document.createElement('div');
      mid.className = 'trk-mid';
      const bAn = document.createElement('button');
      bAn.className = 'mini-btn ai'; bAn.textContent = '분석';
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
      const dbOut = document.createElement('span');
      dbOut.className = 'trk-db-val';
      dbOut.dataset.hdrDb = t.id;
      dbOut.textContent = t.faderDb <= -59.5 ? '-∞' : (t.faderDb >= 0 ? '+' : '') + t.faderDb.toFixed(1);
      fdr.onclick = (e) => e.stopPropagation();
      fdr.oninput = (e) => {
        const v = parseFloat(e.target.value);
        engine.setTrackFader(t.id, v);
        dbOut.textContent = v <= -59.5 ? '-∞' : (v >= 0 ? '+' : '') + v.toFixed(1);
        syncMixerFaderDisplays();
      };
      fdr.ondblclick = (e) => {
        e.stopPropagation();
        engine.setTrackFader(t.id, 0);
        fdr.value = '0';
        dbOut.textContent = '+0.0';
        syncMixerFaderDisplays();
      };
      mid.append(bAn, bSat, fdr, dbOut);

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
    list.scrollTop=savedTop;

    const sel = engine.getTrack(engine.selectedTrackId);
    $('mixTrackName').textContent=sel?sel.name:'';
    $('mixTrackName').hidden=!sel;
    $('mixFollow').title=ui.lang==='en'?'Show selected channel':'선택 채널 보기';
    $('mixOutput').title=ui.lang==='en'?'Show stereo output':'스테레오 출력 보기';
    if ($('selTrackIndicator')) {
      $('selTrackIndicator').textContent = sel ? ((ui.lang === 'ko' ? '선택: ' : 'Selected: ') + sel.name) : (ui.lang === 'ko' ? '트랙 없음' : 'No Track');
    }
    if ($('leftTrackCount')) {
      $('leftTrackCount').textContent = `${engine.tracks.length} CHANNELS`;
    }
    if ($('leftArrDur')) {
      const d = engine.duration || 0;
      const mm = Math.floor(d / 60), ss = Math.floor(d % 60);
      $('leftArrDur').textContent = d >= 60 ? `${mm}:${String(ss).padStart(2, '0')}` : `${d.toFixed(1)}s`;
    }
    if ($('emptyDropOverlay')) {
      $('emptyDropOverlay').classList.toggle('hidden', engine.tracks.length > 0);
    }
    if (!engine.tracks.length) {
      list.innerHTML = `<div style="padding:14px 10px;text-align:center;color:var(--tx-3);font-size:10.5px;display:flex;flex-direction:column;gap:8px;align-items:center;">
        <span>로드된 트랙이 없어요</span>
        <button type="button" class="btn primary" id="btnLeftAddAudio" style="width:100%;">+ 음원 추가</button>
      </div>`;
      if ($('btnLeftAddAudio')) $('btnLeftAddAudio').onclick = () => $('audioFileInput').click();
    }
    renderInspector();
    if(web)updateGuideStrip();
  }

  function drawMiniEqCurve(canvas, track) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#131519';
    ctx.fillRect(0, 0, w, h);

    // Subtle frequency grid + 0dB center line
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const gx = Math.round((w * i) / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    // Compute smooth curve from track.eqBands (if present) or role profile
    const bands = (track && Array.isArray(track.eqBands) && track.eqBands.length) ? track.eqBands : [];
    const pts = [];
    for (let x = 0; x <= w; x += 2) {
      const logF = Math.log10(25) + (x / w) * (Math.log10(18000) - Math.log10(25));
      const f = Math.pow(10, logF);
      let db = 0;
      for (const b of bands) {
        if (!b || !b.gainDb) continue;
        const dist = Math.abs(Math.log2(f / Math.max(20, b.freq || 1000)));
        const width = 1.1 / Math.max(0.4, b.q || 1.0);
        db += b.gainDb * Math.exp(-(dist * dist) / (width * width));
      }
      const y = h / 2 - (Math.max(-12, Math.min(12, db)) / 14) * (h * 0.44);
      pts.push([x, y]);
    }
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(w, h / 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.24)';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
      else ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  function buildTrackFxSlots(t, maxSlots) {
    const slots = [];
    slots.push({ name: 'Channel EQ', active: true, kind: 'eq' });
    slots.push({ name: t.compTopo ? `${t.compTopo} Comp` : 'VCA Comp', active: true, kind: 'comp' });
    if (t.satOn) slots.push({ name: 'Analog SAT', active: true, kind: 'sat' });
    for (const ins of (t.inserts || [])) {
      slots.push({ name: ins.name.replace(/^MS\s+/i, ''), active: !ins.bypass, bypassed: !!ins.bypass, kind: 'ins', insId: ins.id });
    }
    while (slots.length < maxSlots) slots.push({ name: '—', active: false, empty: true });
    return slots.slice(0, maxSlots);
  }

  function renderInspector() {
    const root = $('inspectorSlotRoot');
    if (!root) return;
    const t = engine.getTrack(engine.selectedTrackId) || engine.tracks[0];
    if (!t) {
      ui.inspLedCanvas = null;
      root.innerHTML = `<div style="padding:16px 10px;color:var(--tx-3);font-size:10px;line-height:1.5;text-align:center;">
        <div style="color:var(--tx-2);font-weight:600;margin-bottom:4px;">NO TRACK</div>
        음원이나 가상악기를 추가하면 채널 EQ, FX 슬롯, 페이더가 활성화됩니다.
      </div>`;
      return;
    }
    root.innerHTML = '';

    const banner = document.createElement('div');
    banner.className = 'insp-track-banner';
    banner.style.borderLeftColor = t.color;
    banner.replaceChildren(
      Object.assign(document.createElement('span'),{className:'insp-track-name',textContent:t.name,title:t.name}),
      Object.assign(document.createElement('span'),{className:'insp-track-role',textContent:(t.role||'AUDIO').toUpperCase()}));

    const body = document.createElement('div');
    body.className = 'insp-body';

    // 1. Live Mini EQ Thumbnail
    const eqLbl = document.createElement('div');
    eqLbl.className = 'insp-sec-lbl';
    eqLbl.innerHTML = '<span>CHANNEL EQ</span><span>8-BAND</span>';
    const eqBox = document.createElement('div');
    eqBox.className = 'mini-eq-box';
    eqBox.title = '클릭하여 8밴드 파라메트릭 EQ 열기';
    const eqC = document.createElement('canvas');
    eqC.width = 144; eqC.height = 36;
    eqBox.appendChild(eqC);
    drawMiniEqCurve(eqC, t);
    eqBox.onclick = () => {
      toggleBottom(true);
      document.querySelector('[data-btab="plugins"]')?.click();
    };

    // 2. Audio FX Insert Slot Rack
    const fxLbl = document.createElement('div');
    fxLbl.className = 'insp-sec-lbl';
    fxLbl.innerHTML = `<span>AUDIO FX</span><span>${t.inserts.length + (t.satOn ? 3 : 2)}</span>`;
    const fxRack = document.createElement('div');
    fxRack.className = 'fx-slot-rack';
    for (const sl of buildTrackFxSlots(t, 4)) {
      const row = document.createElement('div');
      row.className = 'fx-slot' + (sl.active ? ' active' : '') + (sl.bypassed ? ' bypassed' : '');
      row.innerHTML = `<span class="fx-led"></span><span class="fx-nm">${sl.name}</span>`;
      row.onclick = () => {
        if (sl.kind === 'ins') {
          engine.toggleInsertBypass(t.id, sl.insId);
          if (engine.playing) engine.restartPlayback();
          renderInserts(); renderInspector(); renderMixer(); refreshAllDiagnostics();
        } else if (sl.kind === 'sat') {
          t.satOn = !t.satOn; engine.restartPlayback(); renderTrackHeaders(); renderMixer();
        } else {
          toggleBottom(true);
          document.querySelector('[data-btab="plugins"]')?.click();
        }
      };
      fxRack.appendChild(row);
    }

    // 3. Output Bus Route & AUX Send
    const sndLbl = document.createElement('div');
    sndLbl.className = 'insp-sec-lbl';
    sndLbl.innerHTML = '<span>OUTPUT</span><span>BUS</span>';
    const sndBus = document.createElement('div');
    sndBus.className = 'send-bar-row';
    sndBus.style.padding = '0 4px';
    const busSel = document.createElement('select');
    busSel.id = 'selInspBus';
    busSel.className = 'tb-select';
    busSel.style.cssText = 'width:100%;height:18px;line-height:18px;padding:0 3px;font-size:9.5px;border:none;background:transparent;';
    busSel.setAttribute('aria-label', '트랙 출력 버스');
    const busOpts = [
      ['Master', 'MAIN (Master)'],
      ['MixBus 1', 'MixBus 1'],
      ['Drums Bus', 'Drums Bus'],
      ['Bass Bus', 'Bass Bus'],
      ['Vocal Bus', 'Vocal Bus'],
      ['Inst Bus', 'Inst Bus'],
    ];
    busSel.innerHTML = busOpts.map(([val, lbl]) => `<option value="${val}"${t.bus === val ? ' selected' : ''}>${lbl}</option>`).join('');
    busSel.onchange = () => {
      t.bus = busSel.value;
      if (engine.playing) engine.restartPlayback();
      engine.pushHistory(`Bus Route ${t.name} -> ${t.bus}`);
      renderMixer(); renderInspector();
      showToast(`${t.name} 출력 버스 → ${t.bus}`);
    };
    sndBus.appendChild(busSel);
    const sndAux = document.createElement('div');
    sndAux.className = 'send-bar-row';
    const auxPct = Math.round(Math.max(0, Math.min(100, ((t.auxReverb || 0) * 100))));
    sndAux.innerHTML = `<div class="send-bar-fill" style="width:${auxPct}%;"></div><span>AUX Space</span><span class="num">${auxPct}%</span>`;

    // 4. Quick Pan/Gain Row
    const kRow = document.createElement('div');
    kRow.className = 'ch-knobs-row';
    kRow.style.padding = '2px 0';
    const kPan = createKnob({
      id: 'insp_pan_' + t.id, label: 'PAN', min: -100, max: 100, value: Math.round(t.pan * 100), defaultValue: 0, step: 1,
      format: (v) => (Math.abs(v) < 2 ? 'C' : (v < 0 ? 'L' + Math.round(-v) : 'R' + Math.round(v))),
      onChange: (v) => { t.pan = v / 100; engine.syncLiveParams(); },
      onCommit: () => { engine.pushHistory('Pan ' + t.name); renderMixer(); },
    });
    const kTrim = createKnob({
      id: 'insp_trim_' + t.id, label: 'TRIM', min: -18, max: 18, value: t.trimDb, defaultValue: 0, step: 0.2, unit: 'dB',
      format: (v) => (v >= 0 ? '+' : '') + v.toFixed(1),
      onChange: (v) => { t.trimDb = v; engine.syncLiveParams(); },
      onCommit: () => { engine.pushHistory('Trim ' + t.name); renderMixer(); refreshAllDiagnostics(); },
    });
    kRow.append(kPan, kTrim);

    // 5. Fader + Tall Dual Stereo LED Meter Deck
    const deck = document.createElement('div');
    deck.className = 'insp-fader-deck';
    const fader = createVerticalFader(t.faderDb, (db) => {
      engine.setTrackFader(t.id, db);
      syncMixerFaderDisplays();
      if ($('inspDbReadout')) $('inspDbReadout').textContent = formatDb(db);
    }, () => { engine.pushHistory('Fader ' + t.name); refreshAllDiagnostics(); });

    const ledCol = document.createElement('div');
    ledCol.className = 'led-meter-col';
    ledCol.style.width = '18px';
    const ledC = document.createElement('canvas');
    ledC.width = 18; ledC.height = 120;
    ledCol.appendChild(ledC);
    ui.inspLedCanvas = ledC;
    deck.append(fader, ledCol);

    // 6. M/S + dB Footer
    const foot = document.createElement('div');
    foot.className = 'ch-bottom-meta';
    const bM = document.createElement('button');
    bM.className = 'mini-btn m' + (t.mute ? ' on' : ''); bM.textContent = 'M';
    bM.onclick = () => { engine.toggleTrackMute(t.id); renderTrackHeaders(); renderMixer(); };
    const bS = document.createElement('button');
    bS.className = 'mini-btn s' + (t.solo ? ' on' : ''); bS.textContent = 'S';
    bS.onclick = () => { engine.toggleTrackSolo(t.id); renderTrackHeaders(); renderMixer(); };
    const dbBox = document.createElement('div');
    dbBox.className = 'v-fader-db'; dbBox.id = 'inspDbReadout';
    dbBox.textContent = formatDb(t.faderDb);
    foot.append(bM, bS, dbBox);

    body.append(eqLbl, eqBox, fxLbl, fxRack, sndLbl, sndBus, sndAux, kRow, deck, foot);
    root.append(banner, body);
  }

  // One strip follows the selected channel, with or without Studio Class.
  function createSends(t) {
    const sends = document.createElement('section');
    sends.className = 'web-sends';
    sends.dataset.channel = t.id;
    const title = document.createElement('header');
    title.textContent = 'SEND / ' + String(engine.tracks.indexOf(t) + 1).padStart(2, '0');
    const name = document.createElement('strong');
    name.textContent = name.title = t.name;
    sends.append(title, name);
    for (const [key, label] of [['auxReverb', 'REVERB'], ['auxDelay', 'DELAY']]) {
      let last = t[key] || 0;
      function change(v) {
        t[key] = Number((v / 100).toFixed(4));
        engine.syncLiveParams();
      }
      function commit() {
        if (last === (t[key] || 0)) return;
        last = t[key];
        engine.pushHistory(label + ' ' + t.name);
        renderInspector();
        control.dispatchEvent(new CustomEvent('daw-send-commit', {bubbles:true, detail:{trackId:t.id, key, value:last}}));
      }
      const control = createKnob({
        id:key + '_' + t.id, label, min:0, max:100, step:1, defaultValue:0,
        value:last * 100, format:v => Number(v.toFixed(1)) + '%',
        onChange:change, onCommit:commit
      });
      // Keep the next native commit distinct even after a lesson reset.
      control._syncSend = () => {
        last = t[key] || 0;
        control._setValue(last * 100);
      };
      control.setAttribute('aria-label', t.name + ' · ' + label);
      control.setAttribute('aria-orientation', 'vertical');
      control.addEventListener('keydown', ev => {
        if (ev.target !== control || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        const amount = ev.shiftKey ? 0.1 : 1;
        const v = (t[key] || 0) * 100;
        const next = {ArrowUp:v+amount, ArrowDown:v-amount, ArrowLeft:v-amount, ArrowRight:v+amount, Home:0, End:100}[ev.key];
        if (!Number.isFinite(next)) return;
        ev.preventDefault();
        ev.stopPropagation();
        change(Math.min(100, Math.max(0, next)));
        control._setValue(t[key] * 100);
        commit();
      });
      sends.append(control);
    }
    return sends;
  }

  function renderMixer() {
    if (window.MS_KX_CONSOLE && window.MS_KX_CONSOLE.isActive()) {
      window.MS_KX_CONSOLE.render();
    }
    const rack = $('mixerRack');
    if (!rack) return;
    const savedLeft=rack.scrollLeft;
    rack.innerHTML = '';
    ui.vuCanvases.clear();

    // 1. Track Channel Strips (Modern Native Flagship Console — Mini-EQ + Insert Slots + Vertical Stereo LED Meters)
    const sendTrack = web && (engine.tracks.find(t => t.id === engine.selectedTrackId) || engine.tracks[0]);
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
        if (web) revealChannel();
      });

      // 1) Mini-EQ Curve Screen (Click to open full EQ)
      const eqBox = document.createElement('div');
      eqBox.className = 'ch-eq-mini';
      eqBox.title = '클릭하여 8밴드 EQ 열기';
      const eqC = document.createElement('canvas');
      eqC.width = 86; eqC.height = 24;
      eqBox.appendChild(eqC);
      drawMiniEqCurve(eqC, t);
      eqBox.onclick = (e) => {
        e.stopPropagation();
        engine.selectedTrackId = t.id;
        renderTrackHeaders();
        document.querySelector('[data-btab="plugins"]')?.click();
      };

      // 2) Compact Insert FX Slot Rack (2 Slots in Lower Mixer; full 4 Slots in Left Inspector)
      const slotWrap = document.createElement('div');
      slotWrap.className = 'ch-slots';
      for (const sl of buildTrackFxSlots(t, 2)) {
        const sEl = document.createElement('div');
        sEl.className = 'fx-slot' + (sl.active ? ' active' : '') + (sl.bypassed ? ' bypassed' : '');
        sEl.innerHTML = `<span class="fx-led"></span><span class="fx-nm">${sl.name}</span>`;
        sEl.onclick = (e) => {
          e.stopPropagation();
          if (sl.kind === 'ins') {
            engine.toggleInsertBypass(t.id, sl.insId);
            if (engine.playing) engine.restartPlayback();
            renderInserts(); renderMixer(); renderInspector(); refreshAllDiagnostics();
          } else {
            engine.selectedTrackId = t.id;
            renderTrackHeaders();
            document.querySelector('[data-btab="plugins"]')?.click();
          }
        };
        slotWrap.appendChild(sEl);
      }

      // 3) [분석] + [SAT] micro toggles
      const actRow = document.createElement('div');
      actRow.className = 'ch-actions-row';
      const bAn = document.createElement('button');
      bAn.className = 'mini-btn ai'; bAn.textContent = '분석';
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

      // 4) Vertical-Drag Pan & Trim Knobs
      const knobRow = document.createElement('div');
      knobRow.className = 'ch-knobs-row';
      const kPan = createKnob({
        id: 'pan_' + t.id, label: 'PAN', min: -100, max: 100, value: Math.round(t.pan * 100), defaultValue: 0, step: 1,
        format: (v) => (Math.abs(v) < 2 ? 'C' : (v < 0 ? 'L' + Math.round(-v) : 'R' + Math.round(v))),
        onChange: (v) => { t.pan = v / 100; engine.syncLiveParams(); },
        onCommit: () => { engine.pushHistory('Pan ' + t.name); renderInspector(); },
      });
      const kTrim = createKnob({
        id: 'trim_' + t.id, label: 'GAIN', min: -18, max: 18, value: t.trimDb, defaultValue: 0, step: 0.2, unit: 'dB',
        format: (v) => (v >= 0 ? '+' : '') + v.toFixed(1),
        onChange: (v) => { t.trimDb = v; engine.syncLiveParams(); },
        onCommit: () => { engine.pushHistory('Trim ' + t.name); renderInspector(); refreshAllDiagnostics(); },
      });
      knobRow.append(kPan, kTrim);

      // 5) Fader + Micro dB Scale + Tall Stereo Segmented LED Meter Side-by-Side
      const faderMeterRow = document.createElement('div');
      faderMeterRow.className = 'ch-fader-meter-row';
      const fader = createVerticalFader(
        t.faderDb,
        (db) => {
          engine.setTrackFader(t.id, db);
          syncMixerFaderDisplays();
        },
        () => { engine.pushHistory('Fader ' + t.name); refreshAllDiagnostics(); }
      );
      const scaleCol = document.createElement('div');
      scaleCol.className = 'db-scale-col';
      for(const level of [6,0,-6,-12,-24,-60]){
        const mark=document.createElement('span');
        mark.textContent=level===-60?'−∞':level>0?'+'+level:String(level);
        mark.style.bottom=window.MS_AUDIO.dbToFaderPos(level)*100+'%';
        scaleCol.append(mark);
      }
      const ledCol = document.createElement('div');
      ledCol.className = 'led-meter-col';
      const ledC = document.createElement('canvas');
      ledC.width = 14; ledC.height = 96;
      ledCol.appendChild(ledC);
      ui.vuCanvases.set(t.id, ledC);
      faderMeterRow.append(fader, scaleCol, ledCol);

      // 6) M / S + dB Readout
      const meta = document.createElement('div');
      meta.className = 'ch-bottom-meta';
      const bM = document.createElement('button');
      bM.className = 'mini-btn m' + (t.mute ? ' on' : ''); bM.textContent = 'M';
      bM.onclick = (e) => { e.stopPropagation(); engine.toggleTrackMute(t.id); renderTrackHeaders(); renderMixer(); };
      const bS = document.createElement('button');
      bS.className = 'mini-btn s' + (t.solo ? ' on' : ''); bS.textContent = 'S';
      bS.onclick = (e) => { e.stopPropagation(); engine.toggleTrackSolo(t.id); renderTrackHeaders(); renderMixer(); };
      const dbLbl = document.createElement('div');
      dbLbl.className = 'v-fader-db';
      dbLbl.dataset.faderDb = t.id;
      dbLbl.textContent = formatDb(t.faderDb);
      meta.append(bM, bS, dbLbl);

      const lbl = document.createElement('div');
      lbl.className = 'ch-label';
      lbl.style.background = `linear-gradient(180deg, ${t.color}36 0%, #1b1d21 100%)`;
      lbl.style.borderTop = '2px solid ' + t.color;
      lbl.textContent = t.name;
      lbl.title=t.name;
      strip.style.setProperty('--channel',t.color);
      bM.title='Mute · '+t.name;bS.title='Solo · '+t.name;
      bM.setAttribute('aria-pressed',String(t.mute));bS.setAttribute('aria-pressed',String(t.solo));

      strip.append(eqBox, slotWrap, actRow, knobRow, faderMeterRow, meta, lbl);
      rack.appendChild(strip);
      if (t === sendTrack) rack.append(createSends(t));
    }

    // 1B. Active Multi-Group Sub-Bus Strips (Drums / Bass / Vocal / Inst)
    const activeGrpIds = engine.getActiveGroupBusIds ? engine.getActiveGroupBusIds() : [];
    for (const gid of activeGrpIds) {
      const gb = engine.groupBuses && engine.groupBuses[gid];
      if (!gb) continue;
      const gStrip = document.createElement('div');
      gStrip.className = 'ch-strip bus-strip grp-bus-strip';
      gStrip.dataset.groupBus = gid;
      const gDb = document.createElement('div');
      gDb.className = 'v-fader-db';
      gDb.textContent = formatDb(gb.faderDb || 0);
      const gFader = createVerticalFader(gb.faderDb || 0, (db) => {
        gb.faderDb = db; gDb.textContent = formatDb(db); engine.syncLiveParams();
      }, () => { engine.pushHistory(`${gid} Fader`); refreshAllDiagnostics(); });
      const gLedCol = document.createElement('div'); gLedCol.className = 'led-meter-col';
      const gLedC = document.createElement('canvas'); gLedC.width = 14; gLedC.height = 96;
      gLedCol.appendChild(gLedC);
      ui.vuCanvases.set('GRP:' + gid, gLedC);
      const gFM = document.createElement('div'); gFM.className = 'ch-fader-meter-row';
      gFM.append(gFader, gLedCol);
      gStrip.innerHTML = `<div style="font-size:9px;color:${gb.color};text-align:center;font-weight:700;letter-spacing:0.04em;">${gb.short} BUS</div>
        <div class="ch-slots">
          <div class="fx-slot${gb.compOn ? ' active' : ''}" data-grp-act="glue" style="cursor:pointer;"><span class="fx-led"></span><span class="fx-nm">Glue</span></div>
          <div class="fx-slot${gb.satOn ? ' active' : ''}" data-grp-act="sat" style="cursor:pointer;"><span class="fx-led"></span><span class="fx-nm">SAT</span></div>
        </div>
        <div class="ch-actions-row">
          <button type="button" class="mini-btn m${gb.mute ? ' on' : ''}" data-grp-act="mute">M</button>
          <button type="button" class="mini-btn sat${gb.compOn ? ' on' : ''}" data-grp-act="glue">GL</button>
          <button type="button" class="mini-btn ai${gb.satOn ? ' on' : ''}" data-grp-act="sat">SAT</button>
        </div>`;
      gStrip.querySelectorAll('[data-grp-act]').forEach((el) => {
        el.onclick = () => {
          const act = el.dataset.grpAct;
          if (act === 'mute') { gb.mute = !gb.mute; engine.syncLiveParams(); }
          else if (act === 'glue') { gb.compOn = !gb.compOn; if (engine.playing) engine.restartPlayback(); }
          else if (act === 'sat') { gb.satOn = !gb.satOn; if (engine.playing) engine.restartPlayback(); }
          engine.pushHistory(`${gid} ${act}`);
          renderMixer(); refreshAllDiagnostics();
        };
      });
      gStrip.append(gFM, gDb, Object.assign(document.createElement('div'), { className: 'ch-label', style: `border-bottom:2.5px solid ${gb.color};`, textContent: gb.name }));
      rack.appendChild(gStrip);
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
    const busLedCol = document.createElement('div'); busLedCol.className = 'led-meter-col';
    const busLedC = document.createElement('canvas'); busLedC.width = 14; busLedC.height = 96;
    busLedCol.appendChild(busLedC);
    ui.vuCanvases.set('MIXBUS', busLedC);
    const busFM = document.createElement('div'); busFM.className = 'ch-fader-meter-row';
    busFM.append(busFader, busLedCol);
    busStrip.innerHTML = `<div style="font-size:9.5px;color:#7dd3fc;text-align:center;font-weight:700;letter-spacing:0.04em;">MIXBUS 1</div>
      <div class="ch-slots">
        <div class="fx-slot${engine.mixBus.compOn ? ' active' : ''}" id="slotBusGlue" style="cursor:pointer;" title="MixBus VCA 글루 컴프레서 (0샘플 PDC)"><span class="fx-led"></span><span class="fx-nm">Bus Glue</span></div>
        <div class="fx-slot${engine.mixBus.satOn ? ' active' : ''}" id="slotBusSat" style="cursor:pointer;" title="MixBus 4× 아날로그 새츄레이션"><span class="fx-led"></span><span class="fx-nm">Bus SAT</span></div>
      </div>
      <div class="ch-actions-row">
        <button type="button" class="mini-btn sat${engine.mixBus.compOn ? ' on' : ''}" id="btnBusGlue">GLUE</button>
        <button type="button" class="mini-btn ai${engine.mixBus.satOn ? ' on' : ''}" id="btnBusSat">SAT</button>
      </div>`;
    const toggleBusGlue = () => {
      engine.mixBus.compOn = !engine.mixBus.compOn;
      if (engine.playing) engine.restartPlayback();
      engine.pushHistory('MixBus GLUE');
      renderMixer(); refreshAllDiagnostics();
      showToast(`MixBus 1 VCA 글루 컴프레서 ${engine.mixBus.compOn ? 'ON (-10dB · 2:1)' : 'OFF'}`);
    };
    const toggleBusSat = () => {
      engine.mixBus.satOn = !engine.mixBus.satOn;
      if (engine.mixBus.satOn && (engine.mixBus.sat || 0) < 0.05) engine.mixBus.sat = 0.16;
      if (engine.playing) engine.restartPlayback();
      engine.pushHistory('MixBus SAT');
      renderMixer(); refreshAllDiagnostics();
      showToast(`MixBus 1 4× 테이프 새츄레이션 ${engine.mixBus.satOn ? 'ON' : 'OFF'}`);
    };
    busStrip.querySelector('#btnBusGlue').onclick = toggleBusGlue;
    busStrip.querySelector('#slotBusGlue').onclick = toggleBusGlue;
    busStrip.querySelector('#btnBusSat').onclick = toggleBusSat;
    busStrip.querySelector('#slotBusSat').onclick = toggleBusSat;
    busStrip.append(busFM, busDb, Object.assign(document.createElement('div'), { className: 'ch-label', style: 'border-bottom:2.5px solid #38bdf8;', textContent: 'MixBus 1' }));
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
    const auxLedCol = document.createElement('div'); auxLedCol.className = 'led-meter-col';
    const auxLedC = document.createElement('canvas'); auxLedC.width = 14; auxLedC.height = 96;
    auxLedCol.appendChild(auxLedC);
    ui.vuCanvases.set('AUX', auxLedC);
    const auxFM = document.createElement('div'); auxFM.className = 'ch-fader-meter-row';
    auxFM.append(auxFader, auxLedCol);
    const irList = window.MS_STUDIO_IR ? window.MS_STUDIO_IR.PRESETS : [];
    const curIr = engine.aux.irId || 'studio_plate';
    const curIrPreset = window.MS_STUDIO_IR ? window.MS_STUDIO_IR.getPreset(curIr) : null;
    const irShort = engine.aux.customIrName ? ('WAV: ' + engine.aux.customIrName) : (curIrPreset ? curIrPreset.short : 'Steel Plate');
    const irOpts = irList.map((p) => `<option value="${p.id}"${p.id === curIr ? ' selected' : ''}>${p.short}</option>`).join('')
      + (engine.aux.customIrName ? `<option value="custom" selected>${engine.aux.customIrName}</option>` : '');
    auxStrip.innerHTML = `<div style="font-size:9.5px;color:#7dd3fc;text-align:center;font-weight:700;letter-spacing:0.04em;">AUX SPACE</div>
      <div class="ch-slots">
        <select id="selAuxIr" class="tb-select" title="실공간 스튜디오 컨볼루션 IR 선택" style="width:100%;height:19px;font-size:9px;padding:0 3px;">${irOpts}</select>
        <div class="fx-slot active" id="btnLoadCustomIrSlot" title="내 컴퓨터의 실공간 WAV IR 파일 불러오기" style="cursor:pointer;"><span class="fx-led"></span><span class="fx-nm">+ WAV IR</span></div>
      </div>`;
    auxStrip.querySelector('#selAuxIr').onchange = (e) => {
      if (e.target.value === 'custom') return;
      engine.setStudioIr(e.target.value);
      const pr = window.MS_STUDIO_IR ? window.MS_STUDIO_IR.getPreset(e.target.value) : null;
      showToast(`스튜디오 공간 IR 변경: ${pr ? `${pr.name_ko} (${pr.seconds}s · Pre ${pr.preDelayMs}ms)` : e.target.value}`);
    };
    auxStrip.querySelector('#btnLoadCustomIrSlot').onclick = () => $('irFileInput')?.click();
    auxStrip.append(auxFM, auxDb, Object.assign(document.createElement('div'), { className: 'ch-label', style: 'border-top:2px solid #7580c4;background:linear-gradient(180deg,rgba(117,128,196,0.22) 0%,#1b1d21 100%);', textContent: irShort }));
    rack.appendChild(auxStrip);

    // 3B. Live Stereo Goniometer (Vectorscope) + Correlation Console Bridge
    const gBridge = document.createElement('div');
    gBridge.className = 'gonio-bridge';
    gBridge.innerHTML = `
      <div class="gonio-head"><span>STEREO FIELD</span><span class="num" id="gonioCorrVal">+0.94</span></div>
      <div class="gonio-scope-box"><canvas id="gonioCanvas" width="180" height="140"></canvas></div>
      <div class="corr-bar-wrap">
        <span>-1</span>
        <div class="corr-track"><div class="corr-mid"></div><div class="corr-fill" id="gonioCorrFill" style="left:50%;width:46%;"></div></div>
        <span>+1</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:8.5px;color:#6c7482;font-family:var(--font-mono);">
        <span>L · M · R</span><span>PHASE SAFE</span>
      </div>`;
    rack.appendChild(gBridge);
    if(web)requestAnimationFrame(drawGoniometer);

    // 3C. Wide-Screen Mastering 32-Band RTA & Loudness Bridge (FHD 1920+ / QHD 2560 / 4K 3840)
    const rtaBridge = document.createElement('div');
    rtaBridge.className = 'rta-console-bridge';
    rtaBridge.innerHTML = `
      <div class="gonio-head"><span>MASTER RTA · 7-BAND SPECTRUM</span><span class="num" id="consoleRtaPeak">-15.6 LUFS</span></div>
      <div class="gonio-scope-box"><canvas id="consoleRtaCanvas" width="360" height="140"></canvas></div>
      <div style="display:flex;justify-content:space-between;font-size:8.5px;color:#6c7482;font-family:var(--font-mono);">
        <span>40Hz</span><span>120Hz</span><span>300Hz</span><span>1kHz</span><span>4kHz</span><span>12kHz</span><span>20kHz</span>
      </div>`;
    rack.appendChild(rtaBridge);

    // 4. MASTER OUT Strip (Wide Dual Stereo LED Meter + Crimson Master Fader)
    const mStrip = document.createElement('div');
    mStrip.className = 'ch-strip master-strip';

    const mInfo = document.createElement('div');
    mInfo.className = 'num';
    mInfo.id = 'mixerMasterReadout';
    mInfo.style.cssText = 'display:flex;justify-content:center;font-size:10px;color:#7dd3fc;background:#131519;border:1px solid #0b0c0e;padding:4px 5px;border-radius:3px;font-weight:600;';
    mInfo.textContent = 'LUFS -- | TP --';

    const mSlots = document.createElement('div');
    mSlots.className = 'ch-slots';
    mSlots.innerHTML = `<div class="fx-slot active"><span class="fx-led"></span><span class="fx-nm">Master EQ</span></div>
      <div class="fx-slot active"><span class="fx-led"></span><span class="fx-nm">True-Peak Limiter (-1.0)</span></div>`;

    const mRow = document.createElement('div');
    mRow.className = 'ch-fader-meter-row';
    mRow.style.gap = '8px';
    const mDb = document.createElement('div'); mDb.className = 'v-fader-db'; mDb.textContent = formatDb(engine.master.faderDb);
    const mFader = createVerticalFader(engine.master.faderDb, (db) => {
      engine.master.faderDb = db; mDb.textContent = formatDb(db); engine.syncLiveParams();
    }, () => { engine.pushHistory('Master Fader'); refreshAllDiagnostics(); });

    const mLedCol = document.createElement('div'); mLedCol.className = 'led-meter-col';
    const mLedC = document.createElement('canvas'); mLedC.width = 22; mLedC.height = 104;
    mLedCol.appendChild(mLedC);
    ui.vuCanvases.set('MASTER', mLedC);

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
    mRow.append(mFader, mLedCol, mKnobs);

    mStrip.append(mInfo, mSlots, mRow, mDb, Object.assign(document.createElement('div'), { className: 'ch-label', style: 'border-bottom:2.5px solid #eab308;', textContent: 'STEREO OUT' }));
    rack.appendChild(mStrip);
    // Selecting a track rebuilds the meter canvases without running a new analysis.
    if (web) {
      const measured = engine.tracks.length && ai.lastTelemetry;
      if (measured) paintMixerMeters(measured);
      else {
        $('consoleRtaPeak').textContent = 'READY';
        $('gonioCorrVal').textContent = '—';
        $('gonioCorrFill').style.width = '0';
      }
    }
    rack.scrollLeft=savedLeft;
    for(const f of rack.querySelectorAll('.v-fader-wrap')){
      const name=f.closest('.ch-strip')?.querySelector('.ch-label')?.textContent;
      if(name)f.setAttribute('aria-label',name+' · dB');
    }

  }

  function paintMixerMeters(m) {
    const label = $('mixerMasterReadout');
    if (label) label.textContent = `LUFS ${m.integrated_lufs.toFixed(1)} | TP ${m.true_peak_dbtp.toFixed(2)}`;
    drawConsoleRta(m);
    if ($('consoleRtaPeak')) $('consoleRtaPeak').textContent = `${m.integrated_lufs.toFixed(1)} LUFS · ${m.true_peak_dbtp.toFixed(2)} dBTP`;
    if ($('gonioCorrVal')) {
      const pc = m.phase_correlation;
      $('gonioCorrVal').textContent = (pc >= 0 ? '+' : '') + pc.toFixed(2);
      const cf = $('gonioCorrFill');
      if (cf) {
        cf.style.left = pc >= 0 ? '50%' : `${Math.max(0, 50 + pc * 50)}%`;
        cf.style.width = `${Math.min(50, Math.abs(pc) * 50)}%`;
        cf.style.background = pc < 0.2 ? '#ef4444' : (pc < 0.5 ? '#eab308' : '#22c55e');
      }
    }
  }

  function syncMixerFaderDisplays() {
    for (const t of engine.tracks) {
      const el = document.querySelector(`[data-fader-db="${t.id}"]`);
      if (el) {
        el.textContent=formatDb(t.faderDb);
        el.closest('.ch-strip')?.querySelector('.v-fader-wrap')?._setDb(t.faderDb);
      }
      const head=document.querySelector(`[data-hdr-db="${t.id}"]`);
      if(head){
        head.textContent=t.faderDb<=-59.5?'-∞':(t.faderDb>=0?'+':'')+t.faderDb.toFixed(1);
        head.parentNode.querySelector('input').value=t.faderDb;
      }
      if(t.id===engine.selectedTrackId){
        document.querySelector('.insp-fader-deck .v-fader-wrap')?._setDb(t.faderDb);
        if($('inspDbReadout'))$('inspDbReadout').textContent=formatDb(t.faderDb);
      }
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
    syncAbButtonLabel();
    renderTrackHeaders();
    renderInserts();
    refreshAllDiagnostics();
    if (report.rolledBack) {
      showToast(`안전/타격감 보호로 '${act.label_ko}' 적용을 자동 취소했어요 (${report.rollbackReasonKo})`);
    } else {
      showToast(`${act.label_ko} 적용 완료 · TP ${report.after.tp} dBTP (LUFS A/B ${report.lufsMatchedAbTrimDb >= 0 ? '+' : ''}${report.lufsMatchedAbTrimDb} dB)`);
    }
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
    if (web && btn) {
      btn.disabled=!sel;
      if (!sel) $('guideStripText').textContent='음원을 불러와 트랙을 선택하면 악기별 믹싱 팁을 볼 수 있어요.';
    }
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
        opt.value = c; opt.textContent = c === 'ALL' ? '전체 믹스 스타일' : c;
        catSel.appendChild(opt);
      }
      catSel.onchange = () => { ui.activeStyleCat = catSel.value; renderMasterProfiles(); };
    }
    const list = $('masterProfileList');
    if (!list) return;
    list.innerHTML = '';
    const filtered = ui.activeStyleCat === 'ALL' ? profiles : profiles.filter((p) => p.category === ui.activeStyleCat);
    if ($('styleCountBadge')) $('styleCountBadge').textContent = ui.lang==='en' ? filtered.length + (filtered.length===1 ? ' style' : ' styles') : filtered.length + '종';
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
      row.onclick = async () => {
        if (!engine.tracks.length) { showToast('먼저 음원을 추가해 주세요.'); return; }
        ui.selectedProfileId = p.id;
        const runMatch = () => {
          const m = ai.matchMasterProfile(p.id);
          if (m) {
            ai.applyAndVerify('master', 'MS Style: ' + p.name_ko, m.patch, 'style_' + p.id);
            if (engine.playing) engine.restartPlayback();
            $('mixmapMaster').innerHTML = `${p.name_ko}<br>LUFS ${p.target_lufs} · Width ${(p.target_width * 100).toFixed(0)}%<br>Mud ${p.target_7band_dbfs.mud} / Air ${p.target_7band_dbfs.air}`;
            renderMasterProfiles(); renderInserts(); refreshAllDiagnostics(true);
            showToast(ui.lang==='en' ? `Mix style applied · ${p.name_en}` : `‘${p.name_ko}’ 믹스 스타일을 적용했어요.`);
            return `타깃 ${p.target_lufs} LUFS · 폭 ${(p.target_width * 100).toFixed(0)}% 매칭 완료`;
          }
          return '매칭 완료';
        };
        if (window.MS_DAW_QA && window.MS_DAW_QA.aiProgress) {
          await window.MS_DAW_QA.aiProgress.runTask(ui.lang==='en' ? `Mix Styles · ${p.name_en}` : `믹스 스타일 · ${p.name_ko}`, ui.lang==='en' ? 'Comparing seven bands and matching tone…' : '7대역 스펙트럼 비교 및 톤 매칭 중...', runMatch);
        } else {
          runMatch();
        }
      };
      list.appendChild(row);
    }
  }

  let diagTimer = 0;
  function refreshAllDiagnostics(immediate) {
    if (!engine.tracks.length) {
      clearTimeout(diagTimer);
      runDiagnosticsNow();
      return;
    }
    if (immediate) {
      clearTimeout(diagTimer);
      runDiagnosticsNow();
      return;
    }
    clearTimeout(diagTimer);
    diagTimer = setTimeout(runDiagnosticsNow, 140);
  }

  function runDiagnosticsNow() {
    const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    if (!engine.tracks.length) {
      if(web){setTxt('stagePhaseReadout','PHASE  —     LOW  —     MONO  —');setTxt('stageClashList','음원을 불러오면 겹치는 대역을 확인할 수 있어요.');}
      setTxt('rtLufs', '--');
      setTxt('rtTp', '--');
      setTxt('rtLowPhase', '--');
      setTxt('mLufsI', '--'); setTxt('mLufsS', '--'); setTxt('mLra', '--');
      setTxt('mPlr', '--'); setTxt('mCrest', '--'); setTxt('mMonoLoss', '--');
      setTxt('mixerMasterReadout', 'LUFS -- | TP --');
      setTxt('consoleRtaPeak', 'READY');
      setTxt('aiScopeTag', '대표 분석');
      renderFullSafetyStrip(null);
      setTxt('simpleMetricsLine', ui.lang === 'en' ? 'Load audio to meter LUFS, True Peak and phase.' : '음원을 불러오면 LUFS · True Peak · 위상이 표시돼요.');
      if ($('aiFindingsList')) {
        $('aiFindingsList').innerHTML = '<div class="dsp-row"><span class="dsp-row-led" style="background:var(--accent-hi);"></span><div class="dsp-row-info"><span class="dsp-row-title">음원 대기 중</span><span class="dsp-row-sub">음원이나 가상악기를 추가하면 17대 도메인 AI가 자동 진단합니다</span></div></div>';
      }
      if ($('sectionPills')) $('sectionPills').innerHTML = '<span style="font-size:9.5px;color:var(--tx-3);">음원 로드 시 구간 자동 감지</span>';
      return;
    }
    const { telemetry: m, health, findings } = ai.diagnose();
    setTxt('aiScopeTag', `대표 · ${m.analyzed_track_count}/${m.active_track_count}트랙`);
    renderFullSafetyStrip(ai.lastSafetyAudit);
    syncAbButtonLabel();

    // Update top/right real telemetry tiles
    setTxt('rtLufs', m.integrated_lufs.toFixed(1) + ' LU');
    setTxt('rtTp', m.true_peak_dbtp.toFixed(2) + ' dBTP');
    setTxt('rtLowPhase', (m.low_end_phase_correlation >= 0 ? '+' : '') + m.low_end_phase_correlation.toFixed(2));
    setTxt('mLufsI', m.integrated_lufs.toFixed(1));
    setTxt('mLufsS', m.short_term_lufs.toFixed(1));
    setTxt('mLra', m.lra_lu.toFixed(1));
    setTxt('mPlr', m.plr_db.toFixed(1) + '/' + m.psr_db.toFixed(1));
    setTxt('mCrest', m.crest_factor_db.toFixed(1));
    setTxt('mMonoLoss', m.mono_sum_loss_db.toFixed(1) + ' dB');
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
        (mm.aiPreBaked ? '<div style="margin-top:4px;color:var(--gold);font-size:9.5px;">AI 소스 감지: 잔향·압축 중복 방지 활성</div>' : '');
    }
    if ($('mixmapMaster') && !ui.selectedProfileId) {
      $('mixmapMaster').innerHTML =
        barRow('음색', mm.master.tone, 'var(--gold)') +
        barRow('펀치', mm.master.punch, 'var(--gold)') +
        barRow('다이내믹', mm.master.dynamics, 'var(--gold)');
    }

    // AI Copilot Findings List — PHASE 03-B/C Source-First Hardware DSP Rows + Keep-Original Guard
    const fList = $('aiFindingsList');
    if (fList) {
      fList.innerHTML = '';
      if (!findings.length) {
        const keepRow = document.createElement('div');
        keepRow.className = 'dsp-row';
        keepRow.title = health ? health.keepOriginalReasonKo : '현재 밸런스·타격감·위상이 안정적입니다.';
        const keepSub = `Punch ${m.transient_punch_db ?? 0} dB · TP ${m.true_peak_dbtp} dBTP · 위상 ${m.low_end_phase_correlation >= 0 ? '+' : ''}${m.low_end_phase_correlation}`;
        keepRow.innerHTML = `<span class="dsp-row-led" style="background:var(--ok);"></span><div class="dsp-row-info"><span class="dsp-row-title">원음 유지 권장 · 불필요 보정 없음</span><span class="dsp-row-sub">${keepSub}</span></div>`;
        fList.appendChild(keepRow);
      } else {
        for (const f of findings.slice(0, 4)) {
          const row = document.createElement('div');
          row.className = 'dsp-row ' + (f.severity === 'critical' ? 'critical' : '');
          const tgtLbl = f.targetLabel || 'MASTER';
          const isSrc = !!(f.targetTrackId && f.targetTrackId !== 'master');
          row.title = `[대상: ${tgtLbl}] ${f.symptomKo}\n${f.rationaleKo}${f.preserveNoteKo ? '\n원음 보호: ' + f.preserveNoteKo : ''}${f.guardrailNotes && f.guardrailNotes.length ? '\n가드레일: ' + f.guardrailNotes[0] : ''}`;
          const led = document.createElement('span');
          led.className = 'dsp-row-led';
          const info = document.createElement('div');
          info.className = 'dsp-row-info';
          const titleLine = document.createElement('span');
          titleLine.className = 'dsp-row-title';
          const chip = document.createElement('span');
          chip.className = 'dsp-target-chip' + (isSrc ? ' src' : '');
          chip.textContent = tgtLbl;
          const titleTxt = document.createTextNode(f.pluginName.replace(/^MS\s+/i, ''));
          titleLine.append(chip, titleTxt);
          const subLine = document.createElement('span');
          subLine.className = 'dsp-row-sub';
          subLine.textContent = f.symptomKo;
          info.append(titleLine, subLine);
          const acts = document.createElement('div');
          acts.className = 'dsp-row-acts';
          const bFix = document.createElement('button');
          bFix.type = 'button'; bFix.className = 'mini-btn ai'; bFix.textContent = '적용';
          bFix.onclick = async () => {
            const targetId = f.targetTrackId || 'master';
            const doApply = async () => {
              const rep = typeof ai.applyAndVerifyFull === 'function'
                ? await ai.applyAndVerifyFull(targetId, f.pluginName, f.patch, 'diag_' + f.ruleId, { includeTail: !!engine.includeBounceTail })
                : ai.applyAndVerify(targetId, f.pluginName, f.patch, 'diag_' + f.ruleId);
              if (engine.playing) engine.restartPlayback();
              syncAbButtonLabel();
              renderTrackHeaders(); renderInserts(); renderInspector(); renderMixer(); refreshAllDiagnostics(true);
              if (rep.rolledBack) {
                showToast(`품질 저하 감지로 원본 자동 복구: ${rep.rollbackReasonKo}`);
                return `롤백 보호 · ${rep.rollbackReasonKo}`;
              }
              const trimTxt = `${rep.lufsMatchedAbTrimDb >= 0 ? '+' : ''}${rep.lufsMatchedAbTrimDb} dB`;
              const punchDelta = rep.matchedComparison ? rep.matchedComparison.transientPunchDeltaDb : 0;
              showToast(`[${tgtLbl}] 적용 · 전곡 재검증 완료 (TP ${rep.after.tp} dBTP · Punch ${punchDelta >= 0 ? '+' : ''}${punchDelta}dB · A/B ${trimTxt})`);
              return `TP ${rep.after.tp} dBTP · Punch ${punchDelta >= 0 ? '+' : ''}${punchDelta}dB · Clip ${rep.after.clip}`;
            };
            if (window.MS_DAW_QA && window.MS_DAW_QA.aiProgress) {
              await window.MS_DAW_QA.aiProgress.runTask(`[${tgtLbl}] ${f.pluginName.replace(/^MS\s+/i, '')}`, '적용 후 전곡 안전·동음량 재검증 중...', doApply);
            } else {
              await doApply();
            }
          };
          const bRej = document.createElement('button');
          bRej.type = 'button'; bRej.className = 'mini-btn'; bRej.textContent = '×';
          bRej.title = '건너뛰기';
          bRej.onclick = () => {
            if (typeof ai.dismissFinding === 'function') ai.dismissFinding(f.ruleId, f.patch);
            else ai.recordTasteFeedback(false, f.patch);
            refreshAllDiagnostics(true);
            showToast('이 진단 항목을 건너뛰고 취향 메모리에 반영했어요.');
          };
          acts.append(bFix, bRej);
          row.append(led, info, acts);
          fList.appendChild(row);
        }
      }
    }
    drawMiniSpectrum(m);
    paintMixerMeters(m);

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
        sc.innerHTML = m.stage_clashes.map((c) => `<div style="color:var(--coral);">붉은 파동 경고: <b>${c.trackA}</b> ↔ <b>${c.trackB}</b> (${c.band} 대역 겹침 — 좌/우 또는 앞/뒤로 분리 권장)</div>`).join('');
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

  function syncAbButtonLabel() {
    const btn = $('btnAbLufs');
    if (!btn) return;
    btn.classList.toggle('active', !engine.master.abBypass);
    const hasAi = (engine.master.inserts && engine.master.inserts.length > 0) || engine.tracks.some((t) => t.inserts && t.inserts.length > 0);
    if (engine.master.abBypass) {
      btn.textContent = 'A/B (A · 원본)';
    } else if (hasAi && Math.abs(engine.master.abTrimDb || 0) >= 0.05) {
      btn.textContent = `A/B (${engine.master.abTrimDb >= 0 ? '+' : ''}${engine.master.abTrimDb}dB)`;
    } else {
      btn.textContent = 'A/B';
    }
  }

  function toggleAbMode() {
    engine.master.abBypass = !engine.master.abBypass;
    if (engine.playing) engine.restartPlayback();
    syncAbButtonLabel();
    showToast(engine.master.abBypass
      ? 'A 모드: 원본 바이패스 청취 (처리 전)'
      : `B 모드: LUFS 동일 음량 매칭 청취 (${engine.master.abTrimDb >= 0 ? '+' : ''}${engine.master.abTrimDb} dB)`);
  }

  function renderFullSafetyStrip(audit) {
    const box = $('fullSafetyStrip');
    if (!box) return;
    if (!engine.tracks.length || !audit) {
      box.innerHTML = '<span class="safety-badge idle">미실시</span><span class="safety-msg">자동 조언과 분리된 출력 안전 판정 · 바운스 전 전곡 피크·클리핑을 확인해요.</span>';
      return;
    }
    const fresh = typeof ai.isSafetyAuditFresh === 'function' ? ai.isSafetyAuditFresh() : true;
    const cls = audit.verdict === 'OVERLOAD' ? 'crit' : (audit.verdict === 'HEADROOM_WARN' ? 'warn' : 'ok');
    const lbl = audit.verdict === 'OVERLOAD' ? '과부하' : (audit.verdict === 'HEADROOM_WARN' ? '주의' : '안전');
    const staleTag = fresh ? '' : ' <span class="safety-badge idle" style="margin-left:auto;">편집됨·재검사</span>';
    const meta = `전곡 ${audit.durationSec.toFixed(1)}s · ${audit.analyzedTracks}/${audit.activeTracks}트랙 · Peak ${audit.samplePeakDbfs.toFixed(2)} dBFS (${audit.samplePeakSec.toFixed(2)}s) · TP ${audit.truePeakDbtp.toFixed(2)} dBTP · Clip ${audit.clippingSamples}`;
    box.innerHTML = `<div class="safety-top"><span class="safety-badge ${cls}">${lbl}</span><span class="safety-msg num">${meta}</span>${staleTag}</div>`;
    if (audit.overloadEvents && audit.overloadEvents.length) {
      const pills = document.createElement('div');
      pills.className = 'safety-pills';
      for (const ev of audit.overloadEvents.slice(0, 5)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'overload-pill';
        const topContrib = ev.contributors && ev.contributors[0] ? ` · ${ev.contributors[0].name}` : '';
        b.textContent = `${ev.kind === 'CLIP' ? 'CLIP' : 'TP'} ${ev.peakSec.toFixed(2)}s (${ev.samplePeakDbfs >= 0 ? '+' : ''}${ev.samplePeakDbfs.toFixed(2)}dB)`;
        b.title = `클릭하여 ${ev.peakSec.toFixed(2)}초 위치로 이동 (${ev.channel}ch · TP ${ev.truePeakDbtp} dBTP${topContrib})`;
        b.onclick = () => {
          engine.seek(Math.max(0, ev.peakSec - 0.15));
          showToast(`과부하 지점 ${ev.peakSec.toFixed(2)}초로 이동했어요 (자동 변경 없음).`);
        };
        pills.appendChild(b);
      }
      box.appendChild(pills);
    } else if (audit.low_phase_dips && audit.low_phase_dips.length) {
      const d0 = audit.low_phase_dips[0];
      const pills = document.createElement('div');
      pills.className = 'safety-pills';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'overload-pill warn';
      b.textContent = `저역 위상 ${d0.startSec.toFixed(1)}s (${d0.lowPhase})`;
      b.onclick = () => { engine.seek(d0.startSec); showToast(`저역 위상 저하 구간(${d0.startSec}s)으로 이동했어요.`); };
      pills.appendChild(b);
      box.appendChild(pills);
    }
  }

  async function executeFullSongSafetyAudit(updateBounceBox) {
    if (!engine.tracks.length) { showToast('먼저 음원이나 가상악기를 불러와 주세요.'); return null; }
    const btn = $('btnFullSafetyAudit');
    const bBtn = $('btnBounceSafetyCheck');
    if (btn) { btn.disabled = true; btn.textContent = '검사 중...'; }
    if (bBtn) { bBtn.disabled = true; bBtn.textContent = '검사 중...'; }
    try {
      const audit = await ai.runFullSongSafetyAudit({ includeTail: !!engine.includeBounceTail });
      renderFullSafetyStrip(audit);
      if (updateBounceBox && $('bouncePreviewMetrics')) {
        const tag = audit.verdict === 'OVERLOAD' ? '과부하 검출' : (audit.verdict === 'HEADROOM_WARN' ? '△ 헤드룸/위상 주의' : '✓ 전곡 출력 안전');
        $('bouncePreviewMetrics').textContent = `${tag} · ${audit.analyzedTracks}/${audit.activeTracks}트랙 · Peak ${audit.samplePeakDbfs.toFixed(2)} dBFS (${audit.samplePeakSec.toFixed(2)}s) · TP ${audit.truePeakDbtp.toFixed(2)} dBTP · Clip ${audit.clippingSamples}`;
      }
      showToast(ui.lang==='en'?audit.verdict+' · TP '+audit.truePeakDbtp.toFixed(2)+' dBTP · Clips '+audit.clippingSamples:audit.summaryKo);
      return audit;
    } catch (err) {
      showToast('전곡 안전 검사 중 오류: ' + (err && err.message || err));
      return null;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '전곡 검사'; }
      if (bBtn) { bBtn.disabled = false; bBtn.textContent = '전곡 안전 검사'; }
    }
  }

  function renderMixReport(body, rep) {
    const data=rep.mixReport, en=ui.lang==='en';
    const tr=(ko,english)=>en?english:ko;
    const title=tr('AI 믹싱 리포트','AI Mix Report');
    const modal=$('reportModal');
    modal.querySelector('.modal-hdr strong').textContent=title;
    modal.setAttribute('aria-label',title);
    const stale=data.signature!==window.MS_AI_V2.mixSignature(engine);
    const state=stale?tr('분석 이후 편집됨','Edited since analysis'):data.rolledBack?tr('자동 원복','Rolled back'):
      rep.preservedOriginal?tr('원음 유지','Original retained'):rep.verified?tr('출력 안전 확인','Output safe'):tr('확인 필요','Review');
    const num=x=>Number.isFinite(x)?x.toFixed(2):'—';
    const time=x=>formatTime(x).split('.')[0];
    const score=(label,a,b,unit)=>`<div><span>${label}</span><strong>${b} <small>${unit}</small></strong><span>${tr('이전','Before')} ${a}</span></div>`;
    const before=rep.before,after=rep.after;
    const label={INTRO:tr('인트로','Intro'),VERSE:tr('벌스','Verse'),CHORUS:tr('후렴','Chorus'),OUTRO:tr('아웃트로','Outro'),FULL:tr('전체','Full song')};
    const instruments={keys:tr('건반','Keys'),synth:tr('신스','Synth'),guitar:tr('기타','Guitar'),
      drums:tr('드럼','Drums'),lead:tr('리드','Lead')};
    const why={bed:tr('보컬과 반주','Vocal / backing instruments'),bass:tr('드럼 저역과 베이스','Low drums / bass'),backing:tr('메인과 백킹 보컬','Lead / backing vocals')};
    const view=document.createElement('div');
    view.className=data.tracks.length>3?'mixlog ml-multi':'mixlog';

    view.innerHTML=`
      <div class="ml-meta"><span>${time(data.duration)} · ${data.count} ${tr('트랙','tracks')} · ${tr('목표','Target')} ${data.target} LUFS</span>
      <b class="${stale||!rep.verified?'ml-warn':''}">${state}</b></div>
      <div class="ml-scores">
        ${score(tr('통합 음량','Integrated'),num(before.lufs),num(after.lufs),'LUFS')}
        ${score('True Peak',num(before.tp),num(after.tp),'dBTP')}
        ${score(tr('타격감','Punch'),num(before.punch),num(after.punch),'dB')}
        ${score(tr('클리핑','Clipped samples'),before.clip,after.clip,'')}
      </div>
      <div class="ml-heading"><b>${tr('구간별 다이내믹 EQ','Dynamic EQ by section')}</b><span>${tr('추정 구간 · 최대 감쇄량','Estimated sections · peak reduction')}</span></div>
      <div class="ml-timeline"></div>
      <div class="ml-rows"></div>
      <div class="ml-hint"></div>
      <div class="ml-actions"></div>`;
    const rail=view.querySelector('.ml-timeline'), rows=view.querySelector('.ml-rows');
    const hint=view.querySelector('.ml-hint');
    function jump(at) {
      if(stale)return;
      engine.seek(Math.max(0,Math.min(engine.duration,at)));
      modal.classList.remove('open');
      $('btnReport').focus();
    }
    let chosen=0;
    const strength=i=>Math.max(0,...data.tracks.map(t=>t.segments[i].peak));
    function select(index) {
      chosen=index;
      const section=data.sections[index];
      Array.from(rail.children).forEach((el,i)=>el.setAttribute('aria-pressed',String(i===index)));
      rows.replaceChildren();
      if(!section || !data.tracks.length){
        hint.textContent=data.rolledBack?tr('보정이 취소되어 적용된 변경이 없어요.','The mix was rolled back.'):
          tr('이번 믹스에 적용된 자동 대역 감쇄가 없어요.','No adaptive EQ was applied in this mix.');
        return;
      }
      for(const track of data.tracks){
        const seg=track.segments[index];
        const row=document.createElement('button');
        row.type='button';row.className='ml-track';
        row.disabled=stale||seg.peak<0.01;
        const reason=track.kind==='instrument'
          ? instruments[track.keyRole]+' / '+instruments[track.role] : why[track.kind];
        row.innerHTML=`<span><b></b><small>${reason}</small></span>
          <span>${seg.peak ? seg.freq+" Hz" : "—"}</span>
          <span class="ml-meter"><i style="width:${Math.min(100,seg.peak/1.6*100)}%"></i></span>
          <span>${seg.peak?'−'+num(seg.peak):'0.00'} dB</span>
          <span>${seg.peak?'↗ '+formatTime(seg.at):'—'}</span>`;
        row.querySelector('b').setAttribute('translate','no');
        row.querySelector('b').textContent=(track.band ? 'EQ '+track.band+' · ' : '')+track.name;
        row.onclick=()=>jump(seg.at);
        rows.append(row);
      }
      hint.textContent=time(section.start)+' – '+time(section.end)+' · '+(stale?
        tr('편집 전 기록이에요. 다시 분석하면 이동할 수 있어요.','Previous mix. Run again to enable seeking.'):
        tr('트랙을 누르면 가장 크게 감쇄한 시점으로 이동해요.','Select a track to seek to its strongest cut.'));
    }
    data.sections.forEach((s,i)=>{
      const b=document.createElement('button');
      b.type='button';
      b.innerHTML=`<span>${label[s.label]||s.label}</span><i style="--level:${Math.min(100,strength(i)/1.6*100)}%"></i><small>${time(s.start)}</small>`;
      b.onclick=()=>select(i);
      if(strength(i)>strength(chosen))chosen=i;
      rail.append(b);
    });
    select(chosen);
    const actions=view.querySelector('.ml-actions');
    const details=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent=tr('단계별 수치와 상세 진단','Mix passes and detailed diagnostics');
    details.append(summary,...Array.from(body.children));
    view.append(details);
    for(const [id,text] of [['btnReportAbToggle',tr('동일 음량 A/B','Level-matched A/B')],['btnReportRevertPre',tr('원본 복구','Restore original')],['btnSaveReportCard',tr('카드 저장','Save card')]]){
      const button=details.querySelector('#'+id);
      if(!button)continue;
      button.textContent=text;
      if(stale && id!=='btnReportAbToggle')button.disabled=true;
      actions.append(button);
    }
    // The pass table belongs to the report itself, including keyboard entry.
    const names=en?['Original','Source repair','Tonal balance','Output']:['원본','트랙 보정','음색 조정','최종 출력'];
    const table=document.createElement('div');
    table.className='ml-diagnostics';
    const sa=rep.fullSongAuditAfter;
    table.innerHTML=`<table><thead><tr><th>${tr('단계','Pass')}</th><th>LUFS</th><th>dBTP</th><th>Punch</th><th>${tr('저역 상관','Low phase')}</th><th>Clip</th></tr></thead>
      <tbody>${rep.passes.map((p,i)=>`<tr><th>${i===rep.passes.length-1?names[3]:names[i]} ${p.rolledBack?tr('원복','reverted'):''}</th><td>${num(p.lufs)}</td><td>${num(p.tp)}</td><td>${num(p.punch)}</td><td>${p.lowPhase??'—'}</td><td>${p.clip??'—'}</td></tr>`).join('')}</tbody></table>
      <p>${rep.verificationScope==='full_song_printMix'?tr('원본과 최종 출력은 전곡, 중간 단계는 대표 구간 측정값이에요.','Original and output use the full song. Intermediate passes use excerpts.'):tr('대표 구간 측정값이에요.','Measured on excerpts.')}</p>
      ${sa?`<p>LRA ${num(sa.lra_lu)} LU · Crest ${num(sa.crest_factor_db)} dB · ${tr('피크 위치','Peak at')} ${formatTime(sa.truePeakSec||0)} · ${rep.elapsedSec} s</p>`:''}`;
    details.insertBefore(table,summary.nextSibling);
    if(en) {
      // Localized equivalents of the legacy diagnostic cards.
      const diag=rep.matchedComparison;
      if(diag){
        const p=document.createElement('p');
        p.textContent='Maximum tone shift '+num(diag.maxToneShiftDb)+' dB · Punch change '+num(diag.transientPunchDeltaDb)+' dB';
        table.append(p);
      }
      for (const el of details.querySelectorAll('.studio-card')) el.remove();
    }
    body.replaceChildren(view);
    body.scrollTop=0;
    if(rail.children[chosen])rail.scrollLeft=Math.max(0,rail.children[chosen].offsetLeft-rail.clientWidth/2);
  }

  function openReportModal() {
    const body = $('reportModalBody');
    const m = ai.lastTelemetry || ai.extractTelemetry();
    const rep = ai.lastReport;
    const sa = ai.lastSafetyAudit;
    let html = `
      <div class="studio-card">
        <strong style="color:var(--gold);">현재 마스터 실측 요약 — ${m.analysis_scope || '대표 구간'} (${m.analyzed_track_count || 0}/${m.active_track_count || 0} 활성 트랙 분석)</strong>
        <div class="num" style="font-size:11.5px;color:var(--teal);margin-top:4px;">
          Integrated LUFS: ${m.integrated_lufs} LUFS | Short-Term Max: ${m.short_term_lufs} LUFS | LRA: ${m.lra_lu} LU<br>
          True Peak: ${m.true_peak_dbtp} dBTP | Crest: ${m.crest_factor_db} dB | PLR: ${m.plr_db} dB<br>
          Phase Corr: ${m.phase_correlation} | Low-End(&lt;120Hz) Phase: ${m.low_end_phase_correlation} | Mono Loss: ${m.mono_sum_loss_db} dB<br>
          Clipping Count: ${m.clipping_count} | DC Offset: ${m.dc_offset} | Active AI Inserts: ${engine.master.inserts.length}
        </div>
      </div>
    `;
    if (sa) {
      const freshTxt = ai.isSafetyAuditFresh() ? '최신' : '이후 편집됨';
      html += `
        <div class="studio-card ${sa.verdict === 'SAFE' ? 'ok' : 'warn'}">
          <strong style="color:${sa.verdict === 'OVERLOAD' ? 'var(--coral)' : (sa.verdict === 'SAFE' ? 'var(--ok)' : 'var(--gold)')};">전곡 출력 안전 검사 (${sa.verdict} · ${freshTxt} · ${sa.auditedAt})</strong>
          <div class="num" style="font-size:11px;color:var(--tx-1);margin-top:4px;">
            범위: ${sa.scope} · ${sa.durationSec}s · ${sa.analyzedTracks}/${sa.activeTracks} 트랙 점검<br>
            최대 샘플 피크: ${sa.samplePeakDbfs} dBFS (${sa.samplePeakSec}s · ${sa.samplePeakChannel}ch) | 4× True Peak: ${sa.truePeakDbtp} dBTP (${sa.truePeakSec}s)<br>
            클리핑: ${sa.clippingSamples}샘플 | 과부하 지점: ${sa.overloadEvents.length}곳 | 전곡 LUFS: ${sa.integrated_lufs} LUFS | 최저 저역위상: ${sa.worst_low_phase} (${sa.worst_low_phase_sec}s)
          </div>
        </div>
      `;
    }
    if (rep) {
      const mc = rep.matchedComparison || null;
      const scopeTag = rep.verificationScope === 'full_song_printMix' ? '전곡 printMix 100% 재검증' : '대표 구간 재검증';
      const punchBefore = rep.before.punch !== undefined ? rep.before.punch : (mc ? mc.beforePunch : '--');
      const punchAfter = rep.after.punch !== undefined ? rep.after.punch : (mc ? mc.afterPunch : '--');
      const punchDelta = mc ? `${mc.transientPunchDeltaDb >= 0 ? '+' : ''}${mc.transientPunchDeltaDb} dB (${mc.preservedPunch ? '보존 PASS' : '저하 주의'})` : 'OK';
      const toneShiftTxt = mc ? `최대 ${mc.maxToneShiftDb} dB (${mc.preservedTone ? '원음 보존' : '변화 큼'})` : '--';
      const statusColor = rep.rolledBack ? 'var(--warn)' : (rep.verified ? 'var(--ok)' : 'var(--coral)');
      const statusHead = rep.rolledBack
        ? `품질 저하 감지로 원본 자동 복구 — ${rep.pluginName} (${rep.timestamp})`
        : `최근 AI 적용 전/후 동음량 재검증 — ${rep.pluginName} (${rep.timestamp} · ${scopeTag})`;
      html += `
        <div class="studio-card ${rep.rolledBack ? 'warn' : (rep.verified ? 'ok' : 'warn')}">
          <strong style="color:${statusColor};">${statusHead}</strong>
          ${rep.rolledBack ? `<div style="font-size:10.5px;color:#fde047;margin-top:3px;">롤백 사유: ${rep.rollbackReasonKo}</div>` : ''}
          ${mc ? `<div style="font-size:10.5px;color:var(--tx-2);margin-top:2px;">판정: ${mc.verdictKo} · 대상: ${rep.targetLabel || rep.target || 'MASTER'}</div>` : ''}
          <table class="data-tbl num" style="margin-top:4px;">
            <thead><tr><th>항목</th><th>적용 전 (Before)</th><th>적용 후 (After)</th><th>동음량 · 보존 검증</th></tr></thead>
            <tbody>
              <tr><td>Integrated LUFS</td><td>${rep.before.lufs}</td><td>${rep.after.lufs}</td><td>동음량 보정 ${rep.lufsMatchedAbTrimDb >= 0 ? '+' : ''}${rep.lufsMatchedAbTrimDb} dB</td></tr>
              <tr><td>True Peak (dBTP)</td><td>${rep.before.tp}</td><td>${rep.after.tp}</td><td>${rep.after.tp <= -0.95 ? 'PASS (≤ -1.0)' : 'CHECK'}</td></tr>
              <tr><td>타격감 (Punch dB)</td><td>${punchBefore}</td><td>${punchAfter}</td><td>${punchDelta}</td></tr>
              <tr><td>Crest Factor (dB)</td><td>${rep.before.crest ?? '--'}</td><td>${rep.after.crest ?? '--'}</td><td>${mc ? `${mc.crestDeltaDb >= 0 ? '+' : ''}${mc.crestDeltaDb} dB` : '--'}</td></tr>
              <tr><td>Low Phase (&lt;120Hz)</td><td>${rep.before.lowPhase}</td><td>${rep.after.lowPhase}</td><td>${rep.after.lowPhase >= rep.before.lowPhase - 0.02 ? 'OK' : 'SHIFT'}</td></tr>
              <tr><td>동음량 7대역 음색 변화</td><td>기준</td><td>보정 후</td><td>${toneShiftTxt}</td></tr>
              <tr><td>Mud (200-400Hz)</td><td>${rep.before.mud} dBFS</td><td>${rep.after.mud} dBFS</td><td>${(rep.after.mud - rep.before.mud).toFixed(2)} dB</td></tr>
              <tr><td>Sibilance (3-8kHz)</td><td>${rep.before.sib} dBFS</td><td>${rep.after.sib} dBFS</td><td>${(rep.after.sib - rep.before.sib).toFixed(2)} dB</td></tr>
              <tr><td>Clipping Samples</td><td>${rep.before.clip}</td><td>${rep.after.clip}</td><td>${rep.after.clip === 0 ? 'PASS (0)' : 'CLIP'}</td></tr>
            </tbody>
          </table>
          <div class="report-actions-row">
            <button type="button" class="btn" id="btnReportAbToggle">A/B 동일 음량 비교 전환</button>
            ${rep.preSnapId && !rep.rolledBack ? '<button type="button" class="btn" id="btnReportRevertPre">↩ 적용 직전 원본 복구</button>' : ''}
          </div>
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
      <div class="studio-card" style="flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <div>
          <strong style="color:#f1f5f9;">스튜디오 진단 리포트 공유 카드 (PNG · 1200×630)</strong>
          <div style="font-size:10.5px;color:var(--tx-2);margin-top:2px;">LUFS-I · True Peak · Phase · Crest 실측 카드를 저장·공유하면 무료 마스터링 +5곡 크레딧이 적립됩니다.</div>
        </div>
        <button type="button" class="btn primary" id="btnSaveReportCard">리포트 카드 저장 (PNG)</button>
      </div>
    `;
    body.innerHTML = html;
    if ($('btnSaveReportCard')) {
      $('btnSaveReportCard').onclick = () => {
        if (window.MS_LICENSE && typeof window.MS_LICENSE.generateReportCardPng === 'function') {
          window.MS_LICENSE.generateReportCardPng();
        }
      };
    }
    if ($('btnReportAbToggle')) {
      $('btnReportAbToggle').onclick = () => { toggleAbMode(); };
    }
    if ($('btnReportRevertPre') && rep && rep.preSnapId) {
      $('btnReportRevertPre').onclick = () => {
        if (engine.loadSnapshot(rep.preSnapId)) {
          if (engine.playing) engine.restartPlayback();
          syncAbButtonLabel();
          renderTrackHeaders(); renderMixer(); renderInserts(); renderInspector(); refreshAllDiagnostics(true);
          $('reportModal').classList.remove('open');
          showToast('AI 적용 직전 원본 상태로 100% 복구했어요.');
        }
      };
    }
    $('reportModal').classList.add('open');
    $('reportModal').classList.toggle('has-mixlog',!!rep?.mixReport);
    if(rep?.mixReport) renderMixReport(body,rep);
    else $('reportModal').querySelector('.modal-hdr strong').textContent=ui.lang==='en'?'MASTER STUDIO · Output report':'MASTER STUDIO · 출력 리포트';
  }

  // =========================================================================
  // 5. 60FPS CANVAS ISOLATED RENDERING (Timeline, VU Needles, Spectrum, Stage)
  // =========================================================================
  function drawTimeline(displayTime) {
    if (window.MS_MICRO_EDIT && window.MS_MICRO_EDIT.drawFrame) {
      window.MS_MICRO_EDIT.drawFrame(displayTime);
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

  function drawStereoLedMeter(canvas, normL, normR) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#0c0d10';
    ctx.fillRect(0, 0, w, h);

    const segs = 28;
    const gap = 1;
    const segH = Math.max(1.5, (h - (segs + 1) * gap) / segs);
    const colGap = 1.5;
    const colW = Math.max(3, (w - colGap - 2) / 2);

    const drawCol = (x, lvl) => {
      const clamped = Math.max(0, Math.min(1, lvl));
      const litCount = Math.round(clamped * segs);
      for (let i = 0; i < segs; i++) {
        const y = h - gap - (i + 1) * segH - i * gap;
        const frac = (i + 1) / segs;
        if (i < litCount) {
          ctx.fillStyle = frac > 0.89 ? '#ef4444' : (frac > 0.74 ? '#f59e0b' : (frac > 0.55 ? '#84cc16' : '#10b981'));
        } else {
          ctx.fillStyle = frac > 0.89 ? '#26171a' : (frac > 0.74 ? '#242014' : '#16201c');
        }
        ctx.fillRect(x, y, colW, segH);
      }
    };

    drawCol(1, normL);
    drawCol(1 + colW + colGap, normR);
  }

  function drawGoniometer() {
    const canvas = $('gonioCanvas');
    if (!canvas || !ui.bottomOpen || ui.activeBTab !== 'mixer') return;
    const w = canvas.clientWidth || 160, h = canvas.clientHeight || 120;
    if (w < 20 || h < 20) return;
    const density=web?Math.min(4,(devicePixelRatio||1)*(canvas.getBoundingClientRect().width/w||1)):1;
    const pw=Math.round(w*density),ph=Math.round(h*density);
    if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    const ctx = canvas.getContext('2d');
    ctx.setTransform(pw/w,0,0,ph/h,0,0);
    ctx.fillStyle = '#101216';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2, cy = h / 2, rad = Math.min(w, h) * 0.44;
    // Reference Diamond + 45° L/R Vectorscope Axes
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.arc(cx, cy, rad * 0.55, 0, Math.PI * 2);
    ctx.moveTo(cx - rad, cy - rad); ctx.lineTo(cx + rad, cy + rad);
    ctx.moveTo(cx + rad, cy - rad); ctx.lineTo(cx - rad, cy + rad);
    ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad);
    ctx.stroke();

    ctx.fillStyle = '#5c6472';
    ctx.font = web?'600 10px monospace':'8px monospace';
    if(web)ctx.fillStyle='#a2afbe';
    ctx.fillText('L', cx - rad + 2, cy - rad + 9);
    ctx.fillText('R', cx + rad - 8, cy - rad + 9);
    ctx.fillText('M', cx - 3, cy - rad + 7);

    // Plot real stereo Lissajous trace from mixed buffers around current playhead
    const t0 = engine.getCurrentTime();
    const sr = engine.sampleRate;
    const baseIdx = Math.floor((engine.playing ? t0 : 2.15) * sr);
    const pts = 220;
    ctx.strokeStyle = engine.playing ? 'rgba(96, 165, 250, 0.72)' : 'rgba(96, 165, 250, 0.42)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i < pts; i++) {
      let l = 0, r = 0;
      const si = baseIdx + i * 3;
      for (const tr of engine.tracks) {
        if (tr.mute || !tr.buffers) continue;
        const idx = si % tr.buffers[0].length;
        const g = window.MS_AUDIO.dbToLin(tr.faderDb) * 0.45;
        const panL = tr.pan > 0 ? (1 - tr.pan * 0.5) : 1;
        const panR = tr.pan < 0 ? (1 + tr.pan * 0.5) : 1;
        l += tr.buffers[0][idx] * g * panL;
        r += tr.buffers[1][idx] * g * panR;
      }
      const mid = (l + r) * 0.707;
      const side = (l - r) * 0.707;
      const px = cx + Math.max(-1, Math.min(1, side * 1.9)) * rad;
      const py = cy - Math.max(-1, Math.min(1, mid * 1.4)) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  function drawConsoleRta(m) {
    if (web && !engine.tracks.length) return;
    const canvas = $('consoleRtaCanvas');
    if (!canvas) return;
    const tele = m || ai.lastTelemetry;
    if (!tele) return;
    const dpr = Math.min(window.devicePixelRatio || 1, ui.liteMode ? 1 : 2);
    const w = canvas.clientWidth || 320, h = canvas.clientHeight || 120;
    if (w < 30 || h < 20) return;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.save(); ctx.scale(dpr, dpr);
    ctx.fillStyle = '#101216'; ctx.fillRect(0, 0, w, h);

    // Reference dB grid lines (-12 / -24 / -36 / -48 dBFS)
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
    for (let r = 1; r <= 4; r++) {
      const gy = Math.round((h * r) / 5) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }
    for (let c = 1; c <= 6; c++) {
      const gx = Math.round((w * c) / 7) + 0.5;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }

    const keys = ['sub', 'bass', 'mud', 'box', 'presence', 'sibilance', 'air'];
    const raw = keys.map((k) => Math.max(0.06, Math.min(1, (tele.band_energy_7band[k].dbfs + 56) / 48)));
    const bars = 28;
    const bw = (w - 12) / bars;
    for (let i = 0; i < bars; i++) {
      const pos = (i / (bars - 1)) * (raw.length - 1);
      const lo = Math.floor(pos), hi = Math.min(raw.length - 1, lo + 1), f = pos - lo;
      const val = raw[lo] * (1 - f) + raw[hi] * f;
      const bh = Math.max(3, val * (h - 14));
      const x = 6 + i * bw;
      const grad = ctx.createLinearGradient(0, h - bh, 0, h);
      grad.addColorStop(0, val > 0.78 ? (web ? '#ffc487' : '#60a5fa') : (web ? '#ff7234' : '#3b82f6'));
      grad.addColorStop(1, (web ? 'rgba(255, 89, 24, 0.12)' : 'rgba(59, 130, 246, 0.14)'));
      ctx.fillStyle = grad;
      ctx.fillRect(x + 1, h - bh - 4, Math.max(2, bw - 3), bh);
      ctx.fillStyle = (web ? '#ffe2ae' : '#93c5fd');
      ctx.fillRect(x + 1, h - bh - 6, Math.max(2, bw - 3), 1.5);
    }
    ctx.restore();
  }

  function drawMiniSpectrum(m) {
    const canvas = $('rtMiniSpecCanvas');
    if (!canvas) return;
    const tele = m || ai.lastTelemetry;
    if (!tele) return;
    const w = canvas.clientWidth || 260, h = canvas.clientHeight || 56;
    if (w < 20 || h < 16) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#131519';
    ctx.fillRect(0, 0, w, h);

    const keys = ['sub', 'bass', 'mud', 'box', 'presence', 'sibilance', 'air'];
    const labels = ['60', '150', '300', '600', '2k', '6k', '14k'];
    const vals = keys.map((k) => Math.max(0.08, Math.min(1, (tele.band_energy_7band[k].dbfs + 56) / 48)));

    // Smooth continuous RTA studio curve
    ctx.beginPath();
    ctx.moveTo(0, h - 11);
    for (let i = 0; i < vals.length; i++) {
      const x = (i / (vals.length - 1)) * w;
      const y = h - 12 - vals[i] * (h - 18);
      if (i === 0) ctx.lineTo(x, y);
      else {
        const px = ((i - 1) / (vals.length - 1)) * w;
        const py = h - 12 - vals[i - 1] * (h - 18);
        ctx.bezierCurveTo((px + x) / 2, py, (px + x) / 2, y, x, y);
      }
    }
    ctx.lineTo(w, h - 11);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, (web ? 'rgba(255, 137, 60, 0.34)' : 'rgba(96, 165, 250, 0.34)'));
    grad.addColorStop(1, (web ? 'rgba(255, 104, 48, 0.03)' : 'rgba(59, 130, 246, 0.03)'));
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = (web ? '#ff985d' : '#6da3e8');
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = '#5c6472';
    ctx.font = '8px monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < labels.length; i++) {
      const x = 14 + (i / (labels.length - 1)) * (w - 28);
      ctx.fillText(labels[i], x, h - 2);
    }
  }

  function drawAllMeters() {
    engine.sampleMeters();
    let masterSum = 0;
    for (const t of engine.tracks) {
      const lvl = t.mute ? 0 : t.vuLevel;
      masterSum = Math.max(masterSum, lvl);
      const lvlL = lvl * (t.pan > 0 ? (1 - t.pan * 0.45) : 1);
      const lvlR = lvl * (t.pan < 0 ? (1 + t.pan * 0.45) : 1);
      const vuC = ui.vuCanvases.get(t.id);
      if (vuC && ui.bottomOpen && ui.activeBTab === 'mixer') {
        drawStereoLedMeter(vuC, lvlL, lvlR);
      }
      if (t.id === engine.selectedTrackId && ui.inspLedCanvas && ui.inspectorOpen) {
        drawStereoLedMeter(ui.inspLedCanvas, lvlL, lvlR);
      }
      if (t.id === engine.selectedTrackId && ui.bottomOpen && ui.activeBTab === 'plugins' && $('scGrReadout')) {
        const gr = typeof t.scGrDb === 'number' ? t.scGrDb : 0;
        $('scGrReadout').textContent = (gr <= -0.05 ? gr.toFixed(1) : '-0.0') + ' dB';
      }
      const miniC = ui.miniVuCanvases.get(t.id);
      if (miniC) {
        const ctx = miniC.getContext('2d');
        const w = miniC.width, h = miniC.height;
        ctx.fillStyle = '#141518';
        ctx.fillRect(0, 0, w, h);
        const fillW = Math.min(1, lvl) * w;
        ctx.fillStyle = lvl > 0.86 ? '#ef4444' : (lvl > 0.68 ? '#eab308' : '#22c55e');
        ctx.fillRect(0, 0, fillW, h);
      }
    }
    if (ui.bottomOpen && ui.activeBTab === 'mixer') {
      const grpIds = engine.getActiveGroupBusIds ? engine.getActiveGroupBusIds() : [];
      for (const gid of grpIds) {
        const gb = engine.groupBuses && engine.groupBuses[gid];
        let gSum = 0;
        if (gb && !gb.mute) {
          for (const tr of engine.tracks) if (tr.bus === gid && !tr.mute) gSum = Math.max(gSum, tr.vuLevel || 0);
        }
        drawStereoLedMeter(ui.vuCanvases.get('GRP:' + gid), gSum, gSum * 0.96);
      }
      drawStereoLedMeter(ui.vuCanvases.get('MIXBUS'), masterSum * 0.86, masterSum * 0.84);
      drawStereoLedMeter(ui.vuCanvases.get('AUX'), masterSum * 0.42, masterSum * 0.46);
      drawStereoLedMeter(ui.vuCanvases.get('MASTER'), masterSum, masterSum * 0.96);
      drawGoniometer();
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
    if (web && window.MS_WEB_STAGE) return;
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

  let wasPlayingFrame = false;
  let lastOledSec = '';
  let lastOledBar = '';
  function animationLoop() {
    ui.frameCount++;
    const step = ui.liteMode ? 3 : 1;
    if (ui.frameCount % step === 0) {
      const curT = window.MS_DAW_QA?.wave?.cursor() ?? engine.getCurrentTime();
      const sTxt = formatTime(curT);
      if (sTxt !== lastOledSec) { lastOledSec = sTxt; if ($('oledTime')) $('oledTime').textContent = sTxt; }
      const bTxt = formatBarBeat(curT, engine.bpm);
      if (bTxt !== lastOledBar) { lastOledBar = bTxt; if ($('oledBar')) $('oledBar').textContent = bTxt; }

      drawTimeline(curT);

      // Zero-Idle-CPU Metering: animate meters/goniometer at crisp 30fps ONLY during playback (plus 1 resting frame on stop)
      if (engine.playing) {
        wasPlayingFrame = true;
        if (ui.frameCount % 2 === 0) {
          drawAllMeters();
          drawPanningStage();
        }
      } else if (wasPlayingFrame || ui.frameCount <= 3) {
        wasPlayingFrame = false;
        drawAllMeters();
        drawPanningStage();
      }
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
      const inspW = ui.inspectorOpen && $('paneInspector') ? $('paneInspector').offsetWidth : 0;
      const w = Math.max(176, Math.min(260, e.clientX - inspW));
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
    if (web && window.MS_WEB_STAGE) return;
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

  const studioLanguageKey = 'masterstudio.lang';
  function syncStudioLanguage(){
    if (!web) return;
    try {
      const saved = localStorage.getItem(studioLanguageKey);
      if ((saved === 'ko' || saved === 'en') && saved !== ui.lang){
        ui.lang = saved;
        applyLanguage();
      }
    } catch (_) { /* storage may be disabled */ }
  }
  function applyLanguage() {
    document.body.dataset.lang = ui.lang;
    document.documentElement.lang = ui.lang;
    const dict = I18N[ui.lang];
    if (ui.mode === 'simple') renderSimpleDials();
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.dataset.i18n;
      if (dict[k]) el.textContent = dict[k];
    });
    drawerNav?.measure();
    $('btnLang').textContent = ui.lang === 'ko' ? 'EN' : 'KO';
    renderQuickActions();
    renderMasterProfiles();
    renderInstrumentGuides();
    refreshAllDiagnostics();
    renderTrackHeaders();updateGuideStrip();
    if(ui.mode==='console')window.MS_KX_CONSOLE?.render();
    if (handoff) showHandoff();
    window.MS_PRO_UI?.refreshVoices?.();
    if ($('bounceModal')?.classList.contains('open')) recovery?.projectSummary();
  }

  function revealChannel(){
    const rack=$('mixerRack'), channel=rack.querySelector('.ch-strip.selected')||rack.firstElementChild;
    if(!channel)return;
    const r=channel.getBoundingClientRect(),v=rack.getBoundingClientRect();
    const next=channel.nextElementSibling;
    const right=next?.classList.contains('web-sends')?next.getBoundingClientRect().right:r.right;
    if(r.left<v.left)rack.scrollLeft+=r.left-v.left;
    else if(right>v.right)rack.scrollLeft+=Math.min(right-v.right,r.left-v.left);
  }
  function toggleInspector(force) {
    ui.inspectorOpen = force !== undefined ? force : !ui.inspectorOpen;
    $('paneInspector')?.classList.toggle('collapsed', !ui.inspectorOpen);
    $('btnToggleInspector')?.classList.toggle('active', ui.inspectorOpen);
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
    if (web && !['guide','simple','pro'].includes(m)) m='pro';
    const prev = ui.mode;
    ui.mode = m;
    document.body.dataset.mode = m;
    document.querySelectorAll('[data-set-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.setMode === m);
      if (web && b.closest('.mode-seg')) {
        b.setAttribute('role','tab');
        b.setAttribute('aria-selected',String(b.dataset.setMode===m));
      }
    });
    if (m === 'console') {
      if (window.MS_KX_CONSOLE) window.MS_KX_CONSOLE.activate();
    } else {
      if (window.MS_KX_CONSOLE) window.MS_KX_CONSOLE.deactivate();
      if (prev === 'console') {
        renderTrackHeaders();
        renderMixer();
        renderInspector();
      }
    }
    if (web && prev === 'simple' && m !== prev) { renderMixer(); renderInspector(); }
    if (m === 'simple') renderSimpleDials();
    updateGuideStrip();
  }

  function downloadBlob(blob, filename) {
    if (window.KRONIX_PRO) return window.KRONIX_PRO.writeWav(blob, filename);
    if (window.KRONIX_DESKTOP && typeof window.KRONIX_DESKTOP.saveBlob === 'function') {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const b64 = res.includes(',') ? res.split(',')[1] : res;
        window.KRONIX_DESKTOP.saveBlob(filename, b64);
      };
      reader.readAsDataURL(blob);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  let bouncing=false;
  let handoff=null;

  function showHandoff() {
    const en = ui.lang === 'en';
    const button = $('btnGoMastering');
    if (button) button.textContent = en ? 'Sending…' : '전송 중…';
    const destination = handoff.target === 'quick'
      ? (en ? 'Quick Master' : '퀵 마스터')
      : (en ? 'Pro Mastering' : '프로 마스터링');
    const msg = handoff.opening
      ? (en ? 'Opening ' + destination + '…' : destination + ' 화면을 열고 있어요.')
      : (en ? 'Preparing your mix for ' + destination + '…' : destination + '에 보낼 믹스를 만들고 있어요.');
    displayNotice($('toast'), msg, 0);
  }

  function setHandoffBusy(busy) {
    bouncing = busy;
    for (const id of ['btnGoMastering', 'btnSendProMaster', 'btnSendQuickMaster']) {
      const button = $(id);
      if (button) button.disabled = busy;
    }
    $('btnGoMastering')?.setAttribute('aria-busy', String(busy));
    const notice = $('toast');
    if (busy) {
      // Make the existing notice fully visible before synchronous mix work starts.
      if (notice) notice.style.transition = 'none';
      showHandoff();
    } else {
      handoff = null;
      const button = $('btnGoMastering');
      if (button) button.textContent = I18N[ui.lang].send_master;
      if (notice) {
        notice.classList.remove('show');
        notice.style.removeProperty('transition');
      }
    }
  }

  function paintHandoff() {
    if (document.hidden) return Promise.resolve();
    return new Promise(resolve => {
      const fallback = setTimeout(resolve, 120);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        clearTimeout(fallback);
        resolve();
      }));
    });
  }

  function directMixFilename(ext) {
    const raw = (engine.tracks[0]?.name || 'MASTER_STUDIO_DAW_Mix').replace(/\.[^.]+$/, '');
    const clean = raw.replace(/[^\w가-힣-]+/g, '_').replace(/^_+|_+$/g, '') || 'MASTER_STUDIO_DAW_Mix';
    return `${clean}_Mix.${ext}`;
  }

  async function bounceFile(trackId,bus,name,bits=24,tailFrames=engine.includeBounceTail?engine.bounceTailFrames():0,opts={}) {
    if (bouncing || !engine.tracks.length) {
      showToast(ui.lang==='en' ? (bouncing?'Render already in progress.':'Add a track first.') : (bouncing?'이미 출력하고 있어요.':'먼저 트랙을 추가해 주세요.'));
      return false;
    }
    const isMp3 = bits === 'mp3' || opts?.format === 'mp3';
    const outName = isMp3 ? name.replace(/\.wav$/i, '.mp3') : name;
    bouncing=true;
    try {
      showToast(isMp3
        ? (ui.lang==='en' ? 'Rendering MP3 (320kbps)...' : 'MP3(320kbps)로 내보내고 있어요.')
        : (ui.lang==='en' ? 'Rendering WAV mix...' : '믹스를 렌더링하고 있어요.'));
      const { blob, metrics } = engine.exportWavWithMetrics
        ? await engine.exportWavWithMetrics(trackId, bus, bits, tailFrames, opts)
        : { blob: await engine.exportWavBlob(trackId, bus, bits, tailFrames, opts), metrics: null };
      if (metrics && $('bouncePreviewMetrics')) {
        const fmt = metrics.format === 'mp3'
          ? `MP3 ${metrics.kbps || 320}kbps`
          : (metrics.bits === 32 ? '32-bit Float' : `${metrics.bits}-bit PCM${metrics.dither ? ' (TPDF)' : ''}`);
        const mb = (metrics.bytes / (1024 * 1024)).toFixed(2);
        const lufsTag = metrics.targetLufs != null ? ` · 타깃 ${metrics.targetLufs} LUFS` : '';
        $('bouncePreviewMetrics').textContent = `출력 실측: ${metrics.integratedLufs.toFixed(1)} LUFS · TP ${metrics.truePeakDbtp.toFixed(2)} dBTP · 클립 ${metrics.clipCount} · ${fmt} · ${mb} MB${lufsTag}`;
      }
      const saved=await downloadBlob(blob,outName.replace(/[\\/:*?"<>|]/g,'_'));
      if (saved===false) {showToast('저장을 취소했어요.');return false;}
      const mInfo = metrics ? ` (${metrics.integratedLufs.toFixed(1)} LUFS · ${metrics.truePeakDbtp.toFixed(2)} dBTP)` : '';
      const kind = isMp3 ? 'MP3' : 'WAV';
      showToast((ui.lang==='en' ? (window.KRONIX_PRO?`${kind} saved.`:`${kind} download requested.`) : (window.KRONIX_PRO?`${kind} 파일을 저장했어요.`:`${kind} 다운로드를 요청했어요.`)) + mInfo);
      return true;
    } catch (err) { showToast('출력하지 못했어요. '+err.message);return false; }
    finally { bouncing=false; }
  }

  // Keep the real drawer buttons in one native scroll strip. Only complete
  // groups snap to the frame, even after a language or viewport change.
  function bindWebDrawer() {
    const strip = document.querySelector('#paneBottom .tab-list');
    const tabs = Array.from(strip.querySelectorAll('[data-btab]'));
    const header = $('btnStudioNav').parentElement;
    const frame = document.createElement('div');
    frame.className = 'drawer-nav';
    const previous = document.createElement('button');
    const next = document.createElement('button');
    previous.type = next.type = 'button';
    previous.className = 'drawer-prev';
    next.className = 'drawer-next';
    const rail = document.createElement('span');
    rail.className = 'drawer-rail';
    rail.setAttribute('aria-hidden', 'true');
    const thumb = rail.appendChild(document.createElement('i'));
    strip.before(frame);
    frame.append(previous, strip, next, rail);
    let stops = [];

    function position() {
      const w = strip.clientWidth;
      if (!stops.length || !w) return;
      const left = Math.max(0, Math.min(strip.scrollLeft, strip.scrollWidth - w));
      previous.disabled = left < 1;
      next.disabled = left + w >= strip.scrollWidth - 1;
      thumb.style.transform = 'translateX(' + (100 * left / w) + '%)';
    }

    function measure() {
      const en = ui.lang === 'en';
      previous.setAttribute('aria-label', en ? 'Previous tools' : '이전 도구 탭');
      next.setAttribute('aria-label', en ? 'Next tools' : '다음 도구 탭');
      header.classList.remove('short-brand');
      if (header.clientWidth && header.scrollWidth > header.clientWidth) header.classList.add('short-brand');
      const anchor = strip.querySelector('.active');
      frame.classList.remove('paged');
      stops = [];
      for (const t of tabs) {
        t.style.removeProperty('--tab-width');
        t.classList.remove('page-start');
      }
      if (!frame.clientWidth || strip.scrollWidth <= strip.clientWidth) return;
      const widths = tabs.map(t => Math.ceil(parseFloat(getComputedStyle(t).width)) + 1);
      frame.classList.add('paged');
      const w = strip.clientWidth;
      if (!w) return;

      // Minimize unused space per group so the last page isn't just one short label.
      const costs = [0], start = [];
      for (let end = 1; end <= tabs.length; end++) {
        let used = 0;
        costs[end] = Infinity;
        for (let j = end - 1; j >= 0; j--) {
          used += widths[j];
          if (used > w && j < end - 1) break;
          const cost = costs[j] + w*w + (w-used)**2;
          if (cost < costs[end]) {
            costs[end] = cost;
            start[end] = j;
          }
        }
      }
      for (let end = tabs.length; end > 0; end = start[end]) {
        const first = start[end];
        stops.unshift(first);
        tabs[first].classList.add('page-start');
        let free = w - widths.slice(first, end).reduce((a,b) => a+b, 0);
        for (let j = first; j < end; j++) {
          const extra = Math.floor(free / (end-j));
          tabs[j].style.setProperty('--tab-width', (widths[j]+extra)+'px');
          free -= extra;
        }
      }
      thumb.style.width = 100 / stops.length + '%';
      reveal(anchor);
      position();
    }

    function reveal(tab) {
      const index = tabs.indexOf(tab);
      if (index < 0 || !stops.length) return false;
      strip.scrollLeft = (stops.filter(first => first <= index).length - 1) * strip.clientWidth;
      return true;
    }
    function move(delta) {
      const w = strip.clientWidth;
      if (!w) return;
      const page = Math.round(strip.scrollLeft / w) + delta;
      strip.scrollTo({left: page * w, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
    previous.onclick = () => move(-1);
    next.onclick = () => move(1);
    strip.addEventListener('scroll', position, {passive:true});
    strip.addEventListener('focusin', e => reveal(e.target));
    const resize = new ResizeObserver(measure);
    resize.observe(frame);
    resize.observe(header);
    document.fonts.ready.then(measure);
    return {measure, reveal};
  }

  function bindControls() {
    // Mode Switching (Zero Data Loss) + F3 Console Toggle
    document.querySelectorAll('[data-set-mode]').forEach((b) => {
      b.addEventListener('click', () => setMode(b.dataset.setMode));
    });
    window.addEventListener('keydown', (e) => {
      if (!web && e.key === 'F3' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setMode(ui.mode === 'console' ? 'pro' : 'console');
      }
    });

    // Transport (SVG Icon Preservation)
    $('btnPlay').onclick = () => {
      if (window.MS_RECORDER && window.MS_RECORDER.isRecording()) {
        window.MS_RECORDER.stop();
        return;
      }
      if (!engine.tracks.length) {
        showToast('먼저 음원 파일을 끌어다 놓거나 [+ 음원]을 눌러 주세요.');
        return;
      }
      if (engine.playing) { engine.pause(); $('btnPlay').innerHTML = PLAY_SVG; $('btnPlay').classList.remove('playing'); }
      else { engine.play(); $('btnPlay').innerHTML = PAUSE_SVG; $('btnPlay').classList.add('playing'); }
    };
    $('btnStop').onclick = () => {
      engine.stop(); $('btnPlay').innerHTML = PLAY_SVG; $('btnPlay').classList.remove('playing');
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
      if (engine.undo()) { buildWaveCache(); renderInspector(); renderTrackHeaders(); renderMixer(); renderInserts(); refreshAllDiagnostics(); showToast('실행 취소됨'); }
    };
    $('btnRedo').onclick = () => {
      if (engine.redo()) { buildWaveCache(); renderInspector(); renderTrackHeaders(); renderMixer(); renderInserts(); refreshAllDiagnostics(); showToast('다시 실행됨'); }
    };
    $('btnSnap').onclick = () => {
      engine.saveSnapshot(); showToast(`스냅샷 저장 완료 (총 ${engine.snapshots.length}개)`);
    };
    $('btnReport').onclick = openReportModal;
    if ($('btnFullSafetyAudit')) $('btnFullSafetyAudit').onclick = () => executeFullSongSafetyAudit(false);
    if ($('btnBounceSafetyCheck')) $('btnBounceSafetyCheck').onclick = () => executeFullSongSafetyAudit(true);
    $('btnCloseReport').onclick = () => $('reportModal').classList.remove('open');
    if ($('btnOpenDesktopDl')) {
      $('btnOpenDesktopDl').onclick = () => {
        $('studioNavPopover')?.classList.remove('open');
        if (window.MS_LICENSE && typeof window.MS_LICENSE.openDownloadGate === 'function') {
          window.MS_LICENSE.openDownloadGate('redeem');
        } else {
          $('desktopDlModal')?.classList.add('open');
        }
      };
    }
    if ($('btnCloseDesktopDl')) $('btnCloseDesktopDl').onclick = () => $('desktopDlModal')?.classList.remove('open');
    if ($('btnCancelDesktopDl')) $('btnCancelDesktopDl').onclick = () => $('desktopDlModal')?.classList.remove('open');

    // Audio Load & Drag-and-Drop Import
    async function importUserFiles(files) {
      if (!files || !files.length || ui.importing) return;
      if(web&&Array.from(files).some(f=>/\.kronix$/i.test(f.name))){
        if(files.length!==1)return showToast(ui.lang==='en'?'Open one project at a time.':'프로젝트는 한 개씩 열어 주세요.');
        return recovery?.project(files[0]);
      }
      ui.importing=true;
      try {
        if (typeof ai.resetDismissed === 'function') ai.resetDismissed();
        ai.lastSafetyAudit = null;
        ai.lastSafetyParamSig = '';
        await engine.loadAudioFiles(files, (idx, tot, name) => {
          showToast(`오디오 디코딩 중 (${idx}/${tot}) · ${name.slice(0, 20)}`);
        });
        harmonizeTrackColors();
        if(recovery)void recovery.save();
        await prepareWaveCache();
        const tw = $('timelineWrap')?.clientWidth || 900;
        if (engine.duration > 0) {
          const targetSpan = Math.min(engine.duration, 75);
          ui.pxPerSec = Math.max(12, Math.min(180, (tw * 0.94) / Math.max(4, targetSpan)));
          ui.scrollSec = 0;
          if ($('rngTlZoom')) $('rngTlZoom').value = String(Math.min(320, Math.max(24, Math.round(ui.pxPerSec))));
          if ($('zoomReadout')) $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
        }
        renderTrackHeaders(); renderMixer(); renderInserts();
        drawAllMeters();
        refreshAllDiagnostics();
        showToast(`${files.length}개 오디오 트랙 로드 완료!`);
      } catch (err) {
        showToast('오디오 파일을 디코딩하지 못했어요. WAV/MP3/FLAC/M4A 파일인지 확인해 주세요.');
      } finally { ui.importing=false; }
    }
    $('btnLoadAudio').onclick = () => $('audioFileInput').click();
    if ($('btnEmptyLoadAudio')) $('btnEmptyLoadAudio').onclick = () => $('audioFileInput').click();
    if ($('btnEmptyOpenSynth')) $('btnEmptyOpenSynth').onclick = () => {
      toggleBottom(true);
      document.querySelector('[data-btab="synth"]')?.click();
    };

    // Add Empty Audio Track (+ 트랙) & New Song / Clear Session (새 작업)
    function addEmptyTrackAction() {
      if (ui.importing || bouncing) return;
      const t = engine.addEmptyTrack();
      harmonizeTrackColors();
      buildWaveCache();
      renderTrackHeaders(); renderInspector(); renderMixer(); renderInserts();
      window.MS_PRO_UI?.onTrackSelected?.();
      refreshAllDiagnostics();
      showToast(ui.lang === 'en' ? `Added track "${t.name}".` : `새 빈 트랙 "${t.name}"을 추가했어요.`);
    }
    if ($('btnAddEmptyTrack')) $('btnAddEmptyTrack').onclick = addEmptyTrackAction;

    async function resetWorkspaceForNewSong(opts = {}) {
      if (ui.importing || bouncing) {
        showToast(ui.lang === 'en' ? 'Please wait until the current task finishes.' : '현재 작업이 끝난 뒤 다시 시도해 주세요.');
        return false;
      }
      if (window.MS_RECORDER && window.MS_RECORDER.isRecording()) window.MS_RECORDER.stop();
      $('newSessionModal')?.classList.remove('open');
      $('btnPlay').innerHTML = PLAY_SVG;
      $('btnPlay').classList.remove('playing');
      engine.initEmptyProject();
      if (typeof ai.resetDismissed === 'function') ai.resetDismissed();
      ai.lastSafetyAudit = null;
      ai.lastSafetyParamSig = '';
      ai.lastTelemetry = null;
      Object.assign(ui.simpleDials, { vocal: 0, backing: 0, bright: 0, space: 16, magic: 0 });
      ui.scrollSec = 0;
      ui.pxPerSec = 96;
      ui.selectedProfileId = null;
      if ($('rngTlZoom')) $('rngTlZoom').value = '96';
      if ($('zoomReadout')) $('zoomReadout').textContent = Math.round((96 / 64) * 100) + '%';
      if ($('oledBpm')) $('oledBpm').textContent = '120 BPM';
      if ($('oledBar')) $('oledBar').textContent = '001.1.00';
      if ($('oledTime')) $('oledTime').textContent = '00:00.00';
      if ($('v2TraceLog')) $('v2TraceLog').innerHTML = '';
      if ($('sectionPills')) $('sectionPills').innerHTML = '';
      if ($('aiChatLog')) $('aiChatLog').innerHTML = '';
      if ($('btnRevertV2Mix')) $('btnRevertV2Mix').disabled = true;
      if (recovery && typeof recovery.clear === 'function') await recovery.clear();
      buildWaveCache(true);
      renderTrackHeaders(); renderInspector(); renderMixer(); renderInserts();
      if (ui.mode === 'simple') renderSimpleDials();
      renderFullSafetyStrip(null);
      refreshAllDiagnostics(true);
      drawAllMeters();
      showToast(ui.lang === 'en' ? 'Started a clean new session.' : '새 곡 작업을 시작할 수 있도록 작업실을 비웠어요.');
      if (opts.openFilePicker) $('audioFileInput')?.click();
      return true;
    }

    function openNewSessionDialog() {
      if (ui.importing || bouncing) return;
      if (!engine.tracks.length) {
        showToast(ui.lang === 'en' ? 'Workspace is already empty — pick audio files to begin.' : '이미 빈 작업실이에요. 새 곡 음원을 바로 불러올 수 있어요.');
        $('audioFileInput')?.click();
        return;
      }
      const n = engine.tracks.length;
      if ($('newSessionSummary')) {
        $('newSessionSummary').textContent = ui.lang === 'en'
          ? `Clear all ${n} track${n === 1 ? '' : 's'} and mix settings to start a new song?`
          : `현재 열려 있는 ${n}개 트랙과 믹싱 설정을 모두 비우고 새 곡 작업을 시작할까요?`;
      }
      $('newSessionModal')?.classList.add('open');
    }
    if ($('btnNewSession')) $('btnNewSession').onclick = openNewSessionDialog;
    if ($('btnSimpleNewSession')) $('btnSimpleNewSession').onclick = openNewSessionDialog;
    if ($('btnCloseNewSession')) $('btnCloseNewSession').onclick = () => $('newSessionModal')?.classList.remove('open');
    if ($('btnCancelNewSession')) $('btnCancelNewSession').onclick = () => $('newSessionModal')?.classList.remove('open');
    if ($('btnNewSessionEmpty')) $('btnNewSessionEmpty').onclick = () => { void resetWorkspaceForNewSong({ openFilePicker: false }); };
    if ($('btnNewSessionLoad')) $('btnNewSessionLoad').onclick = () => { void resetWorkspaceForNewSong({ openFilePicker: true }); };
    $('audioFileInput').onchange = async (e) => {
      await importUserFiles(e.target.files);
      e.target.value = '';
    };
    for (const tlWrap of [$('simpleView'),$('timelineWrap')]) {
      if (!tlWrap)continue;
      ['dragenter', 'dragover'].forEach((ev) => tlWrap.addEventListener(ev, (e) => {
        e.preventDefault(); tlWrap.classList.add('drag-over');
      }));
      ['dragleave', 'drop'].forEach((ev) => tlWrap.addEventListener(ev, (e) => {
        e.preventDefault(); tlWrap.classList.remove('drag-over');
      }));
      tlWrap.addEventListener('drop', (e) => {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          importUserFiles(e.dataTransfer.files);
        }
      });
    }
    if ($('btnLoadAiDemo')) {
      $('btnLoadAiDemo').onclick = () => {
        engine.initDemoProject('ai_rescue');
        harmonizeTrackColors();
        buildWaveCache(); renderTrackHeaders(); renderMixer(); renderInserts(); refreshAllDiagnostics();
        showToast('AI 생성 음원 구원 데모 로드 완료');
      };
    }

    // 1-Click DAW -> MASTER STUDIO Mastering Handoff (IndexedDB zero-download transfer)
    function putMasteringHandoff(name, blob) {
      return new Promise((resolve, reject) => {
        try {
          const req = indexedDB.open('masterroom', 1);
          let blocked = false;
          req.onblocked = () => {
            blocked = true;
            reject(Error('Storage blocked'));
          };
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
          };
          req.onsuccess = () => {
            const db = req.result;
            try {
              if (blocked) return;
              const tx = db.transaction('kv', 'readwrite');
              tx.oncomplete = () => resolve(true);
              tx.onabort = () => reject(tx.error);
              tx.objectStore('kv').put({ name, blob, at: Date.now() }, 'daw_handoff');
            } catch (err) { reject(err); }
            finally { db.close(); }
          };
          req.onerror = () => reject(req.error);
        } catch (e) { reject(e); }
      });
    }
    window.addEventListener('pageshow', e => {
      if (e.persisted && handoff?.opening) setHandoffBusy(false);
    });
    function handoffFailed() {
      setHandoffBusy(false);
      displayNotice($('toast'), ui.lang === 'en'
        ? 'Transfer failed. Your session is still open. Please try again.'
        : '전송하지 못했어요. 현재 작업은 열려 있어요. 다시 시도해 주세요.', 6000);
    }
    window.navigation?.addEventListener('navigateerror', () => {
      if (handoff?.opening) handoffFailed();
    });
    async function sendMixToMastering(targetHash) {
      if (handoff) return;
      $('masterHandoffPopover')?.classList.remove('open');
      $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
      if (bouncing) {
        displayNotice($('toast'), ui.lang==='en'?'Render already in progress.':'이미 출력하고 있어요.', 2200);
        return;
      }
      if (!engine.tracks.length) {
        location.href = '../?from=daw#' + targetHash;
        return;
      }
      if (window.KRONIX_PRO) {
        await bounceFile(null,null,'MASTER_STUDIO_DAW_Mix.wav',24);
        return;
      }
      handoff = { target: targetHash, opening: false };
      setHandoffBusy(true);
      try {
        await paintHandoff();
        if(recovery&&!await recovery.save())throw Error('Recovery unavailable');
        const blob = await engine.exportWavBlob(null);
        if(recovery&&!await recovery.save(true))throw Error('Recovery unavailable');
        const baseName = (engine.tracks[0]?.name || 'MASTER_STUDIO_DAW_Mix').replace(/[^\w가-힣-]+/g, '_');
        await putMasteringHandoff(baseName + '_DAW_Mix.wav', blob);
        handoff.opening = true;
        showHandoff();
        // Keep the lock until the new document takes over, including slow navigation.
        location.href = '../?from=daw#' + targetHash;
      } catch (err) {
        handoffFailed();
      }
    }
    function closeDirectDownloadPopover() {
      $('directDownloadPopover')?.classList.remove('open');
      $('btnDirectDownload')?.setAttribute('aria-expanded', 'false');
    }
    async function directDownloadMix(format) {
      closeDirectDownloadPopover();
      $('masterHandoffPopover')?.classList.remove('open');
      $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
      if (format === 'mp3') {
        return bounceFile(null, null, directMixFilename('mp3'), 'mp3', undefined, { format: 'mp3', kbps: 320 });
      }
      return bounceFile(null, null, directMixFilename('wav'), 24);
    }
    if ($('btnDirectDownload') && $('directDownloadPopover')) {
      $('btnDirectDownload').onclick = (e) => {
        e.stopPropagation();
        $('studioNavPopover')?.classList.remove('open');
        $('studioPrefsPopover')?.classList.remove('open');
        $('masterHandoffPopover')?.classList.remove('open');
        $('btnStudioNav')?.setAttribute('aria-expanded', 'false');
        $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
        const open = $('directDownloadPopover').classList.toggle('open');
        $('btnDirectDownload').setAttribute('aria-expanded', String(open));
      };
      $('directDownloadPopover').onclick = (e) => e.stopPropagation();
    }
    if ($('btnDirectWav24')) $('btnDirectWav24').onclick = () => directDownloadMix('wav');
    if ($('btnDirectMp3')) $('btnDirectMp3').onclick = () => directDownloadMix('mp3');
    if ($('btnDirectOpenBounce')) $('btnDirectOpenBounce').onclick = () => {
      closeDirectDownloadPopover();
      $('btnOpenBounce')?.click();
    };
    if ($('btnHandoffDirectWav')) $('btnHandoffDirectWav').onclick = () => directDownloadMix('wav');
    if ($('btnHandoffDirectMp3')) $('btnHandoffDirectMp3').onclick = () => directDownloadMix('mp3');

    if ($('btnGoMastering') && $('masterHandoffPopover')) {
      $('btnGoMastering').onclick = (e) => {
        e.stopPropagation();
        $('studioNavPopover')?.classList.remove('open');
        $('studioPrefsPopover')?.classList.remove('open');
        closeDirectDownloadPopover();
        const open = $('masterHandoffPopover').classList.toggle('open');
        $('btnGoMastering').setAttribute('aria-expanded', String(open));
      };
      $('masterHandoffPopover').onclick = (e) => e.stopPropagation();
    }
    // Expose sendMixToMastering for daw-shortcuts.js
    window.MS_DAW_SEND_MASTER = sendMixToMastering;
    if ($('btnSendProMaster')) $('btnSendProMaster').onclick = () => sendMixToMastering('master');
    if ($('btnSendQuickMaster')) $('btnSendQuickMaster').onclick = () => sendMixToMastering('quick');

    // Scale, Lite Mode, Language, Docking Toggles
    $('selScale').onchange = (e) => { ui.scale = e.target.value; document.body.dataset.scale = ui.scale; };
    $('btnLiteMode').onclick = () => {
      ui.liteMode = !ui.liteMode;
      document.body.classList.toggle('lite-mode', ui.liteMode);
      $('btnLiteMode').classList.toggle('active', ui.liteMode);
      showToast(ui.liteMode ? '가벼운 화면 활성화 (저사양 20fps 절전)' : '표준 60fps 모드 복귀');
    };
    $('btnLang').onclick = () => { ui.lang = ui.lang === 'ko' ? 'en' : 'ko'; applyLanguage();
      if (web) try { localStorage.setItem(studioLanguageKey,ui.lang); } catch (_) {}
    };
    if ($('btnToggleInspector')) $('btnToggleInspector').onclick = () => toggleInspector();
    if ($('btnCollapseInspector')) $('btnCollapseInspector').onclick = () => toggleInspector(false);
    $('btnToggleBottom').onclick = () => toggleBottom();
    $('btnCollapseBottom').onclick = () => toggleBottom(false);
    $('btnToggleRight').onclick = () => toggleRight();
    $('btnCollapseRight').onclick = () => toggleRight(false);

    // Studio Page Switcher Menu & Preferences Popover
    if ($('btnStudioNav') && $('studioNavPopover')) {
      $('btnStudioNav').onclick = (e) => {
        e.stopPropagation();
        $('studioPrefsPopover')?.classList.remove('open');
        $('masterHandoffPopover')?.classList.remove('open');
        closeDirectDownloadPopover();
        $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
        const open = $('studioNavPopover').classList.toggle('open');
        $('btnStudioNav').setAttribute('aria-expanded', String(open));
      };
      $('studioNavPopover').onclick = (e) => e.stopPropagation();
    }
    if ($('btnStudioPrefs') && $('studioPrefsPopover')) {
      $('btnStudioPrefs').onclick = (e) => {
        e.stopPropagation();
        $('studioNavPopover')?.classList.remove('open');
        $('masterHandoffPopover')?.classList.remove('open');
        closeDirectDownloadPopover();
        $('btnStudioNav')?.setAttribute('aria-expanded', 'false');
        $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
        $('studioPrefsPopover').classList.toggle('open');
      };
      $('studioPrefsPopover').onclick = (e) => e.stopPropagation();
    }
    window.addEventListener('click', () => {
      $('studioPrefsPopover')?.classList.remove('open');
      $('studioNavPopover')?.classList.remove('open');
      $('masterHandoffPopover')?.classList.remove('open');
      closeDirectDownloadPopover();
      $('btnStudioNav')?.setAttribute('aria-expanded', 'false');
      $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        $('studioPrefsPopover')?.classList.remove('open');
        $('studioNavPopover')?.classList.remove('open');
        $('masterHandoffPopover')?.classList.remove('open');
        closeDirectDownloadPopover();
        $('btnStudioNav')?.setAttribute('aria-expanded', 'false');
        $('btnGoMastering')?.setAttribute('aria-expanded', 'false');
      }
    });
    if ($('btnTrkHPlus')) $('btnTrkHPlus').onclick = () => { ui.manualTrackHeight = true; ui.trackHeight = Math.min(168, ui.trackHeight + 10); renderTrackHeaders(); };
    if ($('btnTrkHMinus')) $('btnTrkHMinus').onclick = () => { ui.manualTrackHeight = true; ui.trackHeight = Math.max(58, ui.trackHeight - 10); renderTrackHeaders(); };

    // Responsive QHD / 4K Auto-Fit on Viewport Resize (Exact 0.0px Lock Across All Resolutions!)
    function syncViewportProportions() {
      if (!ui.manualTrackHeight) {
        const nextH = window.innerWidth >= 3200 ? 160 : (window.innerWidth >= 2200 ? 132 : 116);
        if (ui.trackHeight !== nextH) {
          ui.trackHeight = nextH;
          renderTrackHeaders();
        }
      }
      const tw = $('timelineWrap')?.clientWidth || 0;
      if (tw > 300 && engine.duration > 0) {
        const ideal = Math.max(96, Math.min(260, Math.floor((tw * 0.90) / engine.duration)));
        if (Math.abs(ui.pxPerSec - ideal) > 18 && ui.pxPerSec <= 260) {
          ui.pxPerSec = ideal;
          if ($('rngTlZoom')) $('rngTlZoom').value = String(Math.min(320, Math.round(ui.pxPerSec)));
          if ($('zoomReadout')) $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
        }
      }
      drawMiniSpectrum();
      drawConsoleRta();
    }
    window.addEventListener('resize', syncViewportProportions);
    setTimeout(syncViewportProportions, 40);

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
    if ($('rngTlZoom')) {
      $('rngTlZoom').oninput = (e) => {
        ui.pxPerSec = parseFloat(e.target.value) || 64;
        if ($('zoomReadout')) $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
      };
    }
    $('btnZoomOut').onclick = () => {
      ui.pxPerSec = Math.max(24, ui.pxPerSec * 0.8);
      if ($('rngTlZoom')) $('rngTlZoom').value = String(Math.round(ui.pxPerSec));
      $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
    };

    // Bottom Drawer Tabs
    document.querySelectorAll('[data-btab]').forEach((b) => {
      b.onclick = () => {
        ui.activeBTab = b.dataset.btab;
        document.querySelectorAll('[data-btab]').forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.drawer-panel').forEach((p) => p.classList.toggle('active', p.id === 'btab-' + ui.activeBTab));
        if (web) {
          const strip=b.closest('.tab-list');
          if (!drawerNav.reveal(b) && strip && strip.scrollWidth>strip.clientWidth) {
            const r=b.getBoundingClientRect(), outer=strip.getBoundingClientRect();
            strip.scrollLeft+=(r.left+r.right-outer.left-outer.right)*.5*strip.clientWidth/outer.width;
          }
          if(ui.activeBTab==='mixer')requestAnimationFrame(drawGoniometer);
        }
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

    if ($('btnAutoGroupBus')) {
      $('btnAutoGroupBus').onclick = () => {
        if (!engine.tracks.length) return showToast('먼저 트랙을 추가해 주세요.');
        engine.autoRouteGroupBuses();
        renderTrackHeaders(); renderInspector(); renderMixer();
        showToast('역할별 멀티 그룹 버스(Drums/Bass/Vocal/Inst) 라우팅을 완료했어요.');
      };
    }

    // Audio Doctor Fix All
    $('btnRunDoctor').onclick = () => { renderDoctor(); showToast('오디오 닥터 재진단 완료'); };
    $('btnDoctorFixAll').onclick = async () => {
      if (!engine.tracks.length) { showToast('먼저 음원을 추가해 주세요.'); return; }
      const prog = window.MS_DAW_QA && window.MS_DAW_QA.aiProgress;
      const { issues } = ai.runAudioDoctor();
      const fixable = issues.filter((x) => x.status !== 'ok');
      if (!fixable.length) { showToast('모든 항목이 이미 정상 상태예요!'); return; }
      if (prog) prog.start('오디오 닥터 일괄 복원', `0/${fixable.length}`, '결함 항목 순차 복원 중...');
      for (let i = 0; i < fixable.length; i++) {
        const iss = fixable[i];
        if (prog) {
          prog.update(Math.round(((i + 1) / (fixable.length + 1)) * 90), `복원 중: ${iss.label_ko}`, `${i + 1}/${fixable.length}`, iss.fixPlugin);
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 16)));
        }
        ai.applyAndVerify('master', iss.fixPlugin, iss.fixPatch, iss.id);
      }
      if (engine.playing) engine.restartPlayback();
      renderInserts(); refreshAllDiagnostics(true);
      if (prog) prog.finish(`오디오 닥터 ${fixable.length}건 복원 완료`, '사후 재검증 통과', false);
      showToast(`오디오 닥터: ${fixable.length}건 자동 복원 및 사후 검증 완료!`);
    };

    // Auto Sidechain Ducking (PHASE 05: Real Audio-Driven Envelope Follower!)
    $('btnAutoSidechain').onclick = () => {
      const bass = engine.tracks.find((t) => t.role === 'bass') || engine.getTrack(engine.selectedTrackId);
      const trigger = engine.tracks.find((t) => t.id !== bass?.id && t.role === 'drums')
        || engine.tracks.find((t) => t.id !== bass?.id && t.role === 'vocal')
        || engine.tracks.find((t) => t.id !== bass?.id);
      if (bass && trigger) {
        engine.setTrackSidechain(bass.id, {
          enabled: true, sourceTrackId: trigger.id, thresholdDb: -22, depthDb: 5.5, attackMs: 6, releaseMs: 130, hpfHz: 60,
        });
        renderTrackHeaders(); renderInserts(); renderMixer();
        if (window.MS_PRO_UI) window.MS_PRO_UI.onTrackSelected();
        refreshAllDiagnostics();
        showToast(`${trigger.name} → ${bass.name} 실시간 오디오 사이드체인 덕킹(-5.5 dB)을 활성화했어요.`);
      } else {
        showToast('사이드체인 덕킹을 적용하려면 2개 이상의 트랙이 필요해요.');
      }
    };

    // Reference Track Match & Custom Studio Reverb IR Loader
    $('btnLoadRef').onclick = () => $('refFileInput').click();
    if ($('irFileInput')) {
      $('irFileInput').onchange = async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          const nm = await engine.loadCustomIrFile(f);
          renderMixer();
          showToast(`커스텀 스튜디오 IR 로드 완료: ${nm}`);
        } catch (_) {
          showToast('WAV 임펄스 응답 파일을 읽지 못했어요.');
        } finally { e.target.value = ''; }
      };
    }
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
    engine.onTransportEnd=()=>{ $('btnPlay').innerHTML=PLAY_SVG; $('btnPlay').classList.remove('playing'); };
    $('btnExportMix').onclick = () => bounceFile(null,null,directMixFilename('wav'),24);
    if ($('btnExportMixMp3')) $('btnExportMixMp3').onclick = () => bounceFile(null,null,directMixFilename('mp3'),'mp3',undefined,{format:'mp3',kbps:320});
    $('btnSimpleExport').onclick = $('btnExportMix').onclick;
    if ($('btnSimpleExportMp3')) $('btnSimpleExportMp3').onclick = () => bounceFile(null,null,directMixFilename('mp3'),'mp3',undefined,{format:'mp3',kbps:320});
    $('btnExportStems').onclick = () => {
      const t=engine.getTrack(engine.selectedTrackId);
      if (t) return bounceFile(t.id,null,'STEM_'+t.name+'.wav');
    };
    $('btnSimpleLoad').onclick = () => $('btnLoadAudio').click();
    $('btnSimpleAutoSetup').onclick = () => {
      const { findings } = ai.diagnose();
      for (const f of findings.slice(0, 2)) ai.applyAndVerify('master', f.pluginName, f.patch, f.domainId);
      ui.simpleDials.magic = 55;
      applySimpleDialValue('magic', 55);
      renderSimpleDials(); renderInserts(); refreshAllDiagnostics();
      showToast('5단계 자동 세팅 및 LUFS 매칭 완료!');
    };
  }

  // Expose safe QA & Companion Module Hooks
  window.MS_DAW_QA = {
    engine,
    ai,
    ui,
    setMode,
    toggleInspector,
    toggleBottom,
    toggleRight,
    refreshAllDiagnostics,
    buildWaveCache, prepareWaveCache,
    renderTrackHeaders,
    renderInspector,
    renderMixer,
    renderInserts,
    updateGuideStrip,
    analyzeSingleTrack,
    sendMixToMastering: (h) => window.MS_DAW_SEND_MASTER && window.MS_DAW_SEND_MASTER(h),
    showToast,
    downloadBlob, bounceFile,
    addEmptyTrack: () => $('btnAddEmptyTrack')?.click(),
    openNewSession: () => $('btnNewSession')?.click(),
    createKnob, createVerticalFader,
    openReportModal,
    runFullSongSafetyAudit: executeFullSongSafetyAudit,
    renderFullSafetyStrip,
  };

  // Web-only recovery. One atomic transaction commits the edit list and its
  // immutable channel blobs. No project data is sent to the server.
  const incomingMetal=web && !!window.opener && /^#metal-[a-f0-9-]{36}$/.test(location.hash);
  function createWebRecovery() {
    const tabKey='ms.daw.recovery.tab.v1';
    const lifetime=7*24*3600*1000;
    const key=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const ids=new WeakMap();
    let db, session, revision=0, saved='', channelKeys=[], writing, timer, ready=false, warned=false;
    const tr=(ko,en)=>ui.lang==='en'?en:ko;
    const request=r=>new Promise((resolve,reject)=>{
      r.onsuccess=()=>resolve(r.result);
      r.onerror=()=>reject(r.error);
    });
    function remember(id){
      session=id;
      try{sessionStorage.setItem(tabKey,id)}catch{}
      // Each history entry keeps its own session when opening a mix separately.
      try{history.replaceState({...history.state,msDawRecovery:id},'')}catch{}
    }
    function warning(){
      if(!warned)showToast(tr('임시 저장을 마치지 못했어요. 탭을 열어 두고 저장 공간과 다른 탭을 확인해 주세요.',
        'Could not save recovery data. Keep this tab open and check storage or other tabs.'));
      warned=true;
    }
    // Give the imported document a new recovery session only after a successful install.
    let projectBusy=false, codecTask, viExtras={}, projectTitle='';
    const scoreEdits=()=>!!window.MS_PRO_UI?.hasScoreEdits?.();
    function projectVI(){
      return {...viExtras,...window.MS_PRO_UI.projectState()};
    }
    function webInstrument(vi){
      return !!window.MS_SYNTH.sharedPreset(vi)||!(vi.viSoundVersion>1)&&window.MS_SYNTH.INSTRUMENTS.some(i=>i.id===vi.viEngineId&&i.presets[vi.viPresetIdx]);
    }
    // A desktop preset may have the same slot name as a different web synth.
    // Never let the browser's preview fallback replace the rendered track.
    $('btnViRenderTrack')?.addEventListener('click',ev=>{
      const vi=projectVI();
      const original=!window.MS_SYNTH.sharedPreset(vi)&&engine.tracks.find(t=>t.synthMeta?.slotKey===vi.viEngineId+'_'+vi.viView);
      if(!webInstrument(vi)){
        ev.stopImmediatePropagation();
        showToast(tr('원래 음원을 보존했어요. 렌더링하려면 웹 악기를 선택해 주세요.',
          'Original audio retained. Choose a web instrument to render.'));
      }else if(original?.synthMeta?.presetId&&!window.MS_SYNTH.INSTRUMENTS.some(i=>i.id===vi.viEngineId&&
          i.presets.some(p=>p.id===original.synthMeta.presetId))&&
          !confirm(tr('PRO 악기의 원래 트랙을 새 렌더링으로 교체할까요?','Replace the original PRO track with a new render?'))){
        ev.stopImmediatePropagation();
      }
    },true);
    function loadVI(state){
      const vi=window.MS_PRO_UI;
      const known={...vi.projectState(),viSoundVersion:null,scoreKnobs:null,viGrid:null};
      viExtras=Object.fromEntries(Object.entries(state).filter(([k])=>!Object.hasOwn(known,k)));
      vi.loadProjectState(state);
    }
    function codec(){
      if(!codecTask)codecTask=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='src/ui/project-file.js?v=1.3';
        script.onload=()=>resolve(window.MS_WEB_PROJECT);
        script.onerror=()=>{codecTask=null;reject(Error('Project module'))};
        document.head.append(script);
      });
      return codecTask;
    }
    function installProject(next){
      const prev={params:engine.serializeParams(),media:engine.mediaState(),ir:engine._customIrPCM,
        loop:engine.loop,vi:projectVI(),dials:{...ui.simpleDials},mode:ui.mode,scroll:ui.scrollSec};
      function apply(s){
        engine._customIrPCM=s.ir;engine._reverbIr=null;engine._reverbIrKey='';
        engine.restoreParams(s.params,s.media);engine.loop=s.loop;
        ui.scrollSec=s.scroll||0;
        const values={backing:engine.mixBus.faderDb,vocal:engine.tracks.find(t=>t.role==='vocal')?.faderDb||0,
          bright:0,space:16,magic:0};
        for(const name of Object.keys(values))
          ui.simpleDials[name]=Number.isFinite(s.dials?.[name])?s.dials[name]:values[name];
        loadVI(s.vi);setMode(s.mode||'pro');redraw();
      }
      engine.stop();engine.onTransportEnd?.();
      try{apply(next)}catch(err){apply(prev);throw err}
      engine.history=[];engine.historyIdx=-1;engine.snapshots=[];engine.clipboardClip=null;
      engine.referenceMetrics=null;engine.referenceName=null;ui.stageBackup=null;
      Object.assign(ai,{lastTelemetry:null,lastDiagnostics:[],lastSafetyAudit:null,lastSafetyParamSig:'',lastReport:null,chatLog:[]});
      ai.resetDismissed?.();
      if(window.MS_AI_V2_UI)Object.assign(window.MS_AI_V2_UI.aiV2,{sections:[],lastPitchReport:null,lastIterativeTrace:null});
      remember(key());revision=0;channelKeys=[];saved='';
      engine.pushHistory('Open project');
    }
    async function project(file){
      if(projectBusy||!ready||engine.recording||ui.importing||bouncing||handoff||window.MS_AI_V2_UI?.aiProgress.isBusy()){
        showToast(tr('진행 중인 작업이 끝나면 다시 시도해 주세요.','Wait for the current operation to finish.'));return;
      }
      if(!file&&!engine.tracks.length){showToast(tr('먼저 트랙을 추가해 주세요.','Add a track first.'));return}
      projectBusy=true;
      const wasInert=document.body.inert;
      try{
        if(!file&&!await window.MS_LICENSE?.requirePro(tr('멀티트랙 프로젝트 저장','Multitrack project save'))){
          $('btnCloseBounce').click();return;
        }
        document.body.inert=true;
        const adapter=await codec();
        if(file){
          const next=await adapter.decode(file);
          if((engine.tracks.length||scoreEdits())&&!confirm(tr('현재 작업을 새 프로젝트로 교체할까요?','Replace the current session with this project?')))return;
          if((engine.tracks.length||revision||scoreEdits())&&!await save())return;
          installProject(next);
          projectTitle=file.name.replace(/\.kronix$/i,'');
          $('btnCloseBounce').click();
          const supported=webInstrument(next.vi);
          showToast(supported?tr('프로젝트를 열었어요.','Project opened.'):
            tr('웹에 없는 악기의 설정과 트랙 음원을 보존했어요.','Unavailable instrument settings and track audio were retained.'));
        }else{
          const blob=await adapter.encode(engine,projectVI(),ui.simpleDials);
          downloadBlob(blob,'MASTER STUDIO DAW.kronix');
          $('btnCloseBounce').click();
          showToast(tr('프로젝트 다운로드를 요청했어요.','Project download requested.'));
        }
      }catch{
        showToast(file?tr('프로젝트를 열지 못했어요. 형식과 파일 상태를 확인해 주세요.','Could not open the project. Check the file and format.'):
          tr('저장하지 못했어요. 프로젝트 길이와 이름, 저장 공간을 확인해 주세요.','Could not save the project. Check names, duration and storage.'));
      }finally{document.body.inert=wasInert;projectBusy=false}
    }
    // The project check is optional. Closing the dialog cancels an active scan.
    const summary=$('projectSummary'),status=$('projectStatus'),check=$('projectCheck');
    let scan;
    async function reviewResult(task,amount,button){
      if(task.signal.aborted||projectBusy||bouncing||button.disabled)return;
      button.disabled=true;
      try{
        const {openReview}=await import('./session-transfer.mjs?v=05');
        if(task.signal.aborted||!dialog.classList.contains('open')||projectBusy||bouncing)return;
        const action=await openReview({engine,ui,tr,amount,projectTitle,signal:task.signal});
        if(task.signal.aborted||!dialog.classList.contains('open'))return;
        if(action==='edit')$('btnCloseBounce').click();
        else if(action==='wav')$('btnRunBounce').click();
        else if(action==='save')await project();
      }catch{
        showToast(tr('점검 결과 화면을 열지 못했어요. 바운스 창에서도 저장할 수 있어요.',
          'Could not open the review. You can still save from the bounce window.'));
      }finally{
        button.disabled=false;
        if(dialog.classList.contains('open')&&!document.querySelector('.modal-backdrop.open:not(#bounceModal)'))button.focus();
      }
    }
    function projectSummary(){
      scan?.abort();
      scan=null;
      const count=engine.tracks.length;
      const clips=engine.tracks.reduce((n,t)=>n+t.clips.length,0);
      const time=formatTime(Math.floor(engine.duration)).split('.')[0];
      summary.textContent=count?tr(count+'트랙 · '+clips+'클립 · ',count+(count===1?' track':' tracks')+' · '+clips+(clips===1?' clip':' clips')+' · ')+time:
        tr('PRO 프로젝트 열기','Open a PRO project');
      status.textContent=count?tr('원본 음원과 편집 설정을 함께 저장해요.','Keep source audio and edits together.'):
        tr('파일을 열거나 트랙을 추가해 주세요.','Open a file or add a track.');
      check.disabled=!count;
      check.textContent=tr('저장 전 점검','Check project');
    }
    const dialog=$('bounceModal');
    new MutationObserver(()=>{
      if(dialog.classList.contains('open'))projectSummary();
      else scan?.abort();
    }).observe(dialog,{attributes:true,attributeFilter:['class']});
    check.onclick=async()=>{
      if(check.disabled||projectBusy||ui.importing||engine.recording||bouncing)return;
      scan?.abort();
      check.disabled=true;
      const task=scan=new AbortController();
      status.textContent=tr('파일 구조와 음원을 확인하고 있어요.','Checking project data and audio…');
      try{
        const adapter=await codec();
        if(task.signal.aborted)return;
        const vi=projectVI();
        const {size}=await adapter.inspect(engine,vi,ui.simpleDials,task.signal);
        if(task.signal.aborted)return;
        const amount=size<1000000?Math.ceil(size/1000)+' KB':(size/1000000).toFixed(1)+' MB';
        status.textContent=tr('파일 점검 완료 · 약 ','Check complete · ~')+amount+
          (webInstrument(vi)?'':tr(' · 이 악기의 설정은 PRO에서 이어서 편집해요.',' · Edit this instrument in PRO.'));
        const details=document.createElement('button');
        details.id='projectReview';details.type='button';details.className='btn';
        details.style.cssText='display:block;margin-top:6px;min-height:36px;padding:0 10px;color:var(--accent-hi);-webkit-tap-highlight-color:transparent';
        details.setAttribute('aria-haspopup','dialog');
        details.textContent=tr('점검 결과 보기 ↗','Review project ↗');
        details.onclick=()=>void reviewResult(task,amount,details);
        status.append(details);
      }catch{
        if(!task.signal.aborted)status.textContent=tr('점검을 마치지 못했어요. 음원과 편집 설정을 확인해 주세요.','Check incomplete. Review the source audio and edits.');
      }finally{
        if(scan===task)check.disabled=false;
      }
    };

    const picker=$('projectInput');
    $('projectOpen').onclick=()=>{if(scan)projectSummary();picker.click()};
    picker.onchange=()=>{const file=picker.files[0];picker.value='';if(file)void project(file)};
    $('projectSave').onclick=()=>void project();
    function capture(){
      const channels=new Map();
      function store(a){
        if(!ids.has(a))ids.set(a,key());
        const id=ids.get(a);
        channels.set(id,a);
        return id;
      }
      // Current transforms live in WeakMaps. Copy only legacy clips which
      // still carry a transient PCM cache, never every clip on every save.
      const hasLegacyCache=engine.tracks.some(t=>t.clips.some(c=>c._ptCache!==undefined));
      const params=hasLegacyCache ? engine.serializeParams.call({...engine,tracks:engine.tracks.map(t=>({
        ...t,clips:t.clips.map(c=>c._ptCache===undefined?c:{...c,_ptCache:undefined})
      }))}) : engine.serializeParams();
      const media=engine.mediaState().map(m=>({...m,buffers:m.buffers.map(store),
        frozenBuffers:m.frozen?m.frozenBuffers.map(store):null}));
      const ir=engine.aux.irId==='custom'?engine._customIrPCM:null;
      const body=JSON.stringify({params,media,rate:engine.sampleRate,loop:engine.loop,mode:ui.mode,simpleDials:ui.simpleDials,
        vi:projectVI(),ir:ir?[store(ir.L),store(ir.R)]:null});
      return {body,channels,count:media.length,hasScore:!media.length&&scoreEdits()};
    }
    function commit({body,channels,count,hasScore}){
      const fresh=[];
      for(const [id,samples] of channels){
        if(!channelKeys.includes(id))fresh.push([id,new Blob([samples])]);
      }
      const tx=db.transaction(['sessions','pcm'],'readwrite');
      const sessions=tx.objectStore('sessions'),pcm=tx.objectStore('pcm');
      const current=sessions.get(session);
      return new Promise((resolve,reject)=>{
        tx.onabort=()=>reject(tx.error||Error('Recovery revision changed'));
        current.onsuccess=()=>{
          // Fork on concurrent edits. Neither tab may overwrite the other's audio.
          const fork=(current.result?.rev||0)!==revision;
          try{
            const dest=fork?key():session,rev=fork?1:revision+1;
            if(fork){
              for(const [id,samples] of channels)pcm.put(new Blob([samples]),[dest,id]);
            }else{
              for(const [id,blob] of fresh)pcm.put(blob,[dest,id]);
              for(const id of channelKeys)if(!channels.has(id))pcm.delete([dest,id]);
            }
            sessions.put({id:dest,at:Date.now(),rev,body,channels:[...channels.keys()],count,hasScore});
            tx.oncomplete=()=>{
              if(fork)remember(dest);
              saved=body;channelKeys=[...channels.keys()];revision=rev;warned=false;
              resolve();
            };
          }catch{tx.abort()}
        };
      });
    }
    async function save(verify=false){
      if(!ready||!db)return false;
      try{
        while(writing)await writing;
        if(!engine.tracks.length&&!revision&&!scoreEdits())return true;
        // A/B listening temporarily plays the pre-edit settings. They must
        // never replace the committed edit in the web recovery store.
        if(ui.lessonPreview)return false;
        const snap=capture();
        if(!verify&&snap.body===saved)return true;
        writing=commit(snap).finally(()=>{writing=null});
        await writing;
        return true;
      }catch{warning();return false}
    }
    function schedule(){
      if(!ready||timer)return;
      timer=setTimeout(()=>{timer=null;void save()},120);
    }
    function redraw(){
      $('btnLoop')?.classList.toggle('active',engine.loop);
      $('oledBpm').textContent=engine.bpm+' BPM';
      buildWaveCache(true);renderTrackHeaders();renderInspector();renderMixer();renderInserts();
      window.MS_PRO_UI?.onTrackSelected?.();
      refreshAllDiagnostics(true);
    }
    async function restore(row){
      const st=JSON.parse(row.body),params=JSON.parse(st.params);
      if(st.rate!==engine.sampleRate||params.tracks.length!==st.media.length)throw Error('Recovery format');
      const tx=db.transaction(['sessions','pcm'],'readonly');
      const head=request(tx.objectStore('sessions').get(row.id));
      const blobs=row.channels.map(id=>request(tx.objectStore('pcm').get([row.id,id])));
      const [check,...parts]=await Promise.all([head,...blobs]);
      if(check?.rev!==row.rev)throw Error('Recovery changed');
      const pcm=new Map();
      for(let i=0;i<parts.length;i++){
        const samples=new Float32Array(await parts[i].arrayBuffer());
        pcm.set(row.channels[i],samples);ids.set(samples,row.channels[i]);
      }
      function load(id){if(!pcm.has(id))throw Error('Missing audio');return pcm.get(id)}
      const media=st.media.map((m,i)=>{
        if(m.id!==params.tracks[i].id||m.buffers.length!==2)throw Error('Recovery track');
        return {...m,buffers:m.buffers.map(load),frozenBuffers:m.frozen?m.frozenBuffers.map(load):null};
      });
      if(engine.tracks.length||ui.importing)throw Error('Workspace already active');
      const ir=st.ir?{L:load(st.ir[0]),R:load(st.ir[1]),sr:st.rate}:null;
      const initial=engine.serializeParams(),vi=window.MS_PRO_UI?.projectState(),loop=engine.loop;
      const previousDials={...ui.simpleDials};
      try{
        engine._customIrPCM=ir;
        engine.restoreParams(st.params,media);engine.loop=st.loop;
        // Restore the display without reapplying any gain or insert to the mix.
        const values=st.simpleDials || (st.mode==='simple' ? {
          backing:engine.mixBus.faderDb,
          vocal:engine.tracks.find(t=>t.role==='vocal')?.faderDb
        } : {});
        for(const name of Object.keys(ui.simpleDials)) {
          if(Number.isFinite(values[name])) ui.simpleDials[name]=values[name];
        }
        if(st.vi)loadVI(st.vi);
        if(['simple','guide','pro'].includes(st.mode))setMode(st.mode);
        redraw();
        engine.pushHistory('Restore session');
      }catch(err){
        engine._customIrPCM=null;engine.restoreParams(initial,[]);engine.loop=loop;
        Object.assign(ui.simpleDials,previousDials);
        if(vi)loadVI(vi);
        redraw();throw err;
      }
      remember(row.id);revision=row.rev;saved=row.body;channelKeys=row.channels;
      showToast(tr('이 브라우저에 임시 저장된 작업을 복구했어요.','Recovered the session from this browser.'));
    }
    async function boot(){
      try{
        const open=indexedDB.open('ms-web-daw-recovery',1);
        open.onupgradeneeded=()=>{
          open.result.createObjectStore('sessions',{keyPath:'id'}).createIndex('at','at');
          open.result.createObjectStore('pcm');
        };
        db=await request(open);
        db.onversionchange=()=>{db.close();db=null;warning()};
        let previous;
        previous=history.state?.msDawRecovery;
        if(!previous)try{previous=sessionStorage.getItem(tabKey)}catch{}
        const tx=db.transaction(['sessions','pcm'],'readwrite'),store=tx.objectStore('sessions');
        // Expire stale copies on the next visit, including the associated audio.
        const expired=store.index('at').openCursor(IDBKeyRange.upperBound(Date.now()-lifetime));
        expired.onsuccess=()=>{
          const cursor=expired.result;if(!cursor)return;
          for(const id of cursor.value.channels)tx.objectStore('pcm').delete([cursor.primaryKey,id]);
          cursor.delete();cursor.continue();
        };
        const local=previous?await request(store.get(previous)):null;
        const incoming=new URLSearchParams(location.search).get('from')==='mastering';
        const freshLesson=new URLSearchParams(location.search).get('lesson')==='1';
        const recent=!incomingMetal&&(local||(!incoming&&!freshLesson&&(await request(db.transaction('sessions').objectStore('sessions')
          .index('at').openCursor(null,'prev')))?.value));
        if((recent?.count||recent?.hasScore)&&recent.at>Date.now()-lifetime&&!engine.tracks.length&&!ui.importing){
          const resume=local&&!incoming||confirm(incoming
            ?tr('원래 DAW 작업으로 돌아갈까요? 확인하면 트랙과 편집 설정을 복구해요. 취소하면 마스터링에서 보낸 음원 한 개를 새 작업으로 열어요.',
                'Resume the original DAW session? OK restores your tracks and edits. Cancel opens the audio from mastering as one track in a new session.')
            :tr('이 브라우저에 남은 지난 작업을 이어갈까요? 취소하면 새 작업을 시작해요.',
                'Resume the last local session? Cancel to start a new one.'));
          if(resume)await restore(recent);
        }
      }catch{warning()}
      if(!session)remember(key());
      try{
        if(!incomingMetal&&!revision&&!engine.tracks.length&&!ui.importing)await checkMasterToDawHandoff();
        if(revision||engine.tracks.length){
          const url=new URL(location.href);
          if(url.searchParams.get('from')==='mastering'){
            url.searchParams.delete('from');history.replaceState(history.state,'',url);
          }
        }
      }finally{
        ready=true;
        if(engine.tracks.length)void save();
        const history=engine.pushHistory.bind(engine);
        engine.pushHistory=label=>{history(label);queueMicrotask(()=>void save())};
        document.addEventListener('change',schedule,true);
        document.addEventListener('pointerup',schedule,true);
        document.addEventListener('keyup',schedule,true);
        window.addEventListener('beforeunload',e=>{
          if(!engine.tracks.length&&!revision&&!scoreEdits())return;
          try{if(!writing&&capture().body===saved)return}catch{}
          void save();
          e.preventDefault();e.returnValue=true;
        });
        window.addEventListener('pageshow',e=>{if(e.persisted)remember(session)});
        window.addEventListener('pagehide',()=>void save());
        document.addEventListener('visibilitychange',()=>{if(document.hidden)void save()});
        setInterval(()=>{if(!document.hidden&&!engine.playing&&!ui.importing&&!warned)void save()},2500);
      }
    }
    async function clear(){
      if(timer){clearTimeout(timer);timer=null}
      const oldSession=session;
      const oldKeys=[...channelKeys];
      const nextSession=key();
      try{
        while(writing)await writing;
        if(db && oldSession){
          const tx=db.transaction(['sessions','pcm'],'readwrite');
          const store=tx.objectStore('sessions'), pcm=tx.objectStore('pcm');
          const row=await request(store.get(oldSession));
          if(row?.channels){
            for(const id of row.channels)pcm.delete([oldSession,id]);
          }
          for(const id of oldKeys)pcm.delete([oldSession,id]);
          store.delete(oldSession);
          // Write a clean 0-track marker for the new session so reloading never resurrects an older tab's song.
          store.put({id:nextSession,at:Date.now(),rev:0,body:'',channels:[],count:0,hasScore:false});
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
        }
      }catch{}
      projectTitle='';
      revision=0;saved='';channelKeys=[];warned=false;
      remember(nextSession);
      projectSummary();
    }
    return {boot,save,clear,project,projectSummary};
  }

  // P0-3: Receive 1-Click Audio Handoff from MASTER STUDIO Mastering Room (IndexedDB)
  async function checkMasterToDawHandoff() {
    if (window.KRONIX_TEST_MODE || new URLSearchParams(location.search).get('from')!=='mastering') return;
    let db;
    try {
      db = await new Promise((resolve,reject)=>{
        const req=indexedDB.open('masterroom',1);
        req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('kv'))req.result.createObjectStore('kv')};
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      const key='master_to_daw_handoff';
      const ho=await new Promise((resolve,reject)=>{
        const g=db.transaction('kv').objectStore('kv').get(key);
        g.onsuccess=()=>resolve(g.result);
        g.onerror=()=>reject(g.error);
      });
      if (ho && ho.blob && Date.now()-Number(ho.at||0)<300000) {
        const file = new File([ho.blob], ho.name || 'Mastering_Track.wav', { type: 'audio/wav' });
        await engine.loadAudioFiles([file]);
        // Keep the transfer available on a decode failure. Do not remove a subsequent send.
        const store=db.transaction('kv','readwrite').objectStore('kv');
        const current=store.get(key);
        current.onsuccess=()=>{if(current.result?.at===ho.at)store.delete(key)};
        setMode(web ? 'guide' : 'pro');
        buildWaveCache(true);
        renderTrackHeaders();
        renderInspector();
        renderMixer();
        renderInserts();
        refreshAllDiagnostics(true);
        showToast(ui.lang === 'en' ? 'Audio imported from the mastering room.' : '마스터링 룸에서 보낸 음원을 바로 불러왔어요. 오디오 닥터와 60+ 퀵액션으로 다듬어 보세요.');
      }
    } catch (_) {
      showToast(ui.lang==='en'?'Import failed. Reload to retry.':'음원을 불러오지 못했어요. 새로고침해서 다시 시도해 주세요.');
    } finally { db?.close(); }
  }

  $('mixOutput').onclick=()=>{ $('mixerRack').scrollLeft=$('mixerRack').scrollWidth; };
  $('mixFollow').onclick=revealChannel;
  document.querySelectorAll('.mix-dock [data-panel]').forEach(btn=>btn.onclick=()=>{
    if(btn.dataset.panel==='btnToggleRight')toggleInspector(false);
    if(btn.dataset.panel==='btnToggleInspector')toggleRight(false);
    $(btn.dataset.panel).click();
  });
  const narrow=matchMedia('(max-width: 1050px)');
  function layoutPanels(){toggleInspector(!narrow.matches);toggleRight(!narrow.matches)}
  narrow.addEventListener('change',layoutPanels);
  if(narrow.matches)layoutPanels();
  if(web){
    const scope=$('mixerRack');
    if(scope)new ResizeObserver(drawGoniometer).observe(scope);
    window.addEventListener('resize',drawGoniometer);
  }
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
  const drawerNav = web ? bindWebDrawer() : null;
  bindControls();
  if (web) setMode('guide');
  refreshAllDiagnostics();
  if (web) {
    syncStudioLanguage();
    window.addEventListener('pageshow',syncStudioLanguage);
    window.addEventListener('storage',e=>{if(e.key===studioLanguageKey)syncStudioLanguage()});
  }
  const recovery=web&&!window.KRONIX_TEST_MODE?createWebRecovery():null;
  if(recovery)document.addEventListener('DOMContentLoaded',async()=>{
    await recovery.boot();
    if(incomingMetal)window.dispatchEvent(new Event('ms-metal-ready'));
  },{once:true});
  else if(!incomingMetal)checkMasterToDawHandoff();
  requestAnimationFrame(animationLoop);
})();
