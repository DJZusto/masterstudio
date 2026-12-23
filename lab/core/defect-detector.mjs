/**
 * MASTER STUDIO® RESTORATION LAB — Multi-Metric Defect Detection Engine (D01–D12)
 *
 * Design rules:
 * 1. Never detect AI-generation origin; report only observable acoustic anomalies.
 * 2. Separate Severity (observed magnitude) from Confidence (heuristic evidence sufficiency).
 * 3. Require multiple independent metrics before marking high-confidence DETECTED.
 * 4. Protect creative intent & genre characteristics (lofi, distortion, mono, ambient, acoustic).
 * 5. Classify insufficient evidence as UNKNOWN; cap confidence on stem-dependent defects (D06, D11).
 */

import { DEFECT_THRESHOLDS } from '../config/thresholds.mjs';
import { clamp } from './dsp-math.mjs';

function makeFinding({
  defectId,
  name,
  observability,
  status,
  severity,
  confidence,
  timeRanges = [],
  frequencyRanges = [],
  evidence = [],
  alternativeExplanations = [],
  recommendedProcessor = null,
  recommendedStrength = 0,
  allowAuto = true,
}) {
  const sev = +clamp(severity, 0, 1).toFixed(3);
  const conf = +clamp(confidence, 0, 1).toFixed(3);
  const detected = status === 'DETECTED';
  const autoProcessAllowed = Boolean(
    allowAuto &&
    detected &&
    observability !== 'stem-dependent' &&
    recommendedProcessor !== null &&
    recommendedProcessor !== 'R06' &&
    sev >= DEFECT_THRESHOLDS.autoMinSeverity &&
    conf >= DEFECT_THRESHOLDS.autoMinConfidence
  );
  return {
    defectId,
    name,
    observability,
    status,
    detected,
    severity: sev,
    confidence: conf,
    confidenceKind: 'heuristic',
    timeRanges,
    frequencyRanges,
    evidence,
    alternativeExplanations,
    recommendedProcessor: detected ? recommendedProcessor : null,
    recommendedStrength: detected ? +clamp(recommendedStrength, 0, 1).toFixed(3) : 0,
    autoProcessAllowed,
  };
}

export function detectDefects(analysisResult) {
  if (!analysisResult || !analysisResult.ok || !analysisResult.analysis) {
    return {
      ok: false,
      confidenceKind: 'heuristic',
      disclaimer: 'Invalid or unanalyzed audio input.',
      findings: [],
      summary: { detectedCount: 0, autoEligibleCount: 0, unknownCount: 0 },
    };
  }

  const { validation, analysis } = analysisResult;
  const { time, spectral, timeFreq, stereo, dynamics } = analysis;
  const T = DEFECT_THRESHOLDS;
  const sr = validation.metadata.sampleRate;

  // Silence guard: never fire false defects on silent audio
  if (validation.metadata.isSilent) {
    const ids = [
      ['D01', 'Spectral Smearing', 'proxy'],
      ['D02', 'High-Frequency Artifacts', 'direct'],
      ['D03', 'Transient Degradation', 'proxy'],
      ['D04', 'Harmonic Distortion', 'proxy'],
      ['D05', 'Dynamic Flattening', 'direct'],
      ['D06', 'Spectral Masking', 'stem-dependent'],
      ['D07', 'Phase Instability', 'direct'],
      ['D08', 'Stereo Smearing', 'direct'],
      ['D09', 'Clipping Artifacts', 'direct'],
      ['D10', 'Temporal Artifacts', 'direct'],
      ['D11', 'Vocal Artifacts', 'stem-dependent'],
      ['D12', 'Noise Contamination', 'direct'],
    ];
    const findings = ids.map(([defectId, name, observability]) => makeFinding({
      defectId,
      name,
      observability,
      status: 'UNKNOWN',
      severity: 0,
      confidence: 0,
      evidence: [{ metric: 'rmsDbfs', value: validation.metadata.rmsDbfs, threshold: -70, unit: 'dBFS', note: 'Signal is silent' }],
      alternativeExplanations: ['Input signal is effectively silent (< -70 dBFS).'],
      allowAuto: false,
    }));
    return {
      ok: true,
      confidenceKind: 'heuristic',
      disclaimer: 'Signal is silent; defect detection bypassed.',
      findings,
      summary: { detectedCount: 0, autoEligibleCount: 0, unknownCount: findings.length },
    };
  }

  const findings = [];

  // --- D01: Spectral Smearing (Pre-Echo + HPSS Residual + Over-smoothing) ---
  {
    const pe = timeFreq.preEcho.medianPreEchoDb;
    const resR = timeFreq.hpss.residualRatio;
    const ev = [];
    let sev = 0;
    let conf = 0;
    let hits = 0;

    if (pe !== null) {
      ev.push({ metric: 'medianPreEchoDb', value: pe, threshold: T.d01.preEchoWarnDb, unit: 'dB', note: 'Pre-onset (-22..-4 ms) rise before sharp HF onsets' });
      if (pe >= T.d01.preEchoWarnDb) {
        hits++;
        sev = Math.max(sev, (pe - T.d01.preEchoWarnDb) / (T.d01.preEchoSevereDb - T.d01.preEchoWarnDb + 1e-6));
        conf += 0.45;
      }
    }
    ev.push({ metric: 'hpssResidualRatio', value: resR, threshold: T.d01.residualRatioWarn, unit: 'ratio', note: 'Non-harmonic, non-percussive residual energy share' });
    if (resR >= T.d01.residualRatioWarn) {
      hits++;
      sev = Math.max(sev, (resR - T.d01.residualRatioWarn) / 0.35);
      conf += 0.32;
    }
    // Cross-validation: single weak cue without pre-echo stays low confidence
    if (hits >= 2) conf += 0.12;
    const status = pe === null && hits === 0 ? 'UNKNOWN' : (hits >= 1 && sev >= 0.15 ? 'DETECTED' : 'CLEAR');
    findings.push(makeFinding({
      defectId: 'D01',
      name: 'Spectral Smearing',
      observability: 'proxy',
      status,
      severity: status === 'DETECTED' ? clamp(0.2 + sev * 0.8, 0, 1) : 0,
      confidence: status === 'DETECTED' ? conf : (status === 'CLEAR' ? 0.65 : 0.25),
      timeRanges: timeFreq.preEcho.timeRanges,
      frequencyRanges: status === 'DETECTED' ? [{ lowHz: 2000, highHz: Math.min(12000, Math.round(sr * 0.45)) }] : [],
      evidence: ev,
      alternativeExplanations: [
        'Dense hall reverb, ambient pads, or bowed strings can increase residual energy naturally.',
        'Double-tracked percussion or flam hits may partially mimic pre-echo.',
      ],
      recommendedProcessor: 'R01',
      recommendedStrength: clamp(sev * 0.6, 0.15, 0.55),
    }));
  }

  // --- D02: High-Frequency Artifacts (Bandwidth Cutoff D02a + Comb Peaks D02b + Metallic Modulation D02c + HF Noise) ---
  {
    const cut = spectral.bandwidthCutoff;
    const comb = spectral.combArtifacts;
    const hfFlat = spectral.hfFlatness;
    const hfShare = spectral.hfShareDb;
    const hfMod = timeFreq.hfModulation || { roughness: 0, peakModHz: null, bandShareDb: -120, timeRanges: [] };
    const ev = [];
    const freqRanges = [];
    let sev = 0;
    let conf = 0;
    let hits = 0;

    ev.push({ metric: 'bandwidthCutoffDropDb', value: cut.dropDb, threshold: T.d02.cutoffDropWarnDb, unit: 'dB', note: cut.detected ? `Abrupt shelf near ${cut.cutoffHz} Hz` : 'No brickwall shelf detected' });
    if (cut.detected && cut.dropDb >= T.d02.cutoffDropWarnDb && cut.upperBandDb <= T.d02.cutoffUpperMaxDb) {
      hits++;
      sev = Math.max(sev, clamp((cut.dropDb - T.d02.cutoffDropWarnDb) / 25, 0.25, 0.9));
      conf += 0.55;
      freqRanges.push({ lowHz: cut.cutoffHz, highHz: Math.round(sr * 0.48) });
    }

    ev.push({ metric: 'combPeakScore', value: comb.score, threshold: T.d02.combPeakWarn, unit: 'score', note: comb.spacingHz ? `Periodic HF residual spacing ~${comb.spacingHz} Hz` : 'No periodic comb pattern' });
    // Require genuinely audible 4-16 kHz presence (hfShareDb > -26 dB) & prominence >= 6 dB
    // so quiet guitar-cabinet upper harmonic tails (-30 dB down) never false-trigger D02b!
    const combAudible = hfShare > -26.0 && (comb.prominenceDb ?? 0) >= 6.0;
    if (comb.score >= T.d02.combPeakWarn && combAudible) {
      hits++;
      const combNorm = clamp((comb.score - T.d02.combPeakWarn) / (T.d02.combPeakSevere - T.d02.combPeakWarn), 0.25, 1.0);
      sev = Math.max(sev, combNorm);
      const anomCount = (spectral.localAnomalies || []).filter(a => a.hz >= 4000).length;
      // Cross-validate periodic autocorrelation with multiple distinct HF spectral spikes
      conf += 0.45 + 0.25 * combNorm + (anomCount >= 4 ? 0.14 : 0);
      freqRanges.push({ lowHz: 4000, highHz: Math.min(16000, Math.round(sr * 0.45)) });
    }

    const hitMod = hfMod.roughness >= T.d02.modRoughnessWarn && hfMod.bandShareDb >= T.d02.modHfShareMinDb;
    ev.push({ metric: 'hfModRoughness', value: hfMod.roughness, threshold: T.d02.modRoughnessWarn, unit: 'score', note: hfMod.peakModHz ? `D02c 3-10 kHz AM warble ~${hfMod.peakModHz} Hz` : 'No metallic HF modulation' });
    if (hitMod) {
      hits++;
      const modNorm = clamp((hfMod.roughness - T.d02.modRoughnessWarn) / (T.d02.modRoughnessSevere - T.d02.modRoughnessWarn), 0.25, 1.0);
      sev = Math.max(sev, modNorm);
      conf += 0.50 + 0.22 * modNorm;
      freqRanges.push({ lowHz: 3000, highHz: Math.min(10000, Math.round(sr * 0.45)) });
    }

    ev.push({ metric: 'hfFlatness', value: hfFlat, threshold: T.d02.hfFlatnessWarn, unit: 'ratio', note: '8-16 kHz spectral flatness' });
    ev.push({ metric: 'hfShareDb', value: hfShare, threshold: T.d02.hfShareExcessDb, unit: 'dB', note: '8-16 kHz share of total energy' });
    if (hfFlat >= T.d02.hfFlatnessWarn && hfShare >= T.d02.hfShareExcessDb) {
      hits++;
      sev = Math.max(sev, clamp((hfFlat - T.d02.hfFlatnessWarn) / 0.35, 0.25, 0.9));
      conf += 0.45;
      freqRanges.push({ lowHz: 8000, highHz: Math.min(16000, Math.round(sr * 0.46)) });
    }

    if (hits >= 2) conf += 0.2;
    const onlyCutoff = cut.detected && comb.score < T.d02.combPeakWarn && !hitMod && !(hfFlat >= T.d02.hfFlatnessWarn && hfShare >= T.d02.hfShareExcessDb);
    const status = hits >= 1 ? 'DETECTED' : 'CLEAR';
    findings.push(makeFinding({
      defectId: 'D02',
      name: 'High-Frequency Artifacts',
      observability: 'direct',
      status,
      severity: status === 'DETECTED' ? sev : 0,
      confidence: status === 'DETECTED' ? conf : 0.72,
      timeRanges: hitMod ? (hfMod.timeRanges || []) : [],
      frequencyRanges: freqRanges,
      evidence: ev,
      alternativeExplanations: [
        'Intentional lo-fi low-pass filtering or vintage tape roll-off can create an upper shelf.',
        'Bright cymbals, hi-hats, or white-noise synth risers elevate 8-16 kHz flatness naturally.',
        'Fast tremolo or ring-modulated upper synths can resemble D02c metallic HF roughness.',
      ],
      // Never auto-EQ boost dead space above a bandwidth cutoff; R03 suppresses comb/hiss/HF noise, R01 handles isolated modulation roughness
      recommendedProcessor: onlyCutoff ? null : (comb.score >= T.d02.combPeakWarn || (hfFlat >= T.d02.hfFlatnessWarn && hfShare >= T.d02.hfShareExcessDb) ? 'R03' : 'R01'),
      recommendedStrength: onlyCutoff ? 0 : clamp(sev * 0.55, 0.15, 0.6),
      allowAuto: !onlyCutoff,
    }));
  }

  // --- D03: Transient Degradation ---
  {
    const cnt = time.transientCount;
    const atk = time.medianAttackContrastDb;
    const crest = dynamics.medianCrestDb;
    const perc = timeFreq.hpss.percussiveRatio;
    const ev = [
      { metric: 'transientCount', value: cnt, threshold: T.d03.minTransientCount, unit: 'count', note: 'Detected rhythmic/percussive onsets' },
      { metric: 'medianAttackContrastDb', value: atk, threshold: T.d03.attackContrastLowDb, unit: 'dB', note: 'Median onset peak-to-tail contrast' },
      { metric: 'medianCrestDb', value: crest, threshold: T.d03.shortCrestLowDb, unit: 'dB', note: '1s windowed median Crest Factor' },
      { metric: 'percussiveRatio', value: perc, threshold: T.d03.percussiveRatioLow, unit: 'ratio', note: 'HPSS percussive energy share' },
    ];

    if (cnt < T.d03.minTransientCount || atk === null) {
      findings.push(makeFinding({
        defectId: 'D03',
        name: 'Transient Degradation',
        observability: 'proxy',
        status: 'UNKNOWN',
        severity: 0,
        confidence: 0.2,
        evidence: ev,
        alternativeExplanations: [
          'Too few percussive transients detected; signal may be sustained vocals, ambient pads, or legato strings.',
        ],
        allowAuto: false,
      }));
    } else {
      let hits = 0;
      let sev = 0;
      let conf = 0;
      if (atk < T.d03.attackContrastLowDb) {
        hits++;
        sev = Math.max(sev, clamp((T.d03.attackContrastLowDb - atk) / 4.5, 0.2, 0.9));
        conf += 0.42;
      }
      if (crest < T.d03.shortCrestLowDb) {
        hits++;
        sev = Math.max(sev, clamp((T.d03.shortCrestLowDb - crest) / 4.5, 0.2, 0.85));
        conf += 0.30;
      }
      if (perc < T.d03.percussiveRatioLow) {
        hits++;
        conf += 0.15;
      }
      const status = hits >= 2 ? 'DETECTED' : 'CLEAR';
      // Commercial loud-master guard: intentional dense masters (> -10.5 LUFS & PLR < 7.5 dB)
      // must NOT have transients auto-boosted into brickwall peaks (info-only like D05).
      const isLoudCommercialMaster = dynamics.integratedLufs > -10.5 && dynamics.plrDb < 7.5;
      findings.push(makeFinding({
        defectId: 'D03',
        name: 'Transient Degradation',
        observability: 'proxy',
        status,
        severity: status === 'DETECTED' ? sev : 0,
        confidence: status === 'DETECTED' ? (isLoudCommercialMaster ? Math.min(0.55, conf) : conf) : 0.72,
        evidence: ev,
        alternativeExplanations: [
          'Soft-attack genres (ballad, ambient, heavily compressed pop/EDM) intentionally reduce onset contrast.',
          'Transient enhancement cannot reconstruct physically erased original drum micro-dynamics.',
          ...(isLoudCommercialMaster ? ['Loud commercial master (> -10.5 LUFS, low PLR): auto-boost withheld to preserve intentional dense dynamics.'] : []),
        ],
        recommendedProcessor: 'R02',
        recommendedStrength: clamp(sev * 0.5, 0.15, 0.5),
        allowAuto: !isLoudCommercialMaster,
      }));
    }
  }

  // --- D04: Harmonic Distortion ---
  {
    const midFlat = spectral.midHighFlatness;
    const resR = timeFreq.hpss.residualRatio;
    const hasClip = time.clipping.totalRuns >= T.d09.minRunsToDetect;
    const ev = [
      { metric: 'midHighFlatness', value: midFlat, threshold: T.d04.midHighFlatnessWarn, unit: 'ratio', note: '2-8 kHz spectral flatness (upper harmonic/intermod density)' },
      { metric: 'hpssResidualRatio', value: resR, threshold: T.d04.inharmonicRatioWarn, unit: 'ratio', note: 'Inharmonic/noisy residual proportion' },
      { metric: 'clippingCooccurrence', value: hasClip ? 1 : 0, threshold: 1, unit: 'flag', note: 'Waveform clipping accompanies distortion' },
    ];
    let hits = 0;
    let sev = 0;
    let conf = 0;
    if (midFlat >= T.d04.midHighFlatnessWarn) {
      hits++;
      sev = Math.max(sev, clamp((midFlat - T.d04.midHighFlatnessWarn) / 0.35, 0.2, 0.85));
      conf += 0.32;
    }
    if (resR >= T.d04.inharmonicRatioWarn) {
      hits++;
      sev = Math.max(sev, clamp((resR - T.d04.inharmonicRatioWarn) / 0.35, 0.2, 0.85));
      conf += 0.28;
    }
    if (hasClip && hits >= 1) {
      conf += T.d04.clipCooccurrenceBonus;
      sev = Math.max(sev, 0.45);
    }
    const status = hits >= 2 ? 'DETECTED' : 'CLEAR';
    findings.push(makeFinding({
      defectId: 'D04',
      name: 'Harmonic Distortion',
      observability: 'proxy',
      status,
      severity: status === 'DETECTED' ? sev : 0,
      confidence: status === 'DETECTED' ? Math.min(hasClip ? 0.78 : 0.58, conf) : 0.65,
      frequencyRanges: status === 'DETECTED' ? [{ lowHz: 1500, highHz: 8000 }] : [],
      evidence: ev,
      alternativeExplanations: [
        'Overdriven guitars, fuzz bass, analog tape/tube saturation, and distorted synth leads intentionally exhibit dense upper harmonics.',
        'Without accompanying waveform clipping, auto-correction is withheld to preserve artistic timbre.',
      ],
      recommendedProcessor: hasClip ? 'R05' : 'R01',
      recommendedStrength: clamp(sev * 0.4, 0.1, 0.4),
      allowAuto: hasClip,
    }));
  }

  // --- D05: Dynamic Flattening (Experimental R06 only — never auto-processed) ---
  {
    const lra = dynamics.lraLu;
    const plr = dynamics.plrDb;
    const crest = dynamics.medianCrestDb;
    const ev = [
      { metric: 'lraLu', value: lra, threshold: T.d05.lraLowLu, unit: 'LU', note: 'ITU-R BS.1770-4 Loudness Range' },
      { metric: 'plrDb', value: plr, threshold: T.d05.plrLowDb, unit: 'dB', note: 'Peak-to-Loudness Ratio (True Peak - LUFS-I)' },
      { metric: 'medianCrestDb', value: crest, threshold: T.d05.medianCrestLowDb, unit: 'dB', note: '1s windowed median Crest Factor' },
    ];
    let hits = 0;
    let sev = 0;
    let conf = 0;
    if (lra < T.d05.lraLowLu) { hits++; sev = Math.max(sev, clamp((T.d05.lraLowLu - lra) / 3.0, 0.2, 0.9)); conf += 0.30; }
    if (plr < T.d05.plrLowDb) { hits++; sev = Math.max(sev, clamp((T.d05.plrLowDb - plr) / 3.5, 0.25, 0.95)); conf += 0.38; }
    if (crest < T.d05.medianCrestLowDb) { hits++; sev = Math.max(sev, clamp((T.d05.medianCrestLowDb - crest) / 4.0, 0.2, 0.9)); conf += 0.28; }
    const status = hits >= 2 && dynamics.integratedLufs > -40 ? 'DETECTED' : 'CLEAR';
    findings.push(makeFinding({
      defectId: 'D05',
      name: 'Dynamic Flattening',
      observability: 'direct',
      status,
      severity: status === 'DETECTED' ? sev : 0,
      confidence: status === 'DETECTED' ? conf : 0.78,
      evidence: ev,
      alternativeExplanations: [
        'Modern commercial EDM, metal, or hyperpop masters often target low PLR/LRA intentionally.',
        'Pure sine/steady-state test tones also have naturally low LRA and Crest Factor.',
      ],
      recommendedProcessor: 'R06',
      recommendedStrength: clamp(sev * 0.4, 0.15, 0.4),
      allowAuto: false, // R06 is strictly Experimental-only in V0.1
    }));
  }

  // --- D06: Spectral Masking (stem-dependent — confidence capped, info-only) ---
  {
    const mud = spectral.mudShareDb;
    const ent = spectral.midEntropy;
    const ev = [
      { metric: 'mudShareDb', value: mud, threshold: T.d06.mudShareWarnDb, unit: 'dB', note: '200-600 Hz share of total energy' },
      { metric: 'midEntropy', value: ent, threshold: T.d06.midEntropyWarn, unit: 'ratio', note: 'Normalized spectral entropy in 200-4000 Hz' },
    ];
    const hit = mud >= T.d06.mudShareWarnDb && ent >= T.d06.midEntropyWarn;
    const sev = hit ? clamp((mud - T.d06.mudShareWarnDb) / 4.0 + (ent - T.d06.midEntropyWarn) * 2.0, 0.2, 0.8) : 0;
    findings.push(makeFinding({
      defectId: 'D06',
      name: 'Spectral Masking',
      observability: 'stem-dependent',
      status: hit ? 'DETECTED' : 'CLEAR',
      severity: sev,
      confidence: hit ? Math.min(T.d06.maxConfidenceCap, 0.35 + sev * 0.25) : 0.50,
      frequencyRanges: hit ? [{ lowHz: 200, highHz: 600 }] : [],
      evidence: ev,
      alternativeExplanations: [
        'Cannot reliably distinguish masking from dense orchestral/choral/shoegaze arrangements without stem separation.',
        'Information-only in V0.1 (autoProcessAllowed = false).',
      ],
      recommendedProcessor: 'R01',
      recommendedStrength: clamp(sev * 0.35, 0.1, 0.35),
      allowAuto: false,
    }));
  }

  // --- D07: Phase Instability & Mono Compatibility ---
  {
    if (stereo.isMono) {
      findings.push(makeFinding({
        defectId: 'D07',
        name: 'Phase Instability',
        observability: 'direct',
        status: 'CLEAR',
        severity: 0,
        confidence: 1.0,
        evidence: [{ metric: 'channelLayout', value: 1, threshold: 2, unit: 'ch', note: 'Mono input has inherently unity phase' }],
        alternativeExplanations: ['Mono source cannot exhibit inter-channel phase cancellation.'],
      }));
    } else {
      const lowC = stereo.bands.sub.correlation;
      const lowMidC = stereo.bands.lowMid.correlation;
      const lowSM = stereo.bands.sub.sideToMidDb;
      const gCorr = stereo.correlation;
      const monoLoss = stereo.monoLossDb;
      const sDel = stereo.subDelay || { delayMs: 0, delaySamples: 0, confidence: 0, consistentHalves: false };
      const absDelayMs = Math.abs(sDel.delayMs);
      const ev = [
        { metric: 'lowBandCorr', value: lowC, threshold: T.d07.lowCorrWarn, unit: 'corr', note: '20-120 Hz inter-channel phase correlation' },
        { metric: 'globalCorr', value: gCorr, threshold: T.d07.globalCorrWarn, unit: 'corr', note: 'Full-band L/R correlation' },
        { metric: 'monoLossDb', value: monoLoss, threshold: T.d07.monoLossWarnDb, unit: 'dB', note: 'Stereo-to-mono fold-down level change' },
        { metric: 'lowSideToMidDb', value: lowSM, threshold: T.d07.lowSideToMidWarnDb, unit: 'dB', note: '20-120 Hz Side/Mid energy ratio' },
        { metric: 'gccPhatDelayMs', value: sDel.delayMs, threshold: T.d07.minDelayMs, unit: 'ms', note: `40-600 Hz GCC-PHAT inter-channel delay (conf=${sDel.confidence}, halves=${sDel.consistentHalves})` },
      ];
      let hits = 0;
      let sev = 0;
      let conf = 0;
      if (lowC !== null && lowC < T.d07.lowCorrWarn) {
        hits++;
        sev = Math.max(sev, clamp((T.d07.lowCorrWarn - lowC) / 1.25, 0.25, 1.0));
        conf += 0.45;
      }
      if (gCorr < T.d07.globalCorrWarn) {
        hits++;
        sev = Math.max(sev, clamp((T.d07.globalCorrWarn - gCorr) / 1.15, 0.25, 1.0));
        conf += 0.40;
      }
      if (monoLoss < T.d07.monoLossWarnDb) {
        hits++;
        sev = Math.max(sev, clamp((T.d07.monoLossWarnDb - monoLoss) / 6.0, 0.25, 1.0));
        conf += 0.35;
      }
      if (lowSM !== null && lowSM > T.d07.lowSideToMidWarnDb) {
        hits++;
        conf += 0.20;
      }
      // Require sub-bass (< 120 Hz) phase shift (subCorr < 0.96) paired with lowMid degradation (< 0.65)
      // OR audible mono fold-down loss (< -1.8 dB), so wide mid-range stereo chorus pads with
      // unity mono sub-bass (subCorr >= 0.99) are never misflagged!
      const hitDelay =
        sDel.consistentHalves &&
        absDelayMs >= T.d07.minDelayMs &&
        absDelayMs <= T.d07.maxDelayMs &&
        sDel.confidence >= T.d07.minDelayConf &&
        (((lowC !== null && lowC < 0.96) && (lowMidC !== null && lowMidC < 0.65)) || monoLoss < -1.8);
      if (hitDelay) {
        hits++;
        sev = Math.max(sev, clamp(absDelayMs / 2.2, 0.28, 0.92));
        conf = Math.max(conf, 0.52 + 0.35 * sDel.confidence);
      }
      const status = hits >= 2 || hitDelay || (lowC !== null && lowC < T.d07.lowCorrSevere) || monoLoss < -4.5 ? 'DETECTED' : 'CLEAR';
      findings.push(makeFinding({
        defectId: 'D07',
        name: 'Phase Instability',
        observability: 'direct',
        status,
        severity: status === 'DETECTED' ? sev : 0,
        confidence: status === 'DETECTED' ? Math.min(0.95, conf) : 0.85,
        timeRanges: stereo.lowPhaseTimeRanges,
        frequencyRanges: status === 'DETECTED' ? [{ lowHz: 20, highHz: hitDelay ? 600 : (lowC !== null && lowC < T.d07.lowCorrWarn ? 120 : 4000) }] : [],
        evidence: ev,
        alternativeExplanations: [
          'Intentional wide stereo chorus, phaser, Haas delay, or binaural/360° spatial effects lower inter-channel correlation.',
        ],
        recommendedProcessor: 'R04',
        recommendedStrength: clamp(sev * 0.7, 0.2, 0.75),
      }));
    }
  }

  // --- D08: Stereo Smearing & HF Phase Flutter (D08a) ---
  {
    if (stereo.isMono) {
      findings.push(makeFinding({
        defectId: 'D08',
        name: 'Stereo Smearing',
        observability: 'direct',
        status: 'CLEAR',
        severity: 0,
        confidence: 1.0,
        evidence: [{ metric: 'channelLayout', value: 1, threshold: 2, unit: 'ch', note: 'Mono input' }],
        alternativeExplanations: ['Mono source has no stereo field instability.'],
      }));
    } else {
      const fl = stereo.hfFlutter;
      const ev = [
        { metric: 'hfCorrStd', value: fl.corrStd, threshold: T.d08.hfCorrStdWarn, unit: 'std', note: '20 ms 4-12 kHz correlation standard deviation' },
        { metric: 'hfCorrFrameDiffMean', value: fl.frameDiffMean, threshold: T.d08.hfCorrDiffWarn, unit: 'delta', note: 'Mean adjacent-frame HF correlation jump' },
        { metric: 'hfActiveFrames', value: fl.activeFrames, threshold: 10, unit: 'frames', note: 'Active 4-12 kHz frames analyzed' },
      ];
      if (fl.activeFrames < 10) {
        findings.push(makeFinding({
          defectId: 'D08',
          name: 'Stereo Smearing',
          observability: 'direct',
          status: 'UNKNOWN',
          severity: 0,
          confidence: 0.25,
          evidence: ev,
          alternativeExplanations: ['Insufficient 4-12 kHz energy to evaluate HF stereo phase stability.'],
          allowAuto: false,
        }));
      } else {
        const hitStd = fl.corrStd >= T.d08.hfCorrStdWarn;
        const hitDiff = fl.frameDiffMean >= T.d08.hfCorrDiffWarn;
        const detected = hitStd && hitDiff;
        const sev = detected
          ? clamp(Math.max((fl.corrStd - T.d08.hfCorrStdWarn) / 0.35, (fl.frameDiffMean - T.d08.hfCorrDiffWarn) / 0.35), 0.22, 1.0)
          : 0;
        const conf = detected ? clamp(0.55 + sev * 0.35, 0.55, 0.90) : 0.80;
        findings.push(makeFinding({
          defectId: 'D08',
          name: 'Stereo Smearing',
          observability: 'direct',
          status: detected ? 'DETECTED' : 'CLEAR',
          severity: sev,
          confidence: conf,
          timeRanges: fl.timeRanges,
          frequencyRanges: detected ? [{ lowHz: 4000, highHz: Math.min(12000, Math.round(sr * 0.44)) }] : [],
          evidence: ev,
          alternativeExplanations: [
            'Fast auto-panning, rotary speaker modulation, or ping-pong delays can increase frame-to-frame HF correlation variance.',
          ],
          recommendedProcessor: 'R04',
          recommendedStrength: clamp(sev * 0.55, 0.15, 0.55),
        }));
      }
    }
  }

  // --- D09: Clipping Artifacts (with Short/Medium/Severe Run Classification) ---
  {
    const cl = time.clipping;
    const tp = dynamics.truePeakDbtp;
    const ev = [
      { metric: 'totalClipRuns', value: cl.totalRuns, threshold: T.d09.minRunsToDetect, unit: 'runs', note: `short=${cl.shortRuns}, medium=${cl.mediumRuns}, severe=${cl.severeRuns}` },
      { metric: 'railSamples', value: cl.railSamples, threshold: 6, unit: 'samples', note: `Samples >= ${T.d09.railThreshold}` },
      { metric: 'truePeakDbtp', value: tp, threshold: T.d09.tpWarnDbtp, unit: 'dBTP', note: '4x oversampled True Peak' },
      { metric: 'irreversibleClipRatio', value: cl.irreversibleClipRatio, threshold: 0.5, unit: 'ratio', note: 'Share of severe (>24 samples) clipped runs' },
    ];
    const hasRuns = cl.totalRuns >= T.d09.minRunsToDetect;
    const hasTp = tp > T.d09.tpWarnDbtp;
    const detected = hasRuns || (cl.railSamples >= 12 && hasTp);
    const sev = detected
      ? clamp(Math.log10(1 + cl.totalRuns) / 2.2 + (cl.severeRuns > 0 ? 0.25 : 0) + (hasTp ? 0.15 : 0), 0.25, 1.0)
      : 0;
    const conf = detected
      ? clamp(0.55 + (hasRuns ? 0.25 : 0) + (hasTp ? 0.15 : 0), 0.55, 0.95)
      : 0.90;
    const repairableRuns = cl.shortRuns + cl.mediumRuns;
    findings.push(makeFinding({
      defectId: 'D09',
      name: 'Clipping Artifacts',
      observability: 'direct',
      status: detected ? 'DETECTED' : 'CLEAR',
      severity: sev,
      confidence: conf,
      timeRanges: cl.timeRanges.map(r => ({ startSec: r.startSec, endSec: r.endSec, score: r.samples })),
      evidence: ev,
      alternativeExplanations: [
        'Intentional brickwall hard-clipping in loud electronic/trap masters can trigger rail runs.',
        ...(cl.severeRuns > 0 ? ['Severe clipped runs (>24 samples) suffer irreversible information loss and cannot be accurately reconstructed.'] : []),
      ],
      recommendedProcessor: repairableRuns > 0 ? 'R05' : null,
      recommendedStrength: repairableRuns > 0 ? clamp(sev * 0.7, 0.2, 0.75) : 0,
      allowAuto: repairableRuns > 0 && cl.irreversibleClipRatio < 0.35 && cl.severeRuns < 5,
    }));
  }

  // --- D10: Temporal Artifacts (Clicks / Discontinuities / Frame-Boundary Dropouts) ---
  {
    const clicks = time.discontinuities.count;
    const steps = timeFreq.frameSteps.count;
    const ev = [
      { metric: 'discontinuityCount', value: clicks, threshold: T.d10.minClickCount, unit: 'events', note: 'Isolated 2nd-difference impulsive step spikes' },
      { metric: 'frameStepDropouts', value: steps, threshold: 1, unit: 'events', note: `Sudden 1-frame dropouts >= ${T.d10.frameStepDbWarn} dB` },
    ];
    const detected = clicks >= T.d10.minClickCount || steps >= 1;
    const sev = detected ? clamp((clicks / 10) + (steps / 4), 0.25, 1.0) : 0;
    const conf = detected ? clamp(0.52 + (clicks >= 3 ? 0.22 : 0) + (steps >= 1 ? 0.25 : 0), 0.52, 0.90) : 0.80;
    const ranges = [
      ...time.discontinuities.events.map(e => ({ startSec: e.sec, endSec: +(e.sec + 0.005).toFixed(4), score: e.spikeRatio })),
      ...timeFreq.frameSteps.timeRanges,
    ].slice(0, 24);
    findings.push(makeFinding({
      defectId: 'D10',
      name: 'Temporal Artifacts',
      observability: 'direct',
      status: detected ? 'DETECTED' : 'CLEAR',
      severity: sev,
      confidence: conf,
      timeRanges: ranges,
      evidence: ev,
      alternativeExplanations: [
        'Intentional vinyl crackle, glitch percussion, or sharp plucked transients may resemble clicks.',
      ],
      recommendedProcessor: 'R05',
      recommendedStrength: clamp(sev * 0.5, 0.15, 0.55),
    }));
  }

  // --- D11: Vocal Artifacts (stem-dependent — confidence capped, info-only) ---
  {
    const sibShare = spectral.sibilantShareDb;
    const sibRate = spectral.sibilantBurstRate;
    const ev = [
      { metric: 'sibilantShareDb', value: sibShare, threshold: T.d11.sibilantShareWarnDb, unit: 'dB', note: '5.5-9 kHz share of total energy (mixed audio proxy)' },
      { metric: 'sibilantBurstRate', value: sibRate, threshold: T.d11.sibilantBurstRateWarn, unit: 'ratio', note: 'Fraction of frames with elevated 5.5-9 kHz bursts' },
    ];
    const hit = sibShare >= T.d11.sibilantShareWarnDb && sibRate >= T.d11.sibilantBurstRateWarn;
    const sev = hit ? clamp((sibShare - T.d11.sibilantShareWarnDb) / 5.0 + sibRate, 0.2, 0.8) : 0;
    findings.push(makeFinding({
      defectId: 'D11',
      name: 'Vocal Artifacts',
      observability: 'stem-dependent',
      status: hit ? 'DETECTED' : 'CLEAR',
      severity: sev,
      confidence: hit ? Math.min(T.d11.maxConfidenceCap, 0.30 + sev * 0.22) : 0.45,
      frequencyRanges: hit ? [{ lowHz: 5500, highHz: 9000 }] : [],
      evidence: ev,
      alternativeExplanations: [
        'Mixed stereo analysis cannot isolate vocals from hi-hats, shakers, cymbals, or bright acoustic guitars.',
        'Information-only in V0.1 until validated vocal stem separation is available (autoProcessAllowed = false).',
      ],
      recommendedProcessor: 'R03',
      recommendedStrength: clamp(sev * 0.3, 0.1, 0.3),
      allowAuto: false,
    }));
  }

  // --- D12: Noise Contamination (Background Hiss / Stationary HF Floor / Mains Hum) ---
  {
    const floorDb = dynamics.noiseFloorDbfs;
    const qHfFlat = spectral.quietHfFlatness;
    const qFullFlat = spectral.quietFullFlatness ?? 0;
    const p15HfDb = spectral.p15HfDbfs ?? -120;
    const humDb = spectral.hum.prominenceDb;
    const ev = [
      { metric: 'noiseFloorDbfs', value: floorDb, threshold: T.d12.noiseFloorWarnDbfs, unit: 'dBFS', note: '5th-percentile 1s segment RMS level' },
      { metric: 'p15HfDbfs', value: p15HfDb, threshold: -46.0, unit: 'dBFS', note: 'Stationary 15th-percentile 8-16 kHz floor (separates continuous hiss from bursty cymbals)' },
      { metric: 'quietHfFlatness', value: qHfFlat, threshold: T.d12.quietHfFlatnessWarn, unit: 'ratio', note: 'HF flatness during quietest 15% of frames' },
      { metric: 'quietFullFlatness', value: qFullFlat, threshold: 0.14, unit: 'ratio', note: 'Full-band flatness during quietest 15% of frames' },
      { metric: 'humProminenceDb', value: humDb, threshold: T.d12.humPeakDbWarn, unit: 'dB', note: spectral.hum.hz ? `${spectral.hum.hz} Hz + harmonic narrowband prominence` : 'No mains hum detected' },
    ];
    // Hiss requires EITHER broadband noise in quiet gaps OR a stubbornly high stationary 8-16 kHz flat noise floor
    const hitQuietHiss = floorDb >= T.d12.noiseFloorWarnDbfs && qHfFlat >= T.d12.quietHfFlatnessWarn && qFullFlat >= 0.14;
    const hitStationaryHfHiss = p15HfDb >= -46.0 && qHfFlat >= 0.58;
    const hitHiss = hitQuietHiss || hitStationaryHfHiss;
    const hitHum = humDb >= T.d12.humPeakDbWarn;
    const detected = hitHiss || hitHum;
    const sev = detected
      ? clamp(
          Math.max(
            hitHiss ? (floorDb - T.d12.noiseFloorWarnDbfs) / 20 + (qHfFlat - T.d12.quietHfFlatnessWarn) : 0,
            hitHum ? (humDb - T.d12.humPeakDbWarn) / 18 : 0
          ),
          0.25,
          1.0
        )
      : 0;
    const conf = detected
      ? clamp(0.45 + (hitHiss ? 0.25 : 0) + (hitHum ? 0.35 : 0), 0.45, 0.90)
      : 0.75;
    const freqRanges = [];
    if (hitHiss) freqRanges.push({ lowHz: 6000, highHz: Math.min(18000, Math.round(sr * 0.46)) });
    if (hitHum && spectral.hum.hz) freqRanges.push({ lowHz: spectral.hum.hz - 5, highHz: spectral.hum.hz * 3 + 5 });
    findings.push(makeFinding({
      defectId: 'D12',
      name: 'Noise Contamination',
      observability: 'direct',
      status: detected ? 'DETECTED' : 'CLEAR',
      severity: sev,
      confidence: conf,
      frequencyRanges: freqRanges,
      evidence: ev,
      alternativeExplanations: [
        'Intentional analog tape hiss, room ambience, rain/field recordings, or vinyl noise floor can trigger hiss indicators.',
      ],
      recommendedProcessor: 'R03',
      recommendedStrength: clamp(sev * 0.5, 0.15, 0.55),
    }));
  }

  const detectedCount = findings.filter(f => f.detected).length;
  const autoEligibleCount = findings.filter(f => f.autoProcessAllowed).length;
  const unknownCount = findings.filter(f => f.status === 'UNKNOWN').length;

  return {
    ok: true,
    confidenceKind: 'heuristic',
    disclaimer: 'All confidence scores are V0.2 rule-based heuristics, not statistically calibrated probabilities. Acoustic anomalies do not prove AI generation.',
    findings,
    summary: {
      detectedCount,
      autoEligibleCount,
      unknownCount,
      clearCount: findings.length - detectedCount - unknownCount,
    },
  };
}
