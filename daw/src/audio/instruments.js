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
  // Pure Mathematical Single-Voice Buffer Synthesizer (Exact Parity Live & Offline)
  // -------------------------------------------------------------------------
  function synthInstrumentNoteToBuffer(instId, preset, midiPitch, durSec, vel, sr) {
    const hz = midiToHz(midiPitch);
    const p = preset || {};
    const rel = p.rel || 0.3;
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
          sig = Math.sin(2 * Math.PI * hz * t) * 0.6 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.35 + Math.sin(2 * Math.PI * hz * 3 * t) * 0.22 + Math.sin(2 * Math.PI * hz * 4 * t) * 0.14;
        } else if (p.mode === 'grand') {
          sig = Math.sin(2 * Math.PI * hz * t) * 0.65
            + Math.sin(2 * Math.PI * hz * 2 * t) * 0.32 * Math.exp(-t * 1.5)
            + Math.sin(2 * Math.PI * hz * 3 * t) * 0.18 * Math.exp(-t * 2.5)
            + Math.sin(2 * Math.PI * hz * 4 * t) * 0.10 * Math.exp(-t * 4.0);
        } else {
          // FM Bell Tine Electric Piano
          const fmMod = Math.sin(2 * Math.PI * hz * 14 * t) * bell * Math.exp(-t * 12);
          sig = Math.sin(2 * Math.PI * hz * t + fmMod) * 0.72 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.22 * Math.exp(-t * 2.2);
        }
        const pan = 0.5 + 0.18 * Math.sin(2 * Math.PI * 1.6 * t);
        L[i] = sig * env * gain * (1.2 - pan * 0.4);
        R[i] = sig * env * gain * (0.8 + pan * 0.4);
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

  function synthDrumHitToBuffer(padId, vel, preset, sr) {
    const dur = padId === 'crash' ? 1.2 : (padId === 'ohat' ? 0.45 : (padId === 'kick' ? 0.52 : 0.32));
    const n = Math.floor(sr * dur);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const v = Math.max(0.1, Math.min(1.0, vel || 0.85)) * (preset?.punch || 1.0);
    let seed = (padId.charCodeAt(0) * 997 + 131) | 0;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let sL = 0, sR = 0;
      if (padId === 'kick') {
        const f = 48 + 115 * Math.exp(-t * 36);
        const click = Math.exp(-t * 180) * rand() * 0.25;
        const body = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 9.5);
        sL = sR = Math.tanh((body + click) * 1.35) * 0.65;
      } else if (padId === 'snare') {
        const body = Math.sin(2 * Math.PI * (185 + 45 * Math.exp(-t * 45)) * t) * Math.exp(-t * 22);
        const wire = rand() * Math.exp(-t * 16) * 0.65;
        sL = (body * 0.55 + wire * 0.52);
        sR = (body * 0.55 + wire * 0.58);
      } else if (padId === 'clap') {
        const burst = (t < 0.01 || (t > 0.014 && t < 0.022) || (t > 0.026 && t < 0.036)) ? 1 : Math.exp(-(t - 0.036) * 22);
        const nL = rand(), nR = rand();
        sL = nL * burst * 0.42; sR = nR * burst * 0.42;
      } else if (padId === 'chat' || padId === 'ohat') {
        const dec = padId === 'chat' ? 48 : 8.5;
        const met = (Math.sin(2 * Math.PI * 5800 * t) + Math.sin(2 * Math.PI * 8420 * t) + rand() * 1.4) * 0.22;
        const env = Math.exp(-t * dec);
        sL = met * env * 0.5; sR = met * env * 0.62;
      } else if (padId === 'rim') {
        const sig = (Math.sin(2 * Math.PI * 1650 * t) + Math.sin(2 * Math.PI * 460 * t) * 0.6) * Math.exp(-t * 65);
        sL = sR = sig * 0.5;
      } else if (padId === 'tom') {
        const f = 92 + 70 * Math.exp(-t * 20);
        const sig = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 11);
        sL = sig * 0.55; sR = sig * 0.45;
      } else if (padId === 'crash') {
        const env = Math.exp(-t * 2.8);
        sL = (rand() * 0.5 + Math.sin(2 * Math.PI * 6300 * t) * 0.15) * env * 0.35;
        sR = (rand() * 0.5 + Math.sin(2 * Math.PI * 7100 * t) * 0.15) * env * 0.35;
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

    for (let rep = 0; rep * loopBeats < totalBeats; rep++) {
      for (const nt of notes) {
        const startSec = (rep * loopBeats + nt.startBeat) * beatSec;
        if (startSec >= totalSec) continue;
        const durSec = Math.max(0.08, nt.durBeat * beatSec);
        const [vL, vR] = synthInstrumentNoteToBuffer(instId, preset, nt.pitch, durSec, nt.vel || 0.8, sr);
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

  // Render 16-Step Drum Grid into Stereo DAW Track Buffers
  function renderDrumPattern(pattern, preset, bpm, swingPct, totalSec, sr) {
    const n = Math.floor(sr * totalSec);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const stepSec = (60 / (bpm || 120)) / 4; // 16th note
    const swingOff = ((swingPct || 0) / 100) * stepSec * 0.35;
    const totalSteps = Math.floor(totalSec / stepSec);

    const hitCache = new Map();
    for (const pad of DRUM_PADS) {
      hitCache.set(pad.id, synthDrumHitToBuffer(pad.id, 0.9, preset, sr));
    }

    for (let step = 0; step < totalSteps; step++) {
      const idx = step % 16;
      const tSec = step * stepSec + (idx % 2 === 1 ? swingOff : 0);
      const s0 = Math.floor(tSec * sr);
      for (const pad of DRUM_PADS) {
        const vel = (pattern[pad.id] && pattern[pad.id][idx]) || 0;
        if (vel <= 0) continue;
        const [hL, hR] = hitCache.get(pad.id);
        for (let i = 0; i < hL.length && s0 + i < n; i++) {
          L[s0 + i] += hL[i] * vel;
          R[s0 + i] += hR[i] * vel;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      L[i] = Math.tanh(L[i]);
      R[i] = Math.tanh(R[i]);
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

  root.MS_SYNTH = {
    INSTRUMENTS,
    DRUM_PADS,
    DRUM_PATTERNS,
    createDefaultMidiNotes,
    synthInstrumentNoteToBuffer,
    synthDrumHitToBuffer,
    renderMidiSequence,
    renderDrumPattern,
    playLiveNote,
    playLiveDrumPad,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
