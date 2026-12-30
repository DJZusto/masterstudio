/**
 * MASTER STUDIO® RESTORATION LAB — Restoration Quality Gate (Section 11)
 *
 * Automatically validates every restoration stage and final output against:
 * - NaN / Infinity === 0
 * - Exact length & channel structure preservation
 * - New clipping / rail / True Peak safety
 * - DC offset stability
 * - Loudness stability (prevents "louder = better" illusion)
 * - Phase / mono compatibility protection
 * - Transient preservation
 * - Spectral balance & boundary discontinuity (no new clicks/glitches)
 * - Target defect measurable improvement verification
 *
 * Returns status: 'PASS' | 'WARNING' | 'FAIL' | 'UNKNOWN'
 */

import { DEFECT_THRESHOLDS } from '../config/thresholds.mjs';
import { computeMusicalNoiseIndex } from './dsp-math.mjs';

export function evaluateQualityGate({
  beforeAnalysis,
  afterAnalysis,
  beforeChannels,
  afterChannels,
  targetDefectIds = [],
  pairedAM = null,
  processorId = null,
  processorIds = null,
  allowDawReshape = false,
}) {
  const activeProcs = new Set(processorIds && processorIds.length ? processorIds : (processorId ? [processorId] : []));
  const checks = [];
  let hasFail = false;
  let hasWarn = false;

  const add = (id, status, metric, before, after, note) => {
    checks.push({ id, status, metric, before, after, note });
    if (status === 'FAIL') hasFail = true;
    else if (status === 'WARNING') hasWarn = true;
  };

  // 1. Structure & NaN/Inf check
  const structOk = Boolean(
    afterAnalysis?.ok &&
    afterChannels &&
    beforeChannels &&
    afterChannels.length === beforeChannels.length &&
    afterChannels[0].length === beforeChannels[0].length &&
    afterAnalysis.validation.metadata.nanCount === 0 &&
    afterAnalysis.validation.metadata.infCount === 0
  );
  add(
    'integrity',
    structOk ? 'PASS' : 'FAIL',
    'channels/length/finite',
    `${beforeChannels.length}ch/${beforeChannels[0].length}`,
    afterChannels ? `${afterChannels.length}ch/${afterChannels[0].length}` : 'null',
    structOk ? 'Channel structure, length, and finite samples preserved' : 'Integrity violation (NaN/Inf or length/channel mismatch)'
  );
  if (!structOk) {
    return {
      status: 'FAIL',
      checks,
      targetImprovements: [],
      summary: 'Critical integrity check failed — rollback required.',
    };
  }

  const bT = beforeAnalysis.analysis.time;
  const aT = afterAnalysis.analysis.time;
  const bD = beforeAnalysis.analysis.dynamics;
  const aD = afterAnalysis.analysis.dynamics;
  const bS = beforeAnalysis.analysis.stereo;
  const aS = afterAnalysis.analysis.stereo;
  const bSp = beforeAnalysis.analysis.spectral;
  const aSp = afterAnalysis.analysis.spectral;

  // 2. Clipping & True Peak safety
  const newRails = aT.clipping.railSamples - bT.clipping.railSamples;
  const newClipRuns = aT.clipping.totalRuns - bT.clipping.totalRuns;
  const tpCeiling = Math.max(bD.truePeakDbtp + 0.35, -0.5);
  const clipFail = newClipRuns > 0 || newRails > 4 || aD.truePeakDbtp > Math.max(0.05, tpCeiling);
  add(
    'clipping',
    clipFail ? 'FAIL' : 'PASS',
    'railSamples/truePeakDbtp',
    `${bT.clipping.railSamples} / ${bD.truePeakDbtp} dBTP`,
    `${aT.clipping.railSamples} / ${aD.truePeakDbtp} dBTP`,
    clipFail ? 'New clipping or unsafe peak overshoot introduced' : 'No new clipping introduced'
  );

  // 3. DC Offset stability
  const dcDelta = Math.abs(aT.dcOffset - bT.dcOffset);
  add(
    'dc_offset',
    dcDelta > 0.002 ? 'FAIL' : dcDelta > 0.0008 ? 'WARNING' : 'PASS',
    'dcOffset',
    bT.dcOffset,
    aT.dcOffset,
    dcDelta > 0.002 ? `Excessive DC drift (${dcDelta.toFixed(5)})` : 'DC offset stable'
  );

  // 4. Loudness stability (never claim quality gain from volume jump!)
  const lufsDelta = aD.integratedLufs - bD.integratedLufs;
  // Multi-stage restoration (e.g. R05 crest guard + R04 phase recovery + R03 removing loud K-weighted HF comb tones)
  // legitimately shifts K-weighted LUFS slightly more than a single subtle EQ stage.
  const allowWideLufs = activeProcs.has('R05') || activeProcs.has('R04') || activeProcs.size >= 2;
  const lufsWarnLim = allowWideLufs ? 2.0 : 0.85;
  const lufsFailLim = allowWideLufs ? 4.2 : 2.2;
  add(
    'loudness',
    Math.abs(lufsDelta) > lufsFailLim ? 'FAIL' : Math.abs(lufsDelta) > lufsWarnLim ? 'WARNING' : 'PASS',
    'integratedLufs',
    bD.integratedLufs,
    aD.integratedLufs,
    `ΔLUFS = ${lufsDelta >= 0 ? '+' : ''}${lufsDelta.toFixed(2)} LU`
  );

  // 5. Phase & Mono compatibility protection
  if (!bS.isMono) {
    const monoDelta = aS.monoLossDb - bS.monoLossDb; // negative = worse mono cancellation
    const phaseStatus = monoDelta < -0.8 ? 'FAIL' : monoDelta < -0.35 ? 'WARNING' : 'PASS';
    add(
      'mono_compat',
      phaseStatus,
      'monoLossDb',
      bS.monoLossDb,
      aS.monoLossDb,
      phaseStatus === 'PASS' ? `Mono compatibility preserved/improved (Δ ${monoDelta >= 0 ? '+' : ''}${monoDelta.toFixed(2)} dB)` : `Mono compatibility worsened by ${monoDelta.toFixed(2)} dB`
    );
  }

  // 6. Boundary Discontinuity / Click Guard (no new glitches!)
  const clickDelta = aT.discontinuities.count - bT.discontinuities.count;
  const clickFail = clickDelta > 3;
  add(
    'discontinuity',
    clickFail ? 'FAIL' : clickDelta > 1 ? 'WARNING' : 'PASS',
    'discontinuityCount',
    bT.discontinuities.count,
    aT.discontinuities.count,
    clickFail ? `Introduced ${clickDelta} new waveform click(s)` : 'No boundary/click artifacts introduced'
  );

  // 7. Transient preservation guard
  if (bT.medianAttackContrastDb !== null && aT.medianAttackContrastDb !== null) {
    const atkDelta = aT.medianAttackContrastDb - bT.medianAttackContrastDb;
    const atkStatus = atkDelta < -2.2 ? 'FAIL' : atkDelta < -1.0 ? 'WARNING' : 'PASS';
    add(
      'transient_preserve',
      atkStatus,
      'medianAttackContrastDb',
      bT.medianAttackContrastDb,
      aT.medianAttackContrastDb,
      `ΔAttack contrast = ${atkDelta >= 0 ? '+' : ''}${atkDelta.toFixed(2)} dB`
    );
  }

  // 8. Spectral balance drift guard (10-band octave max shift, excluding noise/comb band when R03 targets it)
  let maxBandShift = 0;
  for (let i = 0; i < 10; i++) {
    const bVal = bSp.bands10Db[i];
    const aVal = aSp.bands10Db[i];
    if (bVal !== null && aVal !== null) {
      // Allow wider change on targeted HF bands (4-16 kHz = indices 7..9) when R03 explicitly suppresses HF noise/comb
      if (activeProcs.has('R03') && i >= 7) continue;
      // Allow wider change on sub bands when R04 restores inverted bass phase
      if (activeProcs.has('R04') && i <= 2) continue;
      const d = Math.abs(aVal - bVal);
      if (d > maxBandShift) maxBandShift = d;
    }
  }
  const specWarnLim = allowDawReshape ? 6.8 : 2.8;
  const specFailLim = allowDawReshape ? 11.5 : 5.0;
  const specStatus = maxBandShift > specFailLim ? 'FAIL' : maxBandShift > specWarnLim ? 'WARNING' : 'PASS';
  add(
    'spectral_balance',
    specStatus,
    'maxBand10ShiftDb',
    0,
    +maxBandShift.toFixed(2),
    `Max protected 10-band spectral shift = ${maxBandShift.toFixed(2)} dB`
  );

  // 8b. Musical Noise Index (MNI) check for STFT suppression stages (R03)
  let musicalNoise = null;
  if (activeProcs.has('R03') || activeProcs.has('R01')) {
    const sr = beforeAnalysis.validation.metadata.sampleRate;
    musicalNoise = computeMusicalNoiseIndex(beforeChannels, afterChannels, sr, DEFECT_THRESHOLDS.mni.minResidualRmsDbfs);
    const mniStatus = musicalNoise.mni >= DEFECT_THRESHOLDS.mni.fail
      ? 'FAIL'
      : musicalNoise.mni >= DEFECT_THRESHOLDS.mni.warn
        ? 'WARNING'
        : 'PASS';
    add(
      'musical_noise',
      mniStatus,
      'musicalNoiseIndex',
      0,
      musicalNoise.mni,
      mniStatus === 'PASS'
        ? `No bubbling musical noise (MNI=${musicalNoise.mni}, KR=${musicalNoise.meanKurtosisRatio}/${musicalNoise.p90KurtosisRatio})`
        : `STFT musical noise detected (MNI=${musicalNoise.mni}, KR mean=${musicalNoise.meanKurtosisRatio}, p90=${musicalNoise.p90KurtosisRatio}, max=${musicalNoise.maxKurtosisRatio})`
    );
  }

  // 9. Target defect measurable improvement check (never falsely claim PASS without measured gain!)
  const targetImprovements = [];
  for (const id of targetDefectIds) {
    if (id === 'D09') {
      const improved = aT.clipping.totalRuns < bT.clipping.totalRuns || aT.clipping.railSamples < bT.clipping.railSamples;
      targetImprovements.push({ defectId: id, improved, metric: 'clipRuns/rails', before: `${bT.clipping.totalRuns}/${bT.clipping.railSamples}`, after: `${aT.clipping.totalRuns}/${aT.clipping.railSamples}` });
    } else if (id === 'D10') {
      const improved = aT.discontinuities.count < bT.discontinuities.count;
      targetImprovements.push({ defectId: id, improved, metric: 'discontinuities', before: bT.discontinuities.count, after: aT.discontinuities.count });
    } else if (id === 'D07') {
      const bSub = bS.bands.sub.correlation ?? bS.correlation;
      const aSub = aS.bands.sub.correlation ?? aS.correlation;
      const bDel = Math.abs(bS.subDelay?.delayMs ?? 0);
      const aDel = Math.abs(aS.subDelay?.delayMs ?? 0);
      const improved = aSub > bSub + 0.08 || aS.monoLossDb > bS.monoLossDb + 0.3 || (bDel >= 0.3 && aDel < bDel - 0.15);
      targetImprovements.push({ defectId: id, improved, metric: 'subCorr/monoLoss/delayMs', before: `${bSub}/${bS.monoLossDb}dB/${bDel}ms`, after: `${aSub}/${aS.monoLossDb}dB/${aDel}ms` });
    } else if (id === 'D08') {
      const improved = aS.hfFlutter.corrStd < bS.hfFlutter.corrStd - 0.03 || aS.hfFlutter.frameDiffMean < bS.hfFlutter.frameDiffMean - 0.03;
      targetImprovements.push({ defectId: id, improved, metric: 'hfCorrStd/frameDiff', before: `${bS.hfFlutter.corrStd}/${bS.hfFlutter.frameDiffMean}`, after: `${aS.hfFlutter.corrStd}/${aS.hfFlutter.frameDiffMean}` });
    } else if (id === 'D02' && pairedAM) {
      // Measure the same locked pairs again, independent of broad spectral flatness.
      for (const {ch, depthDb, carrierDb, beforeDb, afterDb} of pairedAM) {
        targetImprovements.push({defectId:id, metric:'AM depth dB · '+(ch+1),
          before:beforeDb.toFixed(2)+' dB', after:afterDb.toFixed(2)+' dB',
          improved:depthDb <= -0.6 && Math.abs(carrierDb) <= 0.3});
      }
    } else if (id === 'D02') {
      const bProm = bSp.combArtifacts.prominenceDb ?? 0;
      const aProm = aSp.combArtifacts.prominenceDb ?? 0;
      const bMod = beforeAnalysis.analysis.timeFreq?.hfModulation?.roughness ?? 0;
      const aMod = afterAnalysis.analysis.timeFreq?.hfModulation?.roughness ?? 0;
      const improved = aSp.combArtifacts.score < bSp.combArtifacts.score - 0.05 || (bProm > 5 && aProm < bProm - 2.5) || aSp.hfFlatness < bSp.hfFlatness - 0.02 || (bMod >= 0.36 && aMod < bMod - 0.05);
      targetImprovements.push({ defectId: id, improved, metric: 'combScore/promDb/mod', before: `${bSp.combArtifacts.score}/${bProm}dB/${bMod}`, after: `${aSp.combArtifacts.score}/${aProm}dB/${aMod}` });
    } else if (id === 'D12') {
      const improved = aSp.p15HfDbfs < bSp.p15HfDbfs - 0.8 || aSp.hum.prominenceDb < bSp.hum.prominenceDb - 2.0 || aD.noiseFloorDbfs < bD.noiseFloorDbfs - 0.5;
      targetImprovements.push({ defectId: id, improved, metric: 'p15HfDbfs/humDb', before: `${bSp.p15HfDbfs}dB/${bSp.hum.prominenceDb}dB`, after: `${aSp.p15HfDbfs}dB/${aSp.hum.prominenceDb}dB` });
    } else if (id === 'D03') {
      const improved = (aT.medianAttackContrastDb ?? 0) > (bT.medianAttackContrastDb ?? 0) + 0.2;
      targetImprovements.push({ defectId: id, improved, metric: 'attackContrastDb', before: bT.medianAttackContrastDb, after: aT.medianAttackContrastDb });
    } else if (id === 'D05') {
      const improved = aD.plrDb > bD.plrDb + 0.1 || aD.medianCrestDb > bD.medianCrestDb + 0.1;
      targetImprovements.push({ defectId: id, improved, metric: 'plrDb/crestDb', before: `${bD.plrDb}/${bD.medianCrestDb}`, after: `${aD.plrDb}/${aD.medianCrestDb}` });
    } else {
      targetImprovements.push({ defectId: id, improved: null, metric: 'proxy', before: null, after: null });
    }
  }

  let status = 'PASS';
  if (hasFail) {
    status = 'FAIL';
  } else if (hasWarn) {
    status = 'WARNING';
  } else if (targetImprovements.length > 0) {
    const measurable = targetImprovements.filter(x => x.improved !== null);
    if (measurable.length > 0 && !measurable.some(x => x.improved)) {
      status = 'UNKNOWN';
    } else if (measurable.length === 0) {
      status = 'UNKNOWN';
    }
  }

  const summary = status === 'PASS'
    ? 'All safety checks passed with measurable target improvement.'
    : status === 'WARNING'
      ? 'Side-effect warning detected — reduce strength and re-verify.'
      : status === 'FAIL'
        ? 'Quality Gate failed — rollback to pre-stage audio.'
        : 'Safety checks passed, but target improvement could not be conclusively confirmed by metrics alone.';

  return { status, checks, targetImprovements, musicalNoise, summary };
}
