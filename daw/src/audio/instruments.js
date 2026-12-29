/**
 * MASTER STUDIO Next-Gen AI DAW — Pro Virtual Instrument & Drum Synthesis Engine
 * 6 Zero-Copyright Multi-Engine Virtual Instruments (Live Audition + Offline Track Render):
 *   1. analog_poly  : KX Analog Pro (Dual Detuned Osc + Sub + 4-Pole LP24 + Dual ADSR + Unison)
 *   2. keys_ep      : KX Grand & Electric Keys (FM Bell Tine EP / Acoustic Grand / Organ)
 *   3. bass_pro     : KX 808 / Reese / Finger Bass (Glide + Sub Mono Lock + Harmonics)
 *   4. strings_pad  : KX Cinematic Strings & Choir Ensemble (Multi-Detuned Formant Pad)
 *   5. pluck_gtr    : KX Plucked Guitar & Kalimba (Karplus-Strong Physical Modeling)
 *   6. drum_kit     : KX Pro 8-Pad Drum Machine (Kick/Snare/CHat/OHat/Clap/Rim/Tom/Crash)
 *
 * PROTECTED AUDIO CORE: Pure mathematical synthesis (no external commercial samples/brands).
 */
(function (root) {
  'use strict';

  const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  const INSTRUMENTS = [
    {
      id: 'analog_poly',
      name_ko: 'KX 아날로그 폴리 신스',
      name_en: 'KX Analog Poly Synth',
      category: 'Synth',
      color: '#c48bff',
      presets: [
        { id: 'supersaw', name: '페스티벌 슈퍼소우', wave: 'saw', detune: 0.008, cutoff: 4200, res: 2.2, atk: 0.012, dec: 0.25, sus: 0.7, rel: 0.28, sub: 0.35 },
        { id: 'warm_pad', name: '웜 아날로그 패드', wave: 'saw', detune: 0.011, cutoff: 1800, res: 1.4, atk: 0.24, dec: 0.4, sus: 0.85, rel: 0.65, sub: 0.2 },
        { id: 'pluck_arp', name: '크리스탈 플럭 아르페지오', wave: 'square', detune: 0.005, cutoff: 3600, res: 3.0, atk: 0.004, dec: 0.18, sus: 0.15, rel: 0.16, sub: 0.15 },
      ],
    },
    {
      id: 'keys_ep',
      name_ko: 'KX 그랜드 · 일렉 피아노',
      name_en: 'KX Grand & Electric Keys',
      category: 'Keys',
      color: '#7ea6ff',
      presets: [
        { id: 'ep_tine', name: '벨 타인 일렉 피아노', mode: 'ep', bright: 0.62, bell: 0.45, dec: 1.1, rel: 0.35 },
        { id: 'grand', name: '스튜디오 그랜드 피아노', mode: 'grand', bright: 0.72, bell: 0.22, dec: 1.4, rel: 0.42 },
        { id: 'organ', name: '재즈 톤휠 오르간', mode: 'organ', bright: 0.55, bell: 0.15, dec: 2.0, rel: 0.15 },
      ],
    },
    {
      id: 'bass_pro',
      name_ko: 'KX 808 · 리스 · 핑거 베이스',
      name_en: 'KX 808 / Reese / Finger Bass',
      category: 'Bass',
      color: '#38d9c8',
      presets: [
        { id: 'sub808', name: '트랩 808 펀치 서브', mode: '808', drive: 0.35, cutoff: 650, dec: 0.9, rel: 0.25 },
        { id: 'reese', name: 'EDM 리스 스테레오 베이스', mode: 'reese', drive: 0.45, cutoff: 1400, dec: 0.8, rel: 0.22 },
        { id: 'finger', name: '웜 핑거 일렉 베이스', mode: 'finger', drive: 0.18, cutoff: 950, dec: 0.55, rel: 0.18 },
      ],
    },
    {
      id: 'strings_pad',
      name_ko: 'KX 시네마틱 스트링 · 콰이어',
      name_en: 'KX Cinematic Strings & Choir',
      category: 'Orchestra',
      color: '#f27999',
      presets: [
        { id: 'strings', name: '오케스트라 스트링 앙상블', mode: 'strings', atk: 0.22, cutoff: 3400, rel: 0.75 },
        { id: 'choir', name: '에어리 스페이스 콰이어', mode: 'choir', atk: 0.32, cutoff: 2600, rel: 0.85 },
      ],
    },
    {
      id: 'pluck_gtr',
      name_ko: 'KX 어쿠스틱 기타 · 칼림바',
      name_en: 'KX Plucked Guitar & Kalimba',
      category: 'Pluck',
      color: '#68d391',
      presets: [
        { id: 'acoustic', name: '스틸 어쿠스틱 기타', mode: 'guitar', damp: 0.996, bright: 0.7 },
        { id: 'kalimba', name: '로파이 우드 칼림바', mode: 'kalimba', damp: 0.993, bright: 0.48 },
      ],
    },
    {
      id: 'drum_kit',
      name_ko: 'KX 프로 8패드 드럼 머신',
      name_en: 'KX Pro 8-Pad Drum Machine',
      category: 'Drums',
      color: '#e8b856',
      presets: [
        { id: 'studio_kit', name: '스튜디오 어쿠스틱 펀치 킷', punch: 1.0, tone: 1.0 },
        { id: 'trap_808', name: '트랩 · 힙합 808 킷', punch: 1.25, tone: 0.85 },
      ],
    },
  ];

  const DRUM_PADS = [
    { id: 'kick', name: 'KICK', ko: '킥', color: '#e8b856' },
    { id: 'snare', name: 'SNARE', ko: '스네어', color: '#f06578' },
    { id: 'clap', name: 'CLAP', ko: '클랩', color: '#f6ad55' },
    { id: 'chat', name: 'C-HAT', ko: '닫힌 하이햇', color: '#38d9c8' },
    { id: 'ohat', name: 'O-HAT', ko: '열린 하이햇', color: '#7ea6ff' },
    { id: 'rim', name: 'RIM', ko: '림샷', color: '#c48bff' },
    { id: 'tom', name: 'TOM', ko: '탐', color: '#68d391' },
    { id: 'crash', name: 'CRASH', ko: '크래시', color: '#eceff4' },
  ];

  const DRUM_PATTERNS = {
    pop: {
      name: '모던 팝 (120)',
      kick:  [1,0,0,0, 0,0,0,0, 1,0,1,0, 0,0,0,0],
      snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      clap:  [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      chat:  [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,1],
      ohat:  [0,0,0,0, 0,0,0,1, 0,0,0,0, 0,0,0,0],
      rim:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      tom:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,1,0],
      crash: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
    hiphop: {
      name: '힙합 808',
      kick:  [1,0,0,1, 0,0,0,0, 0,0,1,0, 0,0,0,0],
      snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      clap:  [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,1],
      chat:  [1,1,1,1, 1,0,1,1, 1,1,1,0, 1,1,1,1],
      ohat:  [0,0,0,0, 0,0,0,0, 0,0,0,1, 0,0,0,0],
      rim:   [0,0,1,0, 0,0,0,0, 0,1,0,0, 0,0,0,0],
      tom:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      crash: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
    house: {
      name: '하우스 클럽 4/4',
      kick:  [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
      snare: [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      clap:  [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      chat:  [0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0],
      ohat:  [0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0],
      rim:   [0,0,0,1, 0,0,0,0, 0,1,0,0, 0,0,0,1],
      tom:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      crash: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
    lofi: {
      name: '로파이 칠 그루브',
      kick:  [1,0,0,0, 0,0,0,1, 0,0,1,0, 0,0,0,0],
      snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      clap:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      chat:  [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
      ohat:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1],
      rim:   [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      tom:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      crash: [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
  };

  // Default Musical Piano Roll Progression (Cmaj7 -> Am7 -> Fmaj7 -> G7, 4 bars = 16 beats)
  function createDefaultMidiNotes() {
    return [
      { id: 'n1', pitch: 60, startBeat: 0, durBeat: 3.5, vel: 0.85 },
      { id: 'n2', pitch: 64, startBeat: 0, durBeat: 3.5, vel: 0.78 },
      { id: 'n3', pitch: 67, startBeat: 0, durBeat: 3.5, vel: 0.78 },
      { id: 'n4', pitch: 71, startBeat: 0.5, durBeat: 3.0, vel: 0.72 },
      { id: 'n5', pitch: 57, startBeat: 4, durBeat: 3.5, vel: 0.85 },
      { id: 'n6', pitch: 60, startBeat: 4, durBeat: 3.5, vel: 0.76 },
      { id: 'n7', pitch: 64, startBeat: 4, durBeat: 3.5, vel: 0.76 },
      { id: 'n8', pitch: 67, startBeat: 4.5, durBeat: 3.0, vel: 0.72 },
      { id: 'n9', pitch: 53, startBeat: 8, durBeat: 3.5, vel: 0.86 },
      { id: 'n10', pitch: 57, startBeat: 8, durBeat: 3.5, vel: 0.75 },
      { id: 'n11', pitch: 60, startBeat: 8, durBeat: 3.5, vel: 0.75 },
      { id: 'n12', pitch: 64, startBeat: 8.5, durBeat: 3.0, vel: 0.74 },
      { id: 'n13', pitch: 55, startBeat: 12, durBeat: 3.5, vel: 0.86 },
      { id: 'n14', pitch: 59, startBeat: 12, durBeat: 3.5, vel: 0.76 },
      { id: 'n15', pitch: 62, startBeat: 12, durBeat: 3.5, vel: 0.76 },
      { id: 'n16', pitch: 65, startBeat: 12.5, durBeat: 3.0, vel: 0.72 },
    ];
  }

  // -------------------------------------------------------------------------
  // Bundled 24-bit / 48 kHz Multi-Sample Studio Soundbank Loader (KRONIX PRO)
  // Automatically loads genuine 24-bit WAV zones/velocity layers/4xRR drums
  // when running inside the KRONIX PRO desktop app; falls back cleanly on Web.
  // -------------------------------------------------------------------------
  let _sbManifest = null;
  let _sbInitPromise = null;
  const _sbDecoded = new Map(); // file -> { L: Float32Array, R: Float32Array, sr: number }
  const _sbBankLoading = new Map(); // bankKey -> Promise
  const _sbBankReady = new Set();

  function mapPresetToBankKey(instId, preset) {
    if (preset?.sharedVoice) return null;
    const mode = preset && preset.mode;
    if (instId === 'drum_kit') return 'drums';
    if (instId === 'keys_ep') return mode === 'grand' ? 'grand' : (mode === 'ep' ? 'ep' : null);
    if (instId === 'bass_pro') return (mode === 'finger' || mode === '808') ? 'sub' : null;
    if (instId === 'strings_pad') return mode === 'strings' ? 'strings' : 'pad';
    if (instId === 'analog_poly' && preset && preset.id === 'warm_pad') return 'pad';
    return null;
  }

  async function initSampleBank() {
    if (_sbInitPromise) return _sbInitPromise;
    if (typeof fetch !== 'function' || typeof window === 'undefined' || !window.KRONIX_DESKTOP) {
      return null;
    }
    _sbInitPromise = (async () => {
      try {
        const resp = await fetch('soundbank/instruments/manifest.json');
        if (!resp.ok) return null;
        const m = await resp.json();
        if (!m || !m.banks) return null;
        _sbManifest = m;
        return _sbManifest;
      } catch (_) {
        return null;
      }
    })();
    return _sbInitPromise;
  }

  async function _decodeWavFile(file, ctx) {
    if (_sbDecoded.has(file)) return _sbDecoded.get(file);
    const resp = await fetch(file);
    if (!resp.ok) return null;
    const arr = await resp.arrayBuffer();
    const ab = await ctx.decodeAudioData(arr);
    const L = new Float32Array(ab.getChannelData(0));
    const R = ab.numberOfChannels > 1 ? new Float32Array(ab.getChannelData(1)) : new Float32Array(L);
    const item = { L, R, sr: ab.sampleRate };
    _sbDecoded.set(file, item);
    return item;
  }

  async function ensureBankLoaded(bankKey, ctx) {
    if (!bankKey || !ctx) return false;
    if (_sbBankReady.has(bankKey)) return true;
    if (_sbBankLoading.has(bankKey)) return _sbBankLoading.get(bankKey);
    const p = (async () => {
      const m = await initSampleBank();
      if (!m || !m.banks || !m.banks[bankKey]) return false;
      const bank = m.banks[bankKey];
      const files = [];
      if (Array.isArray(bank.zones)) {
        for (const z of bank.zones) files.push(z.file);
      } else if (bank.pieces) {
        for (const list of Object.values(bank.pieces)) {
          for (const item of list) files.push(item.file);
        }
      }
      // Decode in small concurrent batches (6 at a time) so UI stays 60fps responsive
      for (let i = 0; i < files.length; i += 6) {
        await Promise.all(files.slice(i, i + 6).map((f) => _decodeWavFile(f, ctx).catch(() => null)));
      }
      _sbBankReady.add(bankKey);
      return true;
    })();
    _sbBankLoading.set(bankKey, p);
    return p;
  }

  async function ensureInstrumentReady(instId, preset, ctx) {
    const key = mapPresetToBankKey(instId, preset);
    if (!key) return false;
    return ensureBankLoaded(key, ctx);
  }

  function getSampleBankStatus() {
    if (!_sbManifest || !_sbManifest.banks) return { available: false, bankCount: 0, loadedBanks: [], sampleCount: 0 };
    let totalSamples = 0;
    for (const b of Object.values(_sbManifest.banks)) {
      if (Array.isArray(b.zones)) totalSamples += b.zones.length;
      else if (b.pieces) for (const arr of Object.values(b.pieces)) totalSamples += arr.length;
    }
    return {
      available: true,
      bitDepth: _sbManifest.bitDepth || 24,
      sampleRate: _sbManifest.sampleRate || 48000,
      bankCount: Object.keys(_sbManifest.banks).length,
      loadedBanks: Array.from(_sbBankReady),
      decodedFiles: _sbDecoded.size,
      sampleCount: totalSamples,
    };
  }

  function renderSampledNote(bankKey, midiPitch, durSec, vel, sr) {
    if (!_sbManifest || !_sbManifest.banks || !_sbManifest.banks[bankKey]) return null;
    const zones = _sbManifest.banks[bankKey].zones;
    if (!Array.isArray(zones) || !zones.length) return null;
    const vel127 = Math.max(1, Math.min(127, Math.round((vel || 0.8) * 127)));
    let best = null, bestDist = 1e9;
    for (const z of zones) {
      if (vel127 < z.vMin || vel127 > z.vMax) continue;
      const d = Math.abs(z.root - midiPitch);
      if (d < bestDist) { bestDist = d; best = z; }
    }
    if (!best) best = zones[0];
    const wav = _sbDecoded.get(best.file);
    if (!wav) return null;

    const pitchRatio = Math.pow(2, (midiPitch - best.root) / 12) * (wav.sr / sr);
    const relSec = bankKey === 'sub' ? 0.14 : (bankKey === 'strings' || bankKey === 'pad' ? 0.48 : 0.34);
    const totalFrames = Math.min(Math.floor(sr * (durSec + relSec)), Math.floor(wav.L.length / Math.max(0.25, pitchRatio)));
    const n = Math.max(256, totalFrames);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const gain = 0.42 + 0.58 * Math.max(0.05, Math.min(1.0, vel || 0.8));
    const maxIdx = wav.L.length - 2;
    const noteOffFrame = Math.floor(durSec * sr);
    const relFrames = Math.max(64, Math.floor(relSec * sr));

    for (let i = 0; i < n; i++) {
      const srcPos = i * pitchRatio;
      const idx = srcPos | 0;
      if (idx >= maxIdx) break;
      const frac = srcPos - idx;
      const sL = wav.L[idx] + (wav.L[idx + 1] - wav.L[idx]) * frac;
      const sR = wav.R[idx] + (wav.R[idx + 1] - wav.R[idx]) * frac;
      let env = 1.0;
      if (i > noteOffFrame) {
        env = Math.exp(-((i - noteOffFrame) / (relFrames * 0.38)));
      }
      L[i] = sL * gain * env;
      R[i] = sR * gain * env;
    }
    return [L, R];
  }

  function renderSampledDrum(padId, vel, sr, roundRobinIdx) {
    if (!_sbManifest || !_sbManifest.banks || !_sbManifest.banks.drums) return null;
    const list = _sbManifest.banks.drums.pieces && _sbManifest.banks.drums.pieces[padId];
    if (!Array.isArray(list) || !list.length) return null;
    const velLayer = (vel || 0.85) >= 0.72 ? 1 : 0;
    const rr = (roundRobinIdx || 0) % 4;
    const hit = list.find((x) => x.vel === velLayer && x.rr === rr) || list[rr % list.length];
    const wav = hit && _sbDecoded.get(hit.file);
    if (!wav) return null;
    const scale = 0.55 + 0.55 * Math.max(0.1, Math.min(1.0, vel || 0.85));
    if (wav.sr === sr) {
      const L = new Float32Array(wav.L.length);
      const R = new Float32Array(wav.R.length);
      for (let i = 0; i < L.length; i++) { L[i] = wav.L[i] * scale; R[i] = wav.R[i] * scale; }
      return [L, R];
    }
    const ratio = wav.sr / sr;
    const n = Math.floor(wav.L.length / ratio);
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const pos = i * ratio, idx = pos | 0, f = pos - idx;
      if (idx >= wav.L.length - 1) break;
      L[i] = (wav.L[idx] + (wav.L[idx + 1] - wav.L[idx]) * f) * scale;
      R[i] = (wav.R[idx] + (wav.R[idx + 1] - wav.R[idx]) * f) * scale;
    }
    return [L, R];
  }

  // -------------------------------------------------------------------------
  // Pure Mathematical Single-Voice Buffer Synthesizer (Exact Parity Live & Offline)
  // -------------------------------------------------------------------------
  // Same sustained voice as PRO vi05/voices.js. The parity test checks both copies.
  // Per-voice phase accumulation keeps vibrato depth independent of note length.
  function sustained(id,p,hz,dur,vel,sr){
    const choir=p.mode==='choir', strings=p.mode==='strings', pad=id==='analog_poly';
    const release=p.rel||.6, attack=p.atk||.2;
    const frames=Math.ceil(sr*(dur+release));
    const L=new Float32Array(frames),R=new Float32Array(frames);
    const two=2*Math.PI,base=hz/sr;
    const harmonics=Math.min(16,Math.floor(.45/base));
    const spectrum=new Float64Array(harmonics+1);
    for(let k=1;k<=harmonics;k++){
      const f=k*hz;
      const formant=(freq,width)=>Math.exp(-.5*((f-freq)/width)**2);
      const source=choir?.25+2*formant(790,140)+1.5*formant(1200,110)+formant(2600,190):1;
      spectrum[k]=source*Math.pow(k,strings?-1.08:-1.36)/(1+(f/(p.cutoff||3200))**2);
    }
    for(let v=0;v<5;v++){
      let phase=v*.217;
      const step=base*2**((v-2)*(pad?4:2.7)/1200),speed=two*(pad?.42+v*.04:4.7+v*.23)/sr;
      const l=Math.cos((v+1)*Math.PI/12),r=Math.sin((v+1)*Math.PI/12);
      for(let i=0;i<frames;i++){
        const depth=(pad?.001:.0026)*Math.min(1,i/(sr*.38));
        phase+=step*(1+depth*Math.sin(i*speed+v));
        phase-=Math.floor(phase);
        const a=two*phase,co=2*Math.cos(a);
        let prior=0,now=Math.sin(a),value=0;
        for(let k=1;k<=harmonics;k++){
          value+=spectrum[k]*now;
          const next=co*now-prior;prior=now;now=next;
        }
        L[i]+=value*l;R[i]+=value*r;
      }
    }
    for(let i=0;i<frames;i++){
      const t=i/sr,g=.087*vel*(1-Math.exp(-3*Math.min(t,dur)/attack))*
        Math.max(0,1-Math.max(0,t-dur)/release)**2;
      L[i]*=g;R[i]*=g;
    }
    return [L,R];
  }

  function sharedPreset(state) {
    if (state?.viSoundVersion !== 2) return null;
    const inst = INSTRUMENTS.find(x => x.id === state.viEngineId);
    const p = inst?.presets[state.viPresetIdx];
    return p && ((inst.id === 'strings_pad' && ['strings','choir'].includes(p.id)) ||
      (inst.id === 'analog_poly' && p.id === 'warm_pad')) ? p : null;
  }

  function synthInstrumentNoteToBuffer(instId, preset, midiPitch, durSec, vel, sr) {
    const bankKey = mapPresetToBankKey(instId, preset);
    if (bankKey && _sbBankReady.has(bankKey)) {
      const sampled = renderSampledNote(bankKey, midiPitch, durSec, vel, sr);
      if (sampled) return sampled;
    }
    const hz = midiToHz(midiPitch);
    const p = preset || {};
    const rel = p.rel || 0.3;
    if (p.sharedVoice) return sustained(instId,p,hz,durSec,vel,sr);
    const totalSec = Math.min(6.0, durSec + rel);
    const n = Math.max(256, Math.floor(sr * totalSec));
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const gain = Math.max(0.05, Math.min(1.0, vel || 0.8)) * 0.24;

    if (instId === 'pluck_gtr') {
      // Karplus-Strong physical modeling
      const period = Math.max(4, Math.round(sr / hz));
      const ring = new Float32Array(period);
      let seed = (midiPitch * 7919 + 17) | 0;
      const rand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
      for (let i = 0; i < period; i++) ring[i] = rand() * (p.mode === 'kalimba' ? 0.65 : 1.0);
      const damp = p.damp || 0.995;
      let ptr = 0;
      for (let i = 0; i < n; i++) {
        const cur = ring[ptr];
        const nxt = ring[(ptr + 1) % period];
        const y = p.mode === 'kalimba'
          ? (0.5 * (cur + nxt) * damp + 0.12 * Math.sin(2 * Math.PI * hz * (i / sr)) * Math.exp(-(i / sr) * 5))
          : 0.5 * (cur + nxt) * damp;
        ring[ptr] = y;
        ptr = (ptr + 1) % period;
        const relEnv = i > durSec * sr ? Math.exp(-((i - durSec * sr) / (sr * 0.12))) : 1;
        L[i] = cur * gain * 1.4 * relEnv;
        R[i] = nxt * gain * 1.4 * relEnv;
      }
      return [L, R];
    }

    if (instId === 'keys_ep') {
      const dec = p.dec || 1.2;
      const bell = p.bell || 0.4;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const env = (t < 0.005 ? t / 0.005 : 1) * Math.exp(-t / dec) * (t > durSec ? Math.exp(-(t - durSec) / rel) : 1);
        let sig = 0;
        if (p.mode === 'organ') {
          sig = Math.sin(2 * Math.PI * hz * t) * 0.56 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.34 + Math.sin(2 * Math.PI * hz * 3 * t) * 0.22 + Math.sin(2 * Math.PI * hz * 4 * t) * 0.14 + Math.sin(2 * Math.PI * hz * 6 * t) * 0.08;
        } else if (p.mode === 'grand') {
          // Multi-Layer Studio Grand Piano: velocity-sensitive felt hammer strike + triple-string unison + realistic piano string inharmonicity
          const vBright = 0.5 + 0.5 * (vel || 0.8);
          const inh = 0.00035 * Math.pow(hz / 261.63, 0.7);
          const hammer = Math.exp(-t * 145) * Math.sin(2 * Math.PI * (hz * 5.2 + 900) * t) * 0.16 * vBright;
          const str1 = Math.sin(2 * Math.PI * hz * t);
          const str2 = Math.sin(2 * Math.PI * (hz * 1.00075) * t + 0.4);
          const str3 = Math.sin(2 * Math.PI * (hz * 0.99935) * t + 1.1);
          const h1 = (str1 + str2 * 0.55 + str3 * 0.55) * 0.34;
          const h2 = Math.sin(2 * Math.PI * hz * 2 * (1 + inh * 2) * t) * 0.30 * vBright * Math.exp(-t * 1.45);
          const h3 = Math.sin(2 * Math.PI * hz * 3 * (1 + inh * 6) * t) * 0.17 * vBright * Math.exp(-t * 2.4);
          const h4 = Math.sin(2 * Math.PI * hz * 4 * (1 + inh * 12) * t) * 0.10 * vBright * Math.exp(-t * 3.8);
          const h5 = Math.sin(2 * Math.PI * hz * 5 * (1 + inh * 20) * t) * 0.055 * vBright * Math.exp(-t * 5.4);
          sig = h1 + h2 + h3 + h4 + h5 + hammer;
        } else {
          // FM Bell Tine Electric Piano (Velocity-responsive tine bite + warm tremolo)
          const vBright = 0.45 + 0.55 * (vel || 0.8);
          const fmMod = Math.sin(2 * Math.PI * hz * 14 * t) * bell * vBright * Math.exp(-t * 11);
          sig = Math.sin(2 * Math.PI * hz * t + fmMod) * 0.72 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.24 * Math.exp(-t * 2.1);
        }
        // Natural stereo piano keyboard panning (low notes slightly left, high notes slightly right)
        const keyPan = p.mode === 'grand'
          ? Math.max(0.18, Math.min(0.82, 0.5 + ((midiPitch - 60) / 36) * 0.34))
          : (0.5 + 0.18 * Math.sin(2 * Math.PI * 1.6 * t));
        L[i] = sig * env * gain * (1.22 - keyPan * 0.44);
        R[i] = sig * env * gain * (0.78 + keyPan * 0.44);
      }
      return [L, R];
    }

    if (instId === 'bass_pro') {
      const drive = p.drive || 0.3;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const atk = t < 0.006 ? t / 0.006 : 1;
        const env = atk * Math.exp(-t / (p.dec || 0.85)) * (t > durSec ? Math.exp(-(t - durSec) / rel) : 1);
        let sL = 0, sR = 0;
        if (p.mode === '808') {
          const f = hz + hz * 1.8 * Math.exp(-t * 48);
          const raw = Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * hz * 2 * t) * Math.exp(-t * 6);
          sL = sR = Math.tanh(raw * (1 + drive * 3.5)) / Math.tanh(1 + drive * 3.5);
        } else if (p.mode === 'reese') {
          const saw1 = 2 * ((t * hz * 0.994) % 1) - 1;
          const saw2 = 2 * ((t * hz * 1.006) % 1) - 1;
          const sub = Math.sin(2 * Math.PI * hz * t) * 0.65;
          sL = Math.tanh((sub + saw1 * 0.45) * (1 + drive * 2.5));
          sR = Math.tanh((sub + saw2 * 0.45) * (1 + drive * 2.5));
        } else {
          const raw = Math.sin(2 * Math.PI * hz * t) * 0.7 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.34 * Math.exp(-t * 4) + Math.sin(2 * Math.PI * hz * 3 * t) * 0.14 * Math.exp(-t * 7);
          sL = sR = Math.tanh(raw * 1.3);
        }
        L[i] = sL * env * gain * 1.45;
        R[i] = sR * env * gain * 1.45;
      }
      return [L, R];
    }

    // Analog Poly Synth OR Strings/Choir Ensemble (Detuned Multi-Voice + One-Pole LP24)
    const atk = p.atk || 0.015;
    const det = p.detune || 0.008;
    const isStrings = instId === 'strings_pad';
    let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
    const baseCut = Math.min(sr * 0.42, p.cutoff || 3200);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let env = 1;
      if (t < atk) env = t / Math.max(0.001, atk);
      else if (t <= durSec) env = (p.sus || 0.78) + (1 - (p.sus || 0.78)) * Math.exp(-(t - atk) / (p.dec || 0.3));
      else env = (p.sus || 0.78) * Math.exp(-(t - durSec) / Math.max(0.02, rel));

      const vib = isStrings ? 1 + 0.003 * Math.sin(2 * Math.PI * 5.0 * t) : 1;
      const f = hz * vib;
      const osc = (freq) => {
        const ph = (t * freq) % 1;
        if (p.wave === 'square') return ph < 0.5 ? 0.8 : -0.8;
        return 2 * ph - 1;
      };
      const sub = Math.sin(2 * Math.PI * (f * 0.5) * t) * (p.sub || 0.2);
      const rawL = (osc(f * (1 - det)) + osc(f) + osc(f * (1 + det * 0.5))) * 0.33 + sub;
      const rawR = (osc(f * (1 + det)) + osc(f * 1.001) + osc(f * (1 - det * 0.5))) * 0.33 + sub;

      const fc = Math.max(180, baseCut * (0.35 + 0.65 * env));
      const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
      lpL1 += a * (rawL - lpL1); lpL2 += a * (lpL1 - lpL2);
      lpR1 += a * (rawR - lpR1); lpR2 += a * (lpR1 - lpR2);
      L[i] = lpL2 * env * gain;
      R[i] = lpR2 * env * gain;
    }
    return [L, R];
  }

  function synthDrumHitToBuffer(padId, vel, preset, sr, roundRobinIdx) {
    if (_sbBankReady.has('drums')) {
      const sampled = renderSampledDrum(padId, vel, sr, roundRobinIdx);
      if (sampled) return sampled;
    }
    const dur = padId === 'crash' ? 1.35 : (padId === 'ohat' ? 0.52 : (padId === 'kick' ? 0.56 : 0.34));
    const n = Math.floor(sr * dur);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const v = Math.max(0.1, Math.min(1.0, vel || 0.85)) * (preset?.punch || 1.0);
    const rr = (roundRobinIdx || 0) % 4;
    const rrDetune = 1 + (rr - 1.5) * 0.008; // Subtle organic round-robin pitch/timbre variation (zero machine-gun!)
    let seed = (padId.charCodeAt(0) * 997 + 131 + rr * 7919) | 0;
    const rand = () => { seed = (Math.imul(1664525, seed) + 1013904223) | 0; return ((seed >>> 8) / 16777216) * 2 - 1; };

    let bp1 = 0, bp2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let sL = 0, sR = 0;
      if (padId === 'kick') {
        const f = (46 + 122 * Math.exp(-t * 38)) * rrDetune;
        const beater = Math.exp(-t * 210) * (Math.sin(2 * Math.PI * 2400 * t) * 0.22 + rand() * 0.26);
        const body = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 8.8);
        const sub = Math.sin(2 * Math.PI * 46 * t) * Math.exp(-t * 5.2) * 0.28;
        sL = sR = Math.tanh((body + sub + beater) * 1.4) * 0.68;
      } else if (padId === 'snare') {
        const shell = Math.sin(2 * Math.PI * (188 + 52 * Math.exp(-t * 48)) * rrDetune * t) * Math.exp(-t * 20);
        const shell2 = Math.sin(2 * Math.PI * 332 * rrDetune * t) * Math.exp(-t * 28) * 0.35;
        const nz = rand();
        bp1 += 0.22 * (nz - bp1); bp2 += 0.06 * (nz - bp2);
        const wire = (bp1 - bp2) * 1.85 * Math.exp(-t * 15);
        const snap = Math.exp(-t * 160) * nz * 0.32;
        sL = (shell * 0.52 + shell2 * 0.22 + wire * 0.56 + snap);
        sR = (shell * 0.52 + shell2 * 0.22 + (wire * 0.48 + rand() * Math.exp(-t * 15) * 0.14) + snap);
      } else if (padId === 'clap') {
        const burst = (t < 0.009 || (t > 0.013 && t < 0.021) || (t > 0.025 && t < 0.035)) ? 1 : Math.exp(-(t - 0.035) * 20);
        const nL = rand(), nR = rand();
        sL = nL * burst * 0.45; sR = nR * burst * 0.45;
      } else if (padId === 'chat' || padId === 'ohat') {
        const dec = padId === 'chat' ? 52 : 7.5;
        const met = (
          Math.sin(2 * Math.PI * 5620 * rrDetune * t) +
          Math.sin(2 * Math.PI * 7340 * rrDetune * t) +
          Math.sin(2 * Math.PI * 9810 * rrDetune * t) +
          rand() * 1.55
        ) * 0.19;
        const env = Math.exp(-t * dec);
        sL = met * env * 0.48; sR = met * env * 0.64;
      } else if (padId === 'rim') {
        const sig = (Math.sin(2 * Math.PI * 1680 * rrDetune * t) + Math.sin(2 * Math.PI * 465 * t) * 0.62) * Math.exp(-t * 68);
        sL = sR = sig * 0.52;
      } else if (padId === 'tom') {
        const f = (92 + 74 * Math.exp(-t * 22)) * rrDetune;
        const sig = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 10.5);
        sL = sig * 0.58; sR = sig * 0.42;
      } else if (padId === 'crash') {
        const env = Math.exp(-t * 2.5);
        sL = (rand() * 0.48 + Math.sin(2 * Math.PI * 6300 * t) * 0.14 + Math.sin(2 * Math.PI * 8700 * t) * 0.10) * env * 0.36;
        sR = (rand() * 0.48 + Math.sin(2 * Math.PI * 7100 * t) * 0.14 + Math.sin(2 * Math.PI * 9400 * t) * 0.10) * env * 0.36;
      }
      L[i] = sL * v;
      R[i] = sR * v;
    }
    return [L, R];
  }

  // Render full Piano Roll MIDI sequence into Stereo DAW Track Buffers
  function renderMidiSequence(instId, preset, notes, bpm, totalSec, sr) {
    const n = Math.floor(sr * totalSec);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const beatSec = 60 / (bpm || 120);
    const loopBeats = 16; // 4-bar loop tiled across totalSec
    const totalBeats = totalSec / beatSec;
    // A voice is deterministic for these parameters within this render only.
    // Bound retained stereo samples independently of the number of loop repeats.
    const voices = new Map();
    let available = 4 * 1024 * 1024;

    for (let rep = 0; rep * loopBeats < totalBeats; rep++) {
      for (const nt of notes) {
        const startSec = (rep * loopBeats + nt.startBeat) * beatSec;
        if (startSec >= totalSec) continue;
        const durSec = Math.max(0.08, nt.durBeat * beatSec);
        const velocity = nt.vel || 0.8;
        const key = nt.pitch + '/' + durSec + '/' + velocity;
        let voice = voices.get(key);
        if (!voice) {
          voice = synthInstrumentNoteToBuffer(instId, preset, nt.pitch, durSec, velocity, sr);
          const bytes = voice[0].byteLength + voice[1].byteLength;
          if (bytes <= available && totalBeats > loopBeats) {
            voices.set(key, voice);
            available -= bytes;
          }
        }
        const [vL, vR] = voice;
        const s0 = Math.floor(startSec * sr);
        for (let i = 0; i < vL.length && s0 + i < n; i++) {
          L[s0 + i] += vL[i];
          R[s0 + i] += vR[i];
        }
      }
    }
    // Gentle safety soft-clip so dense chords never clip
    for (let i = 0; i < n; i++) {
      L[i] = Math.tanh(L[i]);
      R[i] = Math.tanh(R[i]);
    }
    return [L, R];
  }

  // Render 16-Step Drum Grid into Stereo DAW Track Buffers (4x Round-Robin + Real Hi-Hat Choke!)
  function renderDrumPattern(pattern, preset, bpm, swingPct, totalSec, sr) {
    const n = Math.floor(sr * totalSec);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const stepSec = (60 / (bpm || 120)) / 4; // 16th note
    const swingOff = ((swingPct || 0) / 100) * stepSec * 0.35;
    const totalSteps = Math.floor(totalSec / stepSec);

    // Same as PRO composition: materialize only the pad/round-robin pairs
    // that actually sound. Keep the original step and accumulation order.
    const hitCache = new Map();
    let ohatL, ohatR, tailEnd = 0;
    const chokeSamples = Math.max(32, Math.floor(sr * 0.006));

    for (let step = 0; step < totalSteps; step++) {
      const idx = step % 16;
      const tSec = step * stepSec + (idx % 2 === 1 ? swingOff : 0);
      const s0 = Math.floor(tSec * sr);
      const hasChat = ((pattern.chat && pattern.chat[idx]) || 0) > 0;
      if (hasChat && tailEnd > s0) {
        // Dampen any ringing open hi-hat tail at closed hi-hat strike
        for (let i = 0; i < chokeSamples && s0 + i < tailEnd; i++) {
          const g = 1 - i / chokeSamples;
          ohatL[s0 + i] *= g; ohatR[s0 + i] *= g;
        }
        const stop = Math.min(tailEnd, s0 + chokeSamples);
        ohatL.fill(0, stop, tailEnd);
        ohatR.fill(0, stop, tailEnd);
        tailEnd = stop;
      }
      for (const pad of DRUM_PADS) {
        const vel = (pattern[pad.id] && pattern[pad.id][idx]) || 0;
        if (vel <= 0) continue;
        const rr = step % 4, key = pad.id + '/' + rr;
        if (!hitCache.has(key)) hitCache.set(key, synthDrumHitToBuffer(pad.id, 0.9, preset, sr, rr));
        const [hL, hR] = hitCache.get(key);
        if (pad.id === 'ohat') {
          if (!ohatL) { ohatL = new Float32Array(n); ohatR = new Float32Array(n); }
          tailEnd = Math.max(tailEnd, Math.min(n, s0 + hL.length));
        }
        const dstL = pad.id === 'ohat' ? ohatL : L;
        const dstR = pad.id === 'ohat' ? ohatR : R;
        for (let i = 0; i < hL.length && s0 + i < n; i++) {
          dstL[s0 + i] += hL[i] * vel;
          dstR[s0 + i] += hR[i] * vel;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      L[i] = Math.tanh(L[i] + (ohatL ? ohatL[i] : 0));
      R[i] = Math.tanh(R[i] + (ohatR ? ohatR[i] : 0));
    }
    return [L, R];
  }

  // Instant Live Audition on Web Audio Context
  function playLiveNote(ctx, instId, preset, midiPitch, durSec, vel) {
    if (!ctx) return;
    const [L, R] = synthInstrumentNoteToBuffer(instId, preset, midiPitch, durSec || 0.45, vel || 0.85, ctx.sampleRate);
    const buf = ctx.createBuffer(2, L.length, ctx.sampleRate);
    buf.getChannelData(0).set(L);
    buf.getChannelData(1).set(R);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    return src;
  }

  function playLiveDrumPad(ctx, padId, preset, vel) {
    if (!ctx) return;
    const [L, R] = synthDrumHitToBuffer(padId, vel || 0.9, preset, ctx.sampleRate);
    const buf = ctx.createBuffer(2, L.length, ctx.sampleRate);
    buf.getChannelData(0).set(L);
    buf.getChannelData(1).set(R);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
  }

  // PHASE 06: Quantize, Humanize, and Standard MIDI File (SMF Type-0 .mid) Export
  function quantizeMidiNotes(notes, gridBeats = 0.5) {
    const g = Math.max(0.125, Math.min(4, Number(gridBeats) || 0.5));
    return (notes || []).map((n) => ({
      ...n,
      startBeat: Number((Math.max(0, Math.round(n.startBeat / g) * g)).toFixed(4)),
      durBeat: Number(Math.max(g, Math.round((n.durBeat || g) / g) * g).toFixed(4)),
    }));
  }

  function humanizeMidiNotes(notes, seed = 0x517cc1b7) {
    let rng = (seed >>> 0) || 1;
    const nextSigned = () => {
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
      return ((rng >>> 0) / 2147483648) - 1; // [-1, +1]
    };
    return (notes || []).map((n) => {
      const dt = nextSigned() * 0.035; // subtle ±17ms @ 120 BPM musical groove
      const dv = nextSigned() * 0.09;  // ±9% natural velocity variation
      return {
        ...n,
        startBeat: Number(Math.max(0, Math.min(15.75, (n.startBeat || 0) + dt)).toFixed(4)),
        vel: Number(Math.max(0.18, Math.min(1.0, (n.vel ?? 0.85) + dv)).toFixed(3)),
      };
    });
  }

  function writeVlq(out, val) {
    let v = Math.max(0, Math.round(val));
    const stack = [v & 0x7f];
    v >>>= 7;
    while (v > 0) {
      stack.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    for (let i = stack.length - 1; i >= 0; i--) out.push(stack[i]);
  }

  function exportMidiFileBytes(notes, bpm = 120) {
    const tpqn = 480;
    const usPerBeat = Math.max(100000, Math.min(2000000, Math.round(60000000 / Math.max(30, Math.min(300, bpm || 120)))));
    const events = [];
    for (const n of (notes || [])) {
      const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
      const vel = Math.max(1, Math.min(127, Math.round((n.vel ?? 0.85) * 127)));
      const tOn = Math.max(0, Math.round((n.startBeat || 0) * tpqn));
      const tOff = Math.max(tOn + 24, Math.round(((n.startBeat || 0) + (n.durBeat || 0.5)) * tpqn));
      events.push({ tick: tOn, order: 1, bytes: [0x90, pitch, vel] });
      events.push({ tick: tOff, order: 0, bytes: [0x80, pitch, 0x00] });
    }
    events.sort((a, b) => (a.tick - b.tick) || (a.order - b.order));

    const trk = [];
    // Tempo Meta Event at tick 0: FF 51 03 tt tt tt
    trk.push(0x00, 0xff, 0x51, 0x03, (usPerBeat >>> 16) & 0xff, (usPerBeat >>> 8) & 0xff, usPerBeat & 0xff);
    // Track Name Meta Event
    const nameStr = 'MASTER STUDIO DAW MIDI';
    trk.push(0x00, 0xff, 0x03, nameStr.length);
    for (let i = 0; i < nameStr.length; i++) trk.push(nameStr.charCodeAt(i));

    let prevTick = 0;
    for (const ev of events) {
      writeVlq(trk, ev.tick - prevTick);
      prevTick = ev.tick;
      for (const b of ev.bytes) trk.push(b);
    }
    // End of Track Meta Event: FF 2F 00
    trk.push(0x00, 0xff, 0x2f, 0x00);

    const out = new Uint8Array(14 + 8 + trk.length);
    const dv = new DataView(out.buffer);
    // MThd
    out.set([0x4d, 0x54, 0x68, 0x64], 0);
    dv.setUint32(4, 6, false);
    dv.setUint16(8, 0, false);    // Format 0
    dv.setUint16(10, 1, false);   // 1 track
    dv.setUint16(12, tpqn, false);
    // MTrk
    out.set([0x4d, 0x54, 0x72, 0x6b], 14);
    dv.setUint32(18, trk.length, false);
    out.set(trk, 22);
    return out;
  }

  function exportMidiFileBlob(notes, bpm = 120) {
    return new Blob([exportMidiFileBytes(notes, bpm)], { type: 'audio/midi' });
  }

  root.MS_SYNTH = {
    INSTRUMENTS, sharedPreset,
    DRUM_PADS,
    DRUM_PATTERNS,
    createDefaultMidiNotes,
    initSampleBank,
    ensureBankLoaded,
    ensureInstrumentReady,
    getSampleBankStatus,
    synthInstrumentNoteToBuffer,
    synthDrumHitToBuffer,
    renderMidiSequence,
    renderDrumPattern,
    playLiveNote,
    playLiveDrumPad,
    quantizeMidiNotes,
    humanizeMidiNotes,
    exportMidiFileBytes,
    exportMidiFileBlob,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
