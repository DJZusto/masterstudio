/**
 * MASTER STUDIO — KRONIX Real-Time Audio Input Recorder (AudioWorklet PCM Capture)
 * Capabilities:
 *   - Direct uncompressed Float32 PCM capture via inline AudioWorklet (ScriptProcessor fallback)
 *   - Audio Input Device selector, Input Monitor toggle (default OFF for feedback safety),
 *     Configurable Round-Trip Latency Compensation (0..250 ms)
 *   - Simultaneous backing-track overdub playback aligned to exact transport playhead
 *   - Automatic Take Track/Clip creation with full Copy-on-Write Undo & Worker waveform build
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  if (!QA) return;
  const { engine } = QA;
  const $ = (id) => document.getElementById(id);

  const WORKLET_SRC = `
    class KronixInputCapture extends AudioWorkletProcessor {
      process(inputs) {
        const inp = inputs[0];
        if (inp && inp.length && inp[0] && inp[0].length) {
          const ch0 = inp[0].slice();
          const ch1 = inp[1] ? inp[1].slice() : null;
          const xfer = ch1 ? [ch0.buffer, ch1.buffer] : [ch0.buffer];
          this.port.postMessage({ l: ch0, r: ch1 }, xfer);
        }
        return true;
      }
    }
    registerProcessor('kronix-input-capture', KronixInputCapture);
  `;

  const rec = {
    recording: false,
    countingIn: false,
    countInTimer: 0,
    stream: null,
    srcNode: null,
    capNode: null,
    monGain: null,
    silentSink: null,
    workletLoadedCtx: null,
    chunksL: [],
    chunksR: [],
    totalFrames: 0,
    startSec: 0,
    captureStartCtxTime: 0,
    deviceId: '',
    monitorOn: false,
    latencyMs: 32,
    countInBars: 0,
    inputLevel: 0,
    takeCount: 0,
  };

  // PHASE 04-B2: Pure deterministic recording alignment & loopback calibration helpers
  function estimateContextLatencyMs(ctx) {
    if (!ctx) return 32;
    const sr = ctx.sampleRate || 48000;
    const base = Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : 0.012;
    const out = Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : 0.015;
    const quantum = 128 / sr;
    return Number(Math.max(0, Math.min(250, (base + out + quantum) * 1000)).toFixed(1));
  }

  function calibrateLoopbackOffset(recordedMono, referencePulseSample, sr) {
    const sampleRate = sr || 48000;
    if (!recordedMono || !recordedMono.length) {
      return { ok: false, offsetSamples: 0, offsetMs: 0, detectedSample: -1, confidence: 0 };
    }
    const n = recordedMono.length;
    const startSearch = Math.max(0, Math.floor(referencePulseSample || 0));
    let sq = 0;
    for (let i = 0; i < n; i++) sq += recordedMono[i] * recordedMono[i];
    const rms = Math.sqrt(sq / Math.max(1, n));
    let bestIdx = startSearch, bestVal = 0;
    for (let i = startSearch; i < n; i++) {
      const a = Math.abs(recordedMono[i]);
      if (a > bestVal) { bestVal = a; bestIdx = i; }
    }
    const snr = bestVal / Math.max(1e-9, rms);
    if (bestVal < 0.01 || snr < 4.0) {
      return { ok: false, offsetSamples: 0, offsetMs: 0, detectedSample: -1, confidence: Number(snr.toFixed(2)) };
    }
    const offsetSamples = Math.max(0, bestIdx - startSearch);
    const offsetMs = Number(((offsetSamples / sampleRate) * 1000).toFixed(2));
    return {
      ok: true,
      offsetSamples,
      offsetMs,
      detectedSample: bestIdx,
      confidence: Number(snr.toFixed(2)),
    };
  }

  function alignRecordedTake(chunksL, chunksR, sr, compMs) {
    const sampleRate = sr || 48000;
    let total = 0;
    for (let i = 0; i < chunksL.length; i++) total += chunksL[i].length;
    if (total <= 0) return { outL: new Float32Array(0), outR: new Float32Array(0), trimmedFrames: 0, compMs: 0 };

    const rawShift = Math.round(((compMs || 0) / 1000) * sampleRate);
    // Positive latency -> trim leading latency frames; Negative advance -> prepend exact silence
    if (rawShift < 0) {
      const pad = Math.min(Math.round(sampleRate * 0.25), -rawShift);
      const outL = new Float32Array(total + pad);
      const outR = new Float32Array(total + pad);
      let wp = pad;
      for (let ci = 0; ci < chunksL.length; ci++) {
        const cL = chunksL[ci], cR = chunksR[ci] || cL;
        outL.set(cL, wp);
        outR.set(cR, wp);
        wp += cL.length;
      }
      return { outL, outR, trimmedFrames: -pad, compMs: Number(((-pad / sampleRate) * 1000).toFixed(2)) };
    }

    const compFrames = Math.min(Math.max(0, total - 256), rawShift);
    const outLen = Math.max(1, total - compFrames);
    const outL = new Float32Array(outLen);
    const outR = new Float32Array(outLen);
    let readPos = 0, writePos = 0;
    for (let ci = 0; ci < chunksL.length; ci++) {
      const cL = chunksL[ci], cR = chunksR[ci] || cL;
      const len = cL.length;
      if (readPos + len <= compFrames) {
        readPos += len;
        continue;
      }
      const startInChunk = Math.max(0, compFrames - readPos);
      const avail = Math.min(len - startInChunk, outLen - writePos);
      if (avail > 0) {
        outL.set(cL.subarray(startInChunk, startInChunk + avail), writePos);
        outR.set(cR.subarray(startInChunk, startInChunk + avail), writePos);
        writePos += avail;
      }
      readPos += len;
      if (writePos >= outLen) break;
    }
    return { outL, outR, trimmedFrames: compFrames, compMs: Number(((compFrames / sampleRate) * 1000).toFixed(2)) };
  }

  function scheduleCountInClicks(ctx, bars, bpm) {
    const beatSec = 60 / Math.max(30, Math.min(260, bpm || 120));
    const totalBeats = Math.max(0, Math.round(bars * 4));
    const startCtx = ctx.currentTime + 0.04;
    for (let b = 0; b < totalBeats; b++) {
      const t = startCtx + b * beatSec;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = (b % 4 === 0) ? 1280 : 880;
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.05);
    }
    return { startCtx, endCtx: startCtx + totalBeats * beatSec, beatSec, totalBeats };
  }

  async function populateInputDevices() {
    const sel = $('selRecDevice');
    if (!sel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const ins = devs.filter((d) => d.kind === 'audioinput');
      sel.innerHTML = '<option value="">기본 마이크 / 오디오 인터페이스</option>';
      ins.forEach((d, idx) => {
        const o = document.createElement('option');
        o.value = d.deviceId;
        o.textContent = d.label || `오디오 입력 ${idx + 1}`;
        if (d.deviceId === rec.deviceId) o.selected = true;
        sel.appendChild(o);
      });
    } catch (_) {}
  }

  function updateRecUi() {
    const btn = $('btnRecord');
    if (btn) {
      btn.classList.toggle('recording', rec.recording);
      btn.setAttribute('aria-pressed', rec.recording ? 'true' : 'false');
    }
    const bar = $('recMeterFill');
    if (bar && !rec.recording) bar.style.width = '0%';
    const st = $('recStatusText');
    if (st) {
      if (rec.recording) {
        const sec = (rec.totalFrames / (engine.sampleRate || 48000)).toFixed(1);
        st.textContent = `● 녹음 중 ${sec}s`;
      } else {
        st.textContent = '입력 대기';
      }
    }
  }

  function pushChunk(l, r) {
    if (!rec.recording) return;
    rec.chunksL.push(l);
    rec.chunksR.push(r || l);
    rec.totalFrames += l.length;
    let pk = 0;
    for (let i = 0; i < l.length; i += 4) {
      const a = Math.abs(l[i]);
      if (a > pk) pk = a;
    }
    rec.inputLevel = rec.inputLevel * 0.7 + pk * 0.3;
    const bar = $('recMeterFill');
    if (bar) bar.style.width = Math.min(100, Math.round(rec.inputLevel * 125)) + '%';
    const st = $('recStatusText');
    if (st) st.textContent = `● 녹음 중 ${(rec.totalFrames / (engine.sampleRate || 48000)).toFixed(1)}s`;
  }

  function cleanupAudioNodes() {
    try { rec.srcNode?.disconnect(); } catch (_) {}
    try { rec.capNode?.disconnect(); } catch (_) {}
    try { rec.monGain?.disconnect(); } catch (_) {}
    try { rec.silentSink?.disconnect(); } catch (_) {}
    if (rec.stream) {
      rec.stream.getTracks().forEach((tr) => { try { tr.stop(); } catch (_) {} });
    }
    rec.srcNode = rec.capNode = rec.monGain = rec.silentSink = rec.stream = null;
  }

  async function startRecording() {
    if (rec.recording || rec.countingIn) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      QA.showToast('이 환경에서는 마이크 녹음 API를 사용할 수 없어요.');
      return;
    }
    const ctx = engine.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();

    const audioConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    if (rec.deviceId) audioConstraints.deviceId = { exact: rec.deviceId };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (err) {
      QA.showToast('마이크 접근 권한이 필요해요. 시스템 설정에서 허용해 주세요.');
      return;
    }

    await populateInputDevices();

    // Sample-accurate hardware Web Audio metronome count-in before arming capture
    if (rec.countInBars > 0) {
      rec.countingIn = true;
      const plan = scheduleCountInClicks(ctx, rec.countInBars, engine.bpm);
      const st = $('recStatusText');
      let beatLeft = plan.totalBeats;
      if (st) st.textContent = `예비박 ${beatLeft}...`;
      QA.showToast(`메트로놈 예비박 ${rec.countInBars}마디 (${plan.totalBeats}박) 후 녹음을 시작해요.`);
      await new Promise((resolve) => {
        const tick = () => {
          if (!rec.countingIn) { resolve(); return; }
          const rem = plan.endCtx - ctx.currentTime;
          if (rem <= 0.008) { resolve(); return; }
          const curBeat = Math.max(1, Math.ceil(rem / plan.beatSec));
          if (curBeat !== beatLeft) {
            beatLeft = curBeat;
            if (st) st.textContent = `예비박 ${beatLeft}...`;
          }
          rec.countInTimer = setTimeout(tick, Math.min(40, Math.max(4, rem * 500)));
        };
        tick();
      });
      if (!rec.countingIn) {
        stream.getTracks().forEach((tr) => { try { tr.stop(); } catch (_) {} });
        updateRecUi();
        return;
      }
      rec.countingIn = false;
    }

    rec.stream = stream;
    rec.chunksL = [];
    rec.chunksR = [];
    rec.totalFrames = 0;
    rec.startSec = engine.tracks.length ? engine.getCurrentTime() : 0;

    const src = ctx.createMediaStreamSource(stream);
    const mon = ctx.createGain();
    mon.gain.value = rec.monitorOn ? 0.85 : 0.0;
    const sink = ctx.createGain();
    sink.gain.value = 0.0; // Keeps capture node pulled with zero feedback!
    sink.connect(ctx.destination);

    let cap = null;
    if (ctx.audioWorklet && typeof AudioWorkletNode === 'function') {
      try {
        if (rec.workletLoadedCtx !== ctx) {
          const blobUrl = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
          await ctx.audioWorklet.addModule(blobUrl);
          URL.revokeObjectURL(blobUrl);
          rec.workletLoadedCtx = ctx;
        }
        cap = new AudioWorkletNode(ctx, 'kronix-input-capture');
        cap.port.onmessage = (ev) => {
          if (ev.data && ev.data.l) pushChunk(ev.data.l, ev.data.r);
        };
      } catch (_) { cap = null; }
    }
    if (!cap && typeof ctx.createScriptProcessor === 'function') {
      cap = ctx.createScriptProcessor(1024, 2, 1);
      cap.onaudioprocess = (ev) => {
        const inL = ev.inputBuffer.getChannelData(0).slice();
        const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1).slice() : null;
        pushChunk(inL, inR);
      };
    }

    if (!cap) {
      cleanupAudioNodes();
      QA.showToast('오디오 입력 캡처 노드를 초기화하지 못했어요.');
      return;
    }

    src.connect(cap);
    cap.connect(sink);
    src.connect(mon);
    mon.connect(ctx.destination);

    rec.srcNode = src;
    rec.capNode = cap;
    rec.monGain = mon;
    rec.silentSink = sink;
    rec.captureStartCtxTime = ctx.currentTime;
    rec.recording = true;
    engine.recording = true;

    // Overdub: start backing tracks from playhead if any tracks exist
    if (engine.tracks.length && !engine.playing) {
      await engine.play();
    }
    updateRecUi();
    QA.showToast('● 실시간 무손실 PCM 녹음 시작! (정지: ● 버튼 또는 Space)');
  }

  async function commitTakeBuffers(chunksL, chunksR, opts) {
    const o = opts || {};
    const sr = o.sampleRate || engine.sampleRate || 48000;
    const compMs = o.compMs !== undefined ? o.compMs : rec.latencyMs;
    const startSec = o.startSec !== undefined ? o.startSec : rec.startSec;
    const aligned = alignRecordedTake(chunksL, chunksR, sr, compMs);
    if (aligned.outL.length < Math.floor(sr * 0.15)) {
      return null;
    }
    rec.takeCount++;
    const recDur = aligned.outL.length / sr;
    const armed = engine.tracks.find((t) => t.arm);
    const name = o.name || (armed ? `${armed.name} Take ${rec.takeCount}` : `Audio Rec ${rec.takeCount}`);
    const id = 'rec_' + Date.now();
    if (engine.historyIdx < 0) engine.pushHistory('Empty');
    const trk = {
      id,
      name: name.slice(0, 22),
      role: armed ? armed.role : 'vocal',
      color: '#9b4863',
      pan: 0,
      depth: 0.15,
      faderDb: 0,
      trimDb: 0,
      mute: false,
      solo: false,
      arm: false,
      sat: 0.0,
      satOn: false,
      satMode: 'tube',
      hpfHz: 80,
      lpfHz: 20000,
      eq: Array.from({ length: 8 }, (_, bi) => ({
        freq: [40, 100, 250, 600, 1600, 4000, 8000, 14000][bi],
        gainDb: 0, q: 1.2,
        type: bi === 0 ? 'lowshelf' : (bi === 7 ? 'highshelf' : 'peaking'),
      })),
      comp: { on: false, topology: 'VCA', thresholdDb: -18, ratio: 3.0, attackMs: 12, releaseMs: 90, makeupDb: 0 },
      auxReverb: 0.10,
      auxDelay: 0.0,
      bus: 'Master',
      inserts: [],
      buffers: [aligned.outL, aligned.outR],
      frozen: false,
      frozenBuffers: null,
      clips: [{
        id: 'clp_' + id,
        start: Number(startSec.toFixed(3)),
        offset: 0,
        duration: recDur,
        fadeIn: 0.008,
        fadeOut: 0.025,
        fadeCurve: 'scurve',
        gainDb: 0,
        gainPoints: [],
        invertPhase: false,
        reversed: false,
      }],
      vuLevel: 0,
      vuPeak: 0,
    };
    engine.tracks.push(trk);
    engine.selectedTrackId = id;
    engine.duration = Math.max(engine.duration || 0, startSec + recDur);
    engine.pushHistory('Audio Recording: ' + name);
    if (!o.silentUi) {
      await QA.prepareWaveCache();
      QA.renderTrackHeaders();
      QA.renderMixer();
      QA.renderInspector();
      QA.refreshAllDiagnostics();
    }
    return { track: trk, recDur, aligned };
  }

  async function stopRecording() {
    if (rec.countingIn) {
      rec.countingIn = false;
      clearTimeout(rec.countInTimer);
      updateRecUi();
      QA.showToast('예비박 녹음을 취소했어요.');
      return;
    }
    if (!rec.recording) return;
    rec.recording = false;
    engine.recording = false;
    // Account for PDC scheduling lead between captureStartCtxTime and actual downbeat playStartCtxTime
    const leadDeltaMs = (engine.playing && engine.playStartCtxTime > rec.captureStartCtxTime)
      ? Math.min(120, Math.max(0, (engine.playStartCtxTime - rec.captureStartCtxTime) * 1000))
      : 0;
    const effectiveCompMs = Number((rec.latencyMs + leadDeltaMs).toFixed(2));
    cleanupAudioNodes();
    if (engine.playing) {
      engine.pause();
      engine.onTransportEnd?.();
    }
    updateRecUi();

    const committed = await commitTakeBuffers(rec.chunksL, rec.chunksR, { compMs: effectiveCompMs, startSec: rec.startSec });
    if (!committed) {
      QA.showToast('녹음 길이가 너무 짧아 저장하지 않았어요.');
      return;
    }
    QA.showToast(`● 녹음 완료: '${committed.track.name}' (${committed.recDur.toFixed(1)}초 · 총 ${effectiveCompMs}ms 지연 보정)`);
  }

  // Bind Transport Record Button & Input Popover Controls
  if ($('btnRecord')) {
    $('btnRecord').onclick = () => {
      if (rec.recording) stopRecording();
      else startRecording();
    };
  }
  if ($('btnRecSetup')) {
    $('btnRecSetup').onclick = async (e) => {
      e.stopPropagation();
      const pop = $('recPopover');
      if (!pop) return;
      const opening = !pop.classList.contains('open');
      pop.classList.toggle('open', opening);
      if (opening) await populateInputDevices();
    };
    document.addEventListener('click', (e) => {
      const pop = $('recPopover');
      if (pop && pop.classList.contains('open') && !pop.contains(e.target) && e.target !== $('btnRecSetup')) {
        pop.classList.remove('open');
      }
    });
  }
  if ($('selRecDevice')) {
    $('selRecDevice').onchange = (e) => { rec.deviceId = e.target.value; };
  }
  if ($('chkRecMonitor')) {
    $('chkRecMonitor').onchange = (e) => {
      rec.monitorOn = !!e.target.checked;
      if (rec.monGain && engine.ctx) rec.monGain.gain.setTargetAtTime(rec.monitorOn ? 0.85 : 0, engine.ctx.currentTime, 0.01);
    };
  }
  if ($('numRecLatency')) {
    $('numRecLatency').onchange = (e) => {
      rec.latencyMs = Math.max(-150, Math.min(250, parseFloat(e.target.value) || 0));
    };
  }
  if ($('selRecCountIn')) {
    $('selRecCountIn').onchange = (e) => {
      rec.countInBars = Math.max(0, Math.min(2, parseInt(e.target.value, 10) || 0));
    };
  }
  if ($('btnRecAutoLatency')) {
    $('btnRecAutoLatency').onclick = () => {
      const ctx = engine.ensureContext();
      const est = estimateContextLatencyMs(ctx);
      rec.latencyMs = est;
      if ($('numRecLatency')) $('numRecLatency').value = String(est);
      QA.showToast(`오디오 장치 왕복 지연 자동 추정: ${est} ms 적용`);
    };
  }

  // Stop recording cleanly if user presses Transport Stop
  const origStop = $('btnStop')?.onclick;
  if ($('btnStop')) {
    $('btnStop').addEventListener('click', () => {
      if (rec.recording || rec.countingIn) stopRecording();
    });
  }

  window.MS_RECORDER = {
    start: startRecording,
    stop: stopRecording,
    isRecording: () => rec.recording || rec.countingIn,
    populateInputDevices,
    estimateContextLatencyMs,
    calibrateLoopbackOffset,
    alignRecordedTake,
    commitTakeBuffers,
    getConfig: () => ({ latencyMs: rec.latencyMs, countInBars: rec.countInBars, monitorOn: rec.monitorOn, deviceId: rec.deviceId }),
    setConfig: (c) => {
      if (!c) return;
      if (c.latencyMs !== undefined) rec.latencyMs = Math.max(-150, Math.min(250, Number(c.latencyMs) || 0));
      if (c.countInBars !== undefined) rec.countInBars = Math.max(0, Math.min(2, Number(c.countInBars) || 0));
      if (c.monitorOn !== undefined) rec.monitorOn = !!c.monitorOn;
    },
  };
})();
