// RL-08B Automated Before/After Quality Audit & Target Improvement Verifier.
// Checks BOTH:
//  1. Preservation of untouched audio (bit-exact outside mask), loudness, dynamics, true peak,
//     31-band spectral balance, tonal peaks, transient punch, stereo correlation, and Musical Noise (MNI).
//  2. Genuine measurable improvement on the specific detected target defect inside the repaired window!
import {analyzeAudio} from '../analysis-engine.mjs';
import {evaluateQualityGate} from '../quality-gate.mjs';
import {computeMusicalNoiseIndex, fftInPlace, makeHann, median, Biquad, rbj} from '../dsp-math.mjs';
import {preservation} from './protect.mjs';
import {scanMetallicAm, scanMetallicComb} from './metallic.mjs';
import {scanReverbMetallicTail, scanReverbPreEcho} from './reverb.mjs';

function finiteSamples(samples) {
  for (let i = 0; i < samples.length; i++) if (!Number.isFinite(samples[i])) return false;
  return true;
}

export function makeSnapshot(channels, sampleRate) {
  const analysis = analyzeAudio({ channels, sampleRate });
  if (!analysis.ok) throw Error('Invalid audio snapshot');
  return { channels, sampleRate, analysis };
}

// Verify ZERO sample changes outside [maskRange[0], maskRange[1])
export function countOutsideChanges(beforeCh, afterCh, maskRange) {
  if (!maskRange) return 0;
  const [i0, i1] = maskRange;
  let changed = 0;
  for (let c = 0; c < beforeCh.length; c++) {
    const a = beforeCh[c], b = afterCh[c];
    for (let i = 0; i < i0; i++) if (!Object.is(a[i], b[i])) changed++;
    for (let i = i1; i < a.length; i++) if (!Object.is(a[i], b[i])) changed++;
  }
  return changed;
}

// Measure local high-band (6.5-16 kHz) RMS inside a time window for upper-harmonic harshness verification
function localBandDb(channels, sr, startSec, endSec, fLo, fHi) {
  const i0 = Math.max(0, Math.floor(startSec * sr));
  const i1 = Math.min(channels[0].length, Math.ceil(endSec * sr));
  const n = 2 ** Math.round(Math.log2(sr * 0.042));
  const hop = n >> 1;
  const df = sr / n;
  const k0 = Math.ceil(fLo / df), k1 = Math.min(n / 2 - 1, Math.floor(fHi / df));
  const win = makeHann(n);
  const re = new Float64Array(n), im = new Float64Array(n);
  const vals = [];
  const x = channels[0];
  for (let j = i0; j + n <= i1; j += hop) {
    im.fill(0);
    for (let i = 0; i < n; i++) re[i] = win[i] * x[j + i];
    fftInPlace(re, im, false);
    let p = 0;
    for (let k = k0; k <= k1; k++) p += re[k] * re[k] + im[k] * im[k];
    vals.push(10 * Math.log10(p / (n * n) + 1e-20));
  }
  return vals.length ? median(vals) : -120;
}

// Re-measure the specific target defect severity before vs after to verify REAL improvement
export function measureTargetImprovement(baseSnap, candSnap, event, scans) {
  const sr = baseSnap.sampleRate;
  const kind = event.kind;
  const winA = Math.max(0, (event.firstSec ?? event.startSec) - 0.15);
  const winB = Math.min(baseSnap.channels[0].length / sr, (event.lastSec ?? event.endSec) + 0.15);
  const overlap = (e) => e.endSec >= winA && e.startSec <= winB;

  if (kind === 'metallic-am') {
    const beforeRough = baseSnap.analysis.analysis.timeFreq.hfModulation.roughness;
    // A score in [0,1] cannot fall by .04 if it starts below .04.
    // In compact mode defer the full snapshot until the local test succeeds.
    const afterRough = candSnap.analysis?.analysis.timeFreq.hfModulation.roughness;
    let reference = scans?.get(baseSnap);
    if (!reference) {
      reference = scanMetallicAm(baseSnap.channels, sr);
      scans?.set(baseSnap, reference);
    }
    const beforeEv = reference.filter(overlap);
    const afterEv = scanMetallicAm(candSnap.channels, sr).filter(overlap);
    const bPeak = beforeEv.length ? Math.max(...beforeEv.map((e) => e.peakRatio)) : 0;
    const aPeak = afterEv.length ? Math.max(...afterEv.map((e) => e.peakRatio)) : 0;
    const cleared = afterEv.length < beforeEv.length;
    const peakDropPct = bPeak > 0 ? ((bPeak - aPeak) / bPeak) * 100 : 0;
    if (afterRough == null) {
      return { improved: cleared || peakDropPct >= 25 || beforeRough >= .04 };
    }
    const roughDrop = beforeRough - afterRough;
    return {
      metric: 'metallic-am',
      before: { events: beforeEv.length, peakRatio: +bPeak.toFixed(1), roughness: +beforeRough.toFixed(3) },
      after: { events: afterEv.length, peakRatio: +aPeak.toFixed(1), roughness: +afterRough.toFixed(3) },
      improved: cleared || peakDropPct >= 25 || roughDrop >= 0.04,
    };
  }

  if (kind === 'metallic-comb') {
    const beforeEv = scanMetallicComb(baseSnap.channels, sr).filter(overlap);
    const afterEv = scanMetallicComb(candSnap.channels, sr).filter(overlap);
    const bRip = beforeEv.length ? Math.max(...beforeEv.map((e) => e.rippleDb)) : (event.rippleDb || 0);
    const aRip = afterEv.length ? Math.max(...afterEv.map((e) => e.rippleDb)) : 0;
    return {
      metric: 'metallic-comb',
      before: { events: beforeEv.length, rippleDb: +bRip.toFixed(2) },
      after: { events: afterEv.length, rippleDb: +aRip.toFixed(2) },
      improved: afterEv.length < beforeEv.length || bRip - aRip >= 0.8,
    };
  }

  if (kind === 'reverb-metallic-tail') {
    const beforeEv = scanReverbMetallicTail(baseSnap.channels, sr).filter(overlap);
    const afterEv = scanReverbMetallicTail(candSnap.channels, sr).filter(overlap);
    const bProm = beforeEv.length ? Math.max(...beforeEv.map((e) => e.tailLocalPromDb)) : (event.tailLocalPromDb || 0);
    const aProm = afterEv.length ? Math.max(...afterEv.map((e) => e.tailLocalPromDb)) : 0;
    return {
      metric: 'reverb-metallic-tail',
      before: { events: beforeEv.length, tailLocalPromDb: +bProm.toFixed(1) },
      after: { events: afterEv.length, tailLocalPromDb: +aProm.toFixed(1) },
      improved: afterEv.length < beforeEv.length || bProm - aProm >= 2.5,
    };
  }

  if (kind === 'reverb-pre-echo') {
    const beforeEv = scanReverbPreEcho(baseSnap.channels, sr).filter(overlap);
    const afterEv = scanReverbPreEcho(candSnap.channels, sr).filter(overlap);
    const bPre = localBandDb(baseSnap.channels, sr, event.startSec, Math.max(event.startSec + 0.03, event.endSec - 0.015), 3200, 14000);
    const aPre = localBandDb(candSnap.channels, sr, event.startSec, Math.max(event.startSec + 0.03, event.endSec - 0.015), 3200, 14000);
    return {
      metric: 'reverb-pre-echo',
      before: { events: beforeEv.length, preHfDb: +bPre.toFixed(1) },
      after: { events: afterEv.length, preHfDb: +aPre.toFixed(1) },
      improved: afterEv.length < beforeEv.length || bPre - aPre >= 3.0,
    };
  }

  if (kind === 'upper-harmonics' || kind === 'mono-upper-harmonics') {
    const bHi = localBandDb(baseSnap.channels, sr, event.firstSec ?? event.startSec, event.lastSec ?? event.endSec, 7000, 16000);
    const aHi = localBandDb(candSnap.channels, sr, event.firstSec ?? event.startSec, event.lastSec ?? event.endSec, 7000, 16000);
    const dropDb = bHi - aHi;
    return {
      metric: kind,
      before: { upperBandDb: +bHi.toFixed(2) },
      after: { upperBandDb: +aHi.toFixed(2) },
      improved: dropDb >= 1.0 && dropDb <= 6.5,
    };
  }

  return { metric: kind, before: null, after: null, improved: false };
}

// Measure complex tonal peak preservation up to maxHz (used to protect musical body tones
// below 2.6 kHz when surgical HF tail-mode damping intentionally attenuates 2.8-11 kHz ringing modes).
function bandTonalError(a, b, sr, maxHz) {
  const n = 2 ** Math.round(Math.log2(sr * 0.042)), w = makeHann(n);
  const re = new Float64Array(n), im = new Float64Array(n);
  const dr = new Float64Array(n), di = new Float64Array(n), p = new Float64Array(n >> 1);
  const errors = [];
  let maxTone = 0;
  const kMax = Math.min((n >> 1) - 4, Math.floor((maxHz * n) / sr));
  for (let c = 0; c < a.length; c++) {
    const x = a[c], y = b[c];
    for (let i = 0; i + n <= x.length; i += n >> 1) {
      let diff = false;
      for (let j = 0; j < n; j++) {
        re[j] = w[j] * x[i + j];
        dr[j] = w[j] * (y[i + j] - x[i + j]);
        if (dr[j]) diff = true;
      }
      if (!diff) continue;
      im.fill(0); di.fill(0);
      fftInPlace(re, im, false);
      fftInPlace(dr, di, false);
      let top = 0;
      for (let k = 1; k < n >> 1; k++) { p[k] = re[k] * re[k] + im[k] * im[k]; if (p[k] > top) top = p[k]; }
      for (let k = 5; k < kMax; k++) {
        if (p[k] < Math.max(1e-4, top * 0.003) || p[k] <= p[k - 1] || p[k] <= p[k + 1]) continue;
        if (p[k] < 5 * (p[k - 3] + p[k + 3])) continue;
        const v = 10 * Math.log10(1 + (dr[k] * dr[k] + di[k] * di[k]) / p[k] + (2 * Math.abs(dr[k] * re[k] + di[k] * im[k])) / p[k]);
        if (v > maxTone) maxTone = v;
        errors.push(v);
      }
    }
  }
  errors.sort((u, v) => u - v);
  const tone95 = errors.length ? errors[Math.floor((errors.length - 1) * 0.95)] : 0;
  return { tone95, maxTone };
}

// Measure transient attack preservation on the musical body (< 2.8 kHz) so removing an isolated
// HF-only pre-echo smear (3.2-14 kHz before an impact) isn't mistaken for damaging a drum attack,
// while any real impact transient damage is still caught with 100% strictness.
function bodyAttackError(a, b, sr) {
  const step = Math.round(sr * 0.01);
  const attacks = [];
  let maxAttack = 0;
  for (let c = 0; c < a.length; c++) {
    const fA = new Biquad(rbj('lp', 2800, 0.707, 0, sr));
    const fB = new Biquad(rbj('lp', 2800, 0.707, 0, sr));
    const x = a[c], y = b[c];
    const lx = new Float32Array(x.length), ly = new Float32Array(y.length);
    for (let i = 0; i < x.length; i++) { lx[i] = fA.step(x[i]); ly[i] = fB.step(y[i]); }
    let last = 0;
    for (let i = 0; i + step <= x.length; i += step) {
      let e = 0, z = 0, delta = 0;
      for (let j = i; j < i + step; j++) { e += lx[j] * lx[j]; z += ly[j] * ly[j]; delta += (lx[j] - ly[j]) ** 2; }
      if (e > step * 0.0001 && e > last * 3 && delta > 0) {
        const v = Math.abs(10 * Math.log10((z + 1e-16) / e));
        attacks.push(v);
        if (v > maxAttack) maxAttack = v;
      }
      last = e;
    }
  }
  attacks.sort((u, v) => u - v);
  const attack95 = attacks.length ? attacks[Math.floor((attacks.length - 1) * 0.95)] : 0;
  return { attack95, maxAttack };
}

// Comprehensive RL-08B Preservation & Safety Audit
export function auditRestoration(baseSnap, candSnap, opts = {}) {
  const { maskRange = null, processorIds = [] } = opts;
  const sr = baseSnap.sampleRate;
  const issues = [];

  // 1. Finite & shape integrity
  if (
    !Array.isArray(candSnap.channels) ||
    candSnap.channels.length !== baseSnap.channels.length ||
    candSnap.channels.some((c, i) => c.length !== baseSnap.channels[i].length || !finiteSamples(c))
  ) {
    return { pass: false, issues: ['invalid-buffer'], outsideChanged: -1 };
  }

  // 2. Bit-exact out-of-window guarantee
  const outsideChanged = maskRange ? countOutsideChanges(baseSnap.channels, candSnap.channels, maskRange) : 0;
  if (outsideChanged > 0) issues.push('outside-window-mutated');

  // 3. Core Quality Gate (NaN, clipping, DC, crest, stereo correlation, length)
  const gate = evaluateQualityGate({
    beforeAnalysis: baseSnap.analysis,
    afterAnalysis: candSnap.analysis,
    beforeChannels: baseSnap.channels,
    afterChannels: candSnap.channels,
    processorIds,
    targetDefectIds: [],
  });
  if (gate.status !== 'PASS') {
    issues.push(...gate.checks.filter((c) => c.status !== 'PASS').map((c) => 'gate:' + c.id));
  }

  // 4. Loudness, LRA, True Peak, Stereo Correlation
  const a = baseSnap.analysis.analysis;
  const b = candSnap.analysis.analysis;
  const deltaLufs = +(b.dynamics.integratedLufs - a.dynamics.integratedLufs).toFixed(3);
  const deltaLra = +(b.dynamics.lraLu - a.dynamics.lraLu).toFixed(3);
  const deltaTp = +(b.dynamics.truePeakDbtp - a.dynamics.truePeakDbtp).toFixed(3);
  const corrDrop = a.stereo && b.stereo ? +(a.stereo.correlation - b.stereo.correlation).toFixed(4) : 0;

  if (Math.abs(deltaLufs) > 0.45) issues.push('loudness-drift');
  if (Math.abs(deltaLra) > 0.65) issues.push('dynamics-drift');
  if (b.dynamics.truePeakDbtp > Math.max(-0.5, a.dynamics.truePeakDbtp + 0.05)) issues.push('true-peak-exceeded');
  if (b.time.clipping.railSamples > a.time.clipping.railSamples) issues.push('new-clipping');
  if (corrDrop > 0.035) issues.push('stereo-correlation-drop');

  // 5. Timbre (31-band spectral balance + complex tonal peaks) & Transient Punch
  const p = preservation(baseSnap.channels, candSnap.channels, sr);
  const isPreEchoOnly = processorIds.length > 0 && processorIds.every((id) => id === 'RL08-PREECHO');
  const isSurgicalHfCut = processorIds.length > 0 && processorIds.every((id) => id === 'RL08-TAIL' || id === 'RL08-PREECHO');
  const isSurgicalAm = processorIds.length > 0 && processorIds.every((id) => id === 'RL08-AM');
  const isSurgicalHfTarget = isSurgicalHfCut || (processorIds.length > 0 && processorIds.every((id) => id === 'RL08-COMB'));
  // RL08-AM operates strictly >= 3.7 kHz via synchronous lock-in demodulation; protect full vocal F1-F3 body up to 3.2 kHz
  const tonalCheck = isSurgicalAm
    ? bandTonalError(baseSnap.channels, candSnap.channels, sr, 3200)
    : isSurgicalHfTarget
      ? bandTonalError(baseSnap.channels, candSnap.channels, sr, 2500)
      : { tone95: p.tone95, maxTone: p.maxTone };
  const attackCheck = isPreEchoOnly ? bodyAttackError(baseSnap.channels, candSnap.channels, sr) : { attack95: p.attack95, maxAttack: p.maxAttack };
  if (tonalCheck.tone95 > 0.55 || tonalCheck.maxTone > 2.2) issues.push('tonal-damage');
  if (attackCheck.attack95 > 0.45 || attackCheck.maxAttack > 0.75) issues.push('transient-damage');

  // 31-band spectral balance check (indices 0..21 cover 20 Hz..2500 Hz musical body;
  // surgical HF-only target cuts must never alter <= 2.5 kHz body OR boost > 2.5 kHz!)
  let maxBandDeltaDb = 0;
  a.spectral.bands31Db.forEach((x, k) => {
    if (x == null || x < -42) return;
    const y = b.spectral.bands31Db[k];
    if (y == null) { maxBandDeltaDb = Infinity; return; }
    const diff = isSurgicalHfCut && k > 21 ? Math.max(0, y - x) : Math.abs(y - x);
    maxBandDeltaDb = Math.max(maxBandDeltaDb, diff);
  });
  if (maxBandDeltaDb > 1.35) issues.push('spectral-balance-drift');

  // 6. Musical Noise Index (Miyazaki Kurtosis Ratio)
  const mniInfo = computeMusicalNoiseIndex(baseSnap.channels, candSnap.channels, sr);
  if (mniInfo.mni > 1.35) issues.push('musical-noise');

  return {
    pass: issues.length === 0,
    issues,
    outsideChanged,
    deltaLufs,
    deltaLra,
    deltaTp,
    corrDrop,
    maxBandDeltaDb: +maxBandDeltaDb.toFixed(3),
    tone95Db: +tonalCheck.tone95.toFixed(3),
    maxToneDb: +tonalCheck.maxTone.toFixed(3),
    attack95Db: +attackCheck.attack95.toFixed(3),
    maxAttackDb: +attackCheck.maxAttack.toFixed(3),
    mni: mniInfo.mni,
  };
}
