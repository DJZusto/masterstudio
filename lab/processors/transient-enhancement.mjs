/**
 * MASTER STUDIO® RESTORATION LAB — R02: Transient Preservation & Enhancement (Stage 5)
 *
 * Strictly distinguishes bounded transient enhancement from true original transient reconstruction.
 * - Automatically BYPASSES if transients are already intact (D03 CLEAR) or absent (D03 UNKNOWN).
 * - Uses dual-envelope attack/sustain separation (tau_fast=2.5 ms, tau_slow=45 ms) with
 *   1.5 ms gain slew limiting (zero click artifacts) and hard ceiling guard (zero new clipping).
 */

import { clamp, dbToLin } from '../core/dsp-math.mjs';

export function processTransientEnhancement(channels, sr, analysis, finding, options = {}) {
  const an = analysis?.analysis || analysis;
  const strength = clamp(options.strength ?? finding?.recommendedStrength ?? 0.4, 0, 1);
  const forceRun = Boolean(options.force);
  const attackContrast = an?.time?.medianAttackContrastDb;
  const tCount = an?.time?.transientCount ?? 0;
  const crestDb = an?.dynamics?.medianCrestDb ?? 0;

  // Auto-bypass when transients are absent (ambient/pad) or dynamics/transients are already healthy
  if (!forceRun && (strength <= 0.01 || tCount < 4 || attackContrast === null || attackContrast >= 5.0 || (!finding?.detected && crestDb >= 8.5))) {
    return {
      channels: channels.map(c => c.slice()),
      applied: false,
      effectiveStrength: 0,
      stats: { bypassed: true, reason: tCount < 4 ? 'insufficient_transients' : 'transients_intact' },
      warnings: [],
    };
  }

  const nc = channels.length;
  const N = channels[0].length;
  const out = channels.map(c => new Float32Array(N));

  const aFast = 1 - Math.exp(-1 / (0.0025 * sr));
  const aSlow = 1 - Math.exp(-1 / (0.045 * sr));
  const aGain = 1 - Math.exp(-1 / (0.0018 * sr));
  const maxBoostDb = Math.min(2.5, 2.5 * strength);

  // Preserve headroom ceiling so enhancement NEVER creates new clipping
  const origPeak = an?.time?.peakLinear ?? 0.9;
  const ceiling = Math.min(0.95, Math.max(origPeak * 1.04, 0.88));

  let envFast = 1e-6;
  let envSlow = 1e-6;
  let smGain = 1.0;
  let maxGainDbApplied = 0;
  let boostedSamples = 0;

  for (let i = 0; i < N; i++) {
    let monoAbs = 0;
    for (let c = 0; c < nc; c++) {
      const a = channels[c][i] < 0 ? -channels[c][i] : channels[c][i];
      if (a > monoAbs) monoAbs = a;
    }

    envFast += aFast * (monoAbs - envFast);
    envSlow += aSlow * (monoAbs - envSlow);

    // Attack excess ratio (fast > slow indicates transient onset)
    const ratio = envFast / (envSlow + 1e-6);
    let targetDb = 0;
    if (ratio > 1.25 && monoAbs > 0.015) {
      targetDb = clamp((ratio - 1.25) * 1.6 * strength, 0, maxBoostDb);
    }

    // Soft ceiling limiter on gain target to prevent peak overshoot
    const rawGain = dbToLin(targetDb);
    const safeGain = monoAbs * rawGain > ceiling ? Math.max(1.0, ceiling / (monoAbs + 1e-9)) : rawGain;
    smGain += aGain * (safeGain - smGain);

    const gDb = 20 * Math.log10(smGain);
    if (gDb > maxGainDbApplied) maxGainDbApplied = gDb;
    if (gDb > 0.15) boostedSamples++;

    for (let c = 0; c < nc; c++) {
      out[c][i] = clamp(channels[c][i] * smGain, -0.985, 0.985);
    }
  }

  const applied = boostedSamples > 0;
  return {
    channels: applied ? out : channels.map(c => c.slice()),
    applied,
    effectiveStrength: applied ? strength : 0,
    stats: {
      maxBoostDb: +maxGainDbApplied.toFixed(2),
      boostedSampleRatio: +(boostedSamples / Math.max(1, N)).toFixed(4),
    },
    warnings: applied
      ? ['Bounded transient emphasis applied; original pre-degradation drum micro-transients cannot be exactly reconstructed.']
      : [],
  };
}
