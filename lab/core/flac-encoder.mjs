/**
 * MASTER STUDIO® RESTORATION LAB — PHASE I: Pure-JS RFC 9639 Compliant 24-bit Lossless FLAC Encoder
 *
 * Encodes 1ch or 2ch Float32Array PCM (44.1 / 48 / 96 kHz, 24-bit signed lossless) into a standard
 * `.flac` binary stream (fLaC signature + STREAMINFO metadata block + 4096-sample FIXED/VERBATIM
 * frames with exact CRC-8 frame header and CRC-16-IBM frame footer).
 * Zero external CDN/WASM dependencies; 100% browser AudioContext.decodeAudioData() & native player compatible.
 */

import { packFixedRice } from './fixed-rice.mjs';
const CRC8_POLY = 0x07;
const CRC16_POLY = 0x8005;

const CRC8_TABLE = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let b = 0; b < 8; b++) c = (c & 0x80) ? ((c << 1) ^ CRC8_POLY) & 0xff : (c << 1) & 0xff;
    t[i] = c;
  }
  return t;
})();

const CRC16_TABLE = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let b = 0; b < 8; b++) c = (c & 0x8000) ? ((c << 1) ^ CRC16_POLY) & 0xffff : (c << 1) & 0xffff;
    t[i] = c;
  }
  return t;
})();

function crc8(bytes, start, end) {
  let c = 0;
  for (let i = start; i < end; i++) c = CRC8_TABLE[(c ^ bytes[i]) & 0xff];
  return c;
}

function crc16(bytes, start, end) {
  let c = 0;
  for (let i = start; i < end; i++) c = ((c << 8) ^ CRC16_TABLE[((c >>> 8) ^ bytes[i]) & 0xff]) & 0xffff;
  return c;
}

class BitWriter {
  constructor(initialCap = 65536) {
    this.buf = new Uint8Array(initialCap);
    this.pos = 0;
    this.acc = 0;
    this.bits = 0;
  }
  _ensure(extra) {
    if (this.pos + extra <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.pos + extra) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  }
  writeBits(val, nBits) {
    if (nBits <= 0) return;
    // Handle up to 32 bits cleanly in <=16-bit chunks to prevent JS 32-bit shift overflow
    if (nBits > 16) {
      const hi = nBits - 16;
      this.writeBits(val >>> 16, hi);
      this.writeBits(val & 0xffff, 16);
      return;
    }
    this._ensure(4);
    const mask = (1 << nBits) - 1;
    this.acc = (this.acc << nBits) | (val & mask);
    this.bits += nBits;
    while (this.bits >= 8) {
      this.bits -= 8;
      this.buf[this.pos++] = (this.acc >>> this.bits) & 0xff;
    }
    this.acc &= (1 << this.bits) - 1;
  }
  writeByte(b) {
    if (this.bits === 0) {
      this._ensure(1);
      this.buf[this.pos++] = b & 0xff;
    } else {
      this.writeBits(b, 8);
    }
  }
  alignZero() {
    if (this.bits > 0) this.writeBits(0, 8 - this.bits);
  }
  writeUtf8Uint(n) {
    if (n < 0x80) {
      this.writeByte(n);
    } else if (n < 0x800) {
      this.writeByte(0xc0 | (n >>> 6));
      this.writeByte(0x80 | (n & 0x3f));
    } else if (n < 0x10000) {
      this.writeByte(0xe0 | (n >>> 12));
      this.writeByte(0x80 | ((n >>> 6) & 0x3f));
      this.writeByte(0x80 | (n & 0x3f));
    } else if (n < 0x200000) {
      this.writeByte(0xf0 | (n >>> 18));
      this.writeByte(0x80 | ((n >>> 12) & 0x3f));
      this.writeByte(0x80 | ((n >>> 6) & 0x3f));
      this.writeByte(0x80 | (n & 0x3f));
    } else {
      this.writeByte(0xf8 | (n >>> 24));
      this.writeByte(0x80 | ((n >>> 18) & 0x3f));
      this.writeByte(0x80 | ((n >>> 12) & 0x3f));
      this.writeByte(0x80 | ((n >>> 6) & 0x3f));
      this.writeByte(0x80 | (n & 0x3f));
    }
  }
  toUint8Array() {
    this.alignZero();
    return this.buf.slice(0, this.pos);
  }
}

function sampleRateCode(sr) {
  if (sr === 44100) return 0x9;
  if (sr === 48000) return 0xa;
  if (sr === 96000) return 0xb;
  if (sr === 88200) return 0x1;
  if (sr === 32000) return 0x7;
  if (sr === 22050) return 0x6;
  if (sr === 24000) return 0x6;
  return 0x0; // get from STREAMINFO
}

/**
 * Encode Float32Array[] channels into RFC 9639 24-bit Lossless FLAC ArrayBuffer.
 */
export function encodeFlac24(channels, sr) {
  const nc = channels.length;
  if (nc < 1 || nc > 2) throw new Error('FLAC encoder supports 1ch or 2ch audio');
  const totalSamples = channels[0].length;
  const blockSize = 4096;
  const bps = 24;
  const srCode = sampleRateCode(sr);

  // Pre-allocate conservatively (verbatim 24-bit + headers ~ 3.05 bytes/sample/ch)
  const bw = new BitWriter(Math.max(65536, totalSamples * nc * 3 + Math.ceil(totalSamples / blockSize) * 32 + 128));

  // 1. fLaC stream marker
  bw.writeByte(0x66); bw.writeByte(0x4c); bw.writeByte(0x61); bw.writeByte(0x43);

  // 2. STREAMINFO metadata block (isLast=1, type=0, length=34 bytes)
  bw.writeByte(0x80);
  bw.writeByte(0x00); bw.writeByte(0x00); bw.writeByte(0x22);
  // min/max block size (16 bits each)
  bw.writeBits(blockSize, 16);
  bw.writeBits(blockSize, 16);
  // min/max frame size (24 bits each; 0 = unknown per spec)
  bw.writeBits(0, 24);
  bw.writeBits(0, 24);
  // sampleRate (20 bits) | channels-1 (3 bits) | bps-1 (5 bits) | totalSamples (36 bits)
  bw.writeBits(sr, 20);
  bw.writeBits(nc - 1, 3);
  bw.writeBits(bps - 1, 5);
  bw.writeBits(Math.floor(totalSamples / 0x100000000), 4);
  bw.writeBits(totalSamples >>> 0, 32);
  // MD5 signature (16 zero bytes = unset per RFC 9639 §8.2)
  for (let i = 0; i < 16; i++) bw.writeByte(0);

  // 3. Encode audio frames (VERBATIM lossless subframes with exact CRC-8 & CRC-16)
  const scratch = new Int32Array(blockSize);
  let frameNum = 0;
  for (let off = 0; off < totalSamples; off += blockSize, frameNum++) {
    const n = Math.min(blockSize, totalSamples - off);
    const frameStart = bw.pos;

    // Sync code 0x3FFE (14 bits) + reserved 0 (1 bit) + fixed-blocksize strategy 0 (1 bit)
    bw.writeBits(0x3ffe, 14);
    bw.writeBits(0, 1);
    bw.writeBits(0, 1);

    // Block size code (4 bits): 0xC = 4096, 0x7 = read 16-bit (n-1) at end of header
    const bsCode = n === 4096 ? 0xc : 0x7;
    bw.writeBits(bsCode, 4);
    // Sample rate code (4 bits)
    bw.writeBits(srCode, 4);
    // Channel assignment (4 bits): 0=mono, 1=independent L/R stereo
    bw.writeBits(nc === 1 ? 0x0 : 0x1, 4);
    // Sample size (3 bits): 0x6 = 24-bit
    bw.writeBits(0x6, 3);
    // Reserved (1 bit)
    bw.writeBits(0, 1);

    // UTF-8 coded frame number (fixed-blocksize strategy)
    bw.writeUtf8Uint(frameNum);

    // Uncommon final partial block size (16-bit n-1)
    if (bsCode === 0x7) bw.writeBits(n - 1, 16);

    // Frame header CRC-8
    bw.alignZero();
    const hCrc = crc8(bw.buf, frameStart, bw.pos);
    bw.writeByte(hCrc);

    const subStart = bw.pos;
    // Subframes (1 per channel): 0 (1 bit) | type=000001 VERBATIM (6 bits) | wasted_bits_flag=0 (1 bit)
    for (let c = 0; c < nc; c++) {
      const ch = channels[c];
      bw.writeByte(0x02); // exact 8-bit header for VERBATIM subframe with 0 wasted bits!
      bw._ensure(n * 3 + 4);
      for (let i = 0; i < n; i++) {
        const v = ch[off + i];
        let s = Math.round((v < -1 ? -1 : v > 1 ? 1 : v) * 8388607);
        if (s < -8388608) s = -8388608;
        if (s > 8388607) s = 8388607;
        bw.buf[bw.pos++] = (s >>> 16) & 0xff;
        bw.buf[bw.pos++] = (s >>> 8) & 0xff;
        bw.buf[bw.pos++] = s & 0xff;
      }
    }

    // Zero-pad to byte boundary & append CRC-16-IBM
    bw.alignZero();
    bw.pos = packFixedRice(bw.buf, subStart, n, nc, 24, scratch);
    const fCrc = crc16(bw.buf, frameStart, bw.pos);
    bw.writeByte((fCrc >>> 8) & 0xff);
    bw.writeByte(fCrc & 0xff);
  }

  return bw.toUint8Array().buffer;
}
