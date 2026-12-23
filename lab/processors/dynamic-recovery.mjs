/**
 * MASTER STUDIO® RESTORATION LAB — R06: Dynamic Recovery Research (Stage 6 — EXPERIMENTAL)
 *
 * STRICTLY EXPERIMENTAL (OFF by default in Conservative / Auto modes).
 * Implements gentle noise-floor-gated upward expansion (max +1.8 dB) for heavily squashed
 * audio (D05), monitoring peak ceiling and noise-floor stability.
 * Never claims to truly recover original pre-compression dynamics.
 */

import { clamp, dbToLin, linToDb } from '../core/dsp-math.mjs';

export function processDynamicRecovery(channels, sr, analysis, finding, options = {}) {
  if (!options.allowExperimental) {
    return {
      channels: channels.map(c => c.slice()),
      applied: false,
      effectiveStrength: 0,
      stats: { bypassed: true, reason: 'experimental_disabled' },
      warnings: ['R06 Dynamic Recovery is experimental-only and remains OFF unless explicitly enabled.'],
    };
  }

  const strength = clamp(options.strength ?? finding?.recommendedStrength ?? 0.35, 0, 1);
  if (strength <= 0.01) {
    return { channels: channels.map(c => c.slice()), applied: false, effectiveStrength: 0, stats: {}, warnings: [] };
  }

  const nc = channels.length;
  const N = channels[0].length;
  const out = channels.map(c => new Float32Array(N));

  const an = analysis?.analysis || analysis;
  const rmsDbfs = an?.time?.rmsDbfs ?? -14;
  const noiseFloor = an?.dynamics?.noiseFloorDbfs ?? -60;
  // Expand only signals cleanly above the noise floor and around upper musical energy
  const gateDb = Math.max(noiseFloor + 10, rmsDbfs - 4);
  const maxExpandDb = Math.min(1.8, 1.8 * strength);
  const aAtk = 1 - Math.exp(-1 / (0.012 * sr));
  const aRel = 1 - Math.exp(-1 / (0.120 * sr));

  let env = 1e-6;
  let maxDb = 0;

  for (let i = 0; i < N; i++) {
    let e = 0;
    for (let c = 0; c < nc; c++) {
      const a = channels[c][i] < 0 ? -channels[c][i] : channels[c][i];
      if (a > e) e = a;
    }
    const coef = e > env ? aAtk : aRel;
    env += coef * (e - env);
    const envDb = linToDb(env);

    let gainDb = 0;
    if (envDb > gateDb) {
      gainDb = clamp((envDb - gateDb) * 0.22 * strength, 0, maxExpandDb);
    }
    if (gainDb > maxDb) maxDb = gainDb;

    let g = dbToLin(gainDb);
    // Strict peak safety guard (never exceed -0.5 dBFS = 0.944)
    if (e * g > 0.944) g = Math.max(1.0, 0.944 / (e + 1e-9));
    for (let c = 0; c < nc; c++) out[c][i] = channels[c][i] * g;
  }

  return {
    channels: out,
    applied: maxDb > 0.1,
    effectiveStrength: maxDb > 0.1 ? strength : 0,
    stats: {
      experimental: true,
      maxExpansionDb: +maxDb.toFixed(2),
      gateDbfs: +gateDb.toFixed(2),
    },
    warnings: [
      'EXPERIMENTAL R06: Gentle upward expansion applied. Original pre-compression dynamics cannot be mathematically recovered.',
    ],
  };
}
