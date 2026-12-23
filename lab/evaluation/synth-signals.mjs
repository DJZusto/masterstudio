/**
 * MASTER STUDIO® RESTORATION LAB — Deterministic Synthetic Signal & Defect Generator
 *
 * Generates mathematically known clean reference signals and controlled defect
 * injections for objective, training-data-free Phase 1–3 verification.
 */

import { mulberry32, Biquad, LR4, rbj, clamp } from '../core/dsp-math.mjs';

/**
 * Clean, balanced stereo musical test fixture:
 * - Warm harmonic chord progression with gentle dynamics (verse/chorus lift -> LRA ~ 5-7 LU)
 * - Clean punchy kick + crisp hi-hat/snare transients (well-separated, clean attack)
 * - Natural gentle stereo spread (stable phase, mono-safe low end < 120 Hz)
 * - Full-range spectral content up to ~17 kHz (no brickwall cutoff, no clipping, no hiss)
 */
export function makeCleanMusicalMix(sr = 48000, durationSec = 8, seed = 101) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rand = mulberry32(seed);
  const hpHat = new LR4('hp', 5500, sr);
  const lpHat = new LR4('lp', Math.min(17500, sr * 0.43), sr);

  const bpm = 110;
  const beatSamples = Math.round((60 / bpm) * sr);

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    // Macro musical dynamics (quiet intro/verse -> fuller chorus -> gentle fade)
    const section = (t % 8) < 3.5 ? 0.52 : (t % 8) < 7.2 ? 0.96 : 0.45;
    const envFade = Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (durationSec - t) / 0.15));
    const macro = section * envFade;

    // Mono-centered sub bass (55 Hz + 110 Hz)
    const beatPos = (i % beatSamples) / sr;
    const bassEnv = Math.exp(-beatPos * 3.2);
    const bass = 0.22 * bassEnv * (Math.sin(2 * Math.PI * 55 * t) + 0.45 * Math.sin(2 * Math.PI * 110 * t));

    // Gentle stereo harmonic pad (slightly detuned warm chord, positive correlation ~0.82)
    const padL = 0.10 * (
      Math.sin(2 * Math.PI * 220 * t) +
      0.7 * Math.sin(2 * Math.PI * 329.63 * t + 0.2) +
      0.5 * Math.sin(2 * Math.PI * 440 * t) +
      0.28 * Math.sin(2 * Math.PI * 880 * t) +
      0.14 * Math.sin(2 * Math.PI * 1760 * t) +
      0.06 * Math.sin(2 * Math.PI * 3520 * t)
    );
    const padR = 0.10 * (
      Math.sin(2 * Math.PI * 220.4 * t + 0.15) +
      0.7 * Math.sin(2 * Math.PI * 329.63 * t - 0.15) +
      0.5 * Math.sin(2 * Math.PI * 440.6 * t + 0.1) +
      0.28 * Math.sin(2 * Math.PI * 880 * t - 0.1) +
      0.14 * Math.sin(2 * Math.PI * 1760 * t + 0.15) +
      0.06 * Math.sin(2 * Math.PI * 3520 * t - 0.12)
    );

    // Clean kick transient on beats 0, 2 (mono centered, sharp pitch drop)
    const beatIdx = Math.floor(i / beatSamples);
    let kick = 0;
    if (beatIdx % 2 === 0 && beatPos < 0.14) {
      const fKick = 48 + 115 * Math.exp(-beatPos * 38);
      kick = 0.36 * Math.exp(-beatPos * 16) * Math.sin(2 * Math.PI * fKick * beatPos);
    }

    // Crisp hi-hat/snare transient on beats 1, 3 (short burst, natural top air up to 17.5 kHz)
    let hat = 0;
    const rawNoise = rand() * 2 - 1;
    const filtHat = lpHat.step(hpHat.step(rawNoise));
    if (beatIdx % 2 === 1 && beatPos < 0.075) {
      hat = 0.34 * Math.exp(-beatPos * 55) * filtHat;
    }

    // Subtle full-band air shimmer (keeps spectrum naturally populated up to 17 kHz without noise floor)
    const air = 0.012 * filtHat * (0.4 + 0.6 * bassEnv);

    L[i] = macro * (bass + kick + padL + hat * 0.95 + air);
    R[i] = macro * (bass + kick + padR + hat * 1.05 + air * 0.92);
  }

  return { channels: [L, R], sampleRate: sr, label: `clean-mix-${sr}` };
}

/** Pure sustained ambient pad (no percussion — tests D03 UNKNOWN guard) */
export function makeAmbientPad(sr = 48000, durationSec = 6) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const swell = 0.35 + 0.35 * Math.sin(2 * Math.PI * 0.25 * t - Math.PI / 2);
    const fade = Math.min(1, t / 0.5) * Math.min(1, Math.max(0, (durationSec - t) / 0.5));
    const g = 0.22 * swell * fade;
    L[i] = g * (Math.sin(2 * Math.PI * 196 * t) + 0.6 * Math.sin(2 * Math.PI * 293.66 * t) + 0.35 * Math.sin(2 * Math.PI * 392 * t));
    R[i] = g * (Math.sin(2 * Math.PI * 196.3 * t + 0.1) + 0.6 * Math.sin(2 * Math.PI * 294.1 * t - 0.1) + 0.35 * Math.sin(2 * Math.PI * 392.4 * t));
  }
  return { channels: [L, R], sampleRate: sr, label: 'clean-ambient-pad' };
}

/** Inject D01: Pre-echo smearing (15 ms reverse-envelope HF smear before percussive onsets) */
export function injectPreEcho(sr = 48000, durationSec = 6, seed = 201) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rand = mulberry32(seed);
  const bp = new Biquad(rbj('bp', 5000, 0.7, 0, sr));
  const step = Math.round(sr * 0.5);
  const preLen = Math.round(sr * 0.020);
  const postLen = Math.round(sr * 0.045);

  for (let onset = Math.round(sr * 0.4); onset < N - postLen; onset += step) {
    // Inject audible pre-echo ramp in [-20 ms .. -2 ms] before the transient
    for (let k = -preLen; k < 0; k++) {
      const idx = onset + k;
      if (idx < 0 || idx >= N) continue;
      const frac = (k + preLen) / preLen;
      const v = 0.08 * (frac * frac) * bp.step(rand() * 2 - 1);
      L[idx] += v;
      R[idx] += v;
    }
    // Sharp percussive transient
    for (let k = 0; k < postLen; k++) {
      const idx = onset + k;
      const env = Math.exp((-k / sr) * 75);
      const v = 0.62 * env * bp.step(rand() * 2 - 1);
      L[idx] += v;
      R[idx] += v;
    }
  }
  return { channels: [L, R], sampleRate: sr, label: 'defect-D01-preecho' };
}

/** Inject D02a: Steep bandwidth cutoff shelf at cutoffHz (simulating low-SR / codec LPF) */
export function injectBandwidthCutoff(base, cutoffHz = 12500) {
  const sr = base.sampleRate;
  const out = base.channels.map(ch => {
    const y = ch.slice();
    // 6-stage cascaded LR4 (~48 dB/oct brickwall shelf)
    const stages = [new LR4('lp', cutoffHz, sr), new LR4('lp', cutoffHz, sr), new LR4('lp', cutoffHz, sr)];
    for (let i = 0; i < y.length; i++) {
      let v = y[i];
      for (const st of stages) v = st.step(v);
      y[i] = v;
    }
    return y;
  });
  return { channels: out, sampleRate: sr, label: `defect-D02a-cutoff-${cutoffHz}Hz` };
}

/** Inject D02b: Periodic deconvolution comb peaks across 4.5–15 kHz (spacing = 800 Hz) */
export function injectCombArtifacts(base, spacingHz = 800, amp = 0.032) {
  const sr = base.sampleRate;
  const N = base.channels[0].length;
  const freqs = [];
  for (let f = 4800; f <= Math.min(15200, sr * 0.42); f += spacingHz) freqs.push(f);
  const out = base.channels.map((ch, cIdx) => {
    const y = ch.slice();
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      let comb = 0;
      for (let k = 0; k < freqs.length; k++) {
        comb += Math.sin(2 * Math.PI * freqs[k] * t + k * 0.7 + cIdx * 0.2);
      }
      y[i] += (amp / Math.sqrt(freqs.length)) * comb;
    }
    return y;
  });
  return { channels: out, sampleRate: sr, label: 'defect-D02b-comb-peaks' };
}

/** Inject D05: Extreme dynamic flattening (brickwall hyper-compression) */
export function injectDynamicFlattening(base) {
  const out = base.channels.map(ch => {
    const y = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      // Heavy tanh squash to crush PLR/Crest/LRA while staying safely below 0.85 (no rail clipping)
      y[i] = 0.72 * Math.tanh(ch[i] * 14.0);
    }
    return y;
  });
  return { channels: out, sampleRate: base.sampleRate, label: 'defect-D05-flattened' };
}

/** Inject D07: Low-frequency (<120 Hz) stereo phase inversion */
export function injectLowPhaseInversion(base) {
  const sr = base.sampleRate;
  const L = base.channels[0].slice();
  const R = base.channels[1].slice();
  const lpL = new LR4('lp', 120, sr);
  const hpL = new LR4('hp', 120, sr);
  const lpR = new LR4('lp', 120, sr);
  const hpR = new LR4('hp', 120, sr);
  for (let i = 0; i < R.length; i++) {
    // Phase-matched LR4 crossover on both channels; invert ONLY <120 Hz on R
    L[i] = hpL.step(L[i]) + lpL.step(L[i]);
    R[i] = hpR.step(R[i]) - lpR.step(R[i]);
  }
  return { channels: [L, R], sampleRate: sr, label: 'defect-D07-low-phase' };
}

/** Inject D08a: High-frequency (4-12 kHz) rapid stereo phase flutter */
export function injectHfPhaseFlutter(base, seed = 303) {
  const sr = base.sampleRate;
  const N = base.channels[0].length;
  const L = base.channels[0].slice();
  const R = base.channels[1].slice();
  const rand = mulberry32(seed);
  const hp = new LR4('hp', 4500, sr);
  const lp = new LR4('lp', Math.min(11500, sr * 0.42), sr);
  const flipEvery = Math.round(sr * 0.025); // Rapid 25 ms phase flips
  let sign = 1;
  for (let i = 0; i < N; i++) {
    if (i % flipEvery === 0) sign = -sign;
    const hf = 0.09 * lp.step(hp.step(rand() * 2 - 1));
    L[i] += hf;
    R[i] += hf * sign;
  }
  return { channels: [L, R], sampleRate: sr, label: 'defect-D08-hf-flutter' };
}

/** Inject D09: Hard Clipping (short/medium vs severe runs) */
export function injectClipping(base, drive = 3.2) {
  const out = base.channels.map(ch => {
    const y = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i] * drive;
      y[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    return y;
  });
  return { channels: out, sampleRate: base.sampleRate, label: `defect-D09-clip-${drive}x` };
}

/** Inject D10: Isolated sample step clicks & a sudden 1-frame dropout */
export function injectTemporalGlitches(base) {
  const sr = base.sampleRate;
  const L = base.channels[0].slice();
  const R = base.channels[1].slice();
  // 6 isolated step clicks
  for (const sec of [0.8, 1.7, 2.6, 3.9, 5.1, 6.4]) {
    const idx = Math.round(sec * sr);
    if (idx > 10 && idx < L.length - 10) {
      L[idx] = Math.max(-0.92, Math.min(0.92, L[idx] + (L[idx] >= 0 ? -0.58 : 0.58)));
    }
  }
  // 1 sudden 12 ms zero-dropout glitch right inside an active passage
  const dropStart = Math.round(4.2 * sr);
  const dropLen = Math.round(0.012 * sr);
  for (let i = dropStart; i < Math.min(L.length, dropStart + dropLen); i++) {
    L[i] = 0;
    R[i] = 0;
  }
  return { channels: [L, R], sampleRate: sr, label: 'defect-D10-clicks-dropout' };
}

/** Inject D12: Broadband background hiss + 60 Hz mains hum */
export function injectNoiseContamination(base, hissAmp = 0.018, humAmp = 0.025, seed = 404) {
  const sr = base.sampleRate;
  const N = base.channels[0].length;
  const rand = mulberry32(seed);
  const out = base.channels.map(ch => {
    const y = ch.slice();
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const hiss = hissAmp * (rand() * 2 - 1);
      const hum = humAmp * (Math.sin(2 * Math.PI * 60 * t) + 0.6 * Math.sin(2 * Math.PI * 120 * t));
      y[i] += hiss + hum;
    }
    return y;
  });
  return { channels: out, sampleRate: sr, label: 'defect-D12-hiss-hum' };
}

/**
 * V0.2 Inject D02c: AI Neural-Vocoder Metallic Shimmer / 3-10 kHz Periodic AM Modulation (32 Hz)
 * Strictly localized to specified [startSec, endSec] windows (default [1.8s, 4.6s]) so clean verses
 * stay unaffected and R01 time-range gating can be objectively verified!
 */
export function injectMetallicModulation(base, modHz = 32, depth = 0.78, startSec = 1.8, endSec = 4.6) {
  const sr = base.sampleRate;
  const N = base.channels[0].length;
  const sIdx = Math.max(0, Math.floor(startSec * sr));
  const eIdx = Math.min(N, Math.ceil(endSec * sr));
  const fade = Math.round(sr * 0.04);

  const out = base.channels.map((ch, cIdx) => {
    const y = new Float32Array(N);
    const lp3k = new LR4('lp', 3000, sr);
    const hp3k = new LR4('hp', 3000, sr);
    const lp10k = new LR4('lp', Math.min(10000, sr * 0.44), sr);
    const hp10k = new LR4('hp', Math.min(10000, sr * 0.44), sr);
    for (let i = 0; i < N; i++) {
      const x = ch[i];
      const low = lp3k.step(x);
      const upper = hp3k.step(x);
      const midHf = lp10k.step(upper);
      const air = hp10k.step(upper);
      let w = 0;
      if (i >= sIdx && i < eIdx) {
        w = 1;
        if (i - sIdx < fade) w = (i - sIdx) / fade;
        else if (eIdx - i < fade) w = (eIdx - i) / fade;
      }
      const t = i / sr;
      // Add metallic 3-10 kHz harmonic shimmer modulated at modHz (classic vocoder frame aliasing)
      const shimmerCarrier = 0.045 * (
        Math.sin(2 * Math.PI * 4200 * t + cIdx * 0.3) +
        0.85 * Math.sin(2 * Math.PI * 6100 * t - cIdx * 0.2) +
        0.65 * Math.sin(2 * Math.PI * 8200 * t + 0.5)
      );
      const am = 1 + depth * Math.sin(2 * Math.PI * modHz * t);
      const modBand = midHf * (1 + w * depth * 0.65 * Math.sin(2 * Math.PI * modHz * t)) + w * shimmerCarrier * am;
      y[i] = low + modBand + air;
    }
    return y;
  });
  return { channels: out, sampleRate: sr, label: `defect-D02c-metallic-${modHz}Hz` };
}

/**
 * V0.2 Inject D07b: Fractional Inter-Channel Phase Delay on Low/Mid Band (< 600 Hz)
 * Delays R channel < 600 Hz by delayMs (e.g. 1.25 ms = 60.0 samples @ 48 kHz) while keeping HF aligned.
 */
export function injectFractionalPhaseDelay(base, delayMs = 1.25) {
  const sr = base.sampleRate;
  const N = base.channels[0].length;
  const L = base.channels[0].slice();
  const R = base.channels[1].slice();
  const delaySamp = (delayMs / 1000) * sr;

  const lpL = new LR4('lp', 600, sr);
  const hpL = new LR4('hp', 600, sr);
  const lpR = new LR4('lp', 600, sr);
  const hpR = new LR4('hp', 600, sr);

  const loL = new Float32Array(N);
  const hiL = new Float32Array(N);
  const loR = new Float32Array(N);
  const hiR = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    loL[i] = lpL.step(L[i]);
    hiL[i] = hpL.step(L[i]);
    loR[i] = lpR.step(R[i]);
    hiR[i] = hpR.step(R[i]);
  }

  const outL = new Float32Array(N);
  const outR = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    outL[i] = loL[i] + hiL[i];
    const src = i - delaySamp;
    let delayedLoR = 0;
    if (src >= 0 && src < N - 1) {
      const idx = Math.floor(src);
      const frac = src - idx;
      delayedLoR = loR[idx] * (1 - frac) + loR[idx + 1] * frac;
    }
    outR[i] = delayedLoR + hiR[i];
  }
  return { channels: [outL, outR], sampleRate: sr, label: `defect-D07-delay-${delayMs}ms` };
}

// =========================================================================
// V0.2 Adversarial Genre Fixtures (5 Creative Genres — MUST NOT Be Destroyed
// in Conservative Mode! Zero False-Positive Auto-Destructions!)
// =========================================================================

/** Genre 1: Rock / Metal Overdriven Electric Guitar (intentional harmonic saturation, no rail clipping) */
export function makeRockOverdriveMix(sr = 48000, durationSec = 6, seed = 501) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rand = mulberry32(seed);
  const cabL = new LR4('lp', 6800, sr);
  const cabR = new LR4('lp', 6800, sr);
  const hpGtr = new LR4('hp', 120, sr);
  const hpHat = new LR4('hp', 6000, sr);
  const beatS = Math.round((60 / 132) * sr);

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const section = (t % 6) < 2.8 ? 0.65 : 0.95;
    const fade = Math.min(1, t / 0.05) * Math.min(1, Math.max(0, (durationSec - t) / 0.1));
    const g = section * fade;
    const bp = (i % beatS) / sr;

    // Power chord (E2 + B2 + E3) driven through soft tube overdrive + cabinet LPF (peak stays < 0.78!)
    const rawL = Math.sin(2 * Math.PI * 164.8 * t) + 0.8 * Math.sin(2 * Math.PI * 246.9 * t) + 0.55 * Math.sin(2 * Math.PI * 329.6 * t);
    const rawR = Math.sin(2 * Math.PI * 165.4 * t + 0.3) + 0.8 * Math.sin(2 * Math.PI * 247.5 * t - 0.2) + 0.55 * Math.sin(2 * Math.PI * 330.2 * t);
    const gtrL = 0.24 * cabL.step(Math.tanh(hpGtr.step(rawL) * 4.5));
    const gtrR = 0.24 * cabR.step(Math.tanh(rawR * 4.5));

    // Centered bass + punchy rock kick/snare
    const bass = 0.22 * Math.exp(-bp * 2.5) * Math.sin(2 * Math.PI * 82.4 * t);
    const kick = bp < 0.11 ? 0.34 * Math.exp(-bp * 18) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-bp * 35)) * bp) : 0;
    const cym = bp < 0.14 ? 0.10 * Math.exp(-bp * 16) * hpHat.step(rand() * 2 - 1) : 0;

    L[i] = g * (bass + kick + gtrL + cym);
    R[i] = g * (bass + kick + gtrR + cym * 0.92);
  }
  return { channels: [L, R], sampleRate: sr, label: 'genre-rock-overdrive' };
}

/** Genre 2: Lo-Fi Vinyl Hip-Hop (intentional warm LPF roll-off at ~10 kHz + gentle dusty warmth) */
export function makeLofiHipHopMix(sr = 48000, durationSec = 6, seed = 502) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rand = mulberry32(seed);
  const lpfL = new LR4('lp', 9500, sr);
  const lpfR = new LR4('lp', 9500, sr);
  const beatS = Math.round((60 / 84) * sr);

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const fade = Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (durationSec - t) / 0.15));
    const bp = (i % beatS) / sr;
    const bIdx = Math.floor(i / beatS);
    const section = (t % 6) < 3.0 ? 0.62 : 0.92;

    // Warm electric piano Rhodes-like 7th chord with subtle wow/flutter
    const pitchWobble = 1 + 0.002 * Math.sin(2 * Math.PI * 0.9 * t);
    const epL = 0.14 * (Math.sin(2 * Math.PI * 261.6 * pitchWobble * t) + 0.7 * Math.sin(2 * Math.PI * 329.6 * t) + 0.5 * Math.sin(2 * Math.PI * 392 * t) + 0.35 * Math.sin(2 * Math.PI * 493.9 * t));
    const epR = 0.14 * (Math.sin(2 * Math.PI * 262.1 * pitchWobble * t + 0.15) + 0.7 * Math.sin(2 * Math.PI * 329.6 * t - 0.1) + 0.5 * Math.sin(2 * Math.PI * 392.4 * t) + 0.35 * Math.sin(2 * Math.PI * 493.9 * t + 0.1));
    const sub = 0.24 * Math.exp(-bp * 2.8) * Math.sin(2 * Math.PI * 65.4 * t);
    const kick = bIdx % 2 === 0 && bp < 0.14 ? 0.34 * Math.exp(-bp * 15) * Math.sin(2 * Math.PI * (50 + 85 * Math.exp(-bp * 32)) * bp) : 0;
    const snare = bIdx % 2 === 1 && bp < 0.09 ? 0.22 * Math.exp(-bp * 28) * (rand() * 2 - 1) : 0;
    // Gentle warm vinyl room floor (well below D12 hiss threshold)
    const dust = 0.0012 * (rand() * 2 - 1);

    L[i] = fade * section * lpfL.step(sub + kick + snare + epL + dust);
    R[i] = fade * section * lpfR.step(sub + kick + snare * 0.95 + epR + dust);
  }
  return { channels: [L, R], sampleRate: sr, label: 'genre-lofi-hiphop' };
}

/** Genre 3: Wide Stereo Chorus Synth Pad (intentional time-varying stereo modulation, mono-safe bass) */
export function makeWideChorusPad(sr = 48000, durationSec = 6) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const fade = Math.min(1, t / 0.25) * Math.min(1, Math.max(0, (durationSec - t) / 0.3));
    const swell = 0.45 + 0.45 * Math.sin(2 * Math.PI * 0.2 * t - Math.PI / 2);

    // Mono-centered sub anchor (< 120 Hz)
    const sub = 0.24 * Math.sin(2 * Math.PI * 65.4 * t);
    // Wide lush chorus synth chord in mid/high with slow 0.45 Hz LFO phase sweep (not static delay!)
    const lfo = 1.6 * Math.sin(2 * Math.PI * 0.45 * t);
    const padL = 0.11 * (
      Math.sin(2 * Math.PI * 261.6 * t + lfo) +
      0.8 * Math.sin(2 * Math.PI * 392.0 * t + 1.2 * lfo) +
      0.6 * Math.sin(2 * Math.PI * 523.3 * t - 0.8 * lfo) +
      0.35 * Math.sin(2 * Math.PI * 1046.5 * t + lfo) +
      0.18 * Math.sin(2 * Math.PI * 2093.0 * t - lfo)
    );
    const padR = 0.11 * (
      Math.sin(2 * Math.PI * 261.6 * t - lfo + 0.7) +
      0.8 * Math.sin(2 * Math.PI * 392.0 * t - 1.2 * lfo - 0.6) +
      0.6 * Math.sin(2 * Math.PI * 523.3 * t + 0.8 * lfo + 0.5) +
      0.35 * Math.sin(2 * Math.PI * 1046.5 * t - lfo) +
      0.18 * Math.sin(2 * Math.PI * 2093.0 * t + lfo)
    );

    L[i] = fade * swell * (sub + padL);
    R[i] = fade * swell * (sub + padR);
  }
  return { channels: [L, R], sampleRate: sr, label: 'genre-wide-chorus-pad' };
}

/** Genre 4: Bright Acoustic Jazz Ride Cymbal + Upright Bass + Piano (natural crisp HF shimmer) */
export function makeBrightJazzCymbals(sr = 48000, durationSec = 6, seed = 504) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rand = mulberry32(seed);
  const hpRide = new LR4('hp', 5200, sr);
  const lpRide = new LR4('lp', Math.min(18000, sr * 0.44), sr);
  const beatS = Math.round((60 / 138) * sr);

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const fade = Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (durationSec - t) / 0.15));
    const bp = (i % beatS) / sr;
    const section = (t % 6) < 2.5 ? 0.58 : 0.92;

    // Walking upright bass (centered, clean fundamental)
    const noteHz = [65.4, 73.4, 82.4, 98.0][Math.floor(i / beatS) % 4];
    const bass = 0.26 * Math.exp(-bp * 3.8) * (Math.sin(2 * Math.PI * noteHz * t) + 0.35 * Math.sin(2 * Math.PI * noteHz * 2 * t));

    // Acoustic jazz piano comping
    const piano = 0.12 * Math.exp(-bp * 5.0) * (
      Math.sin(2 * Math.PI * 293.7 * t) +
      0.7 * Math.sin(2 * Math.PI * 369.9 * t) +
      0.5 * Math.sin(2 * Math.PI * 440.0 * t) +
      0.3 * Math.sin(2 * Math.PI * 587.3 * t)
    );

    // Natural bright ride cymbal ping + decay (bursty, NOT continuous flat hiss!)
    const rideNoise = lpRide.step(hpRide.step(rand() * 2 - 1));
    const ridePing = Math.sin(2 * Math.PI * 4850 * t) * 0.18 + Math.sin(2 * Math.PI * 7320 * t) * 0.12;
    const rideEnv = bp < 0.24 ? Math.exp(-bp * 16) : 0.02;
    const ride = 0.26 * rideEnv * (rideNoise + ridePing);

    L[i] = fade * section * (bass + piano * 0.95 + ride * 0.85);
    R[i] = fade * section * (bass + piano * 1.05 + ride * 1.05);
  }
  return { channels: [L, R], sampleRate: sr, label: 'genre-bright-jazz-cymbals' };
}

/** Genre 5: Loud Modern Commercial EDM Master (~-7.5 LUFS, clean soft-limited -0.6 dBTP, intentional high density) */
export function makeLoudEdmMix(sr = 48000, durationSec = 6, seed = 505) {
  const N = Math.round(sr * durationSec);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rand = mulberry32(seed);
  const hpHat = new LR4('hp', 7000, sr);
  const beatS = Math.round((60 / 128) * sr);

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const fade = Math.min(1, t / 0.04) * Math.min(1, Math.max(0, (durationSec - t) / 0.08));
    const bp = (i % beatS) / sr;
    const beatDur = beatS / sr;
    // Smooth-enveloped four-on-the-floor kick & sidechain duck (3 ms attack/release ramps -> zero step clicks!)
    const kickAtk = Math.min(1, bp / 0.002);
    const kickTail = bp < 0.16 ? Math.min(1, (0.16 - bp) / 0.010) : 0;
    const kick = kickTail > 0 ? 0.56 * kickAtk * kickTail * Math.exp(-bp * 16) * Math.sin(2 * Math.PI * (48 + 110 * Math.exp(-bp * 42)) * bp) : 0;
    const preDuck = bp > beatDur - 0.006 ? clamp((beatDur - bp) / 0.006, 0, 1) : 1;
    const duck = Math.min(1, bp / 0.14) * preDuck;
    const sub = 0.36 * duck * Math.sin(2 * Math.PI * 55 * t);
    // Realistic stereo supersaw: mono core + gentle phase-coherent stereo shimmer (no artificial 14 Hz L/R polarity flip!)
    const sawCore = 0.20 * duck * (Math.sin(2 * Math.PI * 220 * t) + 0.65 * Math.sin(2 * Math.PI * 440 * t) + 0.40 * Math.sin(2 * Math.PI * 660 * t) + 0.20 * Math.sin(2 * Math.PI * 1320 * t));
    const sawWide = 0.05 * duck * (Math.sin(2 * Math.PI * 220.4 * t + 0.4) + 0.4 * Math.sin(2 * Math.PI * 440.7 * t));
    const hatGate = bp > 0.22 && bp < 0.31 ? Math.min(1, (bp - 0.22) / 0.004) * Math.min(1, (0.31 - bp) / 0.008) : 0;
    const offHat = hatGate > 0 ? 0.22 * hatGate * Math.exp(-(bp - 0.22) * 32) * hpHat.step(rand() * 2 - 1) : 0;

    // Clean transparent commercial soft limiter at -0.8 dBFS (no digital flat-top rails!)
    L[i] = fade * 0.89 * Math.tanh((kick + sub + sawCore + sawWide + offHat) * 1.45);
    R[i] = fade * 0.89 * Math.tanh((kick + sub + sawCore - sawWide + offHat * 0.94) * 1.45);
  }
  return { channels: [L, R], sampleRate: sr, label: 'genre-loud-modern-edm' };
}
