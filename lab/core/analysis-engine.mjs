/**
 * MASTER STUDIO® RESTORATION LAB — Multi-Domain Analysis Engine
 *
 * Orchestrates Stage 0 (Validation) and all 5 analysis domains:
 *   Time · Spectral (Dual-Res) · Time-Frequency (HPSS / Pre-Echo) · Stereo · Dynamic
 * Strictly read-only: never modifies input buffers.
 */

import { ANALYSIS_CONFIG } from '../config/thresholds.mjs';
import { validateSignal } from './signal-validator.mjs';
import { analyzeTimeDomain } from '../analysis/time-analysis.mjs';
import { analyzeSpectrum } from '../analysis/spectral-analysis.mjs';
import { analyzeTimeFrequency } from '../analysis/tf-analysis.mjs';
import { analyzeStereo } from '../analysis/stereo-analysis.mjs';
import { analyzeDynamics } from '../analysis/dynamic-analysis.mjs';

export function analyzeAudio(input) {
  const t0 = performance.now();
  const validation = validateSignal(input);
  if (!validation.valid) {
    return {
      ok: false,
      engineVersion: ANALYSIS_CONFIG.version,
      validation,
      analysis: null,
      timingMs: +(performance.now() - t0).toFixed(2),
    };
  }

  const { channels, sampleRate, label = 'unnamed' } = input;
  const time = analyzeTimeDomain(channels, sampleRate);
  const spectralRaw = analyzeSpectrum(channels, sampleRate);
  const hpssFrames = spectralRaw._hpssFrames;
  const { _hpssFrames, ...spectral } = spectralRaw;
  const timeFreq = analyzeTimeFrequency(channels, sampleRate, hpssFrames);
  const stereo = analyzeStereo(channels, sampleRate);
  const dynamics = analyzeDynamics(channels, sampleRate, time.segments);

  const elapsedMs = +(performance.now() - t0).toFixed(2);
  return {
    ok: true,
    label,
    engineVersion: ANALYSIS_CONFIG.version,
    config: {
      stftLong: ANALYSIS_CONFIG.stftLong,
      stftShort: ANALYSIS_CONFIG.stftShort,
      hpss: ANALYSIS_CONFIG.hpss,
      confidenceKind: ANALYSIS_CONFIG.confidenceKind,
    },
    validation,
    analysis: {
      time,
      spectral,
      timeFreq,
      stereo,
      dynamics,
    },
    timingMs: elapsedMs,
  };
}
