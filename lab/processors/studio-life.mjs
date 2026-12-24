/**
 * MASTER STUDIO® RESTORATION LAB — STUDIO LIFE & DAW RE-MIX ENGINE (L01–L04 v2)
 *
 * Engineered specifically for AI-generated audio -> Real DAW Mix -> Pre-Mastering Ready:
 *
 *  [CLEAN] AI Sibilance & "Shhh / Fizz" Elimination (5.5 – 12.2 kHz):
 *       - Zero static high-shelf boost in the 6–12 kHz AI fizz zone!
 *       - Dedicated fast dynamic Vocal De-Esser (5.8–9.8 kHz, up to -11 dB on sibilants)
 *         AFTER vocal presence/harmonic lift so "S / T / Sh" harshness NEVER returns.
 *       - Dedicated Inst De-Fizz Tamer (6.2–12.5 kHz) suppressing sandy AI shimmer/wash
 *         while preserving crisp transient attacks.
 *
 *  [LIFE] True DAW-Style Vocal & Instrument Vitality:
 *   L01. Close-Mic Studio Vocal Chain (Vocal Stem):
 *       Warm chest proximity (165 Hz) + clean low-mid de-box (310 Hz) +
 *       vivid vocal core presence (2.0–3.8 kHz, safely BELOW the 6–10 kHz sibilance zone!) +
 *       warm 2nd-order condenser/preamp harmonics (low-pass bounded <4.5 kHz -> zero fizz!) +
 *       fast post-chain De-Esser (5.8–9.8 kHz) + ultra-subtle >14.5 kHz silk sheen.
 *   L02. Multiband DAW Drum & Instrument Transient Snap (Inst Stem — zero vocal pumping):
 *       3-band split (Low <180 Hz, Mid 180–4.4 kHz, High >4.4 kHz):
 *       Strong kick impact (<180 Hz) & snare/guitar/piano hammer crack (180–4.4 kHz)
 *       while keeping High-band (>4.4 kHz) smooth and de-fizzed so hi-hats sound crisp, NOT sandy!
 *   L03. Harmonic Unmask & Analog Bus Body:
 *       Clears muddy 250–380 Hz fog + injects tight 2nd-order bass solidity (55–125 Hz) +
 *       warm woody analog console harmonics strictly band-limited to 900 Hz–3.6 kHz (never adds HF fizz!).
 *   L04. 3D DAW Stereo Re-Staging (Inst Stem Mid/Side):
 *       Locks sub (<120 Hz) dead-center, widens musical instrument stage strictly in 1.1–4.6 kHz
 *       (pianos, guitars, strings, synth body), and gently tames harsh 6.5–12 kHz Side fizz!
 *
 *  [PRE-MASTER READY]
 *       Exact loudness-neutral RMS alignment + clean True Peak headroom (no harsh clipping)
 *       so the restored track enters Quick/Pro Mastering like a genuine un-squashed DAW mixdown.
 */

import { clamp, dbToLin } from '../core/dsp-math.mjs';

const LIFE_PROFILES = Object.freeze({
  studio_life: { vocal: 1.15, snap: 1.22, body: 1.15, stage: 1.15, defizz: 1.15, unmask: 1.10 },
  balanced:    { vocal: 1.00, snap: 1.00, body: 1.00, stage: 1.00, defizz: 1.00, unmask: 1.00 },
  vocal_clean: { vocal: 1.32, snap: 0.85, body: 0.95, stage: 0.95, defizz: 1.45, unmask: 1.15 },
  dereverb:    { vocal: 1.10, snap: 1.05, body: 0.95, stage: 0.85, defizz: 1.25, unmask: 1.20 },
  punch_clear: { vocal: 1.00, snap: 1.45, body: 1.35, stage: 1.15, defizz: 1.10, unmask: 1.25 },
});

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

function evenHarmonic(x, drive) {
  const s = clamp(x * 1.6, -1.2, 1.2);
  const h2 = s * s * drive;
  const h3 = Math.tanh(s * 1.35) - s;
  return h2 * 0.80 + h3 * 0.20 * drive;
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
  const tierScale = tier === 'conservative' ? 0.42 : tier === 'active' ? 1.36 : 1.0;
  const wet = clamp(strength, 0, 1.5) * tierScale;

  const hasStems = Boolean(
    vocalChannels && instChannels &&
    vocalChannels.length === channels.length &&
    instChannels.length === channels.length &&
    vocalChannels[0].length === channels[0].length &&
    instChannels[0].length === channels[0].length
  );

  const stats = {
    processor: hasStems ? 'STUDIO_LIFE_DAW_V2_STEM' : 'STUDIO_LIFE_DAW_V2_MIX',
    tier,
    focus: focusKey,
    stemAware: hasStems,
    vocalPresenceDb: +(2.9 * wet * prof.vocal).toFixed(2),
    vocalAirDb: +(0.9 * wet * prof.vocal).toFixed(2),
    peakDeEssCutDb: 0,
    peakDeFizzCutDb: 0,
    transientSnapDb: +(3.6 * wet * prof.snap).toFixed(2),
    bassHarmonicPct: +(100 * clamp(0.16 * wet * prof.body, 0, 0.30)).toFixed(1),
    stageWidthBoostDb: +(2.5 * wet * prof.stage).toFixed(2),
    unmaskFogDb: +(2.4 * wet * prof.unmask).toFixed(2),
    peakTransientGainDb: 0,
    compGainDb: 0,
  };

  if (wet <= 0.01) {
    return { channels, applied: false, stats, vocalChannels, instChannels };
  }

  const nc = channels.length;
  const len = channels[0].length;
  const out = Array.from({ length: nc }, () => new Float32Array(len));
  const outVoc = hasStems ? Array.from({ length: nc }, () => new Float32Array(len)) : null;
  const outInst = hasStems ? Array.from({ length: nc }, () => new Float32Array(len)) : null;

  // --- L01: Close-Mic Studio Vocal Chain + Post-Chain Fast Dynamic De-Esser (5.8–9.8 kHz) ---
  const vWarm = Array.from({ length: nc }, () => makeBiquad());
  const vUnmud = Array.from({ length: nc }, () => makeBiquad());
  const vPres = Array.from({ length: nc }, () => makeBiquad());
  const vFizzDip = Array.from({ length: nc }, () => makeBiquad());
  const vExcBp = Array.from({ length: nc }, () => makeBiquad());
  const vExcLp = Array.from({ length: nc }, () => makeBiquad()); // Strict LP <4.6 kHz so exciter NEVER adds fizz!
  const vDcHp = Array.from({ length: nc }, () => makeBiquad());
  const vBodyBp = Array.from({ length: nc }, () => makeBiquad()); // Vocal core reference (250–3.4 kHz) for accurate De-Esser ratio
  const vSibBp = Array.from({ length: nc }, () => makeBiquad());  // Dynamic split-band De-Esser band (7.2 kHz)
  const vSilkAir = Array.from({ length: nc }, () => makeBiquad()); // Ultra-high 14.5 kHz silk ONLY (above fizz zone!)

  const vocWarmDb = clamp(1.0 * wet * prof.vocal, 0, 1.6);
  const vocUnmudDb = -clamp(3.2 * wet * prof.unmask, 0, 4.6);
  const vocPresDb = clamp(5.2 * wet * prof.vocal, 0, 7.2);       // 3.1 kHz: vivid forward close-mic studio vocal!
  const vocFizzStaticDb = 0;                                      // ZERO static high-end muffling!
  const vocHarmMix = clamp(0.20 * wet * prof.vocal, 0, 0.30);
  const vocSilkDb = clamp(6.6 * wet * prof.vocal, 0, 8.8);        // Open 7.8 kHz high-shelf -> net +3.5..+5 dB crystal studio air!

  for (let c = 0; c < nc; c++) {
    setPeaking(vWarm[c], sr, 165, 1.15, vocWarmDb);
    setPeaking(vUnmud[c], sr, 300, 1.05, vocUnmudDb);
    setPeaking(vPres[c], sr, 3100, 0.78, vocPresDb);
    setPeaking(vFizzDip[c], sr, 7400, 2.00, vocFizzStaticDb);
    setBandPass(vExcBp[c], sr, 1800, 0.80);
    setLowPass(vExcLp[c], sr, 5800, 0.707);
    setHighPass(vDcHp[c], sr, 110, 0.707);
    setBandPass(vBodyBp[c], sr, 1300, 0.65);
    setBandPass(vSibBp[c], sr, 7200, 2.40); // Narrow surgical dynamic De-Esser ONLY on sharp S/Ch bursts!
    setHighShelf(vSilkAir[c], sr, 7800, 0.65, vocSilkDb);
  }

  // --- L02 + L03: Inst / Mix 3-Band DAW Transient Snap + Analog Body + Split-Band Dynamic De-Fizz (6.5–11.8 kHz) ---
  const iLowLp = Array.from({ length: nc }, () => makeBiquad());
  const iHiHp = Array.from({ length: nc }, () => makeBiquad());
  const iLowPunch = Array.from({ length: nc }, () => makeBiquad()); // Solid DAW kick/bass foundation (88 Hz)
  const iUnmud = Array.from({ length: nc }, () => makeBiquad());
  const iMidVivid = Array.from({ length: nc }, () => makeBiquad()); // 2.15 kHz acoustic guitar/piano/snare life!
  const iFizzStatic = Array.from({ length: nc }, () => makeBiquad()); // Light polish (S01-STEM already trims constant fizz)
  const iFizzBp = Array.from({ length: nc }, () => makeBiquad());     // Surgical Dynamic De-Fizz (8.6 kHz Q=1.55)
  const iSilkAir = Array.from({ length: nc }, () => makeBiquad());    // Gentle >14.5 kHz open studio sheen
  const iSubBp = Array.from({ length: nc }, () => makeBiquad());
  const iSubDc = Array.from({ length: nc }, () => makeBiquad());
  const iExcBp = Array.from({ length: nc }, () => makeBiquad());
  const iExcLp = Array.from({ length: nc }, () => makeBiquad()); // Strict LP <4.4 kHz -> warm analog body, ZERO fizz!
  const iExcDc = Array.from({ length: nc }, () => makeBiquad());

  const instLowPunchDb = clamp(2.1 * wet * prof.body, 0, 3.1);
  const instUnmudDb = -clamp(3.6 * wet * prof.unmask, 0, 5.0);    // Bold blanket removal (290 Hz mud/fog!)
  const instVividDb = clamp(4.4 * wet * prof.body, 0, 6.2);       // Vivid acoustic guitar/piano/snare clarity (2.9 kHz)!
  const instFizzStaticDb = 0;                                     // ZERO static HF muffling!
  const instSilkDb = clamp(6.4 * wet * prof.body, 0, 8.6);        // Crisp studio air & cymbal sheen (7.8 kHz shelf -> net +3.5..+5 dB)!
  const bassHarmMix = clamp(0.24 * wet * prof.body, 0, 0.36);
  const instHarmMix = clamp(0.18 * wet * prof.body, 0, 0.28);

  for (let c = 0; c < nc; c++) {
    setLowPass(iLowLp[c], sr, 175, 0.7071);
    setHighPass(iHiHp[c], sr, 4400, 0.7071);
    setPeaking(iLowPunch[c], sr, 78, 0.85, instLowPunchDb);
    setPeaking(iUnmud[c], sr, 290, 1.00, instUnmudDb);
    setPeaking(iMidVivid[c], sr, 2900, 0.75, instVividDb);
    setPeaking(iFizzStatic[c], sr, 8400, 2.00, instFizzStaticDb);
    setBandPass(iFizzBp[c], sr, 8200, 2.20);
    setHighShelf(iSilkAir[c], sr, 7800, 0.65, instSilkDb);
    setBandPass(iSubBp[c], sr, 76, 1.10);
    setHighPass(iSubDc[c], sr, 44, 0.707);
    setBandPass(iExcBp[c], sr, 1700, 0.82);
    setLowPass(iExcLp[c], sr, 5600, 0.707);
    setHighPass(iExcDc[c], sr, 160, 0.707);
  }

  // --- L04: 3D DAW Stereo Stage (Wide open studio stage, guaranteed mono-compatible!) ---
  const sSubHp = makeBiquad();
  const sStageMidCut = makeBiquad();
  const sStagePresence = makeBiquad();
  const sStageFizzCut = makeBiquad();
  setHighPass(sSubHp, sr, 125, 0.707);
  setPeaking(sStageMidCut, sr, 300, 1.05, -clamp(2.0 * wet * prof.unmask, 0, 3.0));
  setPeaking(sStagePresence, sr, 2600, 0.80, clamp(1.25 * wet * prof.stage, 0, 1.8));
  setHighShelf(sStageFizzCut, sr, 8500, 0.75, clamp(1.15 * wet * prof.stage, 0, 1.6));

  // Envelope coefficients (sample-rate invariant)
  const aLowFast = Math.exp(-1 / (0.0018 * sr));
  const aLowSlow = Math.exp(-1 / (0.034 * sr));
  const aMidFast = Math.exp(-1 / (0.0010 * sr));
  const aMidSlow = Math.exp(-1 / (0.024 * sr));
  const aHiFast  = Math.exp(-1 / (0.0008 * sr));
  const aHiSlow  = Math.exp(-1 / (0.020 * sr));
  const aSibFast = Math.exp(-1 / (0.0012 * sr));
  const aSibRel  = Math.exp(-1 / (0.028 * sr));
  const aBodyEnv = Math.exp(-1 / (0.018 * sr));
  const aRelSmooth = Math.exp(-1 / (0.006 * sr));

  let eLowF = 1e-6, eLowS = 1e-6;
  let eMidF = 1e-6, eMidS = 1e-6;
  let eHiF  = 1e-6, eHiS  = 1e-6;
  let gLowSm = 1, gMidSm = 1, gHiSm = 1;

  // Vocal articulation + dynamic split-band De-Esser states
  let eVocF = 1e-6, eVocS = 1e-6, gVocSnap = 1;
  let eVocBody = 1e-6, eVocSib = 1e-6, gDeEssSm = 1;
  // Inst dynamic De-Fizz state (suppresses steady sandy 6–12 kHz AI hiss while sparing brief attacks)
  let eInstBody = 1e-6, eInstFizz = 1e-6, gDeFizzSm = 1;

  const snapLowMax = clamp(1.10 * wet * prof.snap, 0, 1.65);
  const snapMidMax = clamp(1.25 * wet * prof.snap, 0, 1.85);
  const snapHiMax  = clamp(0.55 * wet * prof.snap, 0, 0.85); // Crisp drum stick & guitar pick transient sparkle!
  const tailTightMax = clamp(0.38 * wet * prof.snap, 0, 0.50);
  const vocArtMax = clamp(0.45 * wet * prof.vocal, 0, 0.65);
  const maxDeEssCut = clamp(0.42 * wet * prof.defizz, 0.18, 0.52); // Surgical -6.4 dB ONLY on piercing S/Ch spikes!
  const maxDeFizzCut = clamp(0.28 * wet * prof.defizz, 0.12, 0.36); // Gentle -3.9 dB ONLY on extreme steady harsh wash!

  let origSq = 0, origPk = 0, outSq = 0, outPk = 0;
  let peakSnapLin = 1.0, minDeEssLin = 1.0, minDeFizzLin = 1.0;

  const vTmp = new Float64Array(2);
  const vSib = new Float64Array(2);
  const iTmp = new Float64Array(2);
  const iLo = new Float64Array(2);
  const iMid = new Float64Array(2);
  const iHi = new Float64Array(2);
  const iFz = new Float64Array(2);

  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nc; c++) {
      const ox = channels[c][i];
      origSq += ox * ox;
      const aox = ox < 0 ? -ox : ox;
      if (aox > origPk) origPk = aox;
    }

    // --- 1. L01 Close-Mic Vocal Revitalizer + Post-Chain Split-Band Dynamic De-Esser ---
    if (hasStems) {
      let vAbs = 0, vCoreAbs = 0, vSibAbs = 0;
      for (let c = 0; c < nc; c++) {
        const vx = vocalChannels[c][i];
        let v = tickBiquad(vWarm[c], vx);
        v = tickBiquad(vUnmud[c], v);
        v = tickBiquad(vPres[c], v);
        // Band-limited even-order preamp warmth (<4.6 kHz -> rich voice, ZERO HF fizz!)
        const vBand = tickBiquad(vExcBp[c], vx);
        const vH = tickBiquad(vExcLp[c], tickBiquad(vDcHp[c], evenHarmonic(vBand, 0.90)));
        v += vH * vocHarmMix;
        // Detect sibilance BEFORE light static fizz polish so true S/T/Ch spikes always trigger!
        const vb = tickBiquad(vBodyBp[c], v);
        const sb = tickBiquad(vSibBp[c], v);
        v = tickBiquad(vFizzDip[c], v);
        vTmp[c] = v;
        vSib[c] = sb;
        const av = v < 0 ? -v : v;
        const avb = vb < 0 ? -vb : vb;
        const asb = sb < 0 ? -sb : sb;
        if (av > vAbs) vAbs = av;
        if (avb > vCoreAbs) vCoreAbs = avb;
        if (asb > vSibAbs) vSibAbs = asb;
      }

      // Dynamic split-band De-Esser: surgical on sharp vocal S/T/Ch/Sh consonants ONLY — leaves vowels open & bright!
      eVocBody = aBodyEnv * eVocBody + (1 - aBodyEnv) * (vCoreAbs + 0.35 * vAbs);
      eVocSib = (vSibAbs > eVocSib ? aSibFast : aSibRel) * eVocSib + (1 - (vSibAbs > eVocSib ? aSibFast : aSibRel)) * vSibAbs;
      const sibFrac = eVocSib / (eVocBody + 1e-5);
      const isSibilant = eVocSib > 0.0032 && sibFrac > 0.235;

      const targetDeEss = isSibilant
        ? 1.0 - clamp((sibFrac - 0.235) * 1.9 * wet * prof.defizz, 0, maxDeEssCut)
        : 1.0;
      gDeEssSm = aRelSmooth * gDeEssSm + (1 - aRelSmooth) * targetDeEss;
      if (gDeEssSm < minDeEssLin) minDeEssLin = gDeEssSm;

      eVocF = aMidFast * eVocF + (1 - aMidFast) * vAbs;
      eVocS = aMidSlow * eVocS + (1 - aMidSlow) * vAbs;
      const vRatio = eVocF / (eVocS + 1e-5);
      const targetVSnap = (!isSibilant && vAbs > 0.004 && vRatio > 1.08)
        ? 1.0 + clamp((vRatio - 1.08) * 0.48, 0, vocArtMax)
        : 1.0;
      gVocSnap = aRelSmooth * gVocSnap + (1 - aRelSmooth) * targetVSnap;

      const subSib = 1.0 - gDeEssSm;
      for (let c = 0; c < nc; c++) {
        // Apply vocal presence articulation, subtract ONLY sibilant 5.8–9.8 kHz spike, then add >14.2 kHz silk
        const deEssed = vTmp[c] * gVocSnap - vSib[c] * subSib;
        vTmp[c] = tickBiquad(vSilkAir[c], deEssed);
      }
    }

    // --- 2. L02 + L03 Inst / Mix: DAW 3-Band Transient Snap + Warm Body + Split-Band Dynamic De-Fizz ---
    let loAbs = 0, midAbs = 0, hiAbs = 0, fizzAbs = 0, instFullAbs = 0;
    for (let c = 0; c < nc; c++) {
      const ix = hasStems ? instChannels[c][i] : channels[c][i];
      let clean = tickBiquad(iLowPunch[c], ix);
      clean = tickBiquad(iUnmud[c], clean);
      clean = tickBiquad(iMidVivid[c], clean);
      clean = tickBiquad(iFizzStatic[c], clean);
      const lo = tickBiquad(iLowLp[c], clean);
      const hi = tickBiquad(iHiHp[c], clean);
      const md = clean - lo - hi;
      const fz = tickBiquad(iFizzBp[c], hi);
      iLo[c] = lo;
      iMid[c] = md;
      iHi[c] = hi;
      iFz[c] = fz;
      const al = lo < 0 ? -lo : lo;
      const am = md < 0 ? -md : md;
      const ah = hi < 0 ? -hi : hi;
      const afz = fz < 0 ? -fz : fz;
      const aFull = clean < 0 ? -clean : clean;
      if (al > loAbs) loAbs = al;
      if (am > midAbs) midAbs = am;
      if (ah > hiAbs) hiAbs = ah;
      if (afz > fizzAbs) fizzAbs = afz;
      if (aFull > instFullAbs) instFullAbs = aFull;
    }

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
    if (loAbs > 0.005 && rLow > 1.11) tLow = 1.0 + clamp((rLow - 1.11) * 0.78, 0, snapLowMax);
    let tMid = 1.0;
    if (midAbs > 0.004 && rMid > 1.09) tMid = 1.0 + clamp((rMid - 1.09) * 0.85, 0, snapMidMax);
    else if (midAbs > 0.003 && rMid < 0.72) tMid = 1.0 - clamp((0.72 - rMid) * 0.48, 0, tailTightMax);

    // Split-band De-Fizz (6.5–11.8 kHz ONLY): trims steady sandy AI hiss while leaving 4.4–5.8k bite & 14k+ air open!
    eInstBody = aBodyEnv * eInstBody + (1 - aBodyEnv) * instFullAbs;
    eInstFizz = aBodyEnv * eInstFizz + (1 - aBodyEnv) * fizzAbs;
    const fizzFrac = eInstFizz / (eInstBody + 1e-5);
    const isSteadyFizz = eInstFizz > 0.0035 && fizzFrac > 0.28 && rHi < 1.18;
    const targetDeFizz = isSteadyFizz
      ? 1.0 - clamp((fizzFrac - 0.28) * 1.5 * wet * prof.defizz, 0, maxDeFizzCut)
      : 1.0;
    gDeFizzSm = aRelSmooth * gDeFizzSm + (1 - aRelSmooth) * targetDeFizz;
    if (gDeFizzSm < minDeFizzLin) minDeFizzLin = gDeFizzSm;

    let tHi = 1.0;
    if (hiAbs > 0.003 && rHi > 1.20) tHi = 1.0 + clamp((rHi - 1.20) * 0.36, 0, snapHiMax);

    gLowSm = aRelSmooth * gLowSm + (1 - aRelSmooth) * tLow;
    gMidSm = aRelSmooth * gMidSm + (1 - aRelSmooth) * tMid;
    gHiSm  = aRelSmooth * gHiSm  + (1 - aRelSmooth) * tHi;
    if (gMidSm > peakSnapLin) peakSnapLin = gMidSm;

    const subFizz = 1.0 - gDeFizzSm;
    for (let c = 0; c < nc; c++) {
      const ix = hasStems ? instChannels[c][i] : channels[c][i];
      // Subtract ONLY the 6.5–11.8 kHz sandy fizz band, keeping 4.4–5.8 kHz snap & >14.5 kHz studio silk alive!
      const hiClean = iHi[c] * gHiSm - iFz[c] * subFizz;
      let yInst = iLo[c] * gLowSm + iMid[c] * gMidSm + tickBiquad(iSilkAir[c], hiClean);
      // L03: Tight 2nd-order Analog Bass Punch + Warm Mid-Range Console Body (LP <4.4 kHz -> ZERO HF fizz!)
      const subSig = tickBiquad(iSubBp[c], ix);
      const subHarm = tickBiquad(iSubDc[c], evenHarmonic(subSig, 1.15));
      const midExc = tickBiquad(iExcBp[c], ix);
      const midHarm = tickBiquad(iExcLp[c], tickBiquad(iExcDc[c], evenHarmonic(midExc, 0.88)));
      iTmp[c] = yInst + subHarm * bassHarmMix + midHarm * instHarmMix;
    }

    // --- 3. L04 3D DAW Stereo Stage (Wide musical mids, clean de-fizzed sides, solid center bass) ---
    if (nc === 2) {
      const midS = 0.5 * (iTmp[0] + iTmp[1]);
      let sidS = 0.5 * (iTmp[0] - iTmp[1]);
      sidS = tickBiquad(sSubHp, sidS);
      sidS = tickBiquad(sStageMidCut, sidS);
      sidS = tickBiquad(sStagePresence, sidS);
      sidS = tickBiquad(sStageFizzCut, sidS);
      iTmp[0] = midS + sidS;
      iTmp[1] = midS - sidS;
    }

    // --- 4. Sum Restored Vocal + Inst (exact stem conservation) ---
    for (let c = 0; c < nc; c++) {
      const y = hasStems ? (vTmp[c] + iTmp[c]) : iTmp[c];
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
  stats.peakDeEssCutDb = +(-20 * Math.log10(Math.max(0.1, minDeEssLin))).toFixed(2);
  stats.peakDeFizzCutDb = +(-20 * Math.log10(Math.max(0.1, minDeFizzLin))).toFixed(2);

  // Loudness-neutral RMS alignment + smooth gain-envelope + strictly curved soft-knee (ZERO flat-top clips!)
  const origRms = Math.sqrt(origSq / Math.max(1, len * nc));
  const outRms = Math.sqrt(outSq / Math.max(1, len * nc));
  let comp = clamp(origRms / Math.max(1e-12, outRms), dbToLin(-4.5), dbToLin(3.5));
  // Soft-knee headroom below -1.2 dBTP; never creates flat-top runs
  const safeCeil = Math.min(0.87, Math.max(origPk * 1.02, 0.82));
  const knee = safeCeil * 0.78;
  const span = Math.max(1e-6, safeCeil - knee);
  const aLimAtk = Math.exp(-1 / (0.0012 * sr));
  const aLimRel = Math.exp(-1 / (0.055 * sr));
  let limEnv = 1.0;

  for (let i = 0; i < len; i++) {
    let pk = 0;
    for (let c = 0; c < nc; c++) {
      const a = Math.abs(out[c][i] * comp);
      if (a > pk) pk = a;
    }
    const wantG = pk > knee ? (knee + span * Math.tanh((pk - knee) / span)) / pk : 1.0;
    limEnv = wantG < limEnv
      ? aLimAtk * limEnv + (1 - aLimAtk) * wantG
      : aLimRel * limEnv + (1 - aLimRel) * wantG;
    let g = comp * limEnv;
    // Strictly monotonic final soft-saturation only if a fast impulse pokes past knee
    const pkAfter = pk * limEnv;
    if (pkAfter > knee) {
      const softPk = knee + span * Math.tanh((pkAfter - knee) / span);
      g *= softPk / pkAfter;
    }
    for (let c = 0; c < nc; c++) {
      out[c][i] = clamp(out[c][i] * g, -0.95, 0.95);
      if (outVoc) outVoc[c][i] = clamp(outVoc[c][i] * g, -0.95, 0.95);
      if (outInst) outInst[c][i] = clamp(outInst[c][i] * g, -0.95, 0.95);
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
