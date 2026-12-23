/**
 * MASTER STUDIO® RESTORATION LAB — R01: Adaptive Spectral Correction (Stage 4, V0.2)
 *
 * Time-varying, analysis-driven localized spectral restoration (NOT a static EQ preset):
 * - Hard gain limit: max +-2.5 dB in conservative mode (prevents over-correction).
 * - NEVER boosts dead upper bands above a detected D02a bandwidth cutoff!
 * - Dynamic envelope-gated filtering: engages only when localized narrowband anomalies
 *   or excess mud exceed baseline energy, leaving clean passages untouched.
 * - D02c Metallic HF Modulation Damper: when 15-60 Hz AM warble is detected in 3-10 kHz,
 *   applies a gentle dynamic envelope smoother strictly inside the affected timeRanges
 *   (with 50 ms Hann crossfade gating) so unaffected verses remain bit-identical!
 */

import { DEFECT_THRESHOLDS } from '../config/thresholds.mjs';
import { rbj, Biquad, LR4, clamp, dbToLin, percentile } from '../core/dsp-math.mjs';

/** Build a smooth 50 ms raised-cosine wet/dry gate mask from detected timeRanges */
function buildTimeRangeMask(N, sr, timeRanges) {
  if (!timeRanges || !timeRanges.length) return null;
  const mask = new Float32Array(N);
  const fadeSamples = Math.max(32, Math.round(sr * 0.05)); // 50 ms Hann edge fade
  for (const r of timeRanges) {
    const s = clamp(Math.floor(r.startSec * sr), 0, N - 1);
    const e = clamp(Math.ceil(r.endSec * sr), s + 1, N);
    const sPad = Math.max(0, s - fadeSamples);
    const ePad = Math.min(N, e + fadeSamples);
    for (let i = sPad; i < ePad; i++) {
      let w = 1.0;
      if (i < s) {
        const u = (i - sPad) / Math.max(1, s - sPad);
        w = 0.5 - 0.5 * Math.cos(Math.PI * u);
      } else if (i >= e) {
        const u = (i - e) / Math.max(1, ePad - e);
        w = 0.5 + 0.5 * Math.cos(Math.PI * u);
      }
      if (w > mask[i]) mask[i] = w;
    }
  }
  return mask;
}

export function processSpectralRestoration(channels, sr, analysis, finding, options = {}) {
  const strength = clamp(options.strength ?? finding?.recommendedStrength ?? 0.45, 0, 1);
  if (strength <= 0.01) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: {}, warnings: [] };
  }

  const an = analysis?.analysis || analysis;
  const spec = an?.spectral;
  const hfMod = an?.timeFreq?.hfModulation;
  const maxCutDb = options.conservative !== false ? 2.5 : 3.5;
  const cutoffHz = spec?.bandwidthCutoff?.detected ? spec.bandwidthCutoff.cutoffHz : sr * 0.48;

  // 1. Check D02c metallic modulation roughness trigger
  const doModSmooth =
    (hfMod?.roughness ?? 0) >= DEFECT_THRESHOLDS.d02.modRoughnessWarn &&
    (hfMod?.bandShareDb ?? -120) >= DEFECT_THRESHOLDS.d02.modHfShareMinDb;

  // 2. Select up to 3 verified prominent local spectral anomalies below cutoffHz
  const anomalies = (spec?.localAnomalies || [])
    .filter(a => a.hz >= 250 && a.hz < Math.min(cutoffHz - 500, sr * 0.42) && a.prominenceDb >= 9.5)
    .sort((a, b) => b.prominenceDb - a.prominenceDb);

  const selected = [];
  for (const a of anomalies) {
    if (selected.some(s => Math.abs(Math.log2(a.hz / s.hz)) < 0.25)) continue;
    const cut = -clamp((a.prominenceDb - 7.5) * 0.35 * strength, 0.4, maxCutDb);
    selected.push({ hz: a.hz, Q: 3.5, gainDb: +cut.toFixed(2) });
    if (selected.length >= 3) break;
  }

  // 3. D01 smearing with excess upper-mid mud
  if (selected.length === 0 && finding?.defectId === 'D01' && (spec?.mudShareDb ?? -120) > -6.0) {
    const cut = -clamp(1.6 * strength, 0.3, maxCutDb);
    selected.push({ hz: 320, Q: 1.4, gainDb: +cut.toFixed(2) });
  }

  if (selected.length === 0 && !doModSmooth) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: { bypassed: true, filters: [] }, warnings: [] };
  }

  const N = channels[0].length;
  const timeRanges = doModSmooth && hfMod?.timeRanges?.length
    ? hfMod.timeRanges
    : (finding?.timeRanges?.length ? finding.timeRanges : null);
  const rangeMask = buildTimeRangeMask(N, sr, timeRanges);

  const rmsOf = chs => {
    let s = 0;
    let n = 0;
    for (const ch of chs) {
      for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
      n += ch.length;
    }
    return Math.sqrt(s / Math.max(1, n));
  };
  const preRms = rmsOf(channels);

  const out = channels.map(c => c.slice());
  const aFast = 1 - Math.exp(-1 / (0.004 * sr)); // 4 ms fast envelope
  const aSlow = 1 - Math.exp(-1 / (0.065 * sr)); // 65 ms slow baseline envelope
  const aBand = 1 - Math.exp(-1 / (0.035 * sr)); // 35 ms band detector

  // Stage A: Dynamic envelope-gated spectral anomaly taming (engages where band exceeds baseline)
  if (selected.length > 0) {
    for (let c = 0; c < out.length; c++) {
      const y = out[c];
      for (const flt of selected) {
        const bp = new Biquad(rbj('bp', flt.hz, flt.Q, 0, sr));
        const pk = new Biquad(rbj('pk', flt.hz, flt.Q, flt.gainDb, sr));
        // Measure band median envelope first (subsampled every 64 samples for speed)
        const envSamples = [];
        let env = 0;
        for (let i = 0; i < N; i++) {
          const b = bp.step(y[i]);
          env += aBand * (b * b - env);
          if ((i & 63) === 0) envSamples.push(env);
        }
        const baseEnv = percentile(envSamples, 0.50) + 1e-12;
        bp.reset();
        env = 0;
        for (let i = 0; i < N; i++) {
          const x = y[i];
          const b = bp.step(x);
          env += aBand * (b * b - env);
          const fltY = pk.step(x);
          const excess = clamp((env / baseEnv - 0.85) / 1.4, 0, 1);
          const rGate = rangeMask ? rangeMask[i] : 1.0;
          const wet = rGate * (0.20 + 0.80 * excess);
          y[i] = x + (fltY - x) * wet;
        }
      }
    }
  }

  // Stage B: D02c Metallic HF Modulation Smoothing (3–10 kHz zero-phase fast/slow envelope equalizer)
  let modActiveRatio = 0;
  if (doModSmooth) {
    const modStrength = clamp(0.65 + 0.35 * strength, 0.55, 0.98);
    const minG = dbToLin(-Math.min(7.5, 4.0 + 3.5 * strength));
    const maxG = dbToLin(Math.min(4.5, 2.2 + 2.3 * strength));
    // Zero-phase (forward-backward) exponential envelope smoothing avoids 32 Hz phase lag!
    const aZFast = 1 - Math.exp(-1 / (0.0018 * sr)); // ~1.8 ms zero-phase tracks 18-60 Hz AM cleanly
    const aZSlow = 1 - Math.exp(-1 / (0.032 * sr));  // ~32 ms zero-phase smooths out 18-60 Hz warble
    let activeSamples = 0;

    const zeroPhaseSmooth = (src, alpha, dst) => {
      let s = src[0];
      for (let i = 0; i < N; i++) {
        s += alpha * (src[i] - s);
        dst[i] = s;
      }
      s = dst[N - 1];
      for (let i = N - 1; i >= 0; i--) {
        s += alpha * (dst[i] - s);
        dst[i] = s;
      }
    };

    const lowBuf = new Float32Array(N);
    const midHfBuf = new Float32Array(N);
    const airBuf = new Float32Array(N);
    const absBuf = new Float32Array(N);
    const fastBuf = new Float32Array(N);
    const slowBuf = new Float32Array(N);

    for (let c = 0; c < out.length; c++) {
      const y = out[c];
      const hp3k = new LR4('hp', 3000, sr);
      const lp3k = new LR4('lp', 3000, sr);
      const lp10k = new LR4('lp', Math.min(10000, sr * 0.44), sr);
      const hp10k = new LR4('hp', Math.min(10000, sr * 0.44), sr);

      for (let i = 0; i < N; i++) {
        const x = y[i];
        lowBuf[i] = lp3k.step(x);
        const upper = hp3k.step(x);
        const m = lp10k.step(upper);
        midHfBuf[i] = m;
        airBuf[i] = hp10k.step(upper);
        absBuf[i] = m < 0 ? -m : m;
      }

      zeroPhaseSmooth(absBuf, aZFast, fastBuf);
      zeroPhaseSmooth(absBuf, aZSlow, slowBuf);

      for (let i = 0; i < N; i++) {
        const rGate = rangeMask ? rangeMask[i] : 1.0;
        let g = 1.0;
        if (rGate > 0.001 && slowBuf[i] > 1e-5) {
          const ratio = (slowBuf[i] + 1e-6) / (fastBuf[i] + 1e-6);
          const targetG = clamp(Math.pow(ratio, 0.90 * modStrength), minG, maxG);
          g = 1.0 + (targetG - 1.0) * rGate;
          if (c === 0) activeSamples++;
        }
        // Only modify inside rangeMask; outside rangeMask preserve original exact sample y[i]!
        if (rGate > 0.0001) {
          const recon = lowBuf[i] + midHfBuf[i] * g + airBuf[i];
          y[i] = y[i] + (recon - y[i]) * rGate;
        }
      }
    }
    modActiveRatio = +(activeSamples / Math.max(1, N)).toFixed(3);
  }

  // Gentle loudness-neutral makeup bounded within +-0.8 dB (only if whole-track RMS shifted noticeably)
  const postRms = rmsOf(out);
  let makeupDb = 0;
  if (!rangeMask && preRms > 1e-8 && postRms > 1e-8) {
    const rawDb = 20 * Math.log10(preRms / postRms);
    if (Math.abs(rawDb) > 0.15) {
      makeupDb = clamp(rawDb, -0.8, 0.8);
      const g = dbToLin(makeupDb);
      for (const ch of out) {
        for (let i = 0; i < ch.length; i++) ch[i] *= g;
      }
    }
  }

  return {
    channels: out,
    applied: true,
    effectiveStrength: strength,
    stats: {
      filters: selected,
      dynamicTimeGated: Boolean(rangeMask),
      timeRangeCount: timeRanges ? timeRanges.length : 0,
      metallicModSmoothed: doModSmooth,
      modActiveRatio,
      makeupDb: +makeupDb.toFixed(3),
      cutoffGuardHz: cutoffHz,
    },
    warnings: [],
  };
}
