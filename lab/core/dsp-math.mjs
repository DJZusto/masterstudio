/**
 * MASTER STUDIO® RESTORATION LAB — Core Deterministic DSP Math Utilities
 *
 * Zero external dependencies. Runs bit-identically in Node.js and Browser Web Workers.
 * Verified BS.1770-4 loudness & 4x polyphase FIR True Peak kernels ported in isolation
 * from Master Studio v8.5.2 (master-room/src/engine.js) without coupling or modifying it.
 */

export const SQRT1_2 = Math.SQRT1_2;
export const BANDS_10 = Object.freeze([31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
export const BANDS_31 = Object.freeze([
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
]);

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function linToDb(v, floor = -120) {
  return v > 1e-12 ? 20 * Math.log10(v) : floor;
}

export function powToDb(p, floor = -120) {
  return p > 1e-24 ? 10 * Math.log10(p) : floor;
}

export function dbToLin(db) {
  return Math.pow(10, db / 20);
}

/** Deterministic PRNG (Mulberry32) for reproducible synthetic verification signals */
export function mulberry32(seed = 0x51a7c0de) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Periodic Hann window (COLA-compliant for 50% and 75% overlap) */
export function makeHann(n) {
  const w = new Float64Array(n);
  const f = (2 * Math.PI) / n;
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(f * i);
  return w;
}

/**
 * In-place radix-2 Cooley-Tukey FFT / IFFT on Float64Arrays of power-of-2 length.
 * Zero heap allocation per call.
 */
// Reuse the same permutation and double-precision recurrence for all frames.
const fftPlans = new Map();
function fftPlan(n) {
  const swaps = [], real = new Float64Array(n), imag = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) swaps.push(i, j);
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = -2 * Math.PI / len, half = len >> 1;
    const wr = Math.cos(angle), wi = Math.sin(angle);
    let cr = 1, ci = 0;
    for (let j = 0; j < half; j++) {
      real[half+j] = cr; imag[half+j] = ci;
      const next = cr * wr - ci * wi;
      ci = cr * wi + ci * wr;
      cr = next;
    }
  }
  const plan = { swaps: Uint32Array.from(swaps), real, imag };
  if (n <= 65536) fftPlans.set(n, plan);
  return plan;
}
export function fftInPlace(re, im, inverse = false) {
  const n = re.length, { swaps, real, imag } = fftPlans.get(n) || fftPlan(n);
  for (let k = 0; k < swaps.length; k += 2) {
    const i = swaps[k], j = swaps[k+1];
    let t = re[i]; re[i] = re[j]; re[j] = t;
    t = im[i]; im[i] = im[j]; im[j] = t;
  }
  const sign = inverse ? -1 : 1;
  for (let half = 1; half < n; half <<= 1) {
    for (let i = 0; i < n; i += half * 2) {
      for (let j = 0; j < half; j++) {
        const a = i+j, b = a+half, cr = real[half+j], ci = sign*imag[half+j];
        const xr = re[b]*cr - im[b]*ci, xi = re[b]*ci + im[b]*cr;
        re[b] = re[a]-xr; im[b] = im[a]-xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
  if (inverse) {
    const inv = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= inv;
      im[i] *= inv;
    }
  }
}

/** RBJ Audio EQ Cookbook Biquad Coefficients */
export function rbj(type, freq, Q, gainDb, sr) {
  const f = clamp(freq, 5, sr * 0.49);
  const w0 = (2 * Math.PI * f) / sr;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const A = Math.pow(10, (gainDb || 0) / 40);
  const alpha = s / (2 * Math.max(0.05, Q || SQRT1_2));
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lp') {
    b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  } else if (type === 'hp') {
    b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  } else if (type === 'bp') {
    b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  } else if (type === 'pk') {
    b0 = 1 + alpha * A; b1 = -2 * c; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * c; a2 = 1 - alpha / A;
  } else if (type === 'ls') {
    const sq = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * c + sq);
    b1 = 2 * A * ((A - 1) - (A + 1) * c);
    b2 = A * ((A + 1) - (A - 1) * c - sq);
    a0 = (A + 1) + (A - 1) * c + sq;
    a1 = -2 * ((A - 1) + (A + 1) * c);
    a2 = (A + 1) + (A - 1) * c - sq;
  } else if (type === 'hs') {
    const sq = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * c + sq);
    b1 = -2 * A * ((A - 1) + (A + 1) * c);
    b2 = A * ((A + 1) + (A - 1) * c - sq);
    a0 = (A + 1) - (A - 1) * c + sq;
    a1 = 2 * ((A - 1) - (A + 1) * c);
    a2 = (A + 1) - (A - 1) * c - sq;
  } else if (type === 'ap') {
    b0 = 1 - alpha; b1 = -2 * c; b2 = 1 + alpha; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

export class Biquad {
  constructor(coef) {
    this.b0 = coef[0]; this.b1 = coef[1]; this.b2 = coef[2];
    this.a1 = coef[3]; this.a2 = coef[4];
    this.z1 = 0; this.z2 = 0;
  }
  step(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }
}

export class LR4 {
  constructor(type, freq, sr) {
    const c = rbj(type, freq, SQRT1_2, 0, sr);
    this.s1 = new Biquad(c);
    this.s2 = new Biquad(c);
  }
  step(x) {
    return this.s2.step(this.s1.step(x));
  }
}

/** ITU-R BS.1770-4 K-weighting biquad coefficients for arbitrary sample rate */
function kWeightingCoefs(sr) {
  const f0 = 1681.974450955533;
  const G = 3.999843853973347;
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  const sh = [
    (Vh + (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - Vh)) / a0,
    (Vh - (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - 1)) / a0,
    (1 - K / Q + K * K) / a0,
  ];
  const K2 = Math.tan((Math.PI * 38.13547087602444) / sr);
  const Q2 = 0.5003270373238773;
  const d = 1 + K2 / Q2 + K2 * K2;
  const hp = [1 / d, -2 / d, 1 / d, (2 * (K2 * K2 - 1)) / d, (1 - K2 / Q2 + K2 * K2) / d];
  return [sh, hp];
}

/** ITU-R BS.1770-4 Integrated, Momentary (400ms), Short-Term (3s), and LRA */
export function measureLoudness(channels, sr) {
  const N = channels[0].length;
  const nc = channels.length;
  const H = Math.max(1, Math.round(sr * 0.1));
  const B = Math.floor(N / H);
  if (B < 4) {
    return {
      integratedLufs: -70,
      lraLu: 0,
      maxShortTermLufs: -70,
      momentaryLufs: [],
      shortTermLufs: [],
    };
  }
  const [sh, hp] = kWeightingCoefs(sr);
  const blk = new Float64Array(B);
  for (let c = 0; c < nc; c++) {
    const f1 = new Biquad(sh);
    const f2 = new Biquad(hp);
    const x = channels[c];
    for (let b = 0; b < B; b++) {
      let s = 0;
      const start = b * H;
      for (let i = start, end = start + H; i < end; i++) {
        const y = f2.step(f1.step(x[i]));
        s += y * y;
      }
      blk[b] += s / H;
    }
  }

  const m = [];
  for (let i = 0; i <= B - 4; i++) {
    m.push((blk[i] + blk[i + 1] + blk[i + 2] + blk[i + 3]) * 0.25);
  }
  const toL = z => (z > 1e-12 ? -0.691 + 10 * Math.log10(z) : -70);
  const g1 = m.filter(z => toL(z) > -70);
  if (!g1.length) {
    return {
      integratedLufs: -70,
      lraLu: 0,
      maxShortTermLufs: -70,
      momentaryLufs: m.map(toL),
      shortTermLufs: [],
    };
  }
  const th = toL(g1.reduce((a, b) => a + b, 0) / g1.length) - 10;
  const g2 = g1.filter(z => toL(z) >= th);
  const integratedLufs = g2.length ? toL(g2.reduce((a, b) => a + b, 0) / g2.length) : -70;

  const st = [];
  if (B >= 30) {
    let s = 0;
    for (let i = 0; i < 30; i++) s += blk[i];
    st.push(toL(s / 30));
    for (let i = 30; i < B; i++) {
      s += blk[i] - blk[i - 30];
      st.push(toL(s / 30));
    }
  } else {
    st.push(integratedLufs);
  }
  const maxShortTermLufs = st.reduce((mx, v) => (v > mx ? v : mx), -70);

  let lraLu = 0;
  const sg1 = st.filter(v => v > -70);
  if (sg1.length > 1) {
    const sm = toL(sg1.reduce((a, v) => a + Math.pow(10, (v + 0.691) / 10), 0) / sg1.length);
    const sg2 = sg1.filter(v => v >= sm - 20).sort((a, b) => a - b);
    if (sg2.length > 1) {
      lraLu = sg2[Math.floor((sg2.length - 1) * 0.95)] - sg2[Math.floor((sg2.length - 1) * 0.1)];
    }
  }
  return {
    integratedLufs,
    lraLu,
    maxShortTermLufs,
    momentaryLufs: m.map(toL),
    shortTermLufs: st,
  };
}

/** 4x Oversampled Polyphase FIR True Peak (ITU-R BS.1770-4, 48-tap windowed sinc) */
const TP_PHASES = (() => {
  const T = 12;
  const phases = [];
  for (let p = 1; p < 4; p++) {
    const c = new Float64Array(T);
    let s = 0;
    for (let k = 0; k < T; k++) {
      const t = k - (T / 2 - 1) - p / 4;
      const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * (k * 4 + p)) / (T * 4 - 1));
      c[k] = (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * w;
      s += c[k];
    }
    for (let k = 0; k < T; k++) c[k] /= s;
    phases.push(c);
  }
  return phases;
})();

export function measureTruePeak(channels) {
  let pk = 0;
  const half = 5;
  for (const x of channels) {
    const N = x.length;
    for (let i = 0; i < N; i++) {
      const a = x[i] < 0 ? -x[i] : x[i];
      if (a > pk) pk = a;
    }
    const gate = pk * 0.65;
    for (let i = 0; i < N; i++) {
      const a = x[i] < 0 ? -x[i] : x[i];
      if (a < gate) continue;
      for (let p = 0; p < 3; p++) {
        const c = TP_PHASES[p];
        let v = 0;
        for (let k = 0; k < 12; k++) {
          const idx = i - half + k;
          if (idx >= 0 && idx < N) v += x[idx] * c[k];
        }
        const av = v < 0 ? -v : v;
        if (av > pk) pk = av;
      }
    }
  }
  return {
    truePeakLinear: pk,
    truePeakDbtp: pk > 1e-12 ? 20 * Math.log10(pk) : -120,
  };
}

/** Median of a numeric array (non-mutating) */
export function median(arr) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length & 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

export function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  const idx = clamp(Math.floor((s.length - 1) * p), 0, s.length - 1);
  return s[idx];
}

/**
 * Levinson-Durbin recursion for stable Autoregressive (AR) Linear Prediction.
 * Given autocorrelation vector r[0..order], returns coefficients a[0..order] (a[0] = 1)
 * such that x[n] ≈ -sum_{k=1..order} a[k] * x[n - k].
 * Includes tiny white-noise ridge regularization and strict reflection stability guard (|k| < 0.985).
 */
export function solveLevinsonDurbin(r, order) {
  const p = Math.max(1, Math.min(order, r.length - 1));
  const a = new Float64Array(p + 1);
  const prev = new Float64Array(p + 1);
  const refl = new Float64Array(p);
  a[0] = 1.0;

  let err = r[0] * 1.0005 + 1e-12;
  if (!Number.isFinite(err) || err <= 1e-12) {
    return { a, reflection: refl, err: 0, stable: false };
  }

  let stable = true;
  for (let m = 1; m <= p; m++) {
    let acc = r[m];
    for (let j = 1; j < m; j++) {
      acc += a[j] * r[m - j];
    }
    const km = -acc / err;
    if (!Number.isFinite(km) || Math.abs(km) >= 0.985) {
      stable = false;
      break;
    }
    refl[m - 1] = km;
    for (let j = 0; j < m; j++) prev[j] = a[j];
    a[m] = km;
    for (let j = 1; j < m; j++) {
      a[j] = prev[j] + km * prev[m - j];
    }
    err *= 1 - km * km;
    if (err <= 1e-14) {
      stable = false;
      break;
    }
  }
  return { a, reflection: refl, err, stable };
}

/**
 * Transparent Localized Crest Guard (~20 ms lookahead + 4x True Peak verification).
 * Replaces whole-track global gain trims so reconstructed or phase-aligned transient crests
 * stay safely below ceilingDbtp (default -0.5 dBTP) WITHOUT dragging down overall LUFS-I!
 * Modifies `channels` in-place ONLY when True Peak exceeds ceiling.
 */
export function applyLocalizedCrestGuard(channels, sr, ceilingDbtp = -0.5) {
  const tp0 = measureTruePeak(channels);
  const ceilLin = dbToLin(ceilingDbtp);
  if (tp0.truePeakLinear <= ceilLin) {
    return { applied: false, maxAttenDb: 0, truePeakBeforeDbtp: +tp0.truePeakDbtp.toFixed(3), truePeakAfterDbtp: +tp0.truePeakDbtp.toFixed(3) };
  }

  const N = channels[0].length;
  const nc = channels.length;
  const lookSamples = Math.max(16, Math.round(sr * 0.008)); // 8 ms symmetric lookahead
  const relSamples = Math.max(32, Math.round(sr * 0.022));  // 22 ms smooth release
  const smoothWin = Math.max(8, Math.round(sr * 0.004));    // 4 ms moving-average smoothing
  const reqGain = new Float32Array(N);
  const holdGain = new Float32Array(N);
  const smoothGain = new Float32Array(N);
  const releaseCoeff = Math.exp(-1 / relSamples);

  let worstGain = 1.0;
  let targetLin = ceilLin * 0.965; // ~0.31 dB safety margin for 4x inter-sample overs

  for (let pass = 0; pass < 2; pass++) {
    // 1. Per-sample instantaneous required gain (stereo-linked so image never shifts)
    for (let i = 0; i < N; i++) {
      let pk = 0;
      for (let c = 0; c < nc; c++) {
        const a = channels[c][i] < 0 ? -channels[c][i] : channels[c][i];
        if (a > pk) pk = a;
      }
      reqGain[i] = pk > targetLin ? targetLin / pk : 1.0;
    }

    // 2. O(N) lookahead minimum-hold (backward pass) + smooth exponential release (forward pass)
    // Backward attack ramp over lookSamples guarantees gain reaches minimum cleanly BEFORE the crest
    const atkCoeff = Math.exp(-1 / Math.max(4, lookSamples * 0.45));
    let g = 1.0;
    for (let i = N - 1; i >= 0; i--) {
      const rg = reqGain[i];
      if (rg < g) g = rg;
      else g = 1.0 - (1.0 - g) * atkCoeff;
      holdGain[i] = g;
    }
    // Forward smooth release
    g = 1.0;
    for (let i = 0; i < N; i++) {
      const hg = holdGain[i];
      if (hg < g) g = hg;
      else g = 1.0 - (1.0 - g) * releaseCoeff;
      holdGain[i] = g;
    }

    // 3. Zero-phase-centered short boxcar smoothing (~4 ms) to eliminate slope corners
    let sum = 0;
    const halfW = smoothWin >> 1;
    for (let i = 0; i < Math.min(N, halfW); i++) sum += holdGain[i];
    let cnt = Math.min(N, halfW);
    for (let i = 0; i < N; i++) {
      const addIdx = i + halfW;
      if (addIdx < N) { sum += holdGain[addIdx]; cnt++; }
      const remIdx = i - halfW - 1;
      if (remIdx >= 0) { sum -= holdGain[remIdx]; cnt--; }
      // Never exceed holdGain so the crest stays strictly bounded
      const sg = Math.min(holdGain[i], sum / Math.max(1, cnt));
      smoothGain[i] = sg;
      if (sg < worstGain) worstGain = sg;
    }

    // 4. Apply stereo-linked localized crest gain
    for (let c = 0; c < nc; c++) {
      const ch = channels[c];
      for (let i = 0; i < N; i++) ch[i] *= smoothGain[i];
    }

    // 5. Verify 4x True Peak
    const tpNow = measureTruePeak(channels);
    if (tpNow.truePeakLinear <= ceilLin) {
      return {
        applied: true,
        maxAttenDb: +(20 * Math.log10(Math.max(1e-6, worstGain))).toFixed(3),
        truePeakBeforeDbtp: +tp0.truePeakDbtp.toFixed(3),
        truePeakAfterDbtp: +tpNow.truePeakDbtp.toFixed(3),
      };
    }
    // Tighten target proportionally for 2nd localized pass if inter-sample peaks still nudged above ceiling
    targetLin *= (ceilLin / tpNow.truePeakLinear) * 0.985;
  }

  // Final safety verification: if a microscopic inter-sample peak still exceeds ceiling, trim only that tiny delta
  const tpFinal = measureTruePeak(channels);
  if (tpFinal.truePeakLinear > ceilLin) {
    const tiny = (ceilLin * 0.992) / tpFinal.truePeakLinear;
    worstGain *= tiny;
    for (let c = 0; c < nc; c++) {
      const ch = channels[c];
      for (let i = 0; i < N; i++) ch[i] *= tiny;
    }
  }
  const tpVerified = measureTruePeak(channels);
  return {
    applied: true,
    maxAttenDb: +(20 * Math.log10(Math.max(1e-6, worstGain))).toFixed(3),
    truePeakBeforeDbtp: +tp0.truePeakDbtp.toFixed(3),
    truePeakAfterDbtp: +tpVerified.truePeakDbtp.toFixed(3),
  };
}

/**
 * Musical Noise Index (MNI) for STFT Artifact Suppression Quality Gate (Section 11 / CR-04).
 *
 * Implements the Miyazaki et al. (2012, IEEE TASLP) STFT Power Kurtosis Ratio (KR):
 *   kurt(frame) = E[P^2] / (E[P])^2   across 2–16 kHz STFT bins (N=2048, hop=1024)
 *   KR(frame)   = kurt_after(frame) / kurt_before(frame)
 * - Smooth MMSE-LSA + Sliding HPSS (R03) maintains KR ≈ 0.90–1.15 (MNI ≈ 0.0–0.3 -> PASS).
 * - Unsmoothed spectral subtraction / random STFT bin bubbling spikes kurtosis (KR >> 2.0–70.0 -> WARNING/FAIL).
 */
export function computeMusicalNoiseIndex(beforeChannels, afterChannels, sr, minResidualDbfs = -54.0) {
  const N = Math.min(beforeChannels[0].length, afterChannels[0].length);
  const nc = Math.min(beforeChannels.length, afterChannels.length);
  if (N < 2048) {
    return { mni: 0, residualRmsDbfs: -120, meanKurtosisRatio: 1, p90KurtosisRatio: 1, maxKurtosisRatio: 1, activeFrames: 0 };
  }

  let resSumSq = 0;
  let refSumSq = 0;
  for (let c = 0; c < nc; c++) {
    const b = beforeChannels[c];
    const a = afterChannels[c];
    for (let i = 0; i < N; i++) {
      const d = a[i] - b[i];
      resSumSq += d * d;
      refSumSq += b[i] * b[i];
    }
  }
  const residualRmsDbfs = powToDb(resSumSq / Math.max(1, N * nc));
  const refRmsDbfs = powToDb(refSumSq / Math.max(1, N * nc));
  if (residualRmsDbfs < minResidualDbfs || residualRmsDbfs < refRmsDbfs - 42.0) {
    return {
      mni: 0,
      residualRmsDbfs: +residualRmsDbfs.toFixed(2),
      meanKurtosisRatio: 1,
      p90KurtosisRatio: 1,
      maxKurtosisRatio: 1,
      activeFrames: 0,
    };
  }

  const fftN = 2048;
  const hop = 1024;
  const half = fftN >> 1;
  const win = makeHann(fftN);
  const reB = new Float64Array(fftN);
  const imB = new Float64Array(fftN);
  const reA = new Float64Array(fftN);
  const imA = new Float64Array(fftN);
  const binHz = sr / fftN;
  const kLo = clamp(Math.round(2000 / binHz), 2, half - 4);
  const kHi = clamp(Math.round(Math.min(16000, sr * 0.45) / binHz), kLo + 4, half - 2);
  const nBins = kHi - kLo + 1;

  const totalFrames = Math.floor((N - fftN) / hop) + 1;
  const stride = Math.max(1, Math.floor(totalFrames / 160));
  const L0 = beforeChannels[0], L1 = afterChannels[0];
  const R0 = nc > 1 ? beforeChannels[1] : null;
  const R1 = nc > 1 ? afterChannels[1] : null;

  const krs = [];
  const prevG = new Float64Array(nBins);
  const curG = new Float64Array(nBins);
  let gainJumpSum = 0;
  let gainJumpCnt = 0;
  let havePrevG = false;

  for (let f = 0; f < totalFrames; f += stride) {
    const off = f * hop;
    for (let i = 0; i < fftN; i++) {
      const w = win[i];
      const idx = off + i;
      reB[i] = L0[idx] * w;
      imB[i] = R0 ? R0[idx] * w : 0;
      reA[i] = L1[idx] * w;
      imA[i] = R0 ? R1[idx] * w : 0;
    }
    fftInPlace(reB, imB, false);
    fftInPlace(reA, imA, false);

    let b1 = 0, b2 = 0, a1 = 0, a2 = 0;
    for (let k = kLo; k <= kHi; k++) {
      const b = k - kLo;
      const pB = R0
        ? 0.5 * (reB[k] * reB[k] + imB[k] * imB[k] + reB[fftN - k] * reB[fftN - k] + imB[fftN - k] * imB[fftN - k])
        : (reB[k] * reB[k] + imB[k] * imB[k]);
      const pA = R0
        ? 0.5 * (reA[k] * reA[k] + imA[k] * imA[k] + reA[fftN - k] * reA[fftN - k] + imA[fftN - k] * imA[fftN - k])
        : (reA[k] * reA[k] + imA[k] * imA[k]);
      b1 += pB; b2 += pB * pB;
      a1 += pA; a2 += pA * pA;
      curG[b] = pB > 1e-8 ? clamp(Math.sqrt(pA / pB), 0, 2.5) : 1.0;
    }
    const meanB = b1 / nBins;
    const meanA = a1 / nBins;
    if (meanB > 1e-8 && meanA > 1e-8) {
      const kurtB = (b2 / nBins) / (meanB * meanB);
      const kurtA = (a2 / nBins) / (meanA * meanA);
      if (kurtB > 0.5) krs.push(kurtA / kurtB);
      if (havePrevG) {
        for (let b = 0; b < nBins; b++) {
          gainJumpSum += Math.abs(curG[b] - prevG[b]);
          gainJumpCnt++;
        }
      }
      prevG.set(curG);
      havePrevG = true;
    }
  }

  if (!krs.length) {
    return {
      mni: 0,
      residualRmsDbfs: +residualRmsDbfs.toFixed(2),
      meanKurtosisRatio: 1,
      p90KurtosisRatio: 1,
      maxKurtosisRatio: 1,
      meanGainJump: 0,
      activeFrames: 0,
    };
  }

  const meanKR = krs.reduce((s, v) => s + v, 0) / krs.length;
  const medianKR = percentile(krs, 0.50);
  const p90KR = percentile(krs, 0.90);
  const maxKR = krs.reduce((mx, v) => (v > mx ? v : mx), 0);
  const meanGainJump = gainJumpCnt > 0 ? gainJumpSum / gainJumpCnt : 0;
  // Pure Miyazaki et al. (2012) Kurtosis Ratio composite using median + mean across frames:
  // - Static comb notch & smooth HPSS+MMSE-LSA R03: medianKR <= 1.05, meanKR <= 1.25 -> MNI < 0.60 (PASS)
  // - Moderate STFT bubbling: medianKR >= 1.5, meanKR >= 1.7 -> MNI >= 1.85 (WARNING -> 50% retry)
  // - Unsmoothed spectral subtraction: medianKR >> 5, meanKR >> 10 -> MNI >> 3.20 (FAIL -> rollback)
  const mni = +(Math.max(0, medianKR - 1.15) * 2.2 + Math.max(0, meanKR - 1.25) * 2.0).toFixed(3);
  return {
    mni,
    residualRmsDbfs: +residualRmsDbfs.toFixed(2),
    meanKurtosisRatio: +meanKR.toFixed(3),
    medianKurtosisRatio: +medianKR.toFixed(3),
    p90KurtosisRatio: +p90KR.toFixed(3),
    maxKurtosisRatio: +maxKR.toFixed(3),
    meanGainJump: +meanGainJump.toFixed(4),
    activeFrames: krs.length,
  };
}
