// RL-07G Digital Reverb Tail Anomaly & Pre-Echo Detector (Read-only).
// Detects two physically distinct artificial reverb/codec anomalies while protecting natural acoustic reverb:
//  1. reverb-metallic-tail: during a decaying tail after an impact/phrase, natural diffuse acoustic rooms
//     smooth out when time-averaged (local spectral prominence ~1-3 dB regardless of LPF spectral slope).
//     Broken sparse-mode digital reverb tails exhibit persistent narrow resonant spikes (>= +11 dB above
//     immediate ±4..12 bin shoulders) in the time-averaged late-tail spectrum that outlive the mid body.
//  2. reverb-pre-echo: abnormal broadband HF-only (3.2-14 kHz) precursor smear ramping monotonically
//     20-100 ms BEFORE a sharp low/mid transient onset while low/mid stays quiet (HF louder than Low/Mid
//     during precursor, cleanly rejecting vocal consonants, hi-hats, and musical swells).
import {fftInPlace, makeHann, median} from '../dsp-math.mjs';

function getMidSignal(channels) {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  const L = channels[0], R = channels[1];
  for (let i = 0; i < n; i++) out[i] = 0.5 * (L[i] + R[i]);
  return out;
}

// 1. Metallic / Resonant Digital Reverb Tail Detector (Slope-invariant time-averaged local prominence)
export function scanReverbMetallicTail(channels, sr) {
  if (sr < 32000) return [];
  const mid = getMidSignal(channels);
  if (mid.length < sr * 2.0) return [];
  const dur = mid.length / sr;

  const n = 2 ** Math.round(Math.log2(sr * 0.042)); // ~2048 @ 44.1/48k, ~4096 @ 96k (~42-46 ms)
  const hop = n >> 1;
  const df = sr / n;
  const win = makeHann(n);
  const half = n >> 1;

  const m0 = Math.max(2, Math.ceil(200 / df)), m1 = Math.floor(1500 / df);
  const h0 = Math.ceil(2800 / df), h1 = Math.min(half - 14, Math.floor(11000 / df));
  const hfLen = h1 - h0 + 1;
  if (hfLen < 40) return [];

  const re = new Float64Array(n), im = new Float64Array(n);
  const frames = [];

  for (let j = 0; j + n <= mid.length; j += hop) {
    let p = 0;
    im.fill(0);
    for (let i = 0; i < n; i++) {
      const z = mid[j + i];
      p += z * z;
      re[i] = win[i] * z;
    }
    fftInPlace(re, im, false);

    let midP = 0, hfP = 0;
    const hfSpec = new Float32Array(hfLen);
    for (let k = m0; k <= m1; k++) midP += re[k] * re[k] + im[k] * im[k];
    for (let k = h0; k <= h1; k++) {
      const m2 = re[k] * re[k] + im[k] * im[k];
      hfP += m2;
      hfSpec[k - h0] = m2;
    }
    frames.push({
      t: (j + hop) / sr,
      rmsDb: 10 * Math.log10(p / n + 1e-20),
      midRmsDb: 10 * Math.log10(midP / (n * n) + 1e-20),
      hfRmsDb: 10 * Math.log10(hfP / (n * n) + 1e-20),
      hfSpec,
    });
  }

  const events = [];
  const stepSec = hop / sr;
  const fEarly0 = Math.round(0.04 / stepSec), fEarly1 = Math.round(0.18 / stepSec);
  const fLate0 = Math.round(0.32 / stepSec), fLate1 = Math.round(0.85 / stepSec);
  const peakTrack = Math.max(...frames.map((f) => f.rmsDb));

  const avgSpec = new Float64Array(hfLen);
  let lastEventEnd = -1;

  for (let i = 4; i + fLate1 < frames.length; i++) {
    const cur = frames[i];
    if (cur.rmsDb < peakTrack - 18 || cur.rmsDb < -36) continue;
    if (cur.rmsDb < frames[i - 1].rmsDb || cur.rmsDb < frames[i + 1].rmsDb) continue;
    if (cur.t < lastEventEnd + 0.5) continue;

    const early = frames.slice(i + fEarly0, i + fEarly1);
    const late = frames.slice(i + fLate0, i + fLate1);
    if (early.length < 4 || late.length < 10) continue;

    // Confirm genuine decay tail in mid body with no loud new hit restarting
    const earlyMid = median(early.map((f) => f.midRmsDb));
    const lateMid = median(late.map((f) => f.midRmsDb));
    const midDecayDb = earlyMid - lateMid;
    if (midDecayDb < 8.0) continue;
    if (Math.max(...late.map((f) => f.rmsDb)) > cur.rmsDb - 4.0) continue;

    const lateHf = median(late.map((f) => f.hfRmsDb));
    if (lateHf < -68) continue;

    // Time-average the HF power spectrum across the late tail (smooths diffuse room noise to ±2 dB,
    // while persistent metallic ringing frequencies stay razor-sharp >= +11 dB above local shoulders).
    avgSpec.fill(0);
    for (const f of late) {
      const sp = f.hfSpec;
      for (let b = 0; b < hfLen; b++) avgSpec[b] += sp[b];
    }
    const invL = 1 / late.length;
    for (let b = 0; b < hfLen; b++) avgSpec[b] *= invL;

    // Count isolated resonant spikes >= +11.5 dB above immediate local shoulders (±4..12 bins)
    // and ensure they are NOT a sustained natural harmonic instrument (check spacing & late-tail persistence)
    let resonantModes = 0;
    let maxLocalPromDb = 0;
    const peakBins = [];
    for (let b = 12; b < hfLen - 12; b++) {
      const v = avgSpec[b];
      if (v <= avgSpec[b - 1] || v < avgSpec[b + 1]) continue;
      const neigh = [];
      for (let d = -12; d <= 12; d++) {
        if (Math.abs(d) < 4) continue;
        neigh.push(avgSpec[b + d]);
      }
      const nMed = median(neigh) + 1e-24;
      const promDb = 10 * Math.log10(v / nMed);
      if (promDb > maxLocalPromDb) maxLocalPromDb = promDb;
      if (promDb >= 11.5) {
        if (!peakBins.length || b - peakBins.at(-1) >= 8) {
          peakBins.push(b);
          resonantModes++;
        }
      }
    }

    // Also verify the HF tail decays noticeably slower than the mid body (outliving the phrase!)
    const earlyHf = median(early.map((f) => f.hfRmsDb));
    const hfDecayDb = earlyHf - lateHf;
    const hfPersistenceExcessDb = midDecayDb - hfDecayDb;

    if (resonantModes >= 2 && maxLocalPromDb >= 14.0 && hfPersistenceExcessDb >= 5.0) {
      const startSec = Math.max(0, frames[i + fLate0].t);
      const endSec = Math.min(dur, frames[i + fLate1 - 1].t);
      lastEventEnd = endSec;
      events.push({
        kind: 'reverb-metallic-tail',
        band: 'reverb-tail',
        channel: 0,
        startSec,
        endSec,
        tailLocalPromDb: +maxLocalPromDb.toFixed(1),
        midDecayDb: +midDecayDb.toFixed(1),
        hfPersistenceExcessDb: +hfPersistenceExcessDb.toFixed(1),
        resonantModes,
        autoProcessAllowed: false,
      });
    }
  }
  return events;
}

// 2. Abnormal Broadband HF-Only Pre-Echo / Pre-Ringing Detector
export function scanReverbPreEcho(channels, sr) {
  if (sr < 32000) return [];
  const mid = getMidSignal(channels);
  if (mid.length < sr * 1.5) return [];
  const dur = mid.length / sr;

  // Fine ~11 ms STFT (hop ~5.3 ms) to resolve 20-100 ms pre-echo ramp into a sharp low/mid hit
  const n = 2 ** Math.round(Math.log2(sr * 0.011)); // 512 @ 44.1/48k, 1024 @ 96k
  const hop = n >> 1;
  const df = sr / n;
  const win = makeHann(n);
  const half = n >> 1;

  const lo0 = Math.max(1, Math.ceil(120 / df)), lo1 = Math.floor(1400 / df);
  const hi0 = Math.ceil(3200 / df), hi1 = Math.min(half - 1, Math.floor(14000 / df));

  const re = new Float64Array(n), im = new Float64Array(n);
  const frames = [];

  for (let j = 0; j + n <= mid.length; j += hop) {
    let p = 0;
    im.fill(0);
    for (let i = 0; i < n; i++) {
      const z = mid[j + i];
      p += z * z;
      re[i] = win[i] * z;
    }
    fftInPlace(re, im, false);
    let loP = 0, hiP = 0, logS = 0, cnt = 0;
    for (let k = lo0; k <= lo1; k++) loP += re[k] * re[k] + im[k] * im[k];
    for (let k = hi0; k <= hi1; k++) {
      const m2 = re[k] * re[k] + im[k] * im[k];
      hiP += m2;
      logS += Math.log(m2 + 1e-24);
      cnt++;
    }
    const hiFlat = Math.exp(logS / Math.max(1, cnt)) / Math.max(1e-24, hiP / Math.max(1, cnt));
    frames.push({
      t: (j + hop) / sr,
      rmsDb: 10 * Math.log10(p / n + 1e-20),
      loDb: 10 * Math.log10(loP / (n * n) + 1e-20),
      hiDb: 10 * Math.log10(hiP / (n * n) + 1e-20),
      hiFlat,
    });
  }

  const stepSec = hop / sr;
  const baseBack = Math.round(0.28 / stepSec); // -280 ms
  const baseEnd = Math.round(0.14 / stepSec);  // -140 ms
  const preStart = Math.round(0.095 / stepSec); // -95 ms
  const preEnd = Math.round(0.015 / stepSec);   // -15 ms
  const peakTrack = Math.max(...frames.map((f) => f.rmsDb));

  const events = [];
  let lastT = -1;

  for (let i = baseBack + 2; i + 4 < frames.length; i++) {
    const hit = frames[i];
    if (hit.rmsDb < peakTrack - 16 || hit.rmsDb < -30) continue;
    if (hit.t < lastT + 0.35) continue;

    // Require sharp LOW/MID body onset impact right at frame i!
    // (Using loDb avoids masking by the HF pre-echo itself.)
    const preNearLo = frames[i - preEnd].loDb;
    if (hit.loDb - preNearLo < 16.0) continue;
    if (hit.loDb < frames[i - 1].loDb || hit.loDb < frames[i + 1].loDb) continue;

    const baseSlice = frames.slice(i - baseBack, i - baseEnd);
    const preSlice = frames.slice(i - preStart, i - preEnd);
    if (baseSlice.length < 8 || preSlice.length < 8) continue;

    const baseHi = median(baseSlice.map((f) => f.hiDb));
    const preLo = median(preSlice.map((f) => f.loDb));

    const midIdx = preSlice.length >> 1;
    const preHi1 = median(preSlice.slice(0, midIdx).map((f) => f.hiDb));
    const preHi2 = median(preSlice.slice(midIdx).map((f) => f.hiDb));
    const preFlat = median(preSlice.slice(midIdx).map((f) => f.hiFlat));

    // Monotonic step-by-step rise check across active precursor frames
    let rises = 0, pairs = 0;
    for (let k = 1; k < preSlice.length; k++) {
      if (preSlice[k].hiDb > -95) {
        pairs++;
        if (preSlice[k].hiDb >= preSlice[k - 1].hiDb - 0.5) rises++;
      }
    }
    const monoFrac = pairs > 0 ? rises / pairs : 0;

    // Physical separation:
    // - Broadband smeared HF ramp (preFlat >= 0.40, monotonic >= 75%, second half > first half by >= 6 dB)
    // - Strong jump over quiet baseline (preHi2 - baseHi >= +14 dB, audible preHi2 > -55 dB)
    // - HF strictly dominates the quiet low/mid precursor (preHi2 - preLo >= +10 dB)
    //   -> rejects vocal consonants/hi-hats in real mixes where musical accompaniment occupies 120-1400 Hz!
    const dHi = preHi2 - baseHi;
    if (
      dHi >= 14.0 &&
      preHi2 > -55 &&
      preHi2 - preHi1 >= 6.0 &&
      monoFrac >= 0.75 &&
      preFlat >= 0.40 &&
      preHi2 - preLo >= 10.0
    ) {
      lastT = hit.t;
      events.push({
        kind: 'reverb-pre-echo',
        band: 'pre-echo',
        channel: 0,
        startSec: Math.max(0, frames[i - preStart].t),
        endSec: Math.min(dur, hit.t),
        preEchoRiseDb: +dHi.toFixed(1),
        hfOverBodyDb: +(preHi2 - preLo).toFixed(1),
        monotonicity: +monoFrac.toFixed(2),
        autoProcessAllowed: false,
      });
    }
  }
  return events;
}

export function scanReverbAnomaly(channels, sr) {
  return [
    ...scanReverbMetallicTail(channels, sr),
    ...scanReverbPreEcho(channels, sr),
  ];
}
