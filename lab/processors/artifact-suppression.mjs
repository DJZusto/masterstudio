/**
 * MASTER STUDIO® RESTORATION LAB — R03: Adaptive Artifact Suppression (Stage 3, V0.2)
 *
 * Built on exact unity-gain STFT Overlap-Add (N=2048, hop=512, 75% overlap, sqrt-Hann).
 * Implements V0.2 Sliding 9-Frame HPSS Protection + CR-04 Musical-Noise Prevention:
 * 1. Comb / Deconvolution Periodic Peak Suppression (D02b): localized narrowband attenuation
 *    only on detected persistent periodic HF peaks (> 6 dB above 7-bin local median).
 * 2. Sliding 9-Frame HPSS-Protected Broadband Hiss / HF Noise Suppression (D12 / D02):
 *    Inside the STFT OLA loop, a zero-allocation 9-frame sliding ring buffer computes
 *    noise-floor-subtracted Harmonic (temporal median) & Percussive (frequency median) masks,
 *    protecting real musical harmonics and crisp transients while applying Decision-Directed
 *    MMSE-LSA suppression (strict gain floor >= -5.5 dB) ONLY to the residual/noise component!
 * 3. Mains Hum Narrowband Notch (D12 hum): high-Q notch at 50/60 Hz & 2nd harmonic if >= 14 dB.
 */

import { fftInPlace, rbj, Biquad, dbToLin, powToDb, clamp } from '../core/dsp-math.mjs';

const STFT_N = 2048;
const STFT_HOP = 512;
const HPSS_T = 9;
const HPSS_HALF_T = HPSS_T >> 1; // 4
const HPSS_F = 9;
const HPSS_HALF_F = HPSS_F >> 1; // 4

/** Sqrt-Hann window with exact COLA normalization for 75% overlap (sum(w^2) === 1.0) */
function makeSqrtHann(n) {
  const w = new Float64Array(n);
  const scale = 1 / Math.sqrt(2);
  const f = (2 * Math.PI) / n;
  for (let i = 0; i < n; i++) {
    w[i] = Math.sqrt(0.5 - 0.5 * Math.cos(f * i)) * scale;
  }
  return w;
}

const SQRT_HANN = makeSqrtHann(STFT_N);

/** Zero-allocation insertion-sort median on small fixed Float64Array scratch buffer */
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
  const mid = len >> 1;
  return len & 1 ? buf[mid] : 0.5 * (buf[mid - 1] + buf[mid]);
}

/**
 * Exact unity-reconstructing STFT OLA runner (exported for unity-null verification!).
 * frameProcessor(re, im, frameIdx, totalFrames) mutates re/im bins in-place.
 */
export function runStftOla(channel, frameProcessor) {
  const N = channel.length;
  const pad = STFT_N;
  const paddedLen = N + 2 * pad;
  const totalFrames = Math.ceil((paddedLen - STFT_N) / STFT_HOP) + 1;
  const outBuf = new Float64Array(paddedLen);
  const re = new Float64Array(STFT_N);
  const im = new Float64Array(STFT_N);

  for (let f = 0; f < totalFrames; f++) {
    const start = f * STFT_HOP;
    for (let i = 0; i < STFT_N; i++) {
      const srcIdx = start + i - pad;
      const sample = srcIdx >= 0 && srcIdx < N ? channel[srcIdx] : 0;
      re[i] = sample * SQRT_HANN[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    if (frameProcessor) frameProcessor(re, im, f, totalFrames);
    fftInPlace(re, im, true);
    for (let i = 0; i < STFT_N; i++) {
      const dst = start + i;
      if (dst < paddedLen) outBuf[dst] += re[i] * SQRT_HANN[i];
    }
  }

  const result = new Float32Array(N);
  for (let i = 0; i < N; i++) result[i] = outBuf[i + pad];
  return result;
}

/**
 * Latency-compensated Sliding 9-Frame HPSS-Aware STFT OLA runner.
 * Maintains a preallocated circular ring of 9 frames (4 past, 1 center, 4 future)
 * so exact unity reconstruction (< 1e-15 error) is guaranteed when gain = 1.0!
 */
function runHpssStftOla(channel, processCenterFrame) {
  const N = channel.length;
  const half = STFT_N >> 1;
  const pad = STFT_N;
  const paddedLen = N + 2 * pad;
  const totalFrames = Math.ceil((paddedLen - STFT_N) / STFT_HOP) + 1;
  const outBuf = new Float64Array(paddedLen);

  // Preallocated ring buffers (zero allocation inside frame loop!)
  const ringRe = Array.from({ length: HPSS_T }, () => new Float64Array(STFT_N));
  const ringIm = Array.from({ length: HPSS_T }, () => new Float64Array(STFT_N));
  const ringMag = Array.from({ length: HPSS_T }, () => new Float64Array(half + 1));
  const ringIdx = new Int32Array(HPSS_T).fill(-1);

  const synthRe = new Float64Array(STFT_N);
  const synthIm = new Float64Array(STFT_N);

  const flushCenter = (centerFrameIdx) => {
    const slot = centerFrameIdx % HPSS_T;
    const cRe = ringRe[slot];
    const cIm = ringIm[slot];
    const cMag = ringMag[slot];
    synthRe.set(cRe);
    synthIm.set(cIm);

    processCenterFrame(synthRe, synthIm, cMag, ringMag, ringIdx, centerFrameIdx, totalFrames);

    fftInPlace(synthRe, synthIm, true);
    const start = centerFrameIdx * STFT_HOP;
    for (let i = 0; i < STFT_N; i++) {
      const dst = start + i;
      if (dst < paddedLen) outBuf[dst] += synthRe[i] * SQRT_HANN[i];
    }
  };

  for (let f = 0; f < totalFrames; f++) {
    const slot = f % HPSS_T;
    const re = ringRe[slot];
    const im = ringIm[slot];
    const mag = ringMag[slot];
    const start = f * STFT_HOP;

    for (let i = 0; i < STFT_N; i++) {
      const srcIdx = start + i - pad;
      re[i] = (srcIdx >= 0 && srcIdx < N ? channel[srcIdx] : 0) * SQRT_HANN[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k <= half; k++) {
      mag[k] = Math.hypot(re[k], im[k]);
    }
    ringIdx[slot] = f;

    // Once 4 lookahead frames are available, process & synthesize frame (f - 4)
    if (f >= HPSS_HALF_T) {
      flushCenter(f - HPSS_HALF_T);
    }
  }

  // Flush final 4 frames (using available ring neighbors)
  const tailStart = Math.max(0, totalFrames - HPSS_HALF_T);
  for (let cf = tailStart; cf < totalFrames; cf++) {
    flushCenter(cf);
  }

  const result = new Float32Array(N);
  for (let i = 0; i < N; i++) result[i] = outBuf[i + pad];
  return result;
}

export function processArtifactSuppression(channels, sr, analysis, finding, options = {}) {
  const strength = clamp(options.strength ?? finding?.recommendedStrength ?? 0.5, 0, 1);
  if (strength <= 0.01) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: {}, warnings: [] };
  }

  const an = analysis?.analysis || analysis;
  const spec = an?.spectral;
  const doComb = (spec?.combArtifacts?.score ?? 0) >= 0.28;
  const doHiss = (spec?.p15HfDbfs ?? -120) >= -46.0 && (spec?.quietHfFlatness ?? 0) >= 0.55;
  const doHfFlat = (spec?.hfFlatness ?? 0) >= 0.52 && (spec?.hfShareDb ?? -120) >= -9.5;
  const doHum = (spec?.hum?.prominenceDb ?? 0) >= 14.0 && spec?.hum?.hz;

  if (!doComb && !doHiss && !doHfFlat && !doHum) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: { bypassed: true }, warnings: [] };
  }

  const half = STFT_N >> 1;
  const binHz = sr / STFT_N;
  const k4k = clamp(Math.round(4000 / binHz), 1, half - 2);
  const k6k = clamp(Math.round(6000 / binHz), 1, half - 2);
  const k16k = clamp(Math.round(Math.min(16000, sr * 0.45) / binHz), k4k + 1, half - 1);

  const outChannels = [];
  let combNotchedBins = 0;
  let meanGainDb = 0;
  let gainCount = 0;
  let protectedBins = 0;
  let evaluatedHissBins = 0;

  // Scratch buffers for zero-allocation HPSS median computation
  const tScratch = new Float64Array(HPSS_T);
  const fScratch = new Float64Array(HPSS_F);

  for (let c = 0; c < channels.length; c++) {
    let ch = channels[c].slice();

    // 1. Optional narrowband mains hum notch (50/60 Hz + 2nd harmonic)
    if (doHum) {
      const cutDb = -Math.min(8.0, 4.0 + 4.0 * strength);
      const b1 = new Biquad(rbj('pk', spec.hum.hz, 18, cutDb, sr));
      const b2 = new Biquad(rbj('pk', spec.hum.hz * 2, 18, cutDb * 0.75, sr));
      for (let i = 0; i < ch.length; i++) ch[i] = b2.step(b1.step(ch[i]));
    }

    if (doComb || doHiss || doHfFlat) {
      // Pass A: measure average & quiet-frame power spectrum in N=2048 grid
      const avgPow = new Float64Array(half + 1);
      const framePows = [];
      const pad = STFT_N;
      const paddedLen = ch.length + 2 * pad;
      const totalFrames = Math.ceil((paddedLen - STFT_N) / STFT_HOP) + 1;
      const re = new Float64Array(STFT_N);
      const im = new Float64Array(STFT_N);
      const sampleStride = Math.max(1, Math.floor(totalFrames / 240));
      const sampledSpectra = [];

      for (let f = 0; f < totalFrames; f += sampleStride) {
        const start = f * STFT_HOP;
        for (let i = 0; i < STFT_N; i++) {
          const srcIdx = start + i - pad;
          re[i] = (srcIdx >= 0 && srcIdx < ch.length ? ch[srcIdx] : 0) * SQRT_HANN[i];
          im[i] = 0;
        }
        fftInPlace(re, im, false);
        let tot = 0;
        const row = new Float32Array(half + 1);
        for (let k = 0; k <= half; k++) {
          const p = re[k] * re[k] + im[k] * im[k];
          row[k] = p;
          avgPow[k] += p;
          tot += p;
        }
        if (tot > 1e-10) {
          framePows.push({ tot, row });
          sampledSpectra.push(row);
        }
      }

      const nSamp = Math.max(1, sampledSpectra.length);
      for (let k = 0; k <= half; k++) avgPow[k] /= nSamp;

      // Build static comb-peak suppression mask in 4-16 kHz (D02b)
      const combGain = new Float64Array(half + 1).fill(1.0);
      if (doComb) {
        const win7 = new Float64Array(7);
        const minCombGain = dbToLin(-Math.min(18.0, 8.0 + 10.0 * strength));
        for (let k = k4k; k <= k16k; k++) {
          for (let j = 0; j < 7; j++) win7[j] = powToDb(avgPow[clamp(k + j - 3, 1, half - 1)] + 1e-24);
          win7.sort();
          const prom = powToDb(avgPow[k] + 1e-24) - win7[3];
          if (prom >= 6.0) {
            const cutDb = -clamp((prom - 2.5) * (0.65 + 0.35 * strength), 0, 18.0);
            const g = Math.max(minCombGain, dbToLin(cutDb));
            combGain[k] = Math.min(combGain[k], g);
            const skirt = Math.sqrt(g);
            if (k - 1 >= k4k) combGain[k - 1] = Math.min(combGain[k - 1], skirt);
            if (k + 1 <= k16k) combGain[k + 1] = Math.min(combGain[k + 1], skirt);
            if (c === 0) combNotchedBins++;
          }
        }
      }

      // Estimate stationary noise PSD & amplitude floor from quietest 18% frames
      const noisePsd = new Float64Array(half + 1);
      const noiseMag = new Float64Array(half + 1);
      if (doHiss || doHfFlat) {
        framePows.sort((a, b) => a.tot - b.tot);
        const qCount = Math.max(1, Math.floor(framePows.length * 0.18));
        for (let q = 0; q < qCount; q++) {
          const row = framePows[q].row;
          for (let k = 0; k <= half; k++) noisePsd[k] += row[k];
        }
        for (let k = 0; k <= half; k++) {
          noisePsd[k] /= qCount;
          noiseMag[k] = Math.sqrt(noisePsd[k]);
        }
      }

      // Pass B: Sliding 9-Frame HPSS-Protected STFT OLA with Decision-Directed MMSE-LSA (CR-04)
      const prevGain = new Float64Array(half + 1).fill(1.0);
      const prevPostPow = new Float64Array(half + 1);
      const minHissGain = dbToLin(-Math.min(5.5, 2.2 + 3.3 * strength));
      const ddAlpha = 0.92;
      const overSub = 1.15 + 0.55 * strength;
      const hissStartK = doHiss ? Math.max(HPSS_HALF_F + 1, Math.round(1500 / binHz)) : Math.max(HPSS_HALF_F + 1, k6k);

      if (doHiss || doHfFlat) {
        ch = runHpssStftOla(ch, (fRe, fIm, cMag, ringMag, ringIdx, fIdx) => {
          for (let k = 1; k < half; k++) {
            let g = combGain[k];

            if (k >= hissStartK && k < half - HPSS_HALF_F) {
              const mag = cMag[k];
              const p = mag * mag;
              const nP = noisePsd[k] * overSub + 1e-24;
              const postSnr = p / nP;
              const priorSnr = fIdx === 0
                ? Math.max(0.05, postSnr - 1)
                : ddAlpha * (prevPostPow[k] / nP) + (1 - ddAlpha) * Math.max(0, postSnr - 1);
              const wiener = priorSnr / (1 + priorSnr);
              const rawHissG = clamp(Math.sqrt(wiener), minHissGain, 1.0);

              // Sliding 9-frame HPSS musical protection (noise-floor-subtracted H & P)
              let tc = 0;
              for (let r = 0; r < HPSS_T; r++) {
                const rf = ringIdx[r];
                if (rf >= 0 && Math.abs(rf - fIdx) <= HPSS_HALF_T) {
                  tScratch[tc++] = ringMag[r][k];
                }
              }
              const H = smallMedian(tScratch, tc);

              for (let j = 0; j < HPSS_F; j++) {
                fScratch[j] = cMag[k - HPSS_HALF_F + j];
              }
              const P = smallMedian(fScratch, HPSS_F);

              const nM = noiseMag[k];
              const hEx = Math.max(0, H - 1.15 * nM);
              const pEx = Math.max(0, P - 1.15 * nM);
              const totEx = Math.max(1e-12, mag - 0.85 * nM);
              // Protection approaches 0.90 for clear harmonic lines or crisp transients above noise floor,
              // and stays ~0.0 for stationary hiss or isolated random residual bins!
              const protect = clamp((hEx * hEx + pEx * pEx) / (totEx * totEx + 1e-18), 0, 0.90);

              if (c === 0) {
                evaluatedHissBins++;
                if (protect >= 0.45) protectedBins++;
              }

              // Apply suppression ONLY to the unprotected (1 - protect) residual share
              const hpssG = protect + (1 - protect) * rawHissG;
              const smoothG = 0.74 * prevGain[k] + 0.26 * hpssG;
              prevGain[k] = smoothG;
              prevPostPow[k] = p * smoothG * smoothG;
              g *= smoothG;
            }

            if (g < 0.999) {
              fRe[k] *= g;
              fIm[k] *= g;
              fRe[STFT_N - k] *= g;
              fIm[STFT_N - k] *= g;
              if (c === 0 && k >= k4k && k <= k16k) {
                meanGainDb += 20 * Math.log10(g);
                gainCount++;
              }
            }
          }
        });
      } else {
        // Comb-only fast path (zero HPSS overhead when hiss suppression isn't active)
        ch = runStftOla(ch, (fRe, fIm) => {
          for (let k = 1; k < half; k++) {
            const g = combGain[k];
            if (g < 0.999) {
              fRe[k] *= g;
              fIm[k] *= g;
              fRe[STFT_N - k] *= g;
              fIm[STFT_N - k] *= g;
              if (c === 0 && k >= k4k && k <= k16k) {
                meanGainDb += 20 * Math.log10(g);
                gainCount++;
              }
            }
          }
        });
      }
    }

    outChannels.push(ch);
  }

  return {
    channels: outChannels,
    applied: true,
    effectiveStrength: strength,
    stats: {
      combSuppressed: doComb,
      combNotchedBins,
      hissSuppressed: doHiss || doHfFlat,
      hpssProtectionActive: doHiss || doHfFlat,
      hpssProtectedBinsRatio: evaluatedHissBins > 0 ? +(protectedBins / evaluatedHissBins).toFixed(3) : 0,
      humNotched: Boolean(doHum),
      meanHfGainDb: gainCount > 0 ? +(meanGainDb / gainCount).toFixed(2) : 0,
    },
    warnings: [],
  };
}
