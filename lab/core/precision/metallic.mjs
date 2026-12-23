// RL-07F Metallic Artifact vs Natural Harmonic Discriminator (Read-only).
// Separates localized artificial HF AM buzz / robotic shimmer & non-harmonic comb ringing
// from natural cymbals, musical tremolo, chorus pads, rock overdrive, and natural instrument harmonics.
import {Biquad, rbj, fftInPlace, makeHann} from '../dsp-math.mjs';

function bandpassCopy(x, sr, f0, q) {
  const f = new Biquad(rbj('bp', f0, q, 0, sr));
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = f.step(x[i]);
  return y;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

function groupRuns(rows, maxGap) {
  const out = [];
  for (const r of rows) {
    const last = out.at(-1);
    if (!last || r.t - last.at(-1).t > maxGap) out.push([r]);
    else last.push(r);
  }
  return out;
}

// 1. Narrowband HF-only AM roughness (16-80 Hz) vs Musical Tremolo / Cymbals / Overdrive
export function scanMetallicAm(channels, sr) {
  if (sr < 32000) return [];
  const events = [];
  const hop = Math.max(1, Math.round(sr * 0.005)); // ~200 Hz envelope sampling (Nyquist 100 Hz)
  const rate = sr / hop;
  const W = 128; // ~0.64 s modulation analysis window
  const step = 16; // ~80 ms hop
  const win = makeHann(W);
  const i0 = Math.max(2, Math.ceil(18 * W / rate));
  // Keep ceiling strictly below E2 (82.4 Hz) guitar fundamentals to avoid pitched-note envelope FP
  const i1 = Math.min(W / 2 - 2, Math.floor(72 * W / rate));

  for (const [channel, x] of channels.entries()) {
    if (x.length < sr * 2.0) continue;
    const hf = bandpassCopy(x, sr, 5800, 0.9);
    const body = bandpassCopy(x, sr, 750, 0.8);
    const nF = Math.floor(x.length / hop);
    const eH = new Float64Array(nF), eB = new Float64Array(nF);
    for (let i = 0; i < nF; i++) {
      let sh = 0, sb = 0;
      const base = i * hop;
      for (let k = 0; k < hop; k++) {
        const h = hf[base + k], b = body[base + k];
        sh += h * h; sb += b * b;
      }
      eH[i] = Math.sqrt(sh / hop);
      eB[i] = Math.sqrt(sb / hop);
    }

    // Log-envelope detrended by local ~55 ms moving average: turns multiplicative AM into
    // an additive signal so impulsive drum/hi-hat envelopes cancel instead of smearing fMod.
    const lH = new Float64Array(nF), lB = new Float64Array(nF);
    for (let i = 0; i < nF; i++) {
      lH[i] = Math.log(eH[i] + 1e-5);
      lB[i] = Math.log(eB[i] + 1e-5);
    }
    const dH = new Float64Array(nF), dB = new Float64Array(nF);
    const R = 5;
    for (let i = 0; i < nF; i++) {
      let sH = 0, sB = 0, cnt = 0;
      const a0 = Math.max(0, i - R), a1 = Math.min(nF - 1, i + R);
      for (let k = a0; k <= a1; k++) { sH += lH[k]; sB += lB[k]; cnt++; }
      dH[i] = lH[i] - sH / cnt;
      dB[i] = lB[i] - sB / cnt;
    }

    const reH = new Float64Array(W), imH = new Float64Array(W);
    const reB = new Float64Array(W), imB = new Float64Array(W);
    const rows = [];

    for (let j = 0; j + W <= nF; j += step) {
      let mH = 0, mB = 0;
      for (let i = 0; i < W; i++) { mH += eH[j + i]; mB += eB[j + i]; }
      mH /= W; mB /= W;
      const t = (j + W / 2) / rate;
      if (mH < 1.5e-4 || mH / (mB + 1e-6) < 0.025) {
        rows.push({ t, valid: false, hit: false, peakRatioH: 0, depthH: 0, isolate: 0, fMod: 0 });
        continue;
      }
      imH.fill(0); imB.fill(0);
      for (let i = 0; i < W; i++) {
        reH[i] = win[i] * dH[j + i];
        reB[i] = win[i] * dB[j + i];
      }
      fftInPlace(reH, imH, false);
      fftInPlace(reB, imB, false);

      const pH = [], pB = [];
      let bestK = i0, maxPH = 0;
      for (let k = i0; k <= i1; k++) {
        const ph = reH[k] * reH[k] + imH[k] * imH[k];
        const pb = reB[k] * reB[k] + imB[k] * imB[k];
        pH.push(ph); pB.push(pb);
        if (ph > maxPH) { maxPH = ph; bestK = k; }
      }
      const medH = median(pH) + 1e-18;
      const medB = median(pB) + 1e-18;
      const peakRatioH = maxPH / medH;
      const peakRatioB = (reB[bestK] * reB[bestK] + imB[bestK] * imB[bestK]) / medB;
      const depthH = 4 * Math.sqrt(maxPH) / W;
      const depthB = 4 * Math.sqrt(reB[bestK] * reB[bestK] + imB[bestK] * imB[bestK]) / W;
      const isolate = depthH / (depthB + 0.02);
      const ratioSep = peakRatioH / (peakRatioB + 1);
      // Natural tremolo / chorus / rock overdrive have strong body modulation (low isolate / ratioSep <= 3).
      // Natural cymbals / noise are broadband (low peakRatioH).
      const hit = peakRatioH >= 24 && depthH >= 0.052 && isolate >= 1.55 && ratioSep >= 10.0;
      rows.push({ t, valid: true, hit, peakRatioH, peakRatioB, depthH, isolate, fMod: bestK * rate / W });
    }

    const hits = rows.filter((r) => r.hit);
    for (const seg of groupRuns(hits, 0.36)) {
      if (seg.length < 4) continue;
      // Require consistent modulation frequency across the run (artificial AM/ring-mod holds a steady rate)
      const medF = median(seg.map((r) => r.fMod));
      const stable = seg.filter((r) => Math.abs(r.fMod - medF) <= 4.0);
      if (stable.length < 4 || stable.length < seg.length * 0.65) continue;
      const a = stable[0].t, b = stable.at(-1).t;
      if (b - a > 5.5) continue;
      // Bidirectional flank comparison: persistent effect across whole track is NOT an isolated artifact
      const dur = x.length / sr;
      if (a < 0.45 || b > dur - 0.45) continue;
      const left = rows.filter((r) => r.valid && r.t >= a - 1.8 && r.t <= a - 0.35);
      const right = rows.filter((r) => r.valid && r.t >= b + 0.35 && r.t <= b + 1.8);
      if (left.length < 3 || right.length < 3) continue;
      const flankHitL = left.filter((r) => r.hit && Math.abs(r.fMod - medF) <= 5.0).length / left.length;
      const flankHitR = right.filter((r) => r.hit && Math.abs(r.fMod - medF) <= 5.0).length / right.length;
      if (flankHitL >= 0.25 || flankHitR >= 0.25) continue;
      const best = stable.reduce((p, q) => (p.peakRatioH * p.depthH > q.peakRatioH * q.depthH ? p : q));
      events.push({
        kind: 'metallic-am',
        band: 'hf-am',
        channel,
        startSec: Math.max(0, best.t - 0.08),
        endSec: Math.min(dur, best.t + 0.08),
        firstSec: a,
        lastSec: b,
        modHz: +best.fMod.toFixed(1),
        peakRatio: +best.peakRatioH.toFixed(1),
        bodyIsolation: +best.isolate.toFixed(2),
        matchedFrames: stable.length,
        autoProcessAllowed: false,
      });
    }
  }
  return events;
}

// 2. High-band Artificial Comb Ringing (2.5-11.5 kHz) with Natural Harmonic Fundamental Protection
export function scanMetallicComb(channels, sr) {
  if (sr < 32000) return [];
  const events = [];
  const n = 2 ** Math.round(Math.log2(sr * 0.042)), hop = n >> 1;
  const win = makeHann(n);
  const i0 = Math.ceil(2500 * n / sr), i1 = Math.min(n / 2 - 2, Math.floor(11500 * n / sr));
  const len = i1 - i0;
  if (len < 64) return [];
  const M = 1 << Math.ceil(Math.log2(len * 2));
  const cw = makeHann(len);
  const df = sr / n;
  const qMin = Math.max(6, Math.floor(M * df / 1500));
  const qMax = Math.min(M / 2 - 2, Math.ceil(M * df / 240));

  for (const [channel, x] of channels.entries()) {
    if (x.length < sr * 2.0) continue;
    const re = new Float64Array(n), im = new Float64Array(n);
    const cre = new Float64Array(M), cim = new Float64Array(M);
    const logM = new Float64Array(len);
    const rows = [];

    for (let j = 0; j + n <= x.length; j += hop) {
      let p = 0;
      im.fill(0);
      for (let i = 0; i < n; i++) {
        const z = x[j + i];
        p += z * z;
        re[i] = win[i] * z;
      }
      const t = (j + hop) / sr;
      const rms = Math.sqrt(p / n);
      if (rms < 0.012) { rows.push({ t, valid: false, hit: false, bg: false, ratio: 0, rippleDb: 0, spacingHz: 0 }); continue; }
      fftInPlace(re, im, false);

      let hfP = 0, totP = 0;
      const aud1 = Math.min(n / 2, Math.floor(20000 * n / sr));
      for (let i = 1; i < aud1; i++) {
        const m2 = re[i] * re[i] + im[i] * im[i];
        totP += m2;
        if (i >= i0 && i < i1) hfP += m2;
      }
      if (10 * Math.log10(hfP / (totP + 1e-24) + 1e-20) < -31) {
        rows.push({ t, valid: false, hit: false, bg: false, ratio: 0, rippleDb: 0, spacingHz: 0 });
        continue;
      }

      // Linear-detrended log-magnitude spectrum so comb spacings 240-1500 Hz are fully preserved
      let meanY = 0, meanX = (len - 1) * 0.5;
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
      let m2Sum = 0, m3Sum = 0;
      for (let k = 0; k < len; k++) {
        const d = logM[k] - (meanY + slope * (k - meanX));
        cre[k] = d * cw[k];
        m2Sum += d * d;
        m3Sum += d * d * d;
      }
      // Physical notch-cusp vs harmonic-peak asymmetry:
      // Artificial comb filters create sharp downward notches (negative skewness),
      // whereas natural instrument harmonics create upward peaks (positive/near-zero skewness).
      const std = Math.sqrt(m2Sum / len + 1e-18);
      const skew = (m3Sum / len) / (std * std * std + 1e-18);
      fftInPlace(cre, cim, false);

      const vals = [];
      let bestQ = qMin, maxP = 0;
      for (let q = qMin; q <= qMax; q++) {
        const cp = cre[q] * cre[q] + cim[q] * cim[q];
        vals.push(cp);
        if (cp > maxP) { maxP = cp; bestQ = q; }
      }
      const med = median(vals) + 1e-18;
      const ratio = maxP / med;
      const rippleDb = 4 * Math.sqrt(maxP) / len;
      const spacingHz = M * df / bestQ;

      // Natural Harmonic Ladder Veto: a real pitched instrument (guitar/saw/piano) has multiple
      // simultaneous harmonic peaks (f0, 2*f0, 3*f0...) in the low/mid spectrum, whereas an
      // artificial delay comb on broadband cymbals rarely aligns an entire harmonic ladder.
      let lowPeak = 0;
      const l0 = Math.max(1, Math.ceil(60 * n / sr)), l1 = Math.min(n / 2 - 1, Math.floor(2400 * n / sr));
      for (let i = l0; i < l1; i++) lowPeak = Math.max(lowPeak, re[i] * re[i] + im[i] * im[i]);

      const isTonePeak = (freq) => {
        if (freq < 60 || freq > 2400) return false;
        const kc = Math.round(freq * n / sr);
        let pk = 0;
        for (let d = -1; d <= 1; d++) {
          const idx = kc + d;
          if (idx >= 1 && idx < n / 2) pk = Math.max(pk, re[idx] * re[idx] + im[idx] * im[idx]);
        }
        // Check immediate narrow shoulders (±2..4 bins, ~45-95 Hz) so smooth broadband comb hills
        // (ratio ~ 1.5) are NOT mistaken for razor-sharp natural harmonic lines (ratio > 100).
        const neigh = [];
        for (let d = -4; d <= 4; d++) {
          if (Math.abs(d) <= 1) continue;
          const idx = kc + d;
          if (idx >= 1 && idx < n / 2) neigh.push(re[idx] * re[idx] + im[idx] * im[idx]);
        }
        const nMed = median(neigh) + 1e-24;
        return pk > lowPeak * 0.004 && pk / nMed >= 25.0;
      };

      let naturalHarmonic = false;
      for (const div of [1, 2, 3, 4, 5]) {
        const f0 = spacingHz / div;
        if (f0 < 60 || f0 > 1200) continue;
        let ladderHits = 0;
        const maxH = f0 > 700 ? 2 : 4;
        for (let h = 1; h <= maxH; h++) {
          if (isTonePeak(f0 * h)) ladderHits++;
        }
        if ((maxH === 2 && ladderHits === 2) || (maxH === 4 && ladderHits >= 3)) {
          naturalHarmonic = true;
          break;
        }
      }

      // Require non-harmonic source + negative notch skewness + clear comb ripple (>= 4.2 dB)
      const hit = !naturalHarmonic && skew < -0.25 && ratio >= 20 && rippleDb >= 4.2;
      const bg = !naturalHarmonic && skew < -0.15 && ratio >= 12 && rippleDb >= 2.2;
      rows.push({ t, valid: true, hit, bg, ratio, rippleDb, spacingHz, skew });
    }

    const hits = rows.filter((r) => r.hit);
    const dur = x.length / sr;
    for (const seg of groupRuns(hits, 0.35)) {
      if (seg.length < 8) continue;
      const a = seg[0].t, b = seg.at(-1).t;
      if (b - a < 0.22 || b - a > 5.0 || a < 0.45 || b > dur - 0.45) continue;
      // Consistent comb spacing across the segment (artificial delay comb has fixed spacing)
      const medSp = median(seg.map((r) => r.spacingHz));
      const stable = seg.filter((r) => Math.abs(r.spacingHz - medSp) / medSp < 0.08);
      if (stable.length < 7 || stable.length < seg.length * 0.65) continue;

      const left = rows.filter((r) => r.valid && r.t >= a - 1.55 && r.t <= a - 0.14);
      const right = rows.filter((r) => r.valid && r.t >= b + 0.14 && r.t <= b + 1.55);
      if (left.length < 10 || right.length < 10) continue;
      const lBg = left.filter((r) => r.bg && Math.abs(r.spacingHz - medSp) / medSp < 0.12).length / left.length;
      const rBg = right.filter((r) => r.bg && Math.abs(r.spacingHz - medSp) / medSp < 0.12).length / right.length;
      if (lBg >= 0.15 || rBg >= 0.15) continue;

      const best = stable.reduce((p, q) => (p.ratio * p.rippleDb > q.ratio * q.rippleDb ? p : q));
      events.push({
        kind: 'metallic-comb',
        band: 'hf-comb',
        channel,
        startSec: Math.max(0, best.t - 0.02),
        endSec: Math.min(dur, best.t + 0.02),
        firstSec: a,
        lastSec: b,
        combSpacingHz: Math.round(medSp),
        rippleDb: +best.rippleDb.toFixed(2),
        matchedFrames: stable.length,
        autoProcessAllowed: false,
      });
    }
  }
  return events;
}
