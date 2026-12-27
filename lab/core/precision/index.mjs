// RL-09 /lab/ Integration Bridge Prototype (Isolated — does NOT touch production restoration-lab/ yet).
// Demonstrates the exact minimal Worker-compatible JSON contract for plugging RL-07D~G precision
// cue detection + RL-08A~C opt-in localized surgical restoration into restoration-lab/workers/restoration-worker.mjs.
import {reviewDistortion} from './review.mjs';
import {REPAIR_REGISTRY} from './processors.mjs';
import {runLocalizedRestoration} from './orchestrator.mjs?v=114';

export function runPrecisionScan(channels, sampleRate, retainGroups) {
  const t0 = performance.now();
  const groups = reviewDistortion(channels, sampleRate);
  retainGroups?.(groups);
  const cues = groups.map((g, idx) => {
    const primary = g.evidence[0] || {};
    const repairSpec = REPAIR_REGISTRY[primary.kind] || null;
    return {
      cueId: `C${String(idx + 1).padStart(2, '0')}`,
      kind: primary.kind || 'unknown',
      band: primary.band || 'full',
      startSec: +g.startSec.toFixed(3),
      endSec: +g.endSec.toFixed(3),
      listen: g.listen.map((v) => +v.toFixed(3)),
      prompt: g.prompt,
      repairable: Boolean(repairSpec),
      processorId: repairSpec?.id || null,
      processorLabel: repairSpec?.label || null,
      autoProcessAllowed: false,
      evidenceCount: g.evidence.length,
    };
  });
  return {
    ok: true,
    cues,
    repairableCount: cues.filter((c) => c.repairable).length,
    reviewOnlyCount: cues.filter((c) => !c.repairable).length,
    timingMs: +(performance.now() - t0).toFixed(1),
  };
}

export function runPrecisionRepair(channels, sampleRate, options = {}) {
  const t0 = performance.now();
  const res = runLocalizedRestoration({ channels, sampleRate }, options);
  return {
    ok: true,
    status: res.status,
    modified: res.modified,
    channels: res.channels,
    sampleRate,
    applied: res.applied.map((a) => ({
      kind: a.kind,
      processorId: a.processorId,
      label: a.label,
      strength: a.strength,
      startSec: a.startSec,
      endSec: a.endSec,
      outsideChanged: a.stageAudit.outsideChanged,
      target: a.target,
    })),
    rolledBack: res.rolledBack.map((r) => ({
      kind: r.kind,
      processorId: r.processorId,
      startSec: r.startSec,
      endSec: r.endSec,
      reason: r.reason,
    })),
    reviewOnly: res.reviewOnly,
    cumulativeAudit: res.cumulativeAudit,
    timingMs: +(performance.now() - t0).toFixed(1),
  };
}
