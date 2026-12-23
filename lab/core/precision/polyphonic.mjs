// RL-07F Mono-Summed & Polyphonic Upper-Harmonic Tail Surge Detector (Read-only).
// Detects localized stereo-to-mono summed instrument nonlinear distortion where mid-band
// single-channel cubic phase cancels, while upper-band (7-16 kHz) tonal harmonics still retain
// opposing cubic phase, low spectral flatness, and a bilateral energy surge over both flanks.
import {fftInPlace, makeHann} from '../dsp-math.mjs';

function attacks(x, sr) {
  const n = Math.round(sr * 0.01);
  const bins = new Uint8Array(Math.ceil(x.length / n));
  let env = 0, edge = 0;
  for (let i = 0; i < bins.length; i++) {
    let p = 0, d = 0;
    for (let j = i * n; j < Math.min(x.length, (i + 1) * n); j++) {
      const z = x[j], diff = z - (j ? x[j - 1] : z);
      p += z * z; d += diff * diff;
    }
    if (p > 2.8 * env + n * 1e-4 || d > 5 * edge + n * 1e-5) {
      bins.fill(1, Math.max(0, i - 2), i + 6);
    }
    env = Math.max(p, env * 0.8);
    edge = Math.max(d, edge * 0.8);
  }
  return (t) => bins[Math.floor(t * sr / n)];
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

function groupRuns(rows, gap) {
  const out = [];
  for (const r of rows) {
    const last = out.at(-1);
    if (!last || r.t - last.at(-1).t > gap) out.push([r]);
    else last.push(r);
  }
  return out;
}

export function scanMonoPolyHarmonics(channels, sr) {
  if (sr < 40000) return [];
  const events = [];
  const n = 2 ** Math.round(Math.log2(sr * 0.042)), hop = n >> 1;
  const win = makeHann(n);
  const hi0 = Math.ceil(7000 * n / sr), hi1 = Math.min(n / 2 - 1, Math.floor(10000 * n / sr));
  const air0 = Math.ceil(10000 * n / sr), air1 = Math.min(n / 2 - 1, Math.floor(16000 * n / sr));

  for (const [channel, x] of channels.entries()) {
    if (x.length < sr * 2.0) continue;
    const onset = attacks(x, sr);
    const a = new Float64Array(n), b = new Float64Array(n);
    const u = new Float64Array(n), v = new Float64Array(n);
    const rows = [];

    for (let j = 0; j + n <= x.length; j += hop) {
      let p = 0;
      b.fill(0); v.fill(0);
      for (let i = 0; i < n; i++) {
        const z = x[j + i];
        p += z * z;
        a[i] = win[i] * z;
        u[i] = a[i] * z * z;
      }
      const t = (j + hop) / sr;
      const rms = Math.sqrt(p / n);
      if (rms < 0.015) {
        rows.push({ t, valid: false, hi: 0, air: 0, hidb: -120, airdb: -120, hiFlat: 1, onset: !!onset(t) });
        continue;
      }
      // Remove first-order linear component of cubic waveform
      const lin = 3 * p / n;
      for (let i = 0; i < n; i++) u[i] -= lin * a[i];
      fftInPlace(a, b, false);
      fftInPlace(u, v, false);

      const bandMetrics = (k0, k1) => {
        let pp = 0, qq = 0, pq = 0, logS = 0, cnt = 0;
        for (let i = k0; i < k1; i++) {
          const m2 = a[i] * a[i] + b[i] * b[i];
          const q2 = u[i] * u[i] + v[i] * v[i];
          pp += m2; qq += q2; pq += a[i] * u[i] + b[i] * v[i];
          logS += Math.log(m2 + 1e-24);
          cnt++;
        }
        const mean = pp / Math.max(1, cnt);
        return {
          corr: pq / Math.sqrt(pp * qq + 1e-30),
          db: 10 * Math.log10(pp / (n * p) + 1e-20),
          flat: Math.exp(logS / Math.max(1, cnt)) / Math.max(1e-24, mean),
        };
      };
      const hi = bandMetrics(hi0, hi1);
      const air = bandMetrics(air0, air1);
      rows.push({
        t,
        valid: true,
        rms,
        hi: hi.corr,
        air: air.corr,
        hidb: hi.db,
        airdb: air.db,
        hiFlat: hi.flat,
        airFlat: air.flat,
        onset: !!onset(t),
      });
    }

    // Track-level baseline estimation isn't enough; compare each candidate frame against local flanks.
    // First shortlist tonal, opposing-cubic-phase upper tail frames (excludes broadband cymbal/bed attacks where corr ~ 0 and flat ~ 0.56).
    const shortlist = rows.filter(
      (r) =>
        r.valid &&
        !r.onset &&
        r.hi < -0.26 &&
        r.air < -0.32 &&
        r.hiFlat < 0.50 &&
        r.hidb > -68 &&
        r.airdb > -84 &&
        r.airdb - r.hidb > -24
    );

    const runs = groupRuns(shortlist, 0.045).filter((g) => g.length >= 4);
    const dur = x.length / sr;

    for (const seg of groupRuns(runs.flat(), 0.75)) {
      const aT = seg[0].t, bT = seg.at(-1).t;
      if (bT - aT < 0.20 || bT - aT > 5.0 || seg.length < 8 || aT < 0.45 || bT > dur - 0.45) continue;

      const left = rows.filter((r) => r.valid && !r.onset && r.t >= aT - 1.55 && r.t <= aT - 0.14);
      const right = rows.filter((r) => r.valid && !r.onset && r.t >= bT + 0.14 && r.t <= bT + 1.55);
      if (left.length < 12 || right.length < 12) continue;
      if (left.at(-1).t - left[0].t < 0.5 || right.at(-1).t - right[0].t < 0.5) continue;

      const segHiDb = median(seg.map((r) => r.hidb));
      const segAirDb = median(seg.map((r) => r.airdb));
      const flankHiL = median(left.map((r) => r.hidb));
      const flankHiR = median(right.map((r) => r.hidb));
      const flankAirL = median(left.map((r) => r.airdb));
      const flankAirR = median(right.map((r) => r.airdb));

      // Require clear bilateral upper-tail surge above BOTH left and right flanks!
      // Continuous rock overdrive has dHi ~ 0.9 dB, dAir ~ 1.4 dB -> cleanly rejected.
      const dHi = segHiDb - Math.max(flankHiL, flankHiR);
      const dAir = segAirDb - Math.max(flankAirL, flankAirR);
      if (dHi < 7.0 || dAir < 11.0) continue;

      // Also verify the segment maintains tonal cubic phase throughout (not an unrelated bright bed)
      const medHiCorr = median(seg.map((r) => r.hi));
      const medAirCorr = median(seg.map((r) => r.air));
      if (medHiCorr > -0.32 || medAirCorr > -0.40) continue;

      const best = seg.reduce((p, q) =>
        p.hi * p.air * Math.pow(10, p.airdb / 20) > q.hi * q.air * Math.pow(10, q.airdb / 20) ? p : q
      );
      events.push({
        kind: 'mono-upper-harmonics',
        band: 'upper-mono',
        channel,
        startSec: Math.max(0, best.t - 0.015),
        endSec: Math.min(dur, best.t + 0.015),
        firstSec: aT,
        lastSec: bT,
        deltaHiDb: +dHi.toFixed(1),
        deltaAirDb: +dAir.toFixed(1),
        phaseAgreement: +(-medAirCorr).toFixed(2),
        matchedFrames: seg.length,
        autoProcessAllowed: false,
      });
    }
  }
  return events;
}
