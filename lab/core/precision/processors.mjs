// RL-08A Localized Time-Frequency Bounded Restoration Processors.
// Iron rules:
//  1. Samples outside the detected cue window [maskStart, maskEnd] remain BIT-EXACT.
//  2. Only additive band-limited delta is blended onto untouched dry PCM (zero global phase shift/delay).
//  3. Strictly capped intervention ceilings; non-EQ-repairable defects (pitch/warble) are never faked.
import {fftInPlace, makeHann, median, clamp} from '../dsp-math.mjs';

// Zero-phase symmetric linear-phase windowed-sinc FIR bandpass filter (zero group delay).
function zeroPhaseBandpass(x, sr, fLo, fHi, halfSec = 0.0012) {
  const radius = Math.max(12, Math.min(256, Math.round(sr * halfSec)));
  const coef = new Float64Array(radius + 1);
  const lo = clamp(fLo / sr, 0.001, 0.46);
  const hi = clamp(fHi / sr, lo + 0.005, 0.48);
  for (let k = 0; k <= radius; k++) {
    const w = 0.5 + 0.5 * Math.cos((Math.PI * k) / radius);
    coef[k] = k === 0
      ? 2 * (hi - lo)
      : (w * (Math.sin(2 * Math.PI * k * hi) - Math.sin(2 * Math.PI * k * lo))) / (Math.PI * k);
  }
  const n = x.length;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = x[i] * coef[0];
    for (let k = 1; k <= radius; k++) {
      const a = i - k >= 0 ? x[i - k] : 0;
      const b = i + k < n ? x[i + k] : 0;
      s += coef[k] * (a + b);
    }
    y[i] = s;
  }
  return y;
}

// Forward-backward zero-phase 1-pole smoother
function smoothZeroPhase(arr, alpha) {
  const n = arr.length;
  const a = clamp(alpha, 1e-5, 1);
  let v = arr[0];
  for (let i = 0; i < n; i++) { v += a * (arr[i] - v); arr[i] = v; }
  for (let i = n - 1; i >= 0; i--) { v += a * (arr[i] - v); arr[i] = v; }
  return arr;
}

// Strict sample-accurate Hann crossfade mask: 0 outside [i0, i1], smooth taper on edges
export function buildTimeMask(totalSamples, sr, startSec, endSec, fadeSec = 0.03) {
  const i0 = clamp(Math.floor(startSec * sr), 0, totalSamples);
  const i1 = clamp(Math.ceil(endSec * sr), i0, totalSamples);
  const len = i1 - i0;
  const fade = Math.min(Math.round(fadeSec * sr), len >> 1);
  const mask = new Float32Array(len);
  for (let k = 0; k < len; k++) {
    let w = 1;
    if (fade > 0 && k < fade) w = 0.5 * (1 - Math.cos((Math.PI * k) / fade));
    else if (fade > 0 && k >= len - fade) w = 0.5 * (1 - Math.cos((Math.PI * (len - 1 - k)) / fade));
    mask[k] = w;
  }
  return { i0, i1, mask };
}

// Extract padded local slice around [i0, i1], run processor on slice, then blend ONLY inside [i0, i1]
// so samples outside [i0, i1] are guaranteed bit-identical (Object.is).
function applyLocalized(channels, sr, startSec, endSec, fadeSec, padSec, fn) {
  const total = channels[0].length;
  const { i0, i1, mask } = buildTimeMask(total, sr, startSec, endSec, fadeSec);
  if (i1 - i0 < 32) return { applied: false, maskRange: [i0, i1], channels: channels.map((c) => c.slice()) };

  const pad = Math.round(padSec * sr);
  const p0 = Math.max(0, i0 - pad);
  const p1 = Math.min(total, i1 + pad);
  const subIn = channels.map((c) => c.subarray(p0, p1));
  const subOut = fn(subIn, sr, i0 - p0, i1 - p0);
  if (!subOut) return { applied: false, maskRange: [i0, i1], channels: channels.map((c) => c.slice()) };

  const out = channels.map((orig, c) => {
    const y = orig.slice();
    const s = subOut[c];
    const off = i0 - p0;
    for (let k = 0; k < mask.length; k++) {
      const m = mask[k];
      if (m > 0) y[i0 + k] = orig[i0 + k] + m * (s[off + k] - orig[i0 + k]);
    }
    return y;
  });
  return { applied: true, maskRange: [i0, i1], channels: out };
}

// 1. RL-08D Formant-Guarded Synchronous Quadrature Lock-In AM Demodulator (targets metallic-am)
// Locks strictly onto the detected artificial AM modulation rate (modHz) in log-envelope domain so
// vocal syllables, musical formants (<3.8 kHz), and aperiodic drum/hi-hat hits remain untouched!
export function repairMetallicAm(channels, sr, event, strength = 1.0) {
  const s = clamp(strength, 0.1, 1.0);
  const startSec = Math.max(0, (event.firstSec ?? event.startSec) - 0.18);
  const endSec = Math.min(channels[0].length / sr, (event.lastSec ?? event.endSec) + 0.18);
  const modHzHint = clamp(event.modHz || 31, 16, 75);

  return applyLocalized(channels, sr, startSec, endSec, 0.035, 0.06, (sub) => {
    const n = sub[0].length;
    const hf = sub.map((x) => zeroPhaseBandpass(x, sr, 3700, Math.min(10800, sr * 0.43), 0.0012));

    // Downsampled RMS envelope (~250 Hz -> Nyquist 125 Hz, clean for 16-75 Hz AM lock-in)
    const hop = Math.max(1, Math.round(sr * 0.004));
    const rate = sr / hop;
    const nF = Math.max(16, Math.floor(n / hop));
    const eH = new Float64Array(nF);
    for (let f = 0; f < nF; f++) {
      let sh = 0;
      const base = f * hop;
      const lim = Math.min(n, base + hop);
      for (let c = 0; c < sub.length; c++) {
        const h = hf[c];
        for (let i = base; i < lim; i++) sh += h[i] * h[i];
      }
      eH[f] = Math.sqrt(sh / Math.max(1, (lim - base) * sub.length));
    }

    // Detrended log-envelope: multiplicative AM (1 + m cos(wt)) becomes pure additive m cos(wt)
    const lH = new Float64Array(nF);
    for (let f = 0; f < nF; f++) lH[f] = Math.log(eH[f] + 1.2e-4);
    const dH = new Float64Array(nF);
    const R = Math.max(3, Math.round(0.028 * rate));
    for (let f = 0; f < nF; f++) {
      let sum = 0, cnt = 0;
      const a0 = Math.max(0, f - R), a1 = Math.min(nF - 1, f + R);
      for (let k = a0; k <= a1; k++) { sum += lH[k]; cnt++; }
      dH[f] = lH[f] - sum / cnt;
    }

    // Fine-lock modulation frequency around modHzHint (+-2.0 Hz in 0.25 Hz steps)
    let bestF = modHzHint;
    let bestMag = -1;
    for (let df = -2.0; df <= 2.001; df += 0.25) {
      const fTry = clamp(modHzHint + df, 15, 78);
      const w = (2 * Math.PI * fTry) / rate;
      let re = 0, im = 0;
      for (let f = 0; f < nF; f++) {
        const v = dH[f];
        re += v * Math.cos(w * f);
        im += v * Math.sin(w * f);
      }
      const mag = re * re + im * im;
      if (mag > bestMag) { bestMag = mag; bestF = fTry; }
    }

    // Synchronous quadrature lock-in demodulator: tracks ONLY periodic bestF AM depth & phase
    const wLock = (2 * Math.PI * bestF) / rate;
    const cProd = new Float64Array(nF);
    const sProd = new Float64Array(nF);
    for (let f = 0; f < nF; f++) {
      const v = 2 * dH[f];
      cProd[f] = v * Math.cos(wLock * f);
      sProd[f] = v * Math.sin(wLock * f);
    }
    const lockAlpha = 1 / Math.max(4, rate * 0.085);
    smoothZeroPhase(cProd, lockAlpha);
    smoothZeroPhase(sProd, lockAlpha);

    const modF = new Float32Array(nF);
    for (let f = 0; f < nF; f++) {
      modF[f] = cProd[f] * Math.cos(wLock * f) + sProd[f] * Math.sin(wLock * f);
    }

    // Full-band (body + HF) transient guard so kick, snare, and hi-hat attacks never soften
    const body = new Float32Array(n);
    const hfEnv = new Float32Array(n);
    for (let c = 0; c < sub.length; c++) {
      const x = sub[c], h = hf[c];
      for (let i = 0; i < n; i++) {
        body[i] += Math.abs(x[i] - h[i]);
        hfEnv[i] += Math.abs(h[i]);
      }
    }
    smoothZeroPhase(body, 1 / Math.max(4, sr * 0.002));
    smoothZeroPhase(hfEnv, 1 / Math.max(4, sr * 0.002));
    const refBody = smoothZeroPhase(body.slice(), 1 / Math.max(8, sr * 0.022));
    const refHf = smoothZeroPhase(hfEnv.slice(), 1 / Math.max(8, sr * 0.024));

    const gain = new Float32Array(n);
    const maxCut = -0.36 * s;
    const maxBoost = 0.42 * s;
    for (let i = 0; i < n; i++) {
      const fp = i / hop;
      const f0 = Math.min(nF - 1, Math.floor(fp));
      const f1 = Math.min(nF - 1, f0 + 1);
      const frac = fp - f0;
      const mVal = modF[f0] + frac * (modF[f1] - modF[f0]);
      const gBody = clamp((1.75 - body[i] / (refBody[i] + 1e-6)) * 1.6, 0, 1);
      const gHf = clamp((1.95 - hfEnv[i] / (refHf[i] + 1e-6)) * 1.5, 0, 1);
      const guard = gBody * gHf;
      const inv = Math.exp(-1.12 * s * mVal) - 1;
      gain[i] = guard * clamp(inv, maxCut, maxBoost);
    }
    return sub.map((x, c) => {
      const y = x.slice();
      const h = hf[c];
      for (let i = 0; i < n; i++) y[i] = x[i] + h[i] * gain[i];
      return y;
    });
  });
}

// 2. Localized STFT Cepstral Comb-Ripple Smoother (targets metallic-comb, strictly 2.5-11.5 kHz)
export function repairMetallicComb(channels, sr, event, strength = 1.0) {
  const s = clamp(strength, 0.1, 1.0);
  const spacingHz = clamp(event.combSpacingHz || 600, 220, 1600);
  const startSec = Math.max(0, (event.firstSec ?? event.startSec) - 0.08);
  const endSec = Math.min(channels[0].length / sr, (event.lastSec ?? event.endSec) + 0.08);

  return applyLocalized(channels, sr, startSec, endSec, 0.035, 0.06, (sub) => {
    const n = 2 ** Math.round(Math.log2(sr * 0.042)); // 2048 @ 48k, 4096 @ 96k
    const hop = n >> 2; // 75% overlap COLA
    const win = makeHann(n);
    const df = sr / n;
    const half = n >> 1;
    const i0 = Math.ceil(2500 / df);
    const i1 = Math.min(half - 2, Math.floor(11500 / df));
    const len = i1 - i0;
    if (len < 64) return null;

    const M = 1 << Math.ceil(Math.log2(len * 2));
    const targetQ = Math.round((M * df) / spacingHz);
    const qHalf = Math.max(2, Math.round(targetQ * 0.14));
    const maxCorrDb = 3.6 * s; // Strict gain cap prevents noise amplification in deep comb nulls

    const re = new Float64Array(n), im = new Float64Array(n);
    const cre = new Float64Array(M), cim = new Float64Array(M);
    const logM = new Float64Array(len);

    // Precompute COLA normalization weight for 75% Hann^2 overlap
    const win2Sum = new Float64Array(sub[0].length);
    for (let pos = 0; pos + n <= sub[0].length; pos += hop) {
      for (let i = 0; i < n; i++) win2Sum[pos + i] += win[i] * win[i];
    }

    return sub.map((x) => {
      const L = x.length;
      const deltaAcc = new Float64Array(L);

      for (let pos = 0; pos + n <= L; pos += hop) {
        im.fill(0);
        for (let i = 0; i < n; i++) re[i] = win[i] * x[pos + i];
        fftInPlace(re, im, false);

        // Extract linear-detrended log-magnitude spectrum strictly in 2.5-11.5 kHz
        let meanY = 0;
        const meanX = (len - 1) * 0.5;
        for (let k = 0; k < len; k++) {
          const idx = i0 + k;
          const v = 10 * Math.log10(re[idx] * re[idx] + im[idx] * im[idx] + 1e-24);
          logM[k] = v;
          meanY += v;
        }
        meanY /= len;
        let num = 0, den = 0;
        for (let k = 0; k < len; k++) {
          const dx = k - meanX;
          num += dx * (logM[k] - meanY);
          den += dx * dx;
        }
        const slope = num / (den + 1e-18);

        cre.fill(0); cim.fill(0);
        for (let k = 0; k < len; k++) cre[k] = logM[k] - (meanY + slope * (k - meanX));
        fftInPlace(cre, cim, false);

        // Isolate ONLY the periodic comb ripple at targetQ (and its 2nd harmonic 2*targetQ)
        const rRe = new Float64Array(M), rIm = new Float64Array(M);
        for (const mult of [1, 2]) {
          const qCenter = targetQ * mult;
          if (qCenter >= M / 2 - 2) continue;
          const qw = Math.max(2, Math.round(qHalf * (mult === 1 ? 1 : 0.7)));
          for (let q = Math.max(2, qCenter - qw); q <= Math.min(M / 2 - 1, qCenter + qw); q++) {
            const tap = 0.5 * (1 + Math.cos((Math.PI * (q - qCenter)) / (qw + 1)));
            const w = tap * (mult === 1 ? 0.78 : 0.45) * s;
            rRe[q] = cre[q] * w;
            rIm[q] = cim[q] * w;
            rRe[M - q] = cre[M - q] * w;
            rIm[M - q] = cim[M - q] * w;
          }
        }
        fftInPlace(rRe, rIm, true);

        // Build ONLY the additive delta spectrum (0 outside 2.5-11.5 kHz!)
        const dRe = new Float64Array(n), dIm = new Float64Array(n);
        const edge = 12;
        for (let k = 0; k < len; k++) {
          const idx = i0 + k;
          let bandW = 1;
          if (k < edge) bandW = 0.5 * (1 - Math.cos((Math.PI * k) / edge));
          else if (k >= len - edge) bandW = 0.5 * (1 - Math.cos((Math.PI * (len - 1 - k)) / edge));
          // Inverse-comb gain correction: subtract the isolated periodic ripple (clamped!)
          const corrDb = clamp(-rRe[k] * bandW, -maxCorrDb, maxCorrDb * 0.75);
          const gDelta = Math.pow(10, corrDb / 20) - 1;
          dRe[idx] = re[idx] * gDelta;
          dIm[idx] = im[idx] * gDelta;
          dRe[n - idx] = re[n - idx] * gDelta;
          dIm[n - idx] = im[n - idx] * gDelta;
        }
        fftInPlace(dRe, dIm, true);
        for (let i = 0; i < n; i++) deltaAcc[pos + i] += dRe[i] * win[i];
      }

      const y = x.slice();
      for (let i = 0; i < L; i++) {
        if (win2Sum[i] > 1e-6) y[i] = x[i] + deltaAcc[i] / win2Sum[i];
      }
      return y;
    });
  });
}

// 3. Localized Resonant Reverb-Tail Mode Damper (targets reverb-metallic-tail, strictly inside tail & 2.8-11 kHz)
export function repairReverbMetallicTail(channels, sr, event, strength = 1.0) {
  const s = clamp(strength, 0.1, 1.0);
  const startSec = Math.max(0, event.startSec - 0.04);
  const endSec = Math.min(channels[0].length / sr, event.endSec + 0.08);

  return applyLocalized(channels, sr, startSec, endSec, 0.04, 0.05, (sub, _, loc0, loc1) => {
    const n = 2 ** Math.round(Math.log2(sr * 0.042));
    const hop = n >> 2;
    const win = makeHann(n);
    const df = sr / n;
    const half = n >> 1;
    const h0 = Math.ceil(2800 / df);
    const h1 = Math.min(half - 14, Math.floor(11000 / df));
    const hfLen = h1 - h0 + 1;
    if (hfLen < 40) return null;

    // Pass 1: Measure time-averaged HF power spectrum across the tail to locate narrow resonant modes
    const avgP = new Float64Array(hfLen);
    const re = new Float64Array(n), im = new Float64Array(n);
    let cnt = 0;
    const L = sub[0].length;
    for (let pos = Math.max(0, loc0 - hop); pos + n <= Math.min(L, loc1 + hop); pos += hop) {
      im.fill(0);
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (let c = 0; c < sub.length; c++) m += sub[c][pos + i];
        re[i] = win[i] * (m / sub.length);
      }
      fftInPlace(re, im, false);
      for (let k = h0; k <= h1; k++) avgP[k - h0] += re[k] * re[k] + im[k] * im[k];
      cnt++;
    }
    if (!cnt) return null;
    for (let b = 0; b < hfLen; b++) avgP[b] /= cnt;

    // Build smooth surgical notch gain curve (1.0 everywhere except narrow resonant peaks >= +9.5 dB!)
    const gainBin = new Float64Array(hfLen).fill(1.0);
    const maxCutDb = 11.0 * s;
    for (let b = 12; b < hfLen - 12; b++) {
      const v = avgP[b];
      if (v <= avgP[b - 1] || v < avgP[b + 1]) continue;
      const neigh = [];
      for (let d = -12; d <= 12; d++) {
        if (Math.abs(d) < 4) continue;
        neigh.push(avgP[b + d]);
      }
      const nMed = median(neigh) + 1e-24;
      const promDb = 10 * Math.log10(v / nMed);
      if (promDb >= 9.5) {
        const cutDb = Math.min(maxCutDb, (promDb - 4.0) * 0.85 * s);
        const minG = Math.pow(10, -cutDb / 20);
        // Smooth ±3 bin raised-cosine damping around the exact resonant mode
        for (let d = -3; d <= 3; d++) {
          const idx = b + d;
          if (idx >= 0 && idx < hfLen) {
            const tap = 0.5 * (1 + Math.cos((Math.PI * d) / 4));
            const g = 1 - tap * (1 - minG);
            if (g < gainBin[idx]) gainBin[idx] = g;
          }
        }
      }
    }

    const win2Sum = new Float64Array(L);
    for (let pos = 0; pos + n <= L; pos += hop) {
      for (let i = 0; i < n; i++) win2Sum[pos + i] += win[i] * win[i];
    }

    // Pass 2: Apply ONLY the narrow-mode additive delta in STFT
    return sub.map((x) => {
      const deltaAcc = new Float64Array(L);
      for (let pos = 0; pos + n <= L; pos += hop) {
        im.fill(0);
        for (let i = 0; i < n; i++) re[i] = win[i] * x[pos + i];
        fftInPlace(re, im, false);
        const dRe = new Float64Array(n), dIm = new Float64Array(n);
        for (let b = 0; b < hfLen; b++) {
          const gDelta = gainBin[b] - 1;
          if (gDelta === 0) continue;
          const idx = h0 + b;
          dRe[idx] = re[idx] * gDelta;
          dIm[idx] = im[idx] * gDelta;
          dRe[n - idx] = re[n - idx] * gDelta;
          dIm[n - idx] = im[n - idx] * gDelta;
        }
        fftInPlace(dRe, dIm, true);
        for (let i = 0; i < n; i++) deltaAcc[pos + i] += dRe[i] * win[i];
      }
      const y = x.slice();
      for (let i = 0; i < L; i++) {
        if (win2Sum[i] > 1e-6) y[i] = x[i] + deltaAcc[i] / win2Sum[i];
      }
      return y;
    });
  });
}

// 4. Localized HF-Only Pre-Echo Suppressor (targets reverb-pre-echo; locates exact impact onset & stops strictly before it!)
export function repairReverbPreEcho(channels, sr, event, strength = 1.0) {
  const s = clamp(strength, 0.1, 1.0);
  const startSec = Math.max(0, event.startSec - 0.01);

  // Locate the exact onset instant where low/mid impact energy jumps sharply (walking backwards from event.endSec)
  const block = Math.max(16, Math.round(sr * 0.003));
  const scan0 = Math.max(0, Math.floor((event.endSec - 0.045) * sr));
  const scan1 = Math.min(channels[0].length, Math.ceil((event.endSec + 0.01) * sr));
  const x0 = channels[0];
  let maxE = 0;
  const energies = [];
  for (let i = scan0; i + block <= scan1; i += block) {
    let e = 0;
    for (let k = 0; k < block; k++) { const z = x0[i + k]; e += z * z; }
    energies.push({ t: i / sr, e });
    if (e > maxE) maxE = e;
  }
  let onsetSec = event.endSec - 0.018;
  for (const row of energies) {
    if (row.e >= maxE * 0.12) { onsetSec = row.t; break; }
  }
  // Stop strictly 6 ms BEFORE the exact detected onset instant so transient punch is 100% untouched!
  const endSec = Math.max(startSec + 0.025, onsetSec - 0.006);

  return applyLocalized(channels, sr, startSec, endSec, 0.012, 0.03, (sub) => {
    const cutLin = Math.pow(10, (-12.5 * s) / 20) - 1; // negative additive delta on HF band only
    return sub.map((x) => {
      const hf = zeroPhaseBandpass(x, sr, 3200, Math.min(16000, sr * 0.44), 0.0012);
      const y = x.slice();
      for (let i = 0; i < x.length; i++) y[i] = x[i] + hf[i] * cutLin;
      return y;
    });
  });
}

// 5. Localized Upper-Band Harmonic Grit Tamer (targets upper-harmonics / mono-upper-harmonics, 6.5-16 kHz)
export function repairUpperHarmonicHarshness(channels, sr, event, strength = 1.0) {
  const s = clamp(strength, 0.1, 1.0);
  const startSec = Math.max(0, (event.firstSec ?? event.startSec) - 0.04);
  const endSec = Math.min(channels[0].length / sr, (event.lastSec ?? event.endSec) + 0.04);

  return applyLocalized(channels, sr, startSec, endSec, 0.03, 0.04, (sub) => {
    const n = sub[0].length;
    const hf = sub.map((x) => zeroPhaseBandpass(x, sr, 6500, Math.min(16500, sr * 0.44), 0.001));
    const body = new Float32Array(n);
    for (let c = 0; c < sub.length; c++) {
      const x = sub[c], h = hf[c];
      for (let i = 0; i < n; i++) body[i] += Math.abs(x[i] - h[i]);
    }
    smoothZeroPhase(body, 1 / Math.max(4, sr * 0.002));
    const refBody = smoothZeroPhase(body.slice(), 1 / Math.max(8, sr * 0.02));
    const cutLin = Math.pow(10, (-5.5 * s) / 20) - 1;

    return sub.map((x, c) => {
      const y = x.slice();
      const h = hf[c];
      for (let i = 0; i < n; i++) {
        // Protect sharp instrument pick / drum attacks
        const guard = clamp((1.75 - body[i] / (refBody[i] + 1e-6)) * 1.5, 0, 1);
        y[i] = x[i] + h[i] * (cutLin * guard);
      }
      return y;
    });
  });
}

// Processor registry: maps RL-07 detection kinds to bounded repair functions or explicit review-only
export const REPAIR_REGISTRY = Object.freeze({
  'metallic-am': { id: 'RL08-AM', fn: repairMetallicAm, label: '국소 고역 금속성 변조 완화' },
  'metallic-comb': { id: 'RL08-COMB', fn: repairMetallicComb, label: '국소 빗살 공명 평탄화' },
  'reverb-metallic-tail': { id: 'RL08-TAIL', fn: repairReverbMetallicTail, label: '국소 잔향 공명 모드 감쇄' },
  'reverb-pre-echo': { id: 'RL08-PREECHO', fn: repairReverbPreEcho, label: '타격 직전 고역 프리링잉 억제' },
  'upper-harmonics': { id: 'RL08-UPHARM', fn: repairUpperHarmonicHarshness, label: '국소 상역 거친 배음 완화' },
  'mono-upper-harmonics': { id: 'RL08-UPHARM', fn: repairUpperHarmonicHarshness, label: '국소 모노 상역 거친 배음 완화' },
});
