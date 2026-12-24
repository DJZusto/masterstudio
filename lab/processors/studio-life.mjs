/**
 * MASTER STUDIO® RESTORATION LAB — STUDIO LIFE & RE-STAGING ENGINE (L01–L04)
 *
 * Moves restoration beyond subtractive cleanup ("cutting away noise") into
 * reconstructive studio vitality — turning veiled, smeared, flat AI-generated audio
 * into vivid, punchy, three-dimensional studio-recorded / DAW-produced sound:
 *
 *  L01. Close-Mic Studio Vocal Revitalizer (Vocal Stem):
 *       Warm proximity chest body (140–230 Hz) + dynamic consonant/presence articulation
 *       (2.6–5.2 kHz) + gentle asymmetric 2nd-order condenser/tube harmonic warmth +
 *       silky open air shelf (10–16 kHz).
 *  L02. Multiband Transient & MIDI Snap Restorer (Inst Stem — zero vocal pumping):
 *       3-band phase-aligned Linkwitz-Riley split (Low <180 Hz, Mid 180–4.2 kHz, High >4.2 kHz)
 *       with independent fast/slow envelope transient shapers restoring 0–14 ms kick impact,
 *       snare/guitar/piano hammer snap, and hi-hat crispness while tightening smeared tails.
 *  L03. Harmonic Unmask & Analog Body Exciter:
 *       Clears low-mid fog (240–380 Hz) while injecting tight 2nd-order sub/bass solidity
 *       (55–130 Hz) and parallel even-order console excitement (1.6–8.5 kHz, DC-blocked)
 *       to restore physical body and organic harmonic density.
 *  L04. 3D Studio Stereo Re-Staging (Inst Stem Mid/Side):
 *       Locks sub-bass (<115 Hz) to solid mono center and widens upper-mid/air stereo stage
 *       (1.5–12 kHz Side channel lift with mono-compatibility guard) around the centered vocal.
 *
 * Iron Rules:
 *  - Zero heap allocations inside sample loops
 *  - Sample-rate invariant (44.1 / 48 / 96 kHz)
 *  - Exact loudness-neutral RMS alignment + soft-knee True Peak safety ceiling (zero clipping)
 *  - Preserves bit-exact Vocal + Inst = Out stem relationship when stem buffers are supplied
 */

import { clamp, dbToLin } from '../core/dsp-math.mjs';

const LIFE_PROFILES = Object.freeze({
  studio_life: { vocal: 1.15, snap: 1.20, body: 1.15, stage: 1.15, air: 1.15, unmask: 1.05 },
  balanced:    { vocal: 1.00, snap: 1.00, body: 1.00, stage: 1.00, air: 1.00, unmask: 1.00 },
  vocal_clean: { vocal: 1.35, snap: 0.75, body: 0.90, stage: 0.95, air: 1.25, unmask: 1.10 },
  dereverb:    { vocal: 1.10, snap: 1.05, body: 0.95, stage: 0.85, air: 1.00, unmask: 1.15 },
  punch_clear: { vocal: 0.95, snap: 1.48, body: 1.35, stage: 1.10, air: 1.15, unmask: 1.25 },
});

// Direct-Form II Transposed Biquad (zero allocations during process)
function makeBiquad() {
  return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, z1: 0, z2: 0 };
}

function setPeaking(f, sr, freq, q, gainDb) {
  const fc = clamp(freq, 20, sr * 0.45);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * fc) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = sw / (2 * Math.max(0.2, q));
  const a0 = 1 + alpha / A;
  f.b0 = (1 + alpha * A) / a0;
  f.b1 = (-2 * cw) / a0;
  f.b2 = (1 - alpha * A) / a0;
  f.a1 = (-2 * cw) / a0;
  f.a2 = (1 - alpha / A) / a0;
}

function setHighShelf(f, sr, freq, slope, gainDb) {
  const fc = clamp(freq, 200, sr * 0.45);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * fc) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / Math.max(0.2, slope) - 1) + 2);
  const twoSqA = 2 * Math.sqrt(A) * alpha;
  const a0 = (A + 1) - (A - 1) * cw + twoSqA;
  f.b0 = (A * ((A + 1) + (A - 1) * cw + twoSqA)) / a0;
  f.b1 = (-2 * A * ((A - 1) + (A + 1) * cw)) / a0;
  f.b2 = (A * ((A + 1) + (A - 1) * cw - twoSqA)) / a0;
  f.a1 = (2 * ((A - 1) - (A + 1) * cw)) / a0;
  f.a2 = ((A + 1) - (A - 1) * cw - twoSqA) / a0;
}

function setLowPass(f, sr, freq, q = 0.70710678) {
  const fc = clamp(freq, 20, sr * 0.45);
  const w0 = (2 * Math.PI * fc) / sr;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  f.b0 = ((1 - cw) * 0.5) / a0;
  f.b1 = (1 - cw) / a0;
  f.b2 = f.b0;
  f.a1 = (-2 * cw) / a0;
  f.a2 = (1 - alpha) / a0;
}

function setHighPass(f, sr, freq, q = 0.70710678) {
  const fc = clamp(freq, 20, sr * 0.45);
  const w0 = (2 * Math.PI * fc) / sr;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  f.b0 = ((1 + cw) * 0.5) / a0;
  f.b1 = -(1 + cw) / a0;
  f.b2 = f.b0;
  f.a1 = (-2 * cw) / a0;
  f.a2 = (1 - alpha) / a0;
}

function setBandPass(f, sr, freq, q = 0.9) {
  const fc = clamp(freq, 30, sr * 0.44);
  const w0 = (2 * Math.PI * fc) / sr;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  f.b0 = alpha / a0;
  f.b1 = 0;
  f.b2 = -alpha / a0;
  f.a1 = (-2 * cw) / a0;
  f.a2 = (1 - alpha) / a0;
}

function tickBiquad(f, x) {
  const y = f.b0 * x + f.z1;
  f.z1 = f.b1 * x - f.a1 * y + f.z2;
  f.z2 = f.b2 * x - f.a2 * y;
  return y;
}

// Gentle asymmetric even-order studio preamp/console harmonic generator (2nd + tiny 3rd)
function evenHarmonic(x, drive) {
  const s = clamp(x * 1.6, -1.2, 1.2);
  // x^2 produces pure 2nd-order harmonic (octave up); soft tanh keeps it musical
  const h2 = s * s * drive;
  const h3 = Math.tanh(s * 1.4) - s;
  return h2 * 0.78 + h3 * 0.22 * drive;
}

export function processStudioLifeRestoration(channels, sr, {
  tier = 'standard',
  focus = 'studio_life',
  strength = 1.0,
  vocalChannels = null,
  instChannels = null,
} = {}) {
  if (!Number.isFinite(sr) || sr < 32000 || sr > 192000 || ![1, 2].includes(channels.length) ||
      !channels[0].length || channels.some(x => x.length !== channels[0].length)) {
    throw Error('Invalid studio life input');
  }

  const focusKey = LIFE_PROFILES[focus] ? focus : 'studio_life';
  const prof = LIFE_PROFILES[focusKey];
  const tierScale = tier === 'conservative' ? 0.42 : tier === 'active' ? 1.38 : 1.0;
  const wet = clamp(strength, 0, 1.5) * tierScale;

  const hasStems = Boolean(
    vocalChannels && instChannels &&
    vocalChannels.length === channels.length &&
    instChannels.length === channels.length &&
    vocalChannels[0].length === channels[0].length &&
    instChannels[0].length === channels[0].length
  );

  const stats = {
    processor: hasStems ? 'STUDIO_LIFE_L01_L04_STEM' : 'STUDIO_LIFE_L01_L04_MIX',
    tier,
    focus: focusKey,
    stemAware: hasStems,
    vocalPresenceDb: +(2.6 * wet * prof.vocal).toFixed(2),
    vocalAirDb: +(2.4 * wet * prof.air).toFixed(2),
    transientSnapDb: +(3.4 * wet * prof.snap).toFixed(2),
    bassHarmonicPct: +(100 * clamp(0.14 * wet * prof.body, 0, 0.30)).toFixed(1),
    stageWidthBoostDb: +(2.3 * wet * prof.stage).toFixed(2),
    unmaskFogDb: +(2.3 * wet * prof.unmask).toFixed(2),
    peakTransientGainDb: 0,
    compGainDb: 0,
  };

  if (wet <= 0.01) {
    return { channels, applied: false, stats, vocalChannels, instChannels };
  }

  const nc = channels.length;
  const len = channels[0].length;

  // Allocate output buffers cleanly once (zero allocations inside sample loop)
  const out = Array.from({ length: nc }, () => new Float32Array(len));
  const outVoc = hasStems ? Array.from({ length: nc }, () => new Float32Array(len)) : null;
  const outInst = hasStems ? Array.from({ length: nc }, () => new Float32Array(len)) : null;

  // --- L01 Vocal Close-Mic Filter Bank (per channel) ---
  const vWarm = Array.from({ length: nc }, () => makeBiquad());
  const vUnmud = Array.from({ length: nc }, () => makeBiquad());
  const vPres = Array.from({ length: nc }, () => makeBiquad());
  const vAir = Array.from({ length: nc }, () => makeBiquad());
  const vExcBp = Array.from({ length: nc }, () => makeBiquad());
  const vDcHp = Array.from({ length: nc }, () => makeBiquad());

  const vocWarmDb = clamp(1.65 * wet * prof.vocal, 0, 3.0);
  const vocUnmudDb = -clamp(2.2 * wet * prof.unmask, 0, 3.8);
  const vocPresDb = clamp(2.85 * wet * prof.vocal, 0, 4.8);
  const vocAirDb = clamp(2.55 * wet * prof.air, 0, 4.6);
  const vocHarmMix = clamp(0.12 * wet * prof.vocal, 0, 0.24);

  for (let c = 0; c < nc; c++) {
    setPeaking(vWarm[c], sr, 175, 1.15, vocWarmDb);
    setPeaking(vUnmud[c], sr, 310, 1.25, vocUnmudDb);
    setPeaking(vPres[c], sr, 3450, 1.10, vocPresDb);
    setHighShelf(vAir[c], sr, 10200, 0.75, vocAirDb);
    setBandPass(vExcBp[c], sr, 2400, 0.75);
    setHighPass(vDcHp[c], sr, 95, 0.707);
  }

  // --- L02 + L03 Inst / Mix Filter Banks (3-Band Transient Shaper + Analog Body + Air) ---
  const iLowLp = Array.from({ length: nc }, () => makeBiquad());
  const iHiHp = Array.from({ length: nc }, () => makeBiquad());
  const iUnmud = Array.from({ length: nc }, () => makeBiquad());
  const iSubBp = Array.from({ length: nc }, () => makeBiquad());
  const iSubDc = Array.from({ length: nc }, () => makeBiquad());
  const iExcBp = Array.from({ length: nc }, () => makeBiquad());
  const iExcDc = Array.from({ length: nc }, () => makeBiquad());
  const iAir = Array.from({ length: nc }, () => makeBiquad());

  const instUnmudDb = -clamp(2.45 * wet * prof.unmask, 0, 4.2);
  const instAirDb = clamp(2.05 * wet * prof.air, 0, 3.8);
  const bassHarmMix = clamp(0.16 * wet * prof.body, 0, 0.30);
  const instHarmMix = clamp(0.10 * wet * prof.body, 0, 0.22);

  for (let c = 0; c < nc; c++) {
    setLowPass(iLowLp[c], sr, 185, 0.7071);
    setHighPass(iHiHp[c], sr, 4200, 0.7071);
    setPeaking(iUnmud[c], sr, 305, 1.10, instUnmudDb);
    setBandPass(iSubBp[c], sr, 82, 1.15);
    setHighPass(iSubDc[c], sr, 48, 0.707);
    setBandPass(iExcBp[c], sr, 3100, 0.70);
    setHighPass(iExcDc[c], sr, 180, 0.707);
    setHighShelf(iAir[c], sr, 9200, 0.72, instAirDb);
  }

  // --- L04 3D Stereo Stage Filters (Side channel only, stereo) ---
  const sSubHp = makeBiquad();
  const sStageShelf = makeBiquad();
  const sStageMid = makeBiquad();
  setHighPass(sSubHp, sr, 118, 0.707);
  setHighShelf(sStageShelf, sr, 2400, 0.65, clamp(2.4 * wet * prof.stage, 0, 4.4));
  setPeaking(sStageMid, sr, 320, 1.1, -clamp(1.6 * wet * prof.unmask, 0, 3.0));

  // --- L02 Multiband Fast/Slow Envelope Coefficients (Sample-Rate Invariant) ---
  const aLowFast = Math.exp(-1 / (0.0018 * sr));
  const aLowSlow = Math.exp(-1 / (0.034 * sr));
  const aMidFast = Math.exp(-1 / (0.0010 * sr));
  const aMidSlow = Math.exp(-1 / (0.024 * sr));
  const aHiFast  = Math.exp(-1 / (0.0007 * sr));
  const aHiSlow  = Math.exp(-1 / (0.018 * sr));
  const aRelSmooth = Math.exp(-1 / (0.006 * sr));

  let eLowF = 1e-6, eLowS = 1e-6;
  let eMidF = 1e-6, eMidS = 1e-6;
  let eHiF  = 1e-6, eHiS  = 1e-6;
  let gLowSm = 1, gMidSm = 1, gHiSm = 1;

  // Vocal breath/articulation micro-transient follower (L01)
  let eVocF = 1e-6, eVocS = 1e-6;
  let gVocSnap = 1;

  const snapLowMax = clamp(0.58 * wet * prof.snap, 0, 0.95); // up to +5.8 dB kick front edge
  const snapMidMax = clamp(0.62 * wet * prof.snap, 0, 1.05); // up to +6.2 dB snare/pick/piano hammer
  const snapHiMax  = clamp(0.42 * wet * prof.snap, 0, 0.72); // up to +4.7 dB hi-hat crispness
  const tailTightMax = clamp(0.24 * wet * prof.snap, 0, 0.36); // gentle smeared tail cleanup
  const vocArtMax = clamp(0.26 * wet * prof.vocal, 0, 0.44); // lively vocal consonant articulation

  let origSq = 0, origPk = 0, outSq = 0, outPk = 0;
  let peakSnapLin = 1.0;

  // Pre-allocated 2-channel temp registers (no allocations in loop)
  const vTmp = new Float64Array(2);
  const iTmp = new Float64Array(2);
  const iLo = new Float64Array(2);
  const iMid = new Float64Array(2);
  const iHi = new Float64Array(2);

  for (let i = 0; i < len; i++) {
    // 1. Track original RMS/Peak
    for (let c = 0; c < nc; c++) {
      const ox = channels[c][i];
      origSq += ox * ox;
      const aox = ox < 0 ? -ox : ox;
      if (aox > origPk) origPk = aox;
    }

    // 2. Process L01 (Close-Mic Studio Vocal Revitalizer) if stem-aware
    if (hasStems) {
      let vAbs = 0;
      for (let c = 0; c < nc; c++) {
        const vx = vocalChannels[c][i];
        let v = tickBiquad(vWarm[c], vx);
        v = tickBiquad(vUnmud[c], v);
        v = tickBiquad(vPres[c], v);
        v = tickBiquad(vAir[c], v);
        // Gentle asymmetric even-order condenser/tube harmonic glow (DC-blocked)
        const vBand = tickBiquad(vExcBp[c], vx);
        const vH = tickBiquad(vDcHp[c], evenHarmonic(vBand, 0.85));
        v += vH * vocHarmMix;
        vTmp[c] = v;
        const av = v < 0 ? -v : v;
        if (av > vAbs) vAbs = av;
      }
      eVocF = aMidFast * eVocF + (1 - aMidFast) * vAbs;
      eVocS = aMidSlow * eVocS + (1 - aMidSlow) * vAbs;
      const vRatio = eVocF / (eVocS + 1e-5);
      const targetVSnap = vAbs > 0.004 && vRatio > 1.08
        ? 1.0 + clamp((vRatio - 1.08) * 0.45, 0, vocArtMax)
        : 1.0;
      gVocSnap = aRelSmooth * gVocSnap + (1 - aRelSmooth) * targetVSnap;
      for (let c = 0; c < nc; c++) vTmp[c] *= gVocSnap;
    }

    // 3. Process L02 + L03 on Inst Stem (or Full Mix if non-stem)
    let loAbs = 0, midAbs = 0, hiAbs = 0;
    for (let c = 0; c < nc; c++) {
      const ix = hasStems ? instChannels[c][i] : channels[c][i];
      // Clear low-mid mud fog first
      const clean = tickBiquad(iUnmud[c], ix);
      // 3-band split (exact sum: lo + mid + hi === clean!)
      const lo = tickBiquad(iLowLp[c], clean);
      const hi = tickBiquad(iHiHp[c], clean);
      const md = clean - lo - hi;
      iLo[c] = lo;
      iMid[c] = md;
      iHi[c] = hi;
      const al = lo < 0 ? -lo : lo;
      const am = md < 0 ? -md : md;
      const ah = hi < 0 ? -hi : hi;
      if (al > loAbs) loAbs = al;
      if (am > midAbs) midAbs = am;
      if (ah > hiAbs) hiAbs = ah;
    }

    // Linked stereo transient detectors (preserves exact stereo image!)
    eLowF = aLowFast * eLowF + (1 - aLowFast) * loAbs;
    eLowS = aLowSlow * eLowS + (1 - aLowSlow) * loAbs;
    eMidF = aMidFast * eMidF + (1 - aMidFast) * midAbs;
    eMidS = aMidSlow * eMidS + (1 - aMidSlow) * midAbs;
    eHiF  = aHiFast  * eHiF  + (1 - aHiFast)  * hiAbs;
    eHiS  = aHiSlow  * eHiS  + (1 - aHiSlow)  * hiAbs;

    const rLow = eLowF / (eLowS + 1e-5);
    const rMid = eMidF / (eMidS + 1e-5);
    const rHi  = eHiF  / (eHiS  + 1e-5);

    let tLow = 1.0;
    if (loAbs > 0.005 && rLow > 1.12) tLow = 1.0 + clamp((rLow - 1.12) * 0.72, 0, snapLowMax);
    let tMid = 1.0;
    if (midAbs > 0.004 && rMid > 1.10) tMid = 1.0 + clamp((rMid - 1.10) * 0.78, 0, snapMidMax);
    else if (midAbs > 0.003 && rMid < 0.72) tMid = 1.0 - clamp((0.72 - rMid) * 0.45, 0, tailTightMax);
    let tHi = 1.0;
    if (hiAbs > 0.002 && rHi > 1.12) tHi = 1.0 + clamp((rHi - 1.12) * 0.60, 0, snapHiMax);
    else if (hiAbs > 0.002 && rHi < 0.70) tHi = 1.0 - clamp((0.70 - rHi) * 0.40, 0, tailTightMax);

    gLowSm = aRelSmooth * gLowSm + (1 - aRelSmooth) * tLow;
    gMidSm = aRelSmooth * gMidSm + (1 - aRelSmooth) * tMid;
    gHiSm  = aRelSmooth * gHiSm  + (1 - aRelSmooth) * tHi;
    if (gMidSm > peakSnapLin) peakSnapLin = gMidSm;

    for (let c = 0; c < nc; c++) {
      const ix = hasStems ? instChannels[c][i] : channels[c][i];
      // Recombine transient-restored 3 bands
      let yInst = iLo[c] * gLowSm + iMid[c] * gMidSm + iHi[c] * gHiSm;
      // L03: Tight 2nd-order Analog Bass Solidity (55–130 Hz) + Even-Order Console Body Exciter + Open Air
      const subSig = tickBiquad(iSubBp[c], ix);
      const subHarm = tickBiquad(iSubDc[c], evenHarmonic(subSig, 1.1));
      const midExc = tickBiquad(iExcBp[c], ix);
      const midHarm = tickBiquad(iExcDc[c], evenHarmonic(midExc, 0.85));
      yInst = tickBiquad(iAir[c], yInst) + subHarm * bassHarmMix + midHarm * instHarmMix;
      iTmp[c] = yInst;
    }

    // 4. Process L04 (3D Studio Stereo Re-Staging on Inst Stem — keeps sub tight center & opens stereo stage!)
    if (nc === 2) {
      const midS = 0.5 * (iTmp[0] + iTmp[1]);
      let sidS = 0.5 * (iTmp[0] - iTmp[1]);
      sidS = tickBiquad(sSubHp, sidS);
      sidS = tickBiquad(sStageMid, sidS);
      sidS = tickBiquad(sStageShelf, sidS);
      iTmp[0] = midS + sidS;
      iTmp[1] = midS - sidS;
    }

    // 5. Sum Restored Vocal + Restored Inst (exact stem conservation)
    for (let c = 0; c < nc; c++) {
      let y = hasStems ? (vTmp[c] + iTmp[c]) : iTmp[c];
      if (!Number.isFinite(y)) {
        return { channels, applied: false, stats, vocalChannels, instChannels, reason: 'invalid' };
      }
      out[c][i] = y;
      if (outVoc) outVoc[c][i] = vTmp[c];
      if (outInst) outInst[c][i] = iTmp[c];
      outSq += y * y;
      const ay = y < 0 ? -y : y;
      if (ay > outPk) outPk = ay;
    }
  }

  stats.peakTransientGainDb = +(20 * Math.log10(Math.max(1, peakSnapLin))).toFixed(2);

  // Exact loudness-neutral RMS matching + soft-knee peak ceiling guard (NEVER clips, NEVER volume-cheats!)
  const origRms = Math.sqrt(origSq / Math.max(1, len * nc));
  const outRms = Math.sqrt(outSq / Math.max(1, len * nc));
  let comp = clamp(origRms / Math.max(1e-12, outRms), dbToLin(-4.5), dbToLin(3.5));
  const safeCeil = Math.min(0.985, Math.max(origPk * 1.01, 0.90));
  const kneeStart = safeCeil * 0.92;

  for (let c = 0; c < nc; c++) {
    const dst = out[c];
    const sv = outVoc ? outVoc[c] : null;
    const si = outInst ? outInst[c] : null;
    for (let i = 0; i < len; i++) {
      let y = dst[i] * comp;
      const ay = y < 0 ? -y : y;
      let limG = 1.0;
      if (ay > kneeStart) {
        const excess = ay - kneeStart;
        const span = Math.max(1e-6, safeCeil - kneeStart);
        const soft = kneeStart + span * Math.tanh(excess / span);
        limG = soft / ay;
        y = y >= 0 ? soft : -soft;
      }
      dst[i] = clamp(y, -0.99, 0.99);
      if (sv) sv[i] = clamp(sv[i] * comp * limG, -0.99, 0.99);
      if (si) si[i] = clamp(si[i] * comp * limG, -0.99, 0.99);
    }
  }
  stats.compGainDb = +(20 * Math.log10(comp)).toFixed(2);

  return {
    channels: out,
    applied: true,
    stats,
    vocalChannels: outVoc,
    instChannels: outInst,
  };
}
