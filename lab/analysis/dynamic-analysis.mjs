/**
 * MASTER STUDIO® RESTORATION LAB — Dynamic Range & Loudness Analysis Module
 *
 * Uses ITU-R BS.1770-4 loudness (Integrated / Short-Term / Momentary / LRA),
 * 4x polyphase FIR True Peak, PLR, windowed Crest statistics, and low-level noise floor.
 */

import { measureLoudness, measureTruePeak, median, percentile } from '../core/dsp-math.mjs';

export function analyzeDynamics(channels, sr, timeSegments) {
  const l = measureLoudness(channels, sr);
  const tp = measureTruePeak(channels);
  const plrDb = l.integratedLufs > -69 ? +(tp.truePeakDbtp - l.integratedLufs).toFixed(3) : 0;

  const activeSegs = (timeSegments || []).filter(s => s.rmsDbfs > -65);
  const crestList = activeSegs.map(s => s.crestDb);
  const medianCrestDb = crestList.length ? +median(crestList).toFixed(2) : 0;
  const p10CrestDb = crestList.length ? +percentile(crestList, 0.1).toFixed(2) : 0;

  // Quietest 5th percentile RMS among segments (for D12 background noise floor estimation)
  const rmsList = (timeSegments || []).map(s => s.rmsDbfs).filter(v => Number.isFinite(v));
  const noiseFloorDbfs = rmsList.length ? +percentile(rmsList, 0.05).toFixed(2) : -120;

  return {
    integratedLufs: +l.integratedLufs.toFixed(3),
    lraLu: +l.lraLu.toFixed(3),
    maxShortTermLufs: +l.maxShortTermLufs.toFixed(3),
    truePeakDbtp: +tp.truePeakDbtp.toFixed(3),
    truePeakLinear: +tp.truePeakLinear.toFixed(6),
    plrDb,
    medianCrestDb,
    p10CrestDb,
    noiseFloorDbfs,
    momentaryCount: l.momentaryLufs.length,
    shortTermCount: l.shortTermLufs.length,
    momentaryLufs: l.momentaryLufs.map(v => +v.toFixed(2)),
    shortTermLufs: l.shortTermLufs.map(v => +v.toFixed(2)),
  };
}
