/**
 * MASTER STUDIO® RESTORATION LAB — Phase 5: Browser & Runtime Capability Detector
 *
 * Probes actual WebGPU, WASM, SharedArrayBuffer, and WebCodecs capabilities.
 * Never fabricates GPU VRAM (not exposed by WebGPU spec due to fingerprinting limits).
 */

export async function detectRuntimeCapabilities() {
  const isBrowserLike = typeof navigator !== 'undefined' && (typeof window !== 'undefined' || typeof self !== 'undefined');
  const isWorker = typeof window === 'undefined' && typeof self !== 'undefined' && typeof navigator !== 'undefined';
  const cap = {
    environment: isWorker ? 'web-worker' : isBrowserLike ? 'browser' : 'node',
    userAgent: isBrowserLike ? navigator.userAgent : `Node ${typeof process !== 'undefined' ? process.version : 'unknown'}`,
    hardwareConcurrency: isBrowserLike ? (navigator.hardwareConcurrency || null) : null,
    deviceMemoryGb: isBrowserLike && 'deviceMemory' in navigator ? navigator.deviceMemory : null,
    webWorker: typeof Worker !== 'undefined' || isWorker,
    audioWorklet: typeof window !== 'undefined' && typeof AudioWorkletNode !== 'undefined',
    webCodecsAudio: typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined',
    wasm: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function',
    wasmSimd: false,
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
    crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' ? Boolean(crossOriginIsolated) : false,
    webgpu: {
      supported: false,
      adapterAvailable: false,
      shaderF16: false,
      maxStorageBufferBindingSizeMb: null,
      maxBufferSizeMb: null,
      vramQueryable: false, // WebGPU spec intentionally omits total/free VRAM
      note: 'Not probed',
    },
  };

  // Probe WASM SIMD support via minimal valid 128-bit v128.const module
  if (cap.wasm) {
    try {
      const simdTest = new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
        3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
      ]);
      cap.wasmSimd = WebAssembly.validate(simdTest);
    } catch (_) {
      cap.wasmSimd = false;
    }
  }

  // Probe WebGPU adapter & real buffer binding limits (works in both Window and Web Worker!)
  if (isBrowserLike && 'gpu' in navigator && navigator.gpu) {
    cap.webgpu.supported = true;
    try {
      const adapter = (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))
        || (await navigator.gpu.requestAdapter());
      if (adapter) {
        cap.webgpu.adapterAvailable = true;
        cap.webgpu.shaderF16 = Boolean(adapter.features && adapter.features.has('shader-f16'));
        const lim = adapter.limits;
        cap.webgpu.maxStorageBufferBindingSizeMb = lim?.maxStorageBufferBindingSize
          ? +(lim.maxStorageBufferBindingSize / (1024 * 1024)).toFixed(1)
          : null;
        cap.webgpu.maxBufferSizeMb = lim?.maxBufferSize
          ? +(lim.maxBufferSize / (1024 * 1024)).toFixed(1)
          : null;
        cap.webgpu.note = cap.webgpu.shaderF16
          ? 'WebGPU adapter ready (shader-f16 supported · FP16 4-stem eligible)'
          : 'WebGPU adapter ready (FP32 mode · VRAM total not exposed by browser spec)';
      } else {
        cap.webgpu.note = 'navigator.gpu present, but no GPU adapter granted (fallback to WASM/JS)';
      }
    } catch (e) {
      cap.webgpu.note = `WebGPU probe failed: ${e && e.message ? e.message : String(e)}`;
    }
  } else {
    cap.webgpu.note = isBrowserLike ? 'WebGPU API unavailable in this browser (WASM/JS fallback required)' : 'Node.js runtime (no browser WebGPU)';
  }

  // Honest execution provider recommendation
  cap.recommendedExecutionProviders = cap.webgpu.adapterAvailable
    ? ['webgpu', 'wasm']
    : cap.wasm
      ? ['wasm']
      : ['js'];

  return cap;
}
