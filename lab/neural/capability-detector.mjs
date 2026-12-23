/**
 * MASTER STUDIO® RESTORATION LAB — Phase 5: Browser & Runtime Capability Detector
 *
 * Probes actual WebGPU, WASM, SharedArrayBuffer, and WebCodecs capabilities.
 * Never fabricates GPU VRAM (not exposed by WebGPU spec due to fingerprinting limits).
 */

export async function detectRuntimeCapabilities() {
  const isBrowser = typeof window !== 'undefined' && typeof navigator !== 'undefined';
  const cap = {
    environment: isBrowser ? 'browser' : 'node',
    userAgent: isBrowser ? navigator.userAgent : `Node ${typeof process !== 'undefined' ? process.version : 'unknown'}`,
    hardwareConcurrency: isBrowser ? (navigator.hardwareConcurrency || null) : null,
    deviceMemoryGb: isBrowser && 'deviceMemory' in navigator ? navigator.deviceMemory : null,
    webWorker: typeof Worker !== 'undefined',
    audioWorklet: isBrowser && typeof AudioWorkletNode !== 'undefined',
    webCodecsAudio: typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined',
    wasm: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function',
    wasmSimd: false,
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
    crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' ? Boolean(crossOriginIsolated) : false,
    webgpu: {
      supported: false,
      adapterAvailable: false,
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

  // Probe WebGPU adapter & real buffer binding limits
  if (isBrowser && 'gpu' in navigator && navigator.gpu) {
    cap.webgpu.supported = true;
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        cap.webgpu.adapterAvailable = true;
        const lim = adapter.limits;
        cap.webgpu.maxStorageBufferBindingSizeMb = lim?.maxStorageBufferBindingSize
          ? +(lim.maxStorageBufferBindingSize / (1024 * 1024)).toFixed(1)
          : null;
        cap.webgpu.maxBufferSizeMb = lim?.maxBufferSize
          ? +(lim.maxBufferSize / (1024 * 1024)).toFixed(1)
          : null;
        cap.webgpu.note = 'WebGPU adapter ready (VRAM total is not exposed by browser spec)';
      } else {
        cap.webgpu.note = 'navigator.gpu present, but no GPU adapter granted (fallback to WASM/JS)';
      }
    } catch (e) {
      cap.webgpu.note = `WebGPU probe failed: ${e && e.message ? e.message : String(e)}`;
    }
  } else {
    cap.webgpu.note = isBrowser ? 'WebGPU API unavailable in this browser (WASM/JS fallback required)' : 'Node.js runtime (no browser WebGPU)';
  }

  // Honest execution provider recommendation
  cap.recommendedExecutionProviders = cap.webgpu.adapterAvailable
    ? ['webgpu', 'wasm']
    : cap.wasm
      ? ['wasm']
      : ['js'];

  return cap;
}
