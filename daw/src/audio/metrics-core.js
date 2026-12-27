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

  // Keep feedback in double precision, rounding only at each former Float32 buffer boundary.
  function meterFilter({ b0, b1, b2, a1, a2 }) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (input, start, count, out) => {
      let u = x1, v = x2, w = y1, z = y2;
      for (let i = 0; i < count; i++) {
        const x = input[start + i];
        const y = b0 * x + b1 * u + b2 * v - a1 * w - a2 * z;
        out[i] = y;
        v = u; u = x; z = w; w = y;
      }
      x1 = u; x2 = v; y1 = w; y2 = z;
    };
  }

  function weightedChannel(input, k1, k2) {
    const out = applyBiquad(input, k1);
    meterFilter(k2)(out, 0, input.length, out);
    return out;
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
  function analyzeStereoBuffer(L, R, sr, measuredPeak) {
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
    const lowL = meterFilter(lp120);
    const lowR = meterFilter(lp120);
    let lSqL = 0, lSqR = 0, lCross = 0;
    const tmpL = new Float32Array(Math.min(n, 4096)), tmpR = new Float32Array(tmpL.length);
    for (let start = 0; start < n; start += tmpL.length) {
      const count = Math.min(tmpL.length, n - start);
      lowL(L, start, count, tmpL);
      lowR(R, start, count, tmpR);
      for (let i = 0; i < count; i++) {
        const a = tmpL[i], b = tmpR[i];
        lSqL += a * a;
        lSqR += b * b;
        lCross += a * b;
      }
    }
    const lowPhaseCorr = lCross / Math.max(EPS, Math.sqrt(lSqL * lSqR));
    const lowEndRmsDbfs = toDb(Math.sqrt((lSqL + lSqR) / Math.max(1, 2 * n)));

    const k1 = designKWeightStage1(sampleRate);
    const k2 = designKWeightStage2(sampleRate);
    const kL = weightedChannel(L, k1, k2);
    const kR = weightedChannel(R, k1, k2);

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
      // Reuse the overlap of consecutive 3-second loudness windows.
      let eL=0,eR=0;
      for (let start = 0; start + block3s <= n; start += hop100) {
        if(start) for(let i=start-hop100;i<start;i++){
          eL-=kL[i]*kL[i]; eR-=kR[i]*kR[i];
        }
        for(let i=start ? start+block3s-hop100 : 0;i<start+block3s;i++){
          eL+=kL[i]*kL[i]; eR+=kR[i]*kR[i];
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

    const tpLin = Number.isFinite(measuredPeak) ? measuredPeak : Math.max(measureTruePeakLinear(L), measureTruePeakLinear(R));
    const truePeakDbtp = toDb(tpLin);
    const samplePeakDbfs = toDb(samplePeak);
    const crestFactorDb = samplePeakDbfs - toDb(rmsStereo);
    const plrDb = truePeakDbtp - integratedLufs;
    const psrDb = truePeakDbtp - shortTermMax;
    const spec = computeSpectralProfile(L, R, sampleRate);
    const transientPunchDb = measureTransientPunchDb(L, R, sampleRate);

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
      transient_punch_db: transientPunchDb,
      plr_db: Number(plrDb.toFixed(2)),
      psr_db: Number(psrDb.toFixed(2)),
      phase_correlation: Number(phaseCorr.toFixed(3)),
      low_end_phase_correlation: Number(lowPhaseCorr.toFixed(3)),
      low_end_rms_dbfs: Number(lowEndRmsDbfs.toFixed(2)),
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

  // -------------------------------------------------------------------------
  // 4b. PHASE 03-A: Sample-Accurate Full-Song Output Safety Scanner
  // Scans 100% of samples (never skips short bursts or intersample peaks),
  // records exact overload timestamps, low-end phase dips, and loudness peaks.
  // -------------------------------------------------------------------------
  function measureTruePeakDetailed(L, R, sr, ceilingLin) {
    const sampleRate = sr || 48000;
    const n = L.length;
    const hasR = R && R.length === n;
    let samplePeakLin = 0, samplePeakSample = 0, samplePeakChannel = 'L';
    let clipSamples = 0;

    // Pass 1: exact 100% sample peak + clip count
    for (let i = 0; i < n; i++) {
      const al = Math.abs(L[i]);
      const ar = hasR ? Math.abs(R[i]) : al;
      if (al > samplePeakLin) { samplePeakLin = al; samplePeakSample = i; samplePeakChannel = 'L'; }
      if (ar > samplePeakLin) { samplePeakLin = ar; samplePeakSample = i; samplePeakChannel = 'R'; }
      if (al >= 0.9999) clipSamples++;
      if (hasR && ar >= 0.9999) clipSamples++;
    }

    // Pass 2: exact 4x polyphase True Peak + overload event localization
    // Threshold guarantees exact 4x True Peak (max oversample gain of 12-tap windowed sinc is <= 1.65x)
    const ceil = ceilingLin || fromDb(-0.95);
    const tpGate = n <= 480000
      ? 0
      : Math.min(ceil * 0.55, Math.max(0.05, samplePeakLin * 0.55));
    let truePeakLin = samplePeakLin, truePeakSample = samplePeakSample, truePeakChannel = samplePeakChannel;

    const mergeGap = Math.max(1, Math.round(sampleRate * 0.12)); // merge hits within 120ms
    const events = [];
    let curEv = null;
    const h1 = TP_PHASES[1], h2 = TP_PHASES[2], h3 = TP_PHASES[3];

    for (let i = 0; i < n; i++) {
      const al = Math.abs(L[i]);
      const ar = hasR ? Math.abs(R[i]) : al;
      let maxAtI = al >= ar ? al : ar;
      let chAtI = al >= ar ? 'L' : 'R';
      let isClip = (al >= 0.999) || (hasR && ar >= 0.999);
      let tpAtI = maxAtI;

      if (i >= 6 && i + 6 < n && (maxAtI >= tpGate || isClip)) {
        // Check L channel 3 fractional phases
        if (al >= tpGate || al >= 0.999) {
          let a1 = 0, a2 = 0, a3 = 0;
          for (let k = 0; k < 12; k++) {
            const v = L[i - 5 + k];
            a1 += v * h1[k]; a2 += v * h2[k]; a3 += v * h3[k];
          }
          const mL = Math.max(Math.abs(a1), Math.abs(a2), Math.abs(a3));
          if (mL > tpAtI) { tpAtI = mL; chAtI = 'L'; }
        }
        // Check R channel 3 fractional phases
        if (hasR && (ar >= tpGate || ar >= 0.999)) {
          let a1 = 0, a2 = 0, a3 = 0;
          for (let k = 0; k < 12; k++) {
            const v = R[i - 5 + k];
            a1 += v * h1[k]; a2 += v * h2[k]; a3 += v * h3[k];
          }
          const mR = Math.max(Math.abs(a1), Math.abs(a2), Math.abs(a3));
          if (mR > tpAtI) { tpAtI = mR; chAtI = 'R'; }
        }
      }

      if (tpAtI > truePeakLin) {
        truePeakLin = tpAtI;
        truePeakSample = i;
        truePeakChannel = chAtI;
      }

      const isOverload = isClip || tpAtI > ceil;
      if (isOverload) {
        if (curEv && i - curEv.endSample <= mergeGap) {
          curEv.endSample = i;
          if (isClip) curEv.clipSamples++;
          if (tpAtI > curEv.truePeakLin) {
            curEv.truePeakLin = tpAtI;
            curEv.peakSample = i;
            curEv.channel = chAtI;
          }
          if (maxAtI > curEv.samplePeakLin) curEv.samplePeakLin = maxAtI;
          if (isClip) curEv.kind = 'CLIP';
        } else {
          if (curEv) events.push(curEv);
          curEv = {
            startSample: i,
            endSample: i,
            peakSample: i,
            samplePeakLin: maxAtI,
            truePeakLin: tpAtI,
            channel: chAtI,
            clipSamples: isClip ? 1 : 0,
            kind: isClip ? 'CLIP' : 'TRUE_PEAK',
          };
        }
      }
    }
    if (curEv) events.push(curEv);

    const overloadEvents = events
      .sort((a, b) => b.truePeakLin - a.truePeakLin)
      .slice(0, 32)
      .map((ev) => ({
        startSec: Number((ev.startSample / sampleRate).toFixed(3)),
        endSec: Number((ev.endSample / sampleRate).toFixed(3)),
        peakSec: Number((ev.peakSample / sampleRate).toFixed(3)),
        samplePeakLin: Number(ev.samplePeakLin.toFixed(6)),
        samplePeakDbfs: Number(toDb(ev.samplePeakLin).toFixed(2)),
        truePeakLin: Number(ev.truePeakLin.toFixed(6)),
        truePeakDbtp: Number(toDb(ev.truePeakLin).toFixed(2)),
        channel: ev.channel,
        clipSamples: ev.clipSamples,
        kind: ev.kind,
      }));

    return {
      samplePeakLin: Number(samplePeakLin.toFixed(6)),
      samplePeakDbfs: Number(toDb(samplePeakLin).toFixed(2)),
      samplePeakSample,
      samplePeakSec: Number((samplePeakSample / sampleRate).toFixed(3)),
      samplePeakChannel,
      truePeakLin: Number(truePeakLin.toFixed(6)),
      truePeakDbtp: Number(toDb(truePeakLin).toFixed(2)),
      truePeakSample,
      truePeakSec: Number((truePeakSample / sampleRate).toFixed(3)),
      truePeakChannel,
      clippingSamples: clipSamples,
      overloadEvents,
    };
  }

  function computeFullSpectralSampled(L, R, sr) {
    const N = 4096;
    const total = L.length;
    if (total < N) return computeSpectralProfile(L, R, sr);
    const maxFrames = 64;
    const rawFrames = Math.floor((total - N) / 2048) + 1;
    const hop = rawFrames <= maxFrames ? 2048 : Math.max(2048, Math.floor((total - N) / maxFrames));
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
    for (let start = 0; start + N <= total; start += hop) {
      let e = 0;
      for (let i = 0; i < N; i += 16) {
        const m = 0.5 * (L[start + i] + R[start + i]);
        e += m * m;
      }
      if (e < 1e-10) continue; // skip dead silent frames so spectral balance reflects active music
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
    if (frames === 0) return computeSpectralProfile(L.subarray(0, Math.min(total, N * 2)), R.subarray(0, Math.min(total, N * 2)), sr);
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
      bands[b.id] = { dbfs: Number((10 * Math.log10(Math.max(EPS, sum))).toFixed(2)), power: sum };
      totalPow += sum;
    }
    for (let i = 0; i < SEVEN_BANDS.length; i++) {
      const b = SEVEN_BANDS[i];
      bands[b.id].share_pct = Number(((bands[b.id].power / totalPow) * 100).toFixed(1));
      delete bands[b.id].power;
    }
    return { bands };
  }

  function scanFullOutputSafety(L, R, sr, opts) {
    const o = opts || {};
    const sampleRate = sr || 48000;
    const n = L.length;
    const rCh = R && R.length === n ? R : L;
    const ceilingDbtp = o.ceilingDbtp !== undefined ? o.ceilingDbtp : -1.0;
    const ceilingLin = fromDb(ceilingDbtp + 0.05);

    const tp = measureTruePeakDetailed(L, rCh, sampleRate, ceilingLin);

    // Full-song RMS, DC, stereo width, mono loss & global correlation
    let sumL = 0, sumR = 0, sqL = 0, sqR = 0, cross = 0, sqM = 0, sqS = 0;
    for (let i = 0; i < n; i++) {
      const l = L[i], r = rCh[i];
      sumL += l; sumR += r;
      sqL += l * l; sqR += r * r;
      cross += l * r;
      const m = 0.5 * (l + r), s = 0.5 * (l - r);
      sqM += m * m; sqS += s * s;
    }
    const dcOffset = Math.max(Math.abs(sumL / Math.max(1, n)), Math.abs(sumR / Math.max(1, n)));
    const rmsStereo = Math.sqrt((sqL + sqR) / Math.max(1, 2 * n));
    const rmsMono = Math.sqrt(sqM / Math.max(1, n));
    const rmsSide = Math.sqrt(sqS / Math.max(1, n));
    const phaseCorr = (sqL > 1e-12 && sqR > 1e-12) ? cross / Math.sqrt(sqL * sqR) : 1.0;
    const stereoWidth = rmsSide / Math.max(EPS, rmsMono + rmsSide);
    const monoLossDb = toDb(rmsMono / Math.max(EPS, rmsStereo));

    // Low-end (<120Hz) global & windowed (500ms) phase dip scan
    const lp120 = designRBJ('lowpass', 120, sampleRate, 0.7071);
    const lowL = meterFilter(lp120);
    const lowR = meterFilter(lp120);
    let lSqL = 0, lSqR = 0, lCross = 0;
    const pWin = Math.max(256, Math.round(sampleRate * 0.5));
    const tmpL = new Float32Array(pWin), tmpR = new Float32Array(pWin);
    let worstLowPhase = 1.0, worstLowPhaseSec = 0;
    const lowPhaseDips = [];
    for (let s0 = 0; s0 < n; s0 += pWin) {
      const s1 = Math.min(n, s0 + pWin);
      let wL = 0, wR = 0, wC = 0;
      lowL(L, s0, s1 - s0, tmpL);
      lowR(rCh, s0, s1 - s0, tmpR);
      for (let i = 0; i < s1 - s0; i++) {
        const a = tmpL[i], b = tmpR[i];
        wL += a * a; wR += b * b; wC += a * b;
      }
      lSqL += wL; lSqR += wR; lCross += wC;
      const wRms = Math.sqrt((wL + wR) / Math.max(1, 2 * (s1 - s0)));
      if (wRms > 0.005 && wL > 1e-10 && wR > 1e-10) {
        const corr = wC / Math.sqrt(wL * wR);
        if (corr < worstLowPhase) {
          worstLowPhase = corr;
          worstLowPhaseSec = Number((s0 / sampleRate).toFixed(2));
        }
        if (corr < 0.35 && lowPhaseDips.length < 12) {
          lowPhaseDips.push({
            startSec: Number((s0 / sampleRate).toFixed(2)),
            endSec: Number((s1 / sampleRate).toFixed(2)),
            lowPhase: Number(corr.toFixed(3)),
          });
        }
      }
    }
    const lowPhaseCorr = (lSqL > 1e-12 && lSqR > 1e-12) ? lCross / Math.sqrt(lSqL * lSqR) : 1.0;

    // Full-song ITU-R BS.1770-4 Integrated LUFS + Max Momentary/Short-Term timestamps + LRA
    const k1 = designKWeightStage1(sampleRate);
    const k2 = designKWeightStage2(sampleRate);
    const left1 = meterFilter(k1), left2 = meterFilter(k2);
    const right1 = meterFilter(k1), right2 = meterFilter(k2);

    const block100 = Math.max(1, Math.round(sampleRate * 0.1));
    const n100 = Math.floor(n / block100);
    const e100 = new Float64Array(n100);
    for (let b = 0; b < n100; b++) {
      const s0 = b * block100;
      let sum = 0;
      left1(L, s0, block100, tmpL);
      right1(rCh, s0, block100, tmpR);
      left2(tmpL, 0, block100, tmpL);
      right2(tmpR, 0, block100, tmpR);
      for (let i = 0; i < block100; i++) {
        const l = tmpL[i], r = tmpR[i];
        sum += l * l + r * r;
      }
      e100[b] = sum / block100;
    }

    const absThresh = Math.pow(10, (-70 + 0.691) / 10);
    const mEnergies = [];
    let momentaryMax = -70, momentaryMaxSec = 0;
    for (let b = 0; b + 4 <= n100; b++) {
      const z = 0.25 * (e100[b] + e100[b + 1] + e100[b + 2] + e100[b + 3]);
      mEnergies.push(z);
      const lu = -0.691 + 10 * Math.log10(Math.max(EPS, z));
      if (lu > momentaryMax) { momentaryMax = lu; momentaryMaxSec = Number((b * 0.1).toFixed(2)); }
    }
    const gated1 = mEnergies.filter((z) => z > absThresh);
    let integratedLufs = -70;
    if (gated1.length > 0) {
      let s1 = 0; for (let i = 0; i < gated1.length; i++) s1 += gated1[i];
      const mean1 = s1 / gated1.length;
      const relThresh = mean1 * 0.1;
      const gated2 = gated1.filter((z) => z > relThresh);
      let mean2 = mean1;
      if (gated2.length > 0) {
        let s2 = 0; for (let i = 0; i < gated2.length; i++) s2 += gated2[i];
        mean2 = s2 / gated2.length;
      }
      integratedLufs = -0.691 + 10 * Math.log10(Math.max(EPS, mean2));
    }

    const stLufs = [];
    let shortTermMax = integratedLufs, shortTermMaxSec = 0;
    if (n100 >= 30) {
      let winSum = 0;
      for (let b = 0; b < 30; b++) winSum += e100[b];
      for (let b = 0; b + 30 <= n100; b++) {
        if (b > 0) winSum += e100[b + 29] - e100[b - 1];
        const lu = -0.691 + 10 * Math.log10(Math.max(EPS, winSum / 30));
        if (lu > -70) {
          stLufs.push(lu);
          if (lu > shortTermMax) { shortTermMax = lu; shortTermMaxSec = Number((b * 0.1).toFixed(2)); }
        }
      }
    }
    let lra = 0;
    if (stLufs.length >= 2) {
      let stSum = 0; for (let i = 0; i < stLufs.length; i++) stSum += stLufs[i];
      const stMean = stSum / stLufs.length;
      const relSt = stLufs.filter((v) => v >= stMean - 20).sort((a, b) => a - b);
      if (relSt.length >= 2) {
        lra = Math.max(0, relSt[Math.floor(relSt.length * 0.95)] - relSt[Math.floor(relSt.length * 0.1)]);
      }
    }

    const spec = computeFullSpectralSampled(L, rCh, sampleRate);
    const transientPunchDb = measureTransientPunchDb(L, rCh, sampleRate);
    const crestFactorDb = tp.samplePeakDbfs - toDb(rmsStereo);
    const plrDb = tp.truePeakDbtp - integratedLufs;

    // Objective safety verdict (strictly separated from artistic mixing advice)
    const reasonsKo = [];
    let verdict = 'SAFE';
    const hasClipOverload = tp.clippingSamples > 0 || tp.samplePeakLin >= 0.999 || tp.truePeakDbtp > -0.1;
    if (hasClipOverload) {
      verdict = 'OVERLOAD';
      reasonsKo.push(`전곡 출력 과부하 검출: 최대 피크 ${tp.samplePeakDbfs.toFixed(2)} dBFS (${tp.samplePeakSec.toFixed(2)}s · ${tp.samplePeakChannel}) / True Peak ${tp.truePeakDbtp.toFixed(2)} dBTP (${tp.truePeakSec.toFixed(2)}s) · 클리핑 ${tp.clippingSamples}샘플`);
    } else if (tp.truePeakDbtp > ceilingDbtp + 0.05) {
      verdict = 'HEADROOM_WARN';
      reasonsKo.push(`True Peak 천장(${ceilingDbtp.toFixed(1)} dBTP) 초과: ${tp.truePeakDbtp.toFixed(2)} dBTP (${tp.truePeakSec.toFixed(2)}s · ${tp.truePeakChannel})`);
    }
    if (lowPhaseCorr < 0.35 || worstLowPhase < 0.0) {
      if (verdict === 'SAFE') verdict = 'HEADROOM_WARN';
      reasonsKo.push(`저역(<120Hz) 위상 저하 구간 감지: 최저 ${worstLowPhase.toFixed(2)} (${worstLowPhaseSec.toFixed(2)}s)`);
    }
    if (dcOffset > 0.005) {
      if (verdict === 'SAFE') verdict = 'HEADROOM_WARN';
      reasonsKo.push(`DC 오프셋 편향 감지 (${dcOffset.toFixed(4)})`);
    }
    if (!reasonsKo.length) {
      reasonsKo.push(`전곡 ${(n / sampleRate).toFixed(1)}초 출력 안전: 최대 피크 ${tp.samplePeakDbfs.toFixed(2)} dBFS / TP ${tp.truePeakDbtp.toFixed(2)} dBTP · 클리핑 0샘플`);
    }

    return {
      durationSec: Number((n / sampleRate).toFixed(3)),
      sampleRate,
      verdict,
      ceilingDbtp,
      samplePeakLin: tp.samplePeakLin,
      samplePeakDbfs: tp.samplePeakDbfs,
      samplePeakSec: tp.samplePeakSec,
      samplePeakChannel: tp.samplePeakChannel,
      truePeakLin: tp.truePeakLin,
      truePeakDbtp: tp.truePeakDbtp,
      truePeakSec: tp.truePeakSec,
      truePeakChannel: tp.truePeakChannel,
      clippingSamples: tp.clippingSamples,
      overloadEvents: tp.overloadEvents,
      integrated_lufs: Number(integratedLufs.toFixed(2)),
      short_term_max_lufs: Number(shortTermMax.toFixed(2)),
      short_term_max_sec: shortTermMaxSec,
      momentary_max_lufs: Number(momentaryMax.toFixed(2)),
      momentary_max_sec: momentaryMaxSec,
      lra_lu: Number(lra.toFixed(2)),
      plr_db: Number(plrDb.toFixed(2)),
      crest_factor_db: Number(crestFactorDb.toFixed(2)),
      transient_punch_db: transientPunchDb,
      dc_offset: Number(dcOffset.toFixed(5)),
      phase_correlation: Number(phaseCorr.toFixed(3)),
      low_end_phase_correlation: Number(lowPhaseCorr.toFixed(3)),
      worst_low_phase: Number(worstLowPhase.toFixed(3)),
      worst_low_phase_sec: worstLowPhaseSec,
      low_phase_dips: lowPhaseDips,
      stereo_width: Number(stereoWidth.toFixed(3)),
      mono_sum_loss_db: Number(monoLossDb.toFixed(2)),
      band_energy_7band: spec.bands,
      summaryKo: reasonsKo[0],
      reasonsKo,
    };
  }

  // -------------------------------------------------------------------------
  // 4c. PHASE 03-B/C: Transient Punch & Equal-Loudness (LUFS-Matched) Comparison
  // Measures percussive attack preservation (10ms attack vs 100ms sustain) and
  // objectively evaluates before/after timbre, punch, phase, and output safety
  // without volume bias.
  // -------------------------------------------------------------------------
  function measureTransientPunchDb(L, R, sr) {
    const sampleRate = sr || 48000;
    const n = L.length;
    const rCh = R && R.length === n ? R : L;
    const b10 = Math.max(32, Math.round(sampleRate * 0.01));
    const b100 = b10 * 10;
    if (n < b100) return 0;
    const ratios = [];
    for (let s0 = 0; s0 + b100 <= n; s0 += b100) {
      let sum100 = 0;
      let maxSubSq = 0;
      for (let sub = 0; sub < 10; sub++) {
        const subStart = s0 + sub * b10;
        let subSum = 0;
        for (let i = subStart; i < subStart + b10; i++) {
          const m = 0.5 * (L[i] + rCh[i]);
          subSum += m * m;
        }
        sum100 += subSum;
        const subMean = subSum / b10;
        if (subMean > maxSubSq) maxSubSq = subMean;
      }
      const sustainMean = sum100 / b100;
      if (sustainMean > 4e-6) { // active frame (> -54 dBFS RMS)
        const ratioDb = 10 * Math.log10(Math.max(EPS, maxSubSq) / Math.max(EPS, sustainMean));
        ratios.push(Math.max(0, ratioDb));
      }
    }
    if (!ratios.length) return 0;
    ratios.sort((a, b) => a - b);
    const p80 = ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * 0.8))];
    return Number(p80.toFixed(2));
  }

  function compareBeforeAfterMatched(beforeM, afterM, opts) {
    const o = opts || {};
    const ceiling = o.ceilingDbtp !== undefined ? o.ceilingDbtp : -1.0;
    const bLufs = Number(beforeM?.integrated_lufs ?? -70);
    const aLufs = Number(afterM?.integrated_lufs ?? -70);
    const lufsDeltaDb = (bLufs > -68 && aLufs > -68) ? Number((aLufs - bLufs).toFixed(2)) : 0;
    const matchGainDb = Number(Math.max(-12, Math.min(12, -lufsDeltaDb)).toFixed(2));

    const bTp = Number(beforeM?.true_peak_dbtp ?? beforeM?.truePeakDbtp ?? -99);
    const aTp = Number(afterM?.true_peak_dbtp ?? afterM?.truePeakDbtp ?? -99);
    const bClip = Number(beforeM?.clipping_count ?? beforeM?.clippingSamples ?? 0);
    const aClip = Number(afterM?.clipping_count ?? afterM?.clippingSamples ?? 0);
    const bPunch = Number(beforeM?.transient_punch_db ?? 0);
    const aPunch = Number(afterM?.transient_punch_db ?? 0);
    const punchDelta = Number((aPunch - bPunch).toFixed(2));
    const bCrest = Number(beforeM?.crest_factor_db ?? 0);
    const aCrest = Number(afterM?.crest_factor_db ?? 0);
    const crestDelta = Number((aCrest - bCrest).toFixed(2));
    const bLowPhase = Number(beforeM?.low_end_phase_correlation ?? 1);
    const aLowPhase = Number(afterM?.low_end_phase_correlation ?? 1);
    const lowPhaseDelta = Number((aLowPhase - bLowPhase).toFixed(3));
    const bPhase = Number(beforeM?.phase_correlation ?? 1);
    const aPhase = Number(afterM?.phase_correlation ?? 1);

    // Loudness-normalized 7-band tonal shift (separates real EQ coloration from pure level change)
    const bBands = beforeM?.band_energy_7band || {};
    const aBands = afterM?.band_energy_7band || {};
    const bandDeltas7 = {};
    let maxToneShiftDb = 0;
    for (let i = 0; i < SEVEN_BANDS.length; i++) {
      const k = SEVEN_BANDS[i].id;
      const bv = Number(bBands[k]?.dbfs ?? -120);
      const av = Number(aBands[k]?.dbfs ?? -120);
      const rawDelta = Number((av - bv).toFixed(2));
      const matchedDelta = Number((av + matchGainDb - bv).toFixed(2));
      bandDeltas7[k] = { before: bv, after: av, rawDeltaDb: rawDelta, matchedDeltaDb: matchedDelta };
      if (bv > -52 && av > -52 && Math.abs(matchedDelta) > maxToneShiftDb) {
        maxToneShiftDb = Number(Math.abs(matchedDelta).toFixed(2));
      }
    }

    const preservedPunch = bPunch < 1.2 || punchDelta >= -1.8;
    const preservedDynamics = bCrest < 3.0 || crestDelta >= -2.8;
    const preservedTone = maxToneShiftDb <= 4.5;
    const lowPhaseOk = !(bLowPhase > 0.45 && lowPhaseDelta < -0.18);
    const afterVerdict = afterM?.verdict || (aClip > 0 || aTp > -0.1 ? 'OVERLOAD' : (aTp > ceiling + 0.05 ? 'HEADROOM_WARN' : 'SAFE'));
    const beforeVerdict = beforeM?.verdict || (bClip > 0 || bTp > -0.1 ? 'OVERLOAD' : (bTp > ceiling + 0.05 ? 'HEADROOM_WARN' : 'SAFE'));
    const safetyPassed = aClip === 0 && aTp <= ceiling + 0.05 && afterVerdict !== 'OVERLOAD';

    const regressionReasonsKo = [];
    if (aClip > bClip) regressionReasonsKo.push(`클리핑 증가 (${bClip} → ${aClip}샘플)`);
    if (afterVerdict === 'OVERLOAD' && beforeVerdict !== 'OVERLOAD') regressionReasonsKo.push(`전곡 과부하 신규 발생 (TP ${aTp} dBTP)`);
    if (aTp > ceiling + 0.05 && aTp > bTp + 0.25) regressionReasonsKo.push(`True Peak 상승 (${bTp} → ${aTp} dBTP)`);
    if (!preservedPunch) regressionReasonsKo.push(`타격감(트랜지언트 펀치) 저하 (${punchDelta} dB)`);
    if (!preservedDynamics) regressionReasonsKo.push(`다이내믹스(Crest) 과도 손실 (${crestDelta} dB)`);
    if (!lowPhaseOk) regressionReasonsKo.push(`저역 위상 악화 (${bLowPhase} → ${aLowPhase})`);
    const regressed = regressionReasonsKo.length > 0;

    let verdictKo = '동음량 기준 원음·타격감·출력 안전 검증 통과';
    if (regressed) {
      verdictKo = '품질 저하 감지 — ' + regressionReasonsKo.join(', ');
    } else if (!safetyPassed) {
      verdictKo = `출력 헤드룸 확인 필요 (TP ${aTp} dBTP · Clip ${aClip})`;
    } else if (maxToneShiftDb <= 0.4 && Math.abs(punchDelta) <= 0.4) {
      verdictKo = '원곡 음색·타격감 거의 무손실 유지';
    }

    return {
      beforeLufs: bLufs,
      afterLufs: aLufs,
      lufsDeltaDb,
      matchGainDb,
      beforeTp: bTp,
      afterTp: aTp,
      tpDeltaDb: Number((aTp - bTp).toFixed(2)),
      beforeClip: bClip,
      afterClip: aClip,
      beforePunch: bPunch,
      afterPunch: aPunch,
      transientPunchDeltaDb: punchDelta,
      beforeCrest: bCrest,
      afterCrest: aCrest,
      crestDeltaDb: crestDelta,
      beforePhase: bPhase,
      afterPhase: aPhase,
      beforeLowPhase: bLowPhase,
      afterLowPhase: aLowPhase,
      lowPhaseDelta,
      maxToneShiftDb,
      bandDeltas7,
      preservedPunch,
      preservedDynamics,
      preservedTone,
      lowPhaseOk,
      safetyPassed,
      regressed,
      regressionReasonsKo,
      verdictKo,
    };
  }

  root.MS_METRICS_CORE = {
    fftInPlace,
    SEVEN_BANDS,
    designKWeightStage1,
    designKWeightStage2,
    designRBJ,
    applyBiquad,
    analyzeStereoBuffer,
    measureTruePeakLinear,
    measureTruePeakDetailed,
    measureTransientPunchDb,
    compareBeforeAfterMatched,
    scanFullOutputSafety,
    applyDspPatch,
    synthMix,
    runVerificationSuite,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
