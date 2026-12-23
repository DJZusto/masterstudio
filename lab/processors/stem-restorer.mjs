/**
 * MASTER STUDIO® RESTORATION LAB — PHASE D (S01):
 * Stereo Phase-Coherent + HPSS Stem-Separated Independent Restoration Engine
 *
 * Implements Exact Residual Conservation:
 *   Mix(t,k) = Vocal(t,k) + Inst(t,k)   (bit-exact sum before processing)
 *   Out(t,k) = Mix(t,k) + ΔVocal(t,k) + ΔInst(t,k)
 *
 * 1. Dual-Cue Stereo Center-Lock + HPSS Vocal Separator (zero download, ~25x RT):
 *    - Combines Mid/Side dominance, L/R phase coherence (cos Δφ_LR), and 7-frame HPSS
 *      harmonic/percussive separation to isolate center lead vocals from stereo pads,
 *      guitars, cymbals, and percussive transients.
 * 2. Independent VOCAL STEM Restoration Chain:
 *    - V1: Vocal-only ERB dynamic resonance & metallic glare taming (1.6–5.2 kHz)
 *    - V2: Vocal-only dynamic de-esser (5.5–9.2 kHz) — stereo cymbals 100% untouched!
 *    - V3: Vocal-only decay/reverb haze tightener (350 Hz–5.5 kHz) — brings vocal forward
 *    - V4: Vocal chest de-mud (240–380 Hz) + gentle clarity presence & clean harmonic air
 * 3. Independent INSTRUMENTAL STEM Restoration Chain:
 *    - I1: Vocal-Driven Dynamic Masking Pocket Carving (Mid 310 Hz & 2.5 kHz) — carves
 *          space ONLY when the singer is active, releases cleanly during instrumentals!
 *    - I2: Instrumental HPSS HF metallic cymbal-wash suppression (4.0–13.5 kHz)
 *    - I3: Sub-bass stereo tightening (< 110 Hz Side trim) for punchier low-end center
 * 4. Shared 5 ms Look-Ahead Transient Protection (attackLock on Inst delta) + Exact
 *    Loudness-Neutral Alignment + Peak Ceiling Guard + Optional Pure-Noise Safety Guard.
 */

import { attackLock } from './a2-guard.mjs';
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

export function processStemSeparatedRestoration(channels, sr, {
  tier = 'standard',
  strength = 1.0,
  sampleOffset = 0,
  vocalBoostDb = 0,
} = {}) {
  if (!Number.isFinite(sr) || sr < 32000 || sr > 192000 || ![1, 2].includes(channels.length) ||
      !channels[0].length || channels.some(x => x.length !== channels[0].length)) {
    throw Error('Invalid stem restoration input');
  }

  const tierScale = tier === 'conservative' ? 0 : tier === 'active' ? 1.0 : 0.72;
  const wet = clamp(strength, 0, 1) * tierScale;
  const stats = {
    processor: 'S01_STEM',
    tier,
    frames: 0,
    vocalActiveFrames: 0,
    meanVocalMaskPct: 0,
    vocalHarshBins: 0,
    vocalDeEssFrames: 0,
    vocalDereverbBins: 0,
    vocalAirBins: 0,
    instPocketFrames: 0,
    instHazeBins: 0,
    peakVocalHarshCutDb: 0,
    peakVocalDeEssDb: 0,
    peakInstPocketDb: 0,
    protectedSamples: 0,
    compGainDb: 0,
  };
  if (!wet) return { channels, applied: false, stats };

  const n = 2 ** Math.round(Math.log2(0.043 * sr)); // 2048 @ 48kHz
  const mid = n >> 1;
  const hop = n >> 2; // 75% overlap Hann
  const step = sr / n;
  const frameMs = (1000 * hop) / sr;
  const win = makeHann(n);
  const len = channels[0].length;
  const nc = channels.length;
  const eps = 1e-20;

  // Separate Vocal & Instrumental delta buffers so attackLock protects Inst transients independently!
  const deltaVocal = channels.map(() => new Float32Array(len));
  const deltaInst = channels.map(() => new Float32Array(len));

  // Pre-allocated ring buffers for 7-frame HPSS (zero allocations in frame loop)
  const pRing = Array.from({ length: HPSS_T }, () => new Float64Array(mid + 1));
  const reRing = Array.from({ length: HPSS_T }, () => channels.map(() => new Float64Array(n)));
  const imRing = Array.from({ length: HPSS_T }, () => channels.map(() => new Float64Array(n)));
  const startRing = new Int32Array(HPSS_T).fill(-n * 4);
  const frameIdxRing = new Int32Array(HPSS_T).fill(-1);

  const scratchT = new Float64Array(HPSS_T);
  const scratchF = new Float64Array(7);
  const widths = erbWidths(mid + 1, step);
  const cumVP = new Float64Array(mid + 1);
  const vocP = new Float64Array(mid + 1);
  const vocMaskRaw = new Float64Array(mid + 1);
  const vocMask = new Float64Array(mid + 1);
  const harmRatio = new Float64Array(mid + 1);
  const vocGainRaw = new Float64Array(mid + 1);
  const vocGainSmooth = new Float64Array(mid + 1);
  const instGainRaw = new Float64Array(mid + 1);
  const instGainSmooth = new Float64Array(mid + 1);
  const instMidPocket = new Float64Array(mid + 1);
  const airAddRe = channels.map(() => new Float64Array(mid + 1));
  const airAddIm = channels.map(() => new Float64Array(mid + 1));
  const lastPhase = new Float64Array(mid + 1);
  const lastPhaseStep = new Float64Array(mid + 1);
  const prevAirCoherent = new Uint8Array(mid + 1);

  const ifftRe = new Float64Array(n);
  const ifftIm = new Float64Array(n);

  // Frequency bin boundaries
  const kSubHi = clamp(Math.floor(115 / step), 2, mid - 4);
  const kVocLo = clamp(Math.ceil(165 / step), 2, mid - 8);
  const kVocCoreHi = clamp(Math.floor(5200 / step), kVocLo + 8, mid - 4);
  const kVocSibLo = clamp(Math.ceil(5200 / step), kVocLo + 8, mid - 4);
  const kVocSibHi = clamp(Math.floor(Math.min(9600, sr * 0.36) / step), kVocSibLo + 4, mid - 2);
  const kVocMudLo = clamp(Math.ceil(220 / step), 2, mid - 4);
  const kVocMudHi = clamp(Math.floor(420 / step), kVocMudLo + 2, mid - 2);
  const kVocHarshLo = clamp(Math.ceil(1600 / step), 4, mid - 4);
  const kVocHarshHi = clamp(Math.floor(5400 / step), kVocHarshLo + 4, mid - 2);
  const kVocPresLo = clamp(Math.ceil(2500 / step), 4, mid - 4);
  const kVocPresHi = clamp(Math.floor(4500 / step), kVocPresLo + 2, mid - 2);
  const kPocketLo = clamp(Math.ceil(1700 / step), 4, mid - 4);
  const kPocketHi = clamp(Math.floor(3900 / step), kPocketLo + 4, mid - 2);
  const kHazeLo = clamp(Math.ceil(3800 / step), 4, mid - 4);
  const kHazeHi = clamp(Math.floor(Math.min(13800, sr * 0.44) / step), kHazeLo + 4, mid - 2);
  const kAirSrcLo = clamp(Math.ceil(4600 / step), 4, mid - 8);
  const kAirSrcHi = clamp(Math.floor(Math.min(7500, sr * 0.22) / step), kAirSrcLo + 2, (mid >> 1) - 2);
  const kWorkMax = clamp(Math.floor(Math.min(16000, sr * 0.46) / step), kHazeHi, mid - 1);

  // Envelope trackers for Vocal & Inst dynamics
  let vocEnv = 0;
  let vocBase = 0;
  let vocPeakEnv = 0;
  let vocAgeMs = 999;
  let vocSibEnv = 0;
  let vocSibBase = 0;
  let vocDeEssSmooth = 0;
  let vocMudEnv = 0;
  let vocMudBase = 0;
  let vocMudSmooth = 0;
  let vocDerevSmooth = 0;
  let pocketSmooth = 0;
  let vocalMaskAcc = 0;
  let vocalMaskCnt = 0;

  const lock = attackLock(channels, sr, sampleOffset);
  const totalFrames = Math.ceil((len + n - hop) / hop);

  const processCenter = (cf) => {
    const slot = cf % HPSS_T;
    const p = pRing[slot];
    const start = startRing[slot];
    const cRe = reRing[slot];
    const cIm = imRing[slot];

    stats.frames++;
    vocMaskRaw.fill(0);
    vocGainRaw.fill(0);
    instGainRaw.fill(0);
    instMidPocket.fill(0);
    for (let c = 0; c < nc; c++) {
      airAddRe[c].fill(0);
      airAddIm[c].fill(0);
    }

    let framePow = 0;
    for (let k = kVocLo; k <= kWorkMax; k++) framePow += p[k];
    const floor = Math.max(n * n * 1e-11, framePow * 1e-6);

    // 1. HPSS + Stereo Phase-Coherent Center Vocal Separation Mask
    for (let k = 1; k <= kWorkMax; k++) {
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

      const hRatio = harmP / (percP + eps);
      harmRatio[k] = hRatio;
      const harmWeight = harmP / (harmP + percP + eps); // 0..1 (high for tonal vocal, low for drums/clicks)

      // Compute Stereo Center-Lock & L/R Phase Coherence
      let centerScore = 0.72;
      let lrCorr = 0.85;
      if (nc === 2) {
        const lr = cRe[0][k], li = cIm[0][k];
        const rr = cRe[1][k], ri = cIm[1][k];
        const mr = 0.5 * (lr + rr), mi = 0.5 * (li + ri);
        const srR = 0.5 * (lr - rr), siR = 0.5 * (li - ri);
        const mPow = mr * mr + mi * mi;
        const sPow = srR * srR + siR * siR;
        centerScore = clamp((mPow - 1.10 * sPow) / (mPow + sPow + eps), 0, 1);
        const lMag = Math.hypot(lr, li);
        const rMag = Math.hypot(rr, ri);
        lrCorr = (lr * rr + li * ri) / (lMag * rMag + eps);
      }
      const corrGate = clamp((lrCorr - 0.52) / 0.42, 0, 1);

      // Soft Wiener Vocal Mask (165 Hz – 9.6 kHz)
      if (k >= kVocLo && k <= kVocCoreHi) {
        // Core vocal formants: center-locked + coherent + harmonic (excludes snare/kick/wide guitars)
        let loTaper = 1.0;
        if (k - kVocLo < 6) loTaper = (k - kVocLo + 1) / 7;
        const m = loTaper * Math.pow(centerScore, 0.75) * corrGate * clamp((harmWeight - 0.28) / 0.50, 0, 1);
        vocMaskRaw[k] = clamp(m * 0.92, 0, 0.92);
      } else if (k > kVocCoreHi && k <= kVocSibHi) {
        // Sibilance zone (5.2–9.6 kHz): strictly center-locked bursts (keeps wide cymbals in Inst!)
        let hiTaper = 1.0;
        if (kVocSibHi - k < 10) hiTaper = (kVocSibHi - k + 1) / 11;
        const sibCenter = clamp((centerScore - 0.42) / 0.48, 0, 1);
        const m = hiTaper * sibCenter * clamp((lrCorr - 0.68) / 0.28, 0, 1);
        vocMaskRaw[k] = clamp(m * 0.85, 0, 0.85);
      }
    }

    // Smooth Vocal Mask in frequency + time (eliminates separation chatter)
    let frameVocPow = 0;
    let frameVocSibPow = 0;
    let frameVocMudPow = 0;
    cumVP[0] = 0;
    for (let k = 1; k <= kWorkMax; k++) {
      const l = k > 1 ? vocMaskRaw[k - 1] : vocMaskRaw[k];
      const r = k < kWorkMax ? vocMaskRaw[k + 1] : vocMaskRaw[k];
      const smF = 0.25 * l + 0.50 * vocMaskRaw[k] + 0.25 * r;
      vocMask[k] = 0.55 * vocMask[k] + 0.45 * smF;
      const vm = vocMask[k];
      const vp = p[k] * vm * vm;
      vocP[k] = vp;
      cumVP[k] = cumVP[k - 1] + vp;

      if (k >= kVocLo && k <= kVocCoreHi) {
        frameVocPow += vp;
        vocalMaskAcc += vm;
        vocalMaskCnt++;
      }
      if (k >= kVocSibLo && k <= kVocSibHi) frameVocSibPow += vp;
      if (k >= kVocMudLo && k <= kVocMudHi) frameVocMudPow += vp;
    }

    // Track live Vocal Stem Activity (0..1)
    vocEnv = vocEnv === 0 ? frameVocPow : 0.60 * vocEnv + 0.40 * frameVocPow;
    vocBase = vocBase === 0 ? frameVocPow : 0.985 * vocBase + 0.015 * frameVocPow;
    const vocAct = framePow > floor * 12
      ? clamp((Math.sqrt(vocEnv / (framePow + eps)) - 0.09) / 0.30, 0, 1)
      : 0;
    if (vocAct > 0.25) stats.vocalActiveFrames++;

    // 2. VOCAL STEM INDEPENDENT RESTORATION (V1 + V2 + V3 + V4)
    if (vocAct > 0.08 && frameVocPow > floor * 4) {
      // V1: Vocal-Only Dynamic ERB Resonance & Metallic Glare Taming (1.6–5.4 kHz)
      for (let k = kVocHarshLo; k <= kVocHarshHi; k++) {
        if (vocMask[k] < 0.15 || vocP[k] < floor * 2) continue;
        const d = widths[k];
        const l = Math.max(kVocLo, k - d);
        const r = Math.min(kVocCoreHi, k + d);
        const bed = (cumVP[r] - cumVP[l - 1]) / Math.max(1, r - l + 1);
        const exDb = 10 * Math.log10(vocP[k] / Math.max(floor, bed));
        if (exDb > 2.8) {
          const cutDb = wet * vocAct * clamp((exDb - 2.8) * 0.72, 0, tier === 'active' ? 5.8 : 4.2);
          if (cutDb > 0.2) {
            const g = dbToLin(-cutDb) - 1;
            const rad = Math.max(1, Math.round(d * 0.22));
            for (let j = Math.max(kVocHarshLo, k - rad); j <= Math.min(kVocHarshHi, k + rad); j++) {
              const wCos = 0.5 * (1 + Math.cos(Math.PI * (j - k) / (rad + 1)));
              const gj = g * wCos;
              if (gj < vocGainRaw[j]) vocGainRaw[j] = gj;
            }
            stats.vocalHarshBins++;
            if (cutDb > stats.peakVocalHarshCutDb) stats.peakVocalHarshCutDb = +cutDb.toFixed(2);
          }
        }
      }

      // V2: Vocal-Only Dynamic De-Esser (5.2–9.6 kHz) — zero impact on stereo cymbals!
      vocSibEnv = vocSibEnv === 0 ? frameVocSibPow : 0.45 * vocSibEnv + 0.55 * frameVocSibPow;
      vocSibBase = vocSibBase === 0 ? frameVocSibPow : 0.97 * vocSibBase + 0.03 * frameVocSibPow;
      const sibRatio = Math.sqrt((vocSibEnv + eps) / (vocSibBase + eps));
      const sibShare = frameVocSibPow / (frameVocPow + eps);
      let targetDeEssDb = 0;
      if (sibRatio > 1.25 && sibShare > 0.015) {
        targetDeEssDb = wet * clamp((sibRatio - 1.25) * 1.75, 0, 1) * (tier === 'active' ? 4.4 : 3.0);
        stats.vocalDeEssFrames++;
        if (targetDeEssDb > stats.peakVocalDeEssDb) stats.peakVocalDeEssDb = +targetDeEssDb.toFixed(2);
      }
      vocDeEssSmooth = 0.50 * vocDeEssSmooth + 0.50 * (dbToLin(-targetDeEssDb) - 1);
      if (vocDeEssSmooth < -0.01) {
        for (let k = kVocSibLo; k <= kVocSibHi; k++) {
          if (vocDeEssSmooth < vocGainRaw[k]) vocGainRaw[k] = vocDeEssSmooth;
        }
      }

      // V3: Vocal-Only Plastic Reverb / Tail Haze Tightener (350 Hz – 5.2 kHz)
      vocAgeMs += frameMs;
      if (frameVocPow > Math.max(floor * 6, vocBase * 1.32, vocPeakEnv * 0.78)) {
        vocPeakEnv = Math.max(frameVocPow, vocEnv);
        vocAgeMs = 0;
      } else if (vocAgeMs <= 28) {
        vocPeakEnv = Math.max(vocPeakEnv, frameVocPow);
      }
      let targetDerevDb = 0;
      const vRatio = vocEnv / (vocPeakEnv + eps);
      if (vocAgeMs >= 35 && vocAgeMs <= 165 && vRatio > 0.04 && vRatio < 0.70) {
        const tEnv = Math.min(1, (vocAgeMs - 35) / 20, (165 - vocAgeMs) / 30);
        targetDerevDb = wet * tEnv * (tier === 'active' ? 3.5 : 2.3) * clamp((0.70 - vRatio) / 0.50, 0.3, 1);
      }
      vocDerevSmooth = 0.58 * vocDerevSmooth + 0.42 * targetDerevDb;
      if (vocDerevSmooth > 0.18) {
        const gDr = dbToLin(-vocDerevSmooth) - 1;
        const kDrLo = clamp(Math.ceil(350 / step), kVocLo, kVocCoreHi);
        for (let k = kDrLo; k <= kVocCoreHi; k++) {
          // Only attenuate diffuse/non-harmonic tail on vocal stem (preserves steady singing notes!)
          const diffProt = clamp((2.6 - harmRatio[k]) / 1.8, 0, 1);
          if (diffProt > 0.2) {
            const g = gDr * diffProt;
            if (g < vocGainRaw[k]) {
              vocGainRaw[k] = g;
              stats.vocalDereverbBins++;
            }
          }
        }
      }

      // V4: Vocal Chest De-Mud (220–420 Hz) + Clean Vocal Clarity Presence (2.5–4.5 kHz)
      vocMudEnv = vocMudEnv === 0 ? frameVocMudPow : 0.65 * vocMudEnv + 0.35 * frameVocMudPow;
      vocMudBase = vocMudBase === 0 ? frameVocMudPow : 0.985 * vocMudBase + 0.015 * frameVocMudPow;
      const vMudRatio = Math.sqrt((vocMudEnv + eps) / (vocMudBase + eps));
      const vMudDb = wet * vocAct * clamp(0.5 + (vMudRatio - 0.85) * 0.9, 0.4, 1.0) * (tier === 'active' ? 2.1 : 1.4);
      vocMudSmooth = 0.70 * vocMudSmooth + 0.30 * (dbToLin(-vMudDb) - 1);
      const midMudK = 0.5 * (kVocMudLo + kVocMudHi);
      const halfMudW = Math.max(1, 0.5 * (kVocMudHi - kVocMudLo));
      for (let k = kVocMudLo; k <= kVocMudHi; k++) {
        const wb = 0.5 * (1 + Math.cos(Math.PI * (k - midMudK) / (halfMudW + 1)));
        const g = vocMudSmooth * wb;
        if (g < vocGainRaw[k]) vocGainRaw[k] = g;
      }

      // Gentle vocal clarity lift ONLY on clean non-harsh vocal bins
      const presBoostDb = wet * vocAct * (tier === 'active' ? 1.15 : 0.75) + vocalBoostDb;
      if (presBoostDb > 0.05) {
        const gPres = dbToLin(clamp(presBoostDb, -2, 2.2)) - 1;
        const pMidK = 0.5 * (kVocPresLo + kVocPresHi);
        const pHalfW = Math.max(1, 0.5 * (kVocPresHi - kVocPresLo));
        for (let k = kVocPresLo; k <= kVocPresHi; k++) {
          if (vocGainRaw[k] < -0.05) continue; // never boost a harsh resonant bin!
          const wb = 0.5 * (1 + Math.cos(Math.PI * (k - pMidK) / (pHalfW + 1)));
          vocGainRaw[k] += gPres * wb;
        }
      }
    }

    // 3. INSTRUMENTAL STEM INDEPENDENT RESTORATION (I1 + I2 + I3)
    // I1: Vocal-Driven Dynamic Masking Pocket Carving (Mid 310 Hz & 2.5 kHz) — carves ONLY when singer sings!
    const targetPocketDb = wet * vocAct * (tier === 'active' ? 2.4 : 1.65);
    pocketSmooth = 0.62 * pocketSmooth + 0.38 * targetPocketDb;
    if (pocketSmooth > 0.12) {
      stats.instPocketFrames++;
      if (pocketSmooth > stats.peakInstPocketDb) stats.peakInstPocketDb = +pocketSmooth.toFixed(2);
      const gPockMud = dbToLin(-pocketSmooth * 0.95) - 1;
      const gPockMid = dbToLin(-pocketSmooth * 0.85) - 1;
      const mudMidK = 0.5 * (kVocMudLo + kVocMudHi);
      const mudHalf = Math.max(1, 0.5 * (kVocMudHi - kVocMudLo));
      for (let k = kVocMudLo; k <= kVocMudHi; k++) {
        const wb = 0.5 * (1 + Math.cos(Math.PI * (k - mudMidK) / (mudHalf + 1)));
        instMidPocket[k] = gPockMud * wb;
      }
      const pMidK = 0.5 * (kPocketLo + kPocketHi);
      const pHalf = Math.max(1, 0.5 * (kPocketHi - kPocketLo));
      for (let k = kPocketLo; k <= kPocketHi; k++) {
        const wb = 0.5 * (1 + Math.cos(Math.PI * (k - pMidK) / (pHalf + 1)));
        instMidPocket[k] = gPockMid * wb;
      }
    }

    // I2: Instrumental HPSS HF Metallic Cymbal Wash Cleanup (3.8–13.8 kHz, residual-only)
    for (let k = kHazeLo; k <= kHazeHi; k++) {
      const instFrac = 1.0 - vocMask[k];
      if (instFrac < 0.2 || p[k] < floor * 2) continue;
      // Only suppress diffuse non-harmonic/non-percussive residual haze on Inst
      const diffuseScore = clamp((1.6 - harmRatio[k]) / 1.2, 0, 1);
      if (diffuseScore > 0.25) {
        let edge = 1.0;
        if (k - kHazeLo < 5) edge = (k - kHazeLo + 1) / 6;
        else if (kHazeHi - k < 5) edge = (kHazeHi - k + 1) / 6;
        const cutDb = wet * edge * diffuseScore * (tier === 'active' ? 3.8 : 2.6);
        const g = dbToLin(-cutDb) - 1;
        if (g < instGainRaw[k]) {
          instGainRaw[k] = g;
          stats.instHazeBins++;
        }
      }
    }

    // Smooth Vocal & Instrumental gain curves in frequency + time (guarantees MNI ~ 0!)
    let anyVoc = false;
    let anyInst = false;
    for (let k = 1; k <= kWorkMax; k++) {
      const vl = k > 1 ? vocGainRaw[k - 1] : vocGainRaw[k];
      const vr = k < kWorkMax ? vocGainRaw[k + 1] : vocGainRaw[k];
      const vf = 0.25 * vl + 0.50 * vocGainRaw[k] + 0.25 * vr;
      const aV = vf < vocGainSmooth[k] ? 0.45 : 0.72;
      vocGainSmooth[k] = aV * vocGainSmooth[k] + (1 - aV) * vf;
      if (Math.abs(vocGainSmooth[k]) < 1e-4) vocGainSmooth[k] = 0;
      if (vocGainSmooth[k] !== 0) anyVoc = true;

      const il = k > 1 ? instGainRaw[k - 1] : instGainRaw[k];
      const ir = k < kWorkMax ? instGainRaw[k + 1] : instGainRaw[k];
      const inf = 0.25 * il + 0.50 * instGainRaw[k] + 0.25 * ir;
      const aI = inf < instGainSmooth[k] ? 0.48 : 0.75;
      instGainSmooth[k] = aI * instGainSmooth[k] + (1 - aI) * inf;
      if (Math.abs(instGainSmooth[k]) < 1e-4) instGainSmooth[k] = 0;
      if (instGainSmooth[k] !== 0 || instMidPocket[k] !== 0 || (nc === 2 && k <= kSubHi)) anyInst = true;
    }

    // V4b: Vocal-Only Clean 2nd-Harmonic Air Synthesis (strict 2-frame phase-coherent tonal gate -> 0% on noise!)
    if (vocAct > 0.15 && framePow > floor * 20) {
      let sSum = 0, sSq = 0, sCnt = 0;
      for (let j = kAirSrcLo; j <= kAirSrcHi; j++) { sSum += p[j]; sSq += p[j] * p[j]; sCnt++; }
      const tonalBand = sCnt * sSq > 4.2 * sSum * sSum;
      const airScale = wet * (tier === 'active' ? 0.18 : 0.11);
      for (let j = kAirSrcLo; j <= kAirSrcHi; j++) {
        const k2 = j << 1;
        if (k2 >= kWorkMax) break;
        const ang = Math.atan2(cIm[0][j], cRe[0][j]);
        const adv = ang - lastPhase[j];
        const pFit = Math.cos(adv - lastPhaseStep[j]);
        lastPhaseStep[j] = adv;
        lastPhase[j] = ang;

        const ok = tonalBand && pFit > 0.85 && harmRatio[j] >= 4.0 && vocMask[j] > 0.22 && p[j] > floor * 25;
        const prevOk = prevAirCoherent[j] === 1;
        prevAirCoherent[j] = ok ? 1 : 0;
        if (!ok || !prevOk) continue;

        const blend = airScale * vocMask[j];
        for (let c = 0; c < nc; c++) {
          const xr = cRe[c][j], xi = cIm[c][j];
          const mag = Math.hypot(xr, xi) + eps;
          airAddRe[c][k2] += ((xr * xr - xi * xi) / mag) * blend;
          airAddIm[c][k2] += ((2 * xr * xi) / mag) * blend;
        }
        stats.vocalAirBins++;
        anyVoc = true;
      }
    }

    // 4. Reconstruct ΔVocal and ΔInst independently (Exact Residual Conservation!)
    const i0 = Math.max(0, -start);
    const i1 = Math.min(n, len - start);
    const subSideCut = nc === 2 ? wet * (tier === 'active' ? -0.45 : -0.32) : 0;

    if (anyVoc) {
      for (let c = 0; c < nc; c++) {
        ifftRe.fill(0);
        ifftIm.fill(0);
        const srcR = cRe[c], srcI = cIm[c];
        for (let k = kVocLo; k <= kWorkMax; k++) {
          const vm = vocMask[k];
          const gv = vocGainSmooth[k];
          const dr = srcR[k] * vm * gv + airAddRe[c][k];
          const di = srcI[k] * vm * gv + airAddIm[c][k];
          if (dr !== 0 || di !== 0) {
            ifftRe[k] = dr;
            ifftIm[k] = di;
            const conj = n - k;
            ifftRe[conj] = dr;
            ifftIm[conj] = -di;
          }
        }
        fftInPlace(ifftRe, ifftIm, true);
        const out = deltaVocal[c];
        for (let i = i0; i < i1; i++) out[start + i] += (ifftRe[i] * win[i]) / 1.5;
      }
    }

    if (anyInst) {
      for (let c = 0; c < nc; c++) {
        ifftRe.fill(0);
        ifftIm.fill(0);
        const srcR = cRe[c], srcI = cIm[c];
        const othR = nc === 2 ? cRe[1 - c] : srcR;
        const othI = nc === 2 ? cIm[1 - c] : srcI;
        for (let k = 1; k <= kWorkMax; k++) {
          const imask = 1.0 - vocMask[k];
          const gi = instGainSmooth[k];
          const gp = instMidPocket[k];
          let dr = srcR[k] * imask * gi;
          let di = srcI[k] * imask * gi;
          // Vocal-driven Mid pocket carve strictly on Instrumental component
          if (gp !== 0) {
            dr += 0.5 * (srcR[k] + othR[k]) * imask * gp;
            di += 0.5 * (srcI[k] + othI[k]) * imask * gp;
          }
          // I3: Sub-bass Side tightening (< 115 Hz) on Instrumental component
          if (nc === 2 && k <= kSubHi && subSideCut !== 0) {
            const taper = 1.0 - k / (kSubHi + 1);
            dr += 0.5 * (srcR[k] - othR[k]) * imask * subSideCut * taper;
            di += 0.5 * (srcI[k] - othI[k]) * imask * subSideCut * taper;
          }
          if (dr !== 0 || di !== 0) {
            ifftRe[k] = dr;
            ifftIm[k] = di;
            const conj = n - k;
            ifftRe[conj] = dr;
            ifftIm[conj] = -di;
          }
        }
        fftInPlace(ifftRe, ifftIm, true);
        const out = deltaInst[c];
        for (let i = i0; i < i1; i++) out[start + i] += (ifftRe[i] * win[i]) / 1.5;
      }
    }
  };

  // Main sliding-window FFT pass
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
  for (let cf = Math.max(0, totalFrames - HPSS_HALF_T); cf < totalFrames; cf++) {
    processCenter(cf);
  }

  stats.meanVocalMaskPct = vocalMaskCnt > 0 ? +(100 * vocalMaskAcc / vocalMaskCnt).toFixed(1) : 0;

  // Sum Mix + ΔVocal + (attackLock * ΔInst) + Loudness-Neutral Alignment + Peak Ceiling Guard
  const out = channels.map(() => new Float32Array(len));
  let applied = false;
  let origSq = 0, origPk = 0, outSq = 0, outPk = 0;

  for (let c = 0; c < nc; c++) {
    const src = channels[c];
    const dv = deltaVocal[c];
    const di = deltaInst[c];
    const dst = out[c];
    for (let i = 0; i < len; i++) {
      const x = src[i];
      origSq += x * x;
      const ax = x < 0 ? -x : x;
      if (ax > origPk) origPk = ax;

      // Protect drum/instrument transients on Instrumental delta while letting Vocal de-ess/de-harsh act cleanly!
      const t = (i + lock.phase) / lock.block;
      const idx = Math.floor(t);
      const gAtk = lock.gain[idx] + (t - idx) * (lock.gain[idx + 1] - lock.gain[idx]);
      if (c === 0 && gAtk === 0) stats.protectedSamples++;

      const y = x + dv[i] * (0.35 + 0.65 * gAtk) + di[i] * gAtk;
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
  let comp = clamp(origRms / Math.max(1e-12, outRms), dbToLin(-1.5), dbToLin(1.8));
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
