// RL-08C Closed-Loop Localized Restoration Orchestrator with Adaptive Strength Step-Down & Automatic Rollback.
// Flow:
//   DETECT (RL-07D~G) -> CLASSIFY (repairable vs review-only)
//   -> TRY STRENGTH LADDER [1.0, 0.7, 0.45, 0.25]
//   -> LOCALIZED REPAIR (RL-08A) -> TARGET & SAFETY AUDIT (RL-08B) -> CUMULATIVE BASE AUDIT
//   -> ACCEPT | STEP DOWN | AUTOMATIC BIT-EXACT ROLLBACK
import {reviewDistortion} from './review.mjs';
import {REPAIR_REGISTRY} from './processors.mjs';
import {makeSnapshot, auditRestoration, measureTargetImprovement} from './audit.mjs?v=114';

const DEFAULT_LADDER = [1.0, 0.72, 0.5, 0.35, 0.22];

// Deduplicate per-channel events of the same kind overlapping in time so stereo repair runs once cleanly
function deduplicateEvents(groups) {
  const flat = groups.flatMap((g) => g.evidence);
  const out = [];
  for (const ev of flat) {
    const a = ev.firstSec ?? ev.startSec;
    const b = ev.lastSec ?? ev.endSec;
    const dup = out.find((o) => {
      if (o.kind !== ev.kind) return false;
      const oa = o.firstSec ?? o.startSec;
      const ob = o.lastSec ?? o.endSec;
      return Math.min(b, ob) - Math.max(a, oa) >= -0.15;
    });
    if (dup) {
      dup.firstSec = Math.min(dup.firstSec ?? dup.startSec, a);
      dup.lastSec = Math.max(dup.lastSec ?? dup.endSec, b);
      dup.startSec = Math.min(dup.startSec, ev.startSec);
      dup.endSec = Math.max(dup.endSec, ev.endSec);
    } else {
      out.push({ ...ev });
    }
  }
  return out;
}

export function runLocalizedRestoration(input, options = {}) {
  const {
    strengthLadder = DEFAULT_LADDER,
    allowKinds = null, // optional Set/Array filter
    customProcessorOverride = null, // strictly for sabotage/rollback testing
  } = options;

  const sr = input.sampleRate;
  // Built-in processors write into copies. Keep a defensive copy for custom processors.
  const origChannels = customProcessorOverride ? input.channels.map(c => c.slice()) : input.channels;
  const source = options.sourceSnapshot;
  const baseSnap = options.compact && !customProcessorOverride && source?.channels === origChannels
    && source.sampleRate === sr && source.analysis?.ok ? source : makeSnapshot(origChannels, sr);

  // 1. Detect all candidate anomalies with RL-07D~G unified engine (read-only)
  const detectedGroups = baseSnap.groups ?? reviewDistortion(baseSnap.channels, sr);
  const events = deduplicateEvents(detectedGroups);

  let safeSnap = baseSnap;
  const applied = [];
  const rolledBack = [];
  const reviewOnly = [];

  // Local to a single run. Accepted stages always create a fresh snapshot.
  const scans = new WeakMap();
  let eventIndex = 0;
  for (const ev of events) {
    eventIndex++;
    if (allowKinds && !allowKinds.includes(ev.kind)) {
      reviewOnly.push({ kind: ev.kind, startSec: ev.startSec, endSec: ev.endSec, reason: 'excluded-by-scope' });
      continue;
    }

    const spec = customProcessorOverride?.[ev.kind] || REPAIR_REGISTRY[ev.kind];
    if (!spec) {
      reviewOnly.push({
        kind: ev.kind,
        startSec: ev.startSec,
        endSec: ev.endSec,
        reason: 'review-only-non-auto-repairable',
      });
      continue;
    }

    let acceptedStage = null;
    const attempts = [];

    // 2. Adaptive Strength Ladder: try strongest safe candidate down to gentlest conservative pass
    let attempt = 0;
    for (const strength of strengthLadder) {
      attempt++;
      options.onAttempt?.(eventIndex, events.length, attempt, strengthLadder.length);
      const res = spec.fn(safeSnap.channels, sr, ev, strength);
      if (!res?.applied) {
        attempts.push({ strength, accepted: false, reason: 'no-op' });
        continue;
      }

      // The compact worker result excludes failed-attempt diagnostics. Reject
      // ineffective edits before doing another whole-track FFT and quality audit.
      // A candidate that can be committed still passes every original gate.
      let targetCheck;
      if (options.compact && !customProcessorOverride) {
        targetCheck = measureTargetImprovement(safeSnap, {channels:res.channels}, ev, scans);
        if (!targetCheck.improved) continue;
        // AM candidates still require the actual post-edit roughness and full audit.
        if (ev.kind === 'metallic-am') targetCheck = null;
      }
      let candSnap;
      try {
        candSnap = makeSnapshot(res.channels, sr);
      } catch {
        attempts.push({ strength, accepted: false, reason: 'invalid-audio' });
        continue;
      }

      // 3. RL-08B Stage Audit (includes bit-exact out-of-window verification!)
      const stageAudit = auditRestoration(safeSnap, candSnap, {
        maskRange: res.maskRange,
        processorIds: [spec.id],
      });

      // 4. Target Defect Reduction Verification
      targetCheck ??= measureTargetImprovement(safeSnap, candSnap, ev, scans);

      // 5. Cumulative Audit against original untouched base
      if (options.compact && !customProcessorOverride && !stageAudit.pass) continue;
      const cumAudit = safeSnap === baseSnap
        ? stageAudit
        : auditRestoration(baseSnap, candSnap, {
            maskRange: null, // cumulative across multiple event windows
            processorIds: [...applied.map((x) => x.processorId), spec.id],
          });

      if (stageAudit.pass && cumAudit.pass && targetCheck.improved) {
        acceptedStage = {
          kind: ev.kind,
          processorId: spec.id,
          label: spec.label,
          strength,
          maskRange: res.maskRange,
          startSec: +(res.maskRange[0] / sr).toFixed(3),
          endSec: +(res.maskRange[1] / sr).toFixed(3),
          target: targetCheck,
          stageAudit,
          cumAudit,
          attempts,
        };
        safeSnap = candSnap;
        break;
      }

      const reasons = [];
      if (!stageAudit.pass) reasons.push(...stageAudit.issues.map((i) => 'stage:' + i));
      if (!cumAudit.pass) reasons.push(...cumAudit.issues.map((i) => 'cum:' + i));
      if (!targetCheck.improved) reasons.push('target-not-improved');
      attempts.push({ strength, accepted: false, reasons, target: targetCheck, stageAudit });
    }

    if (acceptedStage) {
      applied.push(acceptedStage);
    } else {
      // Automatic Rollback: safeSnap stays strictly at last verified state (or bit-exact baseSnap)
      rolledBack.push({
        kind: ev.kind,
        processorId: spec.id,
        startSec: +ev.startSec.toFixed(3),
        endSec: +ev.endSec.toFixed(3),
        attempts,
        reason: 'auto-rolled-back-to-safe-state',
      });
    }
  }

  const modified = safeSnap !== baseSnap;
  const status = modified
    ? 'restored-verified'
    : rolledBack.length > 0
      ? 'rolled-back'
      : 'preserved';

  return {
    status,
    modified,
    sampleRate: sr,
    channels: modified && !customProcessorOverride ? safeSnap.channels : safeSnap.channels.map(c => c.slice()),
    detectedCount: events.length,
    applied,
    rolledBack,
    reviewOnly,
    cumulativeAudit: modified ? auditRestoration(baseSnap, safeSnap, { processorIds: applied.map((x) => x.processorId) }) : null,
  };
}
