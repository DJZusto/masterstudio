/**
 * MASTER STUDIO® RESTORATION LAB — WebGPU 4-Stem Neural Separator (HTDemucs ONNX)
 *
 * Local browser-only 4-stem source separation (Drums / Bass / Other / Vocals)
 * powered by ONNX Runtime Web (WebGPU EP, automatic FP16 vs FP32 selection)
 * with persistent Cache API storage (download once, instant local reuse).
 *
 * Key guarantees:
 *  - Zero server audio upload: 100% runs inside the user's browser GPU.
 *  - Exact STFT/iSTFT contract matching HTDemucs hybrid ONNX (N=4096, hop=1024, 44.1 kHz, 7.8s chunks).
 *  - Automatic sample-rate adaptation (44.1 / 48 / 96 kHz -> 44.1 kHz -> exact original SR & length).
 *  - Exact Residual Conservation: `other += original - (drums + bass + other + vocals)`
 *    so the 4 stems ALWAYS sum bit-accurately back to the original audio before DAW remixing!
 *  - MIT code license (HTDemucs ONNX weights fetched on user opt-in from Hugging Face CDN).
 */

import { detectRuntimeCapabilities } from './capability-detector.mjs';

export const HTDEMUCS_CONFIG = Object.freeze({
  SAMPLE_RATE: 44100,
  FFT_SIZE: 4096,
  HOP_SIZE: 1024,
  TRAINING_SAMPLES: 343980, // 7.8s @ 44.1 kHz
  MODEL_SPEC_BINS: 2048,
  MODEL_SPEC_FRAMES: 336,
  SEGMENT_OVERLAP: 0.25,
  TRACKS: ['drums', 'bass', 'other', 'vocals'],
  CACHE_NAME: 'masterstudio-neural-4stem-v1',
  MODELS: {
    fp16: {
      id: 'htdemucs-fp16-webgpu',
      label: 'HTDemucs 4-Stem FP16 (WebGPU)',
      url: 'https://huggingface.co/kreiners/htdemucs-fp16-web-onnx/resolve/main/htdemucs_fp16.onnx',
      approxMb: 88,
      requiresF16: true,
    },
    fp32: {
      id: 'htdemucs-fp32-webgpu',
      label: 'HTDemucs 4-Stem FP32 (WebGPU)',
      url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx',
      approxMb: 172,
      requiresF16: false,
    },
  },
});

const {
  SAMPLE_RATE, FFT_SIZE, HOP_SIZE, TRAINING_SAMPLES,
  MODEL_SPEC_BINS, MODEL_SPEC_FRAMES, SEGMENT_OVERLAP, TRACKS, CACHE_NAME,
} = HTDEMUCS_CONFIG;

// --- Fast Cached Radix-2 FFT / iFFT & Periodic Hann STFT (normalized=True, matches torch.stft) ---
let _fftTw = null, _ifftTw = null, _hann4096 = null, _bitRev4096 = null;

function ensureFftTables() {
  if (_fftTw) return;
  const n = FFT_SIZE;
  const half = n >> 1;
  const fr = new Float32Array(half), fi = new Float32Array(half);
  const ir = new Float32Array(half), ii = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    const a = (-2 * Math.PI * k) / n;
    fr[k] = Math.cos(a);
    fi[k] = Math.sin(a);
    ir[k] = fr[k];
    ii[k] = -fi[k];
  }
  _fftTw = { re: fr, im: fi };
  _ifftTw = { re: ir, im: ii };

  _hann4096 = new Float32Array(n);
  for (let i = 0; i < n; i++) _hann4096[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));

  _bitRev4096 = new Uint16Array(n);
  const bits = 12; // log2(4096)
  for (let i = 0; i < n; i++) {
    let x = i, r = 0;
    for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; }
    _bitRev4096[i] = r;
  }
}

function fft4096(reOut, imOut, reIn) {
  const n = FFT_SIZE;
  const tw = _fftTw;
  const rev = _bitRev4096;
  for (let i = 0; i < n; i++) {
    reOut[i] = reIn[rev[i]];
    imOut[i] = 0;
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const tr = tw.re[k], ti = tw.im[k];
        const a = i + j, b = a + half;
        const er = reOut[a], ei = imOut[a];
        const or = reOut[b] * tr - imOut[b] * ti;
        const oi = reOut[b] * ti + imOut[b] * tr;
        reOut[a] = er + or; imOut[a] = ei + oi;
        reOut[b] = er - or; imOut[b] = ei - oi;
      }
    }
  }
}

function ifft4096(reOut, imOut, reIn, imIn) {
  const n = FFT_SIZE;
  const tw = _ifftTw;
  const rev = _bitRev4096;
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    reOut[i] = reIn[j];
    imOut[i] = imIn[j];
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const tr = tw.re[k], ti = tw.im[k];
        const a = i + j, b = a + half;
        const er = reOut[a], ei = imOut[a];
        const or = reOut[b] * tr - imOut[b] * ti;
        const oi = reOut[b] * ti + imOut[b] * tr;
        reOut[a] = er + or; imOut[a] = ei + oi;
        reOut[b] = er - or; imOut[b] = ei - oi;
      }
    }
  }
  const inv = 1 / n;
  for (let i = 0; i < n; i++) { reOut[i] *= inv; imOut[i] *= inv; }
}

function reflectPad(sig, padL, padR) {
  const len = sig.length;
  const out = new Float32Array(padL + len + padR);
  for (let i = 0; i < padL; i++) out[i] = sig[Math.min(padL - i, len - 1)];
  out.set(sig, padL);
  for (let i = 0; i < padR; i++) out[padL + len + i] = sig[Math.max(0, len - 2 - i)];
  return out;
}

function stft4096(sig) {
  ensureFftTables();
  const numFrames = Math.floor((sig.length - FFT_SIZE) / HOP_SIZE) + 1;
  const numBins = (FFT_SIZE >> 1) + 1; // 2049
  const win = _hann4096;
  const scale = 1 / Math.sqrt(FFT_SIZE);
  const specRe = new Float32Array(numFrames * numBins);
  const specIm = new Float32Array(numFrames * numBins);
  const fRe = new Float32Array(FFT_SIZE);
  const fIm = new Float32Array(FFT_SIZE);
  const wFrame = new Float32Array(FFT_SIZE);
  for (let fr = 0; fr < numFrames; fr++) {
    const start = fr * HOP_SIZE;
    for (let i = 0; i < FFT_SIZE; i++) wFrame[i] = sig[start + i] * win[i];
    fft4096(fRe, fIm, wFrame);
    const off = fr * numBins;
    for (let k = 0; k < numBins; k++) {
      specRe[off + k] = fRe[k] * scale;
      specIm[off + k] = fIm[k] * scale;
    }
  }
  return { re: specRe, im: specIm, numFrames, numBins };
}

function istft4096(specRe, specIm, numFrames, numBins, outLen) {
  ensureFftTables();
  const len = outLen || (numFrames - 1) * HOP_SIZE + FFT_SIZE;
  const out = new Float32Array(len);
  const wSum = new Float32Array(len);
  const win = _hann4096;
  const scale = Math.sqrt(FFT_SIZE);
  const fullRe = new Float32Array(FFT_SIZE);
  const fullIm = new Float32Array(FFT_SIZE);
  const oRe = new Float32Array(FFT_SIZE);
  const oIm = new Float32Array(FFT_SIZE);
  for (let fr = 0; fr < numFrames; fr++) {
    fullRe.fill(0);
    fullIm.fill(0);
    const off = fr * numBins;
    for (let k = 0; k < numBins; k++) {
      fullRe[k] = specRe[off + k];
      fullIm[k] = specIm[off + k];
    }
    for (let k = 1; k < numBins - 1; k++) {
      fullRe[FFT_SIZE - k] = fullRe[k];
      fullIm[FFT_SIZE - k] = -fullIm[k];
    }
    ifft4096(oRe, oIm, fullRe, fullIm);
    const start = fr * HOP_SIZE;
    for (let i = 0; i < FFT_SIZE && start + i < len; i++) {
      out[start + i] += oRe[i] * win[i] * scale;
      wSum[start + i] += win[i] * win[i];
    }
  }
  for (let i = 0; i < len; i++) {
    if (wSum[i] > 1e-8) out[i] /= wSum[i];
  }
  return out;
}

export function prepareHTDemucsInput(segLeft, segRight) {
  const inputLen = TRAINING_SAMPLES;
  const padL = new Float32Array(inputLen);
  const padR = new Float32Array(inputLen);
  const copyLen = Math.min(segLeft.length, inputLen);
  padL.set(segLeft.subarray(0, copyLen));
  padR.set(segRight.subarray(0, copyLen));

  const le = Math.ceil(inputLen / HOP_SIZE);
  const pad = Math.floor(HOP_SIZE / 2) * 3;
  const padRight = pad + le * HOP_SIZE - inputLen;
  const cPad = FFT_SIZE >> 1;

  const stftL = stft4096(reflectPad(reflectPad(padL, pad, padRight), cPad, cPad));
  const stftR = stft4096(reflectPad(reflectPad(padR, pad, padRight), cPad, cPad));

  const numBins = MODEL_SPEC_BINS;
  const numFrames = MODEL_SPEC_FRAMES;
  const fOff = 2;
  const magSpec = new Float32Array(4 * numBins * numFrames);
  const plane = numBins * numFrames;

  for (let f = 0; f < numFrames; f++) {
    const sf = f + fOff;
    const baseSrc = sf * stftL.numBins;
    for (let b = 0; b < numBins; b++) {
      const sIdx = baseSrc + b;
      const dIdx = b * numFrames + f;
      magSpec[dIdx] = stftL.re[sIdx];
      magSpec[plane + dIdx] = stftL.im[sIdx];
      magSpec[2 * plane + dIdx] = stftR.re[sIdx];
      magSpec[3 * plane + dIdx] = stftR.im[sIdx];
    }
  }

  const waveform = new Float32Array(2 * inputLen);
  waveform.set(padL, 0);
  waveform.set(padR, inputLen);
  return { waveform, magSpec };
}

function reconstructFreqTrack(freqData, trackIdx, targetLen) {
  const numBins = MODEL_SPEC_BINS;
  const numFrames = MODEL_SPEC_FRAMES;
  const paddedBins = numBins + 1;
  const paddedFrames = numFrames + 4;
  const plane = numBins * numFrames;
  const baseTrack = trackIdx * 4 * plane;

  const lRe = new Float32Array(paddedFrames * paddedBins);
  const lIm = new Float32Array(paddedFrames * paddedBins);
  const rRe = new Float32Array(paddedFrames * paddedBins);
  const rIm = new Float32Array(paddedFrames * paddedBins);

  for (let f = 0; f < numFrames; f++) {
    const dstOff = (f + 2) * paddedBins;
    for (let b = 0; b < numBins; b++) {
      const idx = b * numFrames + f;
      lRe[dstOff + b] = freqData[baseTrack + idx];
      lIm[dstOff + b] = freqData[baseTrack + plane + idx];
      rRe[dstOff + b] = freqData[baseTrack + 2 * plane + idx];
      rIm[dstOff + b] = freqData[baseTrack + 3 * plane + idx];
    }
  }

  const cPad = FFT_SIZE >> 1;
  const pad = Math.floor(HOP_SIZE / 2) * 3;
  const istftLen = (paddedFrames - 1) * HOP_SIZE + FFT_SIZE;
  const lOut = istft4096(lRe, lIm, paddedFrames, paddedBins, istftLen);
  const rOut = istft4096(rRe, rIm, paddedFrames, paddedBins, istftLen);
  const totalOff = cPad + pad;
  return {
    left: lOut.subarray(totalOff, totalOff + targetLen),
    right: rOut.subarray(totalOff, totalOff + targetLen),
  };
}

// High-quality 4-point Catmull-Rom cubic resampler for 48/96 kHz <-> 44.1 kHz adaptation
function resampleChannelCubic(src, srcSr, dstSr, exactDstLen = null) {
  if (srcSr === dstSr && (exactDstLen == null || src.length === exactDstLen)) return src;
  const dstLen = exactDstLen != null ? exactDstLen : Math.max(1, Math.round((src.length * dstSr) / srcSr));
  const dst = new Float32Array(dstLen);
  const ratio = srcSr / dstSr;
  const last = src.length - 1;
  for (let i = 0; i < dstLen; i++) {
    const x = i * ratio;
    const i1 = Math.floor(x);
    const t = x - i1;
    const i0 = i1 > 0 ? i1 - 1 : 0;
    const i2 = i1 < last ? i1 + 1 : last;
    const i3 = i1 + 2 <= last ? i1 + 2 : last;
    const y0 = src[i0], y1 = src[i1], y2 = src[i2], y3 = src[i3];
    const c0 = y1;
    const c1 = 0.5 * (y2 - y0);
    const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    dst[i] = ((c3 * t + c2) * t + c1) * t + c0;
  }
  return dst;
}

export class HTDemucsWebGPUSeparator {
  constructor() {
    this.ort = null;
    this.session = null;
    this.loadedVariant = null;
    this.activeProvider = null;
    this.capabilities = null;
  }

  async _ensureOrt() {
    if (this.ort) return this.ort;
    const ortUrl = new URL('../vendor/ort/ort.webgpu.min.mjs', import.meta.url).href;
    const wasmDir = new URL('../vendor/ort/', import.meta.url).href;
    const mod = await import(ortUrl);
    const ort = mod.default || mod;
    if (ort.env?.wasm) {
      ort.env.wasm.wasmPaths = wasmDir;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
    }
    this.ort = ort;
    return ort;
  }

  async getStatus() {
    if (!this.capabilities) this.capabilities = await detectRuntimeCapabilities();
    const gpuReady = Boolean(this.capabilities?.webgpu?.adapterAvailable);
    const shaderF16 = Boolean(this.capabilities?.webgpu?.shaderF16);
    const variant = shaderF16 ? HTDEMUCS_CONFIG.MODELS.fp16 : HTDEMUCS_CONFIG.MODELS.fp32;
    let cached = false;
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(CACHE_NAME);
        const match = await cache.match(variant.url);
        cached = Boolean(match);
      }
    } catch (_) {}
    return {
      webgpuReady: gpuReady,
      shaderF16,
      variant,
      cached,
      loaded: Boolean(this.session),
      provider: this.activeProvider,
    };
  }

  async clearCache() {
    try {
      if (typeof caches !== 'undefined') await caches.delete(CACHE_NAME);
    } catch (_) {}
    if (this.session) {
      try { await this.session.release?.(); } catch (_) {}
      this.session = null;
      this.loadedVariant = null;
      this.activeProvider = null;
    }
    return { ok: true };
  }

  async _fetchOrCacheModel(variant, onDownloadProgress) {
    const url = variant.url;
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(url);
        if (hit) {
          onDownloadProgress?.({ phase: 'cache_hit', loadedBytes: 1, totalBytes: 1, pct: 100 });
          return await hit.arrayBuffer();
        }
      } catch (_) {}
    }

    const resp = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!resp.ok) {
      throw new Error(`HTDemucs 모델 다운로드 실패 (HTTP ${resp.status})`);
    }

    const totalBytes = parseInt(resp.headers.get('Content-Length') || '0', 10) || (variant.approxMb * 1024 * 1024);
    let buffer;
    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      const chunks = [];
      let loadedBytes = 0;
      let lastReport = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loadedBytes += value.byteLength;
        const now = performance.now();
        if (now - lastReport > 140 || loadedBytes >= totalBytes) {
          lastReport = now;
          onDownloadProgress?.({
            phase: 'downloading',
            loadedBytes,
            totalBytes,
            pct: Math.min(99, Math.round((loadedBytes / Math.max(1, totalBytes)) * 100)),
          });
        }
      }
      const combined = new Uint8Array(loadedBytes);
      let off = 0;
      for (const ch of chunks) { combined.set(ch, off); off += ch.byteLength; }
      buffer = combined.buffer;
    } else {
      buffer = await resp.arrayBuffer();
    }

    // Store permanently in Cache API for instant reuse next session
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(url, new Response(buffer.slice(0), {
          headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buffer.byteLength) },
        }));
      } catch (_) {}
    }
    onDownloadProgress?.({ phase: 'downloaded', loadedBytes: buffer.byteLength, totalBytes: buffer.byteLength, pct: 100 });
    return buffer;
  }

  async ensureSession({ onProgress } = {}) {
    if (this.session) {
      return { ok: true, cached: true, variant: this.loadedVariant, provider: this.activeProvider };
    }
    const status = await this.getStatus();
    if (!status.webgpuReady) {
      return { ok: false, error: '이 브라우저는 WebGPU GPU 어댑터를 지원하지 않아 기존 3-스템 엔진으로 자동 전환해요.' };
    }

    const ort = await this._ensureOrt();
    const variant = status.variant;
    const t0 = performance.now();
    const buf = await this._fetchOrCacheModel(variant, (p) => {
      onProgress?.({ stage: 'download', ...p, variant });
    });

    onProgress?.({ stage: 'compile', pct: 100, variant });
    try {
      const session = await ort.InferenceSession.create(new Uint8Array(buf), {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'basic',
      });
      this.session = session;
      this.loadedVariant = variant;
      this.activeProvider = 'webgpu';
      return {
        ok: true,
        cached: status.cached,
        variant,
        provider: 'webgpu',
        loadMs: +(performance.now() - t0).toFixed(1),
      };
    } catch (err) {
      // If FP16 failed on a picky driver, transparently fall back to FP32 WebGPU if possible
      if (variant.requiresF16) {
        try {
          const fp32 = HTDEMUCS_CONFIG.MODELS.fp32;
          const buf32 = await this._fetchOrCacheModel(fp32, (p) => onProgress?.({ stage: 'download', ...p, variant: fp32 }));
          const s32 = await ort.InferenceSession.create(new Uint8Array(buf32), {
            executionProviders: ['webgpu'],
            graphOptimizationLevel: 'basic',
          });
          this.session = s32;
          this.loadedVariant = fp32;
          this.activeProvider = 'webgpu';
          return { ok: true, cached: false, variant: fp32, provider: 'webgpu', loadMs: +(performance.now() - t0).toFixed(1) };
        } catch (err2) {
          return { ok: false, error: `WebGPU 세션 생성 실패: ${err2?.message || err2}` };
        }
      }
      return { ok: false, error: `WebGPU 세션 생성 실패: ${err?.message || err}` };
    }
  }

  /**
   * Separate stereo/mono channels at any sample rate into 4 exact-length, residual-conserving stems.
   * Returns: { drums, bass, other, vocals, stats } where each stem is [L, R] (or [M] for mono).
   */
  async separate(channels, sampleRate, { onProgress, shouldAbort } = {}) {
    const init = await this.ensureSession({ onProgress });
    if (!init.ok) return init;

    const tStart = performance.now();
    const nc = channels.length;
    const origLen = channels[0].length;
    const inL = channels[0];
    const inR = nc > 1 ? channels[1] : channels[0];

    const workL = sampleRate === SAMPLE_RATE ? inL : resampleChannelCubic(inL, sampleRate, SAMPLE_RATE);
    const workR = sampleRate === SAMPLE_RATE ? inR : resampleChannelCubic(inR, sampleRate, SAMPLE_RATE);
    const total = workL.length;

    const stride = Math.floor(TRAINING_SAMPLES * (1 - SEGMENT_OVERLAP));
    const numSegments = Math.max(1, Math.ceil(Math.max(0, total - TRAINING_SAMPLES) / stride) + 1);

    const acc = TRACKS.map(() => [new Float32Array(total), new Float32Array(total)]);
    const weights = new Float32Array(total);
    const ort = this.ort;

    let segIdx = 0;
    for (let start = 0; start < total; start += stride) {
      if (shouldAbort?.()) return { ok: false, aborted: true };
      const end = Math.min(start + TRAINING_SAMPLES, total);
      const segLen = end - start;

      const segL = new Float32Array(TRAINING_SAMPLES);
      const segR = new Float32Array(TRAINING_SAMPLES);
      segL.set(workL.subarray(start, end));
      segR.set(workR.subarray(start, end));

      const prep = prepareHTDemucsInput(segL, segR);
      const wavTensor = new ort.Tensor('float32', prep.waveform, [1, 2, TRAINING_SAMPLES]);
      const specTensor = new ort.Tensor('float32', prep.magSpec, [1, 4, MODEL_SPEC_BINS, MODEL_SPEC_FRAMES]);

      const feeds = {};
      feeds[this.session.inputNames[0]] = wavTensor;
      if (this.session.inputNames.length > 1) feeds[this.session.inputNames[1]] = specTensor;

      const res = await this.session.run(feeds);

      let timeData = null, timeDims = null, freqData = null;
      for (const name of this.session.outputNames) {
        const t = res[name];
        if (t.dims.length === 4 && t.dims[2] === 2) { timeData = t.data; timeDims = t.dims; }
        else if (t.dims.length === 5 && t.dims[2] === 4) { freqData = t.data; }
      }
      if (!timeData) throw new Error('HTDemucs 출력 텐서 형식을 찾을 수 없어요.');

      const fadeLen = Math.max(1, stride * 0.5);
      const win = new Float32Array(segLen);
      for (let i = 0; i < segLen; i++) {
        const fi = start === 0 ? 1 : Math.min(i / fadeLen, 1);
        const fo = end >= total ? 1 : Math.min((segLen - i) / fadeLen, 1);
        win[i] = Math.min(fi, fo);
      }

      const samplesPerCh = timeDims[3];
      for (let t = 0; t < 4; t++) {
        const freqRec = freqData ? reconstructFreqTrack(freqData, t, TRAINING_SAMPLES) : null;
        const baseL = t * 2 * samplesPerCh;
        const baseR = baseL + samplesPerCh;
        const dstL = acc[t][0], dstR = acc[t][1];
        for (let i = 0; i < segLen; i++) {
          const w = win[i];
          const lv = timeData[baseL + i] + (freqRec ? freqRec.left[i] : 0);
          const rv = timeData[baseR + i] + (freqRec ? freqRec.right[i] : 0);
          dstL[start + i] += lv * w;
          dstR[start + i] += rv * w;
        }
      }
      for (let i = 0; i < segLen; i++) weights[start + i] += win[i];

      segIdx++;
      onProgress?.({
        stage: 'infer',
        segment: segIdx,
        totalSegments: numSegments,
        pct: Math.min(99, Math.round((segIdx / numSegments) * 100)),
      });
      if (end >= total) break;
    }

    // Normalize overlap-add weights
    for (let t = 0; t < 4; t++) {
      const l = acc[t][0], r = acc[t][1];
      for (let i = 0; i < total; i++) {
        const w = weights[i];
        if (w > 1e-8) { l[i] /= w; r[i] /= w; }
      }
    }

    // Resample back to exact original sample rate & sample length
    const stems = {};
    for (let t = 0; t < 4; t++) {
      const key = TRACKS[t];
      const l = sampleRate === SAMPLE_RATE ? acc[t][0] : resampleChannelCubic(acc[t][0], SAMPLE_RATE, sampleRate, origLen);
      const r = sampleRate === SAMPLE_RATE ? acc[t][1] : resampleChannelCubic(acc[t][1], SAMPLE_RATE, sampleRate, origLen);
      stems[key] = nc === 1 ? [l] : [l, r];
    }

    // Exact Residual Conservation: absorb any tiny HTDemucs reconstruction residual into `other`
    // so `drums + bass + other + vocals === original` sample-for-sample before DAW remixing!
    let maxResErr = 0;
    for (let c = 0; c < nc; c++) {
      const o = channels[c], dr = stems.drums[c], ba = stems.bass[c], ot = stems.other[c], vo = stems.vocals[c];
      for (let i = 0; i < origLen; i++) {
        const err = o[i] - (dr[i] + ba[i] + ot[i] + vo[i]);
        const ae = err < 0 ? -err : err;
        if (ae > maxResErr) maxResErr = ae;
        ot[i] += err;
      }
    }

    return {
      ok: true,
      drums: stems.drums,
      bass: stems.bass,
      other: stems.other,
      vocals: stems.vocals,
      stats: {
        modelId: this.loadedVariant?.id || 'htdemucs-webgpu',
        provider: this.activeProvider,
        segments: segIdx,
        elapsedMs: +(performance.now() - tStart).toFixed(1),
        maxResidualAbsorbed: +maxResErr.toFixed(5),
      },
    };
  }
}
