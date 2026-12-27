// Repack byte-aligned signed PCM subframes without requantization.
// Fixed second-order prediction, a single Rice partition, verbatim fallback.
export function packFixedRice(bytes, start, count, channels, bits, scratch) {
  if (count < 4) return start + channels * (1 + count * (bits >> 3));
  const stride = bits >> 3, end = start + channels * (1 + count * stride);
  let pos = start, acc = 0, held = 0;
  function put(value, width) {
    // At most 16 significant bits per call, and at most 7 held bits.
    acc = (acc << width) | (value & ((1 << width) - 1));
    held += width;
    while (held >= 8) {
      held -= 8;
      bytes[pos++] = acc >>> held;
    }
  }
  let read = start;
  for (let c = 0; c < channels; c++) {
    read++;
    let sum = 0, a = 0, b = 0;
    for (let i = 0; i < count; i++) {
      const hi = bytes[read++] << 24 >> 24;
      let x = (hi << 8) | bytes[read++];
      if (stride === 3) x = (x << 8) | bytes[read++];
      const d = x - 2*a + b;
      const u = (d << 1) ^ (d >> 31);
      scratch[i] = i < 2 ? x : u;
      if (i >= 2) sum += u;
      b = a; a = x;
    }
    const k = Math.max(0, Math.min(14, Math.floor(Math.log2(1 + sum / (count - 2)))));
    let cost = 10 + 2*bits + (count - 2)*(k+1);
    for (let i = 2; i < count; i++) cost += scratch[i] >>> k;
    if (cost >= count*bits) {
      // Earlier channels can overwrite only already consumed bytes.
      put(2,8);
      for (let i = read-count*stride; i < read; i++) put(bytes[i],8);
      continue;
    }
    put(20,8);
    for (let i=0; i<2; i++) {
      if (stride === 3) put(scratch[i] >> 16,8);
      put(scratch[i],16);
    }
    put(k,10);
    for (let i=2; i<count; i++) {
      const u = scratch[i];
      let q = u >>> k;
      while (q >= 16) { put(0,16); q -= 16; }
      put(1,q+1);
      put(u,k);
    }
  }
  if (held) put(0,8-held);
  if (pos > end) throw Error('FLAC block overflow');
  return pos;
}
