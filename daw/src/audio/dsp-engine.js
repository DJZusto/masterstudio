/**
 * MASTER STUDIO Next-Gen AI DAW — Protected Web Audio Multi-Track DSP Engine
 * Provides:
 *   - Real multi-track audio playback, loop, metronome, clip split/dup/fade
 *   - Per-track Input Trim, HPF, Parametric EQ, VCA Comp, 4x Analog SAT (Tube/Tape),
 *     Constant-Power Pan, Log-dB Fader, AUX Reverb/Delay Sends, Real-time VU metering
 *   - MixBus + Master Bus Chain (Reversible Named AI Inserts, Low-End Mono Maker,
 *     M/S Width, Safety Limiter, LUFS-Matched A/B, Monitor/Codec Sim Filters)
 *   - Gain Staging (0dB Reset & Fader->Gain Fold), Track Link, 100+ Undo/Redo, WAV Export
 *
 * PROTECTED AUDIO CORE: Do NOT alter DSP math when working on UI/CSS.
 */
(function (root) {
  'use strict';

  const EPS = 1e-9;
  const dbToLin = (db) => (db <= -59.9 ? 0 : Math.pow(10, db / 20));
  const linToDb = (lin) => (lin <= 1e-5 ? -60 : Math.max(-60, 20 * Math.log10(lin)));

  // Log-scale fader mapping: t in [0,1] <-> dB in [-60(-inf), +6], expanded resolution around 0 dB (t=0.75)
  function faderPosToDb(t) {
    const x = Math.max(0, Math.min(1, t));
    if (x <= 0.005) return -60;
    if (x >= 0.75) return ((x - 0.75) / 0.25) * 6.0; // 0.75..1.0 -> 0..+6 dB
    // 0.005..0.75 -> -60..0 dB with gentle cubic curve giving fine control near 0 dB
    const u = (x - 0.005) / 0.745;
    return -60 * Math.pow(1 - u, 2.2);
  }

  function dbToFaderPos(db) {
    if (db <= -59.5) return 0;
    if (db >= 0) return 0.75 + (Math.min(6, db) / 6.0) * 0.25;
    const u = 1 - Math.pow(Math.max(0, -db / 60), 1 / 2.2);
    return 0.005 + u * 0.745;
  }

  function makeSatCurve(drive, mode) {
    const n = 2048;
    const curve = new Float32Array(n);
    const k = 1 + Math.max(0, drive) * 10;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      if (mode === 'tube') {
        // Asymmetric soft even-order (H2) harmonic saturation
        const biased = x + 0.14 * drive * x * x;
        curve[i] = Math.tanh(biased * k) / Math.tanh(k);
      } else {
        // Symmetric odd-order (H3) tape saturation
        curve[i] = Math.tanh(x * k * 1.15) / Math.tanh(k * 1.15);
      }
    }
    return curve;
  }

  function buildImpulseResponse(ctx, seconds, decay) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    let seed = 4242;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        ch[i] = rand() * env * (i < sr * 0.02 ? i / (sr * 0.02) : 1);
      }
    }
    return buf;
  }

  // Synthesize realistic 5-stem studio demo project (120 BPM, 8 bars = 16 sec)
  function createStudioDemoBuffers(sr, mode) {
    const dur = 16.0;
    const n = Math.floor(sr * dur);
    const bpm = 120;
    const beatSec = 60 / bpm;

    const mk = () => [new Float32Array(n), new Float32Array(n)];
    const drums = mk(), bass = mk(), keys = mk(), synth = mk(), vocal = mk();
    let seed = 9001;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };

    const chordRoots = [130.81, 164.81, 196.0, 246.94, 110.0, 130.81, 164.81, 196.0]; // Cmaj7 -> Am7
    const bassNotes = [65.41, 65.41, 55.0, 55.0, 43.65, 43.65, 49.0, 49.0]; // C2 -> A1 -> F1 -> G1
    const voxMel = [523.25, 587.33, 659.25, 587.33, 523.25, 440.0, 493.88, 523.25];

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const bar = Math.floor(t / (beatSec * 4));
      const beatF = (t / beatSec) % 4;
      const beatSub = (t / beatSec) % 1;
      const eighth = (t / (beatSec * 0.5)) % 1;

      // 1. Drums: Kick (1, 3), Snare (2, 4), Crisp Hi-hat (8ths)
      const kickHit = (beatF < 0.5 || (beatF >= 2.0 && beatF < 2.5)) ? Math.exp(-beatSub * 15) : 0;
      const kickPitch = 52 + 95 * Math.exp(-beatSub * 38);
      const kick = Math.sin(2 * Math.PI * kickPitch * t) * kickHit * 0.42;

      const snBeat = (beatF >= 1.0 && beatF < 1.5) || (beatF >= 3.0 && beatF < 3.5);
      const snEnv = snBeat ? Math.exp(-beatSub * 20) : 0;
      const snare = (Math.sin(2 * Math.PI * 195 * t) * 0.35 + rand() * 0.45) * snEnv * 0.30;
      const hat = rand() * Math.exp(-eighth * 42) * 0.09;
      drums[0][i] = kick + snare * 0.96 + hat * 0.7;
      drums[1][i] = kick + snare * 1.04 + hat * 1.25;

      // 2. Bass: Warm sub + harmonic pluck
      const bFreq = bassNotes[bar % bassNotes.length];
      const bEnv = Math.exp(-((t / (beatSec * 2)) % 1) * 2.2);
      const bSig = (Math.sin(2 * Math.PI * bFreq * t) * 0.28 + Math.sin(2 * Math.PI * bFreq * 2 * t) * 0.11 + Math.sin(2 * Math.PI * bFreq * 3 * t) * 0.04) * bEnv;
      if (mode === 'ai_rescue') {
        // Intentional low-end phase issue for live demonstration of AI Deep Cleaner
        bass[0][i] = bSig;
        bass[1][i] = -bSig * 0.85;
      } else {
        bass[0][i] = bSig;
        bass[1][i] = bSig;
      }

      // 3. Keys & Pad (Stereo Rhodes-like chord + slight 280 Hz mud so EQ/AI has real work)
      const cIdx = (bar % 2) * 4;
      const padEnv = 0.65 + 0.35 * Math.sin(2 * Math.PI * 0.25 * t);
      let kL = 0, kR = 0;
      for (let h = 0; h < 4; h++) {
        const f = chordRoots[cIdx + h];
        kL += Math.sin(2 * Math.PI * f * t) * 0.055;
        kR += Math.sin(2 * Math.PI * (f * 1.0025) * t + 0.6) * 0.055;
      }
      const mudTone = Math.sin(2 * Math.PI * 285 * t) * 0.075; // Realistic low-mid mud
      keys[0][i] = (kL + mudTone) * padEnv;
      keys[1][i] = (kR + mudTone * 0.9) * padEnv;

      // 4. Synth Pluck / Air Arp
      const arpNote = chordRoots[cIdx + (Math.floor(t / (beatSec * 0.5)) % 4)] * 2;
      const arpEnv = Math.exp(-eighth * 12);
      const arp = (Math.sin(2 * Math.PI * arpNote * t) + 0.35 * Math.sin(2 * Math.PI * arpNote * 2 * t)) * arpEnv * 0.10;
      const panL = 0.5 + 0.4 * Math.sin(2 * Math.PI * 0.35 * t);
      synth[0][i] = arp * panL;
      synth[1][i] = arp * (1 - panL);

      // 5. Lead Vocal Synth (Formant-like singing line + subtle sibilance)
      const vFreq = voxMel[bar % voxMel.length];
      const vibrato = 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t);
      const phrase = Math.sin(Math.PI * ((t / (beatSec * 2)) % 1));
      const vCore = (
        Math.sin(2 * Math.PI * vFreq * vibrato * t) * 0.14 +
        Math.sin(2 * Math.PI * vFreq * 2 * vibrato * t) * 0.07 +
        Math.sin(2 * Math.PI * vFreq * 3 * vibrato * t) * 0.045
      ) * Math.max(0, phrase);
      const sib = (((t * 2) % 1) < 0.09 ? rand() * 0.07 : 0);
      const shimmer = mode === 'ai_rescue' ? Math.sin(2 * Math.PI * 6900 * t) * 0.08 * Math.max(0, phrase) : 0;
      vocal[0][i] = vCore + sib + shimmer;
      vocal[1][i] = vCore + sib - shimmer * 0.7;
    }

    return [
      { id: 'trk_drums', name: 'Drums', role: 'drums', color: '#e8b856', pan: 0, depth: 0.25, faderDb: -1.5, trimDb: 0, sat: 0.15, satMode: 'tape', hpfHz: 28, auxReverb: 0.08, auxDelay: 0, bus: 'MixBus 1', buffers: drums },
      { id: 'trk_bass', name: 'Bass', role: 'bass', color: '#38d9c8', pan: 0, depth: 0.30, faderDb: -2.0, trimDb: 0, sat: 0.12, satMode: 'tube', hpfHz: 25, auxReverb: 0.0, auxDelay: 0, bus: 'MixBus 1', buffers: bass },
      { id: 'trk_keys', name: 'Keys & Pad', role: 'keys', color: '#7ea6ff', pan: -0.28, depth: 0.55, faderDb: -3.5, trimDb: 0, sat: 0.08, satMode: 'tube', hpfHz: 85, auxReverb: 0.22, auxDelay: 0.08, bus: 'MixBus 1', buffers: keys },
      { id: 'trk_synth', name: 'Synth Arp', role: 'synth', color: '#c48bff', pan: 0.34, depth: 0.50, faderDb: -4.0, trimDb: 0, sat: 0.05, satMode: 'tape', hpfHz: 110, auxReverb: 0.18, auxDelay: 0.22, bus: 'MixBus 1', buffers: synth },
      { id: 'trk_vocal', name: 'Lead Vocal', role: 'vocal', color: '#f27999', pan: 0, depth: 0.12, faderDb: 0.0, trimDb: 0, sat: 0.10, satMode: 'tube', hpfHz: 90, auxReverb: 0.16, auxDelay: 0.12, bus: 'Master', buffers: vocal },
    ];
  }

  const GROUP_BUS_IDS = ['Drums Bus', 'Bass Bus', 'Vocal Bus', 'Inst Bus'];

  function defaultGroupBuses() {
    return {
      'Drums Bus': { id: 'Drums Bus', name: 'Drums Bus', short: 'DRUMS', color: '#e8b856', faderDb: 0.0, mute: false, compOn: false, thresholdDb: -12.0, ratio: 3.0, attackMs: 20, releaseMs: 100, kneeDb: 6, satOn: false, sat: 0.14, satMode: 'tape', out: 'MixBus 1' },
      'Bass Bus':  { id: 'Bass Bus',  name: 'Bass Bus',  short: 'BASS',  color: '#38d9c8', faderDb: 0.0, mute: false, compOn: false, thresholdDb: -12.0, ratio: 3.0, attackMs: 15, releaseMs: 110, kneeDb: 6, satOn: false, sat: 0.14, satMode: 'tube', out: 'MixBus 1' },
      'Vocal Bus': { id: 'Vocal Bus', name: 'Vocal Bus', short: 'VOCAL', color: '#f27999', faderDb: 0.0, mute: false, compOn: false, thresholdDb: -14.0, ratio: 2.5, attackMs: 12, releaseMs: 90,  kneeDb: 6, satOn: false, sat: 0.10, satMode: 'tube', out: 'Master' },
      'Inst Bus':  { id: 'Inst Bus',  name: 'Inst Bus',  short: 'INST',  color: '#7ea6ff', faderDb: 0.0, mute: false, compOn: false, thresholdDb: -12.0, ratio: 2.0, attackMs: 25, releaseMs: 130, kneeDb: 6, satOn: false, sat: 0.12, satMode: 'tape', out: 'MixBus 1' },
    };
  }

  function normalizeGroupBuses(raw) {
    const def = defaultGroupBuses();
    if (!raw || typeof raw !== 'object') return def;
    for (const id of GROUP_BUS_IDS) {
      if (raw[id] && typeof raw[id] === 'object') {
        def[id] = Object.assign(def[id], raw[id], { id });
      }
    }
    return def;
  }

  // Pure Deterministic WSOLA Time-Stretch (Hann 50% OLA + Cross-Correlation Phase Lock)
  // + 4-Point Catmull-Rom Hermite Pitch Resampler (Non-Destructive Clip Pitch & Tempo)
  function wsolaStretchStereo(inL, inR, sr, targetLen) {
    const inLen = inL.length;
    if (inLen < 64 || targetLen < 64 || Math.abs(targetLen - inLen) <= 2) {
      return [inL.slice(0, targetLen), inR.slice(0, targetLen)];
    }
    const win = Math.max(256, Math.min(2048, (Math.round(sr * 0.028) & ~1))); // ~28ms even window
    const Hs = win >> 1; // 50% overlap -> exact unity Hann reconstruction
    const search = Math.min(Hs, Math.round(sr * 0.008)); // ±8ms waveform phase search
    const hann = new Float32Array(win);
    for (let i = 0; i < win; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / win));

    const outL = new Float32Array(targetLen);
    const outR = new Float32Array(targetLen);
    const wSum = new Float32Array(targetLen);

    // Mono analysis proxy for fast cross-correlation
    const mono = new Float32Array(inLen);
    for (let i = 0; i < inLen; i++) mono[i] = 0.5 * (inL[i] + inR[i]);

    const ratio = inLen / targetLen;
    let prevInPos = 0;
    for (let outPos = 0; outPos < targetLen; outPos += Hs) {
      const idealIn = Math.round(outPos * ratio);
      let bestIn = Math.max(0, Math.min(inLen - win, idealIn));
      if (outPos > 0 && inLen > win + 8) {
        const natPos = prevInPos + Hs; // Natural continuation of previous grain
        if (natPos >= 0 && natPos + Hs <= inLen) {
          const lo = Math.max(0, idealIn - search);
          const hi = Math.min(inLen - win, idealIn + search);
          let bestScore = -Infinity;
          let coarseBest = bestIn;
          // Coarse search (stride 4)
          for (let cand = lo; cand <= hi; cand += 4) {
            let dot = 0, eA = 1e-12, eB = 1e-12;
            for (let k = 0; k < Hs; k += 4) {
              const a = mono[natPos + k], b = mono[cand + k];
              dot += a * b; eA += a * a; eB += b * b;
            }
            const score = dot / Math.sqrt(eA * eB);
            if (score > bestScore) { bestScore = score; coarseBest = cand; }
          }
          // Fine refinement (±3 samples around coarse peak)
          bestScore = -Infinity;
          const fLo = Math.max(lo, coarseBest - 3), fHi = Math.min(hi, coarseBest + 3);
          for (let cand = fLo; cand <= fHi; cand++) {
            let dot = 0, eA = 1e-12, eB = 1e-12;
            for (let k = 0; k < Hs; k += 2) {
              const a = mono[natPos + k], b = mono[cand + k];
              dot += a * b; eA += a * a; eB += b * b;
            }
            const score = dot / Math.sqrt(eA * eB);
            if (score > bestScore) { bestScore = score; bestIn = cand; }
          }
        }
      }
      const copyLen = Math.min(win, targetLen - outPos, inLen - bestIn);
      for (let i = 0; i < copyLen; i++) {
        const w = hann[i];
        outL[outPos + i] += inL[bestIn + i] * w;
        outR[outPos + i] += inR[bestIn + i] * w;
        wSum[outPos + i] += w;
      }
      prevInPos = bestIn;
    }
    for (let i = 0; i < targetLen; i++) {
      if (wSum[i] > 1e-6) { outL[i] /= wSum[i]; outR[i] /= wSum[i]; }
    }
    return [outL, outR];
  }

  function hermiteResampleStereo(inL, inR, outLen) {
    const inLen = inL.length;
    if (inLen === outLen || inLen < 4 || outLen < 4) return [inL.slice(0, outLen), inR.slice(0, outLen)];
    const outL = new Float32Array(outLen);
    const outR = new Float32Array(outLen);
    const step = (inLen - 1) / Math.max(1, outLen - 1);
    const sample4 = (arr, pos) => {
      const i1 = Math.floor(pos);
      const t = pos - i1;
      const i0 = Math.max(0, i1 - 1);
      const i2 = Math.min(inLen - 1, i1 + 1);
      const i3 = Math.min(inLen - 1, i1 + 2);
      const y0 = arr[i0], y1 = arr[i1], y2 = arr[i2], y3 = arr[i3];
      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      return ((c3 * t + c2) * t + c1) * t + c0;
    };
    for (let i = 0; i < outLen; i++) {
      const pos = i * step;
      outL[i] = sample4(inL, pos);
      outR[i] = sample4(inR, pos);
    }
    return [outL, outR];
  }

  function processClipPitchTime(inL, inR, sr, pitchSemitones, timeStretch) {
    const pitch = Math.max(-12, Math.min(12, Number(pitchSemitones) || 0));
    const speed = Math.max(0.5, Math.min(2.0, Number(timeStretch) || 1.0));
    const pitchFactor = Math.pow(2, pitch / 12);
    const outLen = Math.max(64, Math.round(inL.length / speed));
    if (Math.abs(pitch) < 0.005 && Math.abs(speed - 1.0) < 0.002) {
      return [inL.slice(), inR.slice()];
    }
    const wsolaLen = Math.max(64, Math.round(outLen * pitchFactor));
    const [wL, wR] = Math.abs(wsolaLen - inL.length) > 2
      ? wsolaStretchStereo(inL, inR, sr, wsolaLen)
      : [inL, inR];
    if (Math.abs(pitch) < 0.005) return [wL, wR];
    return hermiteResampleStereo(wL, wR, outLen);
  }

  function hasClipPitchOrStretch(c) {
    return !!(c && (Math.abs(c.pitchSemitones || 0) > 0.01 || Math.abs((c.timeStretch || 1) - 1) > 0.002));
  }

  // Timeline reads use floor. Keep integer frame boundaries through seconds and JSON.
  function frameTime(n, sr) {
    const s = n / sr;
    return Math.floor(s * sr) < n ? s + Number.EPSILON * Math.max(1, s) : s;
  }

  // A split is a view into the original transform. Restarting the time stretcher
  // at a cut changes its overlap and phase. Persist frame coordinates only.
  const clipCache = new WeakMap();
  const lastTransform = new WeakMap();
  function transformRegion(c, sr) {
    const offset = Math.floor((c.offset || 0) * sr);
    const length = Math.floor(c.duration * sr);
    const pitch = c.pitchSemitones || 0, speed = c.timeStretch || 1;
    const reverse = !!c.reversed;
    const w = c.ptWindow;
    if (w && w.sr === sr && w.pitch === pitch && w.speed === speed && w.reverse === reverse &&
        w.offset === offset && w.length === length && w.base === c.baseDuration &&
        Number.isSafeInteger(w.first) && w.first >= 0 && Number.isSafeInteger(w.count) && w.count > 0 &&
        Number.isSafeInteger(w.from) && w.from >= 0 && w.from < Math.round(w.count / speed)) return w;
    const count = Math.round((c.baseDuration || c.duration * speed) * sr);
    return { sr, pitch, speed, reverse, first: offset, count, from: 0, offset, length };
  }

  function getClipProcessedPCM(t, c, srcL, srcR, sr) {
    if (!hasClipPitchOrStretch(c)) return null;
    const { first, count, from, length, pitch, speed, reverse } = transformRegion(c, sr);
    const key = [sr, first, count, pitch, speed, reverse].join('/');
    const hit = clipCache.get(c);
    if (hit && hit.key === key && hit.L === srcL && hit.R === srcR &&
        hit.from === from && hit.length === length) return hit.data;
    let parent = lastTransform.get(srcL);
    if (!parent || parent.key !== key || parent.R !== srcR) {
      const end = Math.min(srcL.length, srcR.length, first + count);
      const read = x => {
        const chunk = x.subarray(Math.max(0, first), end);
        return reverse ? chunk.slice().reverse() : chunk;
      };
      const pcm = end > first ? processClipPitchTime(read(srcL), read(srcR), sr, pitch, speed)
                              : [new Float32Array(0), new Float32Array(0)];
      parent = { key, R: srcR, pcm };
      lastTransform.set(srcL, parent);
    }
    const data = parent.pcm.map(x => x.subarray(from, from + length));
    clipCache.set(c, { key, L: srcL, R: srcR, from, length, data });
    return data;
  }

  const AUTO_RANGES = {
    volume: [-48, 6],
    pan: [-1, 1],
    auxReverb: [0, 1],
    auxDelay: [0, 1],
  };

  function defaultMixBus() {
    return {
      faderDb: 0.0,
      mute: false,
      sat: 0.12,
      satOn: false,
      satMode: 'tape',
      compOn: true,
      thresholdDb: -10.0,
      ratio: 2.0,
      attackMs: 30,
      releaseMs: 120,
      kneeDb: 6,
    };
  }

  function defaultTrackAutomation() {
    return { volume: [], pan: [], auxReverb: [], auxDelay: [] };
  }

  function defaultTrackSidechain() {
    return { enabled: false, sourceTrackId: null, thresholdDb: -24, depthDb: 6.0, attackMs: 8, releaseMs: 140, hpfHz: 60 };
  }

  function normalizeTrackExtras(t) {
    if (!t) return t;
    const baseAuto = defaultTrackAutomation();
    if (!t.automation || typeof t.automation !== 'object') {
      t.automation = baseAuto;
    } else {
      for (const k of Object.keys(baseAuto)) {
        if (!Array.isArray(t.automation[k])) t.automation[k] = [];
      }
    }
    t.sidechain = Object.assign(defaultTrackSidechain(), t.sidechain && typeof t.sidechain === 'object' ? t.sidechain : {});
    if (typeof t.scGrDb !== 'number') t.scGrDb = 0;
    return t;
  }

  // Cache only control-rate band levels. A new buffer or timeline edit invalidates them.
  const roleBands = new WeakMap();
  function roleBand(engine, t, low, sr, n, freq, changes=[]) {
    const [L,R=L] = t.buffers;
    const key = JSON.stringify([low,sr,n,freq,changes,t.clips.map(c=>[c.start,c.duration,c.offset,c.gainDb,c.reversed,c.fadeIn,c.fadeOut,c.fadeCurve,c.gainPoints,c.pitchSemitones,c.timeStretch,c.baseDuration,c.ptWindow])]);
    let cache=roleBands.get(L);
    if (!cache || cache.right!==R) {
      cache={right:R,entries:new Map()};
      roleBands.set(L,cache);
    }
    if (cache.entries.has(key)) return cache.entries.get(key);
    const levels=new Float32Array(n);
    const broadband=low ? new Float32Array(n) : null;
    const hop=Math.round(sr*0.02);
    const filters=roleFilters(freq,changes,sr,changes.length ? 2 : low ? 0.95 : 1.1);
    for (const c of t.clips) {
      const start = Math.round(c.start*sr), length = Math.round(c.duration*sr);
      const offset = Math.round((c.offset || 0)*sr), gain = dbToLin(c.gainDb || 0);
      const pcm=hasClipPitchOrStretch(c) ? getClipProcessedPCM(t,c,L,R,sr) : null;
      const left=pcm ? pcm[0] : L, right=pcm ? pcm[1] : R;
      const end = Math.min(length,n*hop-start);
      let l1=0,l2=0,r1=0,r2=0;
      let filter=0;
      // Process whole control blocks without per-sample timeline or envelope lookups.
      const fadeIn=(c.fadeIn || 0)*sr, fadeOut=(c.fadeOut || 0)*sr;
      const step=(!pcm && c.reversed) ? -1 : 1;
      const base=pcm ? 0 : offset+(step<0 ? length-1 : 0);
      const animated=!!c.gainPoints?.length;
      for (let from=Math.max(0,-start); from<end;) {
        const frame=Math.floor((start+from)/hop);
        while(filter+1<filters.length && filters[filter+1].frame<=frame) filter++;
        const {a1,a2,b}=filters[filter];
        const until=Math.min(end,(frame+1)*hop-start);
        const constant=!animated && from>=fadeIn && until<=length-fadeOut;
        let power=levels[frame], full=low ? broadband[frame] : 0;
        for (let i=from,j=base+step*from; i<until; i++,j+=step) {
          if (j<0 || j>=left.length) continue;
          let g=gain;
          if (!constant) {
            if (animated) g=dbToLin(engine.evalClipGainDb(c,i/sr));
            if (i<fadeIn) { const u=i/fadeIn; g*=c.fadeCurve==='lin'?u:Math.sin(u*Math.PI/2); }
            if (length-i<fadeOut) { const u=(length-i)/fadeOut; g*=c.fadeCurve==='lin'?u:Math.sin(u*Math.PI/2); }
          }
          const l=left[j]*g+a1*l1-a2*l2, r=right[j]*g+a1*r1-a2*r2;
          const yl=b*(l-l2), yr=b*(r-r2);
          l2=l1; l1=l; r2=r1; r1=r;
          power=Math.fround(power+(yl*yl+yr*yr)/(2*hop));
          if (low) full=Math.fround(full+(left[j]*left[j]+right[j]*right[j])*g*g/(2*hop));
        }
        levels[frame]=power;
        if (low) broadband[frame]=full;
        from=until;
      }
    }
    // Ignore broad drum transients without appreciable low-frequency energy.
    if (low) for(let i=0;i<n;i++) if(levels[i]<0.04*broadband[i]) levels[i]=0;
    if(cache.entries.size>=8) cache.entries.delete(cache.entries.keys().next().value);
    cache.entries.set(key,levels);
    return levels;
  }

  function vocalPart(track) {
    const name=(track.name||'').normalize('NFC').toLowerCase().replace(/[_./-]+/g,' ');
    if (/\b(back(?:ing)?(?:\s*(?:vocals?|vox))?|bgvs?|bvs?|harmon(?:y|ies)|choir|chorus)\b|백킹|배킹|코러스|화음/.test(name)) return 'backing';
    if (/\b(lead|main)(?:\s*(?:vocals?|vox))?\b|리드|메인/.test(name)) return 'lead';
    return 'unknown';
  }

  // Coefficients are computed once per retune, outside the audio loop.
  function roleFilters(freq,changes,sr,q) {
    return [{frame:0,freq},...changes].map(({frame,freq})=>{
      const w=2*Math.PI*freq/sr, alpha=Math.sin(w)/(2*q);
      return {frame,b:alpha/(1+alpha),a1:2*Math.cos(w)/(1+alpha),a2:(1-alpha)/(1+alpha)};
    });
  }

  function applyRoleEq(L,R,sr,start,env) {
    if(env.bands) {
      for(const band of env.bands) applyRoleEq(L,R,sr,start,band);
      return;
    }
    const filters=roleFilters(env.freq,env.changes||[],sr,env.q);
    const gain=env.gainCurve;
    let l1=0,l2=0,r1=0,r2=0,filter=0;
    const hop=Math.max(1,Math.round(env.hopSec*sr)),origin=Math.round(start*sr);
    for(let i=0;i<L.length;) {
      const frame=Math.floor((origin+i)/hop);
      const j=Math.min(gain.length-2,Math.max(0,frame));
      const end=Math.min(L.length,(frame+1)*hop-origin);
      while(filter+1<filters.length && filters[filter+1].frame<=j) filter++;
      const {a1,a2,b}=filters[filter];
      const step=frame===j ? (gain[j+1]-gain[j])/hop : 0;
      let amount=frame===j ? gain[j]-1+step*(origin+i-j*hop) : gain[j+1]-1;
      for(;i<end;i++,amount+=step) {
        const l=L[i]+a1*l1-a2*l2, r=R[i]+a1*r1-a2*r2;
        L[i]+=amount*b*(l-l2);
        R[i]+=amount*b*(r-r2);
        l2=l1;l1=l;r2=r1;r1=r;
      }
    }
  }

  // Estimate shared energy from simultaneous stereo windows, never independent track maxima.
  // Packed complex FFT: the sum of mirrored bin powers equals twice the L+R power.
  function scanConflict(engine,target,keys,low,sr,duration,sections) {
    const fft=root.MS_METRICS_CORE?.fftInPlace;
    if (!fft || !sections.length) return null;
    const size=2**Math.round(Math.log2(sr/(low?6:24)));
    const re=new Float64Array(size), im=new Float64Array(size);
    const hann=Float64Array.from({length:size},(_,i)=>0.5-0.5*Math.cos(2*Math.PI*i/(size-1)));
    const hz=sr/size, first=Math.ceil((low?45:1000)/hz), last=Math.floor((low?140:4200)/hz);
    const scores=new Float64Array(last+1), keyBins=new Float64Array(last+1), bed=new Float64Array(last+1);
    function spectrum(track,at,bins) {
      re.fill(0); im.fill(0);
      const [L,R=L]=track.buffers, origin=Math.round(at*sr)-size/2;
      const fader=track.automation?.volume?.length ? engine.evalTrackAutomation(track,'volume',at) : track.faderDb;
      const volume=dbToLin((track.trimDb||0)+(fader||0));
      let found=false;
      for (const c of track.clips) {
        const start=Math.round(c.start*sr)-origin, len=Math.round(c.duration*sr);
        if (start>=size || start+len<=0) continue;
        const off=Math.round((c.offset||0)*sr);
        const pcm=hasClipPitchOrStretch(c)?getClipProcessedPCM(track,c,L,R,sr):null;
        const left=pcm?pcm[0]:L, right=pcm?pcm[1]:R;
        const gain=volume*dbToLin(c.gainPoints?.length ? engine.evalClipGainDb(c,Math.max(0,at-c.start)) : c.gainDb||0);
        for(let i=Math.max(0,start);i<Math.min(size,start+len);i++){
          const j=pcm?i-start:off+(c.reversed?len-1-(i-start):i-start);
          if(j<0 || j>=left.length)continue;
          re[i]+=left[j]*hann[i]*gain;
          im[i]+=right[j]*hann[i]*gain;
          found=true;
        }
      }
      if (!found) return;
      fft(re,im);
      for(let i=first;i<=last;i++) {
        const j=size-i;
        bins[i]=Math.max(bins[i],(re[i]**2+im[i]**2+re[j]**2+im[j]**2)/(size*size));
      }
    }
    const plan=sections.map(section=>{
      scores.fill(0);
      const support=new Uint32Array(last+1);
      let shared=0,hits=0;
      const count=Math.max(1,Math.ceil((section.end-section.start)/Math.max(low?0.09:0.06,duration/320)));
      for(let k=0;k<count;k++){
        const at=section.start+(k+0.5)*(section.end-section.start)/count;
        keyBins.fill(0); bed.fill(0);
        for(const x of keys)spectrum(x,at,keyBins);
        spectrum(target,at,bed);
        let total=0;
        for(let i=first;i<=last;i++){
          const both=Math.min(keyBins[i],bed[i]);
          if(both<1e-8)continue;
          scores[i]+=Math.sqrt(both);
          support[i]++;
          total+=both;
        }
        if(total>1e-6){hits++;shared+=Math.sqrt(total);}
      }
      // A quiet passage gets less intervention even when the global style is aggressive.
      const pressure=Math.min(1,Math.sqrt(hits/count)*0.65+Math.min(1,shared/count*90)*0.35);
      const scale=hits ? Math.min(1,0.50+0.44*pressure+(section.label==='CHORUS'?0.06:0)) : 0;
      const peaks=[];
      const smooth=i=>scores[i]+0.45*((scores[i-1]||0)+(scores[i+1]||0));
      for(let i=first;i<=last && scale;i++){
        const score=smooth(i);
        if(score>0 && score>=smooth(i-1) && score>smooth(i+1))
          peaks.push({freq:Math.round(i*hz),score,support:support[i]});
      }
      peaks.sort((a,b)=>b.score-a.score);
      const main=peaks[0];
      const other=main && peaks.find(p=>p.score>=main.score*0.42 &&
        p.support>=Math.max(2,hits*0.1) && Math.abs(Math.log2(p.freq/main.freq))>=0.75);
      const primary=main ? +scale.toFixed(3) : 0;
      const secondary=other ? +(primary*0.8*other.score/main.score).toFixed(3) : 0;
      return {start:section.start,end:section.end,scale:primary,freq:main?.freq,
        second:other && {freq:other.freq,scale:secondary}};
    });
    // Keep the lower and upper filters in order even when peak strengths swap.
    const dual=plan.some(x=>x.second);
    const lanes=[[],[]];
    for(const {start,end,scale,freq,second} of plan) {
      const pair=[{scale,freq},second].sort((a,b)=>a.freq-b.freq);
      for(let i=0;i<2;i++) lanes[i].push({start,end,...(pair[i]||{scale:0})});
    }
    const bands=lanes.slice(0,dual?2:1).map(plan=>{
      const freq=plan.find(x=>x.freq)?.freq;
      let last=freq;
      for(const p of plan) {
        if(p.freq) last=p.freq;
        p.freq=last;
      }
      return {freq,plan};
    });
    if(!bands[0].freq) return null;
    return {...bands[0],bands};
  }

  function roleEnvelope(engine,t,patch,sr,duration,sections=null) {
    const instrument=patch.keyTrackId!=null;
    const low=!instrument && patch.keyRole==='drums';
    const dynamic=patch.mode==='band';
    const backingVocal=dynamic && patch.backingVocal && t.role==='vocal' && vocalPart(t)==='backing';
    const supported=instrument ? ['keys','guitar','synth','drums','lead'] : ['vocal','drums'];
    if (!supported.includes(patch.keyRole) || !Number.isFinite(duration) || duration<=0) return null;
    if (t.sidechain?.enabled || t.frozen || !t.buffers?.[0] || !t.clips?.length ||
        !(low ? t.role==='bass' : backingVocal || (!patch.backingVocal && ['keys','guitar','synth'].includes(t.role)))) return null;
    const sources=engine.roleSources || engine.tracks;
    const solo=sources.some(x=>x.solo);
    function active(x) {
      const bus=engine.groupBuses?.[x.bus];
      return !x.mute && (!solo || x.solo) && !bus?.mute &&
        !(engine.mixBus?.mute && (x.bus==='MixBus 1' || bus?.out==='MixBus 1'));
    }
    if (!active(t)) return null;
    let keys=sources.filter(x=>x.role===patch.keyRole);
    if (instrument) keys=keys.filter(x=>x.id===patch.keyTrackId);
    else if (dynamic && !low) {
      const leads=keys.filter(x=>vocalPart(x)==='lead');
      const unknown=keys.filter(x=>vocalPart(x)==='unknown');
      if (leads.length) keys=leads;
      else if (unknown.length===1) keys=unknown;
      else if (backingVocal) return null;
      else keys=unknown;
    }
    keys=keys.filter(x=>x!==t && active(x) && !x.frozen && x.buffers?.[0] && x.clips?.length);
    if (!keys.length) return null;
    if(sections?.length && dynamic && root.MS_METRICS_CORE?.fftInPlace) {
      const measured=scanConflict(engine,t,keys,low,sr,duration,sections);
      if(!measured)return null;
      Object.assign(patch,measured);
    }
    if(dynamic && patch.bands?.length) {
      const bands=patch.bands.map(({freq,plan})=>roleEnvelope(engine,t,
        {...patch,bands:null,freq,plan,adaptive:true},sr,duration)).filter(Boolean);
      if(!bands.length) return null;
      const grDbCurve=new Float32Array(bands[0].grDbCurve.length);
      let peakGrDb=0,overlap=0;
      const limit=Math.min(1.6,patch.depthDb);
      for(let i=0;i<grDbCurve.length;i++) {
        let total=0;
        for(const band of bands) total+=band.grDbCurve[i];
        const ratio=total>limit ? limit/total : 1;
        for(const band of bands) {
          const value=band.grDbCurve[i]*=ratio;
          band.gainCurve[i]=dbToLin(-value);
          grDbCurve[i]=Math.max(grDbCurve[i],value);
        }
        peakGrDb=Math.max(peakGrDb,grDbCurve[i]);
        if(grDbCurve[i]>0.1) overlap++;
      }
      for(const band of bands) band.peakGrDb=band.grDbCurve.reduce((a,b)=>Math.max(a,b),0);
      return {...bands[0],bands,grDbCurve,peakGrDb,overlap};
    }
    const freq=patch.freq || (low?85:2200);
    const hopSec=Math.round(sr*0.02)/sr, n=Math.ceil(duration/hopSec)+1;
    const changes=[];
    let center=freq;
    if(patch.adaptive) for(const p of patch.plan) {
      if(p.freq!==center) {
        center=p.freq;
        changes.push({frame:Math.round(p.start/hopSec),freq:center});
      }
    }
    function powerAt(x,i) {
      const group=engine.groupBuses?.[x.bus];
      const busDb=(group?.faderDb || 0) + (x.bus==='MixBus 1' || group?.out==='MixBus 1' ? (engine.mixBus?.faderDb || 0) : 0);
      const fader=x.automation?.volume?.length ? engine.evalTrackAutomation(x,'volume',i*hopSec) : x.faderDb;
      return dbToLin((x.trimDb||0)+(fader||0)+busDb)**2;
    }
    const keyPower=new Float32Array(n);
    for (const x of keys) {
      const p=roleBand(engine,x,low,sr,n,freq,changes);
      const scale=x.automation?.volume?.length ? null : powerAt(x,0);
      for (let i=0;i<n;i++) keyPower[i]=Math.max(keyPower[i],p[i]*(scale ?? powerAt(x,i)));
    }
    const backing=roleBand(engine,t,low,sr,n,freq,changes);
    const backingScale=t.automation?.volume?.length ? null : powerAt(t,0);
    const gainCurve=new Float32Array(n),grDbCurve=new Float32Array(n);
    const depth=Math.max(0,Math.min(1.6,Number(patch.depthDb)||0));
    let peakGrDb=0,env=0,overlap=0,prior=0,sectionIndex=0;
    for(let i=0;i<n;i++){
      const k=keyPower[i], a=backing[i]*(backingScale ?? powerAt(t,i));
      const onset=!low || k>prior*2;
      prior=0.65*prior+0.35*k;
      let amount=0;
      if(onset && k>(low?1e-5:3e-6) && a>(low?1e-5:1e-6) && a>k*0.04){
        const plan=patch.plan;
        while(plan && sectionIndex+1<plan.length && i*hopSec>=plan[sectionIndex].end) sectionIndex++;
        const scale=plan?.[sectionIndex]?.scale ?? 1;
        amount=depth*scale*Math.min(1,Math.max(0,(10*Math.log10(a/k)+14)/14));
        if(amount>0.1) overlap++;
      }
      env+=(amount-env)*(amount>env ? (low?0.9:0.45) : (low?0.26:0.14));
      if(env<0.005) env=0;
      peakGrDb=Math.max(peakGrDb,env);
      grDbCurve[i]=env;gainCurve[i]=dbToLin(-env);
    }
    // Fade out only the correction, leaving dry audio untouched during retuning.
    for(const {frame} of changes) {
      for(let i=Math.max(0,frame-4);i<=Math.min(n-1,frame+4);i++) {
        grDbCurve[i]*=Math.max(0,(Math.abs(i-frame)-1)/3);
        gainCurve[i]=dbToLin(-grDbCurve[i]);
      }
    }
    if(overlap<3 || peakGrDb<0.15) return null;
    const result={hopSec,grDbCurve,gainCurve,peakGrDb,overlap};
    if (dynamic) {
      result.freq=freq;
      result.changes=changes;
      result.q=patch.adaptive ? 2.2 : low ? 1.25 : 1.4;
    }
    return result;
  }

  function computeSidechainEnvelope(engine, targetTrack, sr, duration) {
    const sc = targetTrack && targetTrack.sidechain;
    if (!sc?.enabled && !engine.master?.abBypass) {
      const role=targetTrack?.inserts?.find(ins=>!ins.bypass && ins.domainId==='v2_role_space')?.patch?.roleSpace;
      if (role) return roleEnvelope(engine,targetTrack,role,sr,duration);
    }
    if (!sc || !sc.enabled || !sc.sourceTrackId || sc.sourceTrackId === targetTrack.id) return null;
    const srcTrack = (engine.roleSources || engine.tracks).find((x) => x.id === sc.sourceTrackId);
    if (!srcTrack || !srcTrack.buffers || !srcTrack.buffers[0] || !srcTrack.clips || !srcTrack.clips.length) return null;
    const dur = Math.max(0.05, duration || engine.duration || 0.1);
    const hopSec = 0.004; // 4ms control rate (250 Hz), zero latency
    const hopSamp = Math.max(16, Math.round(sr * hopSec));
    const totalFrames = Math.max(2, Math.ceil(dur / hopSec) + 1);
    const gainCurve = new Float32Array(totalFrames);
    const grDbCurve = new Float32Array(totalFrames);

    const srcL = (srcTrack.frozen && srcTrack.frozenBuffers) ? srcTrack.frozenBuffers[0] : srcTrack.buffers[0];
    const srcR = (srcTrack.frozen && srcTrack.frozenBuffers) ? srcTrack.frozenBuffers[1] : (srcTrack.buffers[1] || srcL);
    const rendered = srcTrack.clips.map(c => getClipProcessedPCM(srcTrack, c, srcL, srcR, sr));
    const trimLin = dbToLin(srcTrack.trimDb || 0);
    const hpfHz = Math.max(20, Math.min(500, sc.hpfHz || 60));
    const dt = 1 / sr;
    const rc = 1 / (2 * Math.PI * hpfHz);
    const hpfAlpha = rc / (rc + dt);
    const thrDb = Math.max(-48, Math.min(0, sc.thresholdDb ?? -24));
    const depthDb = Math.max(0, Math.min(24, sc.depthDb ?? 6));
    const atkCoeff = 1 - Math.exp(-hopSec / Math.max(0.001, (sc.attackMs || 8) / 1000));
    const relCoeff = 1 - Math.exp(-hopSec / Math.max(0.015, (sc.releaseMs || 140) / 1000));

    let hpY = 0, hpPrevX = 0, envGrDb = 0, peakGrDb = 0;
    for (let f = 0; f < totalFrames; f++) {
      const t0 = f * hopSec;
      const t1 = t0 + hopSec;
      let pk = 0, sq = 0, cnt = 0;
      for (let ci = 0; ci < srcTrack.clips.length; ci++) {
        const c = srcTrack.clips[ci];
        if (c.start >= t1 || c.start + c.duration <= t0) continue;
        const sStart = Math.max(0, Math.floor((t0 - c.start) * sr));
        const sEnd = Math.min(Math.floor(c.duration * sr), Math.ceil((t1 - c.start) * sr));
        const off0 = Math.floor((c.offset || 0) * sr);
        const cLen = Math.floor(c.duration * sr);
        const baseLin = dbToLin(c.gainDb || 0) * trimLin;
        const pcm = rendered[ci], left = pcm ? pcm[0] : srcL, right = pcm ? pcm[1] : srcR;
        for (let i = sStart; i < sEnd; i += 2) {
          const idx = pcm ? i : c.reversed ? (off0 + cLen - 1 - i) : (off0 + i);
          if (idx < 0 || idx >= left.length) continue;
          const gain = c.gainPoints?.length ? dbToLin(engine.evalClipGainDb(c, i / sr)) * trimLin : baseLin;
          const mono = 0.5 * (left[idx] + right[idx]) * gain;
          hpY = hpfAlpha * (hpY + mono - hpPrevX);
          hpPrevX = mono;
          const a = Math.abs(hpY);
          if (a > pk) pk = a;
          sq += hpY * hpY;
          cnt++;
        }
      }
      const rms = cnt ? Math.sqrt(sq / cnt) : 0;
      const det = 0.55 * pk + 0.45 * rms;
      const lvlDb = 20 * Math.log10(Math.max(1e-7, det));
      let targetGrDb = 0;
      if (lvlDb > thrDb && depthDb > 0.01) {
        const over = lvlDb - thrDb;
        targetGrDb = depthDb * (1 - Math.exp(-over / 8));
      }
      envGrDb += (targetGrDb > envGrDb ? atkCoeff : relCoeff) * (targetGrDb - envGrDb);
      if (envGrDb > peakGrDb) peakGrDb = envGrDb;
      grDbCurve[f] = envGrDb;
      gainCurve[f] = dbToLin(-envGrDb);
    }
    return { hopSec, gainCurve, grDbCurve, peakGrDb: Number(peakGrDb.toFixed(2)) };
  }

  function applyTransparentCeilingLimiter(L, R, sr, ceilingLin) {
    const n = L.length;
    if (!n || !Number.isFinite(ceilingLin) || ceilingLin <= 0) return { L, R, peakGrDb: 0 };
    const lookSamp = Math.max(8, Math.round(sr * 0.002)); // 2ms transparent lookahead
    const relCoeff = Math.exp(-1 / Math.max(1, sr * 0.065)); // 65ms smooth release
    const atkCoeff = Math.exp(-1 / Math.max(1, lookSamp * 0.5));
    // The queue only holds samples in [i, i+lookSamp]. Preserve Float32
    // rounding and the original linked attack/release without three file-sized arrays.
    const cap = lookSamp + 1;
    const indices = new Int32Array(cap), gains = new Float32Array(cap);
    let head = 0, tail = 0, next = 0, g = 1, minG = 1;
    for (let i = 0; i < n; i++) {
      while (head < tail && indices[head%cap] < i) head++;
      while (next < n && next <= i+lookSamp) {
        const a = Math.max(Math.abs(L[next]), Math.abs(R[next]));
        const v = a > ceilingLin ? Math.fround(ceilingLin/a) : 1;
        while (tail > head && gains[(tail-1)%cap] >= v) tail--;
        indices[tail%cap] = next++;
        gains[tail++%cap] = v;
      }
      const target = gains[head%cap];
      if (target < g) g = target + (g - target) * atkCoeff;
      else g = target + (g - target) * relCoeff;
      const peak = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (peak > ceilingLin) g = Math.min(g,Math.fround(ceilingLin/peak));
      if (g < minG) minG = g;
      L[i] *= g;
      R[i] *= g;
    }
    return { L, R, peakGrDb: Number(linToDb(minG).toFixed(2)) };
  }

  class MSAudioEngine {
    constructor(opts) {
      this.ctx = null;
      this.sampleRate = 48000;
      this.bpm = 120;
      this.duration = 16.0;
      this.playing = false;
      this.loop = true;
      this.metronome = false;
      this.playStartCtxTime = 0;
      this.playOffsetSec = 0;
      this.tracks = [];
      this.selectedTrackId = null;
      this.linkedTrackIds = new Set();

      // Master & Bus state
      this.mixBus = defaultMixBus();
      this.groupBuses = defaultGroupBuses();
      this.aux = { reverbDb: -4.0, delayDb: -6.0, mute: false, irId: 'studio_plate', preDelayMs: 14, customIrName: null };
      this._customIrPCM = null;
      this.master = {
        faderDb: 0.0,
        trimDb: 0.0,
        ceilingDbtp: -1.0,
        stereoWidth: 1.0,
        monoBelowHz: 0,
        inserts: [], // Reversible named AI plugins
        abBypass: false,
        lufsMatchEnabled: true,
        abTrimDb: 0.0,
        dim: false,
        limiterOn: true,
        monitorMode: 'full', // full | mono | side | band_low | band_mid | band_high | sim_phone | sim_aac128 | sim_ogg160
      };

      // Undo/Redo History (120+ steps)
      this.history = [];
      this.historyIdx = -1;
      this.snapshots = [];
      this.clipboardClip = null;
      this.referenceMetrics = null;
      this.referenceName = null;
      this.lyrics = [];

      // Runtime Web Audio graph handles
      this.activeNodes = null;
      this.trackMeters = new Map();
      this.masterAnalyserL = null;
      this.masterAnalyserR = null;
      this.masterFreqBuf = new Uint8Array(1024);
      this.metroTimer = null;

      this.liveMomentaryLufs = -70;
      this.livePhaseCorr = 1.0;
      this.liveMasterVuL = 0;
      this.liveMasterVuR = 0;
      this.liveMasterPeakDb = -60;
      this.liveLimiterGrDb = 0;
      this.liveMixBusGrDb = 0;
      this.lastBounceMetrics = null;
      this.liveTimeBufL = new Float32Array(1024);
      this.liveTimeBufR = new Float32Array(1024);
      if (opts && opts.empty) this.initEmptyProject();
      else this.initDemoProject('studio');
    }

    releaseCachedBuffers() {
      for (const t of this.tracks) {
        t._audioBuf = null;
        t._audioBufSrc = null; t._audioBufRight = null;
        if (Array.isArray(t.clips)) {
          for (const c of t.clips) clipCache.delete(c);
          lastTransform.delete(t.buffers?.[0]);
          lastTransform.delete(t.frozenBuffers?.[0]);
        }
      }
      this._reverbIr = null;
      this._reverbIrKey = '';
    }

    initEmptyProject() {
      this.stop();
      this.releaseCachedBuffers();
      this.tracks = [];
      this.lyrics = [];
      this.bpm = 120;
      this.duration = 16.0;
      this.playOffsetSec = 0;
      this.selectedTrackId = null;
      this.mixBus = defaultMixBus();
      this.groupBuses = defaultGroupBuses();
      this.aux = { reverbDb: -4.0, delayDb: -6.0, mute: false, irId: 'studio_plate', preDelayMs: 14, customIrName: null };
      this._customIrPCM = null;
      this.master.faderDb = 0.0;
      this.master.trimDb = 0.0;
      this.master.ceilingDbtp = -1.0;
      this.master.stereoWidth = 1.0;
      this.master.monoBelowHz = 0;
      this.master.inserts = [];
      this.master.abBypass = false;
      this.master.lufsMatchEnabled = true;
      this.master.abTrimDb = 0;
      this.master.dim = false;
      this.master.limiterOn = true;
      this.master.monitorMode = 'full';
      this.snapshots = [];
      this.clipboardClip = null;
      this.referenceMetrics = null;
      this.referenceName = null;
      this.lastBounceMetrics = null;
      this.linkedTrackIds.clear();
      this.history = [];
      this.historyIdx = -1;
    }

    ensureContext() {
      if (!this.ctx) {
        const AC = root.AudioContext || root.webkitAudioContext;
        this.ctx = new AC({ sampleRate: 48000 });
        this.sampleRate = this.ctx.sampleRate;
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    initDemoProject(mode) {
      this.stop();
      const raw = createStudioDemoBuffers(this.sampleRate, mode || 'studio');
      this.tracks = raw.map((t) => ({
        id: t.id,
        name: t.name,
        role: t.role,
        color: t.color,
        pan: t.pan,
        depth: t.depth,
        faderDb: t.faderDb,
        trimDb: t.trimDb,
        mute: false,
        solo: false,
        arm: false,
        sat: t.sat,
        satOn: t.sat > 0.05,
        satMode: t.satMode,
        hpfHz: t.hpfHz,
        lpfHz: 20000,
        eq: [
          { freq: 45, q: 0.7, gainDb: 0, type: 'lowshelf' },
          { freq: 110, q: 1.2, gainDb: 0, type: 'peaking' },
          { freq: 280, q: 1.3, gainDb: 0, type: 'peaking' },
          { freq: 560, q: 1.5, gainDb: 0, type: 'peaking' },
          { freq: 1800, q: 1.2, gainDb: 0, type: 'peaking' },
          { freq: 3200, q: 1.4, gainDb: 0, type: 'peaking' },
          { freq: 6600, q: 2.2, gainDb: 0, type: 'peaking' },
          { freq: 11500, q: 0.7, gainDb: 0, type: 'highshelf' },
        ],
        comp: { on: false, topology: 'VCA', thresholdDb: -16, ratio: 2.5, attackMs: 18, releaseMs: 100 },
        auxReverb: t.auxReverb,
        auxDelay: t.auxDelay,
        bus: t.bus,
        inserts: [], // Named AI inserts applied to this track
        automation: defaultTrackAutomation(),
        sidechain: defaultTrackSidechain(),
        frozen: false,
        frozenBuffers: null,
        synthMeta: null,
        buffers: t.buffers, // [Float32Array L, Float32Array R]
        clips: [{ id: t.id + '_c1', start: 0, offset: 0, duration: 16.0, fadeIn: 0.005, fadeOut: 0.04, fadeCurve: 'exp', gainDb: 0, gainPoints: [], invertPhase: false, reversed: false }],
        vuLevel: 0,
        vuPeak: 0,
        scGrDb: 0,
      }));
      this.duration = 16.0;
      this.selectedTrackId = this.tracks[4].id; // Lead Vocal default selected
      this.master.inserts = [];
      this.snapshots = [];
      this.master.abBypass = false;
      this.master.abTrimDb = 0;
      this.linkedTrackIds.clear();
      this.pushHistory('Init Demo Project (' + (mode || 'studio') + ')');
    }

    async loadAudioFiles(fileList, onProgress) {
      const ctx = this.ensureContext();
      this.sampleRate = ctx.sampleRate;
      const palette = ['#3c6ea3', '#2f7a62', '#61579c', '#996a3a', '#9b4863', '#4c7591'];
      const staged = [];
      const wasEmpty = this.tracks.length === 0;
      let maxDur = wasEmpty ? 0 : this.duration;
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        if (onProgress) onProgress(i + 1, fileList.length, file.name);
        // Yield a tick between files to keep UI responsive while decoding big stems
        await new Promise((r) => setTimeout(r, 0));
        const ab = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        // Zero-copy channel views directly from decoded AudioBuffer (cuts RAM in half!)
        const L = decoded.getChannelData(0);
        const R = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : L;
        const id = 'trk_' + Date.now() + '_' + i;
        const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 22);
        const role = this.guessRole(cleanName);
        staged.push({
          id,
          name: cleanName,
          role,
          color: palette[(this.tracks.length + i) % palette.length],
          pan: 0,
          depth: role === 'vocal' ? 0.15 : 0.4,
          faderDb: 0,
          trimDb: 0,
          mute: false,
          solo: false,
          arm: false,
          sat: 0,
          satOn: false,
          satMode: 'tape',
          hpfHz: role === 'bass' || role === 'drums' ? 28 : 80,
          lpfHz: 20000,
          eq: [
            { freq: 45, q: 0.7, gainDb: 0, type: 'lowshelf' },
            { freq: 110, q: 1.2, gainDb: 0, type: 'peaking' },
            { freq: 280, q: 1.3, gainDb: 0, type: 'peaking' },
            { freq: 560, q: 1.5, gainDb: 0, type: 'peaking' },
            { freq: 1800, q: 1.2, gainDb: 0, type: 'peaking' },
            { freq: 3200, q: 1.4, gainDb: 0, type: 'peaking' },
            { freq: 6600, q: 2.2, gainDb: 0, type: 'peaking' },
            { freq: 11500, q: 0.7, gainDb: 0, type: 'highshelf' },
          ],
          comp: { on: false, topology: 'VCA', thresholdDb: -16, ratio: 2.5, attackMs: 18, releaseMs: 100 },
          auxReverb: 0.08,
          auxDelay: 0,
          bus: role === 'vocal' ? 'Master' : 'MixBus 1',
          inserts: [],
          automation: defaultTrackAutomation(),
          sidechain: defaultTrackSidechain(),
          frozen: false,
          frozenBuffers: null,
          synthMeta: null,
          buffers: [L, R],
          _audioBuf: decoded,
          _audioBufSrc: L, _audioBufRight: R,
          clips: [{ id: id + '_c1', start: 0, offset: 0, duration: decoded.duration, fadeIn: 0.005, fadeOut: 0.04, fadeCurve: 'exp', gainDb: 0, gainPoints: [], invertPhase: false, reversed: false }],
          vuLevel: 0,
          vuPeak: 0,
          scGrDb: 0,
        });
        if (decoded.duration > maxDur) maxDur = decoded.duration;
      }
      if (!staged.length) return;
      if (this.historyIdx < 0) this.pushHistory('Empty');
      this.tracks.push(...staged);
      this.selectedTrackId = staged[staged.length - 1].id;
      this.duration = maxDur;
      this.pushHistory('Load Audio Files');
    }

    async loadReferenceFile(file) {
      const ctx = this.ensureContext();
      const ab = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab);
      const L = decoded.getChannelData(0);
      const R = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : L;
      // Analyze up to 16 seconds from loudest center region for speed
      const maxLen = Math.min(L.length, decoded.sampleRate * 16);
      const start = Math.max(0, Math.floor((L.length - maxLen) / 2));
      this.referenceMetrics = root.MS_METRICS_CORE.analyzeStereoBuffer(
        L.subarray(start, start + maxLen),
        R.subarray(start, start + maxLen),
        decoded.sampleRate
      );
      this.referenceName = file.name.replace(/\.[^.]+$/, '');
      return this.referenceMetrics;
    }

    guessRole(name) {
      const s = name.toLowerCase();
      if (/voc|vox|보컬|sing|(?:^|[ _-])(?:bgvs?|bvs?|choir)(?:$|[ _-])|코러스|백킹|배킹/.test(s.normalize('NFC'))) return 'vocal';
      if (/drum|kick|snare|hat|드럼|킥/.test(s)) return 'drums';
      if (/bass|808|sub|베이스/.test(s)) return 'bass';
      if (/key|piano|pad|건반|피아노/.test(s)) return 'keys';
      if (/gtr|guitar|기타/.test(s)) return 'guitar';
      return 'synth';
    }

    getTrack(id) {
      return this.tracks.find((t) => t.id === id) || this.tracks[0] || null;
    }

    // -----------------------------------------------------------------------
    // Undo/Redo (120 steps max) & Non-Destructive Snapshots
    // -----------------------------------------------------------------------
    serializeParams() {
      return JSON.stringify({
        bpm: this.bpm, duration: this.duration, lyrics: this.lyrics,
        selectedTrackId: this.selectedTrackId, linked: [...this.linkedTrackIds],
        mixBus: this.mixBus,
        groupBuses: this.groupBuses,
        aux: this.aux,
        master: this.master,
        tracks: this.tracks.map((t) => ({
          id: t.id, name: t.name, role: t.role, color: t.color,
          pan: t.pan, depth: t.depth, faderDb: t.faderDb, trimDb: t.trimDb,
          mute: t.mute, solo: t.solo, arm: t.arm,
          sat: t.sat, satOn: t.satOn, satMode: t.satMode,
          hpfHz: t.hpfHz, lpfHz: t.lpfHz, eq: t.eq, comp: t.comp,
          auxReverb: t.auxReverb, auxDelay: t.auxDelay, bus: t.bus,
          inserts: t.inserts, clips: t.clips, synthMeta: t.synthMeta,
          automation: t.automation || defaultTrackAutomation(),
          sidechain: t.sidechain || defaultTrackSidechain(),
        })),
      });
    }

    // History is copy-on-write. Edits replace channel arrays, snapshots share immutable PCM.
    mediaState() {
      return this.tracks.map(t => ({
        id: t.id, buffers: t.buffers, frozen: !!t.frozen,
        frozenBuffers: t.frozenBuffers || null,
        frozenIncludesSat: !!t.frozenIncludesSat,
        frozenIncludesTrim: !!t.frozenIncludesTrim,
        frozenTrimDb: t.frozenTrimDb || 0,
      }));
    }

    restoreParams(jsonStr, media) {
      const st = JSON.parse(jsonStr);
      this.bpm = st.bpm;
      this.duration = st.duration ?? this.duration;
      this.selectedTrackId = st.selectedTrackId ?? null;
      this.linkedTrackIds = new Set(st.linked || []);
      this.lyrics = st.lyrics || [];
      if (media) {
        const old = new Map(this.tracks.map(t => [t.id,t]));
        this.tracks = media.map(m => {
          const prior = old.get(m.id);
          const cache = prior && prior.buffers === m.buffers ? prior : {};
          return normalizeTrackExtras({...cache, ...m, vuLevel:0, vuPeak:0, scGrDb:0});
        });
      }
      this.mixBus = Object.assign(defaultMixBus(), st.mixBus || {});
      this.groupBuses = normalizeGroupBuses(st.groupBuses);
      this.aux = Object.assign({}, st.aux);
      this.master = Object.assign({}, st.master);
      const map = new Map(this.tracks.map((t) => [t.id, t]));
      for (const td of st.tracks) {
        const cur = map.get(td.id);
        if (cur) {
          Object.assign(cur, td);
          normalizeTrackExtras(cur);
        }
      }
      this.syncLiveParams();
    }

    pushHistory(label) {
      const snap = { label: label || 'Edit', media: this.mediaState(), data: this.serializeParams(), ts: Date.now() };
      if (this.historyIdx < this.history.length - 1) {
        this.history = this.history.slice(0, this.historyIdx + 1);
      }
      this.history.push(snap);
      if (this.history.length > 150) this.history.shift();
      this.historyIdx = this.history.length - 1;
    }

    undo() {
      if (this.historyIdx <= 0) return false;
      this.historyIdx--;
      this.restoreParams(this.history[this.historyIdx].data, this.history[this.historyIdx].media);
      if (this.playing) this.restartPlayback();
      return true;
    }

    redo() {
      if (this.historyIdx >= this.history.length - 1) return false;
      this.historyIdx++;
      this.restoreParams(this.history[this.historyIdx].data, this.history[this.historyIdx].media);
      if (this.playing) this.restartPlayback();
      return true;
    }

    saveSnapshot(name) {
      this.snapshots.unshift({
        id: 'snap_' + Date.now(), media:this.mediaState(),
        name: name || ('스냅샷 #' + (this.snapshots.length + 1)),
        data: this.serializeParams(),
        ts: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
      });
      if (this.snapshots.length > 20) this.snapshots.pop();
    }

    loadSnapshot(id) {
      const s = this.snapshots.find((x) => x.id === id);
      if (!s) return false;
      this.restoreParams(s.data, s.media);
      if (this.playing) this.restartPlayback();
      this.pushHistory('Load Snapshot: ' + s.name);
      return true;
    }

    // -----------------------------------------------------------------------
    // Gain Staging & Track Link Operations
    // -----------------------------------------------------------------------
    resetFadersToZero() {
      for (const t of this.tracks) t.faderDb = 0.0;
      this.mixBus.faderDb = 0.0;
      this.master.faderDb = 0.0;
      this.syncLiveParams();
      this.pushHistory('Reset Faders to 0.0 dB');
    }

    foldFadersToGain() {
      for (const t of this.tracks) {
        t.trimDb = Number(Math.max(-24, Math.min(24, t.trimDb + t.faderDb)).toFixed(2));
        t.faderDb = 0.0;
      }
      this.syncLiveParams();
      this.pushHistory('Fold Faders into Input Gain');
    }

    setTrackFader(trackId, newDb) {
      const t = this.getTrack(trackId);
      if (!t) return;
      const clamped = Math.max(-60, Math.min(6, Number(newDb)));
      const delta = clamped - t.faderDb;
      if (this.linkedTrackIds.has(trackId) && this.linkedTrackIds.size > 1) {
        for (const id of this.linkedTrackIds) {
          const lt = this.getTrack(id);
          if (lt) lt.faderDb = Math.max(-60, Math.min(6, Number((lt.faderDb + delta).toFixed(2))));
        }
      } else {
        t.faderDb = Number(clamped.toFixed(2));
      }
      this.syncLiveParams();
    }

    toggleTrackMute(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return;
      const next = !t.mute;
      if (this.linkedTrackIds.has(trackId) && this.linkedTrackIds.size > 1) {
        for (const id of this.linkedTrackIds) {
          const lt = this.getTrack(id);
          if (lt) lt.mute = next;
        }
      } else {
        t.mute = next;
      }
      this.syncLiveParams();
      if (this.playing && this.tracks.some(x=>x.inserts.some(i=>i.domainId==='v2_role_space'))) this.restartPlayback();
      this.pushHistory('Mute ' + t.name);
    }

    toggleTrackSolo(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return;
      const next = !t.solo;
      if (this.linkedTrackIds.has(trackId) && this.linkedTrackIds.size > 1) {
        for (const id of this.linkedTrackIds) {
          const lt = this.getTrack(id);
          if (lt) lt.solo = next;
        }
      } else {
        t.solo = next;
      }
      this.syncLiveParams();
      if (this.playing && this.tracks.some(x=>x.inserts.some(i=>i.domainId==='v2_role_space'))) this.restartPlayback();
      this.pushHistory('Solo ' + t.name);
    }

    toggleTrackLink(trackId) {
      if (this.linkedTrackIds.has(trackId)) this.linkedTrackIds.delete(trackId);
      else this.linkedTrackIds.add(trackId);
    }

    autoRouteGroupBuses() {
      const map = { drums: 'Drums Bus', bass: 'Bass Bus', vocal: 'Vocal Bus', keys: 'Inst Bus', synth: 'Inst Bus', guitar: 'Inst Bus' };
      for (const t of this.tracks) {
        t.bus = map[t.role] || 'Inst Bus';
      }
      this.pushHistory('Auto-Route Multi-Group Buses');
      if (this.playing) this.restartPlayback();
      return this.tracks.map((t) => ({ id: t.id, bus: t.bus }));
    }

    getActiveGroupBusIds() {
      const used = new Set(this.tracks.map((t) => t.bus));
      return GROUP_BUS_IDS.filter((id) => used.has(id));
    }

    setClipPitchStretch(trackId, clipId, pitchSemitones, timeStretch, skipHistory) {
      const t = this.getTrack(trackId);
      if (!t || !t.clips || !t.clips.length) return null;
      const c = clipId ? (t.clips.find((x) => x.id === clipId) || t.clips[0]) : t.clips[0];
      const nextPitch = Number(Math.max(-12, Math.min(12, Number(pitchSemitones ?? c.pitchSemitones ?? 0))).toFixed(1));
      const nextStretch = Number(Math.max(0.5, Math.min(2.0, Number(timeStretch ?? c.timeStretch ?? 1.0))).toFixed(2));
      if (c.baseDuration == null) {
        const prevStretch = Number(c.timeStretch || 1.0);
        c.baseDuration = Math.round(c.duration * prevStretch * this.sampleRate) / this.sampleRate;
      }
      const speedChanged = nextStretch !== (c.timeStretch || 1);
      if (speedChanged || nextPitch !== (c.pitchSemitones || 0)) delete c.ptWindow;
      c.pitchSemitones = nextPitch;
      c.timeStretch = nextStretch;
      if (speedChanged) c.duration = frameTime(Math.round(c.baseDuration * this.sampleRate / nextStretch), this.sampleRate);
      clipCache.delete(c);
      if (c.start + c.duration > this.duration) this.duration = c.start + c.duration;
      if (!skipHistory) this.pushHistory(`Clip Pitch/Stretch (${t.name})`);
      if (this.playing && !skipHistory) this.restartPlayback();
      return c;
    }

    apply5TrackStemLayeringPreset() {
      // Configures balanced parallel layering bus template for separated/layered stems
      for (const t of this.tracks) {
        t.bus = t.role === 'vocal' ? 'Master' : 'MixBus 1';
        t.trimDb = t.role === 'vocal' ? 0.5 : -1.0;
        t.faderDb = 0.0;
        t.hpfHz = (t.role === 'bass' || t.role === 'drums') ? 28 : 95;
      }
      this.mixBus.compOn = true;
      this.mixBus.sat = 0.14;
      this.master.monoBelowHz = 120;
      this.master.ceilingDbtp = -1.0;
      this.syncLiveParams();
      this.pushHistory('Apply 5-Track Stem Layering Preset');
    }

    // Locate the clip before snapping. A gap or an invalid track must never
    // redirect an edit to a different clip, even when another clip is close.
    splitTarget(trackId, sec) {
      const t = this.tracks.find(x => x.id === (trackId ?? this.selectedTrackId));
      if (!t || !Number.isFinite(sec)) return null;
      const sr = this.sampleRate, frame = Math.round(sec * sr);
      const margin = Math.floor(sr * 0.015) + 1;
      for (const c of t.clips) {
        const start = Math.floor(c.start * sr), length = Math.floor(c.duration * sr);
        const at = frame - start;
        if (at >= margin && length - at >= margin) return { t, c, start, length, at, margin };
      }
      return null;
    }

    zeroFrame(target) {
      const { t, c, length, at, margin } = target;
      const sr = this.sampleRate;
      const src = (t.frozen && t.frozenBuffers) || t.buffers;
      if (!src?.[0]) return null;
      const pcm = getClipProcessedPCM(t, c, src[0], src[1] || src[0], sr);
      const [L, R = L] = pcm || src;
      const offset = pcm ? 0 : Math.floor((c.offset || 0) * sr);
      const step = !pcm && c.reversed ? -1 : 1;
      const base = offset + (step < 0 ? length - 1 : 0);
      const radius = Math.floor(sr * 0.012);
      const crosses = (a, b) => (a < 0 && b >= 0) || (a > 0 && b <= 0) || (a === 0 && b !== 0);
      let single = null;
      for (let d = 0; d <= radius; d++) {
        for (let side = 0; side < (d ? 2 : 1); side++) {
          const i = side ? at - d : at + d;
          if (i < margin || i > length - margin) continue;
          const j = base + step * i, prev = j - step;
          if (Math.min(j, prev) < 0 || Math.max(j, prev) >= Math.min(L.length, R.length)) continue;
          const left = crosses(L[prev], L[j]), right = crosses(R[prev], R[j]);
          if (left && right) return i;
          if ((left || right) && single === null) single = i;
        }
      }
      return single;
    }

    findZeroCrossing(trackId, targetSec) {
      const target = this.splitTarget(trackId, targetSec);
      const frame = target && this.zeroFrame(target);
      return frame == null ? targetSec : frameTime(target.start + frame, this.sampleRate);
    }

    // Evaluate per-clip time-varying multi-point gain envelope (dB) at local clip time sec
    evalClipGainDb(clip, localSec) {
      const base = clip.gainDb || 0;
      const pts = clip.gainPoints;
      if (!pts || !pts.length) return base;
      if (pts.length === 1) return base + pts[0].db;
      if (localSec <= pts[0].t) return base + pts[0].db;
      const last = pts[pts.length - 1];
      if (localSec >= last.t) return base + last.db;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        if (localSec >= a.t && localSec <= b.t) {
          const u = (localSec - a.t) / Math.max(1e-6, b.t - a.t);
          return base + a.db + (b.db - a.db) * u;
        }
      }
      return base;
    }

    // Compute overlapping clip crossfade intervals on a track
    getTrackCrossfades(track) {
      if (!track || track.clips.length < 2) return [];
      const sorted = track.clips.slice().sort((a, b) => a.start - b.start);
      const xfs = [];
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i], b = sorted[i + 1];
        const aEnd = a.start + a.duration;
        if (aEnd > b.start + 0.002) {
          const end = Math.min(aEnd, b.start + b.duration);
          if (end > b.start + 0.002) {
            xfs.push({ outClipId: a.id, inClipId: b.id, start: b.start, end, dur: end - b.start });
          }
        }
      }
      return xfs;
    }

    // Split clip at exact time (with optional zero-crossing snap & auto 5ms seam fade)
    splitAtTime(trackId, sec, useZeroCross) {
      this.lastSplit = null;
      const target = this.splitTarget(trackId, sec);
      if (!target) return false;
      const { t, c, start, length, at } = target;
      const sr = this.sampleRate, snap = useZeroCross ? this.zeroFrame(target) : null;
      const cut = snap ?? at;
      const leftDur = frameTime(cut, sr), pos = frameTime(start + cut, sr);
      const points = c.gainPoints || [];
      const leftPts = [], rightPts = [];
      if (points.length) {
        const db = this.evalClipGainDb(c, cut / sr) - (c.gainDb || 0);
        rightPts.push({ t: 0, db });
        for (const p of points) {
          if (p.t < cut / sr) leftPts.push({ ...p });
          if (p.t > cut / sr) rightPts.push({ ...p, t: p.t - cut / sr });
        }
        leftPts.push({ t: cut / sr, db });
      }

      const transformed = hasClipPitchOrStretch(c);
      const w = transformRegion(c, sr);
      const offset = w.offset;
      const count = transformed ? (w.base == null ? w.count : Math.round(w.base * sr)) : length;
      // Round the shared source boundary once, including on repeated cuts.
      const split = transformed ? Math.round((w.from + cut) * w.speed) : cut;
      const middle = transformed ? w.first + (c.reversed ? w.count - split : split)
                                 : offset + (c.reversed ? length - cut : cut);
      if (middle <= offset || middle >= offset + count) return false;
      const id = c.id + '_s' + (start + cut);
      let suffix = 0, unique = id;
      while (t.clips.some(x => x.id === unique)) unique = id + '_' + (++suffix);
      const right = { ...c, id: unique, start: pos, fadeIn: 0.005, gainPoints: rightPts };
      const assignPart = (part, lo, hi, from, frames) => {
        part.offset = frameTime(lo, sr);
        part.duration = frameTime(frames, sr);
        if (transformed || c.baseDuration != null) part.baseDuration = (hi - lo) / sr;
        if (transformed) {
          part.ptWindow = { ...w, from, offset: lo, length: frames, base: part.baseDuration };
        } else delete part.ptWindow;
      };
      const end = offset + count;
      assignPart(c, c.reversed ? middle : offset, c.reversed ? end : middle, w.from, cut);
      assignPart(right, c.reversed ? offset : middle, c.reversed ? middle : end, w.from + cut, length - cut);
      c.fadeOut = 0.005;
      c.gainPoints = leftPts;
      t.clips.splice(t.clips.indexOf(c) + 1, 0, right);
      this.lastSplit = { time: pos, snapped: snap != null };
      this.pushHistory('Micro Split (5ms' + (snap != null ? ' ZC' : '') + ') ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    // Clip Editing (Auto 5ms De-Click Split, Duplicate, Copy/Cut/Paste, Clip Gain ±24dB)
    splitSelectedAtPlayhead(useZeroCross) {
      return this.splitAtTime(this.selectedTrackId, this.getCurrentTime(), !!useZeroCross);
    }

    // Silence exact millisecond range on selected track (e.g., vocal breath / mouth click removal with 5ms taper)
    silenceRangeOnTrack(trackId, startSec, endSec) {
      const t = this.getTrack(trackId || this.selectedTrackId);
      if (!t || endSec <= startSec + 0.005) return false;
      const sr = this.sampleRate;
      const fadeN = Math.max(1, Math.round(sr * 0.005));
      const newL = new Float32Array(t.buffers[0]);
      const newR = new Float32Array(t.buffers[1]);
      for (const c of t.clips) {
        const ovStart = Math.max(startSec, c.start);
        const ovEnd = Math.min(endSec, c.start + c.duration);
        if (ovEnd <= ovStart) continue;
        const s0 = Math.max(0, Math.floor((c.offset + (ovStart - c.start)) * sr));
        const s1 = Math.min(newL.length, Math.floor((c.offset + (ovEnd - c.start)) * sr));
        for (let i = s0; i < s1; i++) {
          let g = 0;
          if (i - s0 < fadeN) g = 1 - (i - s0) / fadeN;
          else if (s1 - i < fadeN) g = 1 - (s1 - i) / fadeN;
          newL[i] *= g;
          newR[i] *= g;
        }
      }
      t.buffers = [newL, newR];
      t.frozen = false; t.frozenBuffers = null;
      this.pushHistory(`Silence Range (${startSec.toFixed(2)}s-${endSec.toFixed(2)}s)`);
      if (this.playing) this.restartPlayback();
      return true;
    }

    // Isolate selected range into its own standalone clip (split at start & end)
    isolateRangeOnTrack(trackId, startSec, endSec, useZeroCross) {
      const id = trackId || this.selectedTrackId;
      const a = this.splitAtTime(id, startSec, useZeroCross);
      const b = this.splitAtTime(id, endSec, useZeroCross);
      return a || b;
    }

    // Normalize selected clip peak to target dBFS (default -1.0 dBFS) via non-destructive clip gain
    normalizeSelectedClip(targetDbfs) {
      const t = this.getTrack(this.selectedTrackId);
      if (!t || !t.clips.length) return 0;
      const c = t.clips[0];
      const sr = this.sampleRate;
      const s0 = Math.max(0, Math.floor(c.offset * sr));
      const s1 = Math.min(t.buffers[0].length, Math.floor((c.offset + c.duration) * sr));
      let pk = 1e-6;
      for (let i = s0; i < s1; i++) {
        const a = Math.max(Math.abs(t.buffers[0][i]), Math.abs(t.buffers[1][i]));
        if (a > pk) pk = a;
      }
      const curDb = linToDb(pk);
      const delta = Math.max(-24, Math.min(24, (targetDbfs ?? -1.0) - curDb));
      c.gainDb = Number(delta.toFixed(1));
      this.pushHistory(`Normalize Clip ${t.name} (${c.gainDb} dB)`);
      if (this.playing) this.restartPlayback();
      return c.gainDb;
    }

    copySelectedClip() {
      const t = this.getTrack(this.selectedTrackId);
      if (!t || !t.clips.length) return false;
      this.clipboardClip = { trackId: t.id, clip: Object.assign({}, t.clips[t.clips.length - 1]) };
      return true;
    }

    cutSelectedClip() {
      const t = this.getTrack(this.selectedTrackId);
      if (!t || t.clips.length <= 1) return false;
      const removed = t.clips.pop();
      this.clipboardClip = { trackId: t.id, clip: Object.assign({}, removed) };
      this.pushHistory('Cut Clip ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    pasteClipAtPlayhead() {
      if (!this.clipboardClip) return false;
      const t = this.getTrack(this.selectedTrackId);
      if (!t) return false;
      const pos = this.getCurrentTime();
      const copy = Object.assign({}, this.clipboardClip.clip, {
        id: 'cp_' + Date.now(),
        start: pos,
      });
      t.clips.push(copy);
      if (copy.start + copy.duration > this.duration) this.duration = copy.start + copy.duration;
      this.pushHistory('Paste Clip ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    setSelectedClipGain(gainDb) {
      const t = this.getTrack(this.selectedTrackId);
      if (!t || !t.clips.length) return;
      const clamped = Math.max(-24, Math.min(24, Number(gainDb)));
      for (const c of t.clips) c.gainDb = Number(clamped.toFixed(1));
      if (this.playing) this.restartPlayback();
    }

    // Track Freeze — Sync fallback (HPF + 8-Band EQ + AI Inserts; use toggleTrackFreezeAsync for full Comp+4xSAT Web Audio parity)
    toggleTrackFreeze(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return false;
      if (t.frozen) {
        t.frozen = false;
        t.frozenBuffers = null;
        t.frozenIncludesSat = false;
        t.frozenIncludesTrim = false;
        t.frozenTrimDb = 0;
        t._audioBuf = null;
        t._audioBufSrc = null; t._audioBufRight = null;
        this.pushHistory('Unfreeze ' + t.name);
        if (this.playing) this.restartPlayback();
        return false;
      }
      const CORE = root.MS_METRICS_CORE;
      let pL = new Float32Array(t.buffers[0]);
      let pR = new Float32Array(t.buffers[1]);
      if (CORE) {
        if (t.hpfHz > 22) {
          const ch = CORE.designRBJ('highpass', t.hpfHz, this.sampleRate, 0.7071);
          pL = CORE.applyBiquad(pL, ch); pR = CORE.applyBiquad(pR, ch);
        }
        for (const b of t.eq) {
          if (Math.abs(b.gainDb) > 0.05) {
            const c = CORE.designRBJ(b.type, b.freq, this.sampleRate, b.q, b.gainDb);
            pL = CORE.applyBiquad(pL, c); pR = CORE.applyBiquad(pR, c);
          }
        }
        for (const ins of t.inserts) {
          if (ins.bypass) continue;
          const res = CORE.applyDspPatch(pL, pR, this.sampleRate, ins.patch);
          pL = res.L; pR = res.R;
        }
      }
      t.frozen = true;
      t.frozenBuffers = [pL, pR];
      t.frozenIncludesSat = false;
      t.frozenIncludesTrim = false;
      t.frozenTrimDb = 0;
      t._audioBuf = null;
      t._audioBufSrc = null; t._audioBufRight = null;
      this.pushHistory('Freeze Track ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    // PHASE 04-B1: Full-DSP OfflineAudioContext Track Freeze (Exact Comp + 4x SAT + HPF + EQ + Inserts Parity, 0-Sample PDC Alignment!)
    async toggleTrackFreezeAsync(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return false;
      if (t.frozen) return this.toggleTrackFreeze(trackId);
      if (typeof OfflineAudioContext !== 'function' || !t.buffers || !t.buffers[0]) {
        return this.toggleTrackFreeze(trackId);
      }
      const sr = this.sampleRate || 48000;
      const srcL = t.buffers[0];
      const srcR = t.buffers[1] || srcL;
      const srcLen = srcL.length;
      if (srcLen <= 0) return false;

      const offsets = await prepareTiming(sr);
      const hasComp = !!t.comp?.on;
      const hasSat = !!t.satOn && t.sat > 0.01;
      const pathIdx = (hasComp ? 1 : 0) + (hasSat ? 2 : 0);
      const latency = offsets[pathIdx] || 0;
      // Give WebKit DynamicsCompressorNode a silent quantum-aligned warm-up so Beat 1 at t=0 has 0 dB startup attenuation
      const warmup = hasComp ? Math.ceil((0.15 * sr) / 128) * 128 : 0;

      const ctx = new OfflineAudioContext(2, srcLen + latency + warmup, sr);
      const ab = ctx.createBuffer(2, srcLen, sr);
      ab.getChannelData(0).set(srcL);
      ab.getChannelData(1).set(srcR);

      const src = ctx.createBufferSource();
      src.buffer = ab;
      const trimNode = ctx.createGain();
      trimNode.gain.value = dbToLin(t.trimDb);
      let head = src.connect(trimNode);

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = Math.max(20, t.hpfHz);
      head = head.connect(hpf);

      for (const b of (t.eq || [])) {
        if (Math.abs(b.gainDb) > 0.05) {
          const f = ctx.createBiquadFilter();
          f.type = b.type; f.frequency.value = b.freq; f.Q.value = b.q; f.gain.value = b.gainDb;
          head = head.connect(f);
        }
      }
      if (hasComp) {
        const cmp = ctx.createDynamicsCompressor();
        cmp.threshold.value = t.comp.thresholdDb;
        cmp.ratio.value = t.comp.ratio;
        cmp.attack.value = Math.max(0.001, (t.comp.attackMs || 15) / 1000);
        cmp.release.value = Math.max(0.02, (t.comp.releaseMs || 100) / 1000);
        head = head.connect(cmp);
      }
      for (const ins of (t.inserts || [])) {
        if (ins.bypass || !ins.patch) continue;
        head = stereoMatrix(ctx, head, ins.patch.stereoWidth ?? 1, ins.patch.monoBelowHz || 0, false, ins.patch.invertLowR);
        if (!Array.isArray(ins.patch.eq)) continue;
        for (const b of ins.patch.eq) {
          const f = ctx.createBiquadFilter();
          f.type = b.type || 'peaking'; f.frequency.value = b.freq; f.Q.value = b.q || 1.2; f.gain.value = b.gainDb || 0;
          head = head.connect(f);
        }
      }
      if (hasSat) {
        const satNode = ctx.createWaveShaper();
        satNode.oversample = '4x';
        satNode.curve = makeSatCurve(t.sat, t.satMode);
        head = head.connect(satNode);
      }
      head.connect(ctx.destination);
      src.start(warmup / sr);

      const rendered = await ctx.startRendering();
      const trimOff = latency + warmup;
      const bakedL = new Float32Array(rendered.getChannelData(0).subarray(trimOff, trimOff + srcLen));
      const bakedR = new Float32Array(rendered.getChannelData(1).subarray(trimOff, trimOff + srcLen));

      t.frozen = true;
      t.frozenBuffers = [bakedL, bakedR];
      t.frozenIncludesSat = true;
      t.frozenIncludesTrim = true;
      t.frozenTrimDb = t.trimDb;
      t._audioBuf = null;
      t._audioBufSrc = null; t._audioBufRight = null;
      this.pushHistory('Freeze Track (Full DSP) ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    duplicateTrack(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return null;
      const id = 'trk_dup_' + Date.now();
      const left = new Float32Array(t.buffers[0]);
      const copy = {
        id, name: t.name + ' Copy', role: t.role, color: t.color,
        pan: t.pan, depth: t.depth, faderDb: t.faderDb, trimDb: t.trimDb,
        mute: false, solo: false, arm: false,
        sat: t.sat, satOn: t.satOn, satMode: t.satMode,
        hpfHz: t.hpfHz, lpfHz: t.lpfHz,
        eq: JSON.parse(JSON.stringify(t.eq)),
        comp: JSON.parse(JSON.stringify(t.comp)),
        auxReverb: t.auxReverb, auxDelay: t.auxDelay, bus: t.bus,
        inserts: JSON.parse(JSON.stringify(t.inserts)),
        automation: JSON.parse(JSON.stringify(t.automation || defaultTrackAutomation())),
        sidechain: JSON.parse(JSON.stringify(t.sidechain || defaultTrackSidechain())),
        frozen: false, frozenBuffers: null, synthMeta: t.synthMeta,
        buffers: [left, t.buffers[0] === t.buffers[1] ? left : new Float32Array(t.buffers[1])],
        clips: JSON.parse(JSON.stringify(t.clips)).map((c, idx) => Object.assign(c, { id: id + '_c' + idx })),
        vuLevel: 0, vuPeak: 0, scGrDb: 0,
      };
      this.tracks.push(copy);
      this.selectedTrackId = id;
      this.pushHistory('Duplicate Track ' + t.name);
      if (this.playing) this.restartPlayback();
      return copy;
    }

    // Add a fresh empty stereo audio track (ready for recording, clip paste, or organization)
    addEmptyTrack(name, role = 'other') {
      const idx = this.tracks.length + 1;
      const palette = ['#4fa3ff', '#ff7a45', '#34d399', '#c084fc', '#fbbf24', '#38bdf8', '#f472b6', '#a3e635'];
      const id = 'trk_empty_' + Date.now() + '_' + idx;
      const trkName = (name && String(name).trim()) || ('Audio ' + idx);
      const silentLen = 1024;
      const track = {
        id,
        name: trkName,
        role: role || 'other',
        color: palette[(idx - 1) % palette.length],
        pan: 0,
        depth: 0.4,
        faderDb: 0.0,
        trimDb: 0.0,
        mute: false,
        solo: false,
        arm: false,
        sat: 0.0,
        satOn: false,
        satMode: 'tube',
        hpfHz: 20,
        lpfHz: 20000,
        eq: [
          { freq: 45, q: 0.7, gainDb: 0, type: 'lowshelf' },
          { freq: 110, q: 1.2, gainDb: 0, type: 'peaking' },
          { freq: 280, q: 1.3, gainDb: 0, type: 'peaking' },
          { freq: 560, q: 1.5, gainDb: 0, type: 'peaking' },
          { freq: 1800, q: 1.2, gainDb: 0, type: 'peaking' },
          { freq: 3200, q: 1.4, gainDb: 0, type: 'peaking' },
          { freq: 6600, q: 2.2, gainDb: 0, type: 'peaking' },
          { freq: 11500, q: 0.7, gainDb: 0, type: 'highshelf' },
        ],
        comp: { on: false, topology: 'VCA', thresholdDb: -16, ratio: 2.5, attackMs: 18, releaseMs: 100 },
        auxReverb: 0,
        auxDelay: 0,
        bus: 'MixBus 1',
        inserts: [],
        automation: defaultTrackAutomation(),
        sidechain: defaultTrackSidechain(),
        frozen: false,
        frozenBuffers: null,
        buffers: [new Float32Array(silentLen), new Float32Array(silentLen)],
        clips: [],
        vuLevel: 0,
        vuPeak: 0,
        scGrDb: 0,
      };
      this.tracks.push(track);
      this.selectedTrackId = id;
      this.pushHistory('New Track: ' + trkName);
      if (this.playing) this.restartPlayback();
      return track;
    }

    // Add or update a live Virtual Instrument / MIDI-rendered track
    addOrUpdateSynthTrack(name, role, color, buffers, synthMeta) {
      const existing = this.tracks.find((t) => t.synthMeta && t.synthMeta.slotKey === synthMeta.slotKey);
      const dur = buffers[0].length / this.sampleRate;
      if (existing) {
        existing.name = name;
        existing.buffers = buffers;
        existing.frozen = false; existing.frozenBuffers = null;
        existing.synthMeta = synthMeta;
        existing.clips = [{ id: existing.id + '_c1', start: 0, offset: 0, duration: dur, fadeIn: 0.005, fadeOut: 0.04, gainDb: 0 }];
        this.selectedTrackId = existing.id;
      } else {
        const id = 'trk_vi_' + Date.now();
        this.tracks.push({
          id, name, role: role || 'synth', color: color || '#c48bff',
          pan: role === 'keys' ? -0.18 : (role === 'synth' ? 0.22 : 0),
          depth: role === 'drums' || role === 'bass' ? 0.25 : 0.42,
          faderDb: -1.5, trimDb: 0, mute: false, solo: false, arm: false,
          sat: 0.12, satOn: true, satMode: role === 'drums' ? 'tape' : 'tube',
          hpfHz: (role === 'bass' || role === 'drums') ? 28 : 85, lpfHz: 20000,
          eq: [
            { freq: 45, q: 0.7, gainDb: 0, type: 'lowshelf' },
            { freq: 110, q: 1.2, gainDb: 0, type: 'peaking' },
            { freq: 280, q: 1.3, gainDb: 0, type: 'peaking' },
            { freq: 560, q: 1.5, gainDb: 0, type: 'peaking' },
            { freq: 1800, q: 1.2, gainDb: 0, type: 'peaking' },
            { freq: 3200, q: 1.4, gainDb: 0, type: 'peaking' },
            { freq: 6600, q: 2.2, gainDb: 0, type: 'peaking' },
            { freq: 11500, q: 0.7, gainDb: 0, type: 'highshelf' },
          ],
          comp: { on: false, topology: 'VCA', thresholdDb: -16, ratio: 2.5, attackMs: 18, releaseMs: 100 },
          auxReverb: role === 'drums' || role === 'bass' ? 0.06 : 0.16,
          auxDelay: role === 'synth' ? 0.14 : 0,
          bus: 'MixBus 1', inserts: [],
          automation: defaultTrackAutomation(),
          sidechain: defaultTrackSidechain(),
          frozen: false, frozenBuffers: null, synthMeta,
          buffers,
          clips: [{ id: id + '_c1', start: 0, offset: 0, duration: dur, fadeIn: 0.005, fadeOut: 0.04, gainDb: 0 }],
          vuLevel: 0, vuPeak: 0, scGrDb: 0,
        });
        this.selectedTrackId = id;
      }
      if (dur > this.duration) this.duration = dur;
      this.pushHistory('Render Virtual Instrument: ' + name);
      if (this.playing) this.restartPlayback();
      return this.getTrack(this.selectedTrackId);
    }

    // Play a specific time window (e.g., clicking a Lyric Ribbon line)
    playRange(startSec, endSec) {
      this.playOffsetSec = Math.max(0, Math.min(this.duration, startSec));
      this.play();
      const durMs = Math.max(250, Math.round((endSec - startSec) * 1000));
      clearTimeout(this._rangeStopTimer);
      this._rangeStopTimer = setTimeout(() => {
        if (this.playing) this.pause();
      }, durMs);
    }

    duplicateSelectedClip() {
      const t = this.getTrack(this.selectedTrackId);
      if (!t || !t.clips.length) return false;
      const last = t.clips[t.clips.length - 1];
      const nextStart = last.start + last.duration;
      const copy = Object.assign({}, last, {
        id: last.id + '_d' + Date.now(),
        start: Math.min(this.duration + 16, nextStart),
      });
      t.clips.push(copy);
      if (copy.start + copy.duration > this.duration) this.duration = copy.start + copy.duration;
      this.pushHistory('Duplicate Clip ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    // -----------------------------------------------------------------------
    // Reversible Named AI Insert Management
    // -----------------------------------------------------------------------
    _revertInsertTrackState(t, ins) {
      if (!t || !ins || !ins.prevTrackState || !ins.patch) return;
      const p = ins.patch, prev = ins.prevTrackState;
      if (p.auxReverb !== undefined) t.auxReverb = prev.auxReverb;
      if (p.auxDelay !== undefined) t.auxDelay = prev.auxDelay;
      if (p.satDrive !== undefined) { t.sat = prev.sat; t.satOn = prev.satOn; }
      if (p.satMode) t.satMode = prev.satMode;
      if (p.hpfHz) t.hpfHz = prev.hpfHz;
      if (p.gainDb) t.trimDb = prev.trimDb;
    }

    _peakControl() {
      if (this.master.abBypass || this.master.limiterOn === false) return 0;
      const insert = this.master.inserts.find(i => !i.bypass && i.domainId === 'v2_p3_headroom');
      return Math.max(0, Math.min(4, Number(insert?.patch?.peakControlDb) || 0));
    }

    addInsert(target, pluginName, patch, domainId) {
      const domId = domainId || 'ms_ai';
      const replaceByDomain = /^(v2_|style_|ref_|nl_|diag_)/.test(domId);
      const ins = {
        id: 'ins_' + Date.now() + '_' + Math.floor(Math.random() * 9999),
        name: pluginName,
        domainId: domId,
        bypass: false,
        patch: JSON.parse(JSON.stringify(patch || {})),
        createdAt: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
      };
      if (target === 'master') {
        if (replaceByDomain) {
          this.master.inserts = this.master.inserts.filter((x) => x.domainId !== domId);
        }
        this.master.inserts.push(ins);
      } else {
        const t = this.getTrack(target || this.selectedTrackId);
        if (t) {
          if (replaceByDomain) {
            for (const old of t.inserts.filter((x) => x.domainId === domId)) {
              this._revertInsertTrackState(t, old);
            }
            t.inserts = t.inserts.filter((x) => x.domainId !== domId);
          }
          ins.prevTrackState = {
            auxReverb: t.auxReverb, auxDelay: t.auxDelay,
            sat: t.sat, satOn: t.satOn, satMode: t.satMode,
            hpfHz: t.hpfHz, trimDb: t.trimDb,
          };
          t.inserts.push(ins);
          if (patch && patch.auxReverb !== undefined) t.auxReverb = patch.auxReverb;
          if (patch && patch.auxDelay !== undefined) t.auxDelay = patch.auxDelay;
          if (patch && patch.satDrive !== undefined) { t.sat = patch.satDrive; t.satOn = true; }
          if (patch && patch.satMode) t.satMode = patch.satMode;
          if (patch && patch.hpfHz) t.hpfHz = patch.hpfHz;
          if (patch && patch.gainDb) t.trimDb = Number((t.trimDb + patch.gainDb).toFixed(2));
        }
      }
      this.recomputeLufsAbTrim();
      this.syncLiveParams();
      this.pushHistory('AI Insert: ' + pluginName);
      return ins;
    }

    removeInsert(target, insId) {
      if (target === 'master') {
        this.master.inserts = this.master.inserts.filter((x) => x.id !== insId);
      } else {
        const t = this.getTrack(target);
        if (t) {
          const dead = t.inserts.find((x) => x.id === insId);
          if (dead) this._revertInsertTrackState(t, dead);
          t.inserts = t.inserts.filter((x) => x.id !== insId);
          if (this.playing && dead?.domainId==='v2_role_space') this.restartPlayback();
        }
      }
      this.recomputeLufsAbTrim();
      this.syncLiveParams();
      this.pushHistory('Remove Insert');
    }

    toggleInsertBypass(target, insId) {
      const list = target === 'master' ? this.master.inserts : (this.getTrack(target)?.inserts || []);
      const ins = list.find((x) => x.id === insId);
      if (ins) {
        ins.bypass = !ins.bypass;
        if (this.playing && ins.domainId==='v2_role_space') this.restartPlayback();
        this.recomputeLufsAbTrim();
        this.syncLiveParams();
      }
    }

    // -----------------------------------------------------------------------
    // Track Automation Lanes (Volume dB / Pan / AUX Reverb / AUX Delay)
    // & Real Audio-Driven Sidechain Ducking
    // -----------------------------------------------------------------------
    hasTrackAutomation(t, param) {
      return !!(t && t.automation && Array.isArray(t.automation[param]) && t.automation[param].length > 0);
    }

    evalTrackAutomation(t, param, sec) {
      const staticVal = param === 'volume' ? (t.faderDb || 0)
        : param === 'pan' ? (t.pan || 0)
        : param === 'auxReverb' ? (t.auxReverb || 0)
        : (t.auxDelay || 0);
      if (!this.hasTrackAutomation(t, param)) return staticVal;
      const pts = t.automation[param];
      if (pts.length === 1 || sec <= pts[0].time) return pts[0].value;
      const last = pts[pts.length - 1];
      if (sec >= last.time) return last.value;
      for (let i = 1; i < pts.length; i++) {
        if (sec <= pts[i].time) {
          const a = pts[i - 1], b = pts[i];
          const u = (sec - a.time) / Math.max(1e-6, b.time - a.time);
          return a.value + (b.value - a.value) * u;
        }
      }
      return last.value;
    }

    setTrackAutomationPoint(trackId, param, timeSec, value, skipHistory) {
      const t = this.getTrack(trackId);
      const rng = AUTO_RANGES[param];
      if (!t || !rng) return null;
      normalizeTrackExtras(t);
      const clampedT = Number(Math.max(0, Math.min(Math.max(0.1, this.duration), Number(timeSec) || 0)).toFixed(3));
      const clampedV = Number(Math.max(rng[0], Math.min(rng[1], Number(value) || 0)).toFixed(param === 'volume' ? 2 : 3));
      const pts = t.automation[param];
      const existing = pts.find((p) => Math.abs(p.time - clampedT) < 0.025);
      if (existing) {
        existing.time = clampedT;
        existing.value = clampedV;
      } else {
        pts.push({ time: clampedT, value: clampedV });
      }
      pts.sort((a, b) => a.time - b.time);
      if (!skipHistory) this.pushHistory(`Auto ${param} (${t.name})`);
      if (this.playing && !skipHistory) this.restartPlayback();
      return pts;
    }

    removeTrackAutomationPoint(trackId, param, index) {
      const t = this.getTrack(trackId);
      if (!t || !this.hasTrackAutomation(t, param)) return false;
      if (index < 0 || index >= t.automation[param].length) return false;
      t.automation[param].splice(index, 1);
      this.pushHistory(`Delete Auto ${param} (${t.name})`);
      if (this.playing) this.restartPlayback();
      return true;
    }

    clearTrackAutomation(trackId, param) {
      const t = this.getTrack(trackId);
      if (!t) return false;
      normalizeTrackExtras(t);
      if (param && AUTO_RANGES[param]) t.automation[param] = [];
      else t.automation = defaultTrackAutomation();
      this.pushHistory(`Clear Auto ${param || 'All'} (${t.name})`);
      if (this.playing) this.restartPlayback();
      return true;
    }

    setTrackSidechain(trackId, patch, skipHistory) {
      const t = this.getTrack(trackId);
      if (!t) return null;
      normalizeTrackExtras(t);
      const next = Object.assign({}, t.sidechain, patch || {});
      if (next.sourceTrackId === t.id) next.sourceTrackId = null;
      next.enabled = !!next.enabled && !!next.sourceTrackId;
      next.thresholdDb = Math.max(-48, Math.min(0, Number(next.thresholdDb ?? -24)));
      next.depthDb = Math.max(0, Math.min(24, Number(next.depthDb ?? 6)));
      next.attackMs = Math.max(1, Math.min(120, Number(next.attackMs ?? 8)));
      next.releaseMs = Math.max(15, Math.min(800, Number(next.releaseMs ?? 140)));
      next.hpfHz = Math.max(20, Math.min(500, Number(next.hpfHz ?? 60)));
      t.sidechain = next;
      if (!skipHistory) this.pushHistory(`Sidechain (${t.name})`);
      if (this.playing) this.restartPlayback();
      return t.sidechain;
    }

    // -----------------------------------------------------------------------
    // Offline Stereo Render (Exact Parity for Ear Telemetry, LUFS A/B & Export)
    // -----------------------------------------------------------------------
    renderMixBuffers(opts) {
      const o = opts || {};
      const sr = this.sampleRate;
      const startSec = Math.max(0, Math.min(Math.max(0, this.duration - 0.1), o.startSec || 0));
      const availDur = Math.max(0.1, this.duration - startSec);
      const maxDur = Math.min(o.maxSec || availDur, availDur);
      const n = Math.max(4096, Math.floor(sr * maxDur));
      const winStartSample = Math.floor(startSec * sr);
      const mixL = new Float32Array(n);
      const mixR = new Float32Array(n);
      const anySolo = this.tracks.some((t) => t.solo);
      const CORE = root.MS_METRICS_CORE;

      const matchesBus = (t, onlyBus) => {
        if (!onlyBus) return true;
        if (t.bus === onlyBus) return true;
        if (onlyBus === 'MixBus 1' && this.groupBuses && this.groupBuses[t.bus] && this.groupBuses[t.bus].out === 'MixBus 1') return true;
        return false;
      };
      const isBusMuted = (t) => {
        if (t.bus === 'MixBus 1') return !!this.mixBus.mute;
        const gb = this.groupBuses && this.groupBuses[t.bus];
        if (gb) return !!gb.mute || (gb.out === 'MixBus 1' && !!this.mixBus.mute);
        return false;
      };
      const busGainLin = (t) => {
        if (t.bus === 'MixBus 1') return dbToLin(this.mixBus.faderDb);
        const gb = this.groupBuses && this.groupBuses[t.bus];
        if (gb) return dbToLin(gb.faderDb || 0) * (gb.out === 'MixBus 1' ? dbToLin(this.mixBus.faderDb) : 1);
        return 1;
      };

      for (const t of this.tracks) {
        if (o.onlyTrackId && t.id !== o.onlyTrackId) continue;
        if (!matchesBus(t, o.onlyBus)) continue;
        if (isBusMuted(t)) continue;
        if (t.mute || (anySolo && !t.solo)) continue;
        const tL = new Float32Array(n);
        const tR = new Float32Array(n);
        const useFrozen = t.frozen && t.frozenBuffers && !o.bypassAi;
        const srcL = useFrozen ? t.frozenBuffers[0] : t.buffers[0];
        const srcR = useFrozen ? t.frozenBuffers[1] : t.buffers[1];
        const xfs = this.getTrackCrossfades(t);
        for (const c of t.clips) {
          const s0 = Math.floor(c.start * sr) - winStartSample;
          const off0 = Math.floor(c.offset * sr);
          const usePT = hasClipPitchOrStretch(c);
          const ptPcm = usePT ? getClipProcessedPCM(t, c, srcL, srcR, sr) : null;
          const len = usePT ? Math.min(ptPcm[0].length, Math.floor(c.duration * sr)) : Math.floor(c.duration * sr);
          if (s0 + len <= 0 || s0 >= n) continue;
          const fi = Math.max(0, Math.floor((c.fadeIn || 0) * sr));
          const fo = Math.max(1, Math.floor((c.fadeOut || 0) * sr));
          const pol = c.invertPhase ? -1 : 1;
          const hasPts = Array.isArray(c.gainPoints) && c.gainPoints.length > 0;
          const baseLin = dbToLin(c.gainDb || 0);
          const xfOut = xfs.filter((x) => x.outClipId === c.id);
          const xfIn = xfs.filter((x) => x.inClipId === c.id);
          for (let i = Math.max(0, -s0), end = Math.min(len, n - s0); i < end; i++) {
            const dst = s0 + i;
            if (dst < 0 || dst >= n) continue;
            let sampL, sampR;
            if (usePT) {
              if (i < 0 || i >= ptPcm[0].length) continue;
              sampL = ptPcm[0][i]; sampR = ptPcm[1][i];
            } else {
              const srcIdx = c.reversed ? (off0 + len - 1 - i) : (off0 + i);
              if (srcIdx < 0 || srcIdx >= srcL.length) continue;
              sampL = srcL[srcIdx]; sampR = srcR[srcIdx];
            }
            const localSec = i / sr;
            const globalSec = c.start + localSec;
            let env = hasPts ? dbToLin(this.evalClipGainDb(c, localSec)) : baseLin;
            if (i < fi) {
              const u = i / fi;
              env *= c.fadeCurve === 'lin' ? u : Math.sin(u * Math.PI * 0.5);
            }
            if (i > len - fo) {
              const u = (len - i) / fo;
              env *= c.fadeCurve === 'lin' ? u : Math.sin(u * Math.PI * 0.5);
            }
            // Equal-power crossfade on overlapping clips (cos/sin law)
            for (let k = 0; k < xfOut.length; k++) {
              const x = xfOut[k];
              if (globalSec >= x.start && globalSec <= x.end) {
                const u = (globalSec - x.start) / Math.max(1e-6, x.dur);
                env *= Math.cos(u * Math.PI * 0.5);
              }
            }
            for (let k = 0; k < xfIn.length; k++) {
              const x = xfIn[k];
              if (globalSec >= x.start && globalSec <= x.end) {
                const u = (globalSec - x.start) / Math.max(1e-6, x.dur);
                env *= Math.sin(u * Math.PI * 0.5);
              }
            }
            tL[dst] += sampL * env * pol;
            tR[dst] += sampR * env * pol;
          }
        }

        // Apply Track HPF + Track EQ + Track AI Inserts (skipped if already baked in Frozen track)
        let procL = tL, procR = tR;
        if (CORE && !useFrozen && t.hpfHz > 22) {
          const cHpf = CORE.designRBJ('highpass', t.hpfHz, sr, 0.7071);
          procL = CORE.applyBiquad(procL, cHpf);
          procR = CORE.applyBiquad(procR, cHpf);
        }
        if (CORE && !useFrozen && !o.bypassAi) {
          for (const b of t.eq) {
            if (Math.abs(b.gainDb) > 0.05) {
              const c = CORE.designRBJ(b.type, b.freq, sr, b.q, b.gainDb);
              procL = CORE.applyBiquad(procL, c);
              procR = CORE.applyBiquad(procR, c);
            }
          }
          for (const ins of t.inserts) {
            if (ins.bypass) continue;
            const res = CORE.applyDspPatch(procL, procR, sr, ins.patch);
            procL = res.L; procR = res.R;
          }
        }

        // Constant-power pan + Trim + Fader + MixBus fader
        // When bypassAi is true (A/B original reference), undo track-insert gainDb offsets so A truly matches pre-AI gain
        let bypassTrimUndoDb = 0;
        if (o.bypassAi && Array.isArray(t.inserts)) {
          for (const ins of t.inserts) {
            if (!ins.bypass && ins.patch && typeof ins.patch.gainDb === 'number') bypassTrimUndoDb -= ins.patch.gainDb;
          }
        }
        const effTrimDb = (useFrozen && t.frozenIncludesTrim) ? (t.trimDb - (t.frozenTrimDb || 0)) : t.trimDb;
        const gTrimBus = dbToLin(effTrimDb + bypassTrimUndoDb) * busGainLin(t);
        const hasVolAuto = !o.bypassAi && this.hasTrackAutomation(t, 'volume');
        const hasPanAuto = !o.bypassAi && this.hasTrackAutomation(t, 'pan');
        let control=null;
        if (!o.bypassAi) {
          const controls=o.windowControls;
          if (controls?.has(t)) control=controls.get(t);
          else {
            control=computeSidechainEnvelope(this,t,sr,this.duration);
            controls?.set(t,control);
          }
        }
        if (control?.freq) applyRoleEq(procL,procR,sr,startSec,control);
        const scEnv=control?.freq ? null : control;
        if (!hasVolAuto && !hasPanAuto && !scEnv) {
          const theta = Math.abs(t.pan) * Math.PI * 0.5;
          const gBase = gTrimBus * dbToLin(t.faderDb);
          const cross = Math.sin(theta), direct = Math.cos(theta);
          for (let i = 0; i < n; i++) {
            mixL[i] += gBase * (t.pan < 0 ? procL[i] + cross * procR[i] : direct * procL[i]);
            mixR[i] += gBase * (t.pan > 0 ? procR[i] + cross * procL[i] : direct * procR[i]);
          }
        } else {
          for (let i = 0; i < n; i++) {
            const gSec = startSec + i / sr;
            const curDb = hasVolAuto ? this.evalTrackAutomation(t, 'volume', gSec) : t.faderDb;
            const curPan = hasPanAuto ? this.evalTrackAutomation(t, 'pan', gSec) : t.pan;
            let scG = 1.0;
            if (scEnv) {
              const fIdx = Math.min(scEnv.gainCurve.length - 1, Math.max(0, Math.floor(gSec / scEnv.hopSec)));
              scG = scEnv.gainCurve[fIdx];
            }
            const gBase = gTrimBus * dbToLin(curDb) * scG;
            const theta = Math.abs(curPan) * Math.PI * 0.5;
            const cross = Math.sin(theta), direct = Math.cos(theta);
            mixL[i] += gBase * (curPan < 0 ? procL[i] + cross * procR[i] : direct * procL[i]);
            mixR[i] += gBase * (curPan > 0 ? procR[i] + cross * procL[i] : direct * procR[i]);
          }
        }
      }

      // Master Chain
      let outL = mixL, outR = mixR;
      const mGain = dbToLin(this.master.trimDb) * dbToLin(this.master.faderDb);
      for (let i = 0; i < n; i++) { outL[i] *= mGain; outR[i] *= mGain; }

      if (CORE && !o.bypassAi) {
        const mergedEq = [];
        let monoBelow = this.master.monoBelowHz || 0;
        let invertLowR = false;
        let dcRemove = false;
        let hpfHz = 0;
        let width = this.master.stereoWidth || 1.0;
        let masterInsGainDb = 0;
        for (const ins of this.master.inserts) {
          if (ins.bypass) continue;
          const p = ins.patch || {};
          if (Array.isArray(p.eq)) mergedEq.push(...p.eq);
          if (p.monoBelowHz && p.monoBelowHz > monoBelow) monoBelow = p.monoBelowHz;
          if (p.invertLowR) invertLowR = true;
          if (p.dcRemove) dcRemove = true;
          if (p.hpfHz && p.hpfHz > hpfHz) hpfHz = p.hpfHz;
          if (p.stereoWidth) width *= p.stereoWidth;
          if (typeof p.trimDb === 'number') masterInsGainDb += p.trimDb;
          if (typeof p.gainDb === 'number') masterInsGainDb += p.gainDb;
        }
        if (Math.abs(masterInsGainDb) > 0.01) {
          const mg = dbToLin(Math.max(-18, Math.min(12, masterInsGainDb)));
          for (let i = 0; i < n; i++) { outL[i] *= mg; outR[i] *= mg; }
        }
        // Stereo width M/S
        if (Math.abs(width - 1.0) > 0.01) {
          for (let i = 0; i < n; i++) {
            const m = 0.5 * (outL[i] + outR[i]);
            const s = 0.5 * (outL[i] - outR[i]) * width;
            outL[i] = m + s;
            outR[i] = m - s;
          }
        }
        const res = CORE.applyDspPatch(outL, outR, sr, {
          dcRemove,
          hpfHz: hpfHz || undefined,
          monoBelowHz: monoBelow || undefined,
          invertLowR,
          eq: mergedEq,
          ceilingDbtp: this.master.ceilingDbtp,
        });
        outL = res.L; outR = res.R;
      }

      return { L: outL, R: outR, sr };
    }

    // PHASE 03-A: Fast full-song 100ms block envelope + ALL-track peak/active window scanner.
    // Scans 100% of timeline [0, duration] and ALL active tracks (zero 6-track cap) so short
    // tail bursts (e.g. 11.0-11.7s in 12s) and late-entering tracks are NEVER missed!
    scanTimelineEnvelope(opts) {
      const o = opts || {};
      const sr = this.sampleRate || 48000;
      const dur = Math.max(0.1, this.duration || 0);
      const blockSec = 0.1;
      const blockCount = Math.max(1, Math.ceil(dur / blockSec));
      const blkPeakSum = new Float32Array(blockCount);
      const blkRmsSum = new Float32Array(blockCount);
      const anySolo = this.tracks.some((t) => t.solo);
      const mGain = dbToLin(this.master.trimDb) * dbToLin(this.master.faderDb);

      const activeTracks = this.tracks.filter((t) => {
        if (o.onlyTrackId && t.id !== o.onlyTrackId) return false;
        if (o.onlyBus && t.bus !== o.onlyBus && !(o.onlyBus === 'MixBus 1' && this.groupBuses?.[t.bus]?.out === 'MixBus 1')) return false;
        const gb = this.groupBuses && this.groupBuses[t.bus];
        if (t.bus === 'MixBus 1' && this.mixBus.mute) return false;
        if (gb && (gb.mute || (gb.out === 'MixBus 1' && this.mixBus.mute))) return false;
        if (t.mute || (anySolo && !t.solo)) return false;
        return !!(t.buffers && t.buffers[0]);
      });

      // Exact stride 1 when total sample ops <= 6M (covers e.g. 8 tracks x 15s @ 48kHz completely exact!);
      // adaptive stride only for very long 32/64-track sessions so UI drags remain < 5ms.
      const estOps = activeTracks.length * dur * sr;
      const stride = estOps <= 6000000 ? 1 : Math.min(32, Math.max(2, Math.ceil(estOps / 6000000)));
      const trackStats = new Map();

      for (const t of activeTracks) {
        const useFrozen = t.frozen && t.frozenBuffers && !o.bypassAi;
        const srcL = useFrozen ? t.frozenBuffers[0] : t.buffers[0];
        const srcR = useFrozen ? t.frozenBuffers[1] : (t.buffers[1] || srcL);
        const gBase = dbToLin(t.trimDb) * dbToLin(t.faderDb) * (t.bus === 'MixBus 1' ? dbToLin(this.mixBus.faderDb) : 1);
        const tBlkPeak = new Float32Array(blockCount);
        const tBlkSq = new Float32Array(blockCount);
        const tBlkCnt = new Uint32Array(blockCount);

        let fullPeak = 0, fullPeakSec = 0, clipCount = 0;
        let totalSq = 0, totalCnt = 0;

        for (const c of t.clips) {
          const cStart = Math.max(0, c.start || 0);
          const cDur = Math.max(0, c.duration || 0);
          if (cDur <= 0 || cStart >= dur) continue;
          const sLen = Math.min(Math.floor(cDur * sr), Math.floor((dur - cStart) * sr));
          const off0 = Math.floor((c.offset || 0) * sr);
          const hasPts = Array.isArray(c.gainPoints) && c.gainPoints.length > 0;
          const baseLin = dbToLin(c.gainDb || 0);
          const startSamp = Math.floor(cStart * sr);

          const pcm = getClipProcessedPCM(t, c, srcL, srcR, sr);
          const left = pcm ? pcm[0] : srcL, right = pcm ? pcm[1] : srcR;
          for (let i = 0; i < sLen; i += stride) {
            const srcIdx = pcm ? i : c.reversed ? (off0 + Math.floor(cDur * sr) - 1 - i) : (off0 + i);
            if (srcIdx < 0 || srcIdx >= left.length) continue;
            const gClip = hasPts ? dbToLin(this.evalClipGainDb(c, i / sr)) : baseLin;
            const scale = gBase * gClip;
            const l = left[srcIdx] * scale;
            const r = right[srcIdx] * scale;
            const ap = Math.max(Math.abs(l), Math.abs(r));
            const bi = Math.min(blockCount - 1, Math.floor((startSamp + i) / (sr * blockSec)));
            if (ap > tBlkPeak[bi]) tBlkPeak[bi] = ap;
            tBlkSq[bi] += 0.5 * (l * l + r * r);
            tBlkCnt[bi]++;
            totalSq += 0.5 * (l * l + r * r);
            totalCnt++;
            if (ap > fullPeak) {
              fullPeak = ap;
              fullPeakSec = (startSamp + i) / sr;
            }
            if (ap >= 0.9999) clipCount++;
          }
        }

        // Accumulate into song-level envelope & find this track's own active peak window
        let bestBlk = 0, bestBlkEnergy = -1, activeBlocks = 0;
        for (let b = 0; b < blockCount; b++) {
          const bRms = tBlkCnt[b] ? Math.sqrt(tBlkSq[b] / tBlkCnt[b]) : 0;
          blkPeakSum[b] += tBlkPeak[b] * mGain;
          blkRmsSum[b] += bRms * mGain;
          if (tBlkPeak[b] > 0.002) activeBlocks++;
          const score = bRms * 0.7 + tBlkPeak[b] * 0.3;
          if (score > bestBlkEnergy) { bestBlkEnergy = score; bestBlk = b; }
        }
        const winStart = Math.max(0, Math.min(Math.max(0, dur - 1.5), bestBlk * blockSec - 0.5));
        const fullRms = totalCnt ? Math.sqrt(totalSq / totalCnt) : 0;
        trackStats.set(t.id, {
          id: t.id,
          name: t.name,
          role: t.role,
          fullPeakLin: Number(fullPeak.toFixed(6)),
          fullPeakDbfs: Number((20 * Math.log10(Math.max(1e-12, fullPeak))).toFixed(2)),
          fullPeakSec: Number(fullPeakSec.toFixed(3)),
          fullRmsDbfs: Number((20 * Math.log10(Math.max(1e-12, fullRms))).toFixed(2)),
          clipSamples: clipCount,
          activeDurationSec: Number((activeBlocks * blockSec).toFixed(2)),
          activeWindowSec: Number(winStart.toFixed(3)),
          blockPeaks: tBlkPeak,
          isSilent: fullPeak < 1e-5,
        });
      }

      let peakBlockIdx = 0, maxPeakVal = -1, rmsBlockIdx = 0, maxRmsVal = -1;
      const activeBlockIndices = [];
      for (let b = 0; b < blockCount; b++) {
        if (blkPeakSum[b] > maxPeakVal) { maxPeakVal = blkPeakSum[b]; peakBlockIdx = b; }
        if (blkRmsSum[b] > maxRmsVal) { maxRmsVal = blkRmsSum[b]; rmsBlockIdx = b; }
        if (blkPeakSum[b] > 0.002) activeBlockIndices.push(b);
      }

      return {
        duration: dur,
        blockSec,
        blockCount,
        blkPeakSum,
        blkRmsSum,
        peakBlockIdx,
        peakSec: Number((peakBlockIdx * blockSec).toFixed(3)),
        envelopePeakLin: Number(Math.max(0, maxPeakVal).toFixed(6)),
        rmsBlockIdx,
        rmsPeakSec: Number((rmsBlockIdx * blockSec).toFixed(3)),
        activeBlockCount: activeBlockIndices.length,
        activeTrackCount: activeTracks.length,
        trackStats,
      };
    }

    // Full-song representative render (PHASE 03-A upgraded):
    // - Renders entire song when <= 9s
    // - When > 9s, uses full-song envelope scan to ALWAYS include the loudest peak window
    //   anywhere in [0, duration] (never missing late bursts like 11.0-11.7s!) plus up to 4
    //   evenly distributed non-overlapping active windows across the song.
    renderRepresentativeBuffers(opts) {
      const o = opts || {};
      const dur = Math.max(0.1, this.duration || 0);
      const env = this.scanTimelineEnvelope(o);
      if (dur <= 9.0) {
        const res = this.renderMixBuffers(Object.assign({}, o, { startSec: 0, maxSec: dur }));
        return {
          L: res.L, R: res.R, sr: res.sr,
          scope: '전곡 실측',
          bestStartSec: 0,
          peakStartSec: env.peakSec,
          envelopePeakLin: env.envelopePeakLin,
          envelopePeakSec: env.peakSec,
          trackStats: env.trackStats,
        };
      }
      const winDur = 1.8;
      const maxStart = Math.max(0, dur - winDur);
      const starts = [];
      const addStart = (st) => {
        const clamped = Number(Math.max(0, Math.min(maxStart, st)).toFixed(3));
        if (starts.some((x) => Math.abs(x - clamped) < winDur * 0.65)) return false;
        starts.push(clamped);
        return true;
      };
      // Window #1: ALWAYS lock onto the song's true envelope peak location (covers tail bursts!)
      addStart(env.peakSec - winDur * 0.45);
      // Window #2: loudest sustained RMS section if distinct from peak burst
      if (Math.abs(env.rmsPeakSec - env.peakSec) >= winDur * 0.65) {
        addStart(env.rmsPeakSec - winDur * 0.45);
      }
      // Remaining windows: evenly distributed across the full song timeline
      const fracs = [0.05, 0.28, 0.52, 0.76, 0.96];
      for (const f of fracs) {
        if (starts.length >= 5) break;
        addStart(f * maxStart);
      }
      starts.sort((a, b) => a - b);

      const chunks = [];
      let totalLen = 0, bestEnergy = -1, bestStartSec = starts[0] || 0, sr = this.sampleRate;
      // Reuse control curves only within this synchronous analysis of the same mix.
      const windowControls=new Map();
      for (let wi = 0; wi < starts.length; wi++) {
        const st = starts[wi];
        const r = this.renderMixBuffers(Object.assign({}, o, { startSec: st, maxSec: winDur, windowControls }));
        sr = r.sr;
        let sq = 0;
        for (let i = 0; i < r.L.length; i += 8) sq += r.L[i] * r.L[i] + r.R[i] * r.R[i];
        if (sq > bestEnergy) { bestEnergy = sq; bestStartSec = st; }
        chunks.push(r);
        totalLen += r.L.length;
      }
      const outL = new Float32Array(totalLen);
      const outR = new Float32Array(totalLen);
      const fadeN = Math.min(256, Math.floor(sr * 0.008));
      let off = 0;
      for (const ch of chunks) {
        const len = ch.L.length;
        for (let i = 0; i < len; i++) {
          let w = 1;
          if (i < fadeN) w = i / fadeN;
          else if (i >= len - fadeN) w = (len - 1 - i) / fadeN;
          outL[off + i] = ch.L[i] * w;
          outR[off + i] = ch.R[i] * w;
        }
        off += len;
      }
      const secSpan = (totalLen / sr).toFixed(1);
      return {
        L: outL, R: outR, sr,
        scope: `전곡 대표 ${starts.length}구간 실측 (피크 포함 · ${secSpan}s)`,
        bestStartSec,
        peakStartSec: env.peakSec,
        envelopePeakLin: env.envelopePeakLin,
        envelopePeakSec: env.peakSec,
        windows: starts,
        trackStats: env.trackStats,
      };
    }

    recomputeLufsAbTrim() {
      if (!root.MS_METRICS_CORE || !this.tracks.length) {
        this.master.abTrimDb = 0;
        this.master.abRawLufs = null;
        this.master.abProcLufs = null;
        return 0;
      }
      const raw = this.renderRepresentativeBuffers({ bypassAi: true });
      const proc = this.renderRepresentativeBuffers({ bypassAi: false });
      const mRaw = root.MS_METRICS_CORE.analyzeStereoBuffer(raw.L, raw.R, raw.sr);
      const mProc = root.MS_METRICS_CORE.analyzeStereoBuffer(proc.L, proc.R, proc.sr);
      this.master.abRawLufs = mRaw.integrated_lufs;
      this.master.abProcLufs = mProc.integrated_lufs;
      const diff = (mRaw.integrated_lufs > -68 && mProc.integrated_lufs > -68)
        ? (mRaw.integrated_lufs - mProc.integrated_lufs)
        : 0;
      this.master.abTrimDb = Number(Math.max(-9, Math.min(9, isFinite(diff) ? diff : 0)).toFixed(2));
      return this.master.abTrimDb;
    }

    // -----------------------------------------------------------------------
    // Live Web Audio Playback Graph
    // -----------------------------------------------------------------------
    getCurrentTime() {
      if (!this.playing || !this.ctx || this.pendingPlay) return this.playOffsetSec;
      const elapsed = Math.max(0,this.ctx.currentTime - this.playStartCtxTime);
      const t = this.playOffsetSec + elapsed;
      if (this.loop && this.duration > 0) return t % this.duration;
      return Math.min(this.duration, t);
    }

    seek(sec) {
      this.playOffsetSec = Math.max(0, Math.min(this.duration, sec));
      if (this.playing) this.play();
    }

    play() {
      const ctx = this.ensureContext();
      this.stopNodesOnly();
      const sr=ctx.sampleRate;
      if(!measured.has(sr)){
        const token=this.pendingPlay={};
        this.playing=true;
        return prepareTiming(sr).then(()=>{
          if(this.pendingPlay===token)return this.play();
        }).catch(error=>{
          if(this.pendingPlay!==token)return;
          this.stop();this.onTransportEnd?.();
          root.MS_DAW_QA?.showToast?.(error.message);
        });
      }
      const plan=timingPlan(this,measured.get(sr));
      if (this.playOffsetSec>=this.duration) this.playOffsetSec=0;
      const offset = this.playOffsetSec;
      const schedulers=[];

      // Master & Real MixBus 1 Chain (GLUE VCA Comp + 4x Analog Bus SAT, 0-sample PDC aligned!)
      const mixBusIn = ctx.createGain();
      let busHead = mixBusIn;
      let mixBusComp = null;
      if (usesMixBusComp(this)) {
        mixBusComp = ctx.createDynamicsCompressor();
        mixBusComp.threshold.value = this.mixBus.thresholdDb ?? -10.0;
        mixBusComp.knee.value = this.mixBus.kneeDb ?? 6;
        mixBusComp.ratio.value = this.mixBus.ratio ?? 2.0;
        mixBusComp.attack.value = Math.max(0.001, (this.mixBus.attackMs ?? 30) / 1000);
        mixBusComp.release.value = Math.max(0.02, (this.mixBus.releaseMs ?? 120) / 1000);
        busHead = busHead.connect(mixBusComp);
      }
      if (usesMixBusSat(this)) {
        const busSat = ctx.createWaveShaper();
        busSat.oversample = '4x';
        busSat.curve = makeSatCurve(this.mixBus.sat || 0.12, this.mixBus.satMode || 'tape');
        busHead = busHead.connect(busSat);
      }
      const mixBusGain = ctx.createGain();
      mixBusGain.gain.value = this.mixBus.mute ? 0 : dbToLin(this.mixBus.faderDb);

      const masterIn = ctx.createGain();
      masterIn.gain.value = dbToLin(this.master.trimDb);

      // AUX Studio Convolution Reverb (6 Acoustic Spaces + Custom WAV IR, cached per IR key!)
      let revSend, revRet, dlySend, dlyRet;
      const useReturns = !this.printing || (!this.aux.mute && this.tracks.some(t =>
        t.auxReverb || t.auxDelay || this.hasTrackAutomation(t,'auxReverb') || this.hasTrackAutomation(t,'auxDelay')));
      if (useReturns) {
        revSend = ctx.createGain();
        const irPreset = root.MS_STUDIO_IR ? root.MS_STUDIO_IR.getPreset(this.aux.irId) : null;
        const revHpf = ctx.createBiquadFilter(); revHpf.type = 'highpass'; revHpf.frequency.value = irPreset ? irPreset.hpfHz : 280;
        const revLpf = ctx.createBiquadFilter(); revLpf.type = 'lowpass'; revLpf.frequency.value = irPreset ? Math.min(12000, irPreset.dampHz + 2400) : 8500;
        const conv = ctx.createConvolver();
        const irCacheKey = `${ctx.sampleRate}|${this.aux.irId || 'studio_plate'}|${this.aux.preDelayMs ?? 14}|${this.aux.customIrName || ''}`;
        if (!this._reverbIr || this._reverbIrKey !== irCacheKey) {
          this._reverbIr = root.MS_STUDIO_IR
            ? root.MS_STUDIO_IR.buildStudioIrAudioBuffer(ctx, this.aux.irId, this.aux.preDelayMs, this._customIrPCM)
            : buildImpulseResponse(ctx, 1.8, 2.4);
          this._reverbIrKey = irCacheKey;
        }
        conv.buffer = this._reverbIr;
        revRet = ctx.createGain(); revRet.gain.value = this.aux.mute ? 0 : dbToLin(this.aux.reverbDb);
        revSend.connect(revHpf).connect(revLpf).connect(conv).connect(revRet).connect(masterIn);

        dlySend = ctx.createGain();
        const dlyNode = ctx.createDelay(2.0); dlyNode.delayTime.value = (60 / this.bpm) * 0.5;
        const dlyFb = ctx.createGain(); dlyFb.gain.value = 0.32;
        const dlyFilter = ctx.createBiquadFilter(); dlyFilter.type = 'lowpass'; dlyFilter.frequency.value = 4500;
        dlyRet = ctx.createGain(); dlyRet.gain.value = this.aux.mute ? 0 : dbToLin(this.aux.delayDb);
        dlySend.connect(dlyNode); dlyNode.connect(dlyFilter).connect(dlyFb).connect(dlyNode);
        dlyNode.connect(dlyRet).connect(masterIn);
      }

      busHead.connect(mixBusGain).connect(masterIn);

      // PHASE 06: Multi-Group Sub-Buses (Drums / Bass / Vocal / Inst) with independent GLUE/SAT & 0-sample PDC!
      const groupBusNodes = new Map();
      const activeGroupIds = this.getActiveGroupBusIds();
      for (const gid of activeGroupIds) {
        const gb = this.groupBuses && this.groupBuses[gid];
        if (!gb) continue;
        const gIn = ctx.createGain();
        let gHead = gIn;
        let gComp = null;
        if (usesGroupBusComp(this, gid)) {
          gComp = ctx.createDynamicsCompressor();
          gComp.threshold.value = gb.thresholdDb ?? -12.0;
          gComp.knee.value = gb.kneeDb ?? 6;
          gComp.ratio.value = gb.ratio ?? 2.5;
          gComp.attack.value = Math.max(0.001, (gb.attackMs ?? 20) / 1000);
          gComp.release.value = Math.max(0.02, (gb.releaseMs ?? 100) / 1000);
          gHead = gHead.connect(gComp);
        }
        if (usesGroupBusSat(this, gid)) {
          const gSat = ctx.createWaveShaper();
          gSat.oversample = '4x';
          gSat.curve = makeSatCurve(gb.sat || 0.14, gb.satMode || 'tape');
          gHead = gHead.connect(gSat);
        }
        const gGain = ctx.createGain();
        gGain.gain.value = gb.mute ? 0 : dbToLin(gb.faderDb || 0);
        const gDest = gb.out === 'MixBus 1' ? mixBusIn : masterIn;
        gHead.connect(gGain).connect(gDest);
        groupBusNodes.set(gid, { input: gIn, comp: gComp, gain: gGain, out: gb.out });
      }

      const {masterFader,limiter,monFilter}=this._masterChain(ctx,masterIn);
      if (!this.printing) {
        const splitter = ctx.createChannelSplitter(2);
        const anaL = ctx.createAnalyser(); anaL.fftSize = 2048; anaL.smoothingTimeConstant = 0.78;
        const anaR = ctx.createAnalyser(); anaR.fftSize = 2048; anaR.smoothingTimeConstant = 0.78;
        this.masterAnalyserL = anaL;
        this.masterAnalyserR = anaR;


        let monitor = monFilter;
        if (this.master.monitorMode === 'mono') {
          monitor = ctx.createGain();
          monitor.channelCount = 1; monitor.channelCountMode = 'explicit';
          monFilter.connect(monitor);
        } else if (this.master.monitorMode === 'side') {
          monitor = stereoMatrix(ctx,monFilter,1,0,true);
        }
        // The monitor can overshoot during compressor attack. Preserve unity up to
        // -0.5 dBFS, then bend smoothly below full scale at the device boundary.
        // The offline print uses measured whole-file true-peak scaling instead.
        {
          const range = ctx.createGain(), guard = ctx.createWaveShaper();
          range.gain.value = 0.25;
          const curve = new Float32Array(16385), knee = dbToLin(-0.5), span = 0.99-knee;
          for (let i=0; i<curve.length; i++) {
            const v=(i-8192)/2048;
            curve[i]=Math.abs(v)<=knee?v:Math.sign(v)*(knee+span*Math.tanh((Math.abs(v)-knee)/span));
          }
          guard.curve = curve;
          monitor.connect(range).connect(guard);
          monitor = guard;
        }
        monitor.connect(splitter);
        monitor.connect(ctx.destination);
        splitter.connect(anaL, 0);
        splitter.connect(anaR, 1);
      } else {
        (this.captureBus ? masterIn : monFilter).connect(ctx.destination);
      }

      const sources = [];
      const trackHandles = new Map();
      const anySolo = this.tracks.some((t) => t.solo);

      for (const t of this.tracks) {
        // Keep keys available to sidechains, but skip inaudible print graphs.
        // Live graphs retain every channel for instantaneous solo and unmute.
        if (this.printing && (t.mute || (anySolo && !t.solo))) continue;
        const useFrozen = t.frozen && t.frozenBuffers && !this.master.abBypass;
        const srcBufL = useFrozen ? t.frozenBuffers[0] : t.buffers[0];
        const srcBufR = useFrozen ? t.frozenBuffers[1] : t.buffers[1];
        // Restored mono channels share a PCM view. Preserve the same panner
        // input layout across import, seek, reverse, pitch processing and print.
        const channels = srcBufL === srcBufR ? 1 : 2;
        let audioBuf = t._audioBuf && t._audioBufSrc === srcBufL &&
          t._audioBufRight === srcBufR && t._audioBuf.numberOfChannels === channels &&
          t._audioBuf.sampleRate === sr ? t._audioBuf : null;

        let bypassTrimUndoDb = 0;
        if (this.master.abBypass && Array.isArray(t.inserts)) {
          for (const ins of t.inserts) {
            if (!ins.bypass && ins.patch && typeof ins.patch.gainDb === 'number') bypassTrimUndoDb -= ins.patch.gainDb;
          }
        }
        const effTrimDb = (useFrozen && t.frozenIncludesTrim) ? (t.trimDb - (t.frozenTrimDb || 0)) : t.trimDb;
        const trimNode = ctx.createGain();
        trimNode.gain.value = dbToLin(effTrimDb + bypassTrimUndoDb);
        let head = trimNode;

        if (!useFrozen) {
          const hpf = ctx.createBiquadFilter(); hpf.type = 'highpass'; hpf.frequency.value = Math.max(20, t.hpfHz);
          head.connect(hpf); head = hpf;

          // Track 8-Band EQ + Active AI Inserts + Track Compressor
          if (!this.master.abBypass) {
            for (const b of t.eq) {
              if (Math.abs(b.gainDb) > 0.05) {
                const f = ctx.createBiquadFilter();
                f.type = b.type; f.frequency.value = b.freq; f.Q.value = b.q; f.gain.value = b.gainDb;
                head.connect(f); head = f;
              }
            }
            if (usesComp(t,this.master)) {
              const cmp = ctx.createDynamicsCompressor();
              cmp.threshold.value = t.comp.thresholdDb;
              cmp.ratio.value = t.comp.ratio;
              cmp.attack.value = Math.max(0.001, (t.comp.attackMs || 15) / 1000);
              cmp.release.value = Math.max(0.02, (t.comp.releaseMs || 100) / 1000);
              head.connect(cmp); head = cmp;
            }
            for (const ins of t.inserts) {
              if (ins.bypass || !ins.patch) continue;
              head = stereoMatrix(ctx, head, ins.patch.stereoWidth ?? 1, ins.patch.monoBelowHz || 0, false,ins.patch.invertLowR);
              if (!Array.isArray(ins.patch.eq)) continue;
              for (const b of ins.patch.eq) {
                const f = ctx.createBiquadFilter();
                f.type = b.type || 'peaking'; f.frequency.value = b.freq; f.Q.value = b.q || 1.2; f.gain.value = b.gainDb || 0;
                head.connect(f); head = f;
              }
            }
          }
        }

        // Avoid both the CPU cost and implementation-dependent lookahead of
        // an oversampling node with no transfer curve (and skip if already baked into Full-DSP Freeze).
        if(usesSat(t, this.master)){
          const satNode=ctx.createWaveShaper();
          satNode.oversample='4x';
          satNode.curve=makeSatCurve(t.sat,t.satMode);
          head=head.connect(satNode);
        }

        // Real Audio-Driven Sidechain Ducking Gain (0 extra latency, 100% live/offline parity)
        const scEnv = !this.master.abBypass ? computeSidechainEnvelope(this, t, sr, this.duration) : null;
        let scGain = null;
        const stages=[];
        if (scEnv?.freq) {
          for(const curve of scEnv.bands||[scEnv]) {
            const band=ctx.createBiquadFilter(), sum=ctx.createGain(), amount=ctx.createGain();
            band.type='bandpass';
            band.frequency.value=curve.freq;
            band.Q.value=curve.q;
            amount.gain.value=0;
            head.connect(sum);
            head.connect(band).connect(amount).connect(sum);
            head=sum;
            stages.push({curve,band,amount});
          }
        } else if(scEnv) {
          scGain=ctx.createGain();
          head=head.connect(scGain);
        }

        const panNode = ctx.createStereoPanner(); panNode.pan.value = t.pan;
        const faderNode = ctx.createGain();
        faderNode.gain.value = dbToLin(t.faderDb);
        // Independent Mute/Solo gate so Volume Automation never conflicts with live M/S toggles!
        const muteGate = ctx.createGain();
        const muted = t.mute || (anySolo && !t.solo);
        muteGate.gain.value = muted ? 0 : 1;

        head.connect(panNode).connect(faderNode).connect(muteGate);
        let tAna;
        if (!this.printing) {
          tAna = ctx.createAnalyser(); tAna.fftSize = 512; tAna.smoothingTimeConstant = 0.72;
          muteGate.connect(tAna);
        }
        const grpNode = groupBusNodes.get(t.bus);
        const busDest = grpNode ? grpNode.input : (t.bus === 'MixBus 1' ? mixBusIn : masterIn);
        muteGate.connect(busDest);

        const tBusFrames = plan.trackBusFrames ? (plan.trackBusFrames.get(t.id) || 0) : (t.bus === 'MixBus 1' ? plan.bus : 0);
        let sRev, sDly, sendGate;
        if (useReturns) {
          sRev = ctx.createGain(); sRev.gain.value = t.auxReverb || 0;
          sDly = ctx.createGain(); sDly.gain.value = t.auxDelay || 0;
          sendGate = ctx.createGain();
          const grpCfg = this.groupBuses && this.groupBuses[t.bus];
          const busMutedNow = t.bus === 'MixBus 1' ? !!this.mixBus.mute : (grpCfg ? (!!grpCfg.mute || (grpCfg.out === 'MixBus 1' && !!this.mixBus.mute)) : false);
          sendGate.gain.value = busMutedNow ? 0 : 1;
          if (tBusFrames > 0) {
            const sendAlign = ctx.createDelay(Math.max(0.05, tBusFrames / sr + 0.01));
            sendAlign.delayTime.value = tBusFrames / sr;
            muteGate.connect(sendAlign).connect(sendGate);
          } else {
            muteGate.connect(sendGate);
          }
          sendGate.connect(sRev).connect(revSend);
          sendGate.connect(sDly).connect(dlySend);
        }

        if (!this.printing) trackHandles.set(t.id, { sendGate, trimNode, faderNode, muteGate, panNode, sRev, sDly, scGain, scEnv, tBusFrames, analyser: tAna, timeBuf: new Float32Array(256) });

        // Schedule Track Automation Lanes & Sidechain Envelope aligned to exact track-output clock
        const hasAutoVol = !this.master.abBypass && this.hasTrackAutomation(t, 'volume');
        const hasAutoPan = !this.master.abBypass && this.hasTrackAutomation(t, 'pan');
        const hasAutoRev = useReturns && !this.master.abBypass && this.hasTrackAutomation(t, 'auxReverb');
        const hasAutoDly = useReturns && !this.master.abBypass && this.hasTrackAutomation(t, 'auxDelay');
        const postFrames = tBusFrames + plan.master;
        if (hasAutoVol || hasAutoPan || hasAutoRev || hasAutoDly || scEnv) {
          schedulers.push((origin, from) => {
            const span = Math.max(0.01, this.duration - from);
            const tZero = Math.max(0, origin - postFrames / sr);
            if (hasAutoVol) scheduleTrackAutomation(this, t, 'volume', faderNode.gain, tZero, from, span, dbToLin);
            if (hasAutoPan) scheduleTrackAutomation(this, t, 'pan', panNode.pan, tZero, from, span, (v) => Math.max(-1, Math.min(1, v)));
            if (hasAutoRev) scheduleTrackAutomation(this, t, 'auxReverb', sRev.gain, tZero, from, span, (v) => Math.max(0, Math.min(1, v)));
            if (hasAutoDly) scheduleTrackAutomation(this, t, 'auxDelay', sDly.gain, tZero, from, span, (v) => Math.max(0, Math.min(1, v)));
            for (const {curve,band,amount} of stages) {
              let initial=curve.freq;
              for(const {frame,freq} of curve.changes||[]) {
                const at=frame*curve.hopSec-from;
                if(at<=0) initial=freq;
                else band.frequency.setValueAtTime(freq,tZero+at);
              }
              band.frequency.setValueAtTime(initial,tZero);
              const steps=Math.max(1,Math.ceil(span/curve.hopSec));
              const values=new Float32Array(steps+1);
              for (let i=0;i<=steps;i++) {
                const pos=(from+span*i/steps)/curve.hopSec;
                const j=Math.max(0,Math.min(curve.gainCurve.length-2,Math.floor(pos)));
                const g=curve.gainCurve;
                values[i]=g[j]-1+(g[j+1]-g[j])*Math.min(1,Math.max(0,pos-j));
              }
              amount.gain.setValueCurveAtTime(values,tZero,span);
            }
            if (scEnv && scGain) {
              const i0 = Math.max(0, Math.min(scEnv.gainCurve.length - 2, Math.floor(from / scEnv.hopSec)));
              const i1 = Math.max(i0 + 2, Math.min(scEnv.gainCurve.length, Math.ceil((from + span) / scEnv.hopSec) + 1));
              const sub = scEnv.gainCurve.subarray(i0, i1);
              const maxDur = span > 0.006 ? (span - 0.002) : span;
              const cDur = Math.max(0.002, Math.min(maxDur, (sub.length - 1) * scEnv.hopSec));
              if (sub.length >= 2) scGain.gain.setValueCurveAtTime(sub, tZero, cDur);
            }
          });
        }

        const xf = this.getTrackCrossfades(t);
        const pathFrames=plan.master+plan.tracks.get(t.id);
        let reversedBuffers;
        for (const c of t.clips) {
          let buffer=audioBuf;
          let zeroBased = false;
          if (hasClipPitchOrStretch(c)) {
            const [ptL, ptR] = getClipProcessedPCM(t, c, srcBufL, srcBufR, sr);
            if (!ptL.length) continue;
            buffer = ctx.createBuffer(channels, ptL.length, sr);
            buffer.getChannelData(0).set(ptL);
            if (channels === 2) buffer.getChannelData(1).set(ptR);
            zeroBased = true;
          } else if(c.reversed){
            const count=Math.max(1,Math.round(c.duration*sr));
            // Repeated reversed regions of one track use the same immutable
            // samples. Keep this lookup local to the current graph and PCM.
            reversedBuffers ??= new Map();
            const last=Math.floor(c.offset*sr)+count-1;
            const key=last+'/'+count;
            buffer=reversedBuffers.get(key);
            if (!buffer) {
              buffer=ctx.createBuffer(channels,count,sr);
              for(let k=0;k<channels;k++){
                const input=k?srcBufR:srcBufL,dst=buffer.getChannelData(k);
                for(let i=0;i<count;i++)dst[i]=input[last-i]||0;
              }
              reversedBuffers.set(key,buffer);
            }
            zeroBased = true;
          } else if (!buffer) {
            // Avoid a second, unused full-track copy for processed-only clips.
            buffer = audioBuf = ctx.createBuffer(channels, srcBufL.length, sr);
            buffer.getChannelData(0).set(srcBufL);
            if (channels === 2) buffer.getChannelData(1).set(srcBufR);
            t._audioBuf = buffer;
            t._audioBufSrc = srcBufL;
            t._audioBufRight = srcBufR;
          }
          const scheduleClip=(origin,from)=>{
            const shift=Math.max(0,from-c.start);
            const dur=c.duration-shift;
            if(dur<=0)return;
            const src=ctx.createBufferSource(),gain=ctx.createGain();
            const when=(Math.round((origin+Math.max(0,c.start-from))*sr)-pathFrames)/sr;
            const start=zeroBased?shift:c.offset+shift;
            src.buffer=buffer;
            scheduleGain(this,c,xf,gain.gain,when,shift,dur);
            src.connect(gain).connect(trimNode);
            src.start(when,start,dur);
            sources.push(src);
            src.onended=()=>{
              const index=sources.indexOf(src);
              if(index>=0)sources.splice(index,1);
              src.disconnect();gain.disconnect();
            };
          };
          scheduleClip.startSec = c.start;
          schedulers.push(scheduleClip);
        }
      }

      // Anchor the audible downbeat only after buffers and graph are ready.
      // Align live start to an exact 128-sample Web Audio render quantum offset from plan.total
      // so k-rate StereoPanner / Compressor / Automation nodes match printMix() to the sample!
      const preRoll=plan.total/sr;
      // Prepare automation first and start the earliest clips from every
      // track before distant events. A large session can take several render
      // quanta to schedule. Warm the last compressor as long as the first.
      if (!this.printing) schedulers.sort((a,b)=>(a.startSec ?? -1)-(b.startSec ?? -1));
      const minLiveFrames=Math.ceil(ctx.currentTime*sr)+plan.total+compressorWarmup(sr);
      const qSteps=Math.max(0,Math.ceil((minLiveFrames-plan.total)/128));
      const now=this.printing ? (plan.total+(this.printWarmupFrames||0))/sr : (plan.total+qSteps*128)/sr;
      for(const schedule of schedulers)schedule(now,offset);
      this.activeNodes = { sources, trackHandles, groupBusNodes, mixBusIn, mixBusComp, mixBusGain, masterIn, masterFader, limiter, monFilter, revRet, dlyRet, plan };
      this.playStartCtxTime = now;
      this.playing = true;
      if (!this.printing) {
        this.startMetronomeLoop();
        // Schedule against the audio clock, not the timer firing time.
        const span=this.duration;
        let next=now+span-offset;
        const queue=()=>{
          if(!this.playing)return;
          if(!this.loop){
            if(ctx.currentTime>=next){
              // Let the final return ring on natural completion, but detach it
              // before another take, seek, or explicit stop.
              this.retiringMonitor=this.activeNodes?.monFilter;
              this.stopNodesOnly(true);this.playing=false;this.playOffsetSec=0;
              this.onTransportEnd?.();return;
            }
          } else if(span>0 && next<=ctx.currentTime+0.5) {
            const late=Math.max(0,ctx.currentTime-next);
            next+=span*Math.floor(late/span);
            const origin=Math.max(next,ctx.currentTime+preRoll);
            for(const fn of schedulers)fn(origin,origin-next);
            next+=span;
          }
          this.cycleTimer=setTimeout(queue,Math.max(5,Math.min(250,1000*(next-ctx.currentTime-(this.loop?0.4:0)))));
        };
        if(span>0)queue();
      }
    }

    _masterChain(ctx,masterIn) {
      // Master AI Inserts
      let mHead = masterIn;
      if (!this.master.abBypass) {
        for (const ins of this.master.inserts) {
          if (ins.bypass || !ins.patch) continue;
          if (Array.isArray(ins.patch.eq)) {
            for (const b of ins.patch.eq) {
              const f = ctx.createBiquadFilter();
              f.type = b.type || 'peaking';
              f.frequency.value = b.freq;
              f.Q.value = b.q || 1.2;
              f.gain.value = b.gainDb || 0;
              mHead.connect(f);
              mHead = f;
            }
          }
        }
      }

      if (!this.master.abBypass) {
        let rescue=false, width = this.master.stereoWidth ?? 1, bass = this.master.monoBelowHz || 0, hp = 0, insGainDb = 0;
        for (const ins of this.master.inserts) {
          if (ins.bypass || !ins.patch) continue;
          rescue ||= !!ins.patch.invertLowR;
          width *= ins.patch.stereoWidth ?? 1;
          bass = Math.max(bass, ins.patch.monoBelowHz || 0);
          hp = Math.max(hp, ins.patch.hpfHz || (ins.patch.dcRemove ? 20 : 0));
          if (typeof ins.patch.trimDb === 'number') insGainDb += ins.patch.trimDb;
          if (typeof ins.patch.gainDb === 'number') insGainDb += ins.patch.gainDb;
        }
        if (Math.abs(insGainDb) > 0.01) {
          const mg = ctx.createGain();
          mg.gain.value = dbToLin(Math.max(-18, Math.min(12, insGainDb)));
          mHead = mHead.connect(mg);
        }
        if (hp) mHead = highpass(ctx,mHead,hp);
        mHead = stereoMatrix(ctx,mHead,width,bass,false,rescue);
      }
      const masterFader = ctx.createGain();
      const abTrim = (!this.master.abBypass && this.master.lufsMatchEnabled) ? dbToLin(this.master.abTrimDb) : 1.0;
      const dimLin = (!this.printing && this.master.dim) ? dbToLin(-12) : 1.0;
      masterFader.gain.value = dbToLin(this.master.faderDb) * abTrim * dimLin;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = this.master.limiterOn === false ? 0 : this.master.ceilingDbtp - this._peakControl();
      limiter.knee.value = 1;
      limiter.ratio.value = this.master.limiterOn === false ? 1 : 20;
      limiter.attack.value = this._peakControl() ? 0 : 0.002;
      limiter.release.value = 0.08;

      // Monitor / Codec Simulation Filter
      const monFilter = ctx.createBiquadFilter();
      this.applyMonitorModeToFilter(monFilter, this.master.monitorMode);

      mHead.connect(masterFader).connect(limiter).connect(monFilter);
      return {masterFader,limiter,monFilter};
    }

    applyMonitorModeToFilter(filter, mode) {
      filter.gain.value = 0;
      filter.Q.value = 0.707;
      if (mode === 'band_low') { filter.type = 'lowpass'; filter.frequency.value = 200; }
      else if (mode === 'band_mid') { filter.type = 'bandpass'; filter.frequency.value = 1000; filter.Q.value = 0.7; }
      else if (mode === 'band_high') { filter.type = 'highpass'; filter.frequency.value = 3000; }
      else if (mode === 'sim_phone') { filter.type = 'bandpass'; filter.frequency.value = 1400; filter.Q.value = 0.9; }
      else if (mode === 'sim_aac128') { filter.type = 'lowpass'; filter.frequency.value = 15200; filter.Q.value = 1.4; }
      else if (mode === 'sim_ogg160') { filter.type = 'lowpass'; filter.frequency.value = 16500; filter.Q.value = 1.1; }
      else { filter.type = 'peaking'; filter.frequency.value = 1000; filter.gain.value = 0; }
    }

    startMetronomeLoop() {
      if (this.metroTimer) clearInterval(this.metroTimer);
      this.metroTimer = setInterval(() => {
        if (!this.playing || !this.metronome || !this.ctx) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const beatIdx = Math.floor((this.getCurrentTime() / (60 / this.bpm)) % 4);
        osc.frequency.value = beatIdx === 0 ? 1200 : 880;
        g.gain.setValueAtTime(0.14, this.ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.045);
        osc.connect(g).connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.05);
      }, Math.round((60 / this.bpm) * 1000));
    }

    syncLiveParams() {
      if (!this.activeNodes || !this.ctx) return;
      const now = this.ctx.currentTime;
      const anySolo = this.tracks.some((t) => t.solo);
      for (const t of this.tracks) {
        const h = this.activeNodes.trackHandles.get(t.id);
        if (!h) continue;
        const grpCfg = this.groupBuses && this.groupBuses[t.bus];
        const busMuted = t.bus === 'MixBus 1' ? !!this.mixBus.mute : (grpCfg ? (!!grpCfg.mute || (grpCfg.out === 'MixBus 1' && !!this.mixBus.mute)) : false);
        h.sendGate.gain.setTargetAtTime(busMuted ? 0 : 1, now, 0.015);
        const effTrimDb = (t.frozen && t.frozenBuffers && t.frozenIncludesTrim && !this.master.abBypass) ? (t.trimDb - (t.frozenTrimDb || 0)) : t.trimDb;
        h.trimNode.gain.setTargetAtTime(dbToLin(effTrimDb), now, 0.015);
        if (!this.hasTrackAutomation(t, 'pan') || this.master.abBypass) h.panNode.pan.setTargetAtTime(t.pan, now, 0.015);
        const muted = t.mute || (anySolo && !t.solo);
        if (h.muteGate) h.muteGate.gain.setTargetAtTime(muted ? 0 : 1, now, 0.015);
        if (!this.hasTrackAutomation(t, 'volume') || this.master.abBypass) h.faderNode.gain.setTargetAtTime(dbToLin(t.faderDb), now, 0.015);
        if (!this.hasTrackAutomation(t, 'auxReverb') || this.master.abBypass) h.sRev.gain.setTargetAtTime(t.auxReverb || 0, now, 0.02);
        if (!this.hasTrackAutomation(t, 'auxDelay') || this.master.abBypass) h.sDly.gain.setTargetAtTime(t.auxDelay || 0, now, 0.02);
      }
      if (this.activeNodes.groupBusNodes) {
        for (const [gid, gn] of this.activeNodes.groupBusNodes.entries()) {
          const gb = this.groupBuses && this.groupBuses[gid];
          if (!gb) continue;
          gn.gain.gain.setTargetAtTime(gb.mute ? 0 : dbToLin(gb.faderDb || 0), now, 0.015);
          if (gn.comp) {
            gn.comp.threshold.setTargetAtTime(gb.thresholdDb ?? -12.0, now, 0.015);
            gn.comp.ratio.setTargetAtTime(gb.ratio ?? 2.5, now, 0.015);
          }
        }
      }
      if (this.activeNodes.mixBusComp) {
        this.activeNodes.mixBusComp.threshold.setTargetAtTime(this.mixBus.thresholdDb ?? -10.0, now, 0.015);
        this.activeNodes.mixBusComp.ratio.setTargetAtTime(this.mixBus.ratio ?? 2.0, now, 0.015);
      }
      this.activeNodes.mixBusGain.gain.setTargetAtTime(this.mixBus.mute ? 0 : dbToLin(this.mixBus.faderDb), now, 0.015);
      if (this.activeNodes.masterIn) this.activeNodes.masterIn.gain.setTargetAtTime(dbToLin(this.master.trimDb), now, 0.015);
      if (this.activeNodes.revRet) this.activeNodes.revRet.gain.setTargetAtTime(this.aux.mute ? 0 : dbToLin(this.aux.reverbDb), now, 0.02);
      if (this.activeNodes.dlyRet) this.activeNodes.dlyRet.gain.setTargetAtTime(this.aux.mute ? 0 : dbToLin(this.aux.delayDb), now, 0.02);
      const abTrim = (!this.master.abBypass && this.master.lufsMatchEnabled) ? dbToLin(this.master.abTrimDb) : 1.0;
      const dimLin = this.master.dim ? dbToLin(-12) : 1.0;
      this.activeNodes.masterFader.gain.setTargetAtTime(dbToLin(this.master.faderDb) * abTrim * dimLin, now, 0.015);
      if (this.activeNodes.limiter) {
        this.activeNodes.limiter.threshold.setTargetAtTime(this.master.limiterOn === false ? 0 : this.master.ceilingDbtp - this._peakControl(), now, 0.015);
        this.activeNodes.limiter.attack.setTargetAtTime(this._peakControl() ? 0 : 0.002, now, 0.015);
        this.activeNodes.limiter.ratio.setTargetAtTime(this.master.limiterOn === false ? 1 : 20, now, 0.015);
      }
      this.applyMonitorModeToFilter(this.activeNodes.monFilter, this.master.monitorMode);
    }

    restartPlayback() {
      if (!this.playing) return;
      this.playOffsetSec = this.getCurrentTime();
      this.play();
    }

    pause() {
      if (!this.playing) return;
      this.playOffsetSec = this.getCurrentTime();
      this.stopNodesOnly();
      this.playing = false;
    }

    stop() {
      this.stopNodesOnly();
      this.playing = false;
      this.playOffsetSec = 0;
    }

    stopNodesOnly(letRing=false) {
      if(!letRing){
        this.retiringMonitor?.disconnect();
        this.retiringMonitor=null;
        this.activeNodes?.monFilter.disconnect();
      }
      this.pendingPlay=null;
      clearTimeout(this.cycleTimer);
      if (this.metroTimer) { clearInterval(this.metroTimer); this.metroTimer = null; }
      if (this.activeNodes) {
        for (const s of this.activeNodes.sources) {
          try { s.stop(); s.disconnect(); } catch (_) {}
        }
        this.activeNodes = null;
      }
    }

    // Real-time 60fps VU & Master Meter Readout (Zero DOM allocation)
    sampleMeters() {
      if (this.playing && this.activeNodes) {
        for (const t of this.tracks) {
          const h = this.activeNodes.trackHandles.get(t.id);
          if (!h) continue;
          h.analyser.getFloatTimeDomainData(h.timeBuf);
          let sq = 0, pk = 0;
          for (let i = 0; i < h.timeBuf.length; i++) {
            const v = h.timeBuf[i];
            sq += v * v;
            const a = Math.abs(v);
            if (a > pk) pk = a;
          }
          const rms = Math.sqrt(sq / h.timeBuf.length);
          t.vuLevel = t.vuLevel * 0.78 + Math.min(1, rms * 3.2) * 0.22;
          t.vuPeak = Math.max(t.vuPeak * 0.94, Math.min(1, pk));
          if (h.scEnv) {
            const idx = Math.min(h.scEnv.grDbCurve.length - 1, Math.max(0, Math.floor(this.getCurrentTime() / h.scEnv.hopSec)));
            t.scGrDb = Number((-h.scEnv.grDbCurve[idx]).toFixed(1));
          } else {
            t.scGrDb = 0;
          }
        }
        this.liveMixBusGrDb = this.activeNodes.mixBusComp ? Math.min(0, this.activeNodes.mixBusComp.reduction || 0) : 0;
        // Real-time Master Momentary LUFS & Phase Correlation during live playback
        if (this.masterAnalyserL && this.masterAnalyserR) {
          this.masterAnalyserL.getFloatTimeDomainData(this.liveTimeBufL);
          this.masterAnalyserR.getFloatTimeDomainData(this.liveTimeBufR);
          let sqL = 0, sqR = 0, cross = 0, pkL = 0, pkR = 0;
          const len = this.liveTimeBufL.length;
          for (let i = 0; i < len; i++) {
            const l = this.liveTimeBufL[i], r = this.liveTimeBufR[i];
            sqL += l * l; sqR += r * r; cross += l * r;
            const al = Math.abs(l), ar = Math.abs(r);
            if (al > pkL) pkL = al;
            if (ar > pkR) pkR = ar;
          }
          const rmsL = Math.sqrt(sqL / Math.max(1, len));
          const rmsR = Math.sqrt(sqR / Math.max(1, len));
          this.liveMasterVuL = this.liveMasterVuL * 0.72 + Math.min(1, rmsL * 3.0) * 0.28;
          this.liveMasterVuR = this.liveMasterVuR * 0.72 + Math.min(1, rmsR * 3.0) * 0.28;
          this.liveMasterPeakDb = Math.max(this.liveMasterPeakDb - 0.6, linToDb(Math.max(pkL, pkR)));
          this.liveLimiterGrDb = this.activeNodes.limiter ? Math.min(0, this.activeNodes.limiter.reduction || 0) : 0;
          const meanP = (sqL + sqR) / Math.max(1, len);
          const mLufs = -0.691 + 10 * Math.log10(Math.max(1e-10, meanP));
          this.liveMomentaryLufs = this.liveMomentaryLufs * 0.8 + Math.max(-60, mLufs) * 0.2;
          const corr = cross / Math.max(1e-9, Math.sqrt(sqL * sqR));
          this.livePhaseCorr = this.livePhaseCorr * 0.82 + corr * 0.18;
        }
      } else {
        for (const t of this.tracks) {
          t.vuLevel *= 0.85;
          t.vuPeak *= 0.88;
          t.scGrDb = 0;
        }
        this.liveMasterVuL *= 0.82;
        this.liveMasterVuR *= 0.82;
        this.liveMasterPeakDb = Math.max(-60, this.liveMasterPeakDb - 1.5);
        this.liveLimiterGrDb *= 0.8;
        this.liveMixBusGrDb *= 0.8;
      }
    }

    // The final file follows the playback graph. The synchronous preview
    // renderer is for analysis only. Monitor simulation and audition trim stay local.
    bounceTailFrames(){
      if(this.aux.mute)return 0;
      const sr=this.sampleRate;
      let span=0;
      // Use the full session for every stem, even a dry one, to keep lengths equal.
      // A zero send knob can still feed the return through automation.
      const hasSend = name => this.tracks.some(t => t[name] > 0 ||
        (this.hasTrackAutomation(t,name) && t.automation[name].some(point => point.value > 0)));
      if(hasSend('auxReverb') && this.aux.reverbDb>-59.9){
        const preset=root.MS_STUDIO_IR?.getPreset(this.aux.irId);
        span=this._customIrPCM ? this._customIrPCM.L.length/sr :
          (preset?.seconds || 1.8)+Math.max(0,this.aux.preDelayMs??14)/1000;
      }
      if(hasSend('auxDelay') && this.aux.delayDb>-59.9){
        // At 0.32 feedback the tenth repeat is about 89 dB below the first.
        span=Math.max(span,10*Math.min(2,30/Math.max(1,this.bpm)));
      }
      return span>0?Math.ceil((span+0.05)*sr):0;
    }

    async printMix(onlyTrackId,onlyBus,tailFrames=0,peakTrial=null,trialBus=null) {
      const sr=this.sampleRate;
      if(!Number.isSafeInteger(tailFrames)||tailFrames<0||tailFrames>21*sr)throw Error('잔향 길이를 확인해 주세요.');
      const n=Math.max(1,Math.round(this.duration*sr))+tailFrames;
      if (!this.tracks.length || n>0x7ffffff0) throw Error('출력 범위를 확인해 주세요.');
      const print=new MSAudioEngine({empty:true});
      const params=this.serializeParams(),media=this.mediaState();
      print.restoreParams(params,media);
      // Evaluate a candidate only on the offline graph, never in playback or undo history.
      if (peakTrial) print.master.inserts.push({domainId:'v2_p3_headroom', patch:peakTrial, bypass:false});
      print.sampleRate=sr;
      // A stem still needs the full session as its sidechain key.
      if (onlyTrackId || onlyBus) print.roleSources = print.tracks;
      print.tracks=print.tracks.filter(t=>(!onlyTrackId || t.id===onlyTrackId)&&(!onlyBus || t.bus===onlyBus || (onlyBus==='MixBus 1' && print.groupBuses?.[t.bus]?.out==='MixBus 1')));
      if (!print.tracks.length) throw Error('출력할 트랙이 없어요.');
      if (onlyTrackId) {
        print.tracks[0].mute=false; print.mixBus.mute=false;
        const gb=print.groupBuses?.[print.tracks[0].bus];
        if(gb) gb.mute=false;
      }
      Object.assign(print.master,{monitorMode:'full',abBypass:false,lufsMatchEnabled:false,dim:false});
      const offsets=prepareTiming(sr);
      print._customIrPCM = this._customIrPCM;
      const originals = new Map(this.tracks.map(t => [t.id, t]));
      for (const t of print.tracks) {
        const src = originals.get(t.id);
        if (src) {
          t._audioBuf = src._audioBuf;
          t._audioBufSrc = src._audioBufSrc;
          t._audioBufRight = src._audioBufRight;
        }
      }
      const latency=timingPlan(print,await offsets).total;
      // 152ms quantum-aligned warm-up eliminates WebKit DynamicsCompressorNode t=0 startup attenuation on Beat 1
      const warmup=(n+latency+compressorWarmup(sr) <= 0x7ffffff0) ? compressorWarmup(sr) : 0;
      const totalOffset=latency+warmup;
      // The two consecutive safety prints differ only in master inserts. Reuse
      // the stereo input including warm-up, never the final mix or an earlier run.
      const split=trialBus && !onlyTrackId && !onlyBus && n+totalOffset<=16*1024*1024;
      const cached=split && trialBus.take;
      const canReuse=cached && peakTrial && cached.params===params && cached.ir===this._customIrPCM &&
        cached.audio.length===n+totalOffset && cached.audio.sampleRate===sr &&
        media.every((m,i)=>Object.keys(m).every(k=>cached.media[i]?.[k]===m[k]));
      if(trialBus) delete trialBus.take;
      const capture=split && !peakTrial;
      print.printing=true;
      let audio;
      if(canReuse) {
        audio=cached.audio;
      } else {
        const ctx=new OfflineAudioContext(2,n+totalOffset,sr);
        print.ctx=ctx; print.ensureContext=()=>ctx; print.printWarmupFrames=warmup; print.loop=false;
        print.captureBus=capture;
        print.play();
        audio=await ctx.startRendering();
        if(capture) trialBus.take={audio,params,media,ir:this._customIrPCM};
      }
      if(capture || canReuse) {
        const ctx=new OfflineAudioContext(2,n+totalOffset,sr);
        const source=ctx.createBufferSource();
        source.buffer=audio;
        print._masterChain(ctx,source).monFilter.connect(ctx.destination);
        source.start(0);
        audio=await ctx.startRendering();
      }
      return {L:audio.getChannelData(0).subarray(totalOffset),R:audio.getChannelData(1).subarray(totalOffset),sr};
    }

    async loadCustomIrFile(file) {
      const ctx = this.ensureContext();
      const ab = await file.arrayBuffer();
      const dec = await ctx.decodeAudioData(ab.slice(0));
      const maxLen = Math.min(dec.length, Math.floor(ctx.sampleRate * 8));
      const L = dec.getChannelData(0).slice(0, maxLen);
      const R = (dec.numberOfChannels > 1 ? dec.getChannelData(1) : dec.getChannelData(0)).slice(0, maxLen);
      let sumSq = 0;
      for (let i = 0; i < maxLen; i++) sumSq += L[i] * L[i] + R[i] * R[i];
      const energy = Math.sqrt(sumSq / Math.max(1, ctx.sampleRate * 2));
      const norm = energy > 1e-6 ? Math.min(4.0, 0.14 / energy) : 1.0;
      for (let i = 0; i < maxLen; i++) { L[i] *= norm; R[i] *= norm; }
      this._customIrPCM = { L, R, sr: ctx.sampleRate };
      this.aux.irId = 'custom';
      this.aux.customIrName = file.name.replace(/\.[^.]+$/, '').slice(0, 18);
      this._reverbIr = null;
      this._reverbIrKey = '';
      if (this.playing) this.restartPlayback();
      this.pushHistory('Custom Studio IR: ' + this.aux.customIrName);
      return this.aux.customIrName;
    }

    setStudioIr(irId) {
      const p = root.MS_STUDIO_IR ? root.MS_STUDIO_IR.getPreset(irId) : null;
      this._customIrPCM = null;
      this.aux.irId = p ? p.id : irId;
      this.aux.preDelayMs = p ? p.preDelayMs : 14;
      this.aux.customIrName = null;
      this._reverbIr = null;
      this._reverbIrKey = '';
      if (root.MS_STUDIO_IR && typeof root.MS_STUDIO_IR.loadStudioIrPCM === 'function' && typeof window !== 'undefined' && window.KRONIX_DESKTOP) {
        const targetId = this.aux.irId;
        root.MS_STUDIO_IR.loadStudioIrPCM(targetId, this.ensureContext()).then((loaded) => {
          if (loaded && this.aux.irId === targetId) {
            this._reverbIr = null;
            this._reverbIrKey = '';
            if (this.playing) this.restartPlayback();
          }
        }).catch(() => {});
      }
      if (this.playing) this.restartPlayback();
      this.pushHistory('Studio IR: ' + (p ? p.name_ko : irId));
    }

    async exportWavWithMetrics(onlyTrackId, onlyBus, bits = 24, tailFrames = 0, opts = {}) {
      const o = opts || {};
      const isMp3 = bits === 'mp3' || o.format === 'mp3';
      const kbps = isMp3 ? (Number(o.kbps) || 320) : 0;
      const CORE = root.MS_METRICS_CORE;
      const ceiling = Number.isFinite(o.ceilingDbtp) ? o.ceilingDbtp : this.master.ceilingDbtp;
      const printed = await this.printMix(onlyTrackId, onlyBus, tailFrames);
      const sr = printed.sr;
      let outL = printed.L, outR = printed.R;
      let appliedGainDb = 0;
      let limiterGrDb = 0;
      const targetLufs = (o.targetLufs != null && Number.isFinite(Number(o.targetLufs))) ? Number(o.targetLufs) : null;

      if (targetLufs !== null && CORE && typeof CORE.analyzeStereoBuffer === 'function') {
        const pre = CORE.analyzeStereoBuffer(outL, outR, sr);
        if (pre.integrated_lufs > -60) {
          appliedGainDb = Number(Math.max(-18, Math.min(18, targetLufs - pre.integrated_lufs)).toFixed(2));
          const linG = dbToLin(appliedGainDb);
          // printMix returns a private render, independent of the session PCM.
          for (let i = 0; i < printed.L.length; i++) {
            outL[i] = printed.L[i] * linG;
            outR[i] = printed.R[i] * linG;
          }
          const ceilLin = dbToLin(ceiling - 0.03);
          const pkAfter = Math.max(CORE.measureTruePeakLinear(outL), CORE.measureTruePeakLinear(outR));
          if (pkAfter > ceilLin) {
            const lim = applyTransparentCeilingLimiter(outL, outR, sr, ceilLin);
            limiterGrDb = lim.peakGrDb;
          }
        }
      }

      const pkFinal = CORE ? Math.max(CORE.measureTruePeakLinear(outL), CORE.measureTruePeakLinear(outR)) : 1;
      const safetyScale = Math.min(1, dbToLin(ceiling - 0.02) / Math.max(pkFinal, 1e-10));
      const dither = !isMp3 && bits === 16 ? (o.dither !== false) : false;
      const blob = isMp3
        ? await encodeMp3(outL, outR, sr, safetyScale, kbps)
        : encodeWav(outL, outR, sr, bits, safetyScale, { dither });

      let finalLufs = -70, finalTpDbtp = -99, clipCount = 0;
      if (CORE) {
        if (safetyScale < 1) {
          for (let i=0; i<outL.length; i++) {
            outL[i] *= safetyScale;
            outR[i] *= safetyScale;
          }
        }
        const m = CORE.analyzeStereoBuffer(outL, outR, sr, pkFinal*safetyScale);
        finalLufs = m.integrated_lufs;
        finalTpDbtp = m.true_peak_dbtp;
        clipCount = m.clipping_count;
      }
      const metrics = {
        format: isMp3 ? 'mp3' : 'wav',
        kbps,
        bits: isMp3 ? 16 : bits,
        dither,
        sampleRate: sr,
        durationSec: Number((outL.length / sr).toFixed(3)),
        bytes: blob.size,
        targetLufs,
        appliedGainDb: Number((appliedGainDb + linToDb(safetyScale)).toFixed(2)),
        limiterGrDb,
        integratedLufs: finalLufs,
        truePeakDbtp: finalTpDbtp,
        clipCount,
        ceilingDbtp: ceiling,
      };
      this.lastBounceMetrics = metrics;
      return { blob, metrics };
    }

    async exportAudioWithMetrics(onlyTrackId, onlyBus, bits = 24, tailFrames = 0, opts = {}) {
      return this.exportWavWithMetrics(onlyTrackId, onlyBus, bits, tailFrames, opts);
    }

    async exportWavBlob(onlyTrackId, onlyBus, bits = 24, tailFrames = 0, opts = {}) {
      const res = await this.exportWavWithMetrics(onlyTrackId, onlyBus, bits, tailFrames, opts);
      return res.blob;
    }

    // PHASE 03-A: Exact Full-Song Output Safety Inspection over the ACTUAL printMix() graph.
    // Strictly read-only (zero audio/parameter mutation). Pinpoints every short overload event
    // and attributes active contributing tracks at each overload timestamp.
    async inspectFullSongOutput(opts) {
      const o = opts || {};
      const CORE = root.MS_METRICS_CORE;
      if (!CORE || typeof CORE.scanFullOutputSafety !== 'function') {
        throw new Error('Metrics core safety scanner unavailable');
      }
      if (!this.tracks.length) {
        return {
          scope: '전곡 출력 안전 정밀 검사 (printMix 100%)',
          verdict: 'SAFE',
          durationSec: 0,
          totalTracks: 0,
          activeTracks: 0,
          analyzedTracks: 0,
          trackAudits: [],
          overloadEvents: [],
          summaryKo: '트랙이 없습니다.',
          reasonsKo: [],
        };
      }
      const tailFrames = o.includeTail ? this.bounceTailFrames() : (o.tailFrames || 0);
      const env = this.scanTimelineEnvelope({ onlyTrackId: o.onlyTrackId, onlyBus: o.onlyBus });
      // Use real printMix() (OfflineAudioContext, PDC-aligned) when available, else synchronous full render
      const printed = (typeof OfflineAudioContext !== 'undefined')
        ? await this.printMix(o.onlyTrackId, o.onlyBus, tailFrames, o.peakTrial, o.trialBus)
        : this.renderMixBuffers({ startSec: 0, maxSec: this.duration, onlyTrackId: o.onlyTrackId, onlyBus: o.onlyBus, bypassAi: false });
      const safety = CORE.scanFullOutputSafety(printed.L, printed.R, printed.sr, {
        ceilingDbtp: this.master.ceilingDbtp,
      });

      const trackAudits = [];
      for (const st of env.trackStats.values()) {
        trackAudits.push({
          id: st.id,
          name: st.name,
          role: st.role,
          fullPeakLin: st.fullPeakLin,
          fullPeakDbfs: st.fullPeakDbfs,
          fullPeakSec: st.fullPeakSec,
          fullRmsDbfs: st.fullRmsDbfs,
          clipSamples: st.clipSamples,
          activeDurationSec: st.activeDurationSec,
          isSilent: st.isSilent,
        });
      }

      // Attribute top contributing tracks at each overload event timestamp
      const eventsWithContributors = safety.overloadEvents.map((ev) => {
        const bi = Math.min(env.blockCount - 1, Math.max(0, Math.floor(ev.peakSec / env.blockSec)));
        const contribs = [];
        for (const st of env.trackStats.values()) {
          const p = st.blockPeaks ? st.blockPeaks[bi] : 0;
          if (p > 0.01) {
            contribs.push({ id: st.id, name: st.name, role: st.role, peakDbfs: Number((20 * Math.log10(Math.max(1e-12, p))).toFixed(1)), peakLin: Number(p.toFixed(4)) });
          }
        }
        contribs.sort((a, b) => b.peakLin - a.peakLin);
        return Object.assign({}, ev, { contributors: contribs.slice(0, 4) });
      });

      return Object.assign({}, safety, {
        scope: '전곡 출력 안전 정밀 검사 (printMix 100%)',
        enginePath: typeof OfflineAudioContext !== 'undefined' ? 'printMix' : 'renderMixBuffers',
        tailSec: Number((tailFrames / printed.sr).toFixed(3)),
        totalTracks: this.tracks.length,
        activeTracks: env.activeTrackCount,
        analyzedTracks: trackAudits.length,
        trackAudits,
        overloadEvents: eventsWithContributors,
        auditedAt: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
      });
    }
  }

  function highpass(ctx,input,freq) {
    const f=ctx.createBiquadFilter();
    f.type='highpass'; f.frequency.value=freq; f.Q.value=-3.0103;
    return input.connect(f);
  }

  function stereoMatrix(ctx,input,width,bass,sideOnly=false,rescue=false) {
    if (!sideOnly && width===1 && !bass) return input;
    const stereo=ctx.createGain(), split=ctx.createChannelSplitter(2), join=ctx.createChannelMerger(2);
    stereo.channelCountMode='explicit'; stereo.channelCount=2;
    input.connect(stereo).connect(split);
    const mid=ctx.createGain(), side=ctx.createGain();
    for (let ch=0;ch<2;ch++) {
      const g=ctx.createGain(); g.gain.value=ch ? -0.5 : 0.5;
      split.connect(g,ch); g.connect(side);
      if (!sideOnly) split.connect(mid,ch);
    }
    mid.gain.value=0.5;
    let high=bass ? highpass(ctx,side,bass) : side;
    if (bass && rescue) {
      const low=ctx.createBiquadFilter(); low.type='lowpass'; low.frequency.value=bass; low.Q.value=-3.0103;
      const double=ctx.createGain();double.gain.value=2;
      side.connect(low).connect(double).connect(mid);
      high=highpass(ctx,high,bass);
    }
    for (let ch=0;ch<2;ch++) {
      const g=ctx.createGain(); g.gain.value=ch ? -width : width;
      high.connect(g); g.connect(join,0,ch);
      if (!sideOnly) mid.connect(join,0,ch);
    }
    return join;
  }

  function compressorWarmup(sr) {
    return Math.ceil(0.15 * sr / 128) * 128;
  }

  // Piecewise envelopes keep long flat regions at constant cost.
  function scheduleGain(engine,c,xf,param,when,start,dur) {
    const fades=xf.filter(x=>x.inClipId===c.id || x.outClipId===c.id);
    const knots=[start,start+dur,c.fadeIn,c.duration-c.fadeOut];
    for(const point of c.gainPoints||[]) knots.push(point.t);
    for(const f of fades) knots.push(f.start-c.start,f.end-c.start);
    const points=[...new Set(knots.filter(t=>t>=start&&t<=start+dur))].sort((a,b)=>a-b);
    const curve=x=>c.fadeCurve==='lin'?x:Math.sin(Math.PI*x/2);
    function at(t) {
      let v=(c.invertPhase?-1:1)*dbToLin(engine.evalClipGainDb(c,t));
      if(t<c.fadeIn)v*=curve(t/c.fadeIn);
      if(t>c.duration-c.fadeOut)v*=curve(Math.max(0,c.duration-t)/c.fadeOut);
      for(const f of fades){
        const u=(t+c.start-f.start)/f.dur;
        if(u>=-1e-9&&u<=1+1e-9)v*=f.inClipId===c.id?Math.sin(u*Math.PI/2):Math.cos(u*Math.PI/2);
      }
      return v;
    }
    param.setValueAtTime(at(start),when);
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],v=at(b);
      const steps=(at(a)===v && at((a+b)/2)===v)?1:Math.min(96,Math.ceil((b-a)*engine.sampleRate));
      for(let k=1;k<=steps;k++){
        const t=a+(b-a)*k/steps;
        param.linearRampToValueAtTime(at(t),when+t-start);
      }
    }
  }

  function scheduleTrackAutomation(engine, t, paramName, audioParam, tZero, from, span, toAudioValue) {
    const pts = t.automation[paramName];
    if (!Array.isArray(pts) || !pts.length) return;
    const endSec = from + span;
    const knots = [from, endSec];
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].time > from && pts[i].time < endSec) knots.push(pts[i].time);
    }
    const uniq = [...new Set(knots)].sort((a, b) => a - b);
    const valAt = (sec) => toAudioValue(engine.evalTrackAutomation(t, paramName, sec));
    audioParam.setValueAtTime(valAt(uniq[0]), tZero);
    for (let i = 1; i < uniq.length; i++) {
      const a = uniq[i - 1], b = uniq[i];
      const va = valAt(a), vb = valAt(b);
      const isNonLinear = paramName === 'volume' && Math.abs(va - vb) > 1e-4;
      const steps = isNonLinear ? Math.min(48, Math.max(4, Math.ceil((b - a) * 24))) : 1;
      for (let k = 1; k <= steps; k++) {
        const s = a + (b - a) * k / steps;
        audioParam.linearRampToValueAtTime(valAt(s), tZero + (s - from));
      }
    }
  }

  // Measure the browser's DSP implementation once per sample rate, never in a
  // sample callback. Probe the combined path too: rounding can differ by a frame.
  const measured=new Map(), measuring=new Map();
  const usesSat=(t,master)=>!!t.satOn && t.sat>0.01 && !(t.frozen && t.frozenBuffers && t.frozenIncludesSat && !master?.abBypass);
  const usesComp=(t,master)=>!!t.comp?.on && !master.abBypass && !(t.frozen && t.frozenBuffers);
  const usesMixBusComp=(engine)=>!!engine.mixBus?.compOn && !engine.master?.abBypass;
  const usesMixBusSat=(engine)=>!!engine.mixBus?.satOn && (engine.mixBus?.sat || 0) > 0.01 && !engine.master?.abBypass;
  const usesGroupBusComp=(engine,gid)=>!!engine.groupBuses?.[gid]?.compOn && !engine.master?.abBypass;
  const usesGroupBusSat=(engine,gid)=>!!engine.groupBuses?.[gid]?.satOn && (engine.groupBuses?.[gid]?.sat || 0) > 0.01 && !engine.master?.abBypass;
  function prepareTiming(sr) {
    if(measured.has(sr))return Promise.resolve(measured.get(sr));
    if(measuring.has(sr))return measuring.get(sr);
    const promise=(async()=>{
      const ctx=new OfflineAudioContext(4,4096,sr);
      const merge=ctx.createChannelMerger(4);
      merge.connect(ctx.destination);
      const impulse=ctx.createBuffer(1,4096,sr);
      impulse.getChannelData(0)[512]=0.05;
      for(let i=0;i<4;i++){
        const src=ctx.createBufferSource();
        src.buffer=impulse;
        let node=src;
        if(i&1)node=node.connect(ctx.createDynamicsCompressor());
        if(i&2){
          const shaper=ctx.createWaveShaper();
          shaper.oversample='4x';
          shaper.curve=new Float32Array([-1,0,1]);
          node=node.connect(shaper);
        }
        node.connect(merge,0,i);
        src.start();
      }
      const audio=await ctx.startRendering();
      const offsets=[];
      for(let i=0;i<4;i++){
        const x=audio.getChannelData(i);
        let peak=0;
        for(let j=1;j<x.length;j++)if(Math.abs(x[j])>Math.abs(x[peak]))peak=j;
        if(peak<512 || !Number.isFinite(x[peak]) || Math.abs(x[peak])<1e-7)
          throw Error('오디오 처리 지연을 측정할 수 없어요.');
        offsets.push(peak-512);
      }
      measured.set(sr,Object.freeze(offsets));
      return measured.get(sr);
    })().finally(()=>measuring.delete(sr));
    measuring.set(sr,promise);
    return promise;
  }

  function timingPlan(engine,offsets) {
    const tracks=new Map();
    const trackBusFrames=new Map();
    const busPath=(usesMixBusComp(engine)?1:0)+(usesMixBusSat(engine)?2:0);
    const busFrames=offsets[busPath];
    let longest=0;
    for(const t of engine.tracks){
      const path=(usesComp(t,engine.master)?1:0)+(usesSat(t,engine.master)?2:0);
      let tBus=0;
      if(t.bus==='MixBus 1'){
        tBus=busFrames;
      } else if(engine.groupBuses && engine.groupBuses[t.bus]){
        const gPath=(usesGroupBusComp(engine,t.bus)?1:0)+(usesGroupBusSat(engine,t.bus)?2:0);
        const down=engine.groupBuses[t.bus].out==='MixBus 1'?busFrames:0;
        tBus=offsets[gPath]+down;
      }
      const frames=offsets[path]+tBus;
      tracks.set(t.id,frames);
      trackBusFrames.set(t.id,tBus);
      longest=Math.max(longest,frames);
    }
    // Master limiter is common to all paths. Musical delays and IR pre-delay
    // deliberately stay in the mix. No EQ group delay or gain is changed.
    return {tracks,trackBusFrames,longest,bus:busFrames,master:offsets[1],total:longest+offsets[1]};
  }

  if(typeof OfflineAudioContext==='function')prepareTiming(48000).catch(()=>{});

  function encodeWav(L,R,sr,bits,gain,opts) {
    if (![16,24,32].includes(bits)) throw Error('WAV 비트 설정을 확인해 주세요.');
    const o = opts || {};
    const useDither = bits === 16 && o.dither !== false;
    const stride=bits/4,size=L.length*stride;
    if(size>0xffffffff-58)throw Error('WAV 크기 한도를 초과했어요.');

    if (bits === 32) {
      // Standard 32-bit IEEE 754 Float WAV (Format=3 + fact chunk, 58-byte header)
      const header=new DataView(new ArrayBuffer(58));
      const tag=(pos,s)=>{for(let i=0;i<s.length;i++)header.setUint8(pos+i,s.charCodeAt(i));};
      tag(0,'RIFF');tag(8,'WAVEfmt ');tag(38,'fact');tag(50,'data');
      header.setUint32(4,size+50,true);
      header.setUint32(16,18,true); // fmt chunk size (WAVEFORMATEX w/ cbSize=0)
      header.setUint16(20,3,true);  // WAVE_FORMAT_IEEE_FLOAT
      header.setUint16(22,2,true);  // stereo
      header.setUint32(24,sr,true);
      header.setUint32(28,sr*stride,true);
      header.setUint16(32,stride,true);
      header.setUint16(34,32,true);
      header.setUint16(36,0,true);  // cbSize
      header.setUint32(42,4,true);  // fact chunk size
      header.setUint32(46,L.length,true); // dwSampleLength
      header.setUint32(54,size,true);
      const parts=[header];
      for(let pos=0;pos<L.length;pos+=65536) {
        const end=Math.min(L.length,pos+65536), f32=new Float32Array((end-pos)*2);
        let off=0;
        for(let i=pos;i<end;i++){
          const lx=L[i]*gain, rx=R[i]*gain;
          if(!Number.isFinite(lx)||!Number.isFinite(rx))throw Error('출력 신호를 확인해 주세요.');
          f32[off++]=lx; f32[off++]=rx;
        }
        parts.push(new Uint8Array(f32.buffer));
      }
      return new Blob(parts,{type:'audio/wav'});
    }

    const scale=2**(bits-1);
    const header=new DataView(new ArrayBuffer(44));
    const tag=(pos,s)=>{for(let i=0;i<s.length;i++)header.setUint8(pos+i,s.charCodeAt(i));};
    tag(0,'RIFF');tag(8,'WAVEfmt ');tag(36,'data');
    for(const [p,v] of [[4,size+36],[16,16],[24,sr],[28,sr*stride],[40,size]]) header.setUint32(p,v,true);
    for(const [p,v] of [[20,1],[22,2],[32,stride],[34,bits]]) header.setUint16(p,v,true);
    const parts=[header];
    // Deterministic xorshift32 TPDF dither for 16-bit PCM (eliminates low-level quantization distortion)
    let rng = 0x9e3779b9;
    const nextUni = () => {
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
      return ((rng >>> 0) / 4294967296);
    };
    for(let pos=0;pos<L.length;pos+=65536) {
      const end=Math.min(L.length,pos+65536), block=new Uint8Array((end-pos)*stride);
      let off=0;
      for(let i=pos;i<end;i++)for(let c=0;c<2;c++){
        const x=(c?R[i]:L[i])*gain;
        if(!Number.isFinite(x))throw Error('출력 신호를 확인해 주세요.');
        const tpdf = useDither ? (nextUni() - nextUni()) : 0;
        const q=Math.max(-scale,Math.min(scale-1,Math.round(x*scale + tpdf)));
        block[off++]=q;block[off++]=q>>8;
        if(bits===24)block[off++]=q>>16;
      }
      parts.push(block);
    }
    return new Blob(parts,{type:'audio/wav'});
  }

  let _mp3LoaderPromise = null;
  function loadMp3Encoder() {
    if (root.lamejs && typeof root.lamejs.Mp3Encoder === 'function') return Promise.resolve(root.lamejs);
    if (typeof document === 'undefined') return Promise.reject(new Error('MP3 인코더는 브라우저 환경에서 사용할 수 있어요.'));
    if (_mp3LoaderPromise) return _mp3LoaderPromise;
    const urls = ['../intro/codec/lame-1.2.1.min.js', './intro/codec/lame-1.2.1.min.js', '../master-room/intro/codec/lame-1.2.1.min.js'];
    _mp3LoaderPromise = (async () => {
      for (const src of urls) {
        try {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => (root.lamejs && typeof root.lamejs.Mp3Encoder === 'function' ? resolve() : reject(new Error('MP3 encoder missing')));
            s.onerror = () => { s.remove(); reject(new Error('Failed to load MP3 encoder')); };
            document.head.appendChild(s);
          });
          return root.lamejs;
        } catch (_) {}
      }
      _mp3LoaderPromise = null;
      throw new Error('MP3 인코더를 불러오지 못했어요. WAV로 저장해 주세요.');
    })();
    return _mp3LoaderPromise;
  }

  async function encodeMp3(L, R, sr, gain, kbps = 320) {
    const lame = await loadMp3Encoder();
    let encL = L, encR = R, encSr = sr;
    if (![32000, 44100, 48000].includes(encSr)) {
      if (typeof OfflineAudioContext !== 'function') {
        throw new Error('MP3는 32·44.1·48kHz 샘플레이트를 지원해요. WAV로 저장해 주세요.');
      }
      const targetSr = 48000;
      const targetLen = Math.max(1, Math.round(L.length * targetSr / encSr));
      const oac = new OfflineAudioContext(2, targetLen, targetSr);
      const buf = oac.createBuffer(2, L.length, encSr);
      buf.getChannelData(0).set(L);
      buf.getChannelData(1).set(R);
      const srcNode = oac.createBufferSource();
      srcNode.buffer = buf;
      srcNode.connect(oac.destination);
      srcNode.start(0);
      const rendered = await oac.startRendering();
      encL = rendered.getChannelData(0);
      encR = rendered.getChannelData(1);
      encSr = targetSr;
    }
    const br = [128, 192, 256, 320].includes(Number(kbps)) ? Number(kbps) : 320;
    const enc = new lame.Mp3Encoder(2, encSr, br);
    const len = encL.length;
    const i16L = new Int16Array(len);
    const i16R = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const lx = encL[i] * gain, rx = encR[i] * gain;
      if (!Number.isFinite(lx) || !Number.isFinite(rx)) throw new Error('출력 신호를 확인해 주세요.');
      i16L[i] = Math.max(-32768, Math.min(32767, Math.round(lx * 32767)));
      i16R[i] = Math.max(-32768, Math.min(32767, Math.round(rx * 32767)));
    }
    const parts = [];
    for (let i = 0; i < len; i += 1152) {
      const chunk = enc.encodeBuffer(i16L.subarray(i, i + 1152), i16R.subarray(i, i + 1152));
      if (chunk.length) parts.push(new Uint8Array(chunk));
      if (i > 0 && i % (1152 * 300) === 0) await new Promise((r) => setTimeout(r, 0));
    }
    const flushed = enc.flush();
    if (flushed.length) parts.push(new Uint8Array(flushed));
    let totalBytes = 0;
    for (const p of parts) totalBytes += p.length;
    if (!totalBytes) throw new Error('MP3 출력 데이터가 비어 있어요.');
    const stream = new Uint8Array(totalBytes);
    let pos = 0;
    for (const p of parts) { stream.set(p, pos); pos += p.length; }
    // Prepend Info header frame for accurate duration / gapless padding when valid CBR frames are present
    try {
      const kb = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320][stream[2] >> 4];
      const frameSize = Math.floor(144000 * kb / encSr);
      let scan = 0, frames = 0;
      while (scan < totalBytes && stream[scan] === 255 && (stream[scan + 1] & 254) === 250) {
        scan += frameSize + ((stream[scan + 2] >> 1) & 1);
        frames++;
      }
      const pad = frames * 1152 - len - 576;
      if (scan === totalBytes && frameSize > 40 && pad >= 0 && pad <= 4095) {
        const info = new Uint8Array(frameSize);
        info.set(stream.subarray(0, 4));
        info[2] &= 253;
        const off = 36, view = new DataView(info.buffer), te = new TextEncoder();
        info.set(te.encode('Info'), off);
        view.setUint32(off + 4, 3);
        view.setUint32(off + 8, frames);
        view.setUint32(off + 12, frameSize + totalBytes);
        info.set(te.encode('LAME3.98r'), off + 16);
        view.setUint32(off + 36, (576 << 12) | pad);
        return new Blob([info, stream], { type: 'audio/mpeg' });
      }
    } catch (_) {}
    return new Blob([stream], { type: 'audio/mpeg' });
  }

  root.MS_AUDIO = {
    prepareTiming,
    MSAudioEngine,
    faderPosToDb,
    dbToFaderPos,
    dbToLin,
    linToDb,
    AUTO_RANGES,
    GROUP_BUS_IDS,
    computeSidechainEnvelope, roleEnvelope, vocalPart, applyRoleEq,
    applyTransparentCeilingLimiter,
    processClipPitchTime, getClipProcessedPCM,
    wsolaStretchStereo,
    encodeWav,
    encodeMp3,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
