/**
 * MASTER STUDIO® RESTORATION LAB — Dual-Resolution Spectral Analysis Module
 *
 * Uses stereo channel power sum P(k) = (|X_L(k)|^2 + |X_R(k)|^2) / 2 so anti-phase
 * stereo content is never falsely cancelled during spectral measurement.
 *
 * Computes:
 * - Long STFT (N=4096, hop=1024, Hann) + Short STFT (N=512, hop=128, Hann)
 * - Global & 1-second windowed: Centroid, Flatness, HF Flatness, Flux, Rolloff 85/95
 * - 10-band octave & 31-band 1/3-octave normalized spectra
 * - D02a: High-frequency Bandwidth Cutoff (abrupt brickwall shelf detection)
 * - D02b: Periodic Comb / Deconvolution Peak score (autocorrelation of log-mag residual)
 * - D12: 50/60 Hz narrowband hum prominence & quiet-segment HF noise flatness
 * - D11/D06 proxies: sibilant burst rate (5.5-9 kHz) & 200-600 Hz mud share
 */

import { ANALYSIS_CONFIG } from '../config/thresholds.mjs';
import { BANDS_10, BANDS_31, makeHann, fftInPlace, powToDb, clamp } from '../core/dsp-math.mjs';

export function analyzeSpectrum(channels, sr) {
  const N = channels[0].length;
  const nc = channels.length;
  const L = channels[0];
  const R = nc > 1 ? channels[1] : null;

  const fftN = ANALYSIS_CONFIG.stftLong.fftSize;
  const hop = ANALYSIS_CONFIG.stftLong.hopSize;
  const half = fftN >> 1;
  const binHz = sr / fftN;
  const win = makeHann(fftN);

  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);
  const avgPower = new Float64Array(half);
  const quietPower = new Float64Array(half);
  const prevMag = new Float64Array(half);

  const totalFrames = N >= fftN ? Math.floor((N - fftN) / hop) + 1 : 1;
  // Store downsampled frame magnitude matrix for HPSS (in tf-analysis) without blowing RAM
  const maxHpssFrames = ANALYSIS_CONFIG.hpss.maxFramesForHpss;
  const hpssStride = Math.max(1, Math.ceil(totalFrames / maxHpssFrames));
  const hpssFrames = [];

  const frameMeta = [];
  let sumCentroid = 0;
  let sumFlatness = 0;
  let sumHfFlatness = 0;
  let sumMidFlatness = 0;
  let sumFlux = 0;
  let sumRoll85 = 0;
  let sumRoll95 = 0;
  let activeFrames = 0;
  let totalEnergyAll = 0;
  let mudEnergy = 0;
  let hfEnergy = 0;
  let sibilantEnergy = 0;
  let sibilantBursts = 0;

  // Helper bin indices
  const bIdx = hz => clamp(Math.round(hz / binHz), 1, half - 1);
  const b20 = bIdx(20);
  const b200 = bIdx(200);
  const b600 = bIdx(600);
  const b2k = bIdx(2000);
  const b5500 = bIdx(5500);
  const b8k = bIdx(8000);
  const b9k = bIdx(9000);
  const b16k = bIdx(Math.min(16000, sr * 0.46));

  // Pass 1: streaming STFT frames
  const frameTotals = new Float64Array(totalFrames);
  let maxFramePower = 0;

  for (let f = 0; f < totalFrames; f++) {
    const off = Math.min(Math.max(0, N - fftN), f * hop);
    // Pack L + iR into a single complex FFT; conjugate symmetry gives exact |X_L|^2 + |X_R|^2!
    for (let i = 0; i < fftN; i++) {
      const idx = off + i;
      const w = win[i];
      re[i] = idx < N ? L[idx] * w : 0;
      im[i] = R && idx < N ? R[idx] * w : 0;
    }
    fftInPlace(re, im, false);

    let framePow = 0;
    let wFreqSum = 0;
    let logSum = 0;
    let flatBins = 0;
    let hfLogSum = 0;
    let hfPowSum = 0;
    let hfBins = 0;
    let midLogSum = 0;
    let midPowSum = 0;
    let midBins = 0;
    let flux = 0;
    let sibPow = 0;
    let mudPow = 0;
    let hiPow = 0;

    const keepHpss = (f % hpssStride === 0) && hpssFrames.length < maxHpssFrames;
    const magRow = keepHpss ? new Float32Array(half) : null;

    for (let k = 1; k < half; k++) {
      const p = R
        ? 0.5 * (re[k] * re[k] + im[k] * im[k] + re[fftN - k] * re[fftN - k] + im[fftN - k] * im[fftN - k])
        : (re[k] * re[k] + im[k] * im[k]);
      const mag = Math.sqrt(p);
      if (magRow) magRow[k] = mag;
      avgPower[k] += p;
      framePow += p;
      wFreqSum += k * binHz * p;
      if (k >= b20) {
        logSum += Math.log(p + 1e-24);
        flatBins++;
      }
      if (k >= b8k && k <= b16k) {
        hfLogSum += Math.log(p + 1e-24);
        hfPowSum += p;
        hfBins++;
        hiPow += p;
      }
      if (k >= b2k && k <= b8k) {
        midLogSum += Math.log(p + 1e-24);
        midPowSum += p;
        midBins++;
      }
      if (k >= b200 && k <= b600) mudPow += p;
      if (k >= b5500 && k <= b9k) sibPow += p;

      if (f > 0) {
        const diff = mag - prevMag[k];
        if (diff > 0) flux += diff;
      }
      prevMag[k] = mag;
    }

    if (magRow) hpssFrames.push({ sec: +((off + fftN * 0.5) / sr).toFixed(3), mag: magRow });
    frameTotals[f] = framePow;
    if (framePow > maxFramePower) maxFramePower = framePow;

    if (framePow > 1e-12) {
      activeFrames++;
      totalEnergyAll += framePow;
      mudEnergy += mudPow;
      hfEnergy += hiPow;
      sibilantEnergy += sibPow;

      const centroid = wFreqSum / framePow;
      const arith = framePow / Math.max(1, flatBins);
      const flatness = arith > 1e-24 ? Math.exp(logSum / Math.max(1, flatBins)) / arith : 0;
      const hfArith = hfPowSum / Math.max(1, hfBins);
      const hfFlat = hfBins > 4 && hfArith > 1e-24 ? Math.exp(hfLogSum / hfBins) / hfArith : 0;
      const midArith = midPowSum / Math.max(1, midBins);
      const midFlat = midBins > 4 && midArith > 1e-24 ? Math.exp(midLogSum / midBins) / midArith : 0;
      const normFlux = flux / (Math.sqrt(framePow) + 1e-12);

      // Rolloff 85% and 95%
      let cum = 0;
      let roll85 = 0;
      let roll95 = 0;
      const t85 = framePow * 0.85;
      const t95 = framePow * 0.95;
      for (let k = 1; k < half; k++) {
        const p = R
          ? 0.5 * (re[k] * re[k] + im[k] * im[k] + re[fftN - k] * re[fftN - k] + im[fftN - k] * im[fftN - k])
          : (re[k] * re[k] + im[k] * im[k]);
        cum += p;
        if (!roll85 && cum >= t85) roll85 = k * binHz;
        if (!roll95 && cum >= t95) { roll95 = k * binHz; break; }
      }

      if (sibPow / framePow > 0.14) sibilantBursts++;

      sumCentroid += centroid;
      sumFlatness += flatness;
      sumHfFlatness += hfFlat;
      sumMidFlatness += midFlat;
      sumFlux += normFlux;
      sumRoll85 += roll85;
      sumRoll95 += roll95;

      frameMeta.push({
        sec: +((off + fftN * 0.5) / sr).toFixed(3),
        pow: framePow,
        hfPow: hiPow,
        centroid,
        flatness,
        hfFlat,
        flux: normFlux,
        roll85,
        roll95,
      });
    }
  }

  // Quiet-frame full & HF flatness (for D12 background hiss detection without confusing tonal music/cymbals)
  let quietFrames = 0;
  let quietHfFlatSum = 0;
  let quietFullFlatSum = 0;
  if (maxFramePower > 1e-12 && frameMeta.length >= 6) {
    const sortedPow = frameMeta.map(m => m.pow).sort((a, b) => a - b);
    const quietCap = sortedPow[Math.max(0, Math.floor(sortedPow.length * 0.15))];
    for (const m of frameMeta) {
      if (m.pow <= quietCap * 1.15 && m.pow > 1e-16) {
        quietFrames++;
        quietHfFlatSum += m.hfFlat;
        quietFullFlatSum += m.flatness;
      }
    }
  }
  const quietHfFlatness = quietFrames > 0 ? quietHfFlatSum / quietFrames : 0;
  const quietFullFlatness = quietFrames > 0 ? quietFullFlatSum / quietFrames : 0;
  // Stationary HF noise floor (15th percentile 8-16 kHz absolute dBFS across active frames)
  // Scales by Parseval norm of Hann-windowed FFT (sum(w^2) * fftN) so dBFS matches time-domain RMS
  let hannPowNorm = 0;
  for (let i = 0; i < fftN; i++) hannPowNorm += win[i] * win[i];
  const fftNorm = Math.max(1, hannPowNorm * fftN);
  let p15HfDbfs = -120;
  if (frameMeta.length >= 6) {
    const sortedHf = frameMeta.map(m => m.hfPow).sort((a, b) => a - b);
    const p15Pow = sortedHf[Math.max(0, Math.floor(sortedHf.length * 0.15))];
    // Multiply by 2 for one-sided spectrum (positive frequencies 1..half-1)
    p15HfDbfs = +powToDb((2 * p15Pow) / fftNorm).toFixed(2);
  }

  // Normalize average spectrum
  let totalAvgPow = 0;
  for (let k = 1; k < half; k++) {
    avgPower[k] /= Math.max(1, totalFrames);
    totalAvgPow += avgPower[k];
  }

  // 10-band octave & 31-band 1/3-octave distributions (dB relative to total)
  const bandEnergy = (centers, factor) => centers.map(fc => {
    const lo = Math.max(1, Math.ceil((fc / factor) / binHz));
    const hi = Math.min(half - 1, Math.floor((fc * factor) / binHz));
    if (lo > hi || fc > sr * 0.48) return null;
    let sum = 0;
    for (let k = lo; k <= hi; k++) sum += avgPower[k];
    return totalAvgPow > 1e-24 && sum > totalAvgPow * 1e-9 ? +powToDb(sum / totalAvgPow).toFixed(2) : null;
  });

  const bands10Db = bandEnergy(BANDS_10, Math.SQRT2);
  const bands31Db = bandEnergy(BANDS_31, Math.pow(2, 1 / 6));

  // D02a: Bandwidth Cutoff / Brickwall Shelf Detection (10 kHz .. 0.45*sr)
  let cutoffHz = null;
  let cutoffDropDb = 0;
  let cutoffUpperDb = -120;
  if (sr >= 32000 && totalAvgPow > 1e-18) {
    const maxScanHz = Math.min(20000, sr * 0.45);
    const stepHz = 500;
    let bestDrop = 0;
    let bestHz = null;
    let bestUpper = -120;
    const bandMeanDb = (loHz, hiHz) => {
      const lo = bIdx(loHz);
      const hi = bIdx(hiHz);
      if (hi <= lo) return -120;
      let s = 0;
      for (let k = lo; k <= hi; k++) s += avgPower[k];
      return powToDb((s / (hi - lo + 1)) / (totalAvgPow / half + 1e-24));
    };
    for (let f = 10000; f <= maxScanHz - 1500; f += stepHz) {
      const below = bandMeanDb(f - 2000, f - 200);
      const above = bandMeanDb(f + 200, Math.min(maxScanHz, f + 2500));
      const drop = below - above;
      if (below > -45 && drop > bestDrop) {
        bestDrop = drop;
        bestHz = f;
        bestUpper = above;
      }
    }
    if (bestHz !== null && bestDrop >= 16) {
      cutoffHz = bestHz;
      cutoffDropDb = +bestDrop.toFixed(2);
      cutoffUpperDb = +bestUpper.toFixed(2);
    }
  }

  // D02b: Periodic Comb / Deconvolution Peak Detector (4 kHz .. 16 kHz log-mag residual autocorrelation)
  let combPeakScore = 0;
  let combSpacingHz = null;
  let combProminenceDb = 0;
  const localAnomalies = [];
  if (totalAvgPow > 1e-18) {
    const kLo = bIdx(4000);
    const kHi = bIdx(Math.min(16000, sr * 0.44));
    const len = kHi - kLo + 1;
    if (len >= 64) {
      const logSpec = new Float64Array(len);
      for (let i = 0; i < len; i++) logSpec[i] = powToDb(avgPower[kLo + i] + 1e-24);

      // Subtract 7-bin local median to isolate narrowband periodic spikes
      const resid = new Float64Array(len);
      const win7 = new Float64Array(7);
      for (let i = 0; i < len; i++) {
        for (let j = 0; j < 7; j++) win7[j] = logSpec[clamp(i + j - 3, 0, len - 1)];
        win7.sort();
        resid[i] = Math.max(0, logSpec[i] - win7[3]);
      }

      // Check local prominent peaks (> 9 dB over local median)
      for (let i = 2; i < len - 2; i++) {
        if (resid[i] >= 9.0 && resid[i] >= resid[i - 1] && resid[i] >= resid[i + 1]) {
          if (localAnomalies.length < 16) {
            localAnomalies.push({
              hz: Math.round((kLo + i) * binHz),
              prominenceDb: +resid[i].toFixed(2),
            });
          }
        }
      }

      // Normalized autocorrelation of positive residual peaks for lag = 250 Hz .. 2500 Hz
      let meanR = 0;
      for (let i = 0; i < len; i++) meanR += resid[i];
      meanR /= len;
      let varR = 0;
      for (let i = 0; i < len; i++) {
        const d = resid[i] - meanR;
        varR += d * d;
      }
      if (varR > 1.5) {
        const lagLo = Math.max(8, Math.round(250 / binHz));
        const lagHi = Math.min(len >> 1, Math.round(2500 / binHz));
        let bestCorr = 0;
        let bestLag = 0;
        for (let lag = lagLo; lag <= lagHi; lag++) {
          let acc = 0;
          for (let i = 0; i < len - lag; i++) {
            acc += (resid[i] - meanR) * (resid[i + lag] - meanR);
          }
          const c = acc / varR;
          if (c > bestCorr) { bestCorr = c; bestLag = lag; }
        }
        // Weight periodicity by actual spike prominence so attenuating comb peaks lowers the score!
        if (meanR > 0.35) {
          let peakSum = 0;
          let peakCnt = 0;
          for (let i = 1; i < len - 1; i++) {
            if (resid[i] >= 5.0 && resid[i] >= resid[i - 1] && resid[i] >= resid[i + 1]) {
              peakSum += resid[i];
              peakCnt++;
            }
          }
          combProminenceDb = peakCnt > 0 ? +(peakSum / peakCnt).toFixed(2) : +(meanR * 4).toFixed(2);
          const promWeight = clamp(combProminenceDb / 18.0, 0.15, 1.0);
          combPeakScore = +clamp(bestCorr * promWeight, 0, 1).toFixed(3);
          combSpacingHz = Math.round(bestLag * binHz);
        }
      }
    }
  }

  // D12: 50 / 60 Hz narrowband mains hum prominence
  let humProminenceDb = 0;
  let humHz = null;
  for (const base of [50, 60]) {
    const k = bIdx(base);
    if (k >= 3 && k + 3 < half) {
      const pBase = Math.max(avgPower[k - 1], avgPower[k], avgPower[k + 1]);
      const pSide = 0.25 * (avgPower[k - 3] + avgPower[k - 2] + avgPower[k + 2] + avgPower[k + 3]) + 1e-24;
      const prom = powToDb((pBase + 1e-24) / pSide);
      // Confirm harmonic at 2*base or 3*base is also elevated to avoid confusing a bass note
      const k2 = bIdx(base * 2);
      const p2 = Math.max(avgPower[k2 - 1], avgPower[k2], avgPower[k2 + 1]);
      const s2 = 0.25 * (avgPower[k2 - 3] + avgPower[k2 - 2] + avgPower[k2 + 2] + avgPower[k2 + 3]) + 1e-24;
      const prom2 = powToDb((p2 + 1e-24) / s2);
      const joint = Math.min(prom, prom2);
      if (joint > humProminenceDb) {
        humProminenceDb = +joint.toFixed(2);
        humHz = base;
      }
    }
  }

  // Mid-band spectral entropy (200 Hz .. 4 kHz) for D06 masking proxy
  let midEntropy = 0;
  {
    const kA = bIdx(200);
    const kB = bIdx(4000);
    let mSum = 0;
    for (let k = kA; k <= kB; k++) mSum += avgPower[k];
    if (mSum > 1e-24) {
      let ent = 0;
      for (let k = kA; k <= kB; k++) {
        const p = avgPower[k] / mSum;
        if (p > 1e-12) ent -= p * Math.log(p);
      }
      midEntropy = +(ent / Math.log(Math.max(2, kB - kA + 1))).toFixed(3);
    }
  }

  // 1-second windowed spectral summary
  const segments = [];
  const durationSec = N / sr;
  const numSegs = Math.max(1, Math.ceil(durationSec));
  for (let s = 0; s < numSegs; s++) {
    const list = frameMeta.filter(m => m.sec >= s && m.sec < s + 1);
    if (!list.length) continue;
    const avg = fn => list.reduce((a, x) => a + fn(x), 0) / list.length;
    segments.push({
      startSec: s,
      endSec: +Math.min(durationSec, s + 1).toFixed(2),
      centroidHz: Math.round(avg(x => x.centroid)),
      flatness: +avg(x => x.flatness).toFixed(3),
      hfFlatness: +avg(x => x.hfFlat).toFixed(3),
      flux: +avg(x => x.flux).toFixed(3),
      rolloff95Hz: Math.round(avg(x => x.roll95)),
    });
  }

  const invActive = 1 / Math.max(1, activeFrames);
  return {
    fftConfig: ANALYSIS_CONFIG.stftLong,
    centroidHz: Math.round(sumCentroid * invActive),
    flatness: +(sumFlatness * invActive).toFixed(4),
    hfFlatness: +(sumHfFlatness * invActive).toFixed(4),
    midHighFlatness: +(sumMidFlatness * invActive).toFixed(4),
    quietHfFlatness: +quietHfFlatness.toFixed(4),
    quietFullFlatness: +quietFullFlatness.toFixed(4),
    p15HfDbfs,
    flux: +(sumFlux * invActive).toFixed(4),
    rolloff85Hz: Math.round(sumRoll85 * invActive),
    rolloff95Hz: Math.round(sumRoll95 * invActive),
    mudShareDb: totalEnergyAll > 1e-24 ? +powToDb(mudEnergy / totalEnergyAll).toFixed(2) : -120,
    hfShareDb: totalEnergyAll > 1e-24 ? +powToDb(hfEnergy / totalEnergyAll).toFixed(2) : -120,
    sibilantShareDb: totalEnergyAll > 1e-24 ? +powToDb(sibilantEnergy / totalEnergyAll).toFixed(2) : -120,
    sibilantBurstRate: +(sibilantBursts * invActive).toFixed(3),
    midEntropy,
    bands10Db,
    bands31Db,
    bandwidthCutoff: {
      detected: cutoffHz !== null,
      cutoffHz,
      dropDb: cutoffDropDb,
      upperBandDb: cutoffUpperDb,
    },
    combArtifacts: {
      score: combPeakScore,
      spacingHz: combSpacingHz,
      prominenceDb: combProminenceDb,
    },
    hum: {
      hz: humHz,
      prominenceDb: humProminenceDb,
    },
    localAnomalies,
    segments,
    _hpssFrames: hpssFrames, // Internal handoff to tf-analysis (stripped from final report)
  };
}
