/**
 * MASTER STUDIO Next-Gen AI DAW — Vocal Pitch (YIN), Song Section & Lyric Engine
 * 100% Local On-Device Audio Intelligence:
 *   1. YIN / Normalized Difference F0 Pitch Tracker (80 Hz - 1100 Hz, parabolic interpolation)
 *   2. Key/Scale-Aware Pitch Deviation Diagnosis & Windowed Resampling Pitch Correction
 *   3. Song Section Energy Segmentation (INTRO / VERSE / CHORUS / OUTRO)
 *   4. Vocal Phrase Onset Slicer + Optional On-Demand Local Whisper WebGPU/WASM Adapter
 *
 * PROTECTED AUDIO CORE: Pure DSP mathematics (zero external commercial brands).
 */
(function (root) {
  'use strict';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const SCALES = {
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
  };

  const hzToMidi = (hz) => 69 + 12 * Math.log2(Math.max(1e-6, hz) / 440);
  const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const midiToName = (m) => {
    const r = Math.round(m);
    return NOTE_NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
  };

  function nearestScaleMidi(midiFloat, rootKey, scaleType) {
    const allowed = SCALES[scaleType] || SCALES.chromatic;
    const base = Math.floor(midiFloat);
    let best = Math.round(midiFloat);
    let bestDist = 999;
    for (let cand = base - 2; cand <= base + 3; cand++) {
      const pc = (((cand - rootKey) % 12) + 12) % 12;
      if (allowed.includes(pc)) {
        const d = Math.abs(cand - midiFloat);
        if (d < bestDist) { bestDist = d; best = cand; }
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // 1. YIN Fundamental Pitch (F0) Detector (de Cheveigné & Kawahara, 2002)
  // -------------------------------------------------------------------------
  function yinFramePitch(frame, sr, minHz, maxHz) {
    const W = Math.floor(frame.length / 2);
    const tauMin = Math.max(2, Math.floor(sr / (maxHz || 1100)));
    const tauMax = Math.min(W - 2, Math.floor(sr / (minHz || 80)));

    // Energy gate
    let energy = 0;
    for (let i = 0; i < frame.length; i++) energy += frame[i] * frame[i];
    const rms = Math.sqrt(energy / frame.length);
    if (rms < 0.012) return null;

    // Difference function d(tau)
    const d = new Float32Array(tauMax + 2);
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      let sum = 0;
      for (let j = 0; j < W; j++) {
        const diff = frame[j] - frame[j + tau];
        sum += diff * diff;
      }
      d[tau] = sum;
    }

    // Cumulative Mean Normalized Difference Function (CMNDF)
    const cmnd = new Float32Array(tauMax + 2);
    cmnd[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      runningSum += d[tau];
      cmnd[tau] = runningSum > 1e-12 ? (d[tau] * tau) / runningSum : 1;
    }

    // Absolute threshold search (0.16)
    const thresh = 0.16;
    let tauEst = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmnd[tau] < thresh) {
        while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    if (tauEst < 0) {
      // Fallback global minimum if voiced confidence is still good (< 0.28)
      let minV = 1;
      for (let tau = tauMin; tau <= tauMax; tau++) {
        if (cmnd[tau] < minV) { minV = cmnd[tau]; tauEst = tau; }
      }
      if (minV > 0.28 || tauEst < tauMin) return null;
    }

    // Parabolic interpolation around tauEst for sub-sample cent accuracy
    const s0 = cmnd[Math.max(1, tauEst - 1)];
    const s1 = cmnd[tauEst];
    const s2 = cmnd[Math.min(tauMax + 1, tauEst + 1)];
    const denom = 2 * (2 * s1 - s2 - s0);
    const betterTau = Math.abs(denom) > 1e-9 ? tauEst + (s2 - s0) / denom : tauEst;
    const hz = sr / Math.max(1, betterTau);
    return { hz, confidence: Number((1 - cmnd[tauEst]).toFixed(3)), rms };
  }

  function analyzeTrackPitch(L, R, sr, rootKey, scaleType) {
    const rk = rootKey || 0; // 0 = C
    const sc = scaleType || 'major';
    const frameLen = Math.min(2048, Math.pow(2, Math.floor(Math.log2(sr * 0.042))));
    const hop = Math.floor(sr * 0.05); // 50ms hop (20 frames/sec)
    const mono = new Float32Array(frameLen);
    const frames = [];
    let offPitchCount = 0;
    let absCentsSum = 0;

    for (let start = 0; start + frameLen <= L.length; start += hop) {
      for (let i = 0; i < frameLen; i++) {
        mono[i] = 0.5 * (L[start + i] + (R ? R[start + i] : L[start + i]));
      }
      const res = yinFramePitch(mono, sr, 80, 1100);
      const tSec = Number((start / sr).toFixed(3));
      if (res) {
        const midiFloat = hzToMidi(res.hz);
        const targetMidi = nearestScaleMidi(midiFloat, rk, sc);
        const centsError = Number(((midiFloat - targetMidi) * 100).toFixed(1));
        const isOff = Math.abs(centsError) > 18;
        if (isOff) offPitchCount++;
        absCentsSum += Math.abs(centsError);
        frames.push({
          t: tSec,
          hz: Number(res.hz.toFixed(2)),
          midi: Number(midiFloat.toFixed(2)),
          targetMidi,
          note: midiToName(targetMidi),
          cents: centsError,
          conf: res.confidence,
          isOff,
        });
      }
    }

    const avgAbsCents = frames.length ? Number((absCentsSum / frames.length).toFixed(1)) : 0;
    const offRegions = [];
    for (const f of frames) {
      if (!f.isOff) continue;
      const prev = offRegions[offRegions.length - 1];
      if (prev && f.t - prev.end <= 0.16) {
        prev.end = f.t;
        if (Math.abs(f.cents) > Math.abs(prev.peakCents)) prev.peakCents = f.cents;
      } else {
        offRegions.push({ start: f.t, end: f.t + 0.05, note: f.note, peakCents: f.cents });
      }
    }

    return {
      voiced_frames: frames.length,
      off_pitch_frames: offPitchCount,
      avg_abs_cents: avgAbsCents,
      root_key: NOTE_NAMES[rk % 12],
      scale: sc,
      off_regions: offRegions.slice(0, 12),
      frames,
    };
  }

  // True TD-PSOLA (Time-Domain Pitch-Synchronous Overlap-Add) Scale Pitch Correction
  // Shifts F0 cleanly to the nearest scale note while keeping exact note timing locked!
  function applyScalePitchCorrection(L, R, sr, rootKey, scaleType, strength) {
    const amt = Math.max(0, Math.min(1, strength === undefined ? 0.9 : strength));
    const n = L.length;
    const outL = new Float32Array(n);
    const outR = new Float32Array(n);
    const weight = new Float32Array(n);

    // 1. Analyze pitch track every 20 ms
    const anaLen = 2048;
    const anaHop = Math.floor(sr * 0.02);
    const mono = new Float32Array(anaLen);
    const pitchMap = [];
    for (let pos = 0; pos + anaLen <= n; pos += anaHop) {
      for (let i = 0; i < anaLen; i++) mono[i] = 0.5 * (L[pos + i] + R[pos + i]);
      const est = yinFramePitch(mono, sr, 80, 1100);
      if (est) {
        const mf = hzToMidi(est.hz);
        const tgt = nearestScaleMidi(mf, rootKey || 0, scaleType || 'major');
        const diffSemis = (tgt - mf) * amt;
        const tgtHz = Math.abs(diffSemis) > 0.04 && Math.abs(diffSemis) < 2.0
          ? est.hz * Math.pow(2, diffSemis / 12)
          : est.hz;
        pitchMap.push({ pos: pos + anaLen / 2, hz: est.hz, tgtHz });
      } else {
        pitchMap.push({ pos: pos + anaLen / 2, hz: 0, tgtHz: 0 });
      }
    }

    function lookupPitch(sampleIdx) {
      if (!pitchMap.length) return { hz: 0, tgtHz: 0 };
      const idx = Math.max(0, Math.min(pitchMap.length - 1, Math.round((sampleIdx - anaLen / 2) / anaHop)));
      return pitchMap[idx];
    }

    // 2. Pitch-Synchronous Analysis Marks -> Synthesis Marks TD-PSOLA
    let synthPos = 0;
    let lastAnaMark = 0;
    while (synthPos < n) {
      const p = lookupPitch(synthPos);
      if (!p.hz || Math.abs(p.tgtHz - p.hz) < 0.3) {
        // Unvoiced or already in tune: pass through cleanly with 10ms overlap grain
        const gHalf = Math.floor(sr * 0.008);
        for (let k = -gHalf; k <= gHalf; k++) {
          const dst = Math.round(synthPos) + k;
          if (dst < 0 || dst >= n) continue;
          const w = 0.5 * (1 + Math.cos((Math.PI * k) / gHalf));
          outL[dst] += L[dst] * w;
          outR[dst] += R[dst] * w;
          weight[dst] += w;
        }
        synthPos += gHalf;
        lastAnaMark = synthPos;
        continue;
      }

      const T0 = sr / p.hz;        // original period (samples)
      const T1 = sr / p.tgtHz;     // target corrected period (samples)
      const halfWin = Math.max(16, Math.round(T0));

      // Lock analysis mark to nearest positive waveform peak near synthPos (phase-coherent!)
      let anaCenter = Math.round(synthPos);
      const searchRad = Math.max(4, Math.floor(T0 * 0.5));
      let bestPeak = -1e9, bestIdx = anaCenter;
      for (let s = Math.max(0, anaCenter - searchRad); s <= Math.min(n - 1, anaCenter + searchRad); s++) {
        const m = 0.5 * (L[s] + R[s]);
        if (m > bestPeak) { bestPeak = m; bestIdx = s; }
      }
      // Keep analysis mark monotonically near synthPos
      if (Math.abs(bestIdx - lastAnaMark) < T0 * 1.8) anaCenter = bestIdx;
      lastAnaMark = anaCenter;

      // Overlap-add Hann-windowed 2*T0 grain centered at synthPos
      const dstCenter = Math.round(synthPos);
      for (let k = -halfWin; k <= halfWin; k++) {
        const src = anaCenter + k;
        const dst = dstCenter + k;
        if (src < 0 || src >= n || dst < 0 || dst >= n) continue;
        const w = 0.5 * (1 + Math.cos((Math.PI * k) / halfWin));
        outL[dst] += L[src] * w;
        outR[dst] += R[src] * w;
        weight[dst] += w;
      }
      synthPos += T1;
    }

    for (let i = 0; i < n; i++) {
      if (weight[i] > 1e-4) {
        outL[i] /= weight[i];
        outR[i] /= weight[i];
      } else {
        outL[i] = L[i];
        outR[i] = R[i];
      }
    }
    return [outL, outR];
  }

  // -------------------------------------------------------------------------
  // 2. Song Section Energy Segmentation (INTRO / VERSE / CHORUS / OUTRO)
  // -------------------------------------------------------------------------
  function detectSongSections(L, R, sr) {
    const dur = L.length / sr;
    const blockSec = Math.max(1.0, Math.min(2.0, dur / 8));
    const blockN = Math.floor(sr * blockSec);
    const blocks = [];
    let maxDb = -60, minDb = 0;

    for (let start = 0; start + blockN <= L.length; start += blockN) {
      let sq = 0;
      for (let i = start; i < start + blockN; i++) {
        const l = L[i], r = R[i];
        sq += 0.5 * (l * l + r * r);
      }
      const db = 10 * Math.log10(Math.max(1e-10, sq / blockN));
      if (db > maxDb) maxDb = db;
      if (db < minDb) minDb = db;
      blocks.push({ start: Number((start / sr).toFixed(2)), end: Number(((start + blockN) / sr).toFixed(2)), db: Number(db.toFixed(2)) });
    }
    if (!blocks.length) return [];

    // Use the audible median. Long rests must not turn every active block into a chorus.
    const audible=blocks.map(x=>x.db).filter(x=>x>maxDb-30).sort((a,b)=>a-b);
    const median=audible[Math.floor(audible.length/2)] ?? maxDb;
    const merged=[];
    let high=false;
    for (let i=0;i<blocks.length;i++){
      const x=blocks[i];
      high=x.db>median+(high?0.35:1.2);
      const label=high?'CHORUS':'VERSE';
      const prev=merged[merged.length-1];
      if(prev && prev.label===label){
        prev.avgDb=(prev.avgDb*(prev.end-prev.start)+x.db*(x.end-x.start))/(x.end-prev.start);
        prev.end=x.end;
      } else merged.push({label,start:x.start,end:x.end,avgDb:x.db});
    }
    // Absorb isolated two-second jumps, retaining true quiet bookends.
    for(let i=1;i+1<merged.length;){
      const a=merged[i-1],x=merged[i],b=merged[i+1];
      if(x.end-x.start<3 && a.label===b.label){
        a.avgDb=(a.avgDb*(a.end-a.start)+x.avgDb*(x.end-x.start)+b.avgDb*(b.end-b.start))/(b.end-a.start);
        a.end=b.end;
        merged.splice(i,2);
      } else i++;
    }
    if(merged.length===1) merged[0].label='FULL';
    else {
      if(merged[0].avgDb<median-3) merged[0].label='INTRO';
      if(merged.at(-1).avgDb<median-3) merged.at(-1).label='OUTRO';
    }
    merged.at(-1).end=dur;
    for(const x of merged){
      x.avgDb=+x.avgDb.toFixed(2);
      x.energyNorm=+Math.max(0,Math.min(1,(x.avgDb-minDb)/Math.max(1,maxDb-minDb))).toFixed(2);
    }
    return merged;
  }

  // -------------------------------------------------------------------------
  // 3. Vocal Phrase Onset Slicer + Optional On-Demand Local Whisper Pipeline
  // -------------------------------------------------------------------------
  function sliceVocalPhrases(L, R, sr) {
    const winN = Math.floor(sr * 0.1); // 100ms RMS frames
    const rmsArr = [];
    let peak = 1e-6;
    for (let s = 0; s + winN <= L.length; s += winN) {
      let sq = 0;
      for (let i = s; i < s + winN; i++) {
        const m = 0.5 * (L[i] + (R ? R[i] : L[i]));
        sq += m * m;
      }
      const r = Math.sqrt(sq / winN);
      if (r > peak) peak = r;
      rmsArr.push(r);
    }
    const thresh = peak * 0.22;
    const phrases = [];
    let inPhrase = false, pStart = 0;
    for (let i = 0; i < rmsArr.length; i++) {
      const active = rmsArr[i] >= thresh;
      if (active && !inPhrase) { inPhrase = true; pStart = i * 0.1; }
      else if (!active && inPhrase) {
        const pEnd = i * 0.1;
        if (pEnd - pStart >= 0.45) {
          phrases.push({ id: 'ph_' + phrases.length, start: Number(pStart.toFixed(2)), end: Number(pEnd.toFixed(2)), text: `보컬 구간 #${phrases.length + 1} (${pStart.toFixed(1)}s~${pEnd.toFixed(1)}s)` });
        }
        inPhrase = false;
      }
    }
    if (inPhrase) {
      const pEnd = rmsArr.length * 0.1;
      if (pEnd - pStart >= 0.45) {
        phrases.push({ id: 'ph_' + phrases.length, start: Number(pStart.toFixed(2)), end: Number(pEnd.toFixed(2)), text: `보컬 구간 #${phrases.length + 1} (${pStart.toFixed(1)}s~${pEnd.toFixed(1)}s)` });
      }
    }
    return phrases;
  }

  // Encode 16 kHz mono Float32Array into compact 16-bit PCM WAV bytes for native offline Whisper
  function encodeMono16Wav(L, R, sr) {
    const ratio = (sr || 48000) / 16000;
    const outLen = Math.max(1600, Math.floor(L.length / ratio));
    const dataBytes = outLen * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const v = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); ws(8, 'WAVE');
    ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, 'data'); v.setUint32(40, dataBytes, true);
    const rad = Math.max(1, Math.floor(ratio * 0.5));
    let off = 44;
    for (let i = 0; i < outLen; i++) {
      const c = i * ratio;
      const lo = Math.max(0, Math.floor(c) - rad);
      const hi = Math.min(L.length - 1, Math.ceil(c) + rad);
      let acc = 0, cnt = 0;
      for (let j = lo; j <= hi; j++) {
        acc += 0.5 * (L[j] + (R ? R[j] : L[j]));
        cnt++;
      }
      const s = Math.max(-1, Math.min(1, cnt ? acc / cnt : 0));
      v.setInt16(off, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
      off += 2;
    }
    return new Uint8Array(buf);
  }

  // Offline Native Apple Silicon Whisper (KRONIX PRO Desktop) + Optional Browser WASM Fallback
  let _whisperPipe = null;
  async function runOnDemandLocalWhisper(L, R, sr, onProgress, lang) {
    if (typeof window === 'undefined') throw new Error('Browser environment required for on-device Whisper');
    // 1. KRONIX PRO Desktop: 100% offline native bundled Whisper Base (ggml-base.bin · 141 MB)
    if (window.KRONIX_PRO && typeof window.KRONIX_PRO.transcribeWav === 'function') {
      if (onProgress) onProgress('내장 오프라인 Whisper Base AI(141MB)로 보컬 가사 분석 중...');
      const wav16k = encodeMono16Wav(L, R, sr);
      const out = await window.KRONIX_PRO.transcribeWav(wav16k, lang || 'auto');
      if (out && out.ok && Array.isArray(out.segments)) {
        if (onProgress) onProgress(`오프라인 Whisper 완료 (감지 언어: ${out.language || 'auto'} · ${out.segments.length}구간)`);
        return out.segments
          .filter((c) => c && c.text && c.text.trim())
          .map((c, idx) => ({
            id: 'wh_' + Date.now() + '_' + idx,
            start: Number((c.start || 0).toFixed(2)),
            end: Number((c.end || (c.start || 0) + 2.0).toFixed(2)),
            text: c.text.trim(),
          }));
      }
      throw new Error((out && out.error) || '오프라인 Whisper 실행 오류');
    }
    // 2. Lightweight Web DAW fallback: On-Demand Browser WASM/WebGPU
    if (onProgress) onProgress('로컬 음성 인식 엔진 초기화 중 (최초 1회 다운로드, 이후 캐시 무료)...');
    const mod = await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2');
    mod.env.allowLocalModels = false;
    if (!_whisperPipe) {
      _whisperPipe = await mod.pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
        progress_callback: (p) => {
          if (onProgress && p && p.status) {
            const pct = p.progress ? ` ${Math.round(p.progress)}%` : '';
            onProgress(`로컬 모델 준비 중: ${p.status}${pct}`);
          }
        },
      });
    }
    // Downsample stereo to 16 kHz mono Float32Array for Whisper
    const ratio = sr / 16000;
    const outLen = Math.floor(L.length / ratio);
    const mono16 = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const s = Math.min(L.length - 1, Math.floor(i * ratio));
      mono16[i] = 0.5 * (L[s] + (R ? R[s] : L[s]));
    }
    if (onProgress) onProgress('기기 내 로컬 AI가 보컬 가사를 받아쓰는 중...');
    const res = await _whisperPipe(mono16, { return_timestamps: true, chunk_length_s: 20, stride_length_s: 4 });
    const chunks = Array.isArray(res?.chunks) ? res.chunks : [];
    return chunks
      .filter((c) => c.text && c.text.trim())
      .map((c, idx) => ({
        id: 'wh_' + Date.now() + '_' + idx,
        start: Number((c.timestamp?.[0] || 0).toFixed(2)),
        end: Number((c.timestamp?.[1] || (c.timestamp?.[0] || 0) + 2.5).toFixed(2)),
        text: c.text.trim(),
      }));
  }

  root.MS_PITCH_LYRIC = {
    NOTE_NAMES,
    SCALES,
    hzToMidi,
    midiToHz,
    midiToName,
    analyzeTrackPitch,
    applyScalePitchCorrection,
    detectSongSections,
    sliceVocalPhrases,
    runOnDemandLocalWhisper,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
