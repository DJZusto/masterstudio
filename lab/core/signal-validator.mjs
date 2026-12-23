/**
 * MASTER STUDIO® RESTORATION LAB — Signal Validation (Stage 0)
 *
 * Strictly read-only. Never mutates input buffers, never resamples or converts channels.
 */

import { ANALYSIS_CONFIG } from '../config/thresholds.mjs';
import { linToDb } from './dsp-math.mjs';

export function validateSignal(input) {
  const cfg = ANALYSIS_CONFIG.validation;
  const errors = [];
  const warnings = [];

  if (!input || !Array.isArray(input.channels) || input.channels.length === 0) {
    return { valid: false, errors: ['Missing or empty channels array'], warnings, metadata: null };
  }

  const { channels, sampleRate } = input;
  if (!Number.isFinite(sampleRate) || sampleRate < cfg.minSampleRate || sampleRate > cfg.maxSampleRate) {
    errors.push(`Unsupported sampleRate: ${sampleRate} (expected ${cfg.minSampleRate}..${cfg.maxSampleRate} Hz)`);
  }
  if (channels.length > cfg.maxChannels) {
    errors.push(`Unsupported channel count: ${channels.length} (initial V0.1 supports 1..${cfg.maxChannels})`);
  }

  const length = channels[0]?.length || 0;
  if (length === 0) errors.push('Zero-length audio buffer');

  let nanCount = 0;
  let infCount = 0;
  let peak = 0;
  let sumSq = 0;
  let maxDc = 0;

  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    if (!(ch instanceof Float32Array) && !(ch instanceof Float64Array)) {
      errors.push(`Channel ${c} must be Float32Array or Float64Array`);
      continue;
    }
    if (ch.length !== length) {
      errors.push(`Channel length mismatch: ch0=${length}, ch${c}=${ch.length}`);
      continue;
    }
    let dc = 0;
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      if (Number.isNaN(v)) { nanCount++; continue; }
      if (!Number.isFinite(v)) { infCount++; continue; }
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sumSq += v * v;
      dc += v;
    }
    const absDc = Math.abs(dc / Math.max(1, ch.length));
    if (absDc > maxDc) maxDc = absDc;
  }

  if (nanCount > 0) errors.push(`Detected ${nanCount} NaN sample(s)`);
  if (infCount > 0) errors.push(`Detected ${infCount} Infinity sample(s)`);

  const durationSec = sampleRate > 0 ? length / sampleRate : 0;
  const totalSamples = Math.max(1, length * channels.length);
  const rms = Math.sqrt(sumSq / totalSamples);
  const rmsDbfs = linToDb(rms);
  const peakDbfs = linToDb(peak);
  const isSilent = rmsDbfs < cfg.silenceRmsDbfs;

  if (durationSec < cfg.minDurationSec) {
    warnings.push(`Short audio duration (${durationSec.toFixed(3)}s < ${cfg.minDurationSec}s); frequency/dynamic estimates may have low confidence`);
  }
  if (isSilent) {
    warnings.push(`Signal is effectively silent (RMS ${rmsDbfs.toFixed(1)} dBFS < ${cfg.silenceRmsDbfs} dBFS)`);
  }
  if (maxDc >= cfg.dcWarnThreshold) {
    warnings.push(`Elevated DC offset (${maxDc.toFixed(5)} >= ${cfg.dcWarnThreshold})`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    metadata: {
      channelCount: channels.length,
      channelLayout: channels.length === 1 ? 'mono' : 'stereo',
      sampleRate,
      sampleCount: length,
      durationSec: +durationSec.toFixed(4),
      peakLinear: peak,
      peakDbfs: +peakDbfs.toFixed(3),
      rmsLinear: rms,
      rmsDbfs: +rmsDbfs.toFixed(3),
      dcOffset: +maxDc.toFixed(6),
      isSilent,
      nanCount,
      infCount,
    },
  };
}
