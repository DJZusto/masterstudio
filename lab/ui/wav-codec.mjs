/**
 * MASTER STUDIO® RESTORATION LAB — Pure JS WAV Encoder (24-bit PCM with TPDF Dither & 32-bit Float)
 *
 * Applies TPDF dithering ONLY at final integer quantization (Section 15),
 * preserving full sample rate and channel layout without resampling.
 */

import { mulberry32, clamp } from '../core/dsp-math.mjs';

export function encodeWav(channels, sr, format = 'pcm24') {
  const nc = channels.length;
  const N = channels[0].length;
  const isFloat = format === 'f32';
  const bits = isFloat ? 32 : format === 'pcm16' ? 16 : 24;
  const bytesPerSample = bits >> 3;
  const dataBytes = N * nc * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, isFloat ? 3 : 1, true); // 3 = IEEE float, 1 = PCM
  v.setUint16(22, nc, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * nc * bytesPerSample, true);
  v.setUint16(32, nc * bytesPerSample, true);
  v.setUint16(34, bits, true);
  writeStr(36, 'data');
  v.setUint32(40, dataBytes, true);

  let pos = 44;
  if (isFloat) {
    for (let i = 0; i < N; i++) {
      for (let c = 0; c < nc; c++) {
        v.setFloat32(pos, channels[c][i], true);
        pos += 4;
      }
    }
  } else {
    // Deterministic TPDF dither at final quantization stage only
    const rand = mulberry32(0x70df24);
    const scale = bits === 24 ? 8388607 : 32767;
    const minI = bits === 24 ? -8388608 : -32768;
    for (let i = 0; i < N; i++) {
      for (let c = 0; c < nc; c++) {
        const dither = (rand() - rand()) / scale;
        const q = clamp(Math.round((channels[c][i] + dither) * scale), minI, scale);
        if (bits === 24) {
          u8[pos++] = q & 0xff;
          u8[pos++] = (q >> 8) & 0xff;
          u8[pos++] = (q >> 16) & 0xff;
        } else {
          v.setInt16(pos, q, true);
          pos += 2;
        }
      }
    }
  }
  return new Uint8Array(buf);
}

/**
 * Header-based Original Sample-Rate & Channel Sniffer (WAV / FLAC / MP3 / OGG / AIFF).
 * Prevents OfflineAudioContext(2, 1, 48000) from silently resampling 44.1 / 88.2 / 96 kHz studio files!
 * Returns { sampleRate, channels, container } or null if unrecognized.
 */
export function sniffAudioSampleRate(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 16) return null;
  const u8 = new Uint8Array(arrayBuffer);
  const v = new DataView(arrayBuffer);
  const ascii = (off, len) => {
    let s = '';
    for (let i = 0; i < len && off + i < u8.length; i++) s += String.fromCharCode(u8[off + i]);
    return s;
  };

  // 1. RIFF WAVE (walks chunks properly even if JUNK/bext/LIST precedes 'fmt ')
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') {
    let off = 12;
    while (off + 8 <= u8.length) {
      const id = ascii(off, 4);
      const size = v.getUint32(off + 4, true);
      if (id === 'fmt ' && off + 24 <= u8.length) {
        const channels = v.getUint16(off + 10, true);
        const sampleRate = v.getUint32(off + 12, true);
        if (sampleRate >= 8000 && sampleRate <= 192000) {
          return { sampleRate, channels: Math.min(2, Math.max(1, channels || 2)), container: 'WAV' };
        }
      }
      off += 8 + size + (size & 1);
      if (size === 0 && id !== 'fmt ') break;
    }
  }

  // 2. FLAC (STREAMINFO metadata block: 20-bit sample rate starting at byte 18)
  if (ascii(0, 4) === 'fLaC' && u8.length >= 26) {
    const blockType = u8[4] & 0x7f;
    if (blockType === 0) {
      const sampleRate = (u8[18] << 12) | (u8[19] << 4) | (u8[20] >> 4);
      const channels = ((u8[20] >> 1) & 0x07) + 1;
      if (sampleRate >= 8000 && sampleRate <= 192000) {
        return { sampleRate, channels: Math.min(2, Math.max(1, channels)), container: 'FLAC' };
      }
    }
  }

  // 3. OGG (Vorbis or Opus)
  if (ascii(0, 4) === 'OggS' && u8.length >= 44) {
    const hdr = ascii(0, Math.min(96, u8.length));
    const vIdx = hdr.indexOf('vorbis');
    if (vIdx > 0 && vIdx + 15 < u8.length) {
      const channels = u8[vIdx + 10];
      const sampleRate = v.getUint32(vIdx + 11, true);
      if (sampleRate >= 8000 && sampleRate <= 192000) {
        return { sampleRate, channels: Math.min(2, Math.max(1, channels || 2)), container: 'OGG-Vorbis' };
      }
    }
    if (hdr.includes('OpusHead')) {
      return { sampleRate: 48000, channels: 2, container: 'OGG-Opus' };
    }
  }

  // 4. AIFF / AIFC (COMM chunk 80-bit IEEE 754 extended float sample rate)
  if (ascii(0, 4) === 'FORM' && (ascii(8, 4) === 'AIFF' || ascii(8, 4) === 'AIFC')) {
    let off = 12;
    while (off + 8 <= u8.length) {
      const id = ascii(off, 4);
      const size = v.getUint32(off + 4, false);
      if (id === 'COMM' && off + 26 <= u8.length) {
        const channels = v.getUint16(off + 8, false);
        const exp = ((u8[off + 16] & 0x7f) << 8) | u8[off + 17];
        const mantHi = v.getUint32(off + 18, false);
        const sampleRate = Math.round(mantHi * Math.pow(2, exp - 16383 - 31));
        if (sampleRate >= 8000 && sampleRate <= 192000) {
          return { sampleRate, channels: Math.min(2, Math.max(1, channels || 2)), container: 'AIFF' };
        }
      }
      off += 8 + size + (size & 1);
      if (size === 0) break;
    }
  }

  // 5. MP3 (skip ID3v2 tag if present, then locate first MPEG frame sync)
  let mp3Off = 0;
  if (ascii(0, 3) === 'ID3' && u8.length >= 10) {
    const tagSize = ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f);
    mp3Off = 10 + tagSize;
  }
  const scanEnd = Math.min(u8.length - 4, mp3Off + 4096);
  const mp3SrTable = {
    3: [44100, 48000, 32000], // MPEG-1
    2: [22050, 24000, 16000], // MPEG-2
    0: [11025, 12000, 8000],  // MPEG-2.5
  };
  for (let i = mp3Off; i < scanEnd; i++) {
    if (u8[i] === 0xff && (u8[i + 1] & 0xe0) === 0xe0) {
      const ver = (u8[i + 1] >> 3) & 0x03;
      const layer = (u8[i + 1] >> 1) & 0x03;
      const srIdx = (u8[i + 2] >> 2) & 0x03;
      const mode = (u8[i + 3] >> 6) & 0x03;
      if (ver !== 1 && layer !== 0 && srIdx < 3 && mp3SrTable[ver]) {
        return {
          sampleRate: mp3SrTable[ver][srIdx],
          channels: mode === 3 ? 1 : 2,
          container: 'MP3',
        };
      }
    }
  }

  return null;
}
