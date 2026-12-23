/**
 * MASTER STUDIO® RESTORATION LAB — Time-Domain Analysis Module
 *
 * Measures:
 * - Global Peak, RMS, Crest Factor, DC offset, Zero-Crossing Rate
 * - 10 ms Envelope Energy series & 1 s Windowed Crest series
 * - Transient density, Attack/Decay contrast, Pre-onset rise
 * - Waveform discontinuity clicks (D10)
 * - Clipping run classification: short (3..8), medium (9..24), severe (25+),
 *   covering both full-scale rail clips and re-normalized flat-top clipping (CR-05)
 */

import { DEFECT_THRESHOLDS } from '../config/thresholds.mjs';
import { linToDb, powToDb, median } from '../core/dsp-math.mjs';

export function analyzeTimeDomain(channels, sr) {
  const N = channels[0].length;
  const nc = channels.length;
  const durationSec = N / sr;
  const clipCfg = DEFECT_THRESHOLDS.d09;
  const discCfg = DEFECT_THRESHOLDS.d10;

  let peak = 0;
  let sumSq = 0;
  let zcrCount = 0;
  let maxDc = 0;

  for (let c = 0; c < nc; c++) {
    const x = channels[c];
    let dc = 0;
    for (let i = 0; i < N; i++) {
      const v = x[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sumSq += v * v;
      dc += v;
      if (i > 0 && ((v >= 0 && x[i - 1] < 0) || (v < 0 && x[i - 1] >= 0))) zcrCount++;
    }
    maxDc = Math.max(maxDc, Math.abs(dc / Math.max(1, N)));
  }

  const rms = Math.sqrt(sumSq / Math.max(1, N * nc));
  const peakDbfs = linToDb(peak);
  const rmsDbfs = linToDb(rms);
  const crestDb = peak > 1e-12 && rms > 1e-12 ? peakDbfs - rmsDbfs : 0;
  const zeroCrossRate = zcrCount / Math.max(1, (N - 1) * nc);

  // 10 ms energy bins (for envelope + transient tracking)
  const hop10 = Math.max(1, Math.round(sr * 0.01));
  const numBins = Math.ceil(N / hop10);
  const energy10ms = new Float64Array(numBins);
  let maxBinE = 0;
  for (let b = 0; b < numBins; b++) {
    const start = b * hop10;
    const end = Math.min(N, start + hop10);
    let e = 0;
    for (let c = 0; c < nc; c++) {
      const x = channels[c];
      for (let i = start; i < end; i++) e += x[i] * x[i];
    }
    e /= Math.max(1, (end - start) * nc);
    energy10ms[b] = e;
    if (e > maxBinE) maxBinE = e;
  }

  // Transient candidate detection & Attack/Decay characterization
  const transients = [];
  const minGapBins = 8; // 80 ms minimum spacing
  let lastIdx = -minGapBins;
  for (let i = 5; i < numBins - 15; i++) {
    const cur = energy10ms[i];
    if (cur < maxBinE * 0.002 || cur < 1e-9) continue;
    if (cur >= energy10ms[i - 1] && cur >= energy10ms[i + 1] && cur > energy10ms[i - 2] * 2.2) {
      if (i - lastIdx < minGapBins) continue;
      lastIdx = i;
      const peakWin = Math.max(energy10ms[i - 1], energy10ms[i], energy10ms[i + 1], energy10ms[i + 2]);
      let preSum = 0;
      for (let k = i - 5; k < i - 1; k++) preSum += energy10ms[k];
      const preMean = preSum / 4;
      let tailSum = 0;
      for (let k = i + 5; k < i + 15; k++) tailSum += energy10ms[k];
      const tailMean = tailSum / 10;
      const attackContrastDb = powToDb((peakWin + 1e-12) / (tailMean + 1e-12), 0);
      const preRiseDb = powToDb((peakWin + 1e-12) / (preMean + 1e-12), 0);
      transients.push({
        sec: +((i * hop10) / sr).toFixed(3),
        attackContrastDb: +attackContrastDb.toFixed(2),
        preRiseDb: +preRiseDb.toFixed(2),
        peakDbfs: +powToDb(peakWin).toFixed(2),
      });
    }
  }

  const medianAttackContrastDb = transients.length
    ? median(transients.map(t => t.attackContrastDb))
    : null;
  const medianPreRiseDb = transients.length
    ? median(transients.map(t => t.preRiseDb))
    : null;
  const transientDensityPerSec = durationSec > 0 ? transients.length / durationSec : 0;

  // Clipping analysis (rail runs + re-normalized flat-top runs, CR-05)
  let railSamples = 0;
  let shortRuns = 0;
  let mediumRuns = 0;
  let severeRuns = 0;
  let severeSamples = 0;
  let totalRunSamples = 0;
  let flatTopRuns = 0;
  let maxRunLength = 0;
  const clipTimeRanges = [];

  // Require >= -6 dBFS peak and exact digital flat-top tolerance (< 1.5e-5) so smooth rounded
  // sub-bass sine crests on clean quiet tracks (-8 dBFS) are never misflagged as flat-top clipping!
  const flatGate = peak > 0.50 ? peak * 0.995 : 2.0;
  const shortMaxSamples = Math.max(4, Math.round((clipCfg.shortMaxMs / 1000) * sr));
  const mediumMaxSamples = Math.max(shortMaxSamples + 4, Math.round((clipCfg.mediumMaxMs / 1000) * sr));
  for (let c = 0; c < nc; c++) {
    const x = channels[c];
    let runStart = -1;
    let runLen = 0;
    let isFlatType = false;
    const flushRun = () => {
      if (runLen >= clipCfg.minRunLength) {
        if (runLen > maxRunLength) maxRunLength = runLen;
        totalRunSamples += runLen;
        if (runLen <= shortMaxSamples) shortRuns++;
        else if (runLen <= mediumMaxSamples) mediumRuns++;
        else { severeRuns++; severeSamples += runLen; }
        if (isFlatType) flatTopRuns++;
        if (clipTimeRanges.length < 32) {
          clipTimeRanges.push({
            startSec: +(runStart / sr).toFixed(3),
            endSec: +((runStart + runLen) / sr).toFixed(3),
            samples: runLen,
            ms: +((runLen / sr) * 1000).toFixed(2),
            class: runLen <= shortMaxSamples ? 'short' : runLen <= mediumMaxSamples ? 'medium' : 'severe',
            channel: c,
          });
        }
      }
      runStart = -1;
      runLen = 0;
      isFlatType = false;
    };

    for (let i = 0; i < N; i++) {
      const v = x[i];
      const a = v < 0 ? -v : v;
      const isRail = a >= clipCfg.railThreshold;
      if (isRail) railSamples++;
      const isFlat = !isRail && a >= flatGate && i > 0 && Math.abs(v - x[i - 1]) < 1.5e-5;
      if (isRail || isFlat) {
        if (runStart < 0) {
          runStart = isFlat ? Math.max(0, i - 1) : i;
          runLen = isFlat ? 2 : 1;
          isFlatType = isFlat;
        } else {
          runLen++;
          if (isFlat) isFlatType = true;
        }
      } else if (runLen > 0) {
        flushRun();
      }
    }
    if (runLen > 0) flushRun();
  }

  const totalClipRuns = shortRuns + mediumRuns + severeRuns;
  const irreversibleClipRatio = totalRunSamples > 0 ? severeSamples / totalRunSamples : 0;

  // Discontinuity / Click detection (2nd-difference impulsive spikes)
  const discontinuities = [];
  const winLen = Math.max(64, Math.round(sr * 0.01));
  for (let c = 0; c < nc; c++) {
    const x = channels[c];
    for (let wStart = 2; wStart < N - 2; wStart += winLen) {
      const wEnd = Math.min(N - 2, wStart + winLen);
      let d2Sum = 0;
      let localMaxD2 = 0;
      let localMaxIdx = -1;
      for (let i = wStart; i < wEnd; i++) {
        const d2 = Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]);
        d2Sum += d2 * d2;
        if (d2 > localMaxD2) { localMaxD2 = d2; localMaxIdx = i; }
      }
      const d2Rms = Math.sqrt(d2Sum / Math.max(1, wEnd - wStart));
      if (localMaxIdx >= 2 && d2Rms > 1e-6 && localMaxD2 > d2Rms * discCfg.spikeFactor) {
        const stepJump = Math.max(
          Math.abs(x[localMaxIdx] - x[localMaxIdx - 1]),
          Math.abs(x[localMaxIdx - 1] - x[localMaxIdx - 2])
        );
        if (stepJump >= discCfg.minStepDelta) {
          // Verify spike is isolated (not sustained high-frequency noise burst)
          let neighborHigh = 0;
          for (let k = Math.max(2, localMaxIdx - 12); k <= Math.min(N - 2, localMaxIdx + 12); k++) {
            if (Math.abs(k - localMaxIdx) <= 2) continue;
            if (Math.abs(x[k] - 2 * x[k - 1] + x[k - 2]) > localMaxD2 * 0.45) neighborHigh++;
          }
          if (neighborHigh <= 2 && discontinuities.length < 32) {
            discontinuities.push({
              sec: +(localMaxIdx / sr).toFixed(4),
              channel: c,
              stepDelta: +stepJump.toFixed(4),
              spikeRatio: +(localMaxD2 / d2Rms).toFixed(2),
            });
          }
        }
      }
    }
  }

  // 1-second windowed Crest Factor & RMS series
  const segSamples = Math.max(1, Math.round(sr * 1.0));
  const segments = [];
  for (let s = 0; s < N; s += segSamples) {
    const e = Math.min(N, s + segSamples);
    if (e - s < sr * 0.15 && segments.length > 0) break;
    let sPk = 0;
    let sSq = 0;
    for (let c = 0; c < nc; c++) {
      const x = channels[c];
      for (let i = s; i < e; i++) {
        const v = x[i];
        const a = v < 0 ? -v : v;
        if (a > sPk) sPk = a;
        sSq += v * v;
      }
    }
    const sRms = Math.sqrt(sSq / Math.max(1, (e - s) * nc));
    const sPeakDb = linToDb(sPk);
    const sRmsDb = linToDb(sRms);
    segments.push({
      startSec: +(s / sr).toFixed(2),
      endSec: +(e / sr).toFixed(2),
      peakDbfs: +sPeakDb.toFixed(2),
      rmsDbfs: +sRmsDb.toFixed(2),
      crestDb: sPk > 1e-12 && sRms > 1e-12 ? +(sPeakDb - sRmsDb).toFixed(2) : 0,
    });
  }

  return {
    peakLinear: peak,
    peakDbfs: +peakDbfs.toFixed(3),
    rmsLinear: rms,
    rmsDbfs: +rmsDbfs.toFixed(3),
    crestDb: +crestDb.toFixed(3),
    dcOffset: +maxDc.toFixed(6),
    zeroCrossRate: +zeroCrossRate.toFixed(5),
    transientCount: transients.length,
    transientDensityPerSec: +transientDensityPerSec.toFixed(3),
    medianAttackContrastDb: medianAttackContrastDb !== null ? +medianAttackContrastDb.toFixed(3) : null,
    medianPreRiseDb: medianPreRiseDb !== null ? +medianPreRiseDb.toFixed(3) : null,
    transients: transients.slice(0, 64),
    clipping: {
      railSamples,
      totalRuns: totalClipRuns,
      shortRuns,
      mediumRuns,
      severeRuns,
      flatTopRuns,
      maxRunLength,
      irreversibleClipRatio: +irreversibleClipRatio.toFixed(3),
      timeRanges: clipTimeRanges,
    },
    discontinuities: {
      count: discontinuities.length,
      events: discontinuities,
    },
    segments,
  };
}
