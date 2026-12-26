/**
 * MASTER STUDIO Next-Gen AI DAW — Shared Audio Metrics & Offline DSP Core
 * Single Source of Truth shared by:
 *   - Browser DAW Real-time/Offline Ear Telemetry
 *   - Node.js CLI (scripts/verify-audio-metrics.mjs)
 *   - macOS JavaScriptCore CLI (scripts/verify-audio-metrics.jsc.js)
 *
 * Standards:
 *   - ITU-R BS.1770-4 (K-Weighting Stage 1+2, Gated Integrated LUFS, 4x Polyphase True Peak)
 *   - EBU Tech 3342 (Loudness Range LRA)
 *   - AES TD1008 / EBU R128 (PLR, Crest Factor, Phase Correlation, Mono Compatibility)
 *
 * PROTECTED AUDIO CORE: Do NOT alter DSP formulas during UI/CSS work.
 */
(function (root) {
  'use strict';

  const EPS = 1e-12;
  const toDb = (x) => 20 * Math.log10(Math.max(EPS, Math.abs(x)));
  const fromDb = (db) => Math.pow(10, db / 20);

  // -------------------------------------------------------------------------
  // 1. ITU-R BS.1770-4 K-Weighting & RBJ Bi-Quad Filter Designers
  // -------------------------------------------------------------------------
  function designKWeightStage1(sr) {
    const f0 = 1681.974450955533;
    const G = 3.999843853973347;
    const Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sr);
    const Vh = Math.pow(10, G / 20);
    const Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    return {
      b0: (Vh + (Vb * K) / Q + K * K) / a0,
      b1: (2 * (K * K - Vh)) / a0,
      b2: (Vh - (Vb * K) / Q + K * K) / a0,
      a1: (2 * (K * K - 1)) / a0,
      a2: (1 - K / Q + K * K) / a0,
    };
  }

  function designKWeightStage2(sr) {
    const f0 = 38.13547087602444;
    const Q = 0.5003270373238773;
    const K = Math.tan((Math.PI * f0) / sr);
    const a0 = 1 + K / Q + K * K;
    return {
      b0: 1 / a0,
      b1: -2 / a0,
      b2: 1 / a0,
      a1: (2 * (K * K - 1)) / a0,
      a2: (1 - K / Q + K * K) / a0,
    };
  }

  function designRBJ(type, freq, sr, Q, gainDb) {
    const q = Q === undefined ? 0.7071 : Q;
    const g = gainDb === undefined ? 0 : gainDb;
    const f = Math.max(10, Math.min(sr * 0.48, freq));
    const w0 = (2 * Math.PI * f) / sr;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    const A = Math.pow(10, g / 40);
    const alpha = sin / (2 * Math.max(0.1, q));

    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    if (type === 'lowpass') {
      b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
      a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
    } else if (type === 'highpass') {
      b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
      a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
    } else if (type === 'peaking') {
      b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
      a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
    } else if (type === 'lowshelf') {
      const s2 = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) - (A - 1) * cos + s2);
      b1 = 2 * A * ((A - 1) - (A + 1) * cos);
      b2 = A * ((A + 1) - (A - 1) * cos - s2);
      a0 = (A + 1) + (A - 1) * cos + s2;
      a1 = -2 * ((A - 1) + (A + 1) * cos);
      a2 = (A + 1) + (A - 1) * cos - s2;
    } else if (type === 'highshelf') {
      const s2 = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * cos + s2);
      b1 = -2 * A * ((A - 1) + (A + 1) * cos);
      b2 = A * ((A + 1) + (A - 1) * cos - s2);
      a0 = (A + 1) - (A - 1) * cos + s2;
      a1 = 2 * ((A - 1) - (A + 1) * cos);
      a2 = (A + 1) - (A - 1) * cos - s2;
    } else if (type === 'notch') {
      b0 = 1; b1 = -2 * cos; b2 = 1;
      a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
    }
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
  }

  function applyBiquad(input, c) {
    const out = new Float32Array(input.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const b0 = c.b0, b1 = c.b1, b2 = c.b2, a1 = c.a1, a2 = c.a2;
    for (let i = 0; i < input.length; i++) {
      const x0 = input[i];
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      out[i] = y0;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // 2. 4x Oversampled True Peak Detector (Polyphase Windowed-Sinc FIR)
  // -------------------------------------------------------------------------
  const TP_PHASES = (function () {
    const taps = 12;
    const phases = [];
    for (let p = 0; p < 4; p++) {
      const h = new Float64Array(taps);
      const frac = p / 4;
      let sum = 0;
      for (let k = 0; k < taps; k++) {
        const n = k - (taps / 2 - 1) - frac;
        const sinc = Math.abs(n) < 1e-9 ? 1 : Math.sin(Math.PI * n) / (Math.PI * n);
        const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * (k + 0.5)) / taps);
        h[k] = sinc * win;
        sum += h[k];
      }
      for (let k = 0; k < taps; k++) h[k] /= sum;
      phases.push(h);
    }
    return phases;
  })();

  function measureTruePeakLinear(ch) {
    let peak = 0;
    const n = ch.length;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
      if (i >= 6 && i + 6 < n) {
        for (let p = 1; p < 4; p++) {
          const h = TP_PHASES[p];
          let acc = 0;
          for (let k = 0; k < 12; k++) acc += ch[i - 5 + k] * h[k];
          const ap = Math.abs(acc);
          if (ap > peak) peak = ap;
        }
      }
    }
    return peak;
  }

  // -------------------------------------------------------------------------
  // 3. Radix-2 Cooley-Tukey FFT & 7-Band Spectral Analyzer + Hum/Resonance Scan
  // -------------------------------------------------------------------------
  function fftInPlace(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wRe = Math.cos(ang), wIm = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let curRe = 1, curIm = 0;
        const half = len >> 1;
        for (let j = 0; j < half; j++) {
          const uRe = re[i + j], uIm = im[i + j];
          const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm;
          const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe;
          re[i + j] = uRe + vRe; im[i + j] = uIm + vIm;
          re[i + j + half] = uRe - vRe; im[i + j + half] = uIm - vIm;
          const nRe = curRe * wRe - curIm * wIm;
          curIm = curRe * wIm + curIm * wRe;
          curRe = nRe;
        }
      }
    }
  }

  const SEVEN_BANDS = [
    { id: 'sub', label: 'Sub (20-60Hz)', ko: '초저역 (20-60Hz)', lo: 20, hi: 60 },
    { id: 'bass', label: 'Bass (60-200Hz)', ko: '베이스 (60-200Hz)', lo: 60, hi: 200 },
    { id: 'mud', label: 'Low-Mid/Mud (200-400Hz)', ko: '머드/두께 (200-400Hz)', lo: 200, hi: 400 },
    { id: 'box', label: 'Mid/Box (400-800Hz)', ko: '박스/중역 (400-800Hz)', lo: 400, hi: 800 },
    { id: 'presence', label: 'Presence (800-3kHz)', ko: '존재감 (800-3kHz)', lo: 800, hi: 3000 },
    { id: 'sibilance', label: 'Brilliance/Sib (3k-8kHz)', ko: '치찰/선명 (3k-8kHz)', lo: 3000, hi: 8000 },
    { id: 'air', label: 'Air (8k-20kHz)', ko: '에어감 (8k-20kHz)', lo: 8000, hi: 20000 },
  ];

  function computeSpectralProfile(L, R, sr) {
    const N = 4096;
    const hop = 2048;
    const win = new Float64Array(N);
    let winNorm = 0;
    for (let i = 0; i < N; i++) {
      win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
      winNorm += win[i] * win[i];
    }
    const psd = new Float64Array(N / 2 + 1);
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    let frames = 0;
    const total = L.length;
    for (let start = 0; start + N <= total; start += hop) {
      for (let i = 0; i < N; i++) {
        re[i] = 0.5 * (L[start + i] + R[start + i]) * win[i];
        im[i] = 0;
      }
      fftInPlace(re, im);
      for (let k = 0; k <= N / 2; k++) {
        const mag2 = (re[k] * re[k] + im[k] * im[k]) / (N * winNorm);
        psd[k] += k === 0 || k === N / 2 ? mag2 : 2 * mag2;
      }
      frames++;
    }
    if (frames === 0) frames = 1;
    for (let k = 0; k <= N / 2; k++) psd[k] /= frames;

    const binHz = sr / N;
    const bands = {};
    let totalPow = EPS;
    for (let i = 0; i < SEVEN_BANDS.length; i++) {
      const b = SEVEN_BANDS[i];
      const k0 = Math.max(1, Math.floor(b.lo / binHz));
      const k1 = Math.min(N / 2, Math.ceil(b.hi / binHz));
      let sum = 0;
      for (let k = k0; k <= k1; k++) sum += psd[k];
      bands[b.id] = {
        dbfs: Number((10 * Math.log10(Math.max(EPS, sum))).toFixed(2)),
        power: sum,
      };
      totalPow += sum;
    }
    for (let i = 0; i < SEVEN_BANDS.length; i++) {
      const b = SEVEN_BANDS[i];
      bands[b.id].share_pct = Number(((bands[b.id].power / totalPow) * 100).toFixed(1));
      delete bands[b.id].power;
    }

    // Hum detection at 50 Hz & 60 Hz vs local neighborhood
    function humProminence(hz) {
      const k = Math.round(hz / binHz);
      if (k < 2 || k + 2 > N / 2) return 0;
      const center = psd[k];
      const neigh = 0.25 * (psd[k - 2] + psd[k - 1] + psd[k + 1] + psd[k + 2]);
      return Number((10 * Math.log10(Math.max(EPS, center) / Math.max(EPS, neigh))).toFixed(2));
    }

    // AI Shimmer index (metallic 6-15kHz narrow-peak concentration)
    const k6 = Math.floor(6000 / binHz);
    const k15 = Math.min(N / 2 - 2, Math.ceil(15000 / binHz));
    let hfPeak = 0, hfSum = 0, hfCnt = 0;
    for (let k = k6; k <= k15; k++) {
      if (psd[k] > hfPeak) hfPeak = psd[k];
      hfSum += psd[k];
      hfCnt++;
    }
    const hfMean = hfSum / Math.max(1, hfCnt);
    const hfShimmerCrestDb = Number((10 * Math.log10(Math.max(EPS, hfPeak) / Math.max(EPS, hfMean))).toFixed(2));

    return {
      bands,
      hum_50hz_prom_db: humProminence(50),
      hum_60hz_prom_db: humProminence(60),
      hf_shimmer_crest_db: hfShimmerCrestDb,
    };
  }

  // -------------------------------------------------------------------------
  // 4. Full Stereo Buffer Analysis (Ear Telemetry JSON)
  // -------------------------------------------------------------------------
  function analyzeStereoBuffer(L, R, sr) {
    const sampleRate = sr || 48000;
    const n = L.length;
    let sumL = 0, sumR = 0, sqL = 0, sqR = 0, cross = 0;
    let sqM = 0, sqS = 0, samplePeak = 0, clipCount = 0;
    let clickCount = 0;
    for (let i = 0; i < n; i++) {
      const l = L[i], r = R[i];
      sumL += l; sumR += r;
      sqL += l * l; sqR += r * r;
      cross += l * r;
      const m = 0.5 * (l + r);
      const s = 0.5 * (l - r);
      sqM += m * m; sqS += s * s;
      const al = Math.abs(l), ar = Math.abs(r);
      if (al > samplePeak) samplePeak = al;
      if (ar > samplePeak) samplePeak = ar;
      if (al >= 0.9999) clipCount++;
      if (ar >= 0.9999) clipCount++;
      if (i > 1 && (Math.abs(l - 2 * L[i - 1] + L[i - 2]) > 0.85 || Math.abs(r - 2 * R[i - 1] + R[i - 2]) > 0.85)) {
        clickCount++;
      }
    }
    const dcL = sumL / Math.max(1, n), dcR = sumR / Math.max(1, n);
    const rmsStereo = Math.sqrt((sqL + sqR) / Math.max(1, 2 * n));
    const rmsMono = Math.sqrt(sqM / Math.max(1, n));
    const rmsSide = Math.sqrt(sqS / Math.max(1, n));
    const phaseCorr = cross / Math.max(EPS, Math.sqrt(sqL * sqR));
    const stereoWidth = rmsSide / Math.max(EPS, rmsMono + rmsSide);
    const monoLossDb = toDb(rmsMono / Math.max(EPS, rmsStereo));

    const lp120 = designRBJ('lowpass', 120, sampleRate, 0.7071);
    const lowL = applyBiquad(L, lp120);
    const lowR = applyBiquad(R, lp120);
    let lSqL = 0, lSqR = 0, lCross = 0;
    for (let i = 0; i < n; i++) {
      lSqL += lowL[i] * lowL[i];
      lSqR += lowR[i] * lowR[i];
      lCross += lowL[i] * lowR[i];
    }
    const lowPhaseCorr = lCross / Math.max(EPS, Math.sqrt(lSqL * lSqR));

    const k1 = designKWeightStage1(sampleRate);
    const k2 = designKWeightStage2(sampleRate);
    const kL = applyBiquad(applyBiquad(L, k1), k2);
    const kR = applyBiquad(applyBiquad(R, k1), k2);

    const block400 = Math.round(sampleRate * 0.4);
    const hop100 = Math.round(sampleRate * 0.1);
    const energies = [];
    let momentaryMax = -70;
    for (let start = 0; start + block400 <= n; start += hop100) {
      let eL = 0, eR = 0;
      for (let i = start; i < start + block400; i++) {
        eL += kL[i] * kL[i];
        eR += kR[i] * kR[i];
      }
      const z = (eL + eR) / block400;
      energies.push(z);
      const mLu = -0.691 + 10 * Math.log10(Math.max(EPS, z));
      if (mLu > momentaryMax) momentaryMax = mLu;
    }
    const absThresh = Math.pow(10, (-70 + 0.691) / 10);
    const gated1 = energies.filter((z) => z > absThresh);
    let integratedLufs = -70;
    if (gated1.length > 0) {
      let sum1 = 0;
      for (let i = 0; i < gated1.length; i++) sum1 += gated1[i];
      const mean1 = sum1 / gated1.length;
      const relThresh = mean1 * Math.pow(10, -10 / 10);
      const gated2 = gated1.filter((z) => z > relThresh);
      let mean2 = mean1;
      if (gated2.length > 0) {
        let sum2 = 0;
        for (let i = 0; i < gated2.length; i++) sum2 += gated2[i];
        mean2 = sum2 / gated2.length;
      }
      integratedLufs = -0.691 + 10 * Math.log10(Math.max(EPS, mean2));
    }

    const block3s = Math.round(sampleRate * 3.0);
    const stLufs = [];
    if (n >= block3s) {
      for (let start = 0; start + block3s <= n; start += hop100) {
        let eL = 0, eR = 0;
        for (let i = start; i < start + block3s; i++) {
          eL += kL[i] * kL[i];
          eR += kR[i] * kR[i];
        }
        const z = (eL + eR) / block3s;
        const lu = -0.691 + 10 * Math.log10(Math.max(EPS, z));
        if (lu > -70) stLufs.push(lu);
      }
    }
    let lra = 0;
    let shortTermMax = integratedLufs;
    if (stLufs.length > 0) {
      shortTermMax = stLufs[0];
      let stSum = 0;
      for (let i = 0; i < stLufs.length; i++) {
        if (stLufs[i] > shortTermMax) shortTermMax = stLufs[i];
        stSum += stLufs[i];
      }
      const stMean = stSum / stLufs.length;
      const relSt = stLufs.filter((v) => v >= stMean - 20).sort((a, b) => a - b);
      if (relSt.length >= 2) {
        const p10 = relSt[Math.floor(relSt.length * 0.1)];
        const p95 = relSt[Math.min(relSt.length - 1, Math.floor(relSt.length * 0.95))];
        lra = Math.max(0, p95 - p10);
      }
    }

    const tpLin = Math.max(measureTruePeakLinear(L), measureTruePeakLinear(R));
    const truePeakDbtp = toDb(tpLin);
    const samplePeakDbfs = toDb(samplePeak);
    const crestFactorDb = samplePeakDbfs - toDb(rmsStereo);
    const plrDb = truePeakDbtp - integratedLufs;
    const psrDb = truePeakDbtp - shortTermMax;
    const spec = computeSpectralProfile(L, R, sampleRate);

    return {
      sample_rate: sampleRate,
      duration_sec: Number((n / sampleRate).toFixed(2)),
      integrated_lufs: Number(integratedLufs.toFixed(2)),
      short_term_lufs: Number(shortTermMax.toFixed(2)),
      momentary_max_lufs: Number(momentaryMax.toFixed(2)),
      lra_lu: Number(lra.toFixed(2)),
      true_peak_dbtp: Number(truePeakDbtp.toFixed(2)),
      sample_peak_dbfs: Number(samplePeakDbfs.toFixed(2)),
      crest_factor_db: Number(crestFactorDb.toFixed(2)),
      plr_db: Number(plrDb.toFixed(2)),
      psr_db: Number(psrDb.toFixed(2)),
      phase_correlation: Number(phaseCorr.toFixed(3)),
      low_end_phase_correlation: Number(lowPhaseCorr.toFixed(3)),
      stereo_width: Number(stereoWidth.toFixed(3)),
      mono_sum_loss_db: Number(monoLossDb.toFixed(2)),
      dc_offset: Number(Math.max(Math.abs(dcL), Math.abs(dcR)).toFixed(5)),
      clipping_count: clipCount,
      click_count: clickCount,
      hum_50hz_prom_db: spec.hum_50hz_prom_db,
      hum_60hz_prom_db: spec.hum_60hz_prom_db,
      hf_shimmer_crest_db: spec.hf_shimmer_crest_db,
      band_energy_7band: spec.bands,
    };
  }

  // -------------------------------------------------------------------------
  // 5. Offline DSP Patch Processor (Matches DAW Reversible Insert Chain)
  // -------------------------------------------------------------------------
  function applyDspPatch(L, R, sr, patch) {
    const p = patch || {};
    let outL = new Float32Array(L);
    let outR = new Float32Array(R);

    if (p.dcRemove || p.hpfHz) {
      const hz = p.hpfHz || 20;
      const c = designRBJ('highpass', hz, sr, 0.7071);
      outL = applyBiquad(outL, c);
      outR = applyBiquad(outR, c);
    }

    if (p.monoBelowHz && p.monoBelowHz > 20) {
      // Preserve Mid exactly. High-pass only Side, so a centred source
      // cannot cancel at the crossover. Never infer polarity from level alone.
      const side = new Float32Array(outL.length);
      for (let i = 0; i < side.length; i++) side[i] = (outL[i] - outR[i]) * 0.5;
      let filtered = applyBiquad(side, designRBJ('highpass', p.monoBelowHz, sr, 0.7071));
      const rescue = p.invertLowR ? applyBiquad(side, designRBJ('lowpass', p.monoBelowHz, sr, 0.7071)) : null;
      if (rescue) filtered = applyBiquad(filtered, designRBJ('highpass', p.monoBelowHz, sr, 0.7071));
      for (let i = 0; i < side.length; i++) {
        const mid = (outL[i] + outR[i]) * 0.5 + (rescue ? rescue[i] : 0);
        outL[i] = mid + filtered[i];
        outR[i] = mid - filtered[i];
      }
    }

    if (Array.isArray(p.eq)) {
      for (let i = 0; i < p.eq.length; i++) {
        const b = p.eq[i];
        const c = designRBJ(b.type || 'peaking', b.freq, sr, b.q || 1.2, b.gainDb || 0);
        outL = applyBiquad(outL, c);
        outR = applyBiquad(outR, c);
      }
    }

    function applyTruePeakLimiter(bufL, bufR, ceilingDbtp, makeupDb) {
      const n = bufL.length;
      const ceilLin = fromDb(ceilingDbtp - 0.05);
      const preGain = makeupDb ? fromDb(makeupDb) : 1.0;
      const lookahead = Math.max(1, Math.round(sr * 0.005)); // 5 ms lookahead
      const tmpL = new Float32Array(n);
      const tmpR = new Float32Array(n);
      const peakEnv = new Float32Array(n);

      for (let i = 0; i < n; i++) {
        tmpL[i] = bufL[i] * preGain;
        tmpR[i] = bufR[i] * preGain;
      }

      // 4x oversampled inter-sample peak envelope
      for (let i = 0; i < n; i++) {
        let pk = Math.max(Math.abs(tmpL[i]), Math.abs(tmpR[i]));
        if (i >= 6 && i + 6 < n) {
          for (let ph = 1; ph < 4; ph++) {
            const h = TP_PHASES[ph];
            let accL = 0, accR = 0;
            for (let k = 0; k < 12; k++) {
              accL += tmpL[i - 5 + k] * h[k];
              accR += tmpR[i - 5 + k] * h[k];
            }
            const ap = Math.max(Math.abs(accL), Math.abs(accR));
            if (ap > pk) pk = ap;
          }
        }
        peakEnv[i] = pk;
      }

      // Forward lookahead max-hold + smooth release gain reduction
      const gainCurve = new Float32Array(n);
      let gr = 1.0;
      const rel = Math.exp(-1 / (sr * 0.09));
      for (let i = 0; i < n; i++) {
        const end = Math.min(n - 1, i + lookahead);
        let winPk = peakEnv[i];
        for (let j = i + 1; j <= end; j++) {
          if (peakEnv[j] > winPk) winPk = peakEnv[j];
        }
        const needed = winPk > ceilLin ? ceilLin / winPk : 1.0;
        if (needed < gr) {
          gr = needed; // instant lookahead catch prevents overshoot
        } else {
          gr = rel * gr + (1 - rel) * needed;
        }
        gainCurve[i] = gr;
      }

      // Zero-phase short smoothing (2ms moving average) to eliminate sharp gain edges
      const sm = Math.max(1, Math.round(sr * 0.0015));
      const resL = new Float32Array(n);
      const resR = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        // Use minimum in local smoothing neighborhood to strictly preserve ceiling
        let gMin = gainCurve[i];
        const s0 = Math.max(0, i - sm);
        const s1 = Math.min(n - 1, i + sm);
        for (let j = s0; j <= s1; j++) {
          if (gainCurve[j] < gMin) gMin = gainCurve[j];
        }
        resL[i] = tmpL[i] * gMin;
        resR[i] = tmpR[i] * gMin;
      }
      return { L: resL, R: resR };
    }

    if (p.ceilingDbtp !== undefined) {
      const lim = applyTruePeakLimiter(outL, outR, p.ceilingDbtp, p.makeupDb || 0);
      outL = lim.L;
      outR = lim.R;
    }

    if (p.matchLufsTarget !== undefined && p.matchLufsTarget !== null) {
      const cur = analyzeStereoBuffer(outL, outR, sr);
      const deltaDb = Math.max(-12, Math.min(12, p.matchLufsTarget - cur.integrated_lufs));
      const g = fromDb(deltaDb);
      for (let i = 0; i < outL.length; i++) {
        outL[i] *= g;
        outR[i] *= g;
      }
      if (p.ceilingDbtp !== undefined) {
        const lim2 = applyTruePeakLimiter(outL, outR, p.ceilingDbtp, 0);
        outL = lim2.L;
        outR = lim2.R;
      }
    }

    return { L: outL, R: outR };
  }

  // -------------------------------------------------------------------------
  // 6. 5-Scenario Synthetic Engineering Verification Suite
  // -------------------------------------------------------------------------
  function synthMix(sr, durSec, opts) {
    const o = opts || {};
    const n = Math.floor(sr * durSec);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    let rng = 1337;
    const rand = () => { rng = (rng * 16807) % 2147483647; return (rng / 2147483647) * 2 - 1; };

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const beat = (t * 2) % 1;
      const kickEnv = Math.exp(-beat * 14);
      const kickFreq = 55 + 90 * Math.exp(-beat * 35);
      const kick = Math.sin(2 * Math.PI * kickFreq * t) * kickEnv * 0.28;
      const bass = Math.sin(2 * Math.PI * 82.4 * t) * 0.14 + Math.sin(2 * Math.PI * 164.8 * t) * 0.06;
      const padL = (Math.sin(2 * Math.PI * 440 * t) + 0.6 * Math.sin(2 * Math.PI * 659.25 * t)) * 0.06;
      const padR = (Math.sin(2 * Math.PI * 441.2 * t) + 0.6 * Math.sin(2 * Math.PI * 660.5 * t)) * 0.06;
      const vox = (Math.sin(2 * Math.PI * 1200 * t) * 0.05 + Math.sin(2 * Math.PI * 2400 * t) * 0.03) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * t));
      const air = rand() * 0.012;

      let l = kick + bass + padL + vox + air;
      let r = kick + bass + padR + vox + air;

      if (o.mud) {
        const m = (Math.sin(2 * Math.PI * 260 * t) + 0.8 * Math.sin(2 * Math.PI * 330 * t)) * 0.24;
        l += m; r += m;
      }
      if (o.aiPhaseShimmer) {
        const badBass = Math.sin(2 * Math.PI * 75 * t) * 0.25;
        const shim = (Math.sin(2 * Math.PI * 6800 * t) * 0.14 + Math.sin(2 * Math.PI * 12500 * t) * 0.09) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 9 * t));
        l += badBass + shim;
        r += -badBass * 0.95 - shim * 0.7;
      }
      if (o.sibilance) {
        const sibEnv = ((t * 4) % 1) < 0.18 ? 1 : 0.1;
        const sib = (Math.sin(2 * Math.PI * 6200 * t) + 0.7 * Math.sin(2 * Math.PI * 7100 * t)) * 0.22 * sibEnv;
        l += sib; r += sib;
      }
      if (o.clippedHot) {
        l = Math.max(-1, Math.min(1, l * 3.6 + 0.045));
        r = Math.max(-1, Math.min(1, r * 3.6 + 0.045));
      }

      L[i] = l;
      R[i] = r;
    }
    return { L, R, sr };
  }

  function runVerificationSuite() {
    const sr = 48000;
    const scenarios = [
      {
        name: '1_clean_reference_mix',
        synth: () => synthMix(sr, 4.0),
        patch: { hpfHz: 25, ceilingDbtp: -1.0 },
        assert: (b, a) => a.clipping_count === 0 && a.true_peak_dbtp <= -0.95 && a.phase_correlation > 0.7,
      },
      {
        name: '2_muddy_mix_cut_and_lufs_ab',
        synth: () => synthMix(sr, 4.0, { mud: true }),
        patch: { eq: [{ type: 'peaking', freq: 295, q: 1.4, gainDb: -4.5 }], ceilingDbtp: -1.0 },
        matchBeforeLufs: true,
        assert: (b, a) => {
          const relBefore = b.band_energy_7band.mud.dbfs - b.band_energy_7band.presence.dbfs;
          const relAfter = a.band_energy_7band.mud.dbfs - a.band_energy_7band.presence.dbfs;
          return (
            relAfter < relBefore - 3.5 &&
            Math.abs(a.integrated_lufs - b.integrated_lufs) <= 0.45 &&
            a.true_peak_dbtp <= -0.95 &&
            a.clipping_count === 0
          );
        },
      },
      {
        name: '3_ai_audio_phase_collapse_and_shimmer_rescue',
        synth: () => synthMix(sr, 4.0, { aiPhaseShimmer: true }),
        patch: {
          monoBelowHz: 120,
          invertLowR: true,
          eq: [
            { type: 'peaking', freq: 6800, q: 2.2, gainDb: -5.5 },
            { type: 'peaking', freq: 12500, q: 2.0, gainDb: -4.0 },
          ],
          ceilingDbtp: -1.0,
        },
        assert: (b, a) =>
          b.low_end_phase_correlation < 0.2 &&
          a.low_end_phase_correlation > 0.9 &&
          a.band_energy_7band.sibilance.dbfs < b.band_energy_7band.sibilance.dbfs - 2.5 &&
          a.true_peak_dbtp <= -0.95 &&
          a.clipping_count === 0,
      },
      {
        name: '4_sibilant_vocal_fatigue_guardrail',
        synth: () => synthMix(sr, 4.0, { sibilance: true }),
        patch: { eq: [{ type: 'peaking', freq: 6500, q: 2.0, gainDb: -5.0 }], ceilingDbtp: -1.0 },
        matchBeforeLufs: true,
        assert: (b, a) => {
          const relBefore = b.band_energy_7band.sibilance.dbfs - b.band_energy_7band.presence.dbfs;
          const relAfter = a.band_energy_7band.sibilance.dbfs - a.band_energy_7band.presence.dbfs;
          return (
            relAfter < relBefore - 3.5 &&
            Math.abs(a.integrated_lufs - b.integrated_lufs) <= 0.45 &&
            a.true_peak_dbtp <= -0.95 &&
            a.clipping_count === 0
          );
        },
      },
      {
        name: '5_clipped_dc_hot_master_recovery',
        synth: () => synthMix(sr, 4.0, { clippedHot: true }),
        patch: { dcRemove: true, hpfHz: 25, makeupDb: -3.5, ceilingDbtp: -1.0 },
        assert: (b, a) =>
          b.clipping_count > 0 &&
          b.dc_offset > 0.01 &&
          a.dc_offset < 0.002 &&
          a.clipping_count === 0 &&
          a.true_peak_dbtp <= -0.95,
      },
    ];

    const results = [];
    let allPass = true;
    for (let i = 0; i < scenarios.length; i++) {
      const sc = scenarios[i];
      const raw = sc.synth();
      const before = analyzeStereoBuffer(raw.L, raw.R, raw.sr);
      const patch = Object.assign({}, sc.patch);
      if (sc.matchBeforeLufs) patch.matchLufsTarget = before.integrated_lufs;
      const processed = applyDspPatch(raw.L, raw.R, raw.sr, patch);
      const after = analyzeStereoBuffer(processed.L, processed.R, raw.sr);
      const pass = sc.assert(before, after);
      if (!pass) allPass = false;
      results.push({ scenario: sc.name, pass, before, after });
    }
    return { all_pass: allPass, scenarios: results };
  }

  root.MS_METRICS_CORE = {
    SEVEN_BANDS,
    designKWeightStage1,
    designKWeightStage2,
    designRBJ,
    applyBiquad,
    analyzeStereoBuffer,
    measureTruePeakLinear,
    applyDspPatch,
    synthMix,
    runVerificationSuite,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
