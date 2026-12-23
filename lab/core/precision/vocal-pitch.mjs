// RL-07G Vocal Warble & Instrument Pitch Instability Detector (Read-only).
// Uses phase-derivative Instantaneous Frequency (IF) with harmonic-lockstep verification
// (f0 & 2*f0 / 3*f0 co-modulating in cents) to separate:
//  - Artificial fast vocal FM warble / vocoder flutter (10.5-26 Hz) from natural vibrato (4.5-7.8 Hz) & chord beating
//  - Localized microtonal pitch drift / wow (0.8-4.0 Hz, non-monotonic) from discrete note changes, portamento, & whole-track lofi wow
import {fftInPlace, makeHann, median} from '../dsp-math.mjs';

function wrapPi(d) {
  let x = d;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
}

function getMidSignal(channels) {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  const L = channels[0], R = channels[1];
  for (let i = 0; i < n; i++) out[i] = 0.5 * (L[i] + R[i]);
  return out;
}

// Compute parabolic-refined frequency & phase-derivative IF for dominant harmonic fundamental
// in 140-720 Hz with verified lockstep harmonic (2*f0 or 3*f0) in Mid channel.
function extractHarmonicPitchTrack(x, sr) {
  // 42 ms window (2048 @ 44.1/48k, 4096 @ 96k) gives ~21.5-23.4 Hz bin spacing so f0 & 2*f0
  // are cleanly separated at all sample rates, while 87.5% overlap (hop = n/8, ~5.3-5.8 ms)
  // preserves ~172-188 Hz IF frame rate for rapid 10.5-26 Hz warble tracking.
  const n = 2 ** Math.round(Math.log2(sr * 0.042));
  const hop = n >> 3;
  const rate = sr / hop;
  const df = sr / n;
  const win = makeHann(n);
  const half = n >> 1;

  const fMinK = Math.max(3, Math.ceil(140 / df));
  const fMaxK = Math.min(half - 6, Math.floor(720 / df));

  const re = new Float64Array(n), im = new Float64Array(n);
  const mag2 = new Float64Array(half);
  const phase = new Float64Array(half);
  const prevPhase = new Float64Array(half);
  let hasPrev = false;

  const frames = [];
  const twoPiHopOverN = (2 * Math.PI * hop) / n;

  for (let j = 0; j + n <= x.length; j += hop) {
    let p = 0;
    im.fill(0);
    for (let i = 0; i < n; i++) {
      const z = x[j + i];
      p += z * z;
      re[i] = win[i] * z;
    }
    const t = (j + n * 0.5) / sr;
    const rms = Math.sqrt(p / n);
    if (rms < 0.012) {
      hasPrev = false;
      frames.push({ t, valid: false, f1: 0, f2: 0, prom: 0, amp1: 0 });
      continue;
    }

    fftInPlace(re, im, false);
    let totP = 0;
    for (let k = 1; k < half; k++) {
      const m2 = re[k] * re[k] + im[k] * im[k];
      mag2[k] = m2;
      phase[k] = Math.atan2(im[k], re[k]);
      totP += m2;
    }

    // Score candidate fundamentals by combined log-prominence of f0 + 2*f0 + 3*f0
    let bestScore = 0, bestK1 = 0, bestK2 = 0, bestProm = 0;
    for (let k = fMinK; k <= fMaxK; k++) {
      const p1 = mag2[k];
      if (p1 < mag2[k - 1] || p1 < mag2[k + 1]) continue;
      if (p1 < totP * 0.004) continue;

      // Local shoulder median (±2..5 bins)
      const n1 = [];
      for (let d = -5; d <= 5; d++) {
        if (Math.abs(d) <= 1) continue;
        const idx = k + d;
        if (idx >= 1 && idx < half) n1.push(mag2[idx]);
      }
      const med1 = median(n1) + 1e-24;
      const prom1 = p1 / med1;
      if (prom1 < 12) continue;

      // Subharmonic octave-error veto: if k/2 is already a strong tonal peak (>= 130 Hz),
      // then k is the 2nd harmonic of a lower fundamental — never jump an octave onto k!
      const kHalf = Math.round(k * 0.5);
      if (kHalf >= fMinK) {
        let pSub = 0;
        for (let d = -1; d <= 1; d++) {
          const idx = kHalf + d;
          if (idx >= 2 && idx < half - 2 && mag2[idx] > pSub) pSub = mag2[idx];
        }
        if (pSub > p1 * 0.22) continue;
      }

      // Require a clear 2nd or 3rd harmonic partner
      const k2a = k * 2;
      let k2 = k2a, p2 = 0;
      for (let d = -1; d <= 1; d++) {
        const idx = k2a + d;
        if (idx >= 2 && idx < half - 2 && mag2[idx] > p2) { p2 = mag2[idx]; k2 = idx; }
      }
      const n2 = [];
      for (let d = -5; d <= 5; d++) {
        if (Math.abs(d) <= 1) continue;
        const idx = k2 + d;
        if (idx >= 1 && idx < half) n2.push(mag2[idx]);
      }
      const prom2 = p2 / (median(n2) + 1e-24);

      // Optional 3rd harmonic reinforcement
      const k3a = k * 3;
      let p3 = 0;
      for (let d = -1; d <= 1; d++) {
        const idx = k3a + d;
        if (idx >= 2 && idx < half - 2 && mag2[idx] > p3) p3 = mag2[idx];
      }
      const prom3 = k3a < half - 5 ? p3 / (mag2[Math.max(1, k3a - 3)] + mag2[Math.min(half - 1, k3a + 3)] + 1e-24) : 1;

      if (prom2 < 8) continue;
      const score = Math.log10(prom1) * Math.log10(prom2) * (1 + 0.15 * Math.min(4, Math.log10(prom3 + 1))) * Math.sqrt(p1 / (totP + 1e-24));
      if (score > bestScore) {
        bestScore = score;
        bestK1 = k;
        bestK2 = k2;
        bestProm = Math.min(prom1, prom2);
      }
    }

    if (!bestK1 || !hasPrev) {
      prevPhase.set(phase);
      hasPrev = true;
      frames.push({ t, valid: false, f1: 0, f2: 0, prom: 0, amp1: 0 });
      continue;
    }

    // Phase-derivative Instantaneous Frequency for f1 (fundamental) and carrier-locked f2 (2nd harmonic).
    // Locking k2 to round(2 * f1 / df) prevents strong high-rate FM sidebands (2*f0 ± fMod)
    // from pulling k2 onto an adjacent sideband bin.
    const dphi1 = wrapPi(phase[bestK1] - prevPhase[bestK1] - twoPiHopOverN * bestK1);
    const f1 = (bestK1 + dphi1 / twoPiHopOverN) * df;

    const lockedK2 = Math.max(2, Math.min(half - 2, Math.round((2 * f1) / df)));
    const dphi2 = wrapPi(phase[lockedK2] - prevPhase[lockedK2] - twoPiHopOverN * lockedK2);
    const f2 = (lockedK2 + dphi2 / twoPiHopOverN) * df;

    prevPhase.set(phase);

    const ratioOk = f1 > 120 && f2 > 240 && Math.abs(f2 / f1 - 2.0) < 0.075;
    frames.push({
      t,
      valid: ratioOk,
      f1: ratioOk ? f1 : 0,
      f2: ratioOk ? f2 : 0,
      prom: bestProm,
      amp1: Math.sqrt(mag2[bestK1] / (totP + 1e-24)),
    });
  }

  return { frames, rate };
}

// Segment contiguous sustained note tracks where pitch stays within ±160 cents.
// Bridges brief percussion/transient dropouts (<= 8 frames, ~45 ms) by linear interpolation
// when the same sustained pitch resumes immediately after the drum hit, keeping the uniform
// time grid intact for accurate modulation FFT analysis.
function segmentSustainedNotes(frames, rate) {
  const segs = [];
  let cur = [];
  let gapBuf = [];
  for (const fr of frames) {
    if (!fr.valid) {
      if (cur.length) {
        gapBuf.push(fr);
        if (gapBuf.length > 8) {
          segs.push(cur);
          cur = [];
          gapBuf = [];
        }
      }
      continue;
    }
    if (!cur.length) {
      cur.push(fr);
      gapBuf = [];
      continue;
    }
    const prev = cur.at(-1);
    const jumpCents = Math.abs(1200 * Math.log2(fr.f1 / prev.f1));
    const dt = fr.t - prev.t;
    if (dt > 0.065 || jumpCents > 150) {
      segs.push(cur);
      cur = [fr];
      gapBuf = [];
    } else {
      if (gapBuf.length) {
        const gLen = gapBuf.length;
        for (let g = 0; g < gLen; g++) {
          const alpha = (g + 1) / (gLen + 1);
          cur.push({
            t: gapBuf[g].t,
            valid: true,
            f1: prev.f1 + alpha * (fr.f1 - prev.f1),
            f2: prev.f2 + alpha * (fr.f2 - prev.f2),
            prom: Math.min(prev.prom, fr.prom),
            amp1: prev.amp1 + alpha * (fr.amp1 - prev.amp1),
          });
        }
        gapBuf = [];
      }
      cur.push(fr);
    }
  }
  if (cur.length) segs.push(cur);
  return segs.filter((s) => s.length >= Math.round(rate * 0.42));
}

function linearDetrend(arr) {
  const N = arr.length;
  const meanX = (N - 1) * 0.5;
  let meanY = 0;
  for (let i = 0; i < N; i++) meanY += arr[i];
  meanY /= N;
  let num = 0, den = 0;
  for (let i = 0; i < N; i++) {
    const dx = i - meanX;
    num += dx * (arr[i] - meanY);
    den += dx * dx;
  }
  const slope = num / (den + 1e-18);
  const out = new Float64Array(N);
  for (let i = 0; i < N; i++) out[i] = arr[i] - (meanY + slope * (i - meanX));
  return { detrended: out, slopePerFrame: slope };
}

function pearson(a, b) {
  const N = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < N; i++) { ma += a[i]; mb += b[i]; }
  ma /= N; mb /= N;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < N; i++) {
    const xa = a[i] - ma, xb = b[i] - mb;
    num += xa * xb; da += xa * xa; db += xb * xb;
  }
  return num / Math.sqrt(da * db + 1e-18);
}

// Compute FM modulation spectrum on a fixed window of detrended cents
function analyzeCentsWindow(c1, c2, amp, rate) {
  const N = c1.length;
  const M = 1 << Math.ceil(Math.log2(Math.max(64, N * 2)));
  const win = makeHann(N);
  const re = new Float64Array(M), im = new Float64Array(M);
  const d1 = linearDetrend(c1);
  const d2 = linearDetrend(c2);

  // Harmonic lockstep correlation: real FM pitch wobble moves f0 and 2*f0 in lockstep in cents!
  // Two-note chord beating or single-band interference does NOT lockstep across harmonics.
  const lockstep = pearson(d1.detrended, d2.detrended);

  // Average the two harmonics' detrended cents for cleaner SNR
  for (let i = 0; i < N; i++) {
    re[i] = win[i] * 0.5 * (d1.detrended[i] + d2.detrended[i]);
  }
  fftInPlace(re, im, false);

  const df = rate / M;
  const scale = 4 / N; // Hann coherent gain = 0.5 -> amplitude = 2 * |X| / (0.5 * N) = 4*|X|/N

  const bandPeak = (fLo, fHi) => {
    const k0 = Math.max(1, Math.ceil(fLo / df));
    const k1 = Math.min(M / 2 - 1, Math.floor(fHi / df));
    let pk = 0, pkF = fLo, eSum = 0;
    const vals = [];
    for (let k = k0; k <= k1; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * scale;
      vals.push(m);
      eSum += m * m;
      if (m > pk) { pk = m; pkF = k * df; }
    }
    const med = median(vals) + 1e-9;
    return { peakCents: pk, peakHz: pkF, rmsCents: Math.sqrt(eSum * 0.5), ratio: pk / med };
  };

  // Slow drift/wow (0.7-3.5 Hz), natural human vibrato (4.8-8.2 Hz), artificial warble (10.5-26 Hz)
  const slow = bandPeak(0.7, 3.5);
  const vib = bandPeak(4.8, 8.2);
  const warble = bandPeak(10.5, 26.0);

  // Also check AM modulation depth on amp[] at warble.peakHz to veto two-note beating!
  let mAmp = 0;
  for (let i = 0; i < N; i++) mAmp += amp[i];
  mAmp /= N;
  let amVar = 0;
  for (let i = 0; i < N; i++) {
    const r = amp[i] / (mAmp + 1e-9) - 1;
    amVar += r * r;
  }
  const amCv = Math.sqrt(amVar / N);

  // Compute non-monotonic range of smoothed slow pitch (5-frame moving average)
  const sm = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0, cnt = 0;
    for (let d = -4; d <= 4; d++) {
      const idx = i + d;
      if (idx >= 0 && idx < N) { s += 0.5 * (d1.detrended[idx] + d2.detrended[idx]); cnt++; }
    }
    sm[i] = s / cnt;
  }
  let lo = Infinity, hi = -Infinity, maxJump = 0;
  for (let i = 0; i < N; i++) {
    if (sm[i] < lo) lo = sm[i];
    if (sm[i] > hi) hi = sm[i];
    if (i > 0) maxJump = Math.max(maxJump, Math.abs(sm[i] - sm[i - 1]));
  }
  const slopeTotalCents = Math.abs(d1.slopePerFrame * N);

  return {
    lockstep,
    slow,
    vib,
    warble,
    amCv,
    slowRangeCents: hi - lo,
    maxStepCents: maxJump,
    slopeTotalCents,
  };
}

function groupRows(rows, maxGap) {
  const out = [];
  for (const r of rows) {
    const last = out.at(-1);
    if (!last || r.t - last.at(-1).t > maxGap) out.push([r]);
    else last.push(r);
  }
  return out;
}

// 1. Artificial Vocal Warble / Robotic FM Flutter (10.5-26 Hz) vs Natural Vibrato (4.5-7.8 Hz)
export function scanVocalWarble(channels, sr) {
  if (sr < 32000) return [];
  const mid = getMidSignal(channels);
  if (mid.length < sr * 2.0) return [];
  const dur = mid.length / sr;

  const { frames, rate } = extractHarmonicPitchTrack(mid, sr);
  const notes = segmentSustainedNotes(frames, rate);
  const winLen = Math.round(rate * 0.45);
  const step = Math.max(4, Math.round(rate * 0.08));

  const rows = [];
  for (const seg of notes) {
    for (let i = 0; i + winLen <= seg.length; i += step) {
      const sub = seg.slice(i, i + winLen);
      const ref1 = median(sub.map((f) => f.f1));
      const ref2 = median(sub.map((f) => f.f2));
      const c1 = new Float64Array(winLen), c2 = new Float64Array(winLen), amp = new Float64Array(winLen);
      for (let k = 0; k < winLen; k++) {
        c1[k] = 1200 * Math.log2(sub[k].f1 / ref1);
        c2[k] = 1200 * Math.log2(sub[k].f2 / ref2);
        amp[k] = sub[k].amp1;
      }
      const m = analyzeCentsWindow(c1, c2, amp, rate);
      const t = 0.5 * (sub[0].t + sub.at(-1).t);
      // Strict physical separation:
      // - Harmonic lockstep >= 0.72 (vetoes 2-note chord beating & mix interference)
      // - Warble peak (10.5-26 Hz) >= 16 cents & sharp spectral ratio >= 2.8
      // - Dominates natural vibrato band (4.8-8.2 Hz) by >= 2.2x
      // - Low carrier AM CV (< 0.25; pure FM warble is ~0.02-0.08, two-note chord beating is ~0.35-0.55)
      const hit =
        m.lockstep >= 0.72 &&
        m.warble.peakCents >= 16 &&
        m.warble.ratio >= 2.8 &&
        m.warble.peakCents / (m.vib.peakCents + 2.0) >= 2.2 &&
        m.amCv < 0.25;
      rows.push({ t, hit, f0: ref1, warbleHz: m.warble.peakHz, warbleCents: m.warble.peakCents, lockstep: m.lockstep });
    }
  }

  const hits = rows.filter((r) => r.hit);
  const events = [];
  for (const grp of groupRows(hits, 0.35)) {
    if (grp.length < 3) continue;
    const medW = median(grp.map((r) => r.warbleHz));
    const stable = grp.filter((r) => Math.abs(r.warbleHz - medW) <= 3.0);
    if (stable.length < 3) continue;
    const a = stable[0].t, b = stable.at(-1).t;
    if (b - a > 5.0 || a < 0.35 || b > dur - 0.35) continue;

    // Bidirectional flank veto: if track has persistent warble across flanks, treat as deliberate effect
    const left = rows.filter((r) => r.t >= a - 2.0 && r.t <= a - 0.35);
    const right = rows.filter((r) => r.t >= b + 0.35 && r.t <= b + 2.0);
    if (left.length >= 3 && left.filter((r) => r.hit).length / left.length >= 0.35) continue;
    if (right.length >= 3 && right.filter((r) => r.hit).length / right.length >= 0.35) continue;

    const best = stable.reduce((p, q) => (p.warbleCents > q.warbleCents ? p : q));
    events.push({
      kind: 'vocal-warble',
      band: 'vocal-fm',
      channel: 0,
      startSec: Math.max(0, best.t - 0.12),
      endSec: Math.min(dur, best.t + 0.12),
      firstSec: a,
      lastSec: b,
      fundamentalHz: +best.f0.toFixed(1),
      warbleHz: +best.warbleHz.toFixed(1),
      warbleCents: +best.warbleCents.toFixed(1),
      harmonicLockstep: +best.lockstep.toFixed(2),
      matchedFrames: stable.length,
      autoProcessAllowed: false,
    });
  }
  return events;
}

// 2. Localized Instrument/Vocal Pitch Instability (Non-monotonic Wow / Microtonal Drift 0.8-4.0 Hz)
export function scanPitchInstability(channels, sr) {
  if (sr < 32000) return [];
  const mid = getMidSignal(channels);
  if (mid.length < sr * 2.5) return [];
  const dur = mid.length / sr;

  const { frames, rate } = extractHarmonicPitchTrack(mid, sr);
  const notes = segmentSustainedNotes(frames, rate);
  const winLen = Math.round(rate * 1.1);
  const step = Math.max(6, Math.round(rate * 0.10));

  const rows = [];
  for (const seg of notes) {
    for (let i = 0; i + winLen <= seg.length; i += step) {
      const sub = seg.slice(i, i + winLen);
      const ref1 = median(sub.map((f) => f.f1));
      const ref2 = median(sub.map((f) => f.f2));
      const c1 = new Float64Array(winLen), c2 = new Float64Array(winLen), amp = new Float64Array(winLen);
      for (let k = 0; k < winLen; k++) {
        c1[k] = 1200 * Math.log2(sub[k].f1 / ref1);
        c2[k] = 1200 * Math.log2(sub[k].f2 / ref2);
        amp[k] = sub[k].amp1;
      }
      const m = analyzeCentsWindow(c1, c2, amp, rate);
      const t = 0.5 * (sub[0].t + sub.at(-1).t);

      // Physical separation:
      // - Harmonic lockstep >= 0.78 (both f0 and 2*f0 drift together in cents)
      // - Slow wow/drift (0.7-3.5 Hz) peak >= 22 cents, detrended excursion >= 36 cents
      // - Smooth (not discrete semitone note jump: maxStepCents < 18 cents per 5ms frame)
      // - Non-monotonic (detrended slow range >= 1.15x monotonic linear portamento slope)
      // - Dominates natural vibrato (4.8-8.2 Hz) and fast warble (10.5-26 Hz)
      const hit =
        m.lockstep >= 0.78 &&
        m.slow.peakCents >= 22 &&
        m.slowRangeCents >= 36 &&
        m.slowRangeCents <= 220 &&
        m.maxStepCents < 18 &&
        m.slowRangeCents > m.slopeTotalCents * 1.15 &&
        m.slow.peakCents / (m.vib.peakCents + 2.0) >= 2.0 &&
        m.slow.peakCents / (m.warble.peakCents + 2.0) >= 2.0 &&
        m.amCv < 0.45;
      const bg = m.lockstep >= 0.65 && m.slow.peakCents >= 14 && m.slowRangeCents >= 22;
      rows.push({ t, hit, bg, f0: ref1, driftHz: m.slow.peakHz, driftCents: m.slow.peakCents, rangeCents: m.slowRangeCents, lockstep: m.lockstep });
    }
  }

  const hits = rows.filter((r) => r.hit);
  const events = [];
  for (const grp of groupRows(hits, 0.45)) {
    if (grp.length < 3) continue;
    const a = grp[0].t, b = grp.at(-1).t;
    if (b - a > 5.0 || a < 0.55 || b > dur - 0.55) continue;

    // Require BOTH flanks to exist and be pitch-stable (gap >= 0.62s > winLen/2=0.55s so flank
    // windows are strictly disjoint from the wow region) -> vetoes whole-track lofi tape wow / chorus!
    const left = rows.filter((r) => r.t >= a - 2.4 && r.t <= a - 0.62);
    const right = rows.filter((r) => r.t >= b + 0.62 && r.t <= b + 2.4);
    if (left.length < 2 || right.length < 2) continue;
    const lBg = left.filter((r) => r.bg).length / left.length;
    const rBg = right.filter((r) => r.bg).length / right.length;
    if (lBg >= 0.35 || rBg >= 0.35) continue;

    const best = grp.reduce((p, q) => (p.driftCents > q.driftCents ? p : q));
    events.push({
      kind: 'pitch-instability',
      band: 'pitch-drift',
      channel: 0,
      startSec: Math.max(0, best.t - 0.15),
      endSec: Math.min(dur, best.t + 0.15),
      firstSec: a,
      lastSec: b,
      fundamentalHz: +best.f0.toFixed(1),
      driftHz: +best.driftHz.toFixed(2),
      driftCents: +best.driftCents.toFixed(1),
      excursionCents: +best.rangeCents.toFixed(1),
      harmonicLockstep: +best.lockstep.toFixed(2),
      matchedFrames: grp.length,
      autoProcessAllowed: false,
    });
  }
  return events;
}
