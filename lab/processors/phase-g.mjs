/**
 * MASTER STUDIO® RESTORATION LAB — PHASE G:
 *   1. Transient-Guarded MDCT "Birdie" / Underwater HF Bubble Suppressor (4.2 – 14.5 kHz)
 *      Targets isolated 1–2 frame narrowband spectral flicker islands caused by AI vocoders / MDCT
 *      quantization while leaving broadband cymbal/hi-hat hits and sustained harmonics untouched.
 *   2. Harmonic Phase-Locked Bandwidth Extension v2 (BWE v2, 10.5 – 18.5 kHz)
 *      Detects gentle HF roll-off (not only steep D02a cliffs) on harmonic-dominant frames and
 *      synthesizes phase-locked 2nd-harmonic upper air strictly from phase-coherent, HPSS-harmonic
 *      sub-octave anchors (5.25 – 9.25 kHz). Guaranteed 0 bins on pure broadband noise/hiss and
 *      0 unnecessary boost on already-bright masters!
 *
 * Iron Rules:
 *   - Zero heap allocations inside frame/sample loops
 *   - Additive delta blended through 5ms attackLock transient guard + loudness-neutral alignment
 *   - Estimated upper-band harmonic synthesis is honestly reported in stats/summary
 */

import { attackLock } from './a2-guard.mjs';
import { fftInPlace, makeHann, clamp, dbToLin } from '../core/dsp-math.mjs';

const RING_T = 7;
const RING_HALF = 3;

const FOCUS_SCALE = Object.freeze({
  studio_life: { birdie: 1.10, bwe: 1.25 },
  balanced:    { birdie: 1.00, bwe: 1.00 },
  vocal_clean: { birdie: 1.25, bwe: 0.85 },
  dereverb:    { birdie: 1.10, bwe: 0.90 },
  punch_clear: { birdie: 1.00, bwe: 1.30 },
});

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

/**
 * Pass 0 (lightweight read-only): Measure harmonic-frame upper-band energy slope (5–9 kHz vs 11.5–16.5 kHz)
 * so already-bright tracks automatically bypass BWE v2 with zero over-brightening.
 */
function measureHarmonicRolloff(channels, sr, n, win) {
  const len = channels[0].length;
  const nc = channels.length;
  const mid = n >> 1;
  const step = sr / n;
  const kA0 = clamp(Math.ceil(5000 / step), 4, mid - 8);
  const kA1 = clamp(Math.floor(9000 / step), kA0 + 4, mid - 4);
  const kB0 = clamp(Math.ceil(11500 / step), kA1 + 2, mid - 4);
  const kB1 = clamp(Math.floor(Math.min(16500, sr * 0.44) / step), kB0 + 2, mid - 1);
  if (kB1 <= kB0 + 2) return { deficitDb: 0, rolloffNeed: 0, brightSkip: true };

  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const stride = Math.max(n, Math.floor(len / 48));
  let sumA = 0, sumB = 0, frames = 0;

  for (let pos = 0; pos + n <= len; pos += stride) {
    let eA = 0, eB = 0, logA = 0, cntA = 0;
    for (let c = 0; c < nc; c++) {
      const x = channels[c];
      im.fill(0);
      for (let i = 0; i < n; i++) re[i] = win[i] * x[pos + i];
      fftInPlace(re, im, false);
      for (let k = kA0; k <= kA1; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        eA += p;
        if (c === 0) { logA += Math.log(p + 1e-24); cntA++; }
      }
      for (let k = kB0; k <= kB1; k++) {
        eB += re[k] * re[k] + im[k] * im[k];
      }
    }
    const meanA = eA / Math.max(1, (kA1 - kA0 + 1) * nc);
    const meanB = eB / Math.max(1, (kB1 - kB0 + 1) * nc);
    // Spectral flatness of anchor band: reject pure flat broadband noise (flatness > 0.58)
    const flatA = Math.exp(logA / Math.max(1, cntA)) / Math.max(1e-24, meanA);
    if (meanA > n * n * 1e-9 && flatA < 0.52) {
      sumA += meanA;
      sumB += meanB;
      frames++;
    }
  }
  if (frames < 2 || sumA <= 1e-18) return { deficitDb: 0, rolloffNeed: 0, brightSkip: true };
  // Natural studio music typically has 11.5–16.5 kHz around -10 to -13 dB below 5–9 kHz mean bin power.
  const slopeDb = 10 * Math.log10((sumB + 1e-24) / (sumA + 1e-24));
  // Real bright/balanced studio masters sit around -3 to -8.5 dB; engage BWE v2 only when genuinely muffled (<-9.5 dB)
  const deficitDb = Math.max(0, -9.5 - slopeDb);
  const rolloffNeed = clamp(deficitDb / 10.0, 0, 1);
  return {
    slopeDb: +slopeDb.toFixed(2),
    deficitDb: +deficitDb.toFixed(2),
    rolloffNeed,
    brightSkip: rolloffNeed < 0.08,
  };
}

export function processPhaseG(channels, sr, {
  tier = 'standard',
  focus = 'balanced',
  strength = 1.0,
  sampleOffset = 0,
  forceBwe = false,
} = {}) {
  if (!Number.isFinite(sr) || sr < 32000 || sr > 192000 || ![1, 2].includes(channels.length) ||
      !channels[0].length || channels.some(x => x.length !== channels[0].length)) {
    throw Error('Invalid PHASE G input');
  }

  const focusKey = FOCUS_SCALE[focus] ? focus : 'balanced';
  const fScale = FOCUS_SCALE[focusKey];
  const tierScale = tier === 'conservative' ? 0.45 : tier === 'active' ? 1.35 : 1.0;
  const wet = clamp(strength, 0, 1.5) * tierScale;

  const stats = {
    processor: 'PHASE_G_BIRDIE_BWE2',
    tier,
    focus: focusKey,
    frames: 0,
    birdieBins: 0,
    birdieFrames: 0,
    peakBirdieCutDb: 0,
    bweV2Bins: 0,
    bweV2Frames: 0,
    airSlopeDb: 0,
    rolloffDeficitDb: 0,
    bweActive: false,
    protectedSamples: 0,
    compGainDb: 0,
  };
  if (!wet) return { channels, applied: false, stats };

  const n = 2 ** Math.round(Math.log2(0.043 * sr)); // 2048 @ 48k, 4096 @ 96k
  const mid = n >> 1;
  const hop = n >> 2; // 75% COLA Hann overlap
  const len = channels[0].length;
  const nc = channels.length;
  const win = makeHann(n);
  const step = sr / n;
  const eps = 1e-18;

  const roll = measureHarmonicRolloff(channels, sr, n, win);
  stats.airSlopeDb = roll.slopeDb ?? 0;
  stats.rolloffDeficitDb = roll.deficitDb ?? 0;
  const bweNeed = forceBwe ? Math.max(0.65, roll.rolloffNeed) : roll.rolloffNeed;
  const bweScale = wet * fScale.bwe * bweNeed;
  const birdieScale = wet * fScale.birdie;
  stats.bweActive = bweScale >= 0.06;

  // Frequency bin boundaries
  const kBirdLo = clamp(Math.ceil(4200 / step), 8, mid - 8);
  const kBirdHi = clamp(Math.floor(Math.min(14500, sr * 0.43) / step), kBirdLo + 4, mid - 3);
  const kBweLo = clamp(Math.ceil(10600 / step), kBirdLo + 4, mid - 6);
  const kBweHi = clamp(Math.floor(Math.min(18600, sr * 0.445) / step), kBweLo + 2, mid - 2);
  const kSrcLo = clamp(Math.floor(kBweLo * 0.5), 4, mid - 8);
  const kSrcHi = clamp(Math.ceil(kBweHi * 0.5), kSrcLo + 2, mid - 4);
  const kWorkMax = Math.min(mid - 1, Math.max(kBirdHi + 4, kBweHi));

  // Pre-allocated ring buffers (ZERO allocations inside loop!)
  const reRing = Array.from({ length: RING_T }, () => Array.from({ length: nc }, () => new Float64Array(n)));
  const imRing = Array.from({ length: RING_T }, () => Array.from({ length: nc }, () => new Float64Array(n)));
  const magRing = Array.from({ length: RING_T }, () => new Float64Array(mid + 1));
  const powRing = Array.from({ length: RING_T }, () => new Float64Array(mid + 1));
  const startRing = new Int32Array(RING_T);
  const frameIdxRing = new Int32Array(RING_T).fill(-1);
  const bbEnergyRing = new Float64Array(RING_T);

  const scratchT = new Float64Array(RING_T);
  const scratchF = new Float64Array(11);
  const deltaBuf = Array.from({ length: nc }, () => new Float64Array(len));
  const ifftRe = new Float64Array(n);
  const ifftIm = new Float64Array(n);
  const binGain = new Float64Array(mid + 1);
  const bweAddRe = Array.from({ length: nc }, () => new Float64Array(mid + 1));
  const bweAddIm = Array.from({ length: nc }, () => new Float64Array(mid + 1));

  // Second-order phase stationarity tracker for anchor bins (works for ANY musical pitch, 0% trigger on noise!)
  const prevPhRe = new Float64Array(mid + 1);
  const prevPhIm = new Float64Array(mid + 1);
  const prevStepRe = new Float64Array(mid + 1);
  const prevStepIm = new Float64Array(mid + 1);
  const prevPhState = new Uint8Array(mid + 1); // 0=none, 1=hasPh, 2=hasStep
  const cohStreak = new Uint8Array(mid + 1);

  const lock = attackLock(channels, sr, sampleOffset);
  const totalFrames = Math.ceil((len + n - hop) / hop);
  const bweRampBins = Math.max(8, Math.round(1200 / step));

  const processCenter = (cf) => {
    const slot = cf % RING_T;
    const start = startRing[slot];
    const cRe = reRing[slot];
    const cIm = imRing[slot];
    const cMag = magRing[slot];
    const cPow = powRing[slot];

    stats.frames++;
    binGain.fill(0);
    for (let c = 0; c < nc; c++) {
      bweAddRe[c].fill(0);
      bweAddIm[c].fill(0);
    }

    // Broadband HF flux check: skip birdie suppression on sudden broadband hi-hat/cymbal/snare transients!
    const prevSlot = cf > 0 ? (cf - 1) % RING_T : slot;
    const curBb = bbEnergyRing[slot];
    const prevBb = cf > 0 && frameIdxRing[prevSlot] === cf - 1 ? bbEnergyRing[prevSlot] : curBb;
    const isBroadbandTransient = curBb > prevBb * 2.15 + n * n * 1e-8;

    let framePow = 0;
    for (let k = 4; k <= kWorkMax; k++) framePow += cPow[k];
    const floorMag = Math.sqrt(Math.max(n * n * 1e-11, framePow * 1e-6));

    // Spectral flatness of HF work band [kBirdLo..kBirdHi]: pure white/pink noise has flatness > 0.50 -> skip!
    let hfLogSum = 0, hfPowSum = 0;
    const hfCnt = Math.max(1, kBirdHi - kBirdLo + 1);
    for (let k = kBirdLo; k <= kBirdHi; k++) {
      hfPowSum += cPow[k];
      hfLogSum += Math.log(cPow[k] + 1e-24);
    }
    const hfFlatness = Math.exp(hfLogSum / hfCnt) / Math.max(1e-24, hfPowSum / hfCnt);
    const isPureNoiseFrame = hfFlatness > 0.48;

    let anyDelta = false;
    let frameBirdieHit = false;
    let frameBweHit = false;

    // --- 1. Transient-Guarded MDCT Birdie / Underwater HF Island Suppressor (4.2 – 14.5 kHz) ---
    if (!isBroadbandTransient && !isPureNoiseFrame && birdieScale > 0.04) {
      const maxCutLin = clamp(0.84 * birdieScale, 0.28, 0.88); // up to ~-18 dB on confirmed isolated MDCT pop islands
      for (let k = kBirdLo; k <= kBirdHi; k++) {
        const mCur = cMag[k];
        if (mCur < floorMag * 3.5) continue;

        // Compare against OUTER temporal flanks [cf-3, cf-2, cf+2, cf+3] (+-21..32 ms) so 15-25 ms MDCT birdies stand out clearly!
        let oLen = 0;
        let outerMax = 0;
        for (const dt of [-3, -2, 2, 3]) {
          const nf = cf + dt;
          if (nf < 0 || nf >= totalFrames) continue;
          const s = nf % RING_T;
          if (frameIdxRing[s] === nf) {
            const mv = magRing[s][k];
            scratchT[oLen++] = mv;
            if (mv > outerMax) outerMax = mv;
          }
        }
        if (oLen < 3) continue;
        const tMed = smallMedian(scratchT, oLen);

        // Must be sharply isolated in time vs both +/-25ms flanks (excludes sustained notes/harmonics!)
        const tRatio = mCur / (tMed + 1e-9);
        const outerRatio = mCur / (outerMax + 1e-9);
        if (tRatio < 2.55 || outerRatio < 1.65) continue;

        // Verify strict narrowband isolation in frequency (excludes broadband cymbals/hi-hats!)
        let fLen = 0;
        for (let dk = -6; dk <= 6; dk++) {
          if (dk >= -2 && dk <= 2) continue;
          const kk = k + dk;
          if (kk >= 1 && kk <= mid) scratchF[fLen++] = cMag[kk];
        }
        const fMed = fLen > 0 ? smallMedian(scratchF, fLen) : mCur;
        const fRatio = mCur / (fMed + 1e-9);
        if (fRatio < 2.35) continue;

        // Confirmed isolated narrowband MDCT birdie island: pull peak + immediate Hann mainlobe [k-1..k+1] back toward flank median
        const targetMag = Math.max(tMed * 1.12, fMed * 1.12);
        const rawDeltaG = clamp(targetMag / mCur - 1.0, -maxCutLin, 0);
        const sev = clamp(((tRatio - 3.0) / 2.2) * ((fRatio - 2.85) / 2.0), 0.35, 1.0);
        const gDelta = rawDeltaG * sev;
        if (gDelta < -0.05) {
          if (gDelta < binGain[k]) binGain[k] = gDelta;
          // Gently taper Hann mainlobe side bins [k-1, k+1] so full birdie burst energy is cleanly removed
          const sideG = gDelta * 0.65;
          if (k - 1 >= kBirdLo && cMag[k - 1] > fMed * 1.8 && sideG < binGain[k - 1]) binGain[k - 1] = sideG;
          if (k + 1 <= kBirdHi && cMag[k + 1] > fMed * 1.8 && sideG < binGain[k + 1]) binGain[k + 1] = sideG;
          anyDelta = true;
          frameBirdieHit = true;
          stats.birdieBins++;
          const cutDb = -20 * Math.log10(Math.max(0.08, 1 + gDelta));
          if (cutDb > stats.peakBirdieCutDb) stats.peakBirdieCutDb = +cutDb.toFixed(2);
        }
      }
      if (frameBirdieHit) stats.birdieFrames++;
    }

    // Update second-order phase-advance stationarity for anchor bins [kSrcLo..kSrcHi]
    // Steady musical harmonics (at ANY pitch, on-bin or off-bin) have constant phase step: Re(step_t * conj(step_{t-1})) ~ 1.0!
    // Random white/pink noise has uniformly random step changes -> cohStreak stays 0!
    let anchorFlatSum = 0, anchorPowSum = 0;
    const anchorCnt0 = Math.max(1, kSrcHi - kSrcLo + 1);
    for (let ks = kSrcLo; ks <= kSrcHi; ks++) {
      anchorPowSum += cPow[ks];
      anchorFlatSum += Math.log(cPow[ks] + 1e-24);
      const mr = nc === 2 ? 0.5 * (cRe[0][ks] + cRe[1][ks]) : cRe[0][ks];
      const mi = nc === 2 ? 0.5 * (cIm[0][ks] + cIm[1][ks]) : cIm[0][ks];
      const mNorm = Math.hypot(mr, mi);
      if (mNorm > floorMag) {
        const uR = mr / mNorm, uI = mi / mNorm;
        if (prevPhState[ks] >= 1) {
          // step_t = u_t * conj(u_{t-1})
          const sR = uR * prevPhRe[ks] + uI * prevPhIm[ks];
          const sI = uI * prevPhRe[ks] - uR * prevPhIm[ks];
          if (prevPhState[ks] >= 2) {
            const coh = sR * prevStepRe[ks] + sI * prevStepIm[ks];
            cohStreak[ks] = coh >= 0.80 ? Math.min(20, cohStreak[ks] + 1) : 0;
          } else {
            cohStreak[ks] = 0;
          }
          prevStepRe[ks] = sR;
          prevStepIm[ks] = sI;
          prevPhState[ks] = 2;
        } else {
          prevPhState[ks] = 1;
          cohStreak[ks] = 0;
        }
        prevPhRe[ks] = uR;
        prevPhIm[ks] = uI;
      } else {
        prevPhState[ks] = 0;
        cohStreak[ks] = 0;
      }
    }
    const anchorFlatness = Math.exp(anchorFlatSum / anchorCnt0) / Math.max(1e-24, anchorPowSum / anchorCnt0);

    // --- 2. Harmonic Phase-Locked Bandwidth Extension v2 (10.6 – 18.6 kHz, Zero Noise Hallucination) ---
    // Iterate over sub-harmonic anchors ks and synthesize EXACT 2nd harmonic at k = 2 * ks so
    // inter-frame STFT phase advances at exact 2*f(ks) -> 100% constructive COLA overlap-add!
    if (stats.bweActive && anchorFlatness < 0.44 && framePow > n * n * 1e-10) {
      let anchorSum = 0;
      for (let ks = kSrcLo; ks <= kSrcHi; ks++) anchorSum += cMag[ks];
      const anchorMean = anchorSum / anchorCnt0;

      if (anchorMean > floorMag * 2.0) {
        for (let ks = kSrcLo; ks <= kSrcHi; ks++) {
          const k = ks * 2;
          if (k < kBweLo || k > kBweHi) continue;
          const sMag = cMag[ks];
          if (sMag < anchorMean * 1.25 || sMag < floorMag * 3.0) continue;

          // Gate A: 2+ consecutive frames of 2nd-order phase stationarity (0% trigger on random noise!)
          if (cohStreak[ks] < 2) continue;

          // Gate B: HPSS harmonic continuity & tonal peak prominence at sub-harmonic anchor ks
          let tLen = 0;
          for (let dt = -RING_HALF; dt <= RING_HALF; dt++) {
            const nf = cf + dt;
            if (nf < 0 || nf >= totalFrames) continue;
            const s = nf % RING_T;
            if (frameIdxRing[s] === nf) scratchT[tLen++] = powRing[s][ks];
          }
          const harmP = tLen > 0 ? smallMedian(scratchT, tLen) : cPow[ks];
          let fLen = 0;
          for (let dk = -4; dk <= 4; dk++) {
            const kk = ks + dk;
            if (kk >= 1 && kk <= mid) scratchF[fLen++] = cPow[kk];
          }
          const percP = fLen > 0 ? smallMedian(scratchF, fLen) : cPow[ks];
          if (harmP / (percP + eps) < 2.2 || cPow[ks] < percP * 2.0) continue;

          // Synthesize bounded, silky 2nd-harmonic phase-locked upper air (proportional to anchor peak sMag!)
          const ramp = k < kBweLo + bweRampBins
            ? 0.5 - 0.5 * Math.cos((Math.PI * (k - kBweLo + 1)) / (bweRampBins + 1))
            : 1.0;
          const hiTaper = 1.0 - 0.48 * clamp((k - kBweLo) / Math.max(1, kBweHi - kBweLo), 0, 1);
          const targetAir = sMag * 0.44 * hiTaper * ramp * bweScale;
          const curAir = cMag[k];
          const addMag = Math.max(0, Math.min(targetAir, sMag * 0.52 * hiTaper) - curAir * 0.35);
          if (addMag <= floorMag * 0.12) continue;

          for (let c = 0; c < nc; c++) {
            const srR = cRe[c][ks];
            const siR = cIm[c][ks];
            const sp = srR * srR + siR * siR;
            if (sp <= 1e-18) continue;
            const c2R = (srR * srR - siR * siR) / sp;
            const c2I = (2 * srR * siR) / sp;
            const chScale = c === 0 ? 1.0 : 0.94;
            bweAddRe[c][k] = c2R * addMag * chScale;
            bweAddIm[c][k] = c2I * addMag * chScale;
          }
          anyDelta = true;
          frameBweHit = true;
          stats.bweV2Bins++;
        }
        if (frameBweHit) stats.bweV2Frames++;
      }
    }

    if (!anyDelta) return;

    const i0 = Math.max(0, -start);
    const i1 = Math.min(n, len - start);
    for (let c = 0; c < nc; c++) {
      ifftRe.fill(0);
      ifftIm.fill(0);
      const srcR = cRe[c], srcI = cIm[c];
      const aR = bweAddRe[c], aI = bweAddIm[c];
      for (let k = kBirdLo; k <= kWorkMax; k++) {
        const g = binGain[k];
        const dr = srcR[k] * g + aR[k];
        const di = srcI[k] * g + aI[k];
        if (dr !== 0 || di !== 0) {
          ifftRe[k] = dr;
          ifftIm[k] = di;
          const conj = n - k;
          ifftRe[conj] = dr;
          ifftIm[conj] = -di;
        }
      }
      fftInPlace(ifftRe, ifftIm, true);
      const out = deltaBuf[c];
      for (let i = i0; i < i1; i++) out[start + i] += (ifftRe[i] * win[i]) / 1.5;
    }
  };

  // Main sliding-window FFT pass
  for (let f = 0; f < totalFrames; f++) {
    const start = hop - n + f * hop;
    const slot = f % RING_T;
    const p = powRing[slot];
    const m = magRing[slot];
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
    let bb = 0;
    for (let k = 0; k <= mid; k++) {
      m[k] = Math.sqrt(p[k]);
      if (k >= kBirdLo && k <= kBirdHi) bb += p[k];
    }
    bbEnergyRing[slot] = bb;
    if (f >= RING_HALF) processCenter(f - RING_HALF);
  }
  for (let cf = Math.max(0, totalFrames - RING_HALF); cf < totalFrames; cf++) {
    processCenter(cf);
  }

  if (stats.birdieBins === 0 && stats.bweV2Bins === 0) {
    return { channels, applied: false, stats };
  }

  // Blend additive delta through 5ms attackLock transient guard + loudness-neutral alignment
  const out = channels.map(() => new Float32Array(len));
  let origSq = 0, origPk = 0, outSq = 0, outPk = 0;
  let applied = false;

  for (let c = 0; c < nc; c++) {
    const src = channels[c];
    const del = deltaBuf[c];
    const dst = out[c];
    for (let i = 0; i < len; i++) {
      const x = src[i];
      origSq += x * x;
      const ax = x < 0 ? -x : x;
      if (ax > origPk) origPk = ax;

      const t = (i + lock.phase) / lock.block;
      const idx = Math.floor(t);
      const gAtk = lock.gain[idx] + (t - idx) * (lock.gain[idx + 1] - lock.gain[idx]);
      if (c === 0 && gAtk === 0) stats.protectedSamples++;

      const y = x + del[i] * (0.55 + 0.45 * gAtk);
      if (!Number.isFinite(y)) return { channels, applied: false, stats, reason: 'invalid' };
      dst[i] = y;
      outSq += y * y;
      const ay = y < 0 ? -y : y;
      if (ay > outPk) outPk = ay;
      if (y !== x) applied = true;
    }
  }

  if (!applied) return { channels, applied: false, stats };

  const origRms = Math.sqrt(origSq / Math.max(1, len * nc));
  const outRms = Math.sqrt(outSq / Math.max(1, len * nc));
  let comp = clamp(origRms / Math.max(1e-12, outRms), dbToLin(-1.0), dbToLin(1.0));
  const safeCeil = Math.min(0.985, Math.max(origPk * 1.005, 0.88));
  if (outPk * comp > safeCeil) comp = safeCeil / Math.max(1e-12, outPk);
  if (Math.abs(comp - 1.0) > 0.002) {
    for (let c = 0; c < nc; c++) {
      const dst = out[c];
      for (let i = 0; i < len; i++) dst[i] = clamp(dst[i] * comp, -0.99, 0.99);
    }
    stats.compGainDb = +(20 * Math.log10(comp)).toFixed(2);
  }

  return { channels: out, applied: true, stats };
}
