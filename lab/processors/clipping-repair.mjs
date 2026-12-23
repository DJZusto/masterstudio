/**
 * MASTER STUDIO® RESTORATION LAB — R05: Clipping Analysis & Limited Repair (Stage 1, V0.2)
 *
 * Must run BEFORE any IIR/STFT phase-rotating filter (CR-01).
 * Capabilities & strict honesty boundaries:
 * - Short clipped runs (<= 6 samples): C1-continuous Cubic Hermite bridge anchored on clean edges.
 * - Medium clipped runs (7 .. 1.50 ms): Forward–Backward Autoregressive (AR, Levinson-Durbin
 *   order 8–12) prediction anchored on 32–72 clean neighboring samples with raised-cosine crossfade,
 *   falling back gracefully to Cubic Hermite if AR poles are unstable.
 * - Severe clipped runs (> 1.50 ms): NEVER interpolated (marked irreversible).
 * - Isolated 1–3 sample impulsive step clicks (D10): boundary-anchored cubic bridge.
 * - Localized Crest Guard (~20 ms lookahead + 4x True Peak verify <= -0.5 dBTP) instead of
 *   whole-track volume trim, preserving original LUFS-I cleanly.
 */

import { DEFECT_THRESHOLDS } from '../config/thresholds.mjs';
import { clamp, solveLevinsonDurbin, applyLocalizedCrestGuard } from '../core/dsp-math.mjs';

function cubicHermiteBridge(x, start, end, maxOvershoot = 1.32) {
  const N = x.length;
  const i0 = start - 1;
  const i1 = end; // first clean sample after run
  if (i0 < 1 || i1 >= N - 1) return false;
  const y0 = x[i0];
  const y1 = x[i1];
  const m0 = x[i0] - x[i0 - 1];
  const m1 = x[i1 + 1] - x[i1];
  const span = i1 - i0;
  if (span < 2) return false;

  const s0 = clamp(m0 * span, -2.5, 2.5);
  const s1 = clamp(m1 * span, -2.5, 2.5);

  for (let i = start; i < end; i++) {
    const t = (i - i0) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const v = h00 * y0 + h10 * s0 + h01 * y1 + h11 * s1;
    x[i] = clamp(v, -maxOvershoot, maxOvershoot);
  }
  return true;
}

/**
 * Forward-Backward Autoregressive (AR) interpolation for medium clipped runs (> 6 samples).
 * Uses clean left & right context windows to solve joint Yule-Walker equations via Levinson-Durbin.
 */
function arForwardBackwardBridge(x, start, end, maxOvershoot = 1.35) {
  const N = x.length;
  const runLen = end - start;
  const order = clamp(Math.round(runLen * 0.75), 8, 12);
  const ctxLen = clamp(runLen * 4, 32, 72);

  if (start < ctxLen || end + ctxLen > N || runLen < 4) return false;

  // Estimate joint autocorrelation from clean left [start-ctxLen..start-1] and right [end..end+ctxLen-1]
  const r = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++) {
    let acc = 0;
    const lEnd = start - lag;
    for (let i = start - ctxLen; i < lEnd; i++) acc += x[i] * x[i + lag];
    const rEnd = end + ctxLen - lag;
    for (let i = end; i < rEnd; i++) acc += x[i] * x[i + lag];
    r[lag] = acc;
  }

  const ld = solveLevinsonDurbin(r, order);
  if (!ld.stable) return false;
  const a = ld.a;

  // Forward prediction from left clean samples
  const fwd = new Float64Array(order + runLen);
  for (let k = 0; k < order; k++) fwd[k] = x[start - order + k];
  for (let k = 0; k < runLen; k++) {
    let pred = 0;
    for (let m = 1; m <= order; m++) pred -= a[m] * fwd[order + k - m];
    if (!Number.isFinite(pred) || Math.abs(pred) > maxOvershoot * 1.45) return false;
    fwd[order + k] = pred;
  }

  // Backward prediction from right clean samples
  const bwd = new Float64Array(order + runLen);
  for (let k = 0; k < order; k++) bwd[runLen + k] = x[end + k];
  for (let k = runLen - 1; k >= 0; k--) {
    let pred = 0;
    for (let m = 1; m <= order; m++) pred -= a[m] * bwd[k + m];
    if (!Number.isFinite(pred) || Math.abs(pred) > maxOvershoot * 1.45) return false;
    bwd[k] = pred;
  }

  // Determine rail polarity so reconstruction remains physically consistent with clipped crest
  let railSign = 0;
  for (let i = start; i < end; i++) railSign += x[i];
  railSign = railSign >= 0 ? 1 : -1;
  const railAbs = Math.max(Math.abs(x[start]), Math.abs(x[end - 1])) * 0.85;

  // Raised-cosine crossfade between forward and backward AR predictions
  for (let k = 0; k < runLen; k++) {
    const t = (k + 1) / (runLen + 1);
    const wFwd = 0.5 * (1 + Math.cos(Math.PI * t));
    let v = wFwd * fwd[order + k] + (1 - wFwd) * bwd[k];
    // Prevent wild polarity inversion inside a same-sign clipped crest
    if (v * railSign < railAbs * 0.5) return false;
    x[start + k] = clamp(v, -maxOvershoot, maxOvershoot);
  }
  return true;
}

export function processClippingRepair(channels, sr, analysis, finding, options = {}) {
  const an = analysis?.analysis || analysis;
  const strength = clamp(options.strength ?? finding?.recommendedStrength ?? 0.6, 0, 1);
  const repairClicks = options.repairClicks !== false;
  if (strength <= 0.01) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: {}, warnings: [] };
  }

  const clipCfg = DEFECT_THRESHOLDS.d09;
  const discCfg = DEFECT_THRESHOLDS.d10;
  const shortMax = Math.max(4, Math.round((clipCfg.shortMaxMs / 1000) * sr));
  const mediumMax = Math.max(shortMax + 4, Math.round((clipCfg.mediumMaxMs / 1000) * sr));
  const maxOvershoot = 1.0 + 0.38 * strength;

  const out = channels.map(c => c.slice());
  let repairedRuns = 0;
  let arRepairedRuns = 0;
  let cubicRepairedRuns = 0;
  let skippedSevereRuns = 0;
  let repairedClicks = 0;
  let maxReconstructed = 0;

  // 1. Repair short & medium clip runs (never mutate severe > 1.50 ms runs)
  const doClip = !finding || finding.defectId === 'D09' || (an?.time?.clipping?.totalRuns >= clipCfg.minRunsToDetect);
  if (doClip) {
    const peak = an?.time?.peakLinear ?? 1.0;
    const flatGate = peak > 0.50 ? peak * 0.995 : 2.0;

    for (let c = 0; c < out.length; c++) {
      const x = out[c];
      const N = x.length;
      let runStart = -1;
      let runLen = 0;

      const handleRun = () => {
        if (runLen >= clipCfg.minRunLength) {
          if (runLen <= mediumMax) {
            const origSlice = x.slice(runStart, runStart + runLen);
            let ok = false;
            let usedAr = false;
            // Use Forward-Backward AR for runs > 6 samples; fallback to Cubic Hermite if unstable
            if (runLen > 6) {
              ok = arForwardBackwardBridge(x, runStart, runStart + runLen, maxOvershoot);
              usedAr = ok;
            }
            if (!ok) {
              // Restore slice before cubic fallback
              for (let k = 0; k < runLen; k++) x[runStart + k] = origSlice[k];
              ok = cubicHermiteBridge(x, runStart, runStart + runLen, maxOvershoot);
            }
            if (ok) {
              for (let k = 0; k < runLen; k++) {
                const blended = origSlice[k] + (x[runStart + k] - origSlice[k]) * strength;
                x[runStart + k] = blended;
                const a = Math.abs(blended);
                if (a > maxReconstructed) maxReconstructed = a;
              }
              repairedRuns++;
              if (usedAr) arRepairedRuns++;
              else cubicRepairedRuns++;
            }
          } else {
            skippedSevereRuns++;
          }
        }
        runStart = -1;
        runLen = 0;
      };

      for (let i = 0; i < N; i++) {
        const v = x[i];
        const a = v < 0 ? -v : v;
        const isRail = a >= clipCfg.railThreshold;
        const isFlat = !isRail && a >= flatGate && i > 0 && Math.abs(v - x[i - 1]) < 1.5e-5;
        if (isRail || isFlat) {
          if (runStart < 0) {
            runStart = isFlat ? Math.max(0, i - 1) : i;
            runLen = isFlat ? 2 : 1;
          } else {
            runLen++;
          }
        } else if (runLen > 0) {
          handleRun();
        }
      }
      if (runLen > 0) handleRun();
    }
  }

  // 2. Repair isolated 1-3 sample impulsive step clicks (D10)
  if (repairClicks && (!finding || finding.defectId === 'D10' || (an?.time?.discontinuities?.count >= discCfg.minClickCount))) {
    const winLen = Math.max(64, Math.round(sr * 0.01));
    for (let c = 0; c < out.length; c++) {
      const x = out[c];
      const N = x.length;
      for (let wStart = 3; wStart < N - 3; wStart += winLen) {
        const wEnd = Math.min(N - 3, wStart + winLen);
        let d2Sum = 0;
        let localMaxD2 = 0;
        let idx = -1;
        for (let i = wStart; i < wEnd; i++) {
          const d2 = Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]);
          d2Sum += d2 * d2;
          if (d2 > localMaxD2) { localMaxD2 = d2; idx = i; }
        }
        const d2Rms = Math.sqrt(d2Sum / Math.max(1, wEnd - wStart));
        if (idx >= 3 && d2Rms > 1e-6 && localMaxD2 > d2Rms * discCfg.spikeFactor) {
          const stepJump = Math.max(Math.abs(x[idx] - x[idx - 1]), Math.abs(x[idx - 1] - x[idx - 2]));
          if (stepJump >= discCfg.minStepDelta) {
            let neighborHigh = 0;
            for (let k = Math.max(2, idx - 12); k <= Math.min(N - 2, idx + 12); k++) {
              if (Math.abs(k - idx) <= 2) continue;
              if (Math.abs(x[k] - 2 * x[k - 1] + x[k - 2]) > localMaxD2 * 0.45) neighborHigh++;
            }
            if (neighborHigh <= 2) {
              const s = Math.max(2, idx - 1);
              const e = Math.min(N - 2, idx + 2);
              if (cubicHermiteBridge(x, s, e, 0.99)) {
                repairedClicks++;
              }
            }
          }
        }
      }
    }
  }

  const applied = repairedRuns > 0 || repairedClicks > 0;
  let crestGuard = { applied: false, maxAttenDb: 0, truePeakBeforeDbtp: null, truePeakAfterDbtp: null };
  if (applied) {
    // V0.2: Localized ~20 ms lookahead crest guard + 4x True Peak check (preserves track LUFS-I!)
    crestGuard = applyLocalizedCrestGuard(out, sr, -0.5);
  }

  const warnings = [];
  if (skippedSevereRuns > 0) {
    warnings.push(`Skipped ${skippedSevereRuns} severe clipped run(s) (> ${clipCfg.mediumMaxMs} ms) due to irreversible information loss.`);
  }

  return {
    channels: applied ? out : channels.map(c => c.slice()),
    applied,
    effectiveStrength: applied ? strength : 0,
    stats: {
      repairedRuns,
      arRepairedRuns,
      cubicRepairedRuns,
      skippedSevereRuns,
      repairedClicks,
      maxReconstructedLinear: +maxReconstructed.toFixed(4),
      headroomTrimDb: crestGuard.maxAttenDb,
      crestGuardApplied: crestGuard.applied,
      truePeakAfterDbtp: crestGuard.truePeakAfterDbtp,
    },
    warnings,
  };
}
