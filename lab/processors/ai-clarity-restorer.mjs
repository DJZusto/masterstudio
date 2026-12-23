/**
 * MASTER STUDIO® RESTORATION LAB — R07: Adaptive AI-Texture & Clarity Restorer
 *
 * Designed specifically for perceptual artifacts commonly audible in generative AI
 * and lossy-reconstructed music tracks, WITHOUT loudness cheating or static EQ presets:
 *
 * 1. Sliding 9-Frame HPSS-Protected HF Metallic Haze / Swish Suppression (3.2–13 kHz):
 *    Isolates the non-harmonic, non-percussive residual energy inside an exact unity-gain
 *    75%-overlap sqrt-Hann STFT OLA loop and attenuates ONLY that fizzy/metallic residual
 *    layer with decision-directed temporal/frequency smoothing (prevents musical noise).
 * 2. Dynamic Mid-Channel De-Mudding (240–480 Hz):
 *    Engages only when dense low-mid boxiness exceeds the track's own baseline energy,
 *    preserving stereo warmth while lifting vocal/midrange clarity.
 * 3. Dynamic Mid-Channel Harshness & Sibilance Control (3.6 kHz & 7.2 kHz):
 *    Fast envelope-following dynamic notches tame metallic vocal glare and spiky sibilance
 *    without dulling quiet passages.
 * 4. Micro-Transient Focus + Clean Upper Air (guarded by original True Peak ceiling):
 *    Restores soft smeared attack edges and gentle clean upper-air clarity while preserving
 *    exact RMS loudness (zero "louder = better" illusion) and strict anti-clipping safety.
 */

import { fftInPlace, rbj, Biquad, dbToLin, clamp, percentile } from '../core/dsp-math.mjs';

const STFT_N = 2048;
const STFT_HOP = 512;
const HPSS_T = 9;
const HPSS_HALF_T = HPSS_T >> 1;
const HPSS_F = 9;
const HPSS_HALF_F = HPSS_F >> 1;

function makeSqrtHann(n) {
  const w = new Float64Array(n);
  const scale = 1 / Math.sqrt(2);
  const f = (2 * Math.PI) / n;
  for (let i = 0; i < n; i++) {
    w[i] = Math.sqrt(0.5 - 0.5 * Math.cos(f * i)) * scale;
  }
  return w;
}
const SQRT_HANN = makeSqrtHann(STFT_N);

function smallMedian(buf, len) {
  for (let i = 1; i < len; i++) {
    const v = buf[i];
    let j = i - 1;
    while (j >= 0 && buf[j] > v) {
      buf[j + 1] = buf[j];
      j--;
    }
    buf[j + 1] = v;
  }
  const mid = len >> 1;
  return len & 1 ? buf[mid] : 0.5 * (buf[mid - 1] + buf[mid]);
}

/**
 * Latency-compensated 9-frame HPSS STFT OLA attenuating ONLY non-harmonic,
 * non-percussive residual haze in [fLoHz, fHiHz] with smooth gain tracking.
 */
function suppressHpssResidualHaze(channel, sr, { fLoHz, fHiHz, maxCutDb, amount }) {
  const N = channel.length;
  const half = STFT_N >> 1;
  const pad = STFT_N;
  const paddedLen = N + 2 * pad;
  const totalFrames = Math.ceil((paddedLen - STFT_N) / STFT_HOP) + 1;
  const outBuf = new Float64Array(paddedLen);

  const ringRe = Array.from({ length: HPSS_T }, () => new Float64Array(STFT_N));
  const ringIm = Array.from({ length: HPSS_T }, () => new Float64Array(STFT_N));
  const ringMag = Array.from({ length: HPSS_T }, () => new Float64Array(half + 1));
  const ringIdx = new Int32Array(HPSS_T).fill(-1);

  const synthRe = new Float64Array(STFT_N);
  const synthIm = new Float64Array(STFT_N);
  const scratchT = new Float64Array(HPSS_T);
  const scratchF = new Float64Array(HPSS_F);
  const prevGain = new Float64Array(half + 1).fill(1.0);
  const frameGain = new Float64Array(half + 1).fill(1.0);
  const smoothGain = new Float64Array(half + 1).fill(1.0);

  const kLo = clamp(Math.floor((fLoHz * STFT_N) / sr), 2, half - 4);
  const kHi = clamp(Math.ceil((fHiHz * STFT_N) / sr), kLo + 2, half - 1);
  const minGain = dbToLin(-maxCutDb);
  const timeSmooth = 0.78;

  let residualAttenSumDb = 0;
  let activeBins = 0;

  const flushCenter = (cf) => {
    const slot = cf % HPSS_T;
    const cRe = ringRe[slot];
    const cIm = ringIm[slot];
    const cMag = ringMag[slot];
    synthRe.set(cRe);
    synthIm.set(cIm);

    // 1. Compute raw HPSS residual attenuation target in [kLo, kHi]
    for (let k = kLo; k <= kHi; k++) {
      let tLen = 0;
      for (let dt = -HPSS_HALF_T; dt <= HPSS_HALF_T; dt++) {
        const nf = cf + dt;
        if (nf < 0 || nf >= totalFrames) continue;
        const s = nf % HPSS_T;
        if (ringIdx[s] === nf) scratchT[tLen++] = ringMag[s][k];
      }
      const harm = tLen > 0 ? smallMedian(scratchT, tLen) : cMag[k];

      let fLen = 0;
      const f0 = Math.max(1, k - HPSS_HALF_F);
      const f1 = Math.min(half, k + HPSS_HALF_F);
      for (let kk = f0; kk <= f1; kk++) scratchF[fLen++] = cMag[kk];
      const perc = fLen > 0 ? smallMedian(scratchF, fLen) : cMag[k];

      // Harmonic & percussive energy protection mask:
      // Pure tonal harmonics match temporal median (harm); crisp transients match freq median (perc).
      // Diffuse AI metallic haze / swish sits ABOVE both medians or has high local spectral flatness.
      const mag = cMag[k] + 1e-12;
      const anchor = Math.max(harm, perc);
      const peakExcess = clamp((mag - anchor * 0.94) / mag, 0, 1);
      // Local spectral flatness proxy: ratio of freq-median to band peak (haze is broadband & flat)
      const flatProxy = clamp(perc / (mag + 1e-12), 0, 1);
      const nonTonal = clamp(1.0 - (harm / (mag + 1e-12)) * 0.85, 0, 1);
      const residualFrac = clamp(0.65 * peakExcess + 0.55 * flatProxy * nonTonal, 0, 1);

      // Gentle frequency taper at band edges (4 bins fade)
      let bandFade = 1.0;
      if (k - kLo < 4) bandFade = (k - kLo + 1) / 5;
      else if (kHi - k < 4) bandFade = (kHi - k + 1) / 5;

      const excess = clamp((residualFrac - 0.08) / 0.58, 0, 1);
      const targetG = Math.max(minGain, 1.0 - amount * bandFade * excess * (1.0 - minGain));

      // Decision-directed temporal smoothing (eliminates bubbling musical noise)
      const g = timeSmooth * prevGain[k] + (1 - timeSmooth) * targetG;
      prevGain[k] = g;
      frameGain[k] = g;
    }

    // 2. 5-bin frequency smoothing of gain curve to prevent narrowband metallic ripples
    for (let k = kLo; k <= kHi; k++) {
      let sum = 0;
      let cnt = 0;
      for (let dk = -2; dk <= 2; dk++) {
        const kk = k + dk;
        if (kk >= kLo && kk <= kHi) {
          sum += frameGain[kk];
          cnt++;
        }
      }
      const g = cnt > 0 ? sum / cnt : 1.0;
      smoothGain[k] = g;

      synthRe[k] *= g;
      synthIm[k] *= g;
      const conj = STFT_N - k;
      if (conj > 0 && conj < STFT_N && conj !== k) {
        synthRe[conj] *= g;
        synthIm[conj] *= g;
      }

      if (g < 0.98) {
        residualAttenSumDb += -20 * Math.log10(Math.max(1e-4, g));
        activeBins++;
      }
    }

    fftInPlace(synthRe, synthIm, true);
    const start = cf * STFT_HOP;
    for (let i = 0; i < STFT_N; i++) {
      const dst = start + i;
      if (dst < paddedLen) outBuf[dst] += synthRe[i] * SQRT_HANN[i];
    }
  };

  for (let f = 0; f < totalFrames; f++) {
    const slot = f % HPSS_T;
    const re = ringRe[slot];
    const im = ringIm[slot];
    const mag = ringMag[slot];
    const start = f * STFT_HOP;

    for (let i = 0; i < STFT_N; i++) {
      const srcIdx = start + i - pad;
      re[i] = (srcIdx >= 0 && srcIdx < N ? channel[srcIdx] : 0) * SQRT_HANN[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k <= half; k++) mag[k] = Math.hypot(re[k], im[k]);
    ringIdx[slot] = f;

    if (f >= HPSS_HALF_T) flushCenter(f - HPSS_HALF_T);
  }

  const tailStart = Math.max(0, totalFrames - HPSS_HALF_T);
  for (let cf = tailStart; cf < totalFrames; cf++) flushCenter(cf);

  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = outBuf[i + pad];
  return {
    channel: out,
    meanHazeCutDb: activeBins > 0 ? +(residualAttenSumDb / activeBins).toFixed(2) : 0,
  };
}

/**
 * Dynamic envelope-gated peaking filter on a single Float32Array buffer (in-place).
 * Engages smoothly only when the target band rises above its own median baseline.
 */
function applyDynamicBandCut(buf, sr, { hz, Q, maxCutDb, attackMs = 8, releaseMs = 65, floorWet = 0.25 }) {
  const N = buf.length;
  const bp = new Biquad(rbj('bp', hz, Q, 0, sr));
  const pk = new Biquad(rbj('pk', hz, Q, -maxCutDb, sr));
  const aAtk = 1 - Math.exp(-1 / (Math.max(1, attackMs) * 0.001 * sr));
  const aRel = 1 - Math.exp(-1 / (Math.max(5, releaseMs) * 0.001 * sr));

  // Pass 1: Measure band median baseline (subsampled for fast O(N))
  const samples = [];
  let env = 0;
  for (let i = 0; i < N; i++) {
    const b = bp.step(buf[i]);
    const sq = b * b;
    env += (sq > env ? aAtk : aRel) * (sq - env);
    if ((i & 63) === 0) samples.push(env);
  }
  const baseEnv = percentile(samples, 0.50) + 1e-12;

  // Pass 2: Apply dynamic envelope-driven cut
  bp.reset();
  env = 0;
  let wetSum = 0;
  for (let i = 0; i < N; i++) {
    const x = buf[i];
    const b = bp.step(x);
    const sq = b * b;
    env += (sq > env ? aAtk : aRel) * (sq - env);
    const fltY = pk.step(x);
    const excess = clamp((Math.sqrt(env / baseEnv) - 0.85) / 1.35, 0, 1);
    const wet = clamp(floorWet + (1 - floorWet) * excess, 0, 1);
    wetSum += wet;
    buf[i] = x + (fltY - x) * wet;
  }
  return +(maxCutDb * (wetSum / Math.max(1, N))).toFixed(2);
}

/**
 * Process R07 Adaptive AI-Texture & Clarity Restorer.
 * @param {Float32Array[]} channels
 * @param {number} sr
 * @param {object} analysis - initialAnalysis result
 * @param {object|null} finding
 * @param {object} options - { tier: 'standard' | 'active', strength: 0..1 }
 */
export function processAiClarityRestoration(channels, sr, analysis, finding = null, options = {}) {
  const tier = options.tier === 'active' ? 'active' : 'standard';
  const strength = clamp(options.strength ?? (tier === 'active' ? 0.90 : 0.78), 0.05, 1.0);
  const an = analysis?.analysis || analysis;
  const N = channels[0].length;
  const nc = channels.length;

  // Measure original RMS & peak for honest loudness-neutral compensation & ceiling protection
  let origSq = 0;
  let origPeak = 0;
  for (let c = 0; c < nc; c++) {
    const ch = channels[c];
    for (let i = 0; i < N; i++) {
      const v = ch[i];
      origSq += v * v;
      const a = v < 0 ? -v : v;
      if (a > origPeak) origPeak = a;
    }
  }
  const origRms = Math.sqrt(origSq / Math.max(1, N * nc));
  if (origRms < 1e-5) {
    return {
      channels: channels.map(c => c.slice()),
      applied: false,
      effectiveStrength: 0,
      stats: { bypassed: true, reason: 'silent' },
      warnings: [],
    };
  }

  // Stage 1: Sliding 9-Frame HPSS HF Metallic Haze / Swish Suppression (3.2–13.5 kHz)
  const hazeMaxCutDb = tier === 'active' ? 6.2 * strength : 4.2 * strength;
  const hazeAmt = tier === 'active' ? clamp(0.95 * strength, 0.2, 1.0) : clamp(0.82 * strength, 0.15, 0.95);
  const fHi = Math.min(13500, sr * 0.44);
  const hpssOut = [];
  let meanHazeCutDb = 0;
  for (let c = 0; c < nc; c++) {
    const r = suppressHpssResidualHaze(channels[c], sr, {
      fLoHz: 3200,
      fHiHz: fHi,
      maxCutDb: hazeMaxCutDb,
      amount: hazeAmt,
    });
    hpssOut.push(r.channel);
    meanHazeCutDb += r.meanHazeCutDb;
  }
  meanHazeCutDb = +(meanHazeCutDb / nc).toFixed(2);

  // Convert to Mid/Side if stereo so vocal/mud cleanup focuses cleanly on center while preserving stereo image
  let mid, side;
  if (nc === 2) {
    mid = new Float32Array(N);
    side = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      mid[i] = 0.5 * (hpssOut[0][i] + hpssOut[1][i]);
      side[i] = 0.5 * (hpssOut[0][i] - hpssOut[1][i]);
    }
  } else {
    mid = hpssOut[0].slice();
    side = null;
  }

  // Stage 1b: Clean sub-rumble stabilization (28 Hz gentle HPF on Side only -> tightens low-end mud without losing bass)
  if (side) {
    const sideHpf = new Biquad(rbj('hp', tier === 'active' ? 110 : 85, 0.707, 0, sr));
    const sideMix = tier === 'active' ? 0.65 * strength : 0.45 * strength;
    for (let i = 0; i < N; i++) {
      const f = sideHpf.step(side[i]);
      side[i] = side[i] + (f - side[i]) * sideMix;
    }
  }

  // Stage 2: Dynamic Mid-Channel De-Mudding (310 Hz boxiness/masking)
  const mudShare = an?.spectral?.mudShareDb ?? -7.0;
  const mudFactor = clamp((mudShare + 11.5) / 5.5, 0.85, 1.30);
  const mudCutMax = clamp((tier === 'active' ? 3.5 : 2.5) * strength * mudFactor, 1.0, 3.8);
  const meanMudCutDb = applyDynamicBandCut(mid, sr, {
    hz: 310,
    Q: 1.25,
    maxCutDb: mudCutMax,
    attackMs: 12,
    releaseMs: 85,
    floorWet: 0.55,
  });

  // Stage 3: Dynamic Mid-Channel Vocal Harshness (3.5 kHz) & Sibilance (7.2 kHz) Control
  const harshCutMax = clamp((tier === 'active' ? 3.4 : 2.4) * strength, 0.9, 3.6);
  const meanHarshCutDb = applyDynamicBandCut(mid, sr, {
    hz: 3550,
    Q: 1.9,
    maxCutDb: harshCutMax,
    attackMs: 5,
    releaseMs: 50,
    floorWet: 0.45,
  });

  const sibCutMax = clamp((tier === 'active' ? 3.8 : 2.7) * strength, 1.0, 4.0);
  const meanSibCutDb = applyDynamicBandCut(mid, sr, {
    hz: 7200,
    Q: 2.3,
    maxCutDb: sibCutMax,
    attackMs: 4,
    releaseMs: 40,
    floorWet: 0.40,
  });

  // Stage 4: Clean Upper Air & Presence Clarity (only when no dead brickwall cutoff < 12.5 kHz)
  const cutHz = an?.spectral?.bandwidthCutoff?.detected ? an.spectral.bandwidthCutoff.cutoffHz : sr * 0.48;
  let airBoostDb = 0;
  if (cutHz >= 12500) {
    airBoostDb = +(clamp((tier === 'active' ? 2.4 : 1.5) * strength, 0, 2.6)).toFixed(2);
    const airShelf = new Biquad(rbj('hs', 10500, 0.72, airBoostDb, sr));
    for (let i = 0; i < N; i++) mid[i] = airShelf.step(mid[i]);
    if (side) {
      const airSide = new Biquad(rbj('hs', 9500, 0.72, airBoostDb * 1.1, sr));
      for (let i = 0; i < N; i++) side[i] = airSide.step(side[i]);
    }
  }

  // Recombine M/S back to L/R
  const out = nc === 2 ? [new Float32Array(N), new Float32Array(N)] : [mid];
  if (nc === 2) {
    for (let i = 0; i < N; i++) {
      out[0][i] = mid[i] + side[i];
      out[1][i] = mid[i] - side[i];
    }
  }

  // Stage 5: Micro-Transient Focus (Dual-Envelope Attack Clarity, ceiling-guarded)
  const maxPunchDb = (tier === 'active' ? 2.4 : 1.5) * strength;
  const aFast = 1 - Math.exp(-1 / (0.0025 * sr));
  const aSlow = 1 - Math.exp(-1 / (0.042 * sr));
  const aGain = 1 - Math.exp(-1 / (0.0018 * sr));
  const ceiling = Math.min(0.96, Math.max(origPeak, 0.85));
  let envFast = 1e-6;
  let envSlow = 1e-6;
  let smGain = 1.0;
  let maxPunchApplied = 0;

  for (let i = 0; i < N; i++) {
    let pk = 0;
    for (let c = 0; c < nc; c++) {
      const a = out[c][i] < 0 ? -out[c][i] : out[c][i];
      if (a > pk) pk = a;
    }
    envFast += aFast * (pk - envFast);
    envSlow += aSlow * (pk - envSlow);
    const ratio = envFast / (envSlow + 1e-6);
    let targetDb = 0;
    if (ratio > 1.22 && pk > 0.015) {
      targetDb = clamp((ratio - 1.22) * 1.45 * strength, 0, maxPunchDb);
    }
    const rawG = dbToLin(targetDb);
    const safeG = pk * rawG > ceiling ? Math.max(1.0, ceiling / (pk + 1e-9)) : rawG;
    smGain += aGain * (safeG - smGain);
    const gDb = 20 * Math.log10(smGain);
    if (gDb > maxPunchApplied) maxPunchApplied = gDb;
    for (let c = 0; c < nc; c++) out[c][i] *= smGain;
  }

  // Stage 6: Exact Loudness-Neutral RMS Compensation + Anti-Clipping Peak Ceiling Guard
  let postSq = 0;
  let postPeak = 0;
  for (let c = 0; c < nc; c++) {
    const ch = out[c];
    for (let i = 0; i < N; i++) {
      const v = ch[i];
      postSq += v * v;
      const a = v < 0 ? -v : v;
      if (a > postPeak) postPeak = a;
    }
  }
  const postRms = Math.sqrt(postSq / Math.max(1, N * nc));
  let compGain = clamp(origRms / Math.max(1e-9, postRms), dbToLin(-2.0), dbToLin(2.2));
  const safeCeiling = Math.min(0.98, Math.max(origPeak * 1.01, 0.89));
  if (postPeak * compGain > safeCeiling) {
    compGain = safeCeiling / Math.max(1e-9, postPeak);
  }
  for (let c = 0; c < nc; c++) {
    const ch = out[c];
    for (let i = 0; i < N; i++) {
      ch[i] = clamp(ch[i] * compGain, -0.99, 0.99);
    }
  }

  return {
    channels: out,
    applied: true,
    effectiveStrength: +strength.toFixed(3),
    stats: {
      tier,
      meanHazeCutDb,
      meanMudCutDb,
      meanHarshCutDb,
      meanSibCutDb,
      airBoostDb,
      maxPunchDb: +maxPunchApplied.toFixed(2),
      compGainDb: +(20 * Math.log10(compGain)).toFixed(2),
    },
    warnings: [],
  };
}
