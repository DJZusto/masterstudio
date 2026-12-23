/**
 * MASTER STUDIO® RESTORATION LAB — Heuristic Thresholds & Analysis Config
 *
 * IMPORTANT:
 * These thresholds are initial V0.1 engineering heuristics calibrated on
 * controlled synthetic signals and audio DSP theory. They are NOT statistically
 * validated universal ground truth and must always be reported as heuristic.
 */

export const ANALYSIS_CONFIG = Object.freeze({
  version: '0.2.0-r1',
  confidenceKind: 'heuristic',
  stftLong: Object.freeze({ fftSize: 4096, hopSize: 1024, window: 'hann', overlap: 0.75 }),
  stftShort: Object.freeze({ fftSize: 512, hopSize: 128, window: 'hann', overlap: 0.75 }),
  hpss: Object.freeze({ timeFrames: 9, freqBins: 9, maxFramesForHpss: 600 }),
  windowSec: 1.0,
  validation: Object.freeze({
    minSampleRate: 8000,
    maxSampleRate: 192000,
    minDurationSec: 0.25,
    silenceRmsDbfs: -70,
    dcWarnThreshold: 0.005,
    maxChannels: 2,
  }),
});

export const DEFECT_THRESHOLDS = Object.freeze({
  // Minimum confidence required before any processor may run automatically
  autoMinConfidence: 0.65,
  autoMinSeverity: 0.22,

  // D01: Spectral Smearing & Pre-Echo
  d01: Object.freeze({
    preEchoWarnDb: 6.5,       // Pre-onset (-22..-5ms) rise over baseline (-60..-30ms)
    preEchoSevereDb: 14.0,
    residualRatioWarn: 0.34,  // HPSS non-harmonic, non-percussive residual energy ratio
    fluxFlatWarn: 0.42,       // Over-smoothed transient spectral flux ratio
  }),

  // D02: High-Frequency Artifacts (Bandwidth Cutoff D02a + Comb Peaks D02b + Metallic Modulation D02c + HF Noise)
  d02: Object.freeze({
    cutoffDropWarnDb: 20.0,   // Sharp cliff between 10kHz and 0.45*sr
    cutoffUpperMaxDb: -48.0,  // Energy above cutoff relative to total
    combPeakWarn: 0.28,       // Periodic autocorrelation peak in 4–16kHz residual spectrum
    combPeakSevere: 0.55,
    hfFlatnessWarn: 0.52,     // Spectral flatness in 8–16kHz
    hfShareExcessDb: -9.5,    // Excess HF share relative to total
    modRoughnessWarn: 0.36,   // D02c: 15–60 Hz envelope modulation roughness in 3–10 kHz
    modRoughnessSevere: 0.68,
    modHfShareMinDb: -24.0,   // Require audible 3–10 kHz presence before flagging D02c
  }),

  // D03: Transient Degradation
  d03: Object.freeze({
    minTransientCount: 4,     // Fewer than 4 detected onsets -> UNKNOWN (could be pad/ambient)
    attackContrastLowDb: 4.5, // Weak peak-to-tail onset contrast
    shortCrestLowDb: 7.5,
    percussiveRatioLow: 0.14,
  }),

  // D04: Harmonic Distortion
  d04: Object.freeze({
    inharmonicRatioWarn: 0.38,
    midHighFlatnessWarn: 0.36, // 2–8 kHz flatness elevated alongside dense energy
    clipCooccurrenceBonus: 0.18,
  }),

  // D05: Dynamic Flattening (R06 Experimental only — autoProcessAllowed = false)
  d05: Object.freeze({
    lraLowLu: 3.0,
    plrLowDb: 6.5,
    medianCrestLowDb: 7.5,
  }),

  // D06: Spectral Masking (stem-dependent — confidence capped, autoProcessAllowed = false)
  d06: Object.freeze({
    mudShareWarnDb: -5.5,      // 200–600 Hz share of total spectrum
    midEntropyWarn: 0.78,
    maxConfidenceCap: 0.55,
  }),

  // D07: Phase Instability & Mono Compatibility (+ GCC-PHAT Fractional Inter-Channel Delay)
  d07: Object.freeze({
    lowCorrWarn: 0.25,         // 20–120 Hz L/R correlation
    lowCorrSevere: -0.25,
    globalCorrWarn: 0.15,
    monoLossWarnDb: -3.0,      // Stereo-to-mono fold-down power loss
    lowSideToMidWarnDb: -3.0,  // Excess low-end side energy
    minDelayMs: 0.30,          // Minimum consistent inter-channel delay to flag via GCC-PHAT
    maxDelayMs: 4.50,          // Above 4.5 ms is more likely artistic Haas/echo than phase drift
    minDelayConf: 0.58,        // GCC-PHAT peak-to-sidelobe confidence threshold
    delayCorrMax: 0.86,        // Only flag delay if low/mid correlation is actually degraded
  }),

  // D08: Stereo Smearing & HF Phase Flutter (D08a)
  d08: Object.freeze({
    hfCorrStdWarn: 0.24,       // Std dev of 20ms 4–12kHz L/R correlation
    hfCorrDiffWarn: 0.18,      // Mean frame-to-frame abs correlation jump
    sideFluxVarWarn: 0.30,
  }),

  // D09: Clipping Artifacts (sample-rate-invariant run durations in ms)
  d09: Object.freeze({
    railThreshold: 0.9985,
    minRunLength: 3,
    shortMaxMs: 0.35,   // ~17 samples @ 48 kHz (cleanly interpolable)
    mediumMaxMs: 1.50,  // ~72 samples @ 48 kHz (limited AR/cubic repair)
    tpWarnDbtp: 0.05,
    minRunsToDetect: 2,
  }),

  // D10: Temporal Artifacts (Clicks / Glitches / Frame Steps)
  d10: Object.freeze({
    spikeFactor: 14.0,
    minStepDelta: 0.12,
    minClickCount: 2,
    frameStepDbWarn: 18.0,
  }),

  // D11: Vocal Artifacts (stem-dependent — confidence capped, autoProcessAllowed = false)
  d11: Object.freeze({
    sibilantShareWarnDb: -11.5, // 5.5–9 kHz share bursts
    sibilantBurstRateWarn: 0.12,
    maxConfidenceCap: 0.50,
  }),

  // D12: Noise Contamination (Hiss / Hum)
  d12: Object.freeze({
    noiseFloorWarnDbfs: -52.0,
    quietHfFlatnessWarn: 0.45,
    humPeakDbWarn: 14.0,       // 50/60 Hz narrowband prominence over neighbors
  }),

  // Quality Gate V0.2: Musical Noise Index (MNI) for STFT suppression verification
  mni: Object.freeze({
    warn: 1.85,
    fail: 3.20,
    minResidualRmsDbfs: -54.0,
  }),
});
