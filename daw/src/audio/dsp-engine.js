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
      this.mixBus = { faderDb: 0.0, mute: false, sat: 0.12, compOn: true };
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
      this.liveTimeBufL = new Float32Array(1024);
      this.liveTimeBufR = new Float32Array(1024);
      if (opts && opts.empty) this.initEmptyProject();
      else this.initDemoProject('studio');
    }

    initEmptyProject() {
      this.stop();
      this.tracks = [];
      this.lyrics = [];
      this.duration = 16.0;
      this.selectedTrackId = null;
      this.master.inserts = [];
      this.snapshots = [];
      this.master.abBypass = false;
      this.master.abTrimDb = 0;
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
        frozen: false,
        frozenBuffers: null,
        synthMeta: null,
        buffers: t.buffers, // [Float32Array L, Float32Array R]
        clips: [{ id: t.id + '_c1', start: 0, offset: 0, duration: 16.0, fadeIn: 0.005, fadeOut: 0.04, fadeCurve: 'exp', gainDb: 0, gainPoints: [], invertPhase: false, reversed: false }],
        vuLevel: 0,
        vuPeak: 0,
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
          frozen: false,
          frozenBuffers: null,
          synthMeta: null,
          buffers: [L, R],
          _audioBuf: decoded,
          _audioBufSrc: L,
          clips: [{ id: id + '_c1', start: 0, offset: 0, duration: decoded.duration, fadeIn: 0.005, fadeOut: 0.04, fadeCurve: 'exp', gainDb: 0, gainPoints: [], invertPhase: false, reversed: false }],
          vuLevel: 0,
          vuPeak: 0,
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
      if (/voc|vox|보컬|sing/.test(s)) return 'vocal';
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
        })),
      });
    }

    // History is copy-on-write. Edits replace channel arrays, snapshots share immutable PCM.
    mediaState() {
      return this.tracks.map(t => ({id:t.id, buffers:t.buffers, frozen:!!t.frozen,
        frozenBuffers:t.frozenBuffers || null}));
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
          return {...cache, ...m, vuLevel:0, vuPeak:0};
        });
      }
      this.mixBus = Object.assign({}, st.mixBus);
      this.aux = Object.assign({}, st.aux);
      this.master = Object.assign({}, st.master);
      const map = new Map(this.tracks.map((t) => [t.id, t]));
      for (const td of st.tracks) {
        const cur = map.get(td.id);
        if (cur) Object.assign(cur, td);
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
      this.pushHistory('Solo ' + t.name);
    }

    toggleTrackLink(trackId) {
      if (this.linkedTrackIds.has(trackId)) this.linkedTrackIds.delete(trackId);
      else this.linkedTrackIds.add(trackId);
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

    // Zero-Crossing Sample Finder (Prevents clicks on micro-splits within ±12 ms window)
    findZeroCrossing(trackId, targetSec) {
      const t = this.getTrack(trackId);
      if (!t || !t.buffers || !t.buffers[0]) return targetSec;
      const L = t.buffers[0];
      const sr = this.sampleRate;
      const center = Math.max(1, Math.min(L.length - 2, Math.round(targetSec * sr)));
      const maxWin = Math.min(Math.round(sr * 0.012), 600);
      for (let d = 0; d < maxWin; d++) {
        for (const dir of [1, -1]) {
          const i = center + d * dir;
          if (i > 1 && i < L.length - 1 && ((L[i - 1] <= 0 && L[i] >= 0) || (L[i - 1] >= 0 && L[i] <= 0))) {
            return i / sr;
          }
        }
      }
      return targetSec;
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
      const t = this.getTrack(trackId || this.selectedTrackId);
      if (!t) return false;
      const pos = useZeroCross ? this.findZeroCrossing(t.id, sec) : sec;
      for (let i = 0; i < t.clips.length; i++) {
        const c = t.clips[i];
        if (pos > c.start + 0.015 && pos < c.start + c.duration - 0.015) {
          const leftDur = pos - c.start;
          const rightDur = c.duration - leftDur;
          const pts = Array.isArray(c.gainPoints) ? c.gainPoints : [];
          const leftPts = pts.filter((p) => p.t <= leftDur).map((p) => Object.assign({}, p));
          const rightPts = pts.filter((p) => p.t >= leftDur).map((p) => ({ t: Number((p.t - leftDur).toFixed(4)), db: p.db }));
          const right = {
            id: c.id + '_s' + Date.now(),
            start: pos,
            offset: c.offset + leftDur,
            duration: rightDur,
            fadeIn: 0.005, // Auto 5ms de-click fade
            fadeOut: c.fadeOut,
            fadeCurve: c.fadeCurve || 'exp',
            gainDb: c.gainDb || 0,
            gainPoints: rightPts,
            invertPhase: !!c.invertPhase,
            reversed: !!c.reversed,
          };
          c.duration = leftDur;
          c.fadeOut = 0.005;
          c.gainPoints = leftPts;
          t.clips.splice(i + 1, 0, right);
          this.pushHistory('Micro Split (5ms' + (useZeroCross ? ' ZC' : '') + ') ' + t.name);
          if (this.playing) this.restartPlayback();
          return true;
        }
      }
      return false;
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

    // Track Freeze (Bake HPF + 8-Band EQ + AI Inserts into cached PCM; Fader/Pan/AUX stay live)
    toggleTrackFreeze(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return false;
      if (t.frozen) {
        t.frozen = false;
        t.frozenBuffers = null;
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
      this.pushHistory('Freeze Track ' + t.name);
      if (this.playing) this.restartPlayback();
      return true;
    }

    duplicateTrack(trackId) {
      const t = this.getTrack(trackId);
      if (!t) return null;
      const id = 'trk_dup_' + Date.now();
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
        frozen: false, frozenBuffers: null, synthMeta: t.synthMeta,
        buffers: [new Float32Array(t.buffers[0]), new Float32Array(t.buffers[1])],
        clips: JSON.parse(JSON.stringify(t.clips)).map((c, idx) => Object.assign(c, { id: id + '_c' + idx })),
        vuLevel: 0, vuPeak: 0,
      };
      this.tracks.push(copy);
      this.selectedTrackId = id;
      this.pushHistory('Duplicate Track ' + t.name);
      if (this.playing) this.restartPlayback();
      return copy;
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
          bus: 'MixBus 1', inserts: [], frozen: false, frozenBuffers: null, synthMeta,
          buffers,
          clips: [{ id: id + '_c1', start: 0, offset: 0, duration: dur, fadeIn: 0.005, fadeOut: 0.04, gainDb: 0 }],
          vuLevel: 0, vuPeak: 0,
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
        this.recomputeLufsAbTrim();
        this.syncLiveParams();
      }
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

      for (const t of this.tracks) {
        if (o.onlyTrackId && t.id !== o.onlyTrackId) continue;
        if (o.onlyBus && t.bus !== o.onlyBus) continue;
        if (this.mixBus.mute && t.bus === 'MixBus 1') continue;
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
          const len = Math.floor(c.duration * sr);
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
            const srcIdx = c.reversed ? (off0 + len - 1 - i) : (off0 + i);
            if (dst < 0 || dst >= n || srcIdx < 0 || srcIdx >= srcL.length) continue;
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
            tL[dst] += srcL[srcIdx] * env * pol;
            tR[dst] += srcR[srcIdx] * env * pol;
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
        const theta = Math.abs(t.pan) * Math.PI * 0.5;
        const gBase = dbToLin(t.trimDb) * dbToLin(t.faderDb) * (t.bus === 'MixBus 1' ? dbToLin(this.mixBus.faderDb) : 1);
        const cross = Math.sin(theta), direct = Math.cos(theta);
        for (let i = 0; i < n; i++) {
          mixL[i] += gBase * (t.pan < 0 ? procL[i] + cross*procR[i] : direct*procL[i]);
          mixR[i] += gBase * (t.pan > 0 ? procR[i] + cross*procL[i] : direct*procR[i]);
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
        for (const ins of this.master.inserts) {
          if (ins.bypass) continue;
          const p = ins.patch || {};
          if (Array.isArray(p.eq)) mergedEq.push(...p.eq);
          if (p.monoBelowHz && p.monoBelowHz > monoBelow) monoBelow = p.monoBelowHz;
          if (p.invertLowR) invertLowR = true;
          if (p.dcRemove) dcRemove = true;
          if (p.hpfHz && p.hpfHz > hpfHz) hpfHz = p.hpfHz;
          if (p.stereoWidth) width *= p.stereoWidth;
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

    // Full-song representative render: renders entire song when <= 9s, or 5 evenly distributed
    // windows across intro/verse/chorus/bridge/outro when > 9s (fixes silent-intro & front-3s bias!).
    renderRepresentativeBuffers(opts) {
      const o = opts || {};
      const dur = Math.max(0.1, this.duration || 0);
      if (dur <= 9.0) {
        const res = this.renderMixBuffers(Object.assign({}, o, { startSec: 0, maxSec: dur }));
        return { L: res.L, R: res.R, sr: res.sr, scope: '전곡 실측', bestStartSec: 0 };
      }
      const winDur = 1.8;
      const fracs = [0.06, 0.26, 0.48, 0.68, 0.86];
      const maxStart = Math.max(0, dur - winDur);
      const chunks = [];
      let totalLen = 0, bestEnergy = -1, bestStartSec = 0, sr = this.sampleRate;
      for (let wi = 0; wi < fracs.length; wi++) {
        const st = Number((fracs[wi] * maxStart).toFixed(3));
        const r = this.renderMixBuffers(Object.assign({}, o, { startSec: st, maxSec: winDur }));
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
      return { L: outL, R: outR, sr, scope: '전곡 5구간 대표 실측 (9.0s)', bestStartSec };
    }

    recomputeLufsAbTrim() {
      if (!root.MS_METRICS_CORE || !this.tracks.length) { this.master.abTrimDb = 0; return; }
      const raw = this.renderRepresentativeBuffers({ bypassAi: true });
      const proc = this.renderRepresentativeBuffers({ bypassAi: false });
      const mRaw = root.MS_METRICS_CORE.analyzeStereoBuffer(raw.L, raw.R, raw.sr);
      const mProc = root.MS_METRICS_CORE.analyzeStereoBuffer(proc.L, proc.R, proc.sr);
      const diff = mRaw.integrated_lufs - mProc.integrated_lufs;
      this.master.abTrimDb = Number(Math.max(-9, Math.min(9, isFinite(diff) ? diff : 0)).toFixed(2));
    }

    // -----------------------------------------------------------------------
    // Live Web Audio Playback Graph
    // -----------------------------------------------------------------------
    getCurrentTime() {
      if (!this.playing || !this.ctx) return this.playOffsetSec;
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
      const now = ctx.currentTime + (this.printing ? 0 : 0.03);
      if (this.playOffsetSec>=this.duration) this.playOffsetSec=0;
      const offset = this.playOffsetSec;
      const schedulers=[];

      // Master Chain
      const mixBusGain = ctx.createGain();
      mixBusGain.gain.value = this.mixBus.mute ? 0 : dbToLin(this.mixBus.faderDb);

      const masterIn = ctx.createGain();
      masterIn.gain.value = dbToLin(this.master.trimDb);

      // AUX Studio Convolution Reverb (6 Acoustic Spaces + Custom WAV IR, cached per IR key!)
      const revSend = ctx.createGain();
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
      const revRet = ctx.createGain(); revRet.gain.value = this.aux.mute ? 0 : dbToLin(this.aux.reverbDb);
      revSend.connect(revHpf).connect(revLpf).connect(conv).connect(revRet).connect(masterIn);

      const dlySend = ctx.createGain();
      const dlyNode = ctx.createDelay(2.0); dlyNode.delayTime.value = (60 / this.bpm) * 0.5;
      const dlyFb = ctx.createGain(); dlyFb.gain.value = 0.32;
      const dlyFilter = ctx.createBiquadFilter(); dlyFilter.type = 'lowpass'; dlyFilter.frequency.value = 4500;
      const dlyRet = ctx.createGain(); dlyRet.gain.value = this.aux.mute ? 0 : dbToLin(this.aux.delayDb);
      dlySend.connect(dlyNode); dlyNode.connect(dlyFilter).connect(dlyFb).connect(dlyNode);
      dlyNode.connect(dlyRet).connect(masterIn);

      mixBusGain.connect(masterIn);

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
        let rescue=false, width = this.master.stereoWidth ?? 1, bass = this.master.monoBelowHz || 0, hp = 0;
        for (const ins of this.master.inserts) {
          if (ins.bypass || !ins.patch) continue;
          rescue ||= !!ins.patch.invertLowR;
          width *= ins.patch.stereoWidth ?? 1;
          bass = Math.max(bass, ins.patch.monoBelowHz || 0);
          hp = Math.max(hp, ins.patch.hpfHz || (ins.patch.dcRemove ? 20 : 0));
        }
        if (hp) mHead = highpass(ctx,mHead,hp);
        mHead = stereoMatrix(ctx,mHead,width,bass,false,rescue);
      }
      const masterFader = ctx.createGain();
      const abTrim = (!this.master.abBypass && this.master.lufsMatchEnabled) ? dbToLin(this.master.abTrimDb) : 1.0;
      masterFader.gain.value = dbToLin(this.master.faderDb) * abTrim;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = this.master.ceilingDbtp;
      limiter.knee.value = 1;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      // Monitor / Codec Simulation Filter
      const monFilter = ctx.createBiquadFilter();
      this.applyMonitorModeToFilter(monFilter, this.master.monitorMode);

      const splitter = ctx.createChannelSplitter(2);
      const anaL = ctx.createAnalyser(); anaL.fftSize = 2048; anaL.smoothingTimeConstant = 0.78;
      const anaR = ctx.createAnalyser(); anaR.fftSize = 2048; anaR.smoothingTimeConstant = 0.78;
      this.masterAnalyserL = anaL;
      this.masterAnalyserR = anaR;

      mHead.connect(masterFader).connect(limiter).connect(monFilter);
      if (this.master.monitorMode === 'mono') {
        const monoG = ctx.createGain();
        monoG.channelCount = 1; monoG.channelCountMode = 'explicit';
        monFilter.connect(monoG).connect(splitter);
        monoG.connect(ctx.destination);
      } else {
        const monitor = this.master.monitorMode === 'side' ? stereoMatrix(ctx,monFilter,1,0,true) : monFilter;
        monitor.connect(splitter);
        monitor.connect(ctx.destination);
      }
      splitter.connect(anaL, 0);
      splitter.connect(anaR, 1);

      const sources = [];
      const trackHandles = new Map();
      const anySolo = this.tracks.some((t) => t.solo);

      for (const t of this.tracks) {
        const useFrozen = t.frozen && t.frozenBuffers && !this.master.abBypass;
        const srcBufL = useFrozen ? t.frozenBuffers[0] : t.buffers[0];
        const srcBufR = useFrozen ? t.frozenBuffers[1] : t.buffers[1];
        // Reuse cached AudioBuffer (ZERO ~100MB/track copy allocation on every Play/Seek!)
        let audioBuf = (t._audioBuf && t._audioBufSrc === srcBufL && t._audioBuf.sampleRate === ctx.sampleRate)
          ? t._audioBuf
          : null;
        if (!audioBuf) {
          audioBuf = ctx.createBuffer(2, srcBufL.length, ctx.sampleRate);
          audioBuf.getChannelData(0).set(srcBufL);
          audioBuf.getChannelData(1).set(srcBufR);
          t._audioBuf = audioBuf;
          t._audioBufSrc = srcBufL;
        }

        const trimNode = ctx.createGain();
        trimNode.gain.value = dbToLin(t.trimDb);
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
            if (t.comp && t.comp.on) {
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

        // Track SAT
        const satNode = ctx.createWaveShaper();
        satNode.oversample = '4x';
        satNode.curve = t.satOn && t.sat > 0.01 ? makeSatCurve(t.sat, t.satMode) : null;
        head.connect(satNode); head = satNode;

        const panNode = ctx.createStereoPanner(); panNode.pan.value = t.pan;
        const faderNode = ctx.createGain();
        const muted = t.mute || (anySolo && !t.solo);
        faderNode.gain.value = muted ? 0 : dbToLin(t.faderDb);

        const tAna = ctx.createAnalyser(); tAna.fftSize = 512; tAna.smoothingTimeConstant = 0.72;
        head.connect(panNode).connect(faderNode);
        faderNode.connect(tAna);
        faderNode.connect(t.bus === 'MixBus 1' ? mixBusGain : masterIn);

        const sRev = ctx.createGain(); sRev.gain.value = t.auxReverb || 0;
        const sDly = ctx.createGain(); sDly.gain.value = t.auxDelay || 0;
        const sendGate = ctx.createGain();
        sendGate.gain.value = this.mixBus.mute && t.bus === 'MixBus 1' ? 0 : 1;
        faderNode.connect(sendGate);
        sendGate.connect(sRev).connect(revSend);
        sendGate.connect(sDly).connect(dlySend);

        trackHandles.set(t.id, { sendGate, trimNode, faderNode, panNode, sRev, sDly, analyser: tAna, timeBuf: new Float32Array(256) });

        const xf = this.getTrackCrossfades(t);
        for (const c of t.clips) {
          let rev;
          const schedule=(origin,from)=>{
          const shift = Math.max(0,from - c.start);
          const dur = c.duration - shift;
          if (dur <= 0) return;
          const src = ctx.createBufferSource(), gain = ctx.createGain();
          const when = origin + Math.max(0,c.start-from);
          let start = c.offset + shift;
          if (c.reversed) {
            const count = Math.max(1, Math.round(c.duration*ctx.sampleRate));
            if (!rev) {
            rev = ctx.createBuffer(2,count,ctx.sampleRate);
            const last = Math.floor(c.offset*ctx.sampleRate) + count - 1;
            for (let k=0;k<2;k++) {
              const input = k ? srcBufR : srcBufL, dst = rev.getChannelData(k);
              for (let i=0;i<count;i++) dst[i]=input[last-i] || 0;
            }
            }
            src.buffer = rev;
            start = shift;
          } else src.buffer = audioBuf;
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
          schedulers.push(schedule);
          schedule(now,offset);
        }
      }

      this.activeNodes = { sources, trackHandles, mixBusGain, masterIn, masterFader, monFilter, revRet, dlyRet };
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
            if(ctx.currentTime>=next){this.stop();this.onTransportEnd?.();return;}
          } else if(span>0 && next<=ctx.currentTime+0.5) {
            const late=Math.max(0,ctx.currentTime-next);
            next+=span*Math.floor(late/span);
            for(const fn of schedulers)fn(Math.max(next,ctx.currentTime),Math.max(0,ctx.currentTime-next));
            next+=span;
          }
          this.cycleTimer=setTimeout(queue,Math.max(5,Math.min(250,1000*(next-ctx.currentTime-(this.loop?0.4:0)))));
        };
        if(span>0)queue();
      }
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
        h.sendGate.gain.setTargetAtTime(this.mixBus.mute && t.bus === 'MixBus 1' ? 0 : 1, now, 0.015);
        h.trimNode.gain.setTargetAtTime(dbToLin(t.trimDb), now, 0.015);
        h.panNode.pan.setTargetAtTime(t.pan, now, 0.015);
        const muted = t.mute || (anySolo && !t.solo);
        h.faderNode.gain.setTargetAtTime(muted ? 0 : dbToLin(t.faderDb), now, 0.015);
        h.sRev.gain.setTargetAtTime(t.auxReverb || 0, now, 0.02);
        h.sDly.gain.setTargetAtTime(t.auxDelay || 0, now, 0.02);
      }
      this.activeNodes.mixBusGain.gain.setTargetAtTime(this.mixBus.mute ? 0 : dbToLin(this.mixBus.faderDb), now, 0.015);
      if (this.activeNodes.masterIn) this.activeNodes.masterIn.gain.setTargetAtTime(dbToLin(this.master.trimDb), now, 0.015);
      if (this.activeNodes.revRet) this.activeNodes.revRet.gain.setTargetAtTime(this.aux.mute ? 0 : dbToLin(this.aux.reverbDb), now, 0.02);
      if (this.activeNodes.dlyRet) this.activeNodes.dlyRet.gain.setTargetAtTime(this.aux.mute ? 0 : dbToLin(this.aux.delayDb), now, 0.02);
      const abTrim = (!this.master.abBypass && this.master.lufsMatchEnabled) ? dbToLin(this.master.abTrimDb) : 1.0;
      this.activeNodes.masterFader.gain.setTargetAtTime(dbToLin(this.master.faderDb) * abTrim, now, 0.015);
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

    stopNodesOnly() {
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
        }
        // Real-time Master Momentary LUFS & Phase Correlation during live playback
        if (this.masterAnalyserL && this.masterAnalyserR) {
          this.masterAnalyserL.getFloatTimeDomainData(this.liveTimeBufL);
          this.masterAnalyserR.getFloatTimeDomainData(this.liveTimeBufR);
          let sqL = 0, sqR = 0, cross = 0;
          const len = this.liveTimeBufL.length;
          for (let i = 0; i < len; i++) {
            const l = this.liveTimeBufL[i], r = this.liveTimeBufR[i];
            sqL += l * l; sqR += r * r; cross += l * r;
          }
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
        }
      }
    }

    // The final file follows the playback graph. The synchronous preview
    // renderer is for analysis only. Monitor simulation and audition trim stay local.
    async printMix(onlyTrackId,onlyBus) {
      const sr=this.sampleRate, n=Math.max(1,Math.round(this.duration*sr));
      if (!this.tracks.length || n>0x7ffffff0) throw Error('출력 범위를 확인해 주세요.');
      const print=new MSAudioEngine({empty:true});
      print.restoreParams(this.serializeParams(),this.mediaState());
      print.sampleRate=sr;
      print.tracks=print.tracks.filter(t=>(!onlyTrackId || t.id===onlyTrackId)&&(!onlyBus || t.bus===onlyBus));
      if (!print.tracks.length) throw Error('출력할 트랙이 없어요.');
      if (onlyTrackId) { print.tracks[0].mute=false; print.mixBus.mute=false; }
      Object.assign(print.master,{monitorMode:'full',abBypass:false,lufsMatchEnabled:false});
      const latency=await compressorLatency(sr);
      const ctx=new OfflineAudioContext(2,n+latency,sr);
      print.ctx=ctx; print.ensureContext=()=>ctx; print.printing=true; print.loop=false;
      print._customIrPCM = this._customIrPCM;
      for (const t of print.tracks) {
        const src=this.getTrack(t.id);
        t._audioBuf=src._audioBuf; t._audioBufSrc=src._audioBufSrc;
      }
      print.play();
      const audio=await ctx.startRendering();
      return {L:audio.getChannelData(0).subarray(latency),R:audio.getChannelData(1).subarray(latency),sr};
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

    async exportWavBlob(onlyTrackId,onlyBus,bits=24) {
      const ceiling=this.master.ceilingDbtp;
      const {L,R,sr}=await this.printMix(onlyTrackId,onlyBus);
      const pk=Math.max(root.MS_METRICS_CORE.measureTruePeakLinear(L),root.MS_METRICS_CORE.measureTruePeakLinear(R));
      return encodeWav(L,R,sr,bits,Math.min(1,dbToLin(ceiling-0.02)/Math.max(pk,1e-10)));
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

  const latencies=new Map();
  async function compressorLatency(sr) {
    if (!latencies.has(sr)) {
      const ctx=new OfflineAudioContext(1,4096,sr), src=ctx.createBufferSource();
      src.buffer=ctx.createBuffer(1,4096,sr);
      src.buffer.getChannelData(0)[0]=0.01;
      src.connect(ctx.createDynamicsCompressor()).connect(ctx.destination); src.start();
      const lag=(await ctx.startRendering()).getChannelData(0).findIndex(x=>Math.abs(x)>1e-6);
      latencies.set(sr,Math.max(0,lag));
    }
    return latencies.get(sr);
  }

  function encodeWav(L,R,sr,bits,gain) {
    if (![16,24].includes(bits)) throw Error('WAV 비트 설정을 확인해 주세요.');
    const stride=bits/4,size=L.length*stride,scale=2**(bits-1);
    if(size>0xffffffff-36)throw Error('WAV 크기 한도를 초과했어요.');
    const header=new DataView(new ArrayBuffer(44));
    const tag=(pos,s)=>{for(let i=0;i<s.length;i++)header.setUint8(pos+i,s.charCodeAt(i));};
    tag(0,'RIFF');tag(8,'WAVEfmt ');tag(36,'data');
    for(const [p,v] of [[4,size+36],[16,16],[24,sr],[28,sr*stride],[40,size]]) header.setUint32(p,v,true);
    for(const [p,v] of [[20,1],[22,2],[32,stride],[34,bits]]) header.setUint16(p,v,true);
    const parts=[header];
    for(let pos=0;pos<L.length;pos+=65536) {
      const end=Math.min(L.length,pos+65536), block=new Uint8Array((end-pos)*stride);
      let off=0;
      for(let i=pos;i<end;i++)for(let c=0;c<2;c++){
        const x=(c?R[i]:L[i])*gain;
        if(!Number.isFinite(x))throw Error('출력 신호를 확인해 주세요.');
        const q=Math.max(-scale,Math.min(scale-1,Math.round(x*scale)));
        block[off++]=q;block[off++]=q>>8;
        if(bits===24)block[off++]=q>>16;
      }
      parts.push(block);
    }
    return new Blob(parts,{type:'audio/wav'});
  }

  root.MS_AUDIO = {
    MSAudioEngine,
    faderPosToDb,
    dbToFaderPos,
    dbToLin,
    linToDb,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
