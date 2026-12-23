/**
 * MASTER STUDIO® RESTORATION LAB — R04: Stereo & Phase Stabilization (Stage 2, V0.2)
 *
 * Band-limited stereo & phase correction that preserves original stereo width while
 * resolving mono-cancellation, fractional inter-channel phase delay, and HF phase flutter:
 * - Sub/Low (< 120 Hz):
 *   * If inverted (subCorr < -0.25): polarity-align R low band to restore cancelled mono bass.
 *   * If decorrelated (-0.25 <= subCorr < 0.25): smoothly attenuate low-band Side channel.
 * - Low/Mid (< 600 Hz) Fractional Delay Alignment (V0.2 GCC-PHAT):
 *   * When consistent 0.30–4.50 ms inter-channel lag is verified across both halves of the track,
 *     aligns the lagging channel's < 600 Hz band via 4-point Catmull-Rom cubic interpolation
 *     with zero added latency and untouched HF stereo width!
 * - HF (4–12 kHz) Phase Flutter (D08a):
 *   * Fast 4 ms correlator + smooth polarity/Side stabilization ONLY during flipping frames.
 * - Localized Crest Guard (~20 ms lookahead + 4x True Peak <= -0.5 dBTP) prevents LUFS drop.
 */

import { DEFECT_THRESHOLDS } from '../config/thresholds.mjs';
import { LR4, clamp, applyLocalizedCrestGuard } from '../core/dsp-math.mjs';

/** 4-point Catmull-Rom cubic fractional-sample interpolation */
function sampleCatmullRom(buf, pos) {
  const N = buf.length;
  if (pos <= 0) return buf[0];
  if (pos >= N - 1) return buf[N - 1];
  const i = Math.floor(pos);
  const t = pos - i;
  const p0 = buf[Math.max(0, i - 1)];
  const p1 = buf[i];
  const p2 = buf[Math.min(N - 1, i + 1)];
  const p3 = buf[Math.min(N - 1, i + 2)];
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

export function processPhaseStabilization(channels, sr, analysis, finding, options = {}) {
  const strength = clamp(options.strength ?? finding?.recommendedStrength ?? 0.65, 0, 1);
  if (channels.length < 2 || strength <= 0.01) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: {}, warnings: [] };
  }

  const an = analysis?.analysis || analysis;
  const stereo = an?.stereo;
  const T7 = DEFECT_THRESHOLDS.d07;
  const subCorr = stereo?.bands?.sub?.correlation;
  const lowMidCorr = stereo?.bands?.lowMid?.correlation;
  const globalCorr = stereo?.correlation ?? 1;
  const monoLoss = stereo?.monoLossDb ?? 0;
  const hfStd = stereo?.hfFlutter?.corrStd ?? 0;
  const hfDiff = stereo?.hfFlutter?.frameDiffMean ?? 0;
  const sDel = stereo?.subDelay || { delaySamples: 0, delayMs: 0, confidence: 0, consistentHalves: false };
  const absDelayMs = Math.abs(sDel.delayMs);

  const needLowInvertFix = subCorr !== null && subCorr < T7.lowCorrSevere;
  const needDelayAlign =
    !needLowInvertFix &&
    sDel.consistentHalves &&
    absDelayMs >= T7.minDelayMs &&
    absDelayMs <= T7.maxDelayMs &&
    sDel.confidence >= T7.minDelayConf &&
    (((subCorr !== null && subCorr < 0.96) && (lowMidCorr !== null && lowMidCorr < 0.65)) || monoLoss < -1.8);
  const needLowSideTrim = !needLowInvertFix && !needDelayAlign && ((subCorr !== null && subCorr < T7.lowCorrWarn) || monoLoss < T7.monoLossWarnDb);
  const needHfFlutterFix = hfStd >= 0.24 && hfDiff >= 0.18;

  if (!needLowInvertFix && !needDelayAlign && !needLowSideTrim && !needHfFlutterFix) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: { bypassed: true }, warnings: [] };
  }

  let inL = channels[0];
  let inR = channels[1];
  const N = inL.length;
  let delayAlignedMs = 0;

  // Stage 2A (V0.2): Sub/Low-Mid (< 600 Hz) Fractional Delay Alignment via Catmull-Rom
  if (needDelayAlign) {
    const shiftSamples = sDel.delaySamples * clamp(0.75 + 0.25 * strength, 0.5, 1.0);
    const absShift = Math.abs(shiftSamples);
    if (absShift >= 0.5 && absShift < N * 0.05) {
      const lpL = new LR4('lp', 600, sr);
      const hpL = new LR4('hp', 600, sr);
      const lpR = new LR4('lp', 600, sr);
      const hpR = new LR4('hp', 600, sr);
      const loL = new Float32Array(N);
      const hiL = new Float32Array(N);
      const loR = new Float32Array(N);
      const hiR = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        loL[i] = lpL.step(inL[i]);
        hiL[i] = hpL.step(inL[i]);
        loR[i] = lpR.step(inR[i]);
        hiR[i] = hpR.step(inR[i]);
      }

      const alignedL = new Float32Array(N);
      const alignedR = new Float32Array(N);
      const tailFade = Math.max(16, Math.round(sr * 0.01));

      if (shiftSamples > 0) {
        // R lags behind L -> advance R low/mid band by +shiftSamples
        for (let i = 0; i < N; i++) {
          const pos = i + shiftSamples;
          let rLo = pos < N - 1 ? sampleCatmullRom(loR, pos) : 0;
          if (pos > N - tailFade && pos < N - 1) {
            rLo *= clamp((N - 1 - pos) / tailFade, 0, 1);
          }
          alignedL[i] = loL[i] + hiL[i];
          alignedR[i] = rLo + hiR[i];
        }
      } else {
        // L lags behind R -> advance L low/mid band by +absShift
        for (let i = 0; i < N; i++) {
          const pos = i + absShift;
          let lLo = pos < N - 1 ? sampleCatmullRom(loL, pos) : 0;
          if (pos > N - tailFade && pos < N - 1) {
            lLo *= clamp((N - 1 - pos) / tailFade, 0, 1);
          }
          alignedL[i] = lLo + hiL[i];
          alignedR[i] = loR[i] + hiR[i];
        }
      }
      inL = alignedL;
      inR = alignedR;
      delayAlignedMs = +((shiftSamples * 1000) / sr).toFixed(3);
    }
  }

  let outL = new Float32Array(N);
  let outR = new Float32Array(N);
  let hfDampFrames = 0;

  // Stage 2B: Sub Polarity / Side Trim + HF Phase Flutter Stabilization
  if (needLowInvertFix || needLowSideTrim || needHfFlutterFix) {
    const lp120L = new LR4('lp', 120, sr);
    const hp120L = new LR4('hp', 120, sr);
    const lp120R = new LR4('lp', 120, sr);
    const hp120R = new LR4('hp', 120, sr);

    const lp4kL = new LR4('lp', 4000, sr);
    const hp4kL = new LR4('hp', 4000, sr);
    const lp4kR = new LR4('lp', 4000, sr);
    const hp4kR = new LR4('hp', 4000, sr);

    const alphaCorr = 1 - Math.exp(-1 / (0.004 * sr));
    const alphaGain = 1 - Math.exp(-1 / (0.005 * sr));
    let eLL = 1e-9;
    let eRR = 1e-9;
    let eLR = 1e-9;
    let hfSideGain = 1.0;
    let hfInvSmooth = 0.0;

    const lowSideScale = needLowSideTrim ? (1 - 0.80 * strength) : 1.0;
    const invBlend = needLowInvertFix ? clamp(strength * 1.15, 0.5, 1.0) : 0;
    const hfMaxDamp = 0.72 * strength;

    for (let i = 0; i < N; i++) {
      const l = inL[i];
      const r = inR[i];

      let loL = lp120L.step(l);
      let loR = lp120R.step(r);
      const restL = hp120L.step(l);
      const restR = hp120R.step(r);

      const midL = lp4kL.step(restL);
      const midR = lp4kR.step(restR);
      let hiL = hp4kL.step(restL);
      let hiR = hp4kR.step(restR);

      if (needLowInvertFix) {
        const alignedR = (1 - invBlend) * loR + invBlend * (-loR);
        const mLo = 0.5 * (loL + alignedR);
        const sLo = 0.5 * (loL - alignedR) * (1 - 0.5 * invBlend);
        loL = mLo + sLo;
        loR = mLo - sLo;
      } else if (needLowSideTrim) {
        const mLo = 0.5 * (loL + loR);
        const sLo = 0.5 * (loL - loR) * lowSideScale;
        loL = mLo + sLo;
        loR = mLo - sLo;
      }

      if (needHfFlutterFix) {
        eLL += alphaCorr * (hiL * hiL - eLL);
        eRR += alphaCorr * (hiR * hiR - eRR);
        eLR += alphaCorr * (hiL * hiR - eLR);
        const denom = Math.sqrt(eLL * eRR);
        const instCorr = denom > 1e-10 ? clamp(eLR / denom, -1, 1) : 1;
        const targetInv = instCorr < -0.05
          ? clamp((-instCorr) * (0.75 + 0.45 * strength), 0, 0.96)
          : 0;
        hfInvSmooth += alphaGain * (targetInv - hfInvSmooth);
        const alignedHiR = hiR * (1 - 2 * hfInvSmooth);
        const targetGain = instCorr < 0.35
          ? 1 - hfMaxDamp * clamp((0.35 - instCorr) / 1.1, 0, 1)
          : 1.0;
        hfSideGain += alphaGain * (targetGain - hfSideGain);
        if (hfSideGain < 0.92 || hfInvSmooth > 0.1) hfDampFrames++;
        const mHi = 0.5 * (hiL + alignedHiR);
        const sHi = 0.5 * (hiL - alignedHiR) * hfSideGain;
        hiL = mHi + sHi;
        hiR = mHi - sHi;
      }

      outL[i] = loL + midL + hiL;
      outR[i] = loR + midR + hiR;
    }
  } else {
    outL = inL;
    outR = inR;
  }

  let globalInvertApplied = false;
  if (globalCorr < -0.5 && !needLowInvertFix) {
    for (let i = 0; i < N; i++) outR[i] = -outR[i];
    globalInvertApplied = true;
  }

  // V0.2: Localized ~20 ms lookahead crest guard + 4x True Peak check (no whole-track LUFS drop!)
  const out = [outL, outR];
  const crestGuard = applyLocalizedCrestGuard(out, sr, -0.5);

  return {
    channels: out,
    applied: true,
    effectiveStrength: strength,
    stats: {
      lowPolarityFixed: needLowInvertFix,
      fractionalDelayAligned: Math.abs(delayAlignedMs) > 0,
      delayAlignedMs,
      lowSideTrimmed: needLowSideTrim,
      hfFlutterStabilized: needHfFlutterFix,
      hfDampedSampleRatio: +(hfDampFrames / Math.max(1, N)).toFixed(3),
      globalInvertApplied,
      headroomTrimDb: crestGuard.maxAttenDb,
      crestGuardApplied: crestGuard.applied,
      truePeakAfterDbtp: crestGuard.truePeakAfterDbtp,
    },
    warnings: [],
  };
}
