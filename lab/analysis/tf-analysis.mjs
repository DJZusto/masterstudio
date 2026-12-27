/**
 * MASTER STUDIO® RESTORATION LAB — Time-Frequency Compound Analysis Module
 *
 * Implements:
 * 1. HPSS (Harmonic-Percussive Source Separation via 2D median filtering on Long STFT)
 * 2. Pre-Echo / Transient Smearing Detector (D01a) on Short STFT (N=512, hop=128)
 * 3. Spectral Temporal Consistency & Sudden Frame-Boundary Step Detector (D10)
 */

import { ANALYSIS_CONFIG } from '../config/thresholds.mjs';
import { makeHann, fftInPlace, powToDb, median, percentile, clamp } from '../core/dsp-math.mjs';

function medianOfSortedBuf(buf, len) {
  for (let i=1; i<len; i++) {
    const v = buf[i];
    let j = i;
    while (j && buf[j-1] > v) { buf[j] = buf[j-1]; j--; }
    buf[j] = v;
  }
  const mid = len >> 1;
  return len & 1 ? buf[mid] : 0.5 * (buf[mid - 1] + buf[mid]);
}

export function analyzeTimeFrequency(channels, sr, hpssFrames) {
  const N = channels[0].length;
  const nc = channels.length;
  const L = channels[0];
  const R = nc > 1 ? channels[1] : null;

  // --- 1. HPSS (Fitzgerald 2010 median filter H/P/Residual separation) ---
  let harmonicRatio = 0;
  let percussiveRatio = 0;
  let residualRatio = 0;
  const hpssSegments = [];

  if (hpssFrames && hpssFrames.length >= 5) {
    const T = hpssFrames.length;
    const F = hpssFrames[0].mag.length;
    const fStart = Math.max(1, Math.round((80 / (sr / ANALYSIS_CONFIG.stftLong.fftSize))));
    const fEnd = Math.min(F - 1, Math.round((Math.min(16000, sr * 0.45) / (sr / ANALYSIS_CONFIG.stftLong.fftSize))));
    const Lt = ANALYSIS_CONFIG.hpss.timeFrames;
    const Lf = ANALYSIS_CONFIG.hpss.freqBins;
    const ht = Lt >> 1;
    const hf = Lf >> 1;
    const tBuf = new Float32Array(Lt);
    const fBuf = new Float32Array(Lf);

    let sumH = 0;
    let sumP = 0;
    let sumR = 0;

    // Bin stride 2 on very large spectra keeps HPSS < 15ms even on 5-minute tracks
    const binStep = fEnd - fStart > 600 ? 2 : 1;
    for (let t = 0; t < T; t++) {
      let frameH = 0;
      let frameP = 0;
      let frameR = 0;
      const curRow = hpssFrames[t].mag;
      for (let k = fStart; k < fEnd; k += binStep) {
        const m = curRow[k];
        if (m < 1e-7) continue;

        let tc = 0;
        const t0 = Math.max(0, t - ht);
        const t1 = Math.min(T - 1, t + ht);
        for (let tt = t0; tt <= t1; tt++) tBuf[tc++] = hpssFrames[tt].mag[k];
        const H = medianOfSortedBuf(tBuf, tc);

        let fc = 0;
        const k0 = Math.max(fStart, k - hf);
        const k1 = Math.min(fEnd - 1, k + hf);
        for (let kk = k0; kk <= k1; kk++) fBuf[fc++] = curRow[kk];
        const P = medianOfSortedBuf(fBuf, fc);

        // Soft Wiener-like energy split + residual (noise/smear neither purely horizontal nor vertical)
        const h2 = H * H;
        const p2 = P * P;
        const m2 = m * m;
        const explained = Math.min(m2, h2 + p2);
        const res = Math.max(0, m2 - explained);
        const hpSum = h2 + p2 + 1e-20;
        frameH += explained * (h2 / hpSum);
        frameP += explained * (p2 / hpSum);
        frameR += res;
      }
      sumH += frameH;
      sumP += frameP;
      sumR += frameR;
      const ftot = frameH + frameP + frameR;
      if (ftot > 1e-18 && (t % Math.max(1, Math.floor(T / 30)) === 0)) {
        hpssSegments.push({
          sec: hpssFrames[t].sec,
          harmonicRatio: +(frameH / ftot).toFixed(3),
          percussiveRatio: +(frameP / ftot).toFixed(3),
          residualRatio: +(frameR / ftot).toFixed(3),
        });
      }
    }
    const tot = sumH + sumP + sumR;
    if (tot > 1e-18) {
      harmonicRatio = +(sumH / tot).toFixed(4);
      percussiveRatio = +(sumP / tot).toFixed(4);
      residualRatio = +(sumR / tot).toFixed(4);
    }
  }

  // --- 2. Short-Window STFT (N=512, hop=128) for Pre-Echo & Frame-Step Artifacts ---
  const sN = ANALYSIS_CONFIG.stftShort.fftSize;
  const sHop = ANALYSIS_CONFIG.stftShort.hopSize;
  const sHalf = sN >> 1;
  const sBinHz = sr / sN;
  const sWin = makeHann(sN);
  const re = new Float64Array(sN);
  const im = new Float64Array(sN);

  const sFrames = N >= sN ? Math.floor((N - sN) / sHop) + 1 : 1;
  const hfEnv = new Float64Array(sFrames);
  const fullEnv = new Float64Array(sFrames);
  const modHfAmp = new Float64Array(sFrames);
  const modMidAmp = new Float64Array(sFrames);
  const kHfLo = clamp(Math.round(2000 / sBinHz), 1, sHalf - 2);
  const kHfHi = clamp(Math.round(Math.min(12000, sr * 0.45) / sBinHz), kHfLo + 1, sHalf - 1);
  const kModLo = clamp(Math.round(3000 / sBinHz), 1, sHalf - 2);
  const kModHi = clamp(Math.round(Math.min(10000, sr * 0.45) / sBinHz), kModLo + 1, sHalf - 1);
  const kMidLo = clamp(Math.round(200 / sBinHz), 1, sHalf - 2);
  const kMidHi = clamp(Math.round(1200 / sBinHz), kMidLo + 1, sHalf - 1);

  let maxHfE = 0;
  let sumAllE = 0;
  let sumModE = 0;
  for (let f = 0; f < sFrames; f++) {
    const off = Math.min(Math.max(0, N - sN), f * sHop);
    for (let i = 0; i < sN; i++) {
      const idx = off + i;
      const w = sWin[i];
      re[i] = idx < N ? L[idx] * w : 0;
      im[i] = R && idx < N ? R[idx] * w : 0;
    }
    fftInPlace(re, im, false);
    let eAll = 0;
    let eHf = 0;
    let eMod = 0;
    let eMid = 0;
    for (let k = 1; k < sHalf; k++) {
      const p = R
        ? 0.5 * (re[k] * re[k] + im[k] * im[k] + re[sN - k] * re[sN - k] + im[sN - k] * im[sN - k])
        : (re[k] * re[k] + im[k] * im[k]);
      eAll += p;
      if (k >= kHfLo && k <= kHfHi) eHf += p;
      if (k >= kModLo && k <= kModHi) eMod += p;
      if (k >= kMidLo && k <= kMidHi) eMid += p;
    }
    fullEnv[f] = eAll;
    hfEnv[f] = eHf;
    modHfAmp[f] = Math.sqrt(eMod);
    modMidAmp[f] = Math.sqrt(eMid);
    sumAllE += eAll;
    sumModE += eMod;
    if (eHf > maxHfE) maxHfE = eHf;
  }

  // Pre-echo check around sharp HF onsets
  const framesPerMs = (sr / 1000) / sHop;
  const preLo = Math.max(2, Math.round(22 * framesPerMs));
  const preHi = Math.max(1, Math.round(4 * framesPerMs));
  const baseLo = Math.max(preLo + 4, Math.round(60 * framesPerMs));
  const baseHi = Math.max(preLo + 1, Math.round(28 * framesPerMs));
  const minGap = Math.max(12, Math.round(90 * framesPerMs));

  const preEchoValues = [];
  const preEchoRanges = [];
  let lastOnset = -minGap;
  for (let f = baseLo + 1; f < sFrames - 4; f++) {
    const cur = hfEnv[f];
    if (cur < maxHfE * 0.04 || cur < 1e-10) continue;
    // Local peak onset with sharp energy jump from baseline
    if (cur >= hfEnv[f - 1] && cur >= hfEnv[f + 1]) {
      let baseSum = 0;
      let baseCnt = 0;
      for (let k = f - baseLo; k <= f - baseHi; k++) { baseSum += hfEnv[k]; baseCnt++; }
      const baseMean = baseSum / Math.max(1, baseCnt);
      if (cur < baseMean * 25) continue; // Not a sharp isolated onset
      if (f - lastOnset < minGap) continue;
      lastOnset = f;

      let preSum = 0;
      let preCnt = 0;
      for (let k = f - preLo; k <= f - preHi; k++) { preSum += hfEnv[k]; preCnt++; }
      const preMean = preSum / Math.max(1, preCnt);
      // Pre-echo: energy rises noticeably in [-22..-4 ms] before the onset relative to quiet baseline
      // while remaining at least 6 dB below the actual onset peak (otherwise it's a flam/double-hit)
      if (preMean < cur * 0.25) {
        const riseDb = powToDb((preMean + 1e-16) / (baseMean + 1e-16), 0);
        preEchoValues.push(riseDb);
        if (riseDb >= 6.0 && preEchoRanges.length < 16) {
          preEchoRanges.push({
            startSec: +(((f - preLo) * sHop) / sr).toFixed(3),
            endSec: +((f * sHop) / sr).toFixed(3),
            score: +riseDb.toFixed(2),
          });
        }
      }
    }
  }

  const medianPreEchoDb = preEchoValues.length ? +median(preEchoValues).toFixed(2) : null;

  // Frame-boundary abrupt energy drop/spike (stitching / dropout glitches)
  let maxFrameStepDb = 0;
  let frameStepCount = 0;
  const frameStepRanges = [];
  for (let f = 2; f < sFrames - 2; f++) {
    const prev = fullEnv[f - 1];
    const cur = fullEnv[f];
    const next = fullEnv[f + 1];
    // Brief sudden dropout or splice glitch (1-frame dip > 18 dB surrounded by active audio)
    if (prev > maxHfE * 0.01 && next > maxHfE * 0.01 && prev > 1e-9 && next > 1e-9) {
      const ref = 0.5 * (prev + next);
      const dipDb = powToDb((ref + 1e-18) / (cur + 1e-18), 0);
      if (dipDb > maxFrameStepDb) maxFrameStepDb = dipDb;
      if (dipDb >= 18.0) {
        frameStepCount++;
        if (frameStepRanges.length < 16) {
          frameStepRanges.push({
            startSec: +((f * sHop) / sr).toFixed(3),
            endSec: +(((f + 1) * sHop) / sr).toFixed(3),
            score: +dipDb.toFixed(2),
          });
        }
      }
    }
  }

  // --- 3. D02c: Metallic Shimmer / High-Frequency Envelope Modulation Roughness (15-60 Hz in 3-10 kHz) ---
  // Neural vocoder frame aliasing creates periodic 18-60 Hz AM warble specifically in 3-10 kHz,
  // whereas musical tremolo modulates 200-1200 Hz simultaneously and cymbals have flat stochastic modulation spectra.
  const modBandShareDb = sumAllE > 1e-18 ? +powToDb(sumModE / sumAllE).toFixed(2) : -120;
  const modN = 128;
  const modHop = 64;
  const modHalf = modN >> 1;
  const fsEnv = sr / sHop; // e.g., 375 Hz at 48 kHz
  const modBinHz = fsEnv / modN;
  const mLo = clamp(Math.round(18 / modBinHz), 2, modHalf - 3);
  const mHi = clamp(Math.round(60 / modBinHz), mLo + 1, modHalf - 1);
  const mTotLo = clamp(Math.round(2 / modBinHz), 1, mLo);
  const mTotHi = clamp(Math.round(120 / modBinHz), mHi, modHalf - 1);
  const modWin = makeHann(modN);
  const mRe = new Float64Array(modN);
  const mIm = new Float64Array(modN);

  const modWindowScores = [];
  const modTimeRanges = [];
  let maxModAmp = 0;
  for (let f = 0; f < sFrames; f++) {
    if (modHfAmp[f] > maxModAmp) maxModAmp = modHfAmp[f];
  }

  let peakModFreqSum = 0;
  let peakModFreqCnt = 0;

  if (sFrames >= modN && maxModAmp > 1e-6) {
    const evalEnvMod = (arr, start) => {
      let mean = 0;
      for (let i = 0; i < modN; i++) mean += arr[start + i];
      mean /= modN;
      if (mean < 1e-7) return { peakRatio: 0, bandRatio: 0, peakHz: 0, acDepth: 0 };
      let acSq = 0;
      for (let i = 0; i < modN; i++) {
        const d = (arr[start + i] - mean) / (mean + 1e-9);
        acSq += d * d;
        mRe[i] = d * modWin[i];
        mIm[i] = 0;
      }
      const acDepth = Math.sqrt(acSq / modN);
      fftInPlace(mRe, mIm, false);
      let totE = 0;
      let bandE = 0;
      let peakE = 0;
      let peakK = mLo;
      for (let k = mTotLo; k <= mTotHi; k++) {
        const p = mRe[k] * mRe[k] + mIm[k] * mIm[k];
        totE += p;
        if (k >= mLo && k <= mHi) {
          bandE += p;
          if (p > peakE) { peakE = p; peakK = k; }
        }
      }
      return {
        peakRatio: totE > 1e-16 ? peakE / totE : 0,
        bandRatio: totE > 1e-16 ? bandE / totE : 0,
        peakHz: peakK * modBinHz,
        acDepth,
      };
    };

    for (let st = 0; st + modN <= sFrames; st += modHop) {
      let winE = 0;
      for (let i = 0; i < modN; i++) winE += modHfAmp[st + i];
      if (winE / modN < maxModAmp * 0.14) continue;
      const hfM = evalEnvMod(modHfAmp, st);
      const midM = evalEnvMod(modMidAmp, st);
      // Penalize when mid-band shares the same periodic AM (musical tremolo/gating)
      const excessPeak = Math.max(0, hfM.peakRatio - 0.65 * midM.peakRatio);
      // Smooth non-saturating depth scaling across [0.06..0.70] so R01 reduction is faithfully tracked!
      const depthScale = clamp((hfM.acDepth - 0.06) / 0.64, 0, 1);
      const score = clamp(excessPeak * 1.45 * Math.min(1, hfM.bandRatio * 1.5) * depthScale, 0, 1);
      modWindowScores.push(score);
      if (score >= 0.36) {
        peakModFreqSum += hfM.peakHz;
        peakModFreqCnt++;
        if (modTimeRanges.length < 16) {
          modTimeRanges.push({
            startSec: +((st * sHop) / sr).toFixed(3),
            endSec: +(((st + modN) * sHop) / sr).toFixed(3),
            score: +score.toFixed(3),
          });
        }
      }
    }
  }

  const hfModRoughness = modWindowScores.length >= 2 ? +percentile(modWindowScores, 0.75).toFixed(3) : 0;
  const hfModPeakHz = peakModFreqCnt > 0 ? Math.round(peakModFreqSum / peakModFreqCnt) : null;

  return {
    shortFftConfig: ANALYSIS_CONFIG.stftShort,
    hpss: {
      harmonicRatio,
      percussiveRatio,
      residualRatio,
      segments: hpssSegments,
    },
    preEcho: {
      onsetCount: preEchoValues.length,
      medianPreEchoDb,
      timeRanges: preEchoRanges,
    },
    frameSteps: {
      maxStepDb: +maxFrameStepDb.toFixed(2),
      count: frameStepCount,
      timeRanges: frameStepRanges,
    },
    hfModulation: {
      roughness: hfModRoughness,
      peakModHz: hfModPeakHz,
      bandShareDb: modBandShareDb,
      activeWindows: modWindowScores.length,
      timeRanges: modTimeRanges,
    },
  };
}
