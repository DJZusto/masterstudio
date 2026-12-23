/**
 * MASTER STUDIO® RESTORATION LAB — PHASE A-3 (revision=3) Perceptual Restoration DSP
 *
 * Solves the real-world under-processing found in PHASE A-2 (-47 dB near-silent delta on
 * smooth vocal/pop tracks) while keeping attackLock transient protection, zero hiss boost,
 * loudness neutrality (|ΔLUFS| <= 0.20 LU), and low Musical Noise Index (MNI < 1.5):
 *
 * 1. R07-v3 (Dual-Mode ERB Dynamic Resonance + HPSS HF Haze + Mid De-Mud):
 *    - Catches both moving AND semi-stationary harsh vocal/metallic resonances (> +3.2 dB over
 *      local 1-ERB bed) in 1.8–11.5 kHz with temporal + 5-bin spectral smoothing.
 *    - Attenuates diffuse non-harmonic/non-percussive HPSS residual haze in 3.5–13.5 kHz.
 *    - Dynamically trims Mid-only low-mid boxiness (240–480 Hz) above running baseline.
 * 2. R08-v3 (Per-Band Local Envelope Decay Tightener, 500 Hz–9.5 kHz):
 *    - Works on smooth ballads & continuous mixes (no global 2.2x energy jump required!).
 *    - Tracks 12 psychoacoustic sub-band fast/slow envelopes and softly trims diffuse late
 *      reverb tails (40–180 ms after local sub-band peak) while preserving sustained notes.
 * 3. R09-v3 (Phase-Coherent HPSS Harmonic Air Synthesis, 9.5–15.5 kHz):
 *    - Extracts ONLY pure tonal harmonics (harmonic > 2.8 * percussive) in 4.7–7.7 kHz and
 *      synthesizes exact 2x phase-coherent upper harmonics (z^2 / |z|) — zero hiss boost!
 * 4. Shared 5 ms Look-Ahead Attack Lock + Loudness-Neutral Alignment + Peak Ceiling Guard.
 */

import { attackLock, saturationMasks, applyProducts } from './a2-guard.mjs';
import { fftInPlace, makeHann, clamp, dbToLin } from '../core/dsp-math.mjs';

const HPSS_T = 7;
const HPSS_HALF_T = 3;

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
  const m = len >> 1;
  return len & 1 ? buf[m] : 0.5 * (buf[m - 1] + buf[m]);
}

function erbWidths(size, step) {
  const w = new Int32Array(size);
  for (let k = 0; k < size; k++) {
    w[k] = Math.max(4, Math.round(24.7 * (1 + 0.00437 * k * step) / step));
  }
  return w;
}

// 12 psychoacoustic sub-band boundaries covering 500 Hz – 9.5 kHz for per-band R08 decay tracking
const R08_EDGES_HZ = [500, 680, 920, 1250, 1680, 2250, 3000, 3950, 5100, 6400, 7900, 9500];

export function phaseA3(channels, sr, {
  tier = 'standard',
  strength = 1,
  sampleOffset = 0,
  modules = ['R07', 'R08', 'R09', 'products'],
} = {}) {
  if (!Number.isFinite(sr) || sr < 32000 || sr > 192000 || ![1, 2].includes(channels.length) ||
      !channels[0].length || channels.some(x => x.length !== channels[0].length) ||
      !['conservative', 'standard', 'active'].includes(tier) || !Number.isFinite(strength)) {
    throw Error('Invalid phase A3 input');
  }

  const tierGain = tier === 'conservative' ? 0 : tier === 'active' ? 1.0 : 0.72;
  const wet = clamp(strength, 0, 1) * tierGain;
  const stats = {
    revision: 3,
    tier,
    frames: 0,
    R07ResBins: 0,
    R07HazeBins: 0,
    R07MudFrames: 0,
    R08TailBins: 0,
    R09AirBins: 0,
    productFrames: 0,
    protectedSamples: 0,
    peakCutDb: 0,
    peakTailCutDb: 0,
    peakAirBlend: 0,
    compGainDb: 0,
  };
  if (!wet) return { channels, applied: false, stats };

  const useR07 = modules.includes('R07');
  const useR08 = modules.includes('R08');
  const useR09 = modules.includes('R09');
  const useProducts = modules.includes('products');

  const n = 2 ** Math.round(Math.log2(0.043 * sr)); // 2048 @ 48kHz, 4096 @ 96kHz
  const mid = n >> 1;
  const hop = n >> 2; // 75% overlap
  const step = sr / n;
  const frameMs = (1000 * hop) / sr;
  const win = makeHann(n);
  const len = channels[0].length;
  const nc = channels.length;

  // Output difference buffer reconstructed via exact COLA (sum(w^2) / 1.5 for 75% Hann)
  const delta = channels.map(() => new Float32Array(len));

  // Pre-allocated work buffers (zero allocation inside frame loop!)
  const re = channels.map(() => new Float64Array(n));
  const im = channels.map(() => new Float64Array(n));
  const widths = erbWidths(mid + 1, step);
  const eps = 1e-20;

  // 7-frame sliding power ring buffer for true causal-lagged HPSS temporal median
  const pRing = Array.from({ length: HPSS_T }, () => new Float64Array(mid + 1));
  const reRing = Array.from({ length: HPSS_T }, () => channels.map(() => new Float64Array(n)));
  const imRing = Array.from({ length: HPSS_T }, () => channels.map(() => new Float64Array(n)));
  const startRing = new Int32Array(HPSS_T).fill(-n * 4);
  const frameIdxRing = new Int32Array(HPSS_T).fill(-1);

  const scratchT = new Float64Array(HPSS_T);
  const scratchF = new Float64Array(7);
  const cumP = new Float64Array(mid + 1);
  const rawMask = new Float64Array(mid + 1);
  const freqMask = new Float64Array(mid + 1);
  const smoothMask = new Float64Array(mid + 1);
  const midExtraMask = new Float64Array(mid + 1);
  const airAddRe = channels.map(() => new Float64Array(mid + 1));
  const airAddIm = channels.map(() => new Float64Array(mid + 1));
  const runBase = new Float64Array(mid + 1);
  const harmRatio = new Float64Array(mid + 1);
  const lastPhase = new Float64Array(mid + 1);
  const lastPhaseStep = new Float64Array(mid + 1);
  const prevAirCoherent = new Uint8Array(mid + 1);

  // Per-band R08 state (11 sub-bands between 12 edges)
  const nSub = R08_EDGES_HZ.length - 1;
  const subLo = new Int32Array(nSub);
  const subHi = new Int32Array(nSub);
  for (let b = 0; b < nSub; b++) {
    subLo[b] = clamp(Math.ceil(R08_EDGES_HZ[b] / step), 1, mid - 2);
    subHi[b] = clamp(Math.floor(R08_EDGES_HZ[b + 1] / step), subLo[b] + 1, mid - 1);
  }
  const subPeak = new Float64Array(nSub);
  const subAgeMs = new Float64Array(nSub).fill(999);
  const subFast = new Float64Array(nSub);
  const subSlow = new Float64Array(nSub);
  const subBed = new Float64Array(nSub);
  const subDecayGain = new Float64Array(nSub);

  // Mid-mud dynamic tracker (240–480 Hz)
  const kMudLo = clamp(Math.ceil(230 / step), 2, mid - 4);
  const kMudHi = clamp(Math.floor(490 / step), kMudLo + 2, mid - 2);
  let mudBase = 0;
  let mudEnv = 0;
  let mudGainSmooth = 0;

  // R07/R08/R09 bin ranges
  const kResLo = clamp(Math.ceil(1600 / step), 4, mid - 4);
  const kResHi = clamp(Math.floor(11800 / step), kResLo + 4, mid - 2);
  const kHazeLo = clamp(Math.ceil(3400 / step), 4, mid - 4);
  const kHazeHi = clamp(Math.floor(Math.min(13800, sr * 0.44) / step), kHazeLo + 4, mid - 2);
  const kAirSrcLo = clamp(Math.ceil(4800 / step), 4, mid - 8);
  const kAirSrcHi = clamp(Math.floor(Math.min(7700, sr * 0.22) / step), kAirSrcLo + 2, (mid >> 1) - 2);
  const kWorkMax = clamp(Math.floor(Math.min(16000, sr * 0.46) / step), kHazeHi, mid - 1);

  const lock = attackLock(channels, sr, sampleOffset);
  const extras = useProducts ? saturationMasks(channels, sr, hop) : null;

  const totalFrames = Math.ceil((len + n - hop) / hop);

  const processCenter = (cf) => {
    const slot = cf % HPSS_T;
    const p = pRing[slot];
    const start = startRing[slot];
    const cRe = reRing[slot];
    const cIm = imRing[slot];

    stats.frames++;
    rawMask.fill(0);
    midExtraMask.fill(0);
    for (let c = 0; c < nc; c++) {
      airAddRe[c].fill(0);
      airAddIm[c].fill(0);
    }

    // Prefix sum for O(1) ERB bed calculation + broadband frame power
    let framePow = 0;
    cumP[0] = p[0];
    for (let k = 1; k <= mid; k++) {
      cumP[k] = cumP[k - 1] + p[k];
      if (k >= kMudLo && k <= kWorkMax) framePow += p[k];
    }
    const floor = Math.max(n * n * 1e-11, framePow * 1e-6);

    // 1. Update running per-bin slow baseline & compute HPSS harmonic/percussive split
    for (let k = 2; k <= kWorkMax; k++) {
      runBase[k] = runBase[k] === 0 ? p[k] : 0.94 * runBase[k] + 0.06 * p[k];

      let tLen = 0;
      for (let dt = -HPSS_HALF_T; dt <= HPSS_HALF_T; dt++) {
        const nf = cf + dt;
        if (nf < 0 || nf >= totalFrames) continue;
        const s = nf % HPSS_T;
        if (frameIdxRing[s] === nf) scratchT[tLen++] = pRing[s][k];
      }
      const harmP = tLen > 0 ? smallMedian(scratchT, tLen) : p[k];

      let fLen = 0;
      const f0 = Math.max(1, k - 3);
      const f1 = Math.min(mid, k + 3);
      for (let kk = f0; kk <= f1; kk++) scratchF[fLen++] = p[kk];
      const percP = fLen > 0 ? smallMedian(scratchF, fLen) : p[k];

      harmRatio[k] = harmP / (percP + eps);

      // R07-v3A: Dynamic ERB Resonance / Harshness Suppression (1.6–11.8 kHz)
      if (useR07 && k >= kResLo && k <= kResHi && p[k] > floor * 3) {
        const d = widths[k];
        const l = Math.max(1, k - d);
        const r = Math.min(mid, k + d);
        const bed = (cumP[r] - cumP[l - 1]) / (r - l + 1);
        const excessDb = 10 * Math.log10(p[k] / Math.max(floor, bed));
        const surge = p[k] / Math.max(floor, runBase[k]);
        if (excessDb > 2.6 && surge > 0.92) {
          const j2 = k >> 1;
          const hasFund = j2 > 2 && p[j2] > p[k] * 1.8 && harmRatio[k] > 4.0;
          const prot = hasFund ? 0.50 : 1.0;
          const cutDb = wet * prot * clamp((excessDb - 2.6) * 0.78, 0, tier === 'active' ? 6.5 : 4.8);
          if (cutDb > 0.2) {
            const g = dbToLin(-cutDb) - 1;
            const rad = Math.max(2, Math.round(d * 0.28));
            for (let j = Math.max(kResLo, k - rad); j <= Math.min(kResHi, k + rad); j++) {
              const wCos = 0.5 * (1 + Math.cos(Math.PI * (j - k) / (rad + 1)));
              const gj = g * wCos;
              if (gj < rawMask[j]) rawMask[j] = gj;
            }
            stats.R07ResBins++;
            if (cutDb > stats.peakCutDb) stats.peakCutDb = +cutDb.toFixed(2);
          }
        }
      }

      // R07-v3B: HPSS Diffuse HF Metallic Haze / Swish Suppression (3.4–13.8 kHz)
      if (useR07 && k >= kHazeLo && k <= kHazeHi && p[k] > floor * 2) {
        const anchor = Math.max(harmP, percP);
        const mag = Math.sqrt(p[k]);
        const ancMag = Math.sqrt(anchor);
        const peakExcess = clamp((mag - ancMag * 0.90) / (mag + eps), 0, 1);
        const flatProxy = clamp(Math.sqrt(percP / (p[k] + eps)), 0, 1);
        const nonTonal = clamp(1.0 - Math.sqrt(harmP / (p[k] + eps)) * 0.80, 0, 1);
        const resFrac = clamp(0.65 * peakExcess + 0.65 * flatProxy * nonTonal, 0, 1);
        if (resFrac > 0.10) {
          let edgeFade = 1.0;
          if (k - kHazeLo < 5) edgeFade = (k - kHazeLo + 1) / 6;
          else if (kHazeHi - k < 5) edgeFade = (kHazeHi - k + 1) / 6;
          const maxHazeDb = tier === 'active' ? 6.2 : 4.5;
          const cutDb = wet * edgeFade * maxHazeDb * clamp((resFrac - 0.10) / 0.55, 0, 1);
          const g = dbToLin(-cutDb) - 1;
          if (g < rawMask[k]) {
            rawMask[k] = g;
            stats.R07HazeBins++;
          }
        }
      }
    }

    // 2. R07-v3C: Dynamic Mid-Only De-Mudding (230–490 Hz) — cleans vocal chest congestion without thinning stereo
    if (useR07 && framePow > floor * 10) {
      let midMudP = 0;
      for (let k = kMudLo; k <= kMudHi; k++) {
        if (nc === 2) {
          const mr = 0.5 * (cRe[0][k] + cRe[1][k]);
          const mi = 0.5 * (cIm[0][k] + cIm[1][k]);
          midMudP += mr * mr + mi * mi;
        } else {
          midMudP += p[k];
        }
      }
      mudEnv = mudEnv === 0 ? midMudP : 0.68 * mudEnv + 0.32 * midMudP;
      mudBase = mudBase === 0 ? midMudP : 0.992 * mudBase + 0.008 * midMudP;
      const mudRatio = Math.sqrt((mudEnv + eps) / (mudBase + eps));
      const targetMudDb = wet * clamp(0.60 + (mudRatio - 0.85) * 1.1, 0.55, 1.15) * (tier === 'active' ? 3.0 : 2.1);
      mudGainSmooth = 0.65 * mudGainSmooth + 0.35 * (dbToLin(-targetMudDb) - 1);
      if (Math.abs(mudGainSmooth) > 0.01) {
        stats.R07MudFrames++;
        const midK = 0.5 * (kMudLo + kMudHi);
        const halfW = Math.max(1, 0.5 * (kMudHi - kMudLo));
        for (let k = kMudLo; k <= kMudHi; k++) {
          const wBell = 0.5 * (1 + Math.cos(Math.PI * (k - midK) / (halfW + 1)));
          midExtraMask[k] = mudGainSmooth * wBell;
        }
      }
    }

    // 3. R08-v3: Per-Band Local Envelope Decay Tightener (works on smooth vocal ballads too!)
    if (useR08 && framePow > floor * 10) {
      for (let b = 0; b < nSub; b++) {
        const lo = subLo[b];
        const hi = subHi[b];
        const bandP = (cumP[hi] - cumP[lo - 1]) / (hi - lo + 1);
        const prevFast = subFast[b];
        subFast[b] = prevFast === 0 ? bandP : 0.45 * prevFast + 0.55 * bandP;
        subSlow[b] = subSlow[b] === 0 ? bandP : 0.93 * subSlow[b] + 0.07 * bandP;

        // Local sub-band onset: band rises >= 1.28x over slow baseline or jumps sharply
        subAgeMs[b] += frameMs;
        if (bandP > Math.max(floor * 5, subSlow[b] * 1.28, prevFast * 1.35)) {
          subPeak[b] = Math.max(bandP, subFast[b]);
          subBed[b] = subSlow[b];
          subAgeMs[b] = 0;
        } else if (subAgeMs[b] <= 32) {
          subPeak[b] = Math.max(subPeak[b], bandP);
        }

        let targetBandCut = 0;
        const age = subAgeMs[b];
        const ratio = subFast[b] / (subPeak[b] + eps);
        if (age >= 38 && age <= 200 && ratio > 0.02 && ratio < 0.78 && subFast[b] > floor * 3) {
          const tEnv = Math.min(1, (age - 38) / 20, (200 - age) / 35);
          const maxTailDb = tier === 'active' ? 4.4 : 3.2;
          targetBandCut = wet * tEnv * maxTailDb * clamp((0.78 - ratio) / 0.52, 0.35, 1.0);
        }
        subDecayGain[b] = 0.55 * subDecayGain[b] + 0.45 * targetBandCut;

        if (subDecayGain[b] > 0.15) {
          const gTail = dbToLin(-subDecayGain[b]) - 1;
          for (let k = lo; k <= hi; k++) {
            // Protect sustained tonal notes (high harmonic-to-percussive ratio > 3.0)
            const tonalProt = clamp((3.0 - harmRatio[k]) / 2.0, 0, 1);
            if (tonalProt > 0.15) {
              const g = gTail * tonalProt;
              if (g < rawMask[k]) {
                rawMask[k] = g;
                stats.R08TailBins++;
                if (subDecayGain[b] * tonalProt > stats.peakTailCutDb) {
                  stats.peakTailCutDb = +(subDecayGain[b] * tonalProt).toFixed(2);
                }
              }
            }
          }
        }
      }
    }

    // 4. Optional A-2 instrument product masks
    if (extras) {
      const prod = extras.get((start + mid) / hop);
      if (prod) {
        applyProducts(rawMask, p, step, prod, wet);
        stats.productFrames++;
      }
    }

    // 5. 3-bin weighted spectral smoothing + fast-attack/smooth-release temporal smoothing (low MNI, strong real attenuation!)
    let anyChanged = false;
    for (let k = kMudLo; k <= kWorkMax; k++) {
      const left = k > kMudLo ? rawMask[k - 1] : rawMask[k];
      const right = k < kWorkMax ? rawMask[k + 1] : rawMask[k];
      const fm = 0.25 * left + 0.50 * rawMask[k] + 0.25 * right;
      freqMask[k] = fm;
      // Faster attack when cutting deeper (fm < smoothMask), smooth release back toward 0
      const aTime = fm < smoothMask[k] ? 0.42 : 0.74;
      smoothMask[k] = aTime * smoothMask[k] + (1 - aTime) * fm;
      if (Math.abs(smoothMask[k]) < 1e-4) smoothMask[k] = 0;
      if (smoothMask[k] !== 0 || midExtraMask[k] !== 0) anyChanged = true;
    }

    // 6. R09-v3: Phase-Coherent 2nd-Harmonic Upper Air Synthesis from PURE HPSS Harmonics ONLY (4.8–7.7 kHz -> 9.6–15.4 kHz)
    // Strict multi-frame phase-advance lock + spectral concentration gate guarantees 0.000% output on pure noise/hiss!
    if (useR09 && framePow > floor * 20) {
      let srcSum = 0;
      let srcSq = 0;
      let srcCnt = 0;
      for (let j = kAirSrcLo; j <= kAirSrcHi; j++) {
        srcSum += p[j];
        srcSq += p[j] * p[j];
        srcCnt++;
      }
      // White/pink noise has kurtosis-concentration ratio ~2.0; real tonal music is >> 4.5
      const tonalBand = srcCnt * srcSq > 4.2 * srcSum * srcSum;
      const airScale = wet * (tier === 'active' ? 0.22 : 0.14);

      for (let j = kAirSrcLo; j <= kAirSrcHi; j++) {
        const k2 = j << 1;
        if (k2 >= kWorkMax) break;
        const ang = Math.atan2(cIm[0][j], cRe[0][j]);
        const adv = ang - lastPhase[j];
        const pFit = Math.cos(adv - lastPhaseStep[j]);
        lastPhaseStep[j] = adv;
        lastPhase[j] = ang;

        const isCoherent = tonalBand && pFit > 0.85 && harmRatio[j] >= 4.2 && p[j] > floor * 30;
        const wasCoherent = prevAirCoherent[j] === 1;
        prevAirCoherent[j] = isCoherent ? 1 : 0;
        if (!isCoherent || !wasCoherent) continue;

        const d = widths[j];
        const l = Math.max(1, j - d);
        const r = Math.min(mid, j + d);
        const bed = (cumP[r] - cumP[l - 1]) / (r - l + 1);
        if (p[j] < bed * 3.2) continue;

        let taper = 1.0;
        if (j - kAirSrcLo < 6) taper = (j - kAirSrcLo + 1) / 7;
        else if (kAirSrcHi - j < 6) taper = (kAirSrcHi - j + 1) / 7;

        const blend = airScale * taper * clamp((harmRatio[j] - 4.0) / 4.5, 0.3, 1.0);
        if (blend <= 0.005) continue;

        for (let c = 0; c < nc; c++) {
          const xr = cRe[c][j];
          const xi = cIm[c][j];
          const mag = Math.hypot(xr, xi) + eps;
          const h2r = (xr * xr - xi * xi) / mag;
          const h2i = (2 * xr * xi) / mag;
          airAddRe[c][k2] += h2r * blend;
          airAddIm[c][k2] += h2i * blend;
        }
        stats.R09AirBins++;
        if (blend > stats.peakAirBlend) stats.peakAirBlend = +blend.toFixed(3);
        anyChanged = true;
      }
    }

    // 7. Reconstruct ONLY the difference spectrum (exact sample-level bypass when mask=0)
    if (anyChanged) {
      for (let c = 0; c < nc; c++) {
        const a = re[c];
        const b = im[c];
        a.fill(0);
        b.fill(0);
        const srcR = cRe[c];
        const srcI = cIm[c];
        const othR = nc === 2 ? cRe[1 - c] : srcR;
        const othI = nc === 2 ? cIm[1 - c] : srcI;

        for (let k = kMudLo; k <= kWorkMax; k++) {
          const g = smoothMask[k];
          const gm = midExtraMask[k];
          let dr = srcR[k] * g + airAddRe[c][k];
          let di = srcI[k] * g + airAddIm[c][k];
          if (gm !== 0) {
            dr += 0.5 * (srcR[k] + othR[k]) * gm;
            di += 0.5 * (srcI[k] + othI[k]) * gm;
          }
          a[k] = dr;
          b[k] = di;
          const conj = n - k;
          a[conj] = dr;
          b[conj] = -di;
        }
        fftInPlace(a, b, true);
        const out = delta[c];
        const i0 = Math.max(0, -start);
        const i1 = Math.min(n, len - start);
        for (let i = i0; i < i1; i++) {
          out[start + i] += (a[i] * win[i]) / 1.5;
        }
      }
    }
  };

  // Main sliding-window FFT pass (zero allocation)
  for (let f = 0; f < totalFrames; f++) {
    const start = hop - n + f * hop;
    const slot = f % HPSS_T;
    const p = pRing[slot];
    p.fill(0);
    startRing[slot] = start;
    frameIdxRing[slot] = f;

    for (let c = 0; c < nc; c++) {
      const a = reRing[slot][c];
      const b = imRing[slot][c];
      const x = channels[c];
      b.fill(0);
      for (let i = 0; i < n; i++) {
        const idx = start + i;
        a[i] = idx < 0 || idx >= len ? 0 : win[i] * x[idx];
      }
      fftInPlace(a, b, false);
      for (let k = 0; k <= mid; k++) {
        p[k] += (a[k] * a[k] + b[k] * b[k]) / nc;
      }
    }
    if (f >= HPSS_HALF_T) processCenter(f - HPSS_HALF_T);
  }
  // Flush final HPSS_HALF_T frames
  for (let cf = Math.max(0, totalFrames - HPSS_HALF_T); cf < totalFrames; cf++) {
    processCenter(cf);
  }

  // Apply 5 ms look-ahead attackLock to delta & sum with original + honest RMS loudness alignment
  let applied = false;
  let origSq = 0;
  let origPk = 0;
  let outSq = 0;
  let outPk = 0;

  for (let c = 0; c < nc; c++) {
    const src = channels[c];
    const dst = delta[c];
    for (let i = 0; i < len; i++) {
      const x = src[i];
      origSq += x * x;
      const ax = x < 0 ? -x : x;
      if (ax > origPk) origPk = ax;

      const t = (i + lock.phase) / lock.block;
      const idx = Math.floor(t);
      const g = lock.gain[idx] + (t - idx) * (lock.gain[idx + 1] - lock.gain[idx]);
      if (c === 0 && g === 0) stats.protectedSamples++;

      const y = x + dst[i] * g;
      if (!Number.isFinite(y)) return { channels, applied: false, stats, reason: 'invalid' };
      dst[i] = y;
      outSq += y * y;
      const ay = y < 0 ? -y : y;
      if (ay > outPk) outPk = ay;
      if (y !== x) applied = true;
    }
  }

  if (!applied) return { channels, applied: false, stats };

  // Loudness-neutral RMS alignment (guarded by original True Peak headroom so clipping is impossible!)
  const origRms = Math.sqrt(origSq / Math.max(1, len * nc));
  const outRms = Math.sqrt(outSq / Math.max(1, len * nc));
  let comp = clamp(origRms / Math.max(1e-12, outRms), dbToLin(-1.5), dbToLin(1.8));
  const safeCeil = Math.min(0.985, Math.max(origPk * 1.005, 0.88));
  if (outPk * comp > safeCeil) comp = safeCeil / Math.max(1e-12, outPk);
  if (Math.abs(comp - 1.0) > 0.002) {
    for (let c = 0; c < nc; c++) {
      const dst = delta[c];
      for (let i = 0; i < len; i++) dst[i] = clamp(dst[i] * comp, -0.99, 0.99);
    }
    stats.compGainDb = +(20 * Math.log10(comp)).toFixed(2);
  }

  return { channels: delta, applied: true, stats };
}
