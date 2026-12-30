/**
 * MASTER STUDIO® RESTORATION LAB — Restoration Orchestration Engine (Phase 3)
 *
 * Strictly enforces CR-01 Causal Stage Topology:
 *   Stage 1: R05 Limited Clipping & Click Repair
 *   Stage 2: R04 Stereo & Phase Stabilization
 *   Stage 3: R03 Adaptive Artifact Suppression
 *   Stage 4: R01 Adaptive Spectral Correction
 *   Stage 5: R02 Transient Preservation & Enhancement
 *   Stage 6: R06 Dynamic Recovery (Experimental OFF by default)
 *
 * Modes:
 * - 'analysis_only': Analyze + Detect only, returns exact original audio untouched.
 * - 'conservative' (default): Auto-select ONLY high-confidence eligible defects with bounded strength.
 * - 'manual': Run user-selected modules with explicit per-module strengths (still guarded by Quality Gate).
 * - 'experimental': Enables R06 upward expansion alongside conservative rules.
 *
 * Every active stage runs through Quality Gate:
 * - PASS     -> Commit
 * - WARNING  -> Retry once at 50% reduced strength; if still FAIL -> Rollback
 * - FAIL     -> Immediate bit-exact Rollback
 * - UNKNOWN  -> In conservative mode, rollback (do no harm when benefit is unproven); in manual mode, retain with UNKNOWN tag.
 */

import { analyzeAudio } from './analysis-engine.mjs';
import { detectDefects } from './defect-detector.mjs';
import { evaluateQualityGate } from './quality-gate.mjs?v=117';
import { reduceMetallicAM } from '../processors/metallic-guard.mjs?v=117';
import { RollbackManager } from './rollback-manager.mjs';
import { clamp } from './dsp-math.mjs';

import { processClippingRepair } from '../processors/clipping-repair.mjs';
import { processPhaseStabilization } from '../processors/phase-stabilization.mjs';
import { processArtifactSuppression } from '../processors/artifact-suppression.mjs';
import { processSpectralRestoration } from '../processors/spectral-restoration.mjs';
import { processTransientEnhancement } from '../processors/transient-enhancement.mjs';
import { processDynamicRecovery } from '../processors/dynamic-recovery.mjs';

const DEFAULT_PROCESSORS = Object.freeze({
  R05: processClippingRepair,
  R04: processPhaseStabilization,
  R03: processArtifactSuppression,
  R01: processSpectralRestoration,
  R02: processTransientEnhancement,
  R06: processDynamicRecovery,
});

// Strict CR-01 causal execution order
const CAUSAL_ORDER = Object.freeze(['R05', 'R04', 'R03', 'R01', 'R02', 'R06']);

// Conservative mode hard upper caps on strength per processor
const CONSERVATIVE_MAX_STRENGTH = Object.freeze({
  R05: 0.75,
  R04: 0.75,
  R03: 0.60,
  R01: 0.55,
  R02: 0.50,
  R06: 0.35,
});

function buildExecutionPlan(detection, options) {
  const mode = options.mode || 'conservative';
  if (mode === 'analysis_only') return [];

  const manualModules = options.modules || {};
  const plan = [];

  // Map eligible findings by processor
  const byProc = new Map();
  for (const f of detection.findings) {
    if (!f.recommendedProcessor) continue;
    const list = byProc.get(f.recommendedProcessor) || [];
    list.push(f);
    byProc.set(f.recommendedProcessor, list);
  }

  let r03SuppressesHf = false;

  for (const procId of CAUSAL_ORDER) {
    const cap = CONSERVATIVE_MAX_STRENGTH[procId] ?? 0.6;
    const related = byProc.get(procId) || [];

    if (mode === 'manual') {
      const cfg = manualModules[procId];
      if (!cfg || !cfg.enabled) continue;
      const strength = clamp(cfg.strength ?? 0.5, 0, 1);
      plan.push({
        processorId: procId,
        strength,
        targetDefectIds: related.filter(f => f.detected).map(f => f.defectId),
        finding: related.find(f => f.detected) || null,
        allowExperimental: procId === 'R06',
        force: Boolean(cfg.force),
      });
      continue;
    }

    // Conservative or Experimental auto-selection
    if (procId === 'R06') {
      if (mode !== 'experimental') continue;
      const d05 = detection.findings.find(f => f.defectId === 'D05' && f.detected && f.confidence >= 0.65);
      if (d05) {
        plan.push({
          processorId: 'R06',
          strength: Math.min(cap, d05.recommendedStrength || 0.3),
          targetDefectIds: ['D05'],
          finding: d05,
          allowExperimental: true,
        });
      }
      continue;
    }

    const eligible = related.filter(f => f.autoProcessAllowed);
    if (!eligible.length) continue;

    // Conflict prevention: if R03 already suppresses HF artifacts/comb, prevent R01 from double-cutting same HF defects
    if (procId === 'R01' && r03SuppressesHf) {
      const nonHfEligible = eligible.filter(f => f.defectId !== 'D02');
      if (!nonHfEligible.length) continue;
    }

    const strongest = eligible.reduce((a, b) => (b.severity * b.confidence > a.severity * a.confidence ? b : a));
    const strength = clamp(strongest.recommendedStrength, 0.1, cap);
    if (procId === 'R03' && eligible.some(f => f.defectId === 'D02' || f.defectId === 'D12')) {
      r03SuppressesHf = true;
    }
    plan.push({
      processorId: procId,
      strength,
      targetDefectIds: eligible.map(f => f.defectId),
      finding: strongest,
      allowExperimental: false,
    });
  }

  return plan;
}

export function orchestrateRestoration(input, options = {}) {
  const t0 = performance.now();
  const mode = options.mode || 'conservative';
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const processors = { ...DEFAULT_PROCESSORS, ...(options.processorOverrides || {}) };

  onProgress?.({ stage: 'analyze_input', pct: 10 });
  const initialAnalysis = (options.analyzeInput || analyzeAudio)(input);
  if (!initialAnalysis.ok) {
    return {
      ok: false,
      mode,
      initialAnalysis,
      initialDetection: null,
      finalAnalysis: null,
      finalDetection: null,
      qualityGate: null,
      channels: null,
      plan: [],
      stageReports: [],
      modified: false,
      timingMs: +(performance.now() - t0).toFixed(2),
    };
  }

  const initialDetection = detectDefects(initialAnalysis);
  let plan = buildExecutionPlan(initialDetection, { ...options, mode });
  const dedicated = mode === 'manual' && plan.length === 1 && plan[0].processorId === 'R01'
    && options.modules.R01.metalOnly;
  const hf = initialAnalysis.analysis.timeFreq?.hfModulation;
  const candidate = mode === 'conservative' && !options.processorOverrides
    && plan.every(step => ['R03', 'R01', 'R02'].includes(step.processorId)
      && step.targetDefectIds.every(id => id === 'D02' || id === 'D03'))
    && ((hf?.roughness >= 0.3 && hf.bandShareDb >= -24)
      || initialDetection.findings.some(f => f.defectId === 'D02' && f.detected));
  // Prefer a confirmed narrow correction to broad HF attenuation. Keep other repair
  // recipes intact, and never fall back to tone shaping for a dedicated request.
  let firstPass;
  if (dedicated || candidate) {
    const strength = dedicated ? Math.min(0.55, plan[0].strength) : 0.5;
    firstPass = reduceMetallicAM(input.channels, input.sampleRate, strength);
    if (dedicated || firstPass.applied || firstPass.stats.frames) {
      plan = [{processorId: 'R01', targetDefectIds: ['D02'], strength, metalOnly: true}];
    }
  }


  // Zero eligible defects or analysis_only -> exact bit-identical passthrough!
  if (plan.length === 0) {
    onProgress?.({ stage: 'complete', pct: 100 });
    return {
      ok: true,
      mode,
      initialAnalysis,
      initialDetection,
      finalAnalysis: initialAnalysis,
      finalDetection: initialDetection,
      qualityGate: {
        status: 'PASS',
        checks: [],
        targetImprovements: [],
        summary: mode === 'analysis_only'
          ? 'Analysis-only mode: audio left bit-identical.'
          : 'No high-confidence auto-eligible defects detected: audio left bit-identical (zero over-processing).',
      },
      channels: input.channels.map(c => c.slice()),
      plan: [],
      stageReports: [],
      rollbackHistory: [],
      modified: false,
      timingMs: +(performance.now() - t0).toFixed(2),
    };
  }
  const rollback = new RollbackManager(input.channels);

  let curAnalysis = initialAnalysis;
  const stageReports = [];
  let anyAccepted = false;

  for (let idx = 0; idx < plan.length; idx++) {
    const step = plan[idx];
    const fn = processors[step.processorId];
    onProgress?.({ stage: step.processorId, pct: Math.round(20 + (idx / plan.length) * 65) });

    if (typeof fn !== 'function') {
      rollback.recordBypass(step.processorId, { reason: 'missing_processor' });
      continue;
    }

    const preSnapshot = rollback.snapshot();
    const runAttempt = (attemptStrength) => {
      const procOut = step.metalOnly
        ? (attemptStrength === step.strength ? firstPass : reduceMetallicAM(preSnapshot, input.sampleRate, attemptStrength))
        : fn(preSnapshot, input.sampleRate, curAnalysis.analysis, step.finding, {
        strength: attemptStrength,
        conservative: mode === 'conservative',
        allowExperimental: step.allowExperimental,
        force: step.force,
      });
      if (!procOut || !procOut.applied) {
        return { procOut, postAnalysis: null, gate: null };
      }
      const postAnalysis = analyzeAudio({
        channels: procOut.channels,
        sampleRate: input.sampleRate,
        label: `${input.label || 'track'}_${step.processorId}`,
      });
      const gate = evaluateQualityGate({
        pairedAM: step.metalOnly ? procOut.stats.channels : null,
        beforeAnalysis: curAnalysis,
        afterAnalysis: postAnalysis,
        beforeChannels: preSnapshot,
        afterChannels: procOut.channels,
        targetDefectIds: step.targetDefectIds,
        processorId: step.processorId,
      });
      return { procOut, postAnalysis, gate };
    };

    let attempt = runAttempt(step.strength);

    if (!attempt.procOut?.applied) {
      rollback.recordBypass(step.processorId, { reason: 'processor_bypassed', stats: attempt.procOut?.stats });
      stageReports.push({
        processorId: step.processorId,
        targetDefectIds: step.targetDefectIds,
        requestedStrength: step.strength,
        effectiveStrength: 0,
        decision: 'bypassed',
        gateStatus: 'PASS',
        stats: attempt.procOut?.stats || {},
        warnings: attempt.procOut?.warnings || [],
      });
      continue;
    }

    // WARNING -> automatically reduce strength by 50% and re-verify once
    let retried = false;
    if (attempt.gate.status === 'WARNING') {
      retried = true;
      const reducedStrength = +(step.strength * 0.5).toFixed(3);
      const retryAttempt = runAttempt(reducedStrength);
      if (retryAttempt.procOut?.applied && (retryAttempt.gate.status === 'PASS' || retryAttempt.gate.status === 'WARNING')) {
        attempt = retryAttempt;
      }
    }

    // Decision rules
    const mustRollback =
      (step.metalOnly && attempt.gate.status !== 'PASS') ||
      attempt.gate.status === 'FAIL' ||
      (mode === 'conservative' && attempt.gate.status === 'UNKNOWN');

    if (mustRollback) {
      rollback.rollback(step.processorId, preSnapshot, {
        gateStatus: attempt.gate.status,
        reason: attempt.gate.summary,
      });
      stageReports.push({
        processorId: step.processorId,
        targetDefectIds: step.targetDefectIds,
        requestedStrength: step.strength,
        effectiveStrength: 0,
        retried,
        decision: 'rolled_back',
        gateStatus: attempt.gate.status,
        gateChecks: attempt.gate.checks,
        targetImprovements: attempt.gate.targetImprovements,
        stats: attempt.procOut.stats,
        warnings: [...(attempt.procOut.warnings || []), attempt.gate.summary],
      });
    } else {
      rollback.commit(step.processorId, attempt.procOut.channels, {
        gateStatus: attempt.gate.status,
        effectiveStrength: attempt.procOut.effectiveStrength,
      });
      curAnalysis = attempt.postAnalysis;
      anyAccepted = true;
      stageReports.push({
        processorId: step.processorId,
        targetDefectIds: step.targetDefectIds,
        requestedStrength: step.strength,
        effectiveStrength: attempt.procOut.effectiveStrength,
        retried,
        decision: retried ? 'accepted_reduced' : 'accepted',
        gateStatus: attempt.gate.status,
        gateChecks: attempt.gate.checks,
        targetImprovements: attempt.gate.targetImprovements,
        stats: attempt.procOut.stats,
        warnings: attempt.procOut.warnings || [],
      });
    }
  }

  onProgress?.({ stage: 'final_validation', pct: 92 });
  const finalChannels = rollback.getOutput();
  const finalAnalysis = anyAccepted ? curAnalysis : initialAnalysis;
  const finalDetection = anyAccepted ? detectDefects(finalAnalysis) : initialDetection;
  const allTargetIds = [...new Set(stageReports.filter(s => s.decision.startsWith('accepted')).flatMap(s => s.targetDefectIds))];
  const acceptedProcIds = stageReports.filter(s => s.decision.startsWith('accepted')).map(s => s.processorId);
  const finalQualityGate = anyAccepted
    ? evaluateQualityGate({
        pairedAM: plan[0].metalOnly ? stageReports[0].stats.channels : null,
        beforeAnalysis: initialAnalysis,
        afterAnalysis: finalAnalysis,
        beforeChannels: input.channels,
        afterChannels: finalChannels,
        targetDefectIds: allTargetIds,
        processorId: acceptedProcIds[0] || null,
        processorIds: acceptedProcIds,
      })
    : {
        status: 'PASS',
        checks: [],
        targetImprovements: [],
        summary: 'All candidate stages rolled back or bypassed: original audio preserved bit-identically.',
      };

  onProgress?.({ stage: 'complete', pct: 100 });
  return {
    ok: true,
    mode,
    initialAnalysis,
    initialDetection,
    finalAnalysis,
    finalDetection,
    qualityGate: finalQualityGate,
    channels: finalChannels,
    plan: plan.map(p => ({ processorId: p.processorId, strength: p.strength, targetDefectIds: p.targetDefectIds })),
    stageReports,
    rollbackHistory: rollback.history,
    modified: anyAccepted,
    timingMs: +(performance.now() - t0).toFixed(2),
  };
}
