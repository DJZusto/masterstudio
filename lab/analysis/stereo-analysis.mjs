/**
 * MASTER STUDIO® RESTORATION LAB — Stereo & Phase Analysis Module
 *
 * Computes:
 * - Global Mid/Side energy, Side-to-Mid dB, Stereo Width, Global Correlation, Mono Loss dB
 * - 4-Band Phase Correlation & Side/Mid ratio (20-120, 120-500, 500-4000, 4000-16000 Hz)
 * - D08a: High-frequency (4-12 kHz) 20 ms frame-to-frame stereo phase flutter variance
 * - 1-second time-windowed phase & low-end correlation series
 */

import { LR4, powToDb, clamp, makeHann, fftInPlace } from '../core/dsp-math.mjs';

/**
 * GCC-PHAT (Generalized Cross-Correlation with Phase Transform) on 40–600 Hz band.
 * Estimates consistent sub-sample inter-channel delay (positive => R lags behind L).
 * Splits track into two halves to reject time-varying stereo chorus / phaser sweeps!
 */
function estimateGccPhatDelay(L, R, sr) {
  const N = L.length;
  const fftN = 2048;
  const half = fftN >> 1;
  if (N < fftN * 2) {
    return { delaySamples: 0, delayMs: 0, confidence: 0, consistentHalves: false };
  }

  const binHz = sr / fftN;
  const kLo = clamp(Math.round(40 / binHz), 1, half - 4);
  const kHi = clamp(Math.round(Math.min(600, sr * 0.25) / binHz), kLo + 2, half - 1);
  const maxLag = Math.min(Math.round(sr * 0.005), half - 4); // ±5 ms scan
  const win = makeHann(fftN);

  const reL = new Float64Array(fftN);
  const imL = new Float64Array(fftN);
  const reR = new Float64Array(fftN);
  const imR = new Float64Array(fftN);

  const runRange = (startIdx, endIdx, nFramesTarget) => {
    const span = endIdx - startIdx - fftN;
    if (span < 0) return { delaySamples: 0, confidence: 0, validFrames: 0 };
    const nFrames = Math.min(nFramesTarget, Math.max(1, Math.floor(span / (fftN >> 1)) + 1));
    const step = nFrames > 1 ? Math.floor(span / (nFrames - 1)) : 0;

    const accRe = new Float64Array(fftN);
    const accIm = new Float64Array(fftN);
    let validFrames = 0;

    for (let f = 0; f < nFrames; f++) {
      const off = startIdx + f * step;
      let eL = 0, eR = 0;
      for (let i = 0; i < fftN; i++) {
        const w = win[i];
        const lv = L[off + i] * w;
        const rv = R[off + i] * w;
        reL[i] = lv; imL[i] = 0;
        reR[i] = rv; imR[i] = 0;
        eL += lv * lv;
        eR += rv * rv;
      }
      if (eL < 1e-6 || eR < 1e-6) continue;
      validFrames++;
      fftInPlace(reL, imL, false);
      fftInPlace(reR, imR, false);
      // Cross-spectrum X_R * conj(X_L) -> IFFT peak at +d when R lags L by d samples
      for (let k = kLo; k <= kHi; k++) {
        const cr = reR[k] * reL[k] + imR[k] * imL[k];
        const ci = imR[k] * reL[k] - reR[k] * imL[k];
        accRe[k] += cr;
        accIm[k] += ci;
      }
    }

    if (validFrames < 2) return { delaySamples: 0, confidence: 0, validFrames };

    // Apply gently-weighted PHAT normalization across active 40-600 Hz bins (Hermitian symmetric)
    let maxMag = 0;
    for (let k = kLo; k <= kHi; k++) {
      const m = Math.hypot(accRe[k], accIm[k]);
      if (m > maxMag) maxMag = m;
    }
    if (maxMag < 1e-12) return { delaySamples: 0, confidence: 0, validFrames };

    const phatRe = new Float64Array(fftN);
    const phatIm = new Float64Array(fftN);
    let weightSum = 0;
    for (let k = kLo; k <= kHi; k++) {
      const m = Math.hypot(accRe[k], accIm[k]);
      if (m < maxMag * 0.02) continue;
      const magW = Math.pow(m / maxMag, 0.25);
      const w = magW / (m + 1e-18);
      const pr = accRe[k] * w;
      const pi = accIm[k] * w;
      phatRe[k] = pr;
      phatIm[k] = pi;
      phatRe[fftN - k] = pr;
      phatIm[fftN - k] = -pi;
      weightSum += magW;
    }
    fftInPlace(phatRe, phatIm, true);

    // Search lags in [-maxLag .. +maxLag]
    let bestLag = 0;
    let bestVal = -Infinity;
    const atLag = d => phatRe[(d + fftN) & (fftN - 1)];

    for (let d = -maxLag; d <= maxLag; d++) {
      const v = atLag(d);
      if (v > bestVal) { bestVal = v; bestLag = d; }
    }
    if (bestVal <= 0 || weightSum <= 1e-9) return { delaySamples: 0, confidence: 0, validFrames };

    // Parabolic sub-sample refinement
    const yL = atLag(bestLag - 1);
    const yC = bestVal;
    const yR = atLag(bestLag + 1);
    const denom = yL - 2 * yC + yR;
    const delta = Math.abs(denom) > 1e-12 ? clamp(0.5 * (yL - yR) / denom, -0.5, 0.5) : 0;
    const refinedLag = bestLag + delta;

    // Exact band-limited normalized PHAT peak coherence:
    // If every active 40-600 Hz bin is phase-aligned at lag d, IFFT(d) === (2 / fftN) * weightSum!
    // Bandwidth-invariant & sample-rate-invariant in [0, 1].
    const theoreticalMax = (2 / fftN) * weightSum;
    const peakCoherence = clamp(bestVal / (theoreticalMax + 1e-18), 0, 1);
    const conf = clamp((peakCoherence - 0.35) / 0.55, 0, 0.96);
    return { delaySamples: refinedLag, confidence: conf, validFrames };
  };

  const full = runRange(0, N, 48);
  const mid = N >> 1;
  const h1 = runRange(0, mid, 24);
  const h2 = runRange(mid, N, 24);

  const tolSamples = Math.max(3, Math.round(sr * 0.00035)); // 0.35 ms consistency tolerance
  const consistentHalves =
    h1.validFrames >= 2 &&
    h2.validFrames >= 2 &&
    Math.abs(h1.delaySamples - h2.delaySamples) <= tolSamples;

  const finalConf = consistentHalves ? full.confidence : full.confidence * 0.35;
  const delayMs = (full.delaySamples * 1000) / sr;
  return {
    delaySamples: +full.delaySamples.toFixed(2),
    delayMs: +delayMs.toFixed(3),
    confidence: +finalConf.toFixed(3),
    consistentHalves,
  };
}

export function analyzeStereo(channels, sr) {
  const N = channels[0].length;
  const nc = channels.length;

  if (nc < 2) {
    return {
      isMono: true,
      midEnergyDb: 0,
      sideEnergyDb: -120,
      sideToMidDb: -120,
      stereoWidth: 0,
      correlation: 1,
      monoLossDb: 0,
      bands: {
        sub: { lowHz: 20, highHz: 120, correlation: 1, sideToMidDb: -120 },
        lowMid: { lowHz: 120, highHz: 500, correlation: 1, sideToMidDb: -120 },
        highMid: { lowHz: 500, highHz: 4000, correlation: 1, sideToMidDb: -120 },
        high: { lowHz: 4000, highHz: 16000, correlation: 1, sideToMidDb: -120 },
      },
      hfFlutter: { meanCorr: 1, corrStd: 0, frameDiffMean: 0, timeRanges: [] },
      subDelay: { delaySamples: 0, delayMs: 0, confidence: 0, consistentHalves: false },
      lowPhaseTimeRanges: [],
      segments: [],
    };
  }

  const L = channels[0];
  const R = channels[1];

  // Global Mid/Side & Correlation
  let ll = 0;
  let rr = 0;
  let lr = 0;
  let mm = 0;
  let ss = 0;

  // 4-band split filters (L and R)
  const lp120L = new LR4('lp', 120, sr);
  const lp120R = new LR4('lp', 120, sr);
  const hp20L = new LR4('hp', 20, sr);
  const hp20R = new LR4('hp', 20, sr);

  const hp120L = new LR4('hp', 120, sr);
  const hp120R = new LR4('hp', 120, sr);
  const lp500L = new LR4('lp', 500, sr);
  const lp500R = new LR4('lp', 500, sr);

  const hp500L = new LR4('hp', 500, sr);
  const hp500R = new LR4('hp', 500, sr);
  const lp4kL = new LR4('lp', 4000, sr);
  const lp4kR = new LR4('lp', 4000, sr);

  const hp4kL = new LR4('hp', 4000, sr);
  const hp4kR = new LR4('hp', 4000, sr);
  const lp12kL = new LR4('lp', Math.min(12000, sr * 0.44), sr);
  const lp12kR = new LR4('lp', Math.min(12000, sr * 0.44), sr);

  const bAcc = [
    { ll: 0, rr: 0, lr: 0, mm: 0, ss: 0 }, // sub 20-120
    { ll: 0, rr: 0, lr: 0, mm: 0, ss: 0 }, // lowMid 120-500
    { ll: 0, rr: 0, lr: 0, mm: 0, ss: 0 }, // highMid 500-4000
    { ll: 0, rr: 0, lr: 0, mm: 0, ss: 0 }, // high 4000-12000+
  ];

  // 20 ms frame accumulators for HF Phase Flutter (D08a)
  const hop20 = Math.max(1, Math.round(sr * 0.02));
  const hfCorrs = [];
  let fHfLL = 0, fHfRR = 0, fHfLR = 0, fHfCnt = 0;

  // 1-second windowed phase tracking
  const segLen = Math.max(1, Math.round(sr * 1.0));
  const segments = [];
  const lowPhaseTimeRanges = [];
  let sLL = 0, sRR = 0, sLR = 0, sSubLL = 0, sSubRR = 0, sSubLR = 0, sMM = 0, sSS = 0, sCnt = 0, segIdx = 0;

  for (let i = 0; i < N; i++) {
    const l = L[i];
    const r = R[i];
    const m = 0.5 * (l + r);
    const s = 0.5 * (l - r);
    ll += l * l; rr += r * r; lr += l * r; mm += m * m; ss += s * s;

    // Band 0: 20-120 Hz
    const l0 = lp120L.step(hp20L.step(l));
    const r0 = lp120R.step(hp20R.step(r));
    const m0 = 0.5 * (l0 + r0);
    const s0 = 0.5 * (l0 - r0);
    bAcc[0].ll += l0 * l0; bAcc[0].rr += r0 * r0; bAcc[0].lr += l0 * r0; bAcc[0].mm += m0 * m0; bAcc[0].ss += s0 * s0;

    // Band 1: 120-500 Hz
    const l1 = lp500L.step(hp120L.step(l));
    const r1 = lp500R.step(hp120R.step(r));
    const m1 = 0.5 * (l1 + r1);
    const s1 = 0.5 * (l1 - r1);
    bAcc[1].ll += l1 * l1; bAcc[1].rr += r1 * r1; bAcc[1].lr += l1 * r1; bAcc[1].mm += m1 * m1; bAcc[1].ss += s1 * s1;

    // Band 2: 500-4000 Hz
    const l2 = lp4kL.step(hp500L.step(l));
    const r2 = lp4kR.step(hp500R.step(r));
    const m2 = 0.5 * (l2 + r2);
    const s2 = 0.5 * (l2 - r2);
    bAcc[2].ll += l2 * l2; bAcc[2].rr += r2 * r2; bAcc[2].lr += l2 * r2; bAcc[2].mm += m2 * m2; bAcc[2].ss += s2 * s2;

    // Band 3: 4000-12000 Hz
    const l3 = lp12kL.step(hp4kL.step(l));
    const r3 = lp12kR.step(hp4kR.step(r));
    const m3 = 0.5 * (l3 + r3);
    const s3 = 0.5 * (l3 - r3);
    bAcc[3].ll += l3 * l3; bAcc[3].rr += r3 * r3; bAcc[3].lr += l3 * r3; bAcc[3].mm += m3 * m3; bAcc[3].ss += s3 * s3;

    // HF flutter frame
    fHfLL += l3 * l3; fHfRR += r3 * r3; fHfLR += l3 * r3; fHfCnt++;
    if (fHfCnt === hop20 || i === N - 1) {
      const denom = Math.sqrt(fHfLL * fHfRR);
      const active = (fHfLL + fHfRR) / Math.max(1, fHfCnt) > 1e-8;
      if (active && denom > 1e-16) {
        hfCorrs.push({ sec: +(i / sr).toFixed(3), c: clamp(fHfLR / denom, -1, 1) });
      }
      fHfLL = fHfRR = fHfLR = fHfCnt = 0;
    }

    // 1-second segment
    sLL += l * l; sRR += r * r; sLR += l * r; sMM += m * m; sSS += s * s;
    sSubLL += l0 * l0; sSubRR += r0 * r0; sSubLR += l0 * r0;
    sCnt++;
    if (sCnt === segLen || i === N - 1) {
      if (sCnt >= sr * 0.15 || segments.length === 0) {
        const gDen = Math.sqrt(sLL * sRR);
        const lDen = Math.sqrt(sSubLL * sSubRR);
        const segCorr = gDen > 1e-16 ? clamp(sLR / gDen, -1, 1) : 1;
        const segLowCorr = lDen > 1e-14 && (sSubLL + sSubRR) > (sLL + sRR) * 1e-4
          ? clamp(sSubLR / lDen, -1, 1)
          : null;
        const startSec = +((segIdx * segLen) / sr).toFixed(2);
        const endSec = +((i + 1) / sr).toFixed(2);
        segments.push({
          startSec,
          endSec,
          correlation: +segCorr.toFixed(3),
          lowCorr: segLowCorr !== null ? +segLowCorr.toFixed(3) : null,
          stereoWidth: +(sSS / Math.max(1e-18, sMM + sSS)).toFixed(3),
        });
        if (segLowCorr !== null && segLowCorr < 0.25) {
          lowPhaseTimeRanges.push({ startSec, endSec, score: +segLowCorr.toFixed(3) });
        }
      }
      sLL = sRR = sLR = sSubLL = sSubRR = sSubLR = sMM = sSS = sCnt = 0;
      segIdx++;
    }
  }

  const totalStereo = ll + rr;
  const globalCorr = Math.sqrt(ll * rr) > 1e-18 ? clamp(lr / Math.sqrt(ll * rr), -1, 1) : 1;
  const monoLossDb = totalStereo > 1e-18 ? powToDb(Math.max(1e-12, 0.5 + lr / totalStereo)) : 0;
  const sideToMidDb = mm > 1e-18 && ss > 1e-18 ? powToDb(ss / mm) : -120;
  const stereoWidth = mm + ss > 1e-18 ? ss / (mm + ss) : 0;

  const packBand = (acc, lowHz, highHz) => {
    const active = acc.ll + acc.rr > totalStereo * 1e-6 && acc.ll * acc.rr > 1e-20;
    const c = active ? clamp(acc.lr / Math.sqrt(acc.ll * acc.rr), -1, 1) : null;
    const sm = active && acc.mm > 1e-18 && acc.ss > 1e-18 ? powToDb(acc.ss / acc.mm) : null;
    return {
      lowHz,
      highHz,
      correlation: c !== null ? +c.toFixed(3) : null,
      sideToMidDb: sm !== null ? +sm.toFixed(2) : null,
    };
  };

  // HF phase flutter statistics (D08a)
  let hfMean = 1;
  let hfStd = 0;
  let hfDiffMean = 0;
  const flutterRanges = [];
  if (hfCorrs.length >= 6) {
    hfMean = hfCorrs.reduce((a, x) => a + x.c, 0) / hfCorrs.length;
    const variance = hfCorrs.reduce((a, x) => a + (x.c - hfMean) * (x.c - hfMean), 0) / hfCorrs.length;
    hfStd = Math.sqrt(variance);
    let diffSum = 0;
    for (let k = 1; k < hfCorrs.length; k++) {
      const d = Math.abs(hfCorrs[k].c - hfCorrs[k - 1].c);
      diffSum += d;
      if (d > 0.35 && flutterRanges.length < 16) {
        flutterRanges.push({ startSec: hfCorrs[k - 1].sec, endSec: hfCorrs[k].sec, score: +d.toFixed(3) });
      }
    }
    hfDiffMean = diffSum / (hfCorrs.length - 1);
  }

  const subDelay = estimateGccPhatDelay(L, R, sr);

  return {
    isMono: false,
    midEnergyDb: +powToDb(mm / Math.max(1, N)).toFixed(2),
    sideEnergyDb: +powToDb(ss / Math.max(1, N)).toFixed(2),
    sideToMidDb: +sideToMidDb.toFixed(2),
    stereoWidth: +stereoWidth.toFixed(4),
    correlation: +globalCorr.toFixed(4),
    monoLossDb: +monoLossDb.toFixed(3),
    bands: {
      sub: packBand(bAcc[0], 20, 120),
      lowMid: packBand(bAcc[1], 120, 500),
      highMid: packBand(bAcc[2], 500, 4000),
      high: packBand(bAcc[3], 4000, Math.min(12000, Math.round(sr * 0.44))),
    },
    hfFlutter: {
      activeFrames: hfCorrs.length,
      meanCorr: +hfMean.toFixed(3),
      corrStd: +hfStd.toFixed(3),
      frameDiffMean: +hfDiffMean.toFixed(3),
      timeRanges: flutterRanges,
    },
    subDelay,
    lowPhaseTimeRanges,
    segments,
  };
}
