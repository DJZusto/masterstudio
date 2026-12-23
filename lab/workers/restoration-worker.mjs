/**
 * MASTER STUDIO® RESTORATION LAB — Dedicated ES Module Web Worker (V0.3 Neural Hybrid)
 *
 * Runs multi-domain analysis, V0.2 causal DSP restoration, BS.1770-4 loudness measurement,
 * and V0.3 real ONNX Runtime Web (WebGPU/WASM) neural spectral restoration off the main thread
 * with Transferable Float32Array buffers, Quality Gate + MNI rollback guardrails, and cancellation.
 */

import { analyzeAudio } from '../core/analysis-engine.mjs';
import { detectDefects } from '../core/defect-detector.mjs';
import { orchestrateRestoration } from '../core/restoration-orchestrator.mjs';
import { evaluateQualityGate } from '../core/quality-gate.mjs';
import { measureLoudness, measureTruePeak } from '../core/dsp-math.mjs';
import { NeuralInferenceAdapter } from '../neural/inference-adapter.mjs';
import { runPrecisionScan, runPrecisionRepair } from '../core/precision/index.mjs';

let activeJobId = 0;
let neuralAdapter = null;

function getNeuralAdapter() {
  if (!neuralAdapter) neuralAdapter = new NeuralInferenceAdapter();
  return neuralAdapter;
}

async function runNeuralHybrid(msg, myJob) {
  const { id, channels, sampleRate, label, options = {} } = msg;
  const neuralStrength = Math.max(0.05, Math.min(1.0, options.neuralStrength ?? 0.60));
  const modelId = options.modelId || 'ms-restorer-specnet-v2';
  const enableVocalN02 = Boolean(options.enableVocalN02);
  const vocalStrength = Math.max(0.05, Math.min(1.0, options.vocalStrength ?? 0.60));
  const enableSpecN01 = options.enableSpecN01 !== false;

  // Step 1: Run V0.2 DSP stages first (e.g., R05 clipping + R04 phase/delay + R03/R01 if enabled)
  const dspMode = options.dspMode || 'conservative';
  const baseRes = orchestrateRestoration(
    { channels, sampleRate, label },
    {
      mode: dspMode,
      modules: options.modules || {},
      onProgress: p => {
        if (myJob === activeJobId) {
          self.postMessage({ type: 'progress', id, stage: p.stage, pct: Math.round(p.pct * 0.25) });
        }
      },
    }
  );
  if (!baseRes.ok || myJob !== activeJobId) return baseRes;

  const adapter = getNeuralAdapter();
  let finalChannels = baseRes.channels;
  let finalAnalysis = baseRes.finalAnalysis;
  let finalDetection = baseRes.finalDetection;
  let modified = baseRes.modified;
  const stageReports = [...baseRes.stageReports];
  let neuralStats = null;
  let vocalStats = null;

  // Step 2A (Optional V0.5 N02): Residual-Conserving Vocal-Stem Targeted Restoration (MS-VocalSep-Mini-v1)
  if (enableVocalN02) {
    const preVCh = finalChannels.map(c => c.slice());
    const preVAn = finalAnalysis;
    const tryVocal = async (str) => {
      const procOut = await adapter.processVocalStemRestoration(preVCh, sampleRate, {
        strength: str,
        onProgress: p => { if (myJob === activeJobId) self.postMessage({ type: 'progress', id, ...p }); },
      });
      if (myJob !== activeJobId) return null;
      const postAnalysis = analyzeAudio({ channels: procOut.channels, sampleRate, label: `${label || 'track'}_N02` });
      const gate = evaluateQualityGate({
        beforeAnalysis: preVAn,
        afterAnalysis: postAnalysis,
        beforeChannels: preVCh,
        afterChannels: procOut.channels,
        targetDefectIds: [],
        processorId: 'R03',
      });
      return { procOut, postAnalysis, gate };
    };
    let vAtt = await tryVocal(vocalStrength);
    if (!vAtt || myJob !== activeJobId) return null;
    let vRetried = false;
    if (vAtt.gate.status === 'WARNING') {
      vRetried = true;
      const retry = await tryVocal(+(vocalStrength * 0.5).toFixed(3));
      if (retry && (retry.gate.status === 'PASS' || retry.gate.status === 'WARNING')) vAtt = retry;
    }
    vocalStats = vAtt.procOut.stats;
    if (vAtt.gate.status === 'FAIL') {
      stageReports.push({
        processorId: 'N02', targetDefectIds: ['D11', 'D06'], requestedStrength: vocalStrength, effectiveStrength: 0,
        retried: vRetried, decision: 'rolled_back', gateStatus: vAtt.gate.status, gateChecks: vAtt.gate.checks,
        targetImprovements: [], stats: vocalStats, warnings: [...(vAtt.procOut.warnings || []), vAtt.gate.summary],
      });
    } else {
      finalChannels = vAtt.procOut.channels;
      finalAnalysis = vAtt.postAnalysis;
      finalDetection = detectDefects(finalAnalysis);
      modified = true;
      stageReports.push({
        processorId: 'N02', targetDefectIds: ['D11', 'D06'], requestedStrength: vocalStrength,
        effectiveStrength: vAtt.procOut.effectiveStrength, retried: vRetried,
        decision: vRetried ? 'accepted_reduced' : 'accepted', gateStatus: vAtt.gate.status, gateChecks: vAtt.gate.checks,
        targetImprovements: [{
          defectId: 'N02', improved: true, metric: 'VocalSep-ONNX',
          before: `${vocalStats.provider.toUpperCase()} (mask=${vocalStats.meanVocalMask})`,
          after: `${vocalStats.inferMs}ms (${vocalStats.realtimeFactor}×RT, deEss=${vocalStats.deEssedFrames}f)`,
        }],
        stats: vocalStats, warnings: vAtt.procOut.warnings || [],
      });
    }
  }

  // Step 2B (V0.4 N01): Stereo Mid/Side SpecNet-v2 + Optional D02a Neural SBR BWE
  if (enableSpecN01) {
    const preNCh = finalChannels.map(c => c.slice());
    const preNAn = finalAnalysis;
    const detectedCut = preNAn?.analysis?.spectral?.bandwidthCutoff;
    const cutoffHz = options.cutoffHz || (detectedCut?.detected ? detectedCut.cutoffHz : null);
    const enableBwe = options.enableBwe !== false && Boolean(cutoffHz);

    const tryNeural = async (str) => {
      const procOut = await adapter.processChunked(preNCh, sampleRate, {
        modelId,
        strength: str,
        enableBwe,
        cutoffHz,
        lockWidth: Boolean(options.lockWidth),
        onProgress: p => {
          if (myJob === activeJobId) self.postMessage({ type: 'progress', id, ...p });
        },
      });
      if (myJob !== activeJobId) return null;
      const postAnalysis = analyzeAudio({
        channels: procOut.channels,
        sampleRate,
        label: `${label || 'track'}_N01`,
      });
      const gate = evaluateQualityGate({
        beforeAnalysis: preNAn,
        afterAnalysis: postAnalysis,
        beforeChannels: preNCh,
        afterChannels: procOut.channels,
        targetDefectIds: [],
        processorId: 'R03',
      });
      return { procOut, postAnalysis, gate };
    };

    let attempt = await tryNeural(neuralStrength);
    if (!attempt || myJob !== activeJobId) return null;

    let retried = false;
    if (attempt.gate.status === 'WARNING') {
      retried = true;
      const retry = await tryNeural(+(neuralStrength * 0.5).toFixed(3));
      if (retry && (retry.gate.status === 'PASS' || retry.gate.status === 'WARNING')) {
        attempt = retry;
      }
    }
    neuralStats = attempt.procOut.stats;

    if (attempt.gate.status === 'FAIL') {
      stageReports.push({
        processorId: 'N01',
        targetDefectIds: ['NEURAL_SPEC'],
        requestedStrength: neuralStrength,
        effectiveStrength: 0,
        retried,
        decision: 'rolled_back',
        gateStatus: attempt.gate.status,
        gateChecks: attempt.gate.checks,
        targetImprovements: [],
        stats: attempt.procOut.stats,
        warnings: [...(attempt.procOut.warnings || []), attempt.gate.summary],
      });
    } else {
      finalChannels = attempt.procOut.channels;
      finalAnalysis = attempt.postAnalysis;
      finalDetection = detectDefects(finalAnalysis);
      modified = true;
      stageReports.push({
        processorId: 'N01',
        targetDefectIds: ['NEURAL_SPEC'],
        requestedStrength: neuralStrength,
        effectiveStrength: attempt.procOut.effectiveStrength,
        retried,
        decision: retried ? 'accepted_reduced' : 'accepted',
        gateStatus: attempt.gate.status,
        gateChecks: attempt.gate.checks,
        targetImprovements: [
          {
            defectId: 'N01',
            improved: true,
            metric: 'ONNX',
            before: `${attempt.procOut.stats.provider.toUpperCase()} (${attempt.procOut.stats.channelsMode === 'mid_side_2ch' ? 'M/S 2ch' : '1ch'})`,
            after: `${attempt.procOut.stats.inferMs}ms (${attempt.procOut.stats.realtimeFactor}×RT, Δ${attempt.procOut.stats.meanAbsMagDeltaDb}dB${attempt.procOut.stats.bweApplied ? `, BWE>${attempt.procOut.stats.bweCutoffHz}Hz` : ''})`,
          },
        ],
        stats: attempt.procOut.stats,
        warnings: attempt.procOut.warnings || [],
      });
    }
  }

  const acceptedProcs = stageReports.filter(s => s.decision.startsWith('accepted')).map(s => (s.processorId === 'N01' || s.processorId === 'N02' ? 'R03' : s.processorId));
  const finalQualityGate = modified
    ? evaluateQualityGate({
        beforeAnalysis: baseRes.initialAnalysis,
        afterAnalysis: finalAnalysis,
        beforeChannels: channels,
        afterChannels: finalChannels,
        targetDefectIds: [],
        processorId: acceptedProcs[0] || 'R03',
        processorIds: acceptedProcs,
      })
    : baseRes.qualityGate;

  self.postMessage({ type: 'progress', id, stage: 'complete', pct: 100 });
  return {
    ...baseRes,
    mode: `${dspMode}+neural_onnx`,
    finalAnalysis,
    finalDetection,
    qualityGate: finalQualityGate,
    channels: finalChannels,
    stageReports,
    neuralStats,
    vocalStats,
    modified,
    timingMs: +(baseRes.timingMs + (neuralStats?.inferMs || 0) + (vocalStats?.inferMs || 0)).toFixed(2),
  };
}

if (typeof self !== 'undefined') {
  self.onmessage = async event => {
    const msg = event.data || {};
    const { id, cmd } = msg;

    if (cmd === 'cancel') {
      activeJobId++;
      self.postMessage({ type: 'cancelled', id });
      return;
    }

    const myJob = ++activeJobId;
    try {
      if (cmd === 'analyze') {
        self.postMessage({ type: 'progress', id, stage: 'analyze', pct: 15 });
        const analysis = analyzeAudio({
          channels: msg.channels,
          sampleRate: msg.sampleRate,
          label: msg.label,
        });
        if (myJob !== activeJobId) return;
        const detection = analysis.ok ? detectDefects(analysis) : null;
        let precision = null;
        if (analysis.ok) {
          self.postMessage({ type: 'progress', id, stage: 'precision_scan', pct: 70 });
          precision = runPrecisionScan(msg.channels, msg.sampleRate);
          if (myJob !== activeJobId) return;
        }
        self.postMessage({ type: 'done', id, analysis, detection, precision });
      } else if (cmd === 'precision_repair') {
        self.postMessage({ type: 'progress', id, stage: 'precision_repair', pct: 20 });
        const initialAnalysis = analyzeAudio({
          channels: msg.channels,
          sampleRate: msg.sampleRate,
          label: msg.label,
        });
        if (myJob !== activeJobId) return;
        const initialDetection = initialAnalysis.ok ? detectDefects(initialAnalysis) : null;
        const pRes = runPrecisionRepair(msg.channels, msg.sampleRate, msg.options || {});
        if (myJob !== activeJobId) return;
        self.postMessage({ type: 'progress', id, stage: 'precision_audit', pct: 80 });
        const finalAnalysis = pRes.modified
          ? analyzeAudio({ channels: pRes.channels, sampleRate: msg.sampleRate, label: `${msg.label || 'track'}_RL08` })
          : initialAnalysis;
        const finalDetection = pRes.modified && finalAnalysis.ok ? detectDefects(finalAnalysis) : initialDetection;
        const afterPrecision = pRes.modified ? runPrecisionScan(pRes.channels, msg.sampleRate) : null;
        if (myJob !== activeJobId) return;
        const stageReports = [
          ...pRes.applied.map(a => ({
            processorId: a.processorId,
            targetDefectIds: [a.kind],
            requestedStrength: a.strength,
            effectiveStrength: a.strength,
            retried: a.strength < 1,
            decision: a.strength < 1 ? 'accepted_reduced' : 'accepted',
            gateStatus: 'PASS',
            targetImprovements: a.target ? [{
              defectId: a.kind,
              improved: Boolean(a.target.improved),
              metric: a.target.metric,
              before: JSON.stringify(a.target.before),
              after: JSON.stringify(a.target.after),
            }] : [],
            warnings: [`구간 ${a.startSec.toFixed(2)}s–${a.endSec.toFixed(2)}s 국소 개입 · 구간 외 변형 ${a.outsideChanged}샘플`],
          })),
          ...pRes.rolledBack.map(r => ({
            processorId: r.processorId,
            targetDefectIds: [r.kind],
            requestedStrength: 1,
            effectiveStrength: 0,
            retried: true,
            decision: 'rolled_back',
            gateStatus: 'FAIL',
            targetImprovements: [],
            warnings: [`원음 보호 기준 초과로 자동 롤백 (${r.startSec.toFixed(2)}s–${r.endSec.toFixed(2)}s)`],
          })),
        ];
        const gateStatus = pRes.status === 'restored-verified' ? 'PASS' : pRes.status === 'rolled-back' ? 'WARNING' : 'PASS';
        const gateSummary = pRes.status === 'restored-verified'
          ? `RL-08 국소 안전 복원 통과 (${pRes.applied.length}건 적용 · 구간 외 변형 0샘플 · ΔLUFS ${pRes.cumulativeAudit?.deltaLufs ?? 0} LU · MNI ${pRes.cumulativeAudit?.mni ?? 0}).`
          : pRes.status === 'rolled-back'
            ? `RL-08 자동 롤백 보호 작동 (${pRes.rolledBack.length}건 취소): 원음 음색·타격감 보호를 위해 비트 동일 원본을 유지했어요.`
            : '국소 자동 복원 대상이 없어 비트 동일 원본을 유지했어요.';
        const result = {
          ok: true,
          mode: 'precision_rl08',
          initialAnalysis,
          initialDetection,
          finalAnalysis,
          finalDetection,
          qualityGate: {
            status: gateStatus,
            summary: gateSummary,
            musicalNoise: pRes.cumulativeAudit ? { mni: pRes.cumulativeAudit.mni } : null,
            checks: [],
            targetImprovements: [],
          },
          channels: pRes.channels,
          stageReports,
          precisionRepair: {
            status: pRes.status,
            applied: pRes.applied,
            rolledBack: pRes.rolledBack,
            reviewOnly: pRes.reviewOnly,
            cumulativeAudit: pRes.cumulativeAudit,
          },
          afterPrecision,
          modified: pRes.modified,
          timingMs: pRes.timingMs,
        };
        const transfers = Array.isArray(result.channels) ? result.channels.map(ch => ch.buffer) : [];
        self.postMessage({ type: 'progress', id, stage: 'complete', pct: 100 });
        self.postMessage({ type: 'done', id, result }, transfers);
      } else if (cmd === 'restore') {
        const result = orchestrateRestoration(
          { channels: msg.channels, sampleRate: msg.sampleRate, label: msg.label },
          {
            ...(msg.options || {}),
            onProgress: p => {
              if (myJob === activeJobId) self.postMessage({ type: 'progress', id, ...p });
            },
          }
        );
        if (myJob !== activeJobId) return;
        const transfers = Array.isArray(result.channels)
          ? result.channels.map(ch => ch.buffer)
          : [];
        self.postMessage({ type: 'done', id, result }, transfers);
      } else if (cmd === 'restore_neural') {
        const result = await runNeuralHybrid(msg, myJob);
        if (!result || myJob !== activeJobId) return;
        const transfers = Array.isArray(result.channels)
          ? result.channels.map(ch => ch.buffer)
          : [];
        self.postMessage({ type: 'done', id, result }, transfers);
      } else if (cmd === 'loudness') {
        const ld = measureLoudness(msg.channels, msg.sampleRate);
        const tp = measureTruePeak(msg.channels);
        if (myJob !== activeJobId) return;
        self.postMessage({
          type: 'done',
          id,
          loudness: {
            integratedLufs: +ld.integratedLufs.toFixed(2),
            lraLu: +ld.lraLu.toFixed(2),
            truePeakDbtp: +tp.truePeakDbtp.toFixed(2),
          },
        });
      } else {
        self.postMessage({ type: 'error', id, message: `Unknown worker command: ${cmd}` });
      }
    } catch (err) {
      self.postMessage({ type: 'error', id, message: String(err && err.message ? err.message : err) });
    }
  };
}
