import { directorPrompt, displayPrompt } from './language.js?v=118-2';
/**
 * MASTER STUDIO® RESTORATION LAB — Phase 4 Research UI Controller
 *
 * Strictly isolated inside restoration-lab/. Zero cloud calls, zero external dependencies.
 * Runs analysis & restoration in dedicated ES Module Web Worker (workers/restoration-worker.mjs).
 */

import { BANDS_31, fftInPlace, makeHann, dbToLin, powToDb, clamp } from '../core/dsp-math.mjs';
import {
  makeCleanMusicalMix,
  injectCombArtifacts,
  injectDynamicFlattening,
  injectLowPhaseInversion,
  injectHfPhaseFlutter,
  injectClipping,
  injectNoiseContamination,
  injectMetallicModulation,
  injectFractionalPhaseDelay,
  injectBandwidthCutoff,
} from '../evaluation/synth-signals.mjs';
import { planRestorationDirective, recommendRestorationPreset } from '../core/restoration-director.mjs?v=117';
import { NeuralInferenceAdapter } from '../neural/inference-adapter.mjs';
import { encodeWav, sniffAudioSampleRate } from './wav-codec.mjs';
import { encodeFlac24 } from '../core/flac-encoder.mjs';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const state = {
  label: '',
  sr: 48000,
  origChannels: null,
  restChannels: null,
  vocalChannels: null,
  instChannels: null,
  drumsChannels: null,
  bassChannels: null,
  otherChannels: null,
  webgpu4Status: null,
  cChannels: null,
  dChannels: null,
  slotLufs: { A: null, B: null, C: null, D: null },
  initialAnalysis: null,
  initialDetection: null,
  precisionScan: null,
  restoreResult: null,
  runtimeProbe: null,
  specMode: 'orig',
  tier: 'standard', // conservative | standard | active
  focus: 'studio_life', // studio_life | vocal_clean | dereverb | punch_clear
  isPreviewOnly: false,
  evaluations: [],
  // Web Audio A/B/C/D/DIFF player
  ac: null,
  playing: false,
  srcKey: 'A', // A | B | C | D | DIFF
  offsetSec: 0,
  startTime: 0,
  loop: null, // { a, b }
  blind: false,
  blindMap: { A: 'A', B: 'B' },
  blindRevealed: false,
  nodes: null,
  rafId: 0,
  // Worker
  worker: null,
  jobId: 0,
  busy: false,
};

function fmtTime(sec) {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

function setStatus(text, pct = null) {
  $('#labStatusTxt').textContent = text;
  // Condense a successful final check only. Never hide progress or warnings.
  const detail = $('#rlDetail');
  detail.hidden = !(text.includes('Quality Gate: PASS') && state.restoreResult?.modified && !state.isPreviewOnly);
  detail.setAttribute('aria-expanded','false');
  $('#labStatusTxt').hidden = !detail.hidden;
  updateDetail();
  if (pct !== null) $('#labProgBar').style.width = `${clamp(pct, 0, 100)}%`;
}

function setBusy(on) {
  state.busy = on;
  syncMonitor();
  $('#btnCancel').hidden = !on;
  $('#btnAnalyze').disabled = on || !state.origChannels;
  $('#btnRestore').disabled = on || !state.origChannels;
  $('#btnClass10').disabled=on;
  $('#btnMetal03').disabled = on || !state.origChannels;
  if ($('#btnQuickPreview')) $('#btnQuickPreview').disabled = on || !state.origChannels;
  $('#btnNeuralRestore').disabled = on || !state.origChannels;
  if ($('#btnPlanDirector')) $('#btnPlanDirector').disabled = on || !state.initialDetection;
  if ($('#btnRunDirector')) $('#btnRunDirector').disabled = on || !state.initialDetection;
  if ($('#btnPrecisionRepair')) {
    const canRepair = Boolean(state.precisionScan && state.precisionScan.repairableCount > 0);
    $('#btnPrecisionRepair').disabled = on || !state.origChannels || !canRepair;
  }
}

function ensureWorker() {
  if (state.worker) return state.worker;
  const url = new URL('../workers/restoration-worker.mjs?v=117', import.meta.url);
  state.worker = new Worker(url, { type: 'module' });
  return state.worker;
}

function runWorkerJob(cmd, payload) {
  return new Promise((resolve, reject) => {
    const w = ensureWorker();
    const id = ++state.jobId;
    const started = performance.now();
    let progress = 0;
    const onMsg = ev => {
      const m = ev.data || {};
      if (m.id !== id) return;
      if (m.type === 'progress') {
        const elapsed = Math.floor((performance.now()-started)/1000);
        const en = document.documentElement.lang === 'en';
        const clock = elapsed ? ' · '+Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0') : '';
        progress = Math.max(progress, Number(m.pct)||0);
        if (m.region) {
          const [i,n,a,k]=m.region;
          progress = Math.max(progress, 38+Math.floor(4*((i-1)+(a-1)/k)/n));
          setStatus(en
            ? `RL-08 · Checking region ${i}/${n} · Attempt ${a}/${k}${clock}`
            : `RL-08 · 구간 ${i}/${n} 검증 중 · 시도 ${a}/${k}${clock}`, progress);
         } else {
          const stage = en && /[가-힣]/.test(m.stage)
            ? (progress < 44 ? 'Checking audio' : progress < 60 ? 'Separating stems' : 'Restoring audio')
            : m.stage;
          setStatus(`${stage} · ${progress}%${clock}`, progress);
        }
        return;
      }
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      if (m.type === 'cancelled') reject(new Error('cancelled'));
      else if (m.type === 'error') reject(new Error(m.message || 'Worker error'));
      else resolve(m);
    };
    const onErr = err => {
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      reject(new Error(err?.message || 'Worker execution failed'));
    };
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    // Clone channels for Transferable zero-copy handoff only when audio channels are present
    if (Array.isArray(payload?.channels)) {
      const chCopies = payload.channels.map(c => c.slice());
      w.postMessage({ id, cmd, ...payload, channels: chCopies }, chCopies.map(c => c.buffer));
    } else {
      w.postMessage({ id, cmd, ...(payload || {}) });
    }
  });
}

function currentMode() {
  return document.querySelector('input[name=labMode]:checked')?.value || 'conservative';
}

function readManualModules() {
  const mods = {};
  for (const row of $$('#moduleList .lab-mod')) {
    const id = row.dataset.proc;
    const chk = row.querySelector('input[type=checkbox]');
    const rng = row.querySelector('input[type=range]');
    mods[id] = { enabled: chk.checked, strength: (+rng.value || 0) / 100 };
  }
  return mods;
}

// --- Web Audio A/B/C/D/Δ Loudness-Matched Engine ---
function durationSec() {
  return state.origChannels ? state.origChannels[0].length / state.sr : 0;
}

function curPlaySec() {
  if (!state.playing || !state.ac) return state.offsetSec;
  const elapsed = Math.max(0, state.ac.currentTime - state.startTime);
  if (state.loop) {
    const len = Math.max(0.05, state.loop.b - state.loop.a);
    return state.loop.a + ((state.offsetSec - state.loop.a + elapsed) % len + len) % len;
  }
  return Math.min(durationSec(), state.offsetSec + elapsed);
}

function stopAudio(resetPos = false) {
  if (state.playing && state.ac) state.offsetSec = curPlaySec();
  if (state.nodes) {
    for (const src of Object.values(state.nodes.sources)) {
      try { src.stop(); } catch (_) {}
    }
    try { state.nodes.masterOut.disconnect(); } catch (_) {}
    state.nodes = null;
  }
  state.playing = false;
  syncMonitor();
  if (resetPos) state.offsetSec = state.loop ? state.loop.a : 0;
  cancelAnimationFrame(state.rafId);
  $('#btnPlay').textContent = '▶ 재생';
  $('#playTime').textContent = `${fmtTime(state.offsetSec)} / ${fmtTime(durationSec())}`;
  drawWaveform();
}

function loudnessMatchGain(targetKey) {
  if (!$('#chkMatch').checked) return 1.0;
  const refI = state.slotLufs.A ?? state.initialAnalysis?.analysis?.dynamics?.integratedLufs;
  const targetI = targetKey === 'B'
    ? (state.slotLufs.B ?? state.restoreResult?.finalAnalysis?.analysis?.dynamics?.integratedLufs)
    : state.slotLufs[targetKey];
  if (targetKey !== 'A' && Number.isFinite(refI) && Number.isFinite(targetI) && refI > -65 && targetI > -65) {
    return dbToLin(clamp(refI - targetI, -16, 16));
  }
  return 1.0;
}

function resolvedSourceKey() {
  if (state.blind && (state.srcKey === 'A' || state.srcKey === 'B')) {
    return state.blindMap[state.srcKey];
  }
  return state.srcKey;
}

function buildExactDiffChannels() {
  if (!state.origChannels || !state.restChannels) return null;
  const bMatch = loudnessMatchGain('B');
  const nc = Math.min(state.origChannels.length, state.restChannels.length);
  const len = Math.min(state.origChannels[0].length, state.restChannels[0].length);
  const out = [];
  for (let c = 0; c < nc; c++) {
    const a = state.origChannels[c];
    const b = state.restChannels[c];
    const d = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const v = b[i] * bMatch - a[i];
      d[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    out.push(d);
  }
  return out;
}

function updatePlayerGains() {
  const key = resolvedSourceKey();
  const bMatch = loudnessMatchGain('B');
  const cMatch = loudnessMatchGain('C');
  const dMatch = loudnessMatchGain('D');

  if (state.nodes && state.ac) {
    const t = state.ac.currentTime;
    const setG = (g, val) => { if (g) g.gain.setTargetAtTime(val, t, 0.012); };

    // Use dedicated sample-exact pre-computed DIFF buffer + Solo VOC / INST buffers!
    setG(state.nodes.gains.A, key === 'A' ? 1.0 : 0);
    setG(state.nodes.gains.B, key === 'B' ? bMatch : 0);
    setG(state.nodes.gains.C, key === 'C' ? cMatch : 0);
    setG(state.nodes.gains.D, key === 'D' ? dMatch : 0);
    setG(state.nodes.gains.DIFF, key === 'DIFF' ? 1.0 : 0);
    setG(state.nodes.gains.VOC, key === 'VOC' ? bMatch : 0);
    setG(state.nodes.gains.DRUMS, key === 'DRUMS' ? bMatch : 0);
    setG(state.nodes.gains.BASS, key === 'BASS' ? bMatch : 0);
    setG(state.nodes.gains.OTHER, key === 'OTHER' ? bMatch : 0);
    setG(state.nodes.gains.INST, key === 'INST' ? bMatch : 0);
  }

  const refI = state.slotLufs.A ?? state.initialAnalysis?.analysis?.dynamics?.integratedLufs;
  const activeKey = key === 'DIFF' ? 'B' : key;
  const activeI = activeKey === 'B'
    ? (state.slotLufs.B ?? state.restoreResult?.finalAnalysis?.analysis?.dynamics?.integratedLufs)
    : state.slotLufs[activeKey];

  if (!$('#chkMatch').checked) {
    $('#matchBadge').textContent = 'MATCH OFF';
  } else if (activeKey !== 'A' && Number.isFinite(refI) && Number.isFinite(activeI) && refI > -65 && activeI > -65) {
    const d = clamp(refI - activeI, -16, 16);
    $('#matchBadge').textContent = `${activeKey} MATCH ${d >= 0 ? '+' : ''}${d.toFixed(2)} dB`;
  } else if (Number.isFinite(refI) && refI > -65) {
    $('#matchBadge').textContent = `A REF ${refI.toFixed(1)} LUFS`;
  } else {
    $('#matchBadge').textContent = 'MATCH READY';
  }
}

function toAudioBuffer(ac, channels, sr) {
  const buf = ac.createBuffer(channels.length, channels[0].length, sr);
  for (let c = 0; c < channels.length; c++) buf.copyToChannel(channels[c], c);
  return buf;
}

function startAudio() {
  if (!state.origChannels) return;
  if (!state.ac) state.ac = new AudioContext();
  state.ac.resume();
  const ac = state.ac;
  const masterOut = ac.createGain();
  if ($('#chkMono').checked) {
    masterOut.channelCount = 1;
    masterOut.channelCountMode = 'explicit';
  }
  masterOut.connect(ac.destination);

  const sources = {};
  const gains = {};
  const lp = state.loop;
  let pos = state.offsetSec;
  if (lp && (pos < lp.a || pos >= lp.b)) pos = lp.a;
  if (pos >= durationSec() - 0.02) pos = lp ? lp.a : 0;

  // Pre-build ALL AudioBuffers BEFORE calling .start() so A/B/C/D/DIFF launch on the EXACT same sample clock!
  const entries = [
    ['A', state.origChannels],
    ['B', state.restChannels],
    ['C', state.cChannels],
    ['D', state.dChannels],
    ['DIFF', buildExactDiffChannels()],
    ['VOC', state.vocalChannels],
    ['DRUMS', state.drumsChannels],
    ['BASS', state.bassChannels],
    ['OTHER', state.otherChannels],
    ['INST', state.instChannels],
  ];
  const prepared = [];
  for (const [k, chs] of entries) {
    if (!chs) continue;
    const s = ac.createBufferSource();
    s.buffer = toAudioBuffer(ac, chs, state.sr);
    if (lp) { s.loop = true; s.loopStart = lp.a; s.loopEnd = lp.b; }
    const g = ac.createGain();
    g.gain.value = 0;
    s.connect(g).connect(masterOut);
    sources[k] = s;
    gains[k] = g;
    prepared.push(s);
  }
  const tStart = ac.currentTime + 0.025;
  for (const s of prepared) s.start(tStart, pos);

  state.nodes = { masterOut, sources, gains };
  state.offsetSec = pos;
  state.startTime = tStart;
  state.playing = true;
  syncMonitor();
  updatePlayerGains();
  $('#btnPlay').textContent = 'Ⅱ 일시정지';

  const tick = () => {
    if (!state.playing) return;
    const p = curPlaySec();
    if (!state.loop && p >= durationSec() - 0.015) {
      stopAudio(true);
      return;
    }
    $('#playTime').textContent = `${fmtTime(p)} / ${fmtTime(durationSec())}`;
    drawWaveform();
    state.rafId = requestAnimationFrame(tick);
  };
  tick();
}

function updateWorkflowSteps() {
  const s1 = $('#step1Badge');
  const s2 = $('#step2Badge');
  const s3 = $('#step3Badge');
  if (!s1 || !s2 || !s3) return;
  const hasA = Boolean(state.origChannels);
  const hasB = Boolean(state.restChannels)&&!state.isPreviewOnly;
  s1.className = 'rl-step ' + (hasA ? 'is-done' : 'is-active');
  s2.className = 'rl-step ' + (hasB ? 'is-done' : hasA ? 'is-active' : '');
  s3.className = 'rl-step ' + (hasB ? 'is-active' : '');
}

// Keep preview-only and blind states on the same transport as the waveform.
function monitorText(ko,en){return document.documentElement.lang==='en'?en:ko}
function updateDetail(){
  const button=$('#rlDetail');
  if(!button.hidden)button.textContent=button.getAttribute('aria-expanded')==='true'?
    monitorText('상세 수치 접기 −','Hide details −'):
    monitorText('자동 점검 통과 · 원본과 비교해 보세요.   상세 수치 +','Auto-check passed. Compare with the original.   Details +');
}
function syncMonitor(){
  const monitor=$('#rlMonitor'), text=monitorText;
  monitor.hidden=!state.restChannels || state.isPreviewOnly;
  if(monitor.hidden)return;
  const changed=state.restoreResult?.modified;
  $('#rlState').textContent=state.busy?text('처리 중','PROCESSING'):state.blind?text('블라인드 비교','BLIND TEST'):
    changed===false?text('원본 유지','ORIGINAL KEPT'):text('복원 완료','RESTORED');
  $('#rlName').textContent=$('#loadedName').textContent||state.label||'';
  const names=state.blind?{A:'X',B:'Y'}:{A:text('A 원본','A Original'),B:text('B 복원본','B Restored')};
  names.DIFF=text('Δ 차이','Δ Diff');
  for(const key of monitor.querySelectorAll('button')){
    const input=monitorTarget(key);
    key.disabled=input.disabled||state.busy;
    if(key.dataset.ab){
      key.textContent=names[key.dataset.ab];
      key.setAttribute('aria-pressed',input.getAttribute('aria-pressed'));
    }
  }
  $('#rlPlay').setAttribute('aria-label',state.playing?text('일시정지','Pause'):text('재생','Play'));
  $('#rlPlay').setAttribute('aria-pressed',String(state.playing));
  $('#rlMatch').textContent=text('음량 맞춤','Level match');
  $('#rlMatch').setAttribute('aria-pressed',String($('#chkMatch').checked));
  $('#rlExport').textContent=text('복원 저장','Save audio');
  $('#rlExport').title=$('#wavFmt').selectedOptions[0].textContent;
}
function monitorTarget(key){
  return key.dataset.ab?$('#abGroup [data-src="'+key.dataset.ab+'"]'):document.getElementById(key.dataset.key);
}
$('#rlMonitor').addEventListener('click',e=>{
  const key=e.target.closest('button');
  if(key&&!key.disabled)monitorTarget(key).click();
});
$('#rlDetail').addEventListener('click',e=>{
  const status=$('#labStatusTxt');
  status.hidden=!status.hidden;
  e.currentTarget.setAttribute('aria-expanded',String(!status.hidden));
  updateDetail();
});
$('#chkMatch').addEventListener('change',syncMonitor);
$('#wavFmt').addEventListener('change',syncMonitor);
new MutationObserver(()=>{syncMonitor();updateDetail()}).observe(document.documentElement,{attributeFilter:['lang']});

function syncAbButtons() {
  const hasA = Boolean(state.origChannels);
  const hasB = Boolean(state.restChannels);
  const hasC = Boolean(state.cChannels);
  const hasD = Boolean(state.dChannels);
  const hasVoc = Boolean(state.vocalChannels);
  const hasDrums = Boolean(state.drumsChannels);
  const hasBass = Boolean(state.bassChannels);
  const hasOther = Boolean(state.otherChannels);
  const hasInst = Boolean(state.instChannels);
  $('#btnPlay').disabled = !hasA;
  $('#jumpMonitor').hidden = !hasA;
  const map = { A: hasA, B: hasB, C: hasC, D: hasD, DIFF: hasA && hasB, VOC: hasVoc, DRUMS: hasDrums, BASS: hasBass, OTHER: hasOther, INST: hasInst };
  for (const btn of $$('#abGroup button')) {
    const k = btn.dataset.src;
    if (k === 'DRUMS' || k === 'BASS' || k === 'OTHER') btn.hidden = !map[k];
    btn.disabled = !map[k];
    btn.setAttribute('aria-pressed', state.srcKey === k);
    if (k === 'A') btn.textContent = state.blind ? 'X (블라인드)' : 'A 원본';
    if (k === 'B') btn.textContent = state.blind ? 'Y (블라인드)' : 'B 복원본';
  }
  $('#btnReveal').hidden = !state.blind || !hasB;
  $('#btnClrLoop').hidden = !state.loop;
  $$('#specViewSeg button').forEach(b => {
    const m = b.dataset.spec;
    b.disabled = m !== 'orig' && !hasB;
    b.setAttribute('aria-pressed', state.specMode === m);
  });
  const canExportFull = hasB && !state.isPreviewOnly;
  $('#btnExportWav').disabled = !canExportFull;
  if ($('#btnExportVocWav')) $('#btnExportVocWav').disabled = !(hasVoc && !state.isPreviewOnly);
  if ($('#btnExportInstWav')) $('#btnExportInstWav').disabled = !(hasInst && !state.isPreviewOnly);
  if ($('#btnSendQuick')) $('#btnSendQuick').disabled = !canExportFull;
  if ($('#btnSendPro')) $('#btnSendPro').disabled = !canExportFull;
  $('#btnExportJson').disabled = !state.initialAnalysis;
  $('#btnExportMd').disabled = !state.initialAnalysis;
  updateWorkflowSteps();
  syncMonitor();
}

function renderAutoRecommendation() {
  const box = $('#autoRecBox');
  const txt = $('#autoRecTxt');
  $$('#focusSeg button').forEach(b => b.classList.remove('is-rec'));
  if (!box || !txt || !state.initialAnalysis || !state.initialDetection) {
    if (box) box.hidden = true;
    state.lastRec = null;
    return;
  }
  const rec = recommendRestorationPreset(state.initialAnalysis, state.initialDetection, state.precisionScan);
  state.lastRec = rec;
  const uiFocus = rec.focus === 'balanced' ? 'studio_life' : rec.focus;
  const targetBtn = $(`#focusSeg button[data-focus="${uiFocus}"]`);
  if (targetBtn) targetBtn.classList.add('is-rec');
  txt.innerHTML = `<b>추천: ${rec.tierLabel} · ${rec.focusLabel}</b> — ${rec.reason}`;
  box.hidden = false;
}

// --- Waveform & Real Log-Frequency STFT Spectrogram ---
// Cache the stereo envelope once per source. A and B share one visual scale.
const envelopes=new WeakMap();
function waveEnvelope(channels,width){
  const prior=envelopes.get(channels);
  if(prior?.width===width)return prior;
  const lo=new Float32Array(width), hi=new Float32Array(width);
  const length=channels[0].length;
  let peak=0;
  for(let x=0;x<width;x++){
    const first=Math.floor(x*length/width),end=Math.floor((x+1)*length/width);
    for(const channel of channels){
      for(let i=first;i<end;i++){
        const v=channel[i];
        if(v<lo[x])lo[x]=v;
        if(v>hi[x])hi[x]=v;
      }
    }
    peak=Math.max(peak,-lo[x],hi[x]);
  }
  const shape={lo,hi,peak,width};
  envelopes.set(channels,shape);
  return shape;
}

function drawWaveform() {
  const cv = $('#cvWave');
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  ctx.fillStyle = '#101210';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1d2536';
  ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();

  if (!state.origChannels) return;
  const dur = durationSec();

  // Highlight detected defect time ranges
  if (state.initialDetection) {
    ctx.fillStyle = 'rgba(245, 166, 56, 0.16)';
    for (const f of state.initialDetection.findings) {
      if (!f.detected) continue;
      for (const r of f.timeRanges || []) {
        const x0 = clamp((r.startSec / dur) * W, 0, W);
        const x1 = clamp(Math.max(x0 + 2, (r.endSec / dur) * W), 0, W);
        ctx.fillRect(x0, 0, x1 - x0, H);
      }
    }
  }

  // Loop overlay
  if (state.loop) {
    const lx0 = (state.loop.a / dur) * W;
    const lx1 = (state.loop.b / dur) * W;
    ctx.fillStyle = 'rgba(79, 209, 197, 0.15)';
    ctx.fillRect(lx0, 0, lx1 - lx0, H);
    ctx.strokeStyle = '#4fd1c5';
    ctx.strokeRect(lx0, 1, lx1 - lx0, H - 2);
  }

  const source=waveEnvelope(state.origChannels,W);
  const result=state.restChannels?waveEnvelope(state.restChannels,W):null;
  const peak=Math.max(source.peak,result?.peak||0);
  const zoom=peak>0?clamp(1/peak,1,32):1;
  const scale=$('#waveScale');
  const readout='DISPLAY ×'+zoom.toFixed(1);
  if(scale.hidden!==(zoom<=1))scale.hidden=zoom<=1;
  if(scale.textContent!==readout)scale.textContent=readout;
  function plot({lo,hi},color){
    ctx.fillStyle=color;
    for(let x=0;x<W;x++){
      const y=(.5-hi[x]*zoom*.46)*H;
      ctx.fillRect(x,y,1,Math.max(1,(hi[x]-lo[x])*zoom*.46*H));
    }
  }
  plot(source,'rgba(113,209,195,.85)');
  if(result)plot(result,'rgba(255,115,45,.85)');
  cv.setAttribute('aria-valuemax',dur.toFixed(2));
  cv.setAttribute('aria-valuenow',curPlaySec().toFixed(2));
  cv.setAttribute('aria-valuetext',fmtTime(curPlaySec()));

  // Playhead
  const px = clamp((curPlaySec() / Math.max(0.01, dur)) * W, 0, W);
  ctx.fillStyle = '#ff5a45';
  ctx.fillRect(px - 1, 0, 2, H);
}

function drawSpectrogram() {
  const cv = $('#cvSpec');
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  ctx.fillStyle = '#101210';
  ctx.fillRect(0, 0, W, H);
  if (!state.origChannels) return;

  const mode = state.specMode;
  const srcA = state.origChannels;
  const srcB = state.restChannels;
  if (mode !== 'orig' && !srcB) return;

  const fftN = 1024;
  const half = fftN >> 1;
  const win = makeHann(fftN);
  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);
  const cols = Math.min(320, W);
  const colW = W / cols;
  const N = srcA[0].length;
  const fMin = 30;
  const fMax = Math.min(20000, state.sr * 0.48);
  const logMin = Math.log(fMin);
  const logSpan = Math.log(fMax) - logMin;

  const img = ctx.createImageData(W, H);
  const data = img.data;
  const magRow = new Float32Array(half);
  const bMag = mode === 'diff' ? new Float32Array(half) : null;

  const computeCol = (chs, off, target) => {
    const L = chs[0];
    const R = chs[1] || L;
    for (let i = 0; i < fftN; i++) {
      const idx = off + i;
      const w = win[i];
      re[i] = idx < N ? L[idx] * w : 0;
      im[i] = idx < N ? R[idx] * w : 0;
    }
    fftInPlace(re, im, false);
    for (let k = 1; k < half; k++) {
      const p = 0.5 * (re[k] * re[k] + im[k] * im[k] + re[fftN - k] * re[fftN - k] + im[fftN - k] * im[fftN - k]);
      target[k] = powToDb(p / (fftN * fftN));
    }
  };

  for (let c = 0; c < cols; c++) {
    const off = Math.min(Math.max(0, N - fftN), Math.floor((c / cols) * Math.max(1, N - fftN)));
    if (mode === 'orig') computeCol(srcA, off, magRow);
    else if (mode === 'rest') computeCol(srcB, off, magRow);
    else {
      computeCol(srcA, off, magRow);
      computeCol(srcB, off, bMag);
      for (let k = 1; k < half; k++) magRow[k] = bMag[k] - magRow[k];
    }

    const x0 = Math.floor(c * colW);
    const x1 = Math.min(W, Math.ceil((c + 1) * colW));
    for (let y = 0; y < H; y++) {
      const frac = 1 - y / (H - 1);
      const hz = Math.exp(logMin + frac * logSpan);
      const k = clamp(Math.round((hz * fftN) / state.sr), 1, half - 1);
      let r = 8, g = 10, b = 16;
      if (mode === 'diff') {
        const d = clamp(magRow[k] / 12, -1, 1);
        if (d > 0) { r = Math.round(240 * d); g = Math.round(160 * d); b = 25; }
        else { r = 20; g = Math.round(190 * -d); b = Math.round(220 * -d); }
      } else {
        const norm = clamp((magRow[k] + 92) / 68, 0, 1);
        r = Math.round(clamp(norm * 1.9 - 0.35, 0, 1) * 255);
        g = Math.round(clamp(Math.sin(norm * Math.PI * 0.9), 0, 1) * 215);
        b = Math.round(clamp(1 - Math.abs(norm - 0.35) * 2.2, 0, 1) * 195);
      }
      for (let x = x0; x < x1; x++) {
        const p = (y * W + x) * 4;
        data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  $('#specInfo').textContent = `${mode.toUpperCase()} · ${state.sr / 1000} kHz · ${durationSec().toFixed(1)}s`;
}

/** V0.2: 31-Band (1/3-Octave) Original vs Restored Spectrum Overlay Canvas */
function drawBands31() {
  const cv = $('#cvBands31');
  if (!cv) return;
  // Use CSS pixels for labels so the frequency scale remains readable on phones.
  const W = Math.round(cv.clientWidth)||960;
  const H = 174;
  const density=Math.min(window.devicePixelRatio||1,2);
  cv.width=Math.round(W*density);
  cv.height=Math.round(H*density);
  const ctx=cv.getContext('2d');
  ctx.scale(density,density);
  ctx.fillStyle = '#101210';
  ctx.fillRect(0, 0, W, H);

  const a31 = state.initialAnalysis?.analysis?.spectral?.bands31Db;
  const b31 = state.restoreResult?.finalAnalysis?.analysis?.spectral?.bands31Db;
  if (!a31) {
    $('#bands31Info').textContent = '대기 중';
    return;
  }

  const padL = 34;
  const padR = 18;
  const padT = 10;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const dbMin = -90;
  const dbMax = -10;
  const yOf = db => padT + plotH * (1 - clamp((db - dbMin) / (dbMax - dbMin), 0, 1));
  const xOf = idx => padL + (idx / (BANDS_31.length - 1)) * plotW;

  // Horizontal dB grid
  ctx.strokeStyle = '#30332e';
  ctx.fillStyle = '#b2c0d3';
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'right';
  for (const db of [-20, -40, -60, -80]) {
    const y = yOf(db);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.fillText(`${db}`, padL - 5, y + 3);
  }

  // Frequency labels (every 5th band: 20, 63, 200, 630, 2k, 6.3k, 20k)
  ctx.textAlign = 'center';
  for (let i = 0; i < BANDS_31.length; i += W<320?10:5) {
    const x = xOf(i);
    const hz = BANDS_31[i];
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
    ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x, H - 5);
  }

  const drawCurve = (vals, color, fillAlpha = 0) => {
    ctx.beginPath();
    let started = false;
    let firstX = padL;
    let lastX = padL;
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (v === null || !Number.isFinite(v)) continue;
      const x = xOf(i);
      const y = yOf(v);
      if (!started) { ctx.moveTo(x, y); firstX = x; started = true; }
      else ctx.lineTo(x, y);
      lastX = x;
    }
    if (!started) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (fillAlpha > 0) {
      ctx.lineTo(lastX, padT + plotH);
      ctx.lineTo(firstX, padT + plotH);
      ctx.closePath();
      ctx.fillStyle = `rgba(93,195,176, ${fillAlpha})`;
      ctx.fill();
    }
  };

  drawCurve(a31, '#72d3c1', 0.14);
  if (b31) {
    drawCurve(b31, '#ff8b51', 0);
    let sumAbs = 0;
    let cnt = 0;
    for (let i = 0; i < a31.length; i++) {
      if (Number.isFinite(a31[i]) && Number.isFinite(b31[i])) {
        sumAbs += Math.abs(b31[i] - a31[i]);
        cnt++;
      }
    }
    $('#bands31Info').textContent = `31-Band 평균 Δ ${cnt ? (sumAbs / cnt).toFixed(2) : '0.00'} dB`;
  } else {
    $('#bands31Info').textContent = 'Original 31-Band 계측 완료';
  }
}

// --- Render Telemetry, Quality Gate, D01-D12 ---
function renderMetrics() {
  const a = state.initialAnalysis?.analysis;
  const b = state.restoreResult?.finalAnalysis?.analysis;
  const tbody = $('#tblMetrics tbody');
  if (!a) {
    tbody.innerHTML = '<tr><td colspan="4" class="lab-empty">음원을 분석하면 계측값이 표시돼요.</td></tr>';
    return;
  }
  const f = (v, d = 2, u = '') => (Number.isFinite(v) ? `${v.toFixed(d)}${u}` : '—');
  const dlt = (v1, v2, d = 2, u = '') => {
    if (!Number.isFinite(v1) || !Number.isFinite(v2)) return '—';
    const z = v2 - v1;
    return `${z >= 0 ? '+' : ''}${z.toFixed(d)}${u}`;
  };
  const rows = [
    ['LUFS-I', f(a.dynamics.integratedLufs, 2, ' LUFS'), b ? f(b.dynamics.integratedLufs, 2, ' LUFS') : '—', b ? dlt(a.dynamics.integratedLufs, b.dynamics.integratedLufs, 2, ' LU') : '—'],
    ['True Peak (4×)', f(a.dynamics.truePeakDbtp, 2, ' dBTP'), b ? f(b.dynamics.truePeakDbtp, 2, ' dBTP') : '—', b ? dlt(a.dynamics.truePeakDbtp, b.dynamics.truePeakDbtp, 2, ' dB') : '—'],
    ['LRA · PLR', `${f(a.dynamics.lraLu, 2)} / ${f(a.dynamics.plrDb, 2)}`, b ? `${f(b.dynamics.lraLu, 2)} / ${f(b.dynamics.plrDb, 2)}` : '—', b ? dlt(a.dynamics.plrDb, b.dynamics.plrDb, 2, ' dB') : '—'],
    ['Crest (Median)', f(a.dynamics.medianCrestDb, 2, ' dB'), b ? f(b.dynamics.medianCrestDb, 2, ' dB') : '—', b ? dlt(a.dynamics.medianCrestDb, b.dynamics.medianCrestDb, 2, ' dB') : '—'],
    ['Clip Runs / Rails', `${a.time.clipping.totalRuns} / ${a.time.clipping.railSamples}`, b ? `${b.time.clipping.totalRuns} / ${b.time.clipping.railSamples}` : '—', b ? dlt(a.time.clipping.railSamples, b.time.clipping.railSamples, 0) : '—'],
    ['Clicks (D10)', String(a.time.discontinuities.count), b ? String(b.time.discontinuities.count) : '—', b ? dlt(a.time.discontinuities.count, b.time.discontinuities.count, 0) : '—'],
    ['Sub Corr (<120Hz)', f(a.stereo.bands.sub.correlation, 3), b ? f(b.stereo.bands.sub.correlation, 3) : '—', b ? dlt(a.stereo.bands.sub.correlation, b.stereo.bands.sub.correlation, 3) : '—'],
    ['Mono Loss', f(a.stereo.monoLossDb, 2, ' dB'), b ? f(b.stereo.monoLossDb, 2, ' dB') : '—', b ? dlt(a.stereo.monoLossDb, b.stereo.monoLossDb, 2, ' dB') : '—'],
    ['HF Flutter Std', f(a.stereo.hfFlutter.corrStd, 3), b ? f(b.stereo.hfFlutter.corrStd, 3) : '—', b ? dlt(a.stereo.hfFlutter.corrStd, b.stereo.hfFlutter.corrStd, 3) : '—'],
    ['GCC-PHAT Delay', `${f(a.stereo.subDelay?.delayMs, 2, ' ms')} (c=${f(a.stereo.subDelay?.confidence, 2)})`, b ? `${f(b.stereo.subDelay?.delayMs, 2, ' ms')} (c=${f(b.stereo.subDelay?.confidence, 2)})` : '—', b ? dlt(Math.abs(a.stereo.subDelay?.delayMs ?? 0), Math.abs(b.stereo.subDelay?.delayMs ?? 0), 2, ' ms') : '—'],
    ['Comb Prominence', `${f(a.spectral.combArtifacts.prominenceDb, 1, ' dB')} (${f(a.spectral.combArtifacts.score, 2)})`, b ? `${f(b.spectral.combArtifacts.prominenceDb, 1, ' dB')} (${f(b.spectral.combArtifacts.score, 2)})` : '—', b ? dlt(a.spectral.combArtifacts.prominenceDb, b.spectral.combArtifacts.prominenceDb, 1, ' dB') : '—'],
    ['D02c Mod Rough', f(a.timeFreq.hfModulation?.roughness, 3), b ? f(b.timeFreq.hfModulation?.roughness, 3) : '—', b ? dlt(a.timeFreq.hfModulation?.roughness, b.timeFreq.hfModulation?.roughness, 3) : '—'],
    ['HF Floor (p15)', f(a.spectral.p15HfDbfs, 1, ' dBFS'), b ? f(b.spectral.p15HfDbfs, 1, ' dBFS') : '—', b ? dlt(a.spectral.p15HfDbfs, b.spectral.p15HfDbfs, 1, ' dB') : '—'],
    ['Musical Noise (MNI)', '0.000', state.restoreResult?.qualityGate?.musicalNoise ? f(state.restoreResult.qualityGate.musicalNoise.mni, 3) : '—', '—'],
    ['Cutoff Shelf', a.spectral.bandwidthCutoff.detected ? `${a.spectral.bandwidthCutoff.cutoffHz} Hz` : 'None', b ? (b.spectral.bandwidthCutoff.detected ? `${b.spectral.bandwidthCutoff.cutoffHz} Hz` : 'None') : '—', '—'],
  ];
  tbody.innerHTML = rows.map(r => `<tr>${r.map(v => `<td>${v}</td>`).join('')}</tr>`).join('');
  $('#timingBadge').textContent = state.restoreResult
    ? `${state.restoreResult.timingMs} ms`
    : `${state.initialAnalysis.timingMs} ms`;
}

function renderQualityGate() {
  const res = state.restoreResult;
  const badge = $('#gateBadge');
  const box = $('#gateSummary');
  const list = $('#stageList');
  if (!res) {
    badge.className = 'lab-pill';
    badge.textContent = 'IDLE';
    box.textContent = '복원 실행 후 자동 검증 및 단계별 롤백 이력이 여기에 표시돼요.';
    list.innerHTML = '';
    return;
  }
  const st = res.qualityGate?.status || 'UNKNOWN';
  badge.className = 'lab-pill ' + (st === 'PASS' ? 'pass' : st === 'WARNING' ? 'warn' : st === 'FAIL' ? 'fail' : '');
  badge.textContent = `${st}${res.modified ? ' · MODIFIED' : ' · PASSTHROUGH'}`;
  if (!res.modified) {
    box.innerHTML =
      `<div>현재 조건(${res.tier === 'conservative' ? '원음 보존' : res.mode})에서는 자동 보정 기준을 넘는 결함이 없어 <b>원본과 동일(변화 0.0 dB)</b>하게 유지됐어요.</div>` +
      `<div class="rl-gate-retry"><button type="button" class="lab-btn pri sm" id="btnRetryStandard">표준 AI 정리로 체감 비교하기</button><button type="button" class="lab-btn teal sm" id="btnRetryActive">적극 복원+AI 실행</button></div>`;
    $('#btnRetryStandard')?.addEventListener('click', () => { setRestorationTier('standard'); runRestore(); });
    $('#btnRetryActive')?.addEventListener('click', () => { setRestorationTier('active'); runRestore(); });
  } else {
    box.textContent = res.qualityGate?.summary || '';
  }

  if (!res.stageReports.length) {
    list.innerHTML = '<li><div class="st-hd"><b>NO STAGE EXECUTED</b><span class="lab-pill pass">BYPASS</span></div><small>자동 보정 대상 결함이 없거나 Analysis Only 모드라 원본 파형을 그대로 보존했어요.</small></li>';
    return;
  }
  list.innerHTML = res.stageReports.map(s => {
    const cls = s.decision.startsWith('accepted') ? 'pass' : s.decision === 'rolled_back' ? 'fail' : 'amber';
    const imp = (s.targetImprovements || []).map(x => `${x.defectId}: ${x.before} → ${x.after}`).join(' · ');
    return `<li>
      <div class="st-hd"><b>${s.processorId} (${s.targetDefectIds.join(',') || 'manual'}) · str=${Math.round(s.effectiveStrength * 100)}%</b><span class="lab-pill ${cls}">${s.decision.toUpperCase()}</span></div>
      ${imp ? `<small>개선 계측: ${imp}</small>` : ''}
      ${(s.warnings || []).length ? `<small>주의: ${s.warnings.join(' / ')}</small>` : ''}
    </li>`;
  }).join('');
}

function renderDefects() {
  const det = state.initialDetection;
  const grid = $('#defectGrid');
  if (!det) {
    $('#defectSummaryBadge').textContent = '0 DETECTED';
    grid.innerHTML = '';
    return;
  }
  $('#defectSummaryBadge').textContent = `${det.summary.detectedCount} DETECTED · ${det.summary.autoEligibleCount} AUTO · ${det.summary.unknownCount} UNKNOWN`;
  grid.innerHTML = det.findings.map(f => {
    const cls = f.status === 'DETECTED' ? 'detected' : f.status === 'UNKNOWN' ? 'unknown' : '';
    const stCls = f.status === 'DETECTED' ? 'warn' : f.status === 'CLEAR' ? 'pass' : '';
    const evTxt = f.evidence.slice(0, 2).map(e => `${e.metric}=${e.value}${e.unit ? ' ' + e.unit : ''}`).join(' · ');
    const ranges = f.timeRanges || [];
    const jumpable = f.detected && ranges.length > 0;
    const worst = jumpable
      ? ranges.reduce((best, r) => ((r.score ?? 0) > (best.score ?? 0) ? r : best), ranges[0])
      : null;
    const jumpHint = worst
      ? `<div class="lab-def-jump">▶ ${fmtTime(worst.startSec)} – ${fmtTime(worst.endSec)} 구간 이동·반복 (${ranges.length}곳)</div>`
      : '';
    return `<article class="lab-def ${cls}${jumpable ? ' jumpable' : ''}"${jumpable ? ` data-defect-id="${f.defectId}" tabindex="0" role="button" aria-label="${f.defectId} 문제 구간으로 이동 및 반복"` : ''}>
      <div class="lab-def-hd"><b>${f.defectId} · ${f.observability.toUpperCase()}</b><span class="lab-pill ${stCls}">${f.status}</span></div>
      <div class="lab-def-name">${f.name}</div>
      <div class="lab-def-bars">
        <div><span>SEVERITY</span><strong>${f.severity.toFixed(2)}</strong></div>
        <div><span>CONFIDENCE (HEUR)</span><strong>${f.confidence.toFixed(2)}</strong></div>
      </div>
      <div class="lab-def-ev">${evTxt || '—'}</div>
      <div class="lab-def-alt">${f.alternativeExplanations[0] || ''}</div>
      ${jumpHint}
      <div class="lab-def-ft"><span>PROC: ${f.recommendedProcessor || 'NONE'}</span><span>AUTO: ${f.autoProcessAllowed ? 'YES' : 'NO'}</span></div>
    </article>`;
  }).join('');
}

function jumpToDefectRange(defectId) {
  if (!state.initialDetection || !state.origChannels) return;
  const f = state.initialDetection.findings.find(x => x.defectId === defectId);
  if (!f || !f.timeRanges || !f.timeRanges.length) return;
  const worst = f.timeRanges.reduce((best, r) => ((r.score ?? 0) > (best.score ?? 0) ? r : best), f.timeRanges[0]);
  const dur = durationSec();
  let a = clamp(worst.startSec, 0, dur);
  let b = clamp(worst.endSec, a, dur);
  // Pad very brief click/pre-echo ranges to a minimum 0.8s audition loop centered on the event
  if (b - a < 0.8) {
    const center = 0.5 * (a + b);
    a = clamp(center - 0.4, 0, Math.max(0, dur - 0.8));
    b = clamp(a + 0.8, a + 0.25, dur);
  }
  state.loop = { a, b };
  state.offsetSec = a;
  $('#loopInfo').textContent = `${defectId} 반복 ${fmtTime(a)} – ${fmtTime(b)}`;
  $('#playTime').textContent = `${fmtTime(a)} / ${fmtTime(dur)}`;
  syncAbButtons();
  if (state.playing) { stopAudio(false); state.offsetSec = a; startAudio(); }
  else drawWaveform();
  setStatus(`${defectId} (${f.name}) 주요 구간 ${fmtTime(a)} – ${fmtTime(b)}로 이동했어요.`);
}

function renderPrecisionCues() {
  const wrap = $('#precisionCueList');
  const badge = $('#precisionBadge');
  const btnAll = $('#btnPrecisionRepair');
  const btnBadge = $('#precBtnBadge');
  const vTxt = $('#verdictText');
  const vPill = $('#verdictPill');
  if (!wrap || !badge) return;
  const p = state.precisionScan;
  if (!p) {
    badge.className = 'lab-pill';
    badge.textContent = '0 CUES';
    if (btnBadge) btnBadge.textContent = '0 CUES';
    if (btnAll) btnAll.disabled = true;
    if (vTxt) vTxt.textContent = '음원을 불러오면 원음은 건드리지 않고 문제 구간만 자동으로 찾아요.';
    if (vPill) { vPill.className = 'lab-pill pass'; vPill.textContent = '구간 외 원음 100% 보존'; }
    wrap.innerHTML = '<div class="rl-prec-empty">음원을 분석하면 정밀 구간 청취 후보가 여기에 표시돼요.</div>';
    return;
  }
  const n = p.cues.length;
  badge.className = 'lab-pill ' + (n === 0 ? 'pass' : p.repairableCount > 0 ? 'teal' : 'amber');
  badge.textContent = n === 0
    ? '0 CUES · 양호'
    : `${n} CUES · 국소복원 ${p.repairableCount} · 확인 ${p.reviewOnlyCount}`;
  if (btnBadge) btnBadge.textContent = p.repairableCount > 0 ? `${p.repairableCount} CUES` : '0 CUES';
  if (btnAll) btnAll.disabled = state.busy || !state.origChannels || p.repairableCount === 0;
  if (!n) {
    if (vTxt) vTxt.textContent = '국소 이상 구간이 발견되지 않았어요. 원음을 그대로 유지하는 것이 가장 좋아요.';
    if (vPill) { vPill.className = 'lab-pill pass'; vPill.textContent = '원음 양호'; }
    wrap.innerHTML = '<div class="rl-prec-empty">국소 비반복 왜곡·금속성 잡음·음정 흔들림·잔향 이상이 검출되지 않았어요. 원음을 그대로 유지하는 것이 좋아요.</div>';
    return;
  }
  if (vTxt) {
    vTxt.textContent = p.repairableCount > 0
      ? `문제 구간 ${n}건을 찾았어요 (${p.repairableCount}건 국소 복원 가능 · ${p.reviewOnlyCount}건 청취 확인). 먼저 들어본 뒤 필요할 때만 복원을 누르세요.`
      : `확인 권장 구간 ${n}건을 찾았어요. 의도한 표현일 수 있어 자동 보정은 막아두었으니 먼저 들어보고 결정하세요.`;
  }
  if (vPill) {
    vPill.className = 'lab-pill ' + (p.repairableCount > 0 ? 'pass' : 'amber');
    vPill.textContent = p.repairableCount > 0 ? '구간 외 원음 100% 보존' : '직접 청취 확인 권장';
  }
  wrap.innerHTML = p.cues.map(c => {
    const cls = c.repairable ? 'repairable' : '';
    const tag = c.repairable
      ? `<span class="lab-pill teal">국소 복원 가능 · ${c.processorId}</span>`
      : `<span class="lab-pill amber">청취 확인 전용</span>`;
    const repBtn = c.repairable
      ? `<button type="button" class="lab-btn ghost sm" data-prec-repair="${c.kind}">이 구간만 복원</button>`
      : '';
    return `<div class="rl-prec-item ${cls}">
      <div class="rl-prec-main">
        <div class="rl-prec-meta">
          <span>${c.cueId}</span>
          <span>${c.kind}</span>
          <span class="rl-cue-time">${fmtTime(c.startSec)} – ${fmtTime(c.endSec)}</span>
          ${tag}
        </div>
        <p class="rl-prec-prompt">${c.prompt}</p>
      </div>
      <div class="rl-prec-acts">
        <button type="button" class="lab-btn ${c.repairable ? 'pri' : 'ghost'} sm" data-prec-listen="${c.cueId}">▶ 이 구간 반복 듣기</button>
        ${repBtn}
      </div>
    </div>`;
  }).join('');
}

function jumpToPrecisionCue(cueId) {
  const cue = state.precisionScan?.cues?.find(c => c.cueId === cueId);
  if (!cue || !state.origChannels) return;
  const dur = durationSec();
  let a = clamp(cue.listen[0], 0, dur);
  let b = clamp(cue.listen[1], a, dur);
  if (b - a < 0.8) {
    const center = 0.5 * (a + b);
    a = clamp(center - 0.4, 0, Math.max(0, dur - 0.8));
    b = clamp(a + 0.8, a + 0.25, dur);
  }
  state.loop = { a, b };
  state.offsetSec = a;
  $('#loopInfo').textContent = `${cue.cueId} (${cue.kind}) 반복 ${fmtTime(a)} – ${fmtTime(b)}`;
  $('#playTime').textContent = `${fmtTime(a)} / ${fmtTime(dur)}`;
  syncAbButtons();
  if (state.playing) { stopAudio(false); state.offsetSec = a; startAudio(); }
  else drawWaveform();
  setStatus(`${cue.cueId} (${cue.kind}) 구간 ${fmtTime(a)} – ${fmtTime(b)} 반복 청취를 준비했어요.`);
}

async function runPrecisionRepairUi(allowKinds = null) {
  if (!state.origChannels || state.busy) return;
  stopAudio(false);
  setBusy(true);
  setStatus('Web Worker에서 RL-08 국소 안전 복원 및 자동 롤백 감사 실행 중…', 15);
  try {
    const res = await runWorkerJob('precision_repair', {
      channels: state.origChannels,
      sampleRate: state.sr,
      label: state.label,
      options: allowKinds ? { allowKinds } : {},
    });
    const out = res.result;
    state.initialAnalysis = out.initialAnalysis;
    state.initialDetection = out.initialDetection;
    state.restoreResult = out;
    state.restChannels = out.channels;
    finishPreview();
    state.slotLufs.A = out.initialAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.slotLufs.B = out.finalAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.srcKey = out.modified ? 'B' : 'A';
    if (state.blind) shuffleBlind();
    const pr = out.precisionRepair;
    setStatus(
      `RL-08 국소 복원 완료 (${out.timingMs} ms) · 상태: ${pr.status} · 적용 ${pr.applied.length}건 · 롤백 ${pr.rolledBack.length}건`,
      100
    );
    renderMetrics();
    renderQualityGate();
    renderDefects();
    renderPrecisionCues();
    syncAbButtons();
    updatePlayerGains();
    drawWaveform();
    drawSpectrogram();
    drawBands31();
  } catch (e) {
    setStatus(e.message === 'cancelled' ? '국소 복원 작업을 취소했어요.' : `국소 복원 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
  }
}

function renderRuntimeReadiness(probe) {
  state.runtimeProbe = probe;
  const c = probe.capabilities;
  $('#runtimeBadge').textContent = c.webgpu.adapterAvailable ? 'WEBGPU READY' : c.wasm ? 'WASM FALLBACK' : 'JS ONLY';
  $('#runtimeBadge').className = 'lab-pill ' + (c.webgpu.adapterAvailable ? 'pass' : 'amber');
  const pills = [
    `WebWorker: ${c.webWorker ? 'OK' : 'NO'}`,
    `WebGPU: ${c.webgpu.adapterAvailable ? `OK (bind ${c.webgpu.maxStorageBufferBindingSizeMb ?? '?'} MB)` : 'NO'}`,
    `WASM SIMD: ${c.wasmSimd ? 'OK' : 'NO'}`,
    `SharedArrayBuffer: ${c.sharedArrayBuffer ? 'OK' : 'NO'}`,
    `WebCodecs: ${c.webCodecsAudio ? 'OK' : 'NO'}`,
    `Providers: ${c.recommendedExecutionProviders.join(' → ')}`,
  ];
  $('#runtimeCaps').innerHTML = pills.map(p => `<span class="lab-pill">${p}</span>`).join('');
  $('#tblNeural tbody').innerHTML = probe.models.map(m => {
    const active = m.assessment?.runnableNow;
    const tag = active ? `<span class="lab-pill pass" style="margin-right:4px">ACTIVE</span>` : '';
    return `<tr${active ? ' style="background:#0c1e22"' : ''}><td>${tag}<b>${m.name}</b><br><small style="color:#8f9bb2">${m.purpose}</small></td><td>~${m.approxSizeMb} MB</td><td>${m.assessment.blockers.slice(0, 2).join(' · ')}</td></tr>`;
  }).join('');
}

// --- Load Audio & Run Worker ---
function loadTrack(channels, sr, label) {
  stopAudio(true);
  state.origChannels = channels;
  state.restChannels = null;
  state.vocalChannels = null;
  state.instChannels = null;
  state.drumsChannels = null;
  state.bassChannels = null;
  state.otherChannels = null;
  state.isPreviewOnly = false;
  state.slotLufs.A = null;
  state.slotLufs.B = null;
  state.sr = sr;
  state.label = label;
  const loadedName = $('#loadedName');
  loadedName.textContent = label;
  loadedName.hidden = false;
  state.initialAnalysis = null;
  state.initialDetection = null;
  state.precisionScan = null;
  state.restoreResult = null;
  state.loop = null;
  state.srcKey = 'A';
  state.specMode = 'orig';
  $('#metaBadge').textContent = `${channels.length === 1 ? 'MONO' : 'STEREO'} · ${(sr / 1000).toFixed(1)} kHz · ${(channels[0].length / sr).toFixed(1)}s`;
  $('#loopInfo').textContent = '전체 재생';
  $('#playTime').textContent = `0:00.0 / ${fmtTime(durationSec())}`;
  setBusy(false);
  syncAbButtons();
  renderMetrics();
  renderQualityGate();
  renderDefects();
  renderPrecisionCues();
  renderAutoRecommendation();
  drawWaveform();
  drawSpectrogram();
  drawBands31();
  return runAnalyze();
}

async function decodeUploadedFile(file) {
  const ab = await file.arrayBuffer();
  // V0.2 P0: Sniff exact original container sample rate so 44.1 / 88.2 / 96 kHz files are NEVER silently resampled!
  const sniff = sniffAudioSampleRate(ab);
  const targetSr = sniff ? sniff.sampleRate : 48000;
  const targetCh = sniff ? sniff.channels : 2;
  const ctx = new OfflineAudioContext(targetCh, 1, targetSr);
  const buf = await ctx.decodeAudioData(ab.slice(0));
  const chs = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chs.push(buf.getChannelData(c).slice());
  return { channels: chs, sr: buf.sampleRate, label: file.name, sniffed: sniff };
}

async function runAnalyze() {
  if (!state.origChannels || state.busy) return;
  setBusy(true);
  setStatus('Web Worker에서 다중 도메인 음향 분석 중…', 20);
  try {
    const res = await runWorkerJob('analyze', {
      channels: state.origChannels,
      sampleRate: state.sr,
      label: state.label,
    });
    state.initialAnalysis = res.analysis;
    state.initialDetection = res.detection;
    state.precisionScan = res.precision || null;
    state.slotLufs.A = res.analysis?.analysis?.dynamics?.integratedLufs ?? null;
    const pCnt = state.precisionScan ? state.precisionScan.cues.length : 0;
    setStatus(`분석 완료 (${res.analysis.timingMs} ms) · 검출 ${res.detection.summary.detectedCount}건 · 정밀 구간 ${pCnt}건`, 100);
    renderMetrics();
    renderDefects();
    renderPrecisionCues();
    renderAutoRecommendation();
    drawWaveform();
    drawBands31();
    syncAbButtons();
    updatePlayerGains();
  } catch (e) {
    setStatus(e.message === 'cancelled' ? '분석을 취소했어요.' : `분석 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
  }
}

async function runNeuralHybridRestore(overrideOpts = null) {
  if (!state.origChannels || state.busy) return;
  stopAudio(false);
  setBusy(true);
  const mode = currentMode();
  const neuralStrength = overrideOpts?.neuralStrength ?? ((+$('#rngN01').value || 65) / 100);
  const vocalStrength = overrideOpts?.vocalStrength ?? ((+$('#rngN02')?.value || 60) / 100);
  const enableSpecN01 = overrideOpts?.enableSpecN01 !== undefined ? overrideOpts.enableSpecN01 : true;
  const enableVocalN02 = overrideOpts?.enableVocalN02 !== undefined ? overrideOpts.enableVocalN02 : Boolean($('#chkN02')?.checked);
  const modelId = overrideOpts?.modelId || 'ms-restorer-specnet-v3';
  setStatus(`Web Worker에서 V0.5 AI 하이브리드(V0.2 DSP + ONNX) 실행 중…`, 10);
  try {
    const res = await runWorkerJob('restore_neural', {
      channels: state.origChannels,
      sampleRate: state.sr,
      label: state.label,
      options: {
        dspMode: overrideOpts?.dspMode || (mode === 'analysis_only' ? 'conservative' : mode),
        modules: overrideOpts?.modules || readManualModules(),
        neuralStrength,
        vocalStrength,
        enableSpecN01,
        enableVocalN02,
        modelId,
        enableBwe: overrideOpts?.enableBwe !== false,
        cutoffHz: overrideOpts?.cutoffHz || null,
        lockWidth: Boolean(overrideOpts?.lockWidth),
      },
    });
    const out = res.result;
    state.initialAnalysis = out.initialAnalysis;
    state.initialDetection = out.initialDetection;
    state.restoreResult = out;
    state.restChannels = out.channels;
    finishPreview();
    state.slotLufs.A = out.initialAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.slotLufs.B = out.finalAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.srcKey = out.modified ? 'B' : 'A';
    if (state.blind) shuffleBlind();
    const ns = out.neuralStats;
    const vs = out.vocalStats;
    const parts = [];
    if (vs) parts.push(`N02-Vocal(${vs.provider.toUpperCase()}) ${vs.inferMs}ms (${vs.realtimeFactor}×RT)`);
    if (ns) parts.push(`N01-Spec(${ns.provider.toUpperCase()}) ${ns.inferMs}ms (${ns.realtimeFactor}×RT${ns.bweApplied ? ` · BWE>${ns.bweCutoffHz}Hz` : ''})`);
    const nTxt = parts.length ? ` · ${parts.join(' + ')}` : '';
    setStatus(`AI 하이브리드 완료 (${out.timingMs} ms${nTxt}) · Quality Gate: ${out.qualityGate.status}`, 100);
    renderMetrics();
    renderQualityGate();
    renderDefects();
    syncAbButtons();
    updatePlayerGains();
    drawWaveform();
    drawSpectrogram();
    drawBands31();
  } catch (e) {
    setStatus(e.message === 'cancelled' ? 'AI 하이브리드 작업을 취소했어요.' : `AI 하이브리드 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
  }
}

function planWithDirector(promptOverride = null) {
  if (!state.initialAnalysis || !state.initialDetection) return null;
  const text = promptOverride !== null ? promptOverride : directorPrompt($('#directorInput').value);
  const plan = planRestorationDirective(text, state.initialAnalysis, state.initialDetection);
  state.lastDirectorPlan = plan;
  const box = $('#directorPlanBox');
  box.hidden = false;
  const locksOn = Object.entries(plan.locks).filter(([, v]) => v).map(([k]) => k.toUpperCase());
  box.innerHTML =
    `<b>${plan.summary}</b>` +
    (locksOn.length ? ` · 잠금: <b>${locksOn.join(', ')}</b>` : '') +
    (plan.rationale.length ? `<br>• ${plan.rationale.join('<br>• ')}` : '') +
    (plan.honestWarnings.length ? `<small>※ ${plan.honestWarnings.join(' / ')}</small>` : '');
  // Sync sliders/checkboxes visually to reflect the planned recipe
  for (const row of $$('#moduleList .lab-mod')) {
    const id = row.dataset.proc;
    if (id === 'N01') {
      row.querySelector('input[type=checkbox]').checked = plan.neural.enabled;
      const pct = Math.round(plan.neural.strength * 100);
      row.querySelector('input[type=range]').value = pct;
      row.querySelector('output').textContent = `${pct}%`;
    } else if (id === 'N02') {
      row.querySelector('input[type=checkbox]').checked = Boolean(plan.neural.vocalEnabled);
      const pct = Math.round((plan.neural.vocalStrength || 0.6) * 100);
      row.querySelector('input[type=range]').value = pct;
      row.querySelector('output').textContent = `${pct}%`;
    } else if (plan.modules[id]) {
      row.querySelector('input[type=checkbox]').checked = plan.modules[id].enabled;
      const pct = Math.round(plan.modules[id].strength * 100);
      row.querySelector('input[type=range]').value = pct;
      row.querySelector('output').textContent = `${pct}%`;
    }
  }
  return plan;
}

async function runWithDirector(promptOverride = null) {
  const plan = planWithDirector(promptOverride);
  if (!plan) return;
  if (plan.actionMode === 'passthrough') {
    setStatus(plan.summary, 100);
    return;
  }
  if (plan.neural.enabled || plan.neural.vocalEnabled) {
    return runNeuralHybridRestore({
      dspMode: 'manual',
      modules: plan.modules,
      enableSpecN01: plan.neural.enabled,
      neuralStrength: plan.neural.strength,
      enableVocalN02: Boolean(plan.neural.vocalEnabled),
      vocalStrength: plan.neural.vocalStrength || 0.60,
      modelId: plan.neural.modelId,
      enableBwe: plan.neural.enableBwe,
      cutoffHz: plan.neural.cutoffHz,
      lockWidth: plan.neural.lockWidth,
    });
  }
  // Pure DSP tailored recipe via manual mode
  stopAudio(false);
  setBusy(true);
  setStatus('AI 디렉터 맞춤 DSP 레시피 실행 중…', 15);
  try {
    const res = await runWorkerJob('restore', {
      channels: state.origChannels,
      sampleRate: state.sr,
      label: state.label,
      options: { mode: 'manual', modules: plan.modules },
    });
    const out = res.result;
    state.restoreResult = out;
    state.restChannels = out.channels;
    state.vocalChannels = state.instChannels = null;
    state.drumsChannels = state.bassChannels = state.otherChannels = null;
    finishPreview();
    state.slotLufs.B = out.finalAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.srcKey = out.modified ? 'B' : 'A';
    if (plan.modules.R01.metalOnly && !out.modified) {
      setStatus(displayPrompt('안전하게 줄일 수 있는 떨림이 없어 원음을 유지했어요.'), 100);
    } else setStatus(`AI 디렉터 DSP 복원 완료 (${out.timingMs} ms) · Quality Gate: ${out.qualityGate.status}`, 100);
    renderMetrics();
    renderQualityGate();
    renderDefects();
    syncAbButtons();
    updatePlayerGains();
    drawWaveform();
    drawSpectrogram();
    drawBands31();
  } catch (e) {
    setStatus(`디렉터 실행 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
  }
}

const TIER_COPY = {
  conservative: {
    badge: '약하게 · 원음',
    title: '원음 보존 복원 시작',
    tag: '은은한 정리',
    sub: '원곡 뉘앙스를 최대한 지키면서 거슬리는 잡음·잔향만 부드럽게 덜어내요',
  },
  standard: {
    badge: '표준 · 추천',
    title: 'AI 안전 복원 시작',
    tag: '확실한 체감',
    sub: '보컬 근접감·타격감·배음을 실녹음처럼 생생하게 살려요',
  },
  active: {
    badge: '강하게 · 최대',
    title: '강력 AI 복원 시작',
    tag: '최대 체감',
    sub: '심한 AI 잔향·쇳소리를 깊게 정리하고 타격감·무대를 확 살려요',
  },
};

function setRestorationTier(tier) {
  const t = TIER_COPY[tier] ? tier : 'standard';
  state.tier = t;
  const c = TIER_COPY[t];
  $$('#tierSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tier === t)));
  if ($('#modeBadge')) $('#modeBadge').textContent = c.badge;
  if ($('#restoreCtaTitle')) $('#restoreCtaTitle').textContent = c.title;
  if ($('#restoreCtaBadge')) $('#restoreCtaBadge').textContent = c.tag;
  if ($('#restoreCtaSub')) $('#restoreCtaSub').textContent = c.sub;
  // Reset pro drawer mode back to conservative when user picks a main tier
  const consRadio = document.querySelector('input[name=labMode][value=conservative]');
  if (consRadio) consRadio.checked = true;
}

// User-selected loops remain active when a full render replaces the preview.
function finishPreview(){
  state.isPreviewOnly=false;
  if(!state.loop?.preview)return;
  state.loop=null;
  state.offsetSec=0;
  $('#loopInfo').textContent='전체 재생';
  $('#playTime').textContent='0:00.0 / '+fmtTime(durationSec());
}

async function runQuickPreview() {
  if (!state.origChannels || state.busy) return;
  stopAudio(false);
  setBusy(true);
  const tier = state.tier === 'conservative' ? 'standard' : (state.tier || 'standard');
  const stemMode = Boolean($('#chkStemMode')?.checked);
  const lifeMode = Boolean($('#chkLifeMode')?.checked ?? true);
  const focus = state.focus || 'studio_life';
  const modeLabel = stemMode ? `V1.0 3-스템${lifeMode ? '+실녹음생동감' : ''}(${focus})` : 'V1.0 HYBRID';
  setStatus(`5초 핵심 구간 고속 미리듣기 생성 중 (${tier === 'active' ? '강하게' : '표준'} · ${modeLabel})…`, 30);
  try {
    const res = await runWorkerJob(stemMode ? 'preview_stem' : 'preview_phase_a', {
      channels: state.origChannels,
      sampleRate: state.sr,
      label: state.label,
      options: { tier, focus, lifeMode, revision: 3 },
    });
    const out = res.result;
    const startSec = out.startSec || 0;
    const at = Math.round(startSec * state.sr);
    const clipLen = out.channels[0].length;
    const previewDuration=(clipLen/state.sr).toFixed(1);
    const endSec = Math.min(durationSec(), (at + clipLen) / state.sr);
    const spliceInto = (srcArr, baseArr) => baseArr.map((orig, c) => {
      const buf = orig ? orig.slice() : new Float32Array(state.origChannels[c].length);
      const src = srcArr[c];
      const n = Math.min(src.length, Math.max(0, buf.length - at));
      buf.set(src.subarray(0, n), at);
      return buf;
    });
    state.restChannels = spliceInto(out.channels, state.origChannels);
    state.vocalChannels = out.vocalChannels ? spliceInto(out.vocalChannels, state.origChannels.map(() => null)) : null;
    state.instChannels = out.instChannels ? spliceInto(out.instChannels, state.origChannels.map(() => null)) : null;
    state.drumsChannels = null;
    state.bassChannels = null;
    state.otherChannels = null;
    state.isPreviewOnly = true;
    state.slotLufs.B = state.slotLufs.A;
    state.loop = { a: startSec, b: endSec, preview:true };
    state.offsetSec = startSec;
    state.srcKey = out.modified ? 'B' : 'A';
    $('#loopInfo').textContent = `${previewDuration}s · 미리듣기 반복 ${fmtTime(startSec)} – ${fmtTime(endSec)}`;
    $('#playTime').textContent = `${fmtTime(startSec)} / ${fmtTime(durationSec())}`;
    const box = $('#gateSummary');
    if (box) {
      const stemInfo = out.stats?.processor?.startsWith('S01_STEM')
        ? ` · 보컬 ${out.stats.meanVocalMaskPct}% · WPE 잔향 -${out.stats.meanWpeSubDb ?? 0}dB · 거침 -${out.stats.peakVocalHarshCutDb}dB · 반주 포켓 -${out.stats.peakInstPocketDb}dB`
        : '';
      box.textContent = `${previewDuration}s · 미리듣기 준비 완료 (${out.timingMs.toFixed(0)} ms · ${modeLabel}${stemInfo}). [Space] 재생 후 A 원본 / B 복원본 / Δ 차이만 / 보컬만 / 반주만을 바로 비교하세요.`;
    }
    const gBadge = $('#gateBadge');
    if (gBadge) {
      gBadge.className = 'lab-pill teal';
      gBadge.textContent = `PREVIEW · ${out.timingMs.toFixed(0)}ms`;
    }
    setStatus(
      `${previewDuration}s · 미리듣기 준비 완료 (${out.timingMs.toFixed(0)} ms · ${modeLabel}) · ${fmtTime(startSec)}–${fmtTime(endSec)} 반복 설정됨 · [Space]로 비교하세요!`,
      100
    );
    syncAbButtons();
    updatePlayerGains();
    drawWaveform();
  } catch (e) {
    setStatus(e.message === 'cancelled' ? '미리듣기를 취소했어요.' : `미리듣기 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
  }
}

async function runRestore() {
  if (currentMode() === 'manual' && ($('#chkN01')?.checked || $('#chkN02')?.checked)) {
    return runNeuralHybridRestore({
      enableSpecN01: Boolean($('#chkN01')?.checked),
      enableVocalN02: Boolean($('#chkN02')?.checked),
    });
  }
  if (!state.origChannels || state.busy) return;
  stopAudio(false);
  setBusy(true);
  const mode = currentMode();
  const useUnified = mode === 'conservative';
  const tier = state.tier || 'standard';
  const stemMode = Boolean($('#chkStemMode')?.checked);
  const lifeMode = Boolean($('#chkLifeMode')?.checked ?? true);
  const webgpu4Stem = Boolean($('#chkWebgpu4Stem')?.checked && !$('#chkWebgpu4Stem')?.disabled);
  const focus = state.focus || 'studio_life';
  setStatus(
    useUnified
      ? `Web Worker에서 ${TIER_COPY[tier].title.replace(' 시작', '')}${webgpu4Stem && tier !== 'conservative' ? ' (WebGPU 4-스템 DAW v3)' : stemMode && tier !== 'conservative' ? ` (3-스템${lifeMode ? '+DAW L01~L04' : ''})` : ''} 실행 중…`
      : `Web Worker에서 복원 오케스트레이터 실행 중 (${mode})…`,
    15
  );
  try {
    const res = useUnified
      ? await runWorkerJob('restore_unified', {
          channels: state.origChannels,
          sampleRate: state.sr,
          label: state.label,
          options: { tier, stemMode, lifeMode, webgpu4Stem, focus },
        })
      : await runWorkerJob('restore', {
          channels: state.origChannels,
          sampleRate: state.sr,
          label: state.label,
          options: { mode, modules: readManualModules() },
        });
    const out = res.result;
    state.initialAnalysis = out.initialAnalysis;
    state.initialDetection = out.initialDetection;
    state.restoreResult = out;
    state.restChannels = out.channels;
    state.vocalChannels = out.vocalChannels || null;
    state.instChannels = out.instChannels || null;
    state.drumsChannels = out.drumsChannels || null;
    state.bassChannels = out.bassChannels || null;
    state.otherChannels = out.otherChannels || null;
    if (out.usedWebgpu4Stem) refreshWebgpu4Status();
labStatEvent('view', 1);
    finishPreview();
    state.slotLufs.A = out.initialAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.slotLufs.B = out.finalAnalysis?.analysis?.dynamics?.integratedLufs ?? null;
    state.srcKey = out.modified ? 'B' : 'A';
    if (state.blind) shuffleBlind();
    const st = out.stemStats;
    const r7 = out.r07Stats;
    const detailNote = st
      ? ` · 보컬 ${st.meanVocalMaskPct}% · WPE -${st.meanWpeSubDb ?? 0}dB · 거침 -${st.peakVocalHarshCutDb}dB · 포켓 -${st.peakInstPocketDb}dB`
      : r7 && r7.revision === 3
        ? ` · 공진 최대 -${r7.peakCutDb}dB · 잔향 -${r7.peakTailCutDb}dB · 에어 ${r7.R09AirBins}빈`
        : '';
    setStatus(
      `복원 완료 (${out.timingMs} ms) · Quality Gate: ${out.qualityGate.status}${out.modified ? detailNote : ' (변화 0.0 dB · 원본 유지)'}`,
      100
    );
    renderMetrics();
    renderQualityGate();
    renderDefects();
    syncAbButtons();
    updatePlayerGains();
    drawWaveform();
    drawSpectrogram();
    drawBands31();
  } catch (e) {
    setStatus(e.message === 'cancelled' ? '복원 작업을 취소했어요.' : `복원 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
  }
}

function shuffleBlind() {
  const swap = Math.random() >= 0.5;
  state.blindMap = swap ? { A: 'B', B: 'A' } : { A: 'A', B: 'B' };
  state.blindRevealed = false;
  $('#blindNote').hidden = false;
  $('#blindNote').textContent = '블라인드 비교 활성화: X와 Y 중 어느 쪽이 원본/복원본인지 숨겨져 있어요. 음량 매칭 상태로 비교한 뒤 [정답 공개]를 눌러 확인하세요.';
}

// --- Report Builders ---
function buildMarkdownReport() {
  const a = state.initialAnalysis;
  const d = state.initialDetection;
  const r = state.restoreResult;
  const lines = [
    `# MASTER STUDIO® RESTORATION LAB REPORT`,
    `- Track: ${state.label}`,
    `- Sample Rate: ${state.sr} Hz · Channels: ${state.origChannels.length}`,
    `- Mode: ${r ? r.mode : 'analysis_only'}`,
    `- Confidence Kind: heuristic (not statistically calibrated probability)`,
    `- Disclaimer: Acoustic anomaly detection does not prove AI generation; lost source information cannot be exactly recovered.`,
    ``,
    `## Metrics (Original -> Restored)`,
    `- LUFS-I: ${a.analysis.dynamics.integratedLufs} -> ${r ? r.finalAnalysis.analysis.dynamics.integratedLufs : 'N/A'}`,
    `- True Peak: ${a.analysis.dynamics.truePeakDbtp} -> ${r ? r.finalAnalysis.analysis.dynamics.truePeakDbtp : 'N/A'} dBTP`,
    `- Clipping Runs / Rails: ${a.analysis.time.clipping.totalRuns}/${a.analysis.time.clipping.railSamples} -> ${r ? `${r.finalAnalysis.analysis.time.clipping.totalRuns}/${r.finalAnalysis.analysis.time.clipping.railSamples}` : 'N/A'}`,
    `- Sub Phase Corr (<120Hz): ${a.analysis.stereo.bands.sub.correlation} -> ${r ? r.finalAnalysis.analysis.stereo.bands.sub.correlation : 'N/A'}`,
    `- Mono Loss: ${a.analysis.stereo.monoLossDb} -> ${r ? r.finalAnalysis.analysis.stereo.monoLossDb : 'N/A'} dB`,
    ``,
    `## Defect Findings (D01-D12)`,
    ...d.findings.map(f => `- ${f.defectId} ${f.name} [${f.status} / ${f.observability}] sev=${f.severity} conf=${f.confidence}(heur) auto=${f.autoProcessAllowed}`),
    ``,
    `## Quality Gate & Stage Audit`,
    r ? `- Status: ${r.qualityGate.status} (modified=${r.modified}) — ${r.qualityGate.summary}` : '- Not run',
    ...(r?.stageReports || []).map(s => `  - ${s.processorId}: ${s.decision} (str=${s.effectiveStrength}, gate=${s.gateStatus})`),
  ];
  if (state.evaluations.length) {
    lines.push('', '## Listening Evaluations', ...state.evaluations.map(e => `- [${e.at}] overall=${e.overall} vocal=${e.vocal} punch=${e.punch} clarity=${e.clarity} memo="${e.memo}"`));
  }
  return lines.join('\n');
}

function downloadBlob(filename, data, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const LAB_STATS_BASE = (() => {
  try { return (window.MS_AI_URL || localStorage.getItem('masterroom.aiUrl') || 'https://masterstudio-ai.shinil5858.workers.dev').replace(/\/$/, ''); }
  catch (_) { return 'https://masterstudio-ai.shinil5858.workers.dev'; }
})();
function labStatEvent(ev, count = 1) {
  try {
    if (!/^https?:/.test(location.protocol)) return;
    fetch(`${LAB_STATS_BASE}/stats/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ev, page: 'lab', count }),
      keepalive: true,
    }).catch(() => {});
  } catch (_) {}
}
function labShowThanksToast() {
  try {
    if (sessionStorage.getItem('ms_tk_shown') || document.getElementById('msLabThanksToast')) return;
    sessionStorage.setItem('ms_tk_shown', '1');
    const d = document.createElement('div');
    d.id = 'msLabThanksToast';
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:99990;display:flex;align-items:center;gap:12px;max-width:min(460px,calc(100vw - 32px));padding:11px 14px;border-radius:8px;background:#09090b;border:1px solid rgba(232,184,86,.45);box-shadow:0 16px 40px rgba(0,0,0,.72);font:500 12.5px/1.45 "SUIT Variable",sans-serif;color:#dedad2';
    d.innerHTML = '<span><b style="color:#fce19b">복원 파일 저장 완료</b> · 무료로 운영되는 스튜디오예요.</span><a href="../../#board-supporters" style="color:#f7d27e;font-weight:700;text-decoration:none;white-space:nowrap;padding:4px 9px;border-radius:4px;border:1px solid rgba(232,184,86,.4);background:rgba(232,184,86,.1)">응원 · 명판</a><button type="button" aria-label="닫기" style="border:0;background:transparent;color:#8a909e;cursor:pointer;font-size:15px;padding:0 2px">×</button>';
    d.querySelector('button').onclick = () => d.remove();
    document.body.appendChild(d);
    setTimeout(() => { if (d.isConnected) d.remove(); }, 11000);
  } catch (_) {}
}
function labStatDownload(fmt = 'wav') {
  labShowThanksToast();
  try {
    if (!/^https?:/.test(location.protocol)) return;
    fetch(`${LAB_STATS_BASE}/stats/hit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'lab_export', format: fmt, source: 'lab' }),
      keepalive: true,
    }).catch(() => {});
  } catch (_) {}
}

// --- Event Wiring ---
const dropZone = $('#dropZone');
dropZone.addEventListener('click', () => $('#fileInput').click());
dropZone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag'));
dropZone.addEventListener('drop', async e => {
  e.preventDefault(); dropZone.classList.remove('drag');
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  labStatEvent('upload', 1);
  try {
    const dec = await decodeUploadedFile(f);
    loadTrack(dec.channels, dec.sr, dec.label);
  } catch (err) { setStatus(`디코딩 실패: ${err.message}`, 0); }
});
$('#fileInput').addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  labStatEvent('upload', 1);
  try {
    const dec = await decodeUploadedFile(f);
    loadTrack(dec.channels, dec.sr, dec.label);
  } catch (err) { setStatus(`디코딩 실패: ${err.message}`, 0); }
  e.target.value = '';
});

for (const [id, key, slotChar] of [['#fileC', 'cChannels', 'C'], ['#fileD', 'dChannels', 'D']]) {
  $(id).addEventListener('change', async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dec = await decodeUploadedFile(f);
      state[key] = dec.channels;
      state.slotLufs[slotChar] = null;
      syncAbButtons();
      setStatus(`${slotChar} 슬롯 음량(BS.1770-4) 계측 중…`);
      const ldRes = await runWorkerJob('loudness', { channels: dec.channels, sampleRate: dec.sr });
      state.slotLufs[slotChar] = ldRes.loudness?.integratedLufs ?? null;
      updatePlayerGains();
      const lTxt = Number.isFinite(state.slotLufs[slotChar]) ? ` · ${state.slotLufs[slotChar]} LUFS` : '';
      setStatus(`${slotChar === 'C' ? 'C (Master Only)' : 'D (Restored+Master)'} 슬롯에 '${f.name}' 로드 완료 (${dec.sr / 1000} kHz${lTxt}).`);
    } catch (err) { setStatus(`슬롯 로드 실패: ${err.message}`, 0); }
    e.target.value = '';
  });
}

$$('[data-fixture]').forEach(btn => btn.addEventListener('click', () => {
  const k = btn.dataset.fixture;
  const base = makeCleanMusicalMix(48000, 6);
  if (k === 'clean') loadTrack(base.channels, base.sampleRate, 'fixture_clean_mix');
  else if (k === 'multi') {
    const fx = injectClipping(injectCombArtifacts(injectLowPhaseInversion(base), 800, 0.032), 1.72);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D09_D07_D02b_combined');
  } else if (k === 'flutter') {
    const fx = injectHfPhaseFlutter(base);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D08_hf_flutter');
  } else if (k === 'noise') {
    const fx = injectNoiseContamination(base, 0.018, 0.025);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D12_hiss_hum');
  } else if (k === 'mod') {
    const fx = injectMetallicModulation(base, 32, 0.78, 1.6, 4.4);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D02c_metallic_mod');
  } else if (k === 'delay') {
    const fx = injectFractionalPhaseDelay(base, 1.25);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D07_delay_1.25ms');
  } else if (k === 'cutoff') {
    const fx = injectBandwidthCutoff(base, 12500);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D02a_cutoff_12.5kHz');
  } else if (k === 'flat') {
    const fx = injectDynamicFlattening(base);
    loadTrack(fx.channels, fx.sampleRate, 'fixture_D05_flattened');
  }
}));

// Clickable D01-D12 defect cards -> jump playhead & loop worst timeRange
$('#defectGrid').addEventListener('click', e => {
  const card = e.target.closest('.lab-def.jumpable');
  if (card?.dataset?.defectId) jumpToDefectRange(card.dataset.defectId);
});
$('#defectGrid').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest('.lab-def.jumpable');
  if (card?.dataset?.defectId) {
    e.preventDefault();
    jumpToDefectRange(card.dataset.defectId);
  }
});

$$('input[name=labMode]').forEach(r => r.addEventListener('change', () => {
  const m = currentMode();
  $('#modeBadge').textContent = m.toUpperCase().replace('_', ' ');
  $('#moduleList').style.opacity = m === 'manual' ? '1' : '.68';
}));
$$('#moduleList .lab-mod input[type=range]').forEach(rng => rng.addEventListener('input', () => {
  rng.nextElementSibling.textContent = `${rng.value}%`;
}));

$$('#tierSeg button').forEach(btn => btn.addEventListener('click', () => {
  setRestorationTier(btn.dataset.tier);
}));

$$('#focusSeg button').forEach(btn => btn.addEventListener('click', () => {
  state.focus = btn.dataset.focus || 'studio_life';
  $$('#focusSeg button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  if ($('#chkStemMode') && !$('#chkStemMode').checked) $('#chkStemMode').checked = true;
}));

$('#btnApplyRec')?.addEventListener('click', () => {
  const rec = state.lastRec;
  if (!rec) return;
  setRestorationTier(rec.tier);
  const uiFocus = rec.focus === 'balanced' ? 'studio_life' : rec.focus;
  state.focus = uiFocus;
  $$('#focusSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.focus === uiFocus)));
  if ($('#chkStemMode') && rec.tier !== 'conservative') $('#chkStemMode').checked = true;
  setStatus(`추천 설정 적용 완료: ${rec.tierLabel} · ${rec.focusLabel} (복원 시작 버튼을 누르세요)`, 100);
});

$('#btnAnalyze').addEventListener('click', runAnalyze);
$('#btnRestore').addEventListener('click', runRestore);
$('#btnQuickPreview')?.addEventListener('click', runQuickPreview);
$('#btnNeuralRestore').addEventListener('click', () => runNeuralHybridRestore());
$('#btnPlanDirector')?.addEventListener('click', () => planWithDirector());
$('#btnRunDirector')?.addEventListener('click', () => runWithDirector());
$('#btnPrecisionRepair')?.addEventListener('click', () => runPrecisionRepairUi());
$('#precisionCueList')?.addEventListener('click', e => {
  const listenBtn = e.target.closest('[data-prec-listen]');
  if (listenBtn) { jumpToPrecisionCue(listenBtn.dataset.precListen); return; }
  const repBtn = e.target.closest('[data-prec-repair]');
  if (repBtn) runPrecisionRepairUi([repBtn.dataset.precRepair]);
});
$$('.lab-chip[data-dir]').forEach(ch => ch.addEventListener('click', () => {
  $('#directorInput').value = displayPrompt(ch.dataset.dir);
  if (state.initialDetection) planWithDirector(ch.dataset.dir);
}));
$('#btnCancel').addEventListener('click', () => {
  if (state.worker) state.worker.postMessage({ id: state.jobId, cmd: 'cancel' });
  setBusy(false);
  setStatus('작업을 취소했어요.', 0);
});

$('#btnPlay').addEventListener('click', () => { if (state.playing) stopAudio(false); else startAudio(); });
$$('#abGroup button').forEach(btn => btn.addEventListener('click', () => {
  if (btn.disabled) return;
  state.srcKey = btn.dataset.src;
  syncAbButtons();
  updatePlayerGains();
}));
$('#chkMatch').addEventListener('change', () => {
  if (state.playing && state.srcKey === 'DIFF') {
    const p = curPlaySec();
    stopAudio(false);
    state.offsetSec = p;
    startAudio();
  } else {
    updatePlayerGains();
  }
});

// Spacebar global Play / Pause shortcut (ignores text inputs so typing stays natural)
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  const el = e.target;
  const tag = el?.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
  if (tag === 'INPUT' || tag === 'SUMMARY' || el.closest('dialog') || el.matches('.rl-step,#labLang,#rlDetail') || el.closest('#rlMonitor')) return;
  if (!state.origChannels) return;
  e.preventDefault();
  if (state.playing) stopAudio(false);
  else startAudio();
});
$('#chkMono').addEventListener('change', () => {
  if (state.playing) { const p = curPlaySec(); stopAudio(false); state.offsetSec = p; startAudio(); }
});
$('#chkBlind').addEventListener('change', () => {
  state.blind = $('#chkBlind').checked;
  if (state.blind) shuffleBlind();
  else $('#blindNote').hidden = true;
  syncAbButtons();
  updatePlayerGains();
});
$('#btnReveal').addEventListener('click', () => {
  state.blindRevealed = true;
  $('#blindNote').hidden = false;
  $('#blindNote').textContent = `정답 공개: X = ${state.blindMap.A === 'A' ? 'Original (원본)' : 'Restored (복원본)'} · Y = ${state.blindMap.B === 'A' ? 'Original (원본)' : 'Restored (복원본)'}`;
});
$('#btnClrLoop').addEventListener('click', () => {
  state.loop = null;
  $('#loopInfo').textContent = '전체 재생';
  syncAbButtons();
  if (state.playing) { const p = curPlaySec(); stopAudio(false); state.offsetSec = p; startAudio(); }
  else drawWaveform();
});

$$('#specViewSeg button').forEach(btn => btn.addEventListener('click', () => {
  if (btn.disabled) return;
  state.specMode = btn.dataset.spec;
  syncAbButtons();
  drawSpectrogram();
}));

// Waveform seek & drag-to-loop
let dragStartSec = null;
const cvWave = $('#cvWave');
cvWave.addEventListener('pointercancel',()=>{dragStartSec=null});
cvWave.addEventListener('keydown',e=>{
  if(!state.origChannels||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const min=state.loop?.a??0,max=state.loop?.b??durationSec();
  const delta=(e.shiftKey?5:.1)*(e.key==='ArrowLeft'?-1:1);
  const target=e.key==='Home'?min:e.key==='End'?max:clamp(curPlaySec()+delta,min,max);
  const resume=state.playing;
  if(resume)stopAudio(false);
  state.offsetSec=target;
  $('#playTime').textContent=fmtTime(target)+' / '+fmtTime(durationSec());
  drawWaveform();
  if(resume)startAudio();
});
cvWave.addEventListener('pointerdown', e => {
  if (!state.origChannels) return;
  const r = cvWave.getBoundingClientRect();
  dragStartSec = clamp(((e.clientX - r.left) / r.width) * durationSec(), 0, durationSec());
  cvWave.setPointerCapture(e.pointerId);
});
cvWave.addEventListener('pointerup', e => {
  if (dragStartSec === null || !state.origChannels) return;
  const r = cvWave.getBoundingClientRect();
  const endSec = clamp(((e.clientX - r.left) / r.width) * durationSec(), 0, durationSec());
  if (Math.abs(endSec - dragStartSec) >= 0.25) {
    state.loop = { a: Math.min(dragStartSec, endSec), b: Math.max(dragStartSec, endSec) };
    state.offsetSec = state.loop.a;
    $('#loopInfo').textContent = `반복 ${fmtTime(state.loop.a)} – ${fmtTime(state.loop.b)}`;
  } else {
    state.offsetSec = endSec;
  }
  dragStartSec = null;
  syncAbButtons();
  if (state.playing) { const p = state.offsetSec; stopAudio(false); state.offsetSec = p; startAudio(); }
  else {
    $('#playTime').textContent = `${fmtTime(state.offsetSec)} / ${fmtTime(durationSec())}`;
    drawWaveform();
  }
});

// Direct Lossless Handoff to Master Studio Quick Master / Pro Mastering via shared IndexedDB ('masterroom')
function exportBaseName() {
  return (state.label || '').replace(/\.(wav|mp3|flac|aiff?|m4a|aac|opus|ogg|webm|mp4)$/i, '') || 'restored';
}
async function sendRestoredToStudio(target = 'quick') {
  if (!state.restChannels || state.isPreviewOnly) return;
  const targetHash = target === 'master' ? 'master' : 'quick';
  const btnQ = $('#btnSendQuick');
  const btnP = $('#btnSendPro');
  if (btnQ) btnQ.disabled = true;
  if (btnP) btnP.disabled = true;
  setStatus(`24-bit 무손실 WAV 준비 중 → ${targetHash === 'quick' ? '퀵 마스터' : '프로 마스터링'}로 이동할게요…`, 60);
  try {
    const wavBuf = encodeWav(state.restChannels, state.sr, 'pcm24');
    const blob = new Blob([wavBuf], { type: 'audio/wav' });
    const baseName = exportBaseName();
    // Compare level-normalized upper-band power. No raw source data in the handoff.
    function highRatio(channels) {
      if (!channels || state.sr < 32000) return 0;
      const w = 2*Math.PI*12000/state.sr, c = Math.cos(w), a = Math.sin(w)*Math.SQRT1_2;
      const b = (1+c)/(2*(1+a)), a1 = -2*c/(1+a), a2 = (1-a)/(1+a);
      let total=0, high=0;
      for (const x of channels) {
        let u=0,v=0,z=0,t=0;
        for (let i=0; i<x.length; i++) {
          const y=b*x[i]+u;
          u=v-2*b*x[i]-a1*y; v=b*x[i]-a2*y;
          const h=b*y+z;
          z=t-2*b*y-a1*h; t=b*y-a2*h;
          total+=x[i]*x[i]; high+=h*h;
        }
      }
      return total>1e-8 ? high/total : 0;
    }
    const beforeHF=highRatio(state.origChannels), afterHF=highRatio(state.restChannels);
    const highLiftDb=beforeHF>1e-7 && afterHF>beforeHF ? 10*Math.log10(afterHF/beforeHF) : 0;
    const fileName = `${baseName}_restored.wav`;
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('masterroom', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put({
          blob,
          name: fileName,
          target: targetHash, highLiftDb,
          sr: state.sr,
          at: Date.now(),
        }, 'rl:handoff');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('IndexedDB write failed')); };
      };
    });
    setStatus('무손실 전송 완료 · 마스터링 화면으로 이동해요…', 100);
    window.location.href = `../../?from=lab#${targetHash}`;
  } catch (err) {
    setStatus(`마스터링 전송 실패: ${err.message}`, 0);
    syncAbButtons();
  }
}

$('#btnSendQuick')?.addEventListener('click', () => sendRestoredToStudio('quick'));
$('#btnSendPro')?.addEventListener('click', () => sendRestoredToStudio('master'));

// Exports (WAV 16/24/32f, 24-bit Lossless FLAC, & Vocal/Inst Stem WAVs)
$('#btnExportWav').addEventListener('click', () => {
  if (!state.restChannels) return;
  const fmt = $('#wavFmt').value;
  if (fmt === 'flac24') {
    const flac = encodeFlac24(state.restChannels, state.sr);
    downloadBlob(`${exportBaseName()}_24bit.flac`, flac, 'audio/flac');
    labStatDownload('flac');
    setStatus(`복원 FLAC 24-bit 무손실 파일을 저장했어요 (${(flac.byteLength / 1048576).toFixed(2)} MB).`);
  } else {
    const wav = encodeWav(state.restChannels, state.sr, fmt);
    downloadBlob(`${exportBaseName()}_${fmt}.wav`, wav, 'audio/wav');
    labStatDownload('wav');
    setStatus(`복원 WAV(${fmt})를 저장했어요 (${(wav.byteLength / 1048576).toFixed(2)} MB).`);
  }
});
$('#btnExportVocWav')?.addEventListener('click', () => {
  if (!state.vocalChannels || state.isPreviewOnly) return;
  const wav = encodeWav(state.vocalChannels, state.sr, 'pcm24');
  downloadBlob(`${exportBaseName()}_vocal_24bit.wav`, wav, 'audio/wav');
  labStatDownload('wav');
  setStatus(`분리된 보컬 스템 WAV(24-bit)를 저장했어요 (${(wav.byteLength / 1048576).toFixed(2)} MB).`);
});
$('#btnExportInstWav')?.addEventListener('click', () => {
  if (!state.instChannels || state.isPreviewOnly) return;
  const wav = encodeWav(state.instChannels, state.sr, 'pcm24');
  downloadBlob(`${exportBaseName()}_inst_24bit.wav`, wav, 'audio/wav');
  labStatDownload('wav');
  setStatus(`분리된 반주 스템 WAV(24-bit)를 저장했어요 (${(wav.byteLength / 1048576).toFixed(2)} MB).`);
});
$('#btnExportJson').addEventListener('click', () => {
  const payload = {
    label: state.label,
    initialAnalysis: state.initialAnalysis,
    initialDetection: state.initialDetection,
    precisionScan: state.precisionScan,
    restoreSummary: state.restoreResult ? {
      mode: state.restoreResult.mode,
      modified: state.restoreResult.modified,
      qualityGate: state.restoreResult.qualityGate,
      stageReports: state.restoreResult.stageReports,
      precisionRepair: state.restoreResult.precisionRepair || null,
      finalAnalysis: state.restoreResult.finalAnalysis,
      finalDetection: state.restoreResult.finalDetection,
    } : null,
    evaluations: state.evaluations,
    runtimeProbe: state.runtimeProbe,
  };
  downloadBlob(`${exportBaseName()}_report.json`, JSON.stringify(payload, null, 2), 'application/json');
  setStatus('상세 분석 JSON 보고서를 저장했어요.');
});
$('#btnExportMd').addEventListener('click', () => {
  downloadBlob(`${exportBaseName()}_report.md`, buildMarkdownReport(), 'text/markdown;charset=utf-8');
  setStatus('연구 보고서(Markdown)를 저장했어요.');
});

// Listening Evaluation Log
$('#btnSaveEval').addEventListener('click', () => {
  const entry = { at: new Date().toLocaleTimeString('en-GB',{hour12:false}), memo: $('#evalMemo').value.trim() };
  for (const sel of $$('#evalForm select')) entry[sel.dataset.ev] = sel.value;
  state.evaluations.unshift(entry);
  $('#evalMemo').value = '';
  $('#evalLog').innerHTML = state.evaluations.map(e =>
    `<div class="lab-eval-item"><b>${e.at}</b> · 선호=${e.overall} · 보컬=${e.vocal} · 타격=${e.punch} · 선명=${e.clarity} · 의도=${e.intent}${e.memo ? '<span translate="no"></span>' : ''}</div>`
  ).join('');
  $$('#evalLog .lab-eval-item').forEach((row,i)=>{
    const note=row.querySelector('span');
    if(note)note.textContent=' — '+state.evaluations[i].memo;
  });
});

// Phase 5 Synthetic Local Compute Micro-Benchmark (zero external weights, honest measured ms)
async function runLocalComputeBenchmark() {
  const box = $('#benchResult');
  const btn = $('#btnRunBench');
  btn.disabled = true;
  box.hidden = false;
  box.textContent = '브라우저 로컬 연산 벤치마크 측정 중 (JS FFT-2048 · GEMM · WASM)…';
  await new Promise(r => setTimeout(r, 20));

  // 1. JS STFT-2048 throughput (500 frames = ~5.33s audio @ 48 kHz hop=512)
  const re = new Float64Array(2048);
  const im = new Float64Array(2048);
  for (let i = 0; i < 2048; i++) re[i] = Math.sin(i * 0.13);
  const tFft0 = performance.now();
  for (let f = 0; f < 500; f++) {
    fftInPlace(re, im, false);
    fftInPlace(re, im, true);
  }
  const fftMs = performance.now() - tFft0;
  const fftRt = (5333 / Math.max(0.1, fftMs));

  // 2. JS Float32 96x96 GEMM x 12 (neural linear-layer compute proxy, ~21.2M FLOPs)
  const M = 96;
  const A = new Float32Array(M * M);
  const B = new Float32Array(M * M);
  const C = new Float32Array(M * M);
  for (let i = 0; i < M * M; i++) { A[i] = (i % 17) * 0.05; B[i] = (i % 13) * 0.04; }
  const tGemm0 = performance.now();
  for (let it = 0; it < 12; it++) {
    for (let i = 0; i < M; i++) {
      const iOff = i * M;
      for (let j = 0; j < M; j++) {
        let s = 0;
        for (let k = 0; k < M; k++) s += A[iOff + k] * B[k * M + j];
        C[iOff + j] = s;
      }
    }
  }
  const gemmMs = performance.now() - tGemm0;
  const gflops = (12 * 2 * M * M * M) / (Math.max(0.1, gemmMs) * 1e6);

  // 3. Minimal valid inline WebAssembly f32 multiply-add kernel (1M iterations)
  let wasmTxt = 'WASM unavailable';
  if (typeof WebAssembly !== 'undefined') {
    try {
      // Valid minimal WASM module exporting fmaLoop(n: i32) -> f32
      const wasmBytes = new Uint8Array([
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
        0x01, 0x06, 0x01, 0x60, 0x01, 0x7f, 0x01, 0x7d,
        0x03, 0x02, 0x01, 0x00,
        0x07, 0x0b, 0x01, 0x07, 0x66, 0x6d, 0x61, 0x4c, 0x6f, 0x6f, 0x70, 0x00, 0x00,
        0x0a, 0x2b, 0x01, 0x29, 0x01, 0x01, 0x7d,
        0x43, 0xcd, 0xcc, 0x8c, 0x3f, 0x21, 0x01,
        0x03, 0x40,
        0x20, 0x01, 0x43, 0x0a, 0xd7, 0x7f, 0x3f, 0x94, 0x43, 0x00, 0x00, 0x00, 0x38, 0x92, 0x21, 0x01,
        0x20, 0x00, 0x41, 0x01, 0x6b, 0x22, 0x00, 0x0d, 0x00,
        0x0b, 0x20, 0x01, 0x0b,
      ]);
      const { instance } = await WebAssembly.instantiate(wasmBytes);
      const tW0 = performance.now();
      const outW = instance.exports.fmaLoop(1000000);
      const wasmMs = performance.now() - tW0;
      wasmTxt = `WASM 1M FMA: ${wasmMs.toFixed(1)} ms (chk=${outW.toFixed(3)})`;
    } catch (err) {
      wasmTxt = `WASM err: ${err.message}`;
    }
  }

  const gpuTxt = state.runtimeProbe?.capabilities?.webgpu?.adapterAvailable
    ? `WebGPU: READY (bind ${state.runtimeProbe.capabilities.webgpu.maxStorageBufferBindingSizeMb ?? '?'} MB)`
    : 'WebGPU: 미지원/비활성 (WASM·JS fallback)';
  const resObj = {
    fft500Ms: +fftMs.toFixed(1),
    fftRealtimeX: +fftRt.toFixed(1),
    gemmMs: +gemmMs.toFixed(1),
    gemmGflops: +gflops.toFixed(2),
    wasmTxt,
    gpuTxt,
  };
  state.lastBench = resObj;
  box.innerHTML =
    `<b>[Phase 5 합성 로컬 벤치마크 실측]</b><br>` +
    `• JS STFT-2048 (500f / 5.3s): <b>${resObj.fft500Ms} ms</b> (${resObj.fftRealtimeX}× RT)<br>` +
    `• JS Float32 96×96 GEMM ×12: <b>${resObj.gemmMs} ms</b> (${resObj.gemmGflops} GFLOP/s)<br>` +
    `• ${wasmTxt} · ${gpuTxt}<br>` +
    `<small style="color:#8f9bb2">※ 신경망 가중치 추론이 아닌 브라우저 기초 연산 속도 측정치예요.</small>`;
  btn.disabled = false;
  return resObj;
}

// 30-Second Quick Guide Toggle & Tabbed Scope Monitor Switcher
$('#btnQuickGuide')?.addEventListener('click', () => {
  const box = $('#quickGuideBox');
  if (!box) return;
  const opening = box.hasAttribute('hidden');
  box.toggleAttribute('hidden', !opening);
  $('#btnQuickGuide').setAttribute('aria-expanded', String(opening));
  $('#btnQuickGuide').textContent = opening ? '가이드 닫기' : '사용 가이드';
});

$$('#scopeTabs [role="tab"]').forEach(tab => tab.addEventListener('click', () => {
  const target = tab.dataset.tab;
  $$('#scopeTabs [role="tab"]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
  $$('.rl-scope-pane').forEach(p => p.toggleAttribute('hidden', p.dataset.pane !== target));
  if (state.origChannels) {
    if (target === 'wave') drawWaveform();
    else if (target === 'spec') drawSpectrogram();
    else if (target === 'bands') drawBands31();
  }
}));

$('#btnRunBench').addEventListener('click', runLocalComputeBenchmark);

// WebGPU 4-Stem AI Engine Status & 1-Time Local Cache Preload
function applyWebgpu4Status(st) {
  state.webgpu4Status = st;
  const chk = $('#chkWebgpu4Stem');
  const badge = $('#webgpu4Badge');
  const foot = $('#webgpu4Foot');
  const btn = $('#btnPrep4Stem');
  const desc = $('#webgpu4Desc');
  if (!chk || !badge) return;
  if (!st || !st.webgpuReady) {
    chk.checked = false;
    chk.disabled = true;
    badge.textContent = '미지원 · 자동 폴백';
    badge.classList.add('is-off');
    if (desc) desc.textContent = '이 브라우저는 WebGPU 미지원 → 기본 3-스템 DAW 엔진을 자동 사용해요';
    if (foot) foot.hidden = true;
    return;
  }
  chk.disabled = false;
  badge.classList.remove('is-off');
  const mb = st.variant?.approxMb || 88;
  const modeTag = st.shaderF16 ? `FP16 · ${mb}MB` : `FP32 · ${mb}MB`;
  if (st.cached || st.loaded) {
    badge.textContent = '캐시됨 · 즉시 실행';
    if (desc) desc.textContent = `보컬·드럼·베이스·악기 4트랙 독립 DAW 복원 (${modeTag} 로컬 준비됨)`;
    if (foot) foot.hidden = true;
    try {
      const pref = localStorage.getItem('ms.lab.webgpu4');
      chk.checked = pref !== '0';
    } catch (_) { chk.checked = true; }
  } else {
    badge.textContent = `WebGPU ${modeTag}`;
    if (desc) desc.textContent = '체크 후 복원 시 보컬·드럼·베이스·악기 4트랙을 GPU로 독립 분리해요';
    if (foot) foot.hidden = false;
    if (btn) { btn.disabled = state.busy; btn.textContent = `⬇ 1회 로컬 캐시 받기 (~${mb}MB)`; }
    try { chk.checked = localStorage.getItem('ms.lab.webgpu4') === '1'; } catch (_) {}
  }
}

async function refreshWebgpu4Status() {
  try {
    const res = await runWorkerJob('webgpu_4stem_status', {});
    applyWebgpu4Status(res.status);
  } catch (err) {
    console.warn('[WebGPU 4-Stem status]', err);
    applyWebgpu4Status(null);
  }
}

$('#chkWebgpu4Stem')?.addEventListener('change', (e) => {
  try { localStorage.setItem('ms.lab.webgpu4', e.target.checked ? '1' : '0'); } catch (_) {}
});

$('#btnPrep4Stem')?.addEventListener('click', async () => {
  if (state.busy) return;
  const btn = $('#btnPrep4Stem');
  setBusy(true);
  if (btn) btn.disabled = true;
  setStatus('WebGPU 4-스템 모델 1회 로컬 캐시 다운로드 준비 중…', 8);
  try {
    const res = await runWorkerJob('webgpu_4stem_prepare', {});
    if (res.result?.ok) {
      try { localStorage.setItem('ms.lab.webgpu4', '1'); } catch (_) {}
      applyWebgpu4Status(res.status);
      setStatus(`WebGPU 4-스템 AI 모델 캐시 완료 (${res.result.variant?.label || 'GPU'}) · 이제 바로 실행할 수 있어요!`, 100);
    } else {
      setStatus(`WebGPU 4-스템 준비 실패: ${res.result?.error || '알 수 없는 오류'}`, 0);
    }
  } catch (e) {
    setStatus(e.message === 'cancelled' ? '모델 다운로드를 취소했어요.' : `모델 준비 오류: ${e.message}`, 0);
  } finally {
    setBusy(false);
    if (btn && !$('#webgpu4Foot')?.hidden) btn.disabled = false;
  }
});

// Boot Phase 5 Runtime Probe + WebGPU 4-Stem Status
$('#moduleList').style.opacity = '.68';
new NeuralInferenceAdapter().probe().then(renderRuntimeReadiness).catch(err => {
  $('#runtimeBadge').textContent = 'PROBE ERROR';
  $('#runtimeCaps').textContent = String(err);
});
refreshWebgpu4Status();
labStatEvent('view', 1);

window.RESTORATION_LAB = { state, runAnalyze, runRestore, runQuickPreview, runNeuralHybridRestore, runPrecisionRepairUi, planWithDirector, runWithDirector, encodeWav, sniffAudioSampleRate, jumpToDefectRange, jumpToPrecisionCue, runLocalComputeBenchmark, refreshWebgpu4Status };

/* Shared Beginner Guide Popup for Restoration Lab (/lab/) */
(function initLabGuidePopup() {
  const K_OFF = 'ms.guidePop.off';
  const K_UNTIL = 'ms.guidePop.until';
  const K_SEEN = 'ms.guidePop.seen';

  function openLabGuidePop() {
    if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) return;
    const old = document.getElementById('labGuidePop');
    if (old) { if (old.open) return; old.remove(); }
    const dlg = document.createElement('dialog');
    dlg.id = 'labGuidePop';
    dlg.setAttribute('aria-labelledby', 'lgpTitle');
    dlg.innerHTML = `<div class="gp-in">
      <div class="gp-hd">
        <span class="gp-tag"><i></i>RL-05 MK II / 초보자 길잡이</span>
        <button type="button" class="gp-x" aria-label="닫기">✕</button>
      </div>
      <h2 id="lgpTitle">음원 복원실, 이렇게 쓰면 쉬워요</h2>
      <div class="gp-ctx"><b>현재 화면: 음원 복원실 (RL-05 MK II · V1.0)</b>AI 음원의 쇳소리·인공 잔향·보컬 번짐을 원음 손상 없이 정리하는 곳이에요. 정리가 끝나면 버튼 한 번으로 마스터링까지 무손실로 이어집니다.</div>
      <div class="gp-steps">
        <div class="gp-st"><b>1. STEP 1에 파일 넣기</b>곡을 올리면 기기 안에서 문제를 자동 진단하고 추천을 띄워줘요.</div>
        <div class="gp-st"><b>2. 복원 설정 및 실행</b>복원 유형과 강도를 고른 뒤 복원 시작 버튼을 누르세요. 표준 강도에서는 [AI 안전 복원 시작]으로 표시돼요.</div>
        <div class="gp-st"><b>3. 비교 후 마스터링</b>A 원본·B 복원본을 비교한 뒤 [퀵 마스터로] 누르면 바로 마무리돼요.</div>
      </div>
      <div class="gp-grid">
        <a class="gp-card is-q" href="../../#quick">
          <span>잡음은 괜찮고 음량만 키우고 싶다면</span>
          <strong>퀵 마스터로 이동</strong>
          <small>파일만 올리면 음량·선명도 자동 완성</small>
        </a>
        <a class="gp-card" href="../../#master">
          <span>EQ · 컴프레서 직접 세밀 조정</span>
          <strong>프로 마스터링으로 이동</strong>
          <small>진공관·EQ·리미터 풀 아웃보드 콘솔</small>
        </a>
      </div>
      <div class="gp-ft">
        <div class="gp-checks">
          <label><input type="checkbox" id="lgpToday"> 오늘은 그만 보기</label>
          <label><input type="checkbox" id="lgpNever"> 다시 보지 않기</label>
        </div>
        <button type="button" class="gp-go">복원실에서 바로 시작하기</button>
      </div>
    </div>`;
    const closePop = () => {
      try {
        if (dlg.querySelector('#lgpNever')?.checked) localStorage.setItem(K_OFF, '1');
        else if (dlg.querySelector('#lgpToday')?.checked) {
          const d = new Date(); d.setHours(24, 0, 0, 0);
          localStorage.setItem(K_UNTIL, String(+d));
        }
        sessionStorage.setItem(K_SEEN, '1');
      } catch (_) {}
      if (dlg.open) dlg.close();
    };
    dlg.querySelector('.gp-x').onclick = closePop;
    dlg.querySelector('.gp-go').onclick = closePop;
    dlg.addEventListener('click', (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closePop();
    });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // Open directly into the restoration console; manual Guide button stays available.
  $('#btnLabGuidePop')?.addEventListener('click', openLabGuidePop);
})();

// Jump between the rack bays without changing the selected processing settings.
['hInput','hMode','hExport'].forEach((id,i)=>{
  const step=document.getElementById('step'+(i+1)+'Badge');
  const heading=document.getElementById(id);
  step.setAttribute('aria-controls',id);
  step.addEventListener('click',()=>{
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
    heading.closest('section').scrollIntoView({block:'start'});
  });
});
// Keep the comparison controls before Save on a single-column display.
const compactRack=matchMedia('(max-width:1220px)');
const saveBay=$('#hExport').closest('section');
function placeSaveBay(){
  if(compactRack.matches)$('#hViz').closest('section').after(saveBay);
  else $('.lab-controls').append(saveBay);
}
compactRack.addEventListener('change',placeSaveBay);
placeSaveBay();

for(const row of $$('#moduleList .lab-mod')){
  const label=row.querySelector('label');
  label.id='module-'+row.dataset.proc;
  row.querySelector('input[type=range]').setAttribute('aria-labelledby',label.id);
}

new ResizeObserver(entries=>{
  if(entries[0].contentRect.width>0)drawBands31();
}).observe($('#cvBands31'));
$('#jumpMonitor').addEventListener('click',()=>{
  $('#hPlayer').closest('section').scrollIntoView({block:'start'});
  $('#btnPlay').focus({preventScroll:true});
});

// Consume only the initiating tab's transfer, once. Never overwrite a new selection.
async function receiveMaster() {
  const token = location.hash.match(/^#master-([0-9a-f-]{36})$/)?.[1];
  if (!token) return;
  let db;
  try {
    db = await new Promise((resolve,reject) => {
      const req = indexedDB.open('masterroom',1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const input = await new Promise((resolve,reject) => {
      const tx = db.transaction('kv','readwrite'), store = tx.objectStore('kv');
      const req = store.get('rl:incoming');
      req.onsuccess = () => {
        if (req.result?.token === token) store.delete('rl:incoming');
      };
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
    if (state.origChannels) return;
    if (input?.token !== token || !(Date.now()-input.at < 600000) ||
        !Number.isFinite(input.sr) || !Array.isArray(input.channels) ||
        ![1,2].includes(input.channels.length) ||
        !input.channels.every(x => x instanceof Float32Array && x.length && x.length===input.channels[0].length)) throw Error();
    loadTrack(input.channels,input.sr,'MASTER STUDIO · Master');
  } catch {
    if (!state.origChannels) setStatus(document.documentElement.lang==='en' ?
      'Transfer unavailable. Open the saved WAV file.' : '전달된 음원을 열 수 없어요. 저장한 WAV를 열어 주세요.',0);
  } finally {
    db?.close();
    history.replaceState(null,'',location.pathname+location.search);
  }
}
receiveMaster();

$('#btnMetal03').addEventListener('click',()=>openRepair());
$('#btnClass10').onclick=async()=>{
  if(state.busy)return;
  stopAudio(false);
  try{
    const {openClass}=await import('../../daw/src/ui/class-10.mjs?v=18-2');
    await openClass({lang:document.documentElement.lang,hasTrack:()=>!!state.origChannels,
      async begin(file,lesson){
        if(file&&!state.origChannels){
          const dec=await decodeUploadedFile(file);
          if(state.busy||state.origChannels)throw Error('Track changed');
          await loadTrack(dec.channels,dec.sr,dec.label);
        }
        await openRepair(lesson);
      }
    });
  }catch{setStatus(document.documentElement.lang==='en'?'Could not open class.':'수업을 열 수 없어요.',0)}
};
async function openRepair(lesson){
  if (state.busy || !state.origChannels) return;
  stopAudio(false);
  const {origChannels:channels, sr, label} = state;
  const lang=document.documentElement.lang, en=lang==='en';
  try {
    const [{openMetal},{openDAW}] = await Promise.all([
      import('./metal-03.mjs?v=18-2'),import('./metal-send.mjs?v=03')
    ]);
    if (channels!==state.origChannels || state.busy) return;
    await openMetal({channels,sr,label,lang,lesson,
      send: options=>openDAW(channels,sr,label,options,lang),
      async apply(out,region) {
        if (state.busy || channels!==state.origChannels) throw Error('Changed source');
        setBusy(true);
        try {
          const res=await runWorkerJob('analyze',{channels:out,sampleRate:sr,label});
          if (channels!==state.origChannels || !res.analysis) throw Error('Changed source');
          const summary=(en?'Metallic repair':'금속성 정밀 복원')+' · '+
            (region.start/sr).toFixed(2)+'–'+(region.end/sr).toFixed(2)+' s · '+region.hz+' Hz · '+region.amount+'%';
          state.restoreResult={mode:'metal-03',modified:true,channels:out,region,
            initialAnalysis:state.initialAnalysis,initialDetection:state.initialDetection,
            finalAnalysis:res.analysis,finalDetection:res.detection,timingMs:res.analysis.timingMs,
            qualityGate:{status:'LOCAL',summary},
            stageReports:[{processorId:'AM',targetDefectIds:['metallic'],decision:'accepted',effectiveStrength:region.amount/100}]};
          state.restChannels=out;
          for(const key of ['vocalChannels','instChannels','drumsChannels','bassChannels','otherChannels'])state[key]=null;
          finishPreview();
          state.slotLufs.B=res.analysis.analysis?.dynamics?.integratedLufs??null;
          state.srcKey='B';
          if(state.blind)shuffleBlind();
          setStatus(summary,100);
          renderMetrics();renderQualityGate();renderDefects();
          syncAbButtons();updatePlayerGains();drawWaveform();drawSpectrogram();drawBands31();
        } finally { setBusy(false) }
      }
    });
  } catch { setStatus(en?'Could not open metallic repair.':'금속성 정밀 복원을 열지 못했어요.',0) }
}
