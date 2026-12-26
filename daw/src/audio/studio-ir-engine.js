/**
 * MASTER STUDIO — KRONIX Acoustic Studio Convolution Reverb IR Engine
 * - Desktop (KRONIX PRO): Loads real 24-bit / 48 kHz Stereo Studio WAV Impulse Responses
 *   from bundled `soundbank/ir/manifest.json` (12 studio spaces), plus custom user WAV IRs.
 * - Web / Offline Fallback: Deterministic physically modeled stereo IR synthesis.
 * Zero external commercial brand names; 100% reproducible between live play() & offline printMix().
 */
(function (root) {
  'use strict';

  const STUDIO_IR_PRESETS = [
    { id: 'studio_plate',   name_ko: '스튜디오 플레이트 (2.4s)',   name_en: 'Studio Plate (2.4s)',   short: 'Steel Plate',   seconds: 2.40, preDelayMs: 14, erLevel: 0.34, erSpanMs: 28, decayLow: 2.0,  decayHigh: 4.4, dampHz: 6800, hpfHz: 220, width: 0.96, seed: 104729 },
    { id: 'vocal_chamber',  name_ko: '보컬 챔버 (2.0s)',           name_en: 'Vocal Chamber (2.0s)',  short: 'Vocal Chamber', seconds: 2.00, preDelayMs: 18, erLevel: 0.52, erSpanMs: 42, decayLow: 2.3,  decayHigh: 5.2, dampHz: 5600, hpfHz: 260, width: 0.88, seed: 224737 },
    { id: 'studio_room',    name_ko: '우드 스튜디오 룸 (1.2s)',    name_en: 'Wood Studio Room',      short: 'Wood Room',     seconds: 1.20, preDelayMs:  8, erLevel: 0.78, erSpanMs: 36, decayLow: 2.6,  decayHigh: 5.8, dampHz: 7200, hpfHz: 180, width: 0.82, seed: 350377 },
    { id: 'concert_hall',   name_ko: '콘서트 홀 (3.6s)',           name_en: 'Concert Hall (3.6s)',   short: 'Concert Hall',  seconds: 3.60, preDelayMs: 26, erLevel: 0.44, erSpanMs: 68, decayLow: 1.75, decayHigh: 4.8, dampHz: 4800, hpfHz: 200, width: 1.00, seed: 479909 },
    { id: 'tight_ambience', name_ko: '타이트 앰비언스 (0.7s)',     name_en: 'Tight Ambience',        short: 'Tight Amb',     seconds: 0.70, preDelayMs:  4, erLevel: 0.86, erSpanMs: 26, decayLow: 3.0,  decayHigh: 6.2, dampHz: 8400, hpfHz: 220, width: 0.78, seed: 611953 },
    { id: 'deep_cathedral', name_ko: '딥 캐시드럴 (5.2s)',         name_en: 'Deep Cathedral (5.2s)', short: 'Cathedral',     seconds: 4.50, preDelayMs: 34, erLevel: 0.36, erSpanMs: 88, decayLow: 1.55, decayHigh: 4.5, dampHz: 4100, hpfHz: 220, width: 1.00, seed: 746773 },
    { id: 'scoring_stage',  name_ko: '스코어링 스테이지 (3.1s)',   name_en: 'Scoring Stage (3.1s)',  short: 'Scoring Stage', seconds: 3.10, preDelayMs: 22, erLevel: 0.48, erSpanMs: 58, decayLow: 1.85, decayHigh: 4.9, dampHz: 5400, hpfHz: 190, width: 0.98, seed: 811157 },
    { id: 'drum_live_room', name_ko: '드럼 라이브 룸 (1.6s)',      name_en: 'Drum Live Room (1.6s)', short: 'Drum Room',     seconds: 1.60, preDelayMs: 10, erLevel: 0.74, erSpanMs: 40, decayLow: 2.4,  decayHigh: 5.5, dampHz: 7600, hpfHz: 170, width: 0.90, seed: 912341 },
    { id: 'vintage_spring', name_ko: '빈티지 스프링 (1.9s)',       name_en: 'Vintage Spring (1.9s)', short: 'Spring',        seconds: 1.90, preDelayMs:  6, erLevel: 0.68, erSpanMs: 30, decayLow: 2.2,  decayHigh: 5.6, dampHz: 4200, hpfHz: 260, width: 0.70, seed: 100453 },
    { id: 'jazz_club',      name_ko: '재즈 클럽 스테이지 (1.5s)',  name_en: 'Jazz Club Stage',       short: 'Jazz Club',     seconds: 1.50, preDelayMs: 12, erLevel: 0.66, erSpanMs: 44, decayLow: 2.45, decayHigh: 5.4, dampHz: 5200, hpfHz: 200, width: 0.84, seed: 112233 },
    { id: 'dark_arena',     name_ko: '다크 아레나 (4.0s)',         name_en: 'Dark Arena (4.0s)',     short: 'Dark Arena',    seconds: 4.00, preDelayMs: 30, erLevel: 0.40, erSpanMs: 74, decayLow: 1.65, decayHigh: 4.9, dampHz: 3600, hpfHz: 190, width: 1.00, seed: 129971 },
    { id: 'shimmer_hall',   name_ko: '에어 쉬머 홀 (4.2s)',        name_en: 'Air Shimmer Hall',      short: 'Shimmer Hall',  seconds: 4.20, preDelayMs: 24, erLevel: 0.42, erSpanMs: 62, decayLow: 1.70, decayHigh: 4.2, dampHz: 7400, hpfHz: 220, width: 1.00, seed: 141917 },
  ];

  // Bundled 24-bit WAV Studio IR Registry (active in KRONIX PRO desktop bundle)
  let _irManifest = null;
  let _irInitPromise = null;
  const _wavIrCache = new Map(); // irId -> { L, R, sr, file, bitDepth: 24 }

  function getPreset(irId) {
    return STUDIO_IR_PRESETS.find((p) => p.id === irId) || STUDIO_IR_PRESETS[0];
  }

  async function initStudioIrBank(audioCtx) {
    if (_irInitPromise) return _irInitPromise;
    if (typeof fetch !== 'function' || typeof window === 'undefined' || !window.KRONIX_DESKTOP) {
      return null;
    }
    _irInitPromise = (async () => {
      try {
        const resp = await fetch('soundbank/ir/manifest.json');
        if (!resp.ok) return null;
        const m = await resp.json();
        if (!m || !Array.isArray(m.spaces)) return null;
        _irManifest = m;
        // Preload default studio plate immediately so first playback uses real 24-bit WAV IR
        if (audioCtx) await loadStudioIrPCM('studio_plate', audioCtx);
        return _irManifest;
      } catch (_) {
        return null;
      }
    })();
    return _irInitPromise;
  }

  async function loadStudioIrPCM(irId, audioCtx) {
    if (_wavIrCache.has(irId)) return _wavIrCache.get(irId);
    if (!_irManifest) await initStudioIrBank(null);
    if (!_irManifest || !audioCtx || typeof fetch !== 'function') return null;
    const entry = _irManifest.spaces.find((s) => s.id === irId);
    if (!entry || !entry.file) return null;
    try {
      const resp = await fetch(entry.file);
      if (!resp.ok) return null;
      const arrBuf = await resp.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrBuf);
      const L = new Float32Array(decoded.getChannelData(0));
      const R = decoded.numberOfChannels > 1 ? new Float32Array(decoded.getChannelData(1)) : new Float32Array(L);
      const item = { L, R, sr: decoded.sampleRate, file: entry.file, bitDepth: 24, preset: getPreset(irId) };
      _wavIrCache.set(irId, item);
      return item;
    } catch (_) {
      return null;
    }
  }

  function hasLoadedWavIr(irId) {
    return _wavIrCache.has(irId);
  }

  function getBankInfo() {
    return {
      available: !!_irManifest,
      count: _irManifest ? _irManifest.spaces.length : 0,
      cached: _wavIrCache.size,
      bitDepth: 24,
    };
  }

  function synthesizeStudioIrPCM(irId, sr, customPreDelayMs) {
    const cached = _wavIrCache.get(irId);
    if (cached && (!sr || cached.sr === sr)) {
      return cached;
    }
    const p = getPreset(irId);
    const rate = sr || 48000;
    const preMs = customPreDelayMs !== undefined ? Math.max(0, Math.min(120, customPreDelayMs)) : p.preDelayMs;
    const preSamples = Math.floor((preMs / 1000) * rate);
    const tailLen = Math.max(2048, Math.floor(p.seconds * rate));
    const totalLen = preSamples + tailLen;
    const L = new Float32Array(totalLen);
    const R = new Float32Array(totalLen);

    let s = p.seed | 0;
    const rand = () => {
      s = (Math.imul(1664525, s) + 1013904223) | 0;
      return ((s >>> 8) / 16777216) * 2 - 1;
    };
    const gauss = () => (rand() + rand() + rand()) * 0.57735;

    const tapCount = 22;
    for (let k = 0; k < tapCount; k++) {
      const frac = Math.pow((k + 0.5) / tapCount, 1.35);
      const tMs = 2.5 + frac * p.erSpanMs;
      const baseIdx = preSamples + Math.floor((tMs / 1000) * rate);
      const pan = ((k % 2 === 0 ? -1 : 1) * (0.25 + 0.65 * Math.abs(rand()))) * p.width;
      const itdSamples = Math.round(pan * 0.00055 * rate);
      const amp = p.erLevel * Math.pow(1 - frac * 0.72, 1.45) * (k % 3 === 0 ? -1 : 1) * 0.48;
      const gL = amp * Math.sqrt(0.5 * (1 - pan));
      const gR = amp * Math.sqrt(0.5 * (1 + pan));
      const iL = baseIdx + Math.max(0, itdSamples);
      const iR = baseIdx + Math.max(0, -itdSamples);
      for (let d = 0; d < 3; d++) {
        const w = d === 1 ? 0.56 : 0.22;
        if (iL + d < totalLen) L[iL + d] += gL * w;
        if (iR + d < totalLen) R[iR + d] += gR * w;
      }
    }

    const lpCoeffBase = Math.exp((-2 * Math.PI * p.dampHz) / rate);
    const atkSamples = Math.max(64, Math.floor(rate * 0.024));
    let lpL = 0, lpR = 0, hpL = 0, hpR = 0;
    const hpCoeff = Math.exp((-2 * Math.PI * p.hpfHz) / rate);

    for (let i = 0; i < tailLen; i++) {
      const u = i / tailLen;
      const fadeIn = i < atkSamples ? Math.sin((i / atkSamples) * Math.PI * 0.5) : 1.0;
      const envLow = Math.pow(1 - u, p.decayLow) * fadeIn;
      const envHi = Math.pow(1 - u, p.decayHigh) * fadeIn;
      const a = Math.min(0.96, lpCoeffBase + (1 - lpCoeffBase) * Math.min(0.75, u * 0.85));

      const rawM = gauss();
      const rawS = gauss() * p.width;
      const inL = (rawM + rawS) * 0.7071;
      const inR = (rawM - rawS) * 0.7071;

      lpL = (1 - a) * inL + a * lpL;
      lpR = (1 - a) * inR + a * lpR;
      const hiL = inL - lpL;
      const hiR = inR - lpR;

      let vL = lpL * envLow + hiL * envHi * 0.65;
      let vR = lpR * envLow + hiR * envHi * 0.65;

      hpL = hpCoeff * (hpL + vL);
      hpR = hpCoeff * (hpR + vR);
      vL -= hpL * (1 - hpCoeff);
      vR -= hpR * (1 - hpCoeff);

      const tailEndFade = i > tailLen - Math.floor(rate * 0.03)
        ? (tailLen - 1 - i) / Math.max(1, Math.floor(rate * 0.03))
        : 1.0;

      L[preSamples + i] += vL * 0.28 * tailEndFade;
      R[preSamples + i] += vR * 0.28 * tailEndFade;
    }

    let sumSq = 0, peak = 0;
    for (let i = 0; i < totalLen; i++) {
      sumSq += L[i] * L[i] + R[i] * R[i];
      const ap = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (ap > peak) peak = ap;
    }
    const energy = Math.sqrt(sumSq / Math.max(1, rate * 2));
    let norm = energy > 1e-6 ? Math.min(3.5, 0.14 / energy) : 1.0;
    if (peak * norm > 0.88) norm = 0.88 / peak;
    for (let i = 0; i < totalLen; i++) {
      L[i] *= norm;
      R[i] *= norm;
    }

    return { L, R, sr: rate, preset: p, preDelayMs: preMs };
  }

  function buildStudioIrAudioBuffer(ctx, irId, customPreDelayMs, customPCM) {
    if (customPCM && customPCM.L && customPCM.R) {
      const len = customPCM.L.length;
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      buf.getChannelData(0).set(customPCM.L);
      buf.getChannelData(1).set(customPCM.R);
      return buf;
    }
    const pcm = synthesizeStudioIrPCM(irId, ctx.sampleRate, customPreDelayMs);
    const buf = ctx.createBuffer(2, pcm.L.length, ctx.sampleRate);
    buf.getChannelData(0).set(pcm.L);
    buf.getChannelData(1).set(pcm.R);
    return buf;
  }

  root.MS_STUDIO_IR = {
    PRESETS: STUDIO_IR_PRESETS,
    getPreset,
    initStudioIrBank,
    loadStudioIrPCM,
    hasLoadedWavIr,
    getBankInfo,
    synthesizeStudioIrPCM,
    buildStudioIrAudioBuffer,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
