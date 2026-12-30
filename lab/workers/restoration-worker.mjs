/**
 * MASTER STUDIO® RESTORATION LAB — Dedicated ES Module Web Worker (V0.3 Neural Hybrid)
 *
 * Runs multi-domain analysis, V0.2 causal DSP restoration, BS.1770-4 loudness measurement,
 * and V0.3 real ONNX Runtime Web (WebGPU/WASM) neural spectral restoration off the main thread
 * with Transferable Float32Array buffers, Quality Gate + MNI rollback guardrails, and cancellation.
 */

import { analyzeAudio } from '../core/analysis-engine.mjs';
import { detectDefects } from '../core/defect-detector.mjs';
import { orchestrateRestoration } from '../core/restoration-orchestrator.mjs?v=117';
import { evaluateQualityGate } from '../core/quality-gate.mjs';
import { measureLoudness, measureTruePeak } from '../core/dsp-math.mjs';
import { NeuralInferenceAdapter } from '../neural/inference-adapter.mjs';
import { REPAIR_REGISTRY } from '../core/precision/processors.mjs';
import { runPrecisionScan, runPrecisionRepair } from '../core/precision/index.mjs?v=114';
import { phaseA3 } from '../processors/phase-a3.mjs';
import { processStemSeparatedRestoration } from '../processors/stem-restorer.mjs';
import { processPhaseG } from '../processors/phase-g.mjs';
import { processStudioLifeRestoration } from '../processors/studio-life.mjs';
import { processStudioLife4StemDAW } from '../processors/studio-life-4stem.mjs';
import { HTDemucsWebGPUSeparator } from '../neural/htdemucs-webgpu.mjs';
import { highlight } from '../core/phase-a.mjs';

let activeJobId = 0;
// Single-entry, in-memory only. No audio buffers retained by the cache.
let lastInput = null;
async function inputKey({ channels, sampleRate, label }) {
  if (!globalThis.crypto?.subtle || !Array.isArray(channels)) return null;
  try {
    const parts = [sampleRate, label];
    for (const ch of channels) {
      if (!(ch instanceof Float32Array)) return null;
      const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', ch));
      parts.push(ch.length, Array.from(bytes));
    }
    return JSON.stringify(parts);
  } catch { return null; }
}
let neuralAdapter = null;
let demucs4Stem = null;

function getNeuralAdapter() {
  if (!neuralAdapter) neuralAdapter = new NeuralInferenceAdapter();
  return neuralAdapter;
}

function getDemucs4Stem() {
  if (!demucs4Stem) demucs4Stem = new HTDemucsWebGPUSeparator();
  return demucs4Stem;
}

async function runNeuralHybrid(msg, myJob) {
  const { id, channels, sampleRate, label, options = {} } = msg;
  const neuralStrength = Math.max(0.05, Math.min(1.0, options.neuralStrength ?? 0.60));
  const modelId = options.modelId || 'ms-restorer-specnet-v3';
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
            before: `${attempt.procOut.stats.provider.toUpperCase()} (${attempt.procOut.stats.channelsMode === 'complex_ms_4ch' ? 'cIRM 4ch' : attempt.procOut.stats.channelsMode === 'mid_side_2ch' ? 'M/S 2ch' : '1ch'})`,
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

async function runUnifiedRestoration(msg, myJob) {
  const t0 = performance.now();
  const { id, channels, sampleRate, label, options = {} } = msg;
  const tier = options.tier === 'conservative' ? 'conservative' : options.tier === 'active' ? 'active' : 'standard';
  const stemMode = options.stemMode !== false; // PHASE D default ON for standard/active
  const lifeMode = options.lifeMode !== false; // L01–L04 Studio Life & Re-Staging default ON
  const webgpu4Stem = Boolean(options.webgpu4Stem); // Optional WebGPU HTDemucs 4-Stem DAW Engine
  const focus = options.focus || 'studio_life';

  // Step 1: Causal DSP orchestrator (fixes high-confidence clipping, phase/delay, comb, hum/hiss first)
  const key = lastInput && await inputKey(msg);
  if (myJob !== activeJobId) return null;
  const cached = key && lastInput?.key === key ? lastInput.analysis : null;
  const baseRes = orchestrateRestoration(
    { channels, sampleRate, label },
    {
      mode: 'conservative',
      analyzeInput: cached ? () => cached : undefined,
      onProgress: p => {
        if (myJob === activeJobId) {
          self.postMessage({ type: 'progress', id, stage: p.stage, pct: Math.round(p.pct * (tier === 'conservative' ? 1 : 0.30)) });
        }
      },
    }
  );
  if (!baseRes.ok || myJob !== activeJobId) return baseRes;
  if (tier === 'conservative') {
    return { ...baseRes, tier: 'conservative' };
  }

  let curChannels = baseRes.channels;
  let curAnalysis = baseRes.finalAnalysis;
  let curDetection = baseRes.finalDetection;
  let modified = baseRes.modified;
  const stageReports = [...baseRes.stageReports];
  let precisionRepair = null;
  let stemStats = null;
  let phaseGStats = null;
  let vocalChannels = null;
  let instChannels = null;
  let drumsChannels = null;
  let bassChannels = null;
  let otherChannels = null;
  let daw4StemStats = null;
  let r07Stats = null;
  let neuralStats = null;
  let vocalStats = null;

  // Step 2: RL-08 Localized Precision Repair (only touches detected narrow defect windows; 0 change outside)
  if (myJob !== activeJobId) return null;
  self.postMessage({ type: 'progress', id, stage: 'RL-08 국소 정밀 복원', pct: 38 });
  const pRes = runPrecisionRepair(curChannels, sampleRate, {
    allowKinds: baseRes.stageReports.some(s => s.stats?.method === 'paired-am')
      ? Object.keys(REPAIR_REGISTRY).filter(kind => kind !== 'metallic-am') : null,
    sourceSnapshot: {channels:curChannels, sampleRate, analysis:curAnalysis,
      groups: cached && !baseRes.modified ? lastInput.groups : undefined},
    compact: true,
    onAttempt(index,total,attempt,limit) {
      if (myJob !== activeJobId) return;
      self.postMessage({type:'progress',id,stage:'RL-08',pct:38,region:[index,total,attempt,limit]});
    }
  });
  if (myJob !== activeJobId) return null;
  precisionRepair = {
    status: pRes.status,
    applied: pRes.applied,
    rolledBack: pRes.rolledBack,
    reviewOnly: pRes.reviewOnly,
    cumulativeAudit: pRes.cumulativeAudit,
  };
  if (pRes.modified && pRes.channels) {
    curChannels = pRes.channels;
    curAnalysis = analyzeAudio({ channels: curChannels, sampleRate, label: `${label || 'track'}_RL08` });
    curDetection = detectDefects(curAnalysis);
    modified = true;
    for (const a of pRes.applied) {
      stageReports.push({
        processorId: a.processorId,
        targetDefectIds: [a.kind],
        requestedStrength: a.strength,
        effectiveStrength: a.strength,
        retried: a.strength < 1,
        decision: a.strength < 1 ? 'accepted_reduced' : 'accepted',
        gateStatus: 'PASS',
        targetImprovements: a.target ? [{
          defectId: a.kind, improved: Boolean(a.target.improved), metric: a.target.metric,
          before: JSON.stringify(a.target.before), after: JSON.stringify(a.target.after),
        }] : [],
        warnings: [`국소 개입 ${a.startSec.toFixed(2)}s–${a.endSec.toFixed(2)}s · 구간 외 0샘플 변형`],
      });
    }
  }

  // Step 3-WG (Optional WebGPU 4-Stem HTDemucs + STUDIO LIFE v3 · 4-Bus DAW Re-Mix Engine)
  let usedWebgpu4Stem = false;
  if (webgpu4Stem && myJob === activeJobId) {
    try {
      const sepEngine = getDemucs4Stem();
      self.postMessage({ type: 'progress', id, stage: '⚡ WebGPU 4-스템 AI 분리 준비 중 (로컬 GPU)', pct: 40 });
      const sepRes = await sepEngine.separate(curChannels, sampleRate, {
        shouldAbort: () => myJob !== activeJobId,
        onProgress: p => {
          if (myJob !== activeJobId) return;
          if (p.stage === 'download') {
            const mbDone = (p.loadedBytes / 1048576).toFixed(1);
            const mbTot = (p.totalBytes / 1048576).toFixed(0);
            self.postMessage({ type: 'progress', id, stage: `⚡ WebGPU 4-스템 모델 다운로드 중 (${mbDone}/${mbTot} MB · 1회 캐시)`, pct: 40 + Math.round((p.pct || 0) * 0.14) });
          } else if (p.stage === 'compile') {
            self.postMessage({ type: 'progress', id, stage: '⚡ WebGPU GPU 셰이더 컴파일 중…', pct: 55 });
          } else if (p.stage === 'infer') {
            self.postMessage({ type: 'progress', id, stage: `⚡ WebGPU 4-스템 AI 분리 중 (${p.segment}/${p.totalSegments} 구간 · 보컬/드럼/베이스/악기)`, pct: 56 + Math.round((p.pct || 0) * 0.22) });
          }
        },
      });
      if (myJob !== activeJobId) return null;
      if (sepRes.ok) {
        self.postMessage({ type: 'progress', id, stage: '🎛️ STUDIO LIFE v3 · 4트랙 독립 DAW 믹싱 (보컬/드럼/베이스/악기)', pct: 80 });
        const pre4Ch = curChannels.map(c => c.slice());
        const tryDaw4 = (str) => {
          const out = processStudioLife4StemDAW(pre4Ch, sepRes, sampleRate, { tier, focus, strength: str });
          if (!out.applied) return { out, postAn: null, gate: null };
          const postAn = analyzeAudio({ channels: out.channels, sampleRate, label: `${label || 'track'}_DAW4` });
          const gate = evaluateQualityGate({
            beforeAnalysis: baseRes.initialAnalysis,
            afterAnalysis: postAn,
            beforeChannels: channels,
            afterChannels: out.channels,
            targetDefectIds: [],
            processorId: 'R02',
            processorIds: ['R01', 'R02', 'R03', 'R04'],
            allowDawReshape: true,
          });
          return { out, postAn, gate };
        };
        let dAtt = tryDaw4(1.0);
        let dRetried = false;
        if (dAtt.out?.applied && dAtt.gate?.status === 'WARNING') {
          dRetried = true;
          const retry = tryDaw4(0.62);
          if (retry.out?.applied && (retry.gate.status === 'PASS' || retry.gate.status === 'WARNING')) dAtt = retry;
        }
        if (dAtt.out?.applied && dAtt.gate.status !== 'FAIL') {
          usedWebgpu4Stem = true;
          daw4StemStats = { ...dAtt.out.stats, sep: sepRes.stats };
          curChannels = dAtt.out.channels;
          vocalChannels = dAtt.out.stems.vocals;
          drumsChannels = dAtt.out.stems.drums;
          bassChannels = dAtt.out.stems.bass;
          otherChannels = dAtt.out.stems.other;
          // Build combined instChannels (drums + bass + other) for backward compatibility with 2-stem export/solo
          instChannels = drumsChannels.map((ch, c) => {
            const sum = new Float32Array(ch.length);
            const ba = bassChannels[c], ot = otherChannels[c];
            for (let i = 0; i < ch.length; i++) sum[i] = ch[i] + ba[i] + ot[i];
            return sum;
          });
          curAnalysis = dAtt.postAn;
          curDetection = detectDefects(curAnalysis);
          modified = true;
          const ds = daw4StemStats;
          stageReports.push({
            processorId: 'WEBGPU-4STEM-DAW',
            targetDefectIds: ['VOCALS_BUS', 'DRUMS_BUS', 'BASS_BUS', 'OTHER_BUS'],
            requestedStrength: 1.0,
            effectiveStrength: dRetried ? 0.62 : 1.0,
            retried: dRetried,
            decision: dRetried ? 'accepted_reduced' : 'accepted',
            gateStatus: dAtt.gate.status,
            gateChecks: dAtt.gate.checks,
            targetImprovements: [{
              defectId: `WebGPU 4-스템 DAW v3 (${ds.sep.modelId})`,
              improved: true,
              metric: `치찰 -${ds.peakDeEssCutDb}dB · 샤함 -${ds.peakDeFizzCutDb}dB · 드럼 어택 +${ds.peakDrumSnapDb}dB · 보컬 생기 +${ds.vocalPresenceDb}dB`,
              before: `4트랙 AI 분리(${ds.sep.segments}구간 · ${(ds.sep.elapsedMs / 1000).toFixed(1)}초) · 먹먹함 -${ds.unmaskFogDb}dB`,
              after: `베이스 배음 ${ds.bassHarmonicPct}% · 3D 무대 +${ds.stageWidthBoostDb}dB · 마스터링 헤드룸 확보`,
            }],
            stats: daw4StemStats,
            warnings: [],
          });
        }
      } else {
        self.postMessage({ type: 'progress', id, stage: `WebGPU 4-스템 폴백(${sepRes.error || '미지원'}) → 3-스템 엔진 실행`, pct: 42 });
      }
    } catch (e) {
      self.postMessage({ type: 'progress', id, stage: `WebGPU 4-스템 폴백 → 3-스템 엔진 실행`, pct: 42 });
    }
  }

  // Step 3A (PHASE F · S01-STEM v3): Hybrid Neural-DSP 3-Stem Restoration + Vocal-Only WPE-Lite Dereverb
  let usedHybridGuide = false;
  if (!usedWebgpu4Stem && stemMode && myJob === activeJobId) {
    let neuralGuide = null;
    try {
      self.postMessage({ type: 'progress', id, stage: 'PHASE F · VocalSep-cIRM-v2 신경망 보컬 마스크 추정', pct: 44 });
      const adapter = getNeuralAdapter();
      neuralGuide = await adapter.estimateVocalCirmGuide(curChannels, sampleRate, {
        modelId: 'ms-vocalsep-cirm-v2',
        onProgress: p => { if (myJob === activeJobId) self.postMessage({ type: 'progress', id, ...p }); },
      });
      if (myJob !== activeJobId) return null;
      usedHybridGuide = Boolean(neuralGuide?.ok);
    } catch (_) {
      neuralGuide = null;
    }

    self.postMessage({ type: 'progress', id, stage: usedHybridGuide ? 'PHASE F · cIRM 하이브리드 3-스템 + 보컬 WPE' : 'PHASE D-2 · 3-스템 분리 + 보컬 WPE 디리버브', pct: 54 });
    const preSCh = curChannels; // Read-only input. Processor owns its output.
    const tryStem = (str) => {
      const out = processStemSeparatedRestoration(preSCh, sampleRate, { tier, focus, strength: str, returnStems: true, neuralGuide });
      if (!out.applied) return { out, postAn: null, gate: null };
      const postAn = analyzeAudio({ channels: out.channels, sampleRate, label: `${label || 'track'}_S01` });
      const gate = evaluateQualityGate({
        beforeAnalysis: baseRes.initialAnalysis,
        afterAnalysis: postAn,
        beforeChannels: channels,
        afterChannels: out.channels,
        targetDefectIds: [],
        processorId: 'R03',
        processorIds: ['R01', 'R03'],
      });
      return { out, postAn, gate };
    };
    let sAtt = tryStem(1.0);
    let sRetried = false;
    if (sAtt.out?.applied && sAtt.gate?.status === 'WARNING') {
      sRetried = true;
      const retry = tryStem(0.55);
      if (retry.out?.applied && (retry.gate.status === 'PASS' || retry.gate.status === 'WARNING')) sAtt = retry;
    }
    if (sAtt.out?.applied) {
      stemStats = sAtt.out.stats;
      if (sAtt.gate.status === 'FAIL') {
        stageReports.push({
          processorId: 'S01-STEM', targetDefectIds: ['VOCAL_INST_STEM'], requestedStrength: 1.0, effectiveStrength: 0,
          retried: sRetried, decision: 'rolled_back', gateStatus: sAtt.gate.status, gateChecks: sAtt.gate.checks,
          targetImprovements: [], stats: stemStats, warnings: [sAtt.gate.summary],
        });
      } else {
        curChannels = sAtt.out.channels;
        vocalChannels = sAtt.out.vocalChannels || null;
        instChannels = sAtt.out.instChannels || null;
        curAnalysis = sAtt.postAn;
        curDetection = detectDefects(curAnalysis);
        modified = true;
        const st = stemStats;
        stageReports.push({
          processorId: 'S01-STEM',
          targetDefectIds: ['VOCAL', 'PERC', 'HARM'],
          requestedStrength: 1.0,
          effectiveStrength: sRetried ? 0.55 : 1.0,
          retried: sRetried,
          decision: sRetried ? 'accepted_reduced' : 'accepted',
          gateStatus: sAtt.gate.status,
          gateChecks: sAtt.gate.checks,
          targetImprovements: [{
            defectId: `${st.hybridNeural ? 'cIRM 하이브리드 3-스템' : '3-스템'}(${st.focus})`,
            improved: true,
            metric: `보컬 ${st.meanVocalMaskPct}% · WPE -${st.meanWpeSubDb}dB${st.hybridNeural ? ` · 블리드차단 ${st.bleedRejectBins}빈` : ''}`,
            before: `보컬 거침 -${st.peakVocalHarshCutDb}dB · 치찰 -${st.peakVocalDeEssDb}dB`,
            after: `반주 포켓 -${st.peakInstPocketDb}dB · 타격 ${st.percPunchBins}빈`,
          }],
          stats: stemStats,
          warnings: [],
        });
      }
    }
  }

  // Step 3A-G (PHASE G): Transient-Guarded MDCT Birdie Suppressor + Harmonic Phase-Locked BWE v2
  if (myJob === activeJobId) {
    self.postMessage({ type: 'progress', id, stage: 'PHASE G · 수중 고역(Birdies) 정리 + 위상 잠금 BWE v2', pct: 60 });
    const preGCh = curChannels; // Read-only input. Processor owns its output.
    const tryPhaseG = (str) => {
      const out = processPhaseG(preGCh, sampleRate, { tier, focus, strength: str });
      if (!out.applied) return { out, postAn: null, gate: null };
      const postAn = analyzeAudio({ channels: out.channels, sampleRate, label: `${label || 'track'}_G` });
      const gate = evaluateQualityGate({
        beforeAnalysis: baseRes.initialAnalysis,
        afterAnalysis: postAn,
        beforeChannels: channels,
        afterChannels: out.channels,
        targetDefectIds: [],
        processorId: 'R03',
        processorIds: ['R01', 'R03'],
      });
      return { out, postAn, gate };
    };
    let gAtt = tryPhaseG(1.0);
    let gRetried = false;
    if (gAtt.out?.applied && gAtt.gate?.status === 'WARNING') {
      gRetried = true;
      const retry = tryPhaseG(0.55);
      if (retry.out?.applied && retry.gate.status === 'PASS') gAtt = retry;
    }
    if (gAtt.out?.applied) {
      phaseGStats = gAtt.out.stats;
      if (gAtt.gate.status === 'PASS') {
        curChannels = gAtt.out.channels;
        curAnalysis = gAtt.postAn;
        curDetection = detectDefects(curAnalysis);
        modified = true;
        stageReports.push({
          processorId: 'PHASE-G',
          targetDefectIds: ['MDCT_BIRDIES', 'BWE_V2'],
          requestedStrength: 1.0,
          effectiveStrength: gRetried ? 0.55 : 1.0,
          retried: gRetried,
          decision: gRetried ? 'accepted_reduced' : 'accepted',
          gateStatus: gAtt.gate.status,
          gateChecks: gAtt.gate.checks,
          targetImprovements: [{
            defectId: 'PHASE G (Birdie+BWE2)',
            improved: true,
            metric: `고역 아티팩트 ${phaseGStats.birdieBins}빈(-${phaseGStats.peakBirdieCutDb}dB) · BWE2 ${phaseGStats.bweV2Bins}빈`,
            before: `고역 기울기 ${phaseGStats.airSlopeDb}dB (부족 ${phaseGStats.rolloffDeficitDb}dB)`,
            after: phaseGStats.bweV2Bins > 0 ? '위상 잠금 2차 배음 에어 추정 합성 적용' : '충분한 고역 유지 (불필요한 부스트 생략)',
          }],
          stats: phaseGStats,
          warnings: phaseGStats.bweV2Bins > 0 ? ['BWE v2 고역 에어는 5–9 kHz 배음에서 위상 잠금 추정 합성된 성분이에요.'] : [],
        });
      }
    }
  }

  // Step 3A-L (STUDIO LIFE · L01–L04): Close-Mic Vocal + Multiband MIDI Transient Snap + Harmonic Exciter + 3D Stage
  let studioLifeStats = null;
  if (!usedWebgpu4Stem && lifeMode && myJob === activeJobId) {
    self.postMessage({ type: 'progress', id, stage: 'STUDIO LIFE v2 (L01–L04) · 치찰·샤함 제거 · 보컬·악기 DAW 생동감 복원', pct: 68 });
    const preLCh = curChannels; // Read-only input. Processor owns its output.
    const preLVoc = vocalChannels ? vocalChannels.map(c => c.slice()) : null;
    const preLInst = instChannels ? instChannels.map(c => c.slice()) : null;
    const tryLife = (str) => {
      const out = processStudioLifeRestoration(preLCh, sampleRate, {
        tier,
        focus,
        strength: str,
        vocalChannels: preLVoc,
        instChannels: preLInst,
      });
      if (!out.applied) return { out, postAn: null, gate: null };
      const postAn = analyzeAudio({ channels: out.channels, sampleRate, label: `${label || 'track'}_LIFE` });
      const gate = evaluateQualityGate({
        beforeAnalysis: baseRes.initialAnalysis,
        afterAnalysis: postAn,
        beforeChannels: channels,
        afterChannels: out.channels,
        targetDefectIds: [],
        processorId: 'R02',
        processorIds: ['R01', 'R02', 'R03', 'R04'],
        allowDawReshape: true,
      });
      return { out, postAn, gate };
    };
    let lAtt = tryLife(1.0);
    let lRetried = false;
    if (lAtt.out?.applied && lAtt.gate?.status === 'WARNING') {
      lRetried = true;
      const retry = tryLife(0.62);
      if (retry.out?.applied && (retry.gate.status === 'PASS' || retry.gate.status === 'WARNING')) lAtt = retry;
    }
    if (lAtt.out?.applied) {
      studioLifeStats = lAtt.out.stats;
      if (lAtt.gate.status === 'FAIL') {
        stageReports.push({
          processorId: 'STUDIO-LIFE', targetDefectIds: ['L01_L04'], requestedStrength: 1.0, effectiveStrength: 0,
          retried: lRetried, decision: 'rolled_back', gateStatus: lAtt.gate.status, gateChecks: lAtt.gate.checks,
          targetImprovements: [], stats: studioLifeStats, warnings: [lAtt.gate.summary],
        });
      } else {
        curChannels = lAtt.out.channels;
        if (lAtt.out.vocalChannels) vocalChannels = lAtt.out.vocalChannels;
        if (lAtt.out.instChannels) instChannels = lAtt.out.instChannels;
        curAnalysis = lAtt.postAn;
        curDetection = detectDefects(curAnalysis);
        modified = true;
        const ls = studioLifeStats;
        stageReports.push({
          processorId: 'STUDIO-LIFE',
          targetDefectIds: ['L01_VOCAL', 'L02_SNAP', 'L03_BODY', 'L04_STAGE'],
          requestedStrength: 1.0,
          effectiveStrength: lRetried ? 0.62 : 1.0,
          retried: lRetried,
          decision: lRetried ? 'accepted_reduced' : 'accepted',
          gateStatus: lAtt.gate.status,
          gateChecks: lAtt.gate.checks,
          targetImprovements: [{
            defectId: `DAW STUDIO LIFE v2 (${ls.focus})`,
            improved: true,
            metric: `치찰 -${ls.peakDeEssCutDb}dB · 샤함 -${ls.peakDeFizzCutDb}dB · 보컬 생기 +${ls.vocalPresenceDb}dB · 어택 +${ls.peakTransientGainDb}dB`,
            before: `먹먹함 정리 -${ls.unmaskFogDb}dB · 6~12kHz AI 거칠음 차단`,
            after: `아날로그 배음 ${ls.bassHarmonicPct}% · 3D 무대 +${ls.stageWidthBoostDb}dB · 마스터링 헤드룸 확보 (${ls.stemAware ? '3-스템' : '풀믹스'})`,
          }],
          stats: studioLifeStats,
          warnings: [],
        });
      }
    }
  }

  // Step 3B (PHASE A-3): Full-Mix ERB Resonance + Per-Band Decay + Harmonic Air
  // Runs in full-mix mode (stemMode=false), or as light polish in active stemMode if cumulative gate stays PASS
  if ((!stemMode || tier === 'active') && myJob === activeJobId) {
    self.postMessage({ type: 'progress', id, stage: 'PHASE A-3 (R07·R08·R09) 정밀 정리', pct: 64 });
    const preR07Ch = curChannels; // Read-only input. Processor owns its output.
    const a3BaseStr = stemMode ? 0.50 : 1.0;
    const tryA3 = (str) => {
      const out = phaseA3(preR07Ch, sampleRate, { tier, strength: str });
      if (!out.applied) return { out, postAn: null, gate: null };
      const postAn = analyzeAudio({ channels: out.channels, sampleRate, label: `${label || 'track'}_A3` });
      const gate = evaluateQualityGate({
        beforeAnalysis: baseRes.initialAnalysis,
        afterAnalysis: postAn,
        beforeChannels: channels,
        afterChannels: out.channels,
        targetDefectIds: [],
        processorId: 'R03',
        processorIds: ['R01', 'R03'],
      });
      return { out, postAn, gate };
    };

    let a3Att = tryA3(a3BaseStr);
    let a3Retried = false;
    if (a3Att.out?.applied && a3Att.gate?.status === 'WARNING') {
      a3Retried = true;
      const retry = tryA3(+(a3BaseStr * 0.5).toFixed(2));
      if (retry.out?.applied && retry.gate.status === 'PASS') a3Att = retry;
    }

    if (a3Att.out?.applied) {
      r07Stats = a3Att.out.stats;
      if (a3Att.gate.status !== 'PASS' && stemMode) {
        stageReports.push({
          processorId: 'R07·R08·R09', targetDefectIds: ['PHASE_A3'], requestedStrength: a3BaseStr, effectiveStrength: 0,
          retried: a3Retried, decision: 'rolled_back', gateStatus: a3Att.gate.status, gateChecks: a3Att.gate.checks,
          targetImprovements: [], stats: r07Stats,
          warnings: ['스템 복원 결과에 누적 과보정이 발생하지 않도록 보조 단계를 자동 생략했어요.'],
        });
      } else if (a3Att.gate.status === 'FAIL') {
        stageReports.push({
          processorId: 'R07·R08·R09', targetDefectIds: ['PHASE_A3'], requestedStrength: a3BaseStr, effectiveStrength: 0,
          retried: a3Retried, decision: 'rolled_back', gateStatus: a3Att.gate.status, gateChecks: a3Att.gate.checks,
          targetImprovements: [], stats: r07Stats, warnings: [a3Att.gate.summary],
        });
      } else {
        curChannels = a3Att.out.channels;
        curAnalysis = a3Att.postAn;
        curDetection = detectDefects(curAnalysis);
        modified = true;
        const st = r07Stats;
        stageReports.push({
          processorId: 'R07·R08·R09',
          targetDefectIds: ['PHASE_A3'],
          requestedStrength: a3BaseStr,
          effectiveStrength: a3Retried ? +(a3BaseStr * 0.5).toFixed(2) : a3BaseStr,
          retried: a3Retried,
          decision: a3Retried ? 'accepted_reduced' : 'accepted',
          gateStatus: a3Att.gate.status,
          gateChecks: a3Att.gate.checks,
          targetImprovements: [{
            defectId: 'PHASE A-3',
            improved: true,
            metric: 'ERB 공진·잔향·배음에어',
            before: `최대 공진감쇄 -${st.peakCutDb}dB · 잔향 -${st.peakTailCutDb}dB`,
            after: `배음에어 ${st.R09AirBins}빈 · 타격보호 ${st.protectedSamples}샘플`,
          }],
          stats: r07Stats,
          warnings: [],
        });
      }
    }
  }

  // Step 4 (Active tier only): Local ONNX N02 (only if not already fused into S01-STEM v3) + N01 SpecNet-v3 cIRM
  if (tier === 'active' && myJob === activeJobId) {
    try {
      const adapter = getNeuralAdapter();
      if (!usedHybridGuide) {
        const preVCh = curChannels.map(c => c.slice());
        self.postMessage({ type: 'progress', id, stage: 'N02 보컬 cIRM 스템 정리 (ONNX v2)', pct: 74 });
        const vOut = await adapter.processVocalStemRestoration(preVCh, sampleRate, {
          modelId: 'ms-vocalsep-cirm-v2',
          strength: 0.50,
          onProgress: p => { if (myJob === activeJobId) self.postMessage({ type: 'progress', id, ...p }); },
        });
        if (myJob !== activeJobId) return null;
        const vPostAn = analyzeAudio({ channels: vOut.channels, sampleRate, label: `${label || 'track'}_N02` });
        const vGate = evaluateQualityGate({
          beforeAnalysis: baseRes.initialAnalysis, afterAnalysis: vPostAn, beforeChannels: channels, afterChannels: vOut.channels,
          targetDefectIds: [], processorId: 'R03', processorIds: ['R01', 'R03'],
        });
        vocalStats = vOut.stats;
        if (vGate.status === 'PASS') {
          curChannels = vOut.channels;
          curAnalysis = vPostAn;
          curDetection = detectDefects(curAnalysis);
          modified = true;
          stageReports.push({
            processorId: 'N02', targetDefectIds: ['D11', 'D06'], requestedStrength: 0.50,
            effectiveStrength: vOut.effectiveStrength, retried: false, decision: 'accepted',
            gateStatus: vGate.status, gateChecks: vGate.checks,
            targetImprovements: [{
              defectId: 'N02', improved: true, metric: 'VocalSep-ONNX',
              before: `${vocalStats.provider.toUpperCase()}`, after: `${vocalStats.inferMs}ms · deEss ${vocalStats.deEssedFrames}f`,
            }],
            stats: vocalStats, warnings: [],
          });
        }
      } else if (stemStats) {
        vocalStats = {
          modelId: stemStats.neuralModelId || 'ms-vocalsep-cirm-v2',
          channelsMode: 'complex_ms_4ch_cirm',
          provider: stemStats.neuralProvider || 'wasm',
          inferMs: stemStats.neuralInferMs || 0,
          meanVocalMask: stemStats.neuralMeanMask || 0,
          fusedIntoStemV3: true,
        };
      }

      const preNCh = curChannels.map(c => c.slice());
      const preNAn = curAnalysis;
      const detectedCut = preNAn?.analysis?.spectral?.bandwidthCutoff;
      const cutoffHz = detectedCut?.detected ? detectedCut.cutoffHz : null;
      self.postMessage({ type: 'progress', id, stage: 'N01 복소 스펙트럼 정리 (SpecNet-v3 ONNX)', pct: 86 });
      const runN01 = async (str) => {
        const out = await adapter.processChunked(preNCh, sampleRate, {
          modelId: 'ms-restorer-specnet-v3',
          strength: str,
          enableBwe: Boolean(cutoffHz),
          cutoffHz,
          onProgress: p => { if (myJob === activeJobId) self.postMessage({ type: 'progress', id, ...p }); },
        });
        if (myJob !== activeJobId) return null;
        const postAn = analyzeAudio({ channels: out.channels, sampleRate, label: `${label || 'track'}_N01` });
        const gate = evaluateQualityGate({
          beforeAnalysis: baseRes.initialAnalysis, afterAnalysis: postAn, beforeChannels: channels, afterChannels: out.channels,
          targetDefectIds: [], processorId: 'R03', processorIds: ['R01', 'R03'],
        });
        return { out, postAn, gate };
      };
      let nAtt = await runN01(0.48);
      if (!nAtt || myJob !== activeJobId) return null;
      let nRetried = false;
      if (nAtt.gate.status === 'WARNING') {
        nRetried = true;
        const retry = await runN01(0.24);
        if (retry && retry.gate.status === 'PASS') nAtt = retry;
      }
      neuralStats = nAtt.out.stats;
      if (nAtt.gate.status === 'PASS') {
        curChannels = nAtt.out.channels;
        curAnalysis = nAtt.postAn;
        curDetection = detectDefects(curAnalysis);
        modified = true;
        stageReports.push({
          processorId: 'N01', targetDefectIds: ['NEURAL_SPEC'], requestedStrength: 0.48,
          effectiveStrength: nAtt.out.effectiveStrength, retried: nRetried,
          decision: nRetried ? 'accepted_reduced' : 'accepted',
          gateStatus: nAtt.gate.status, gateChecks: nAtt.gate.checks,
          targetImprovements: [{
            defectId: 'N01', improved: true, metric: 'SpecNet-ONNX',
            before: `${neuralStats.provider.toUpperCase()}`, after: `${neuralStats.inferMs}ms · Δ${neuralStats.meanAbsMagDeltaDb}dB`,
          }],
          stats: neuralStats, warnings: [],
        });
      } else {
        stageReports.push({
          processorId: 'N01', targetDefectIds: ['NEURAL_SPEC'], requestedStrength: 0.48,
          effectiveStrength: 0, retried: nRetried, decision: 'rolled_back',
          gateStatus: nAtt.gate.status, gateChecks: nAtt.gate.checks,
          targetImprovements: [], stats: neuralStats,
          warnings: [`누적 과보정 방지를 위해 N01 단계를 자동 롤백하고 이전 단계 결과를 유지했어요 (${nAtt.gate.summary})`],
        });
      }
    } catch (onnxErr) {
      stageReports.push({
        processorId: 'ONNX',
        targetDefectIds: ['NEURAL_SPEC'],
        requestedStrength: 0.48,
        effectiveStrength: 0,
        decision: 'bypassed',
        gateStatus: 'PASS',
        targetImprovements: [],
        warnings: [`로컬 ONNX 추론을 건너뛰고 DSP+R07 결과를 유지했어요 (${onnxErr?.message || 'runtime unavailable'})`],
      });
    }
  }

  // Final loudness-neutral alignment for honest A/B listening (ceiling-guarded, zero clipping)
  if (modified) {
    const origLufs = baseRes.initialAnalysis?.analysis?.dynamics?.integratedLufs;
    const curLufs = curAnalysis?.analysis?.dynamics?.integratedLufs;
    if (Number.isFinite(origLufs) && Number.isFinite(curLufs) && origLufs > -60 && curLufs > -60) {
      const diffLu = origLufs - curLufs;
      if (Math.abs(diffLu) > 0.25 && Math.abs(diffLu) <= 2.5) {
        let origPk = 0;
        let curPk = 0;
        for (let c = 0; c < channels.length; c++) {
          const a = channels[c];
          const b = curChannels[c];
          for (let i = 0; i < a.length; i++) {
            const va = a[i] < 0 ? -a[i] : a[i];
            const vb = b[i] < 0 ? -b[i] : b[i];
            if (va > origPk) origPk = va;
            if (vb > curPk) curPk = vb;
          }
        }
        const rawLin = Math.pow(10, diffLu / 20);
        const ceil = Math.min(0.985, Math.max(origPk * 1.01, 0.90));
        const safeLin = curPk * rawLin > ceil ? ceil / Math.max(1e-9, curPk) : rawLin;
        if (Math.abs(safeLin - 1.0) > 0.01) {
          for (let c = 0; c < curChannels.length; c++) {
            const ch = curChannels[c];
            for (let i = 0; i < ch.length; i++) {
              const v = ch[i] * safeLin;
              ch[i] = v > 0.99 ? 0.99 : v < -0.99 ? -0.99 : v;
            }
          }
          curAnalysis = analyzeAudio({ channels: curChannels, sampleRate, label: `${label || 'track'}_aligned` });
          curDetection = detectDefects(curAnalysis);
        }
      }
    }
  }

  const acceptedProcs = stageReports
    .filter(s => s.decision.startsWith('accepted'))
    .flatMap(s => ((s.processorId === 'STUDIO-LIFE' || s.processorId === 'WEBGPU-4STEM-DAW')
      ? ['R01', 'R02', 'R03', 'R04']
      : (s.processorId === 'S01-STEM' || s.processorId === 'PHASE-G' || s.processorId === 'R07·R08·R09' || s.processorId === 'R07' || s.processorId === 'N01' || s.processorId === 'N02' ? ['R03'] : [s.processorId])));

  const hasDawStage = stageReports.some(s => s.decision.startsWith('accepted') && (s.processorId === 'STUDIO-LIFE' || s.processorId === 'WEBGPU-4STEM-DAW'));
  const finalQualityGate = modified
    ? evaluateQualityGate({
        beforeAnalysis: baseRes.initialAnalysis,
        afterAnalysis: curAnalysis,
        beforeChannels: channels,
        afterChannels: curChannels,
        targetDefectIds: [],
        processorId: acceptedProcs[0] || 'R03',
        processorIds: acceptedProcs,
        allowDawReshape: hasDawStage,
      })
    : baseRes.qualityGate;

  // Build plain-Korean audible summary
  if (modified && daw4StemStats) {
    const focusKo = { studio_life: 'DAW 믹싱·생동감', balanced: '균형 복원', vocal_clean: '보컬 치찰·선명', dereverb: '플라스틱 잔향 제거', punch_clear: '드럼·악기 타격' }[daw4StemStats.focus] || 'DAW 믹싱';
    const mniVal = finalQualityGate?.musicalNoise?.mni ?? 0;
    const dLufs = (curAnalysis.analysis.dynamics.integratedLufs - baseRes.initialAnalysis.analysis.dynamics.integratedLufs).toFixed(2);
    finalQualityGate.summary =
      `⚡ WebGPU 4-스템 DAW 믹싱(${focusKo} · ${daw4StemStats.sep.modelId}) 완료: 치찰 -${daw4StemStats.peakDeEssCutDb}dB · 샤함 -${daw4StemStats.peakDeFizzCutDb}dB · 드럼 어택 +${daw4StemStats.peakDrumSnapDb}dB · 보컬 생기 +${daw4StemStats.vocalPresenceDb}dB · 마스터링 헤드룸 확보 (ΔLUFS ${dLufs} LU, MNI ${mniVal}). 상단 [🎤 보컬] [🥁 드럼] [🎸 베이스] [🎹 악기]로 4트랙을 개별 비교해 보세요.`;
  } else if (modified && stemStats) {
    const focusKo = { balanced: '균형 복원', vocal_clean: '보컬 쇳소리·치찰 집중', dereverb: '플라스틱 잔향 제거', punch_clear: '먹먹함·타격 살리기' }[stemStats.focus] || '균형 복원';
    const mniVal = finalQualityGate?.musicalNoise?.mni ?? 0;
    const dLufs = (curAnalysis.analysis.dynamics.integratedLufs - baseRes.initialAnalysis.analysis.dynamics.integratedLufs).toFixed(2);
    const hybridTag = stemStats.hybridNeural ? `cIRM 하이브리드(${(stemStats.neuralProvider || 'wasm').toUpperCase()}) ` : '';
    const gTag = phaseGStats && (phaseGStats.birdieBins > 0 || phaseGStats.bweV2Bins > 0)
      ? ` · 고역정리 ${phaseGStats.birdieBins}빈${phaseGStats.bweV2Bins > 0 ? ` + BWE2 ${phaseGStats.bweV2Bins}빈` : ''}`
      : '';
    finalQualityGate.summary =
      `${hybridTag}3-스템 분리 복원(${focusKo}) 완료: 보컬 WPE 잔향 -${stemStats.meanWpeSubDb}dB · 거침 -${stemStats.peakVocalHarshCutDb}dB · 치찰 -${stemStats.peakVocalDeEssDb}dB · 반주 포켓 -${stemStats.peakInstPocketDb}dB${gTag} (ΔLUFS ${dLufs} LU, MNI ${mniVal}). 상단 [🎤 보컬만] / [🎸 반주만] / [Δ 차이만]으로 바로 비교해 보세요.`;
  } else if (modified && r07Stats) {
    const tierKo = tier === 'active' ? '적극 복원 + AI (PHASE A-3)' : '표준 AI 정리 (PHASE A-3)';
    const mniVal = finalQualityGate?.musicalNoise?.mni ?? 0;
    const dLufs = (curAnalysis.analysis.dynamics.integratedLufs - baseRes.initialAnalysis.analysis.dynamics.integratedLufs).toFixed(2);
    finalQualityGate.summary =
      `${tierKo} 완료: ERB 공진 최대 -${r07Stats.peakCutDb}dB · 서브밴드 잔향 최대 -${r07Stats.peakTailCutDb}dB · 위상정합 배음에어 ${r07Stats.R09AirBins}빈 · 5ms 타격보호 적용 (ΔLUFS ${dLufs} LU, MNI ${mniVal}). 상단 [Δ 차이만 듣기]로 걷어낸 성분을 바로 확인해 보세요.`;
  }

  self.postMessage({ type: 'progress', id, stage: 'complete', pct: 100 });
  return {
    ...baseRes,
    mode: `unified_${tier}${usedWebgpu4Stem ? '_webgpu4stem' : stemMode ? '_stem' : ''}`,
    tier,
    stemMode,
    usedWebgpu4Stem,
    focus,
    finalAnalysis: curAnalysis,
    finalDetection: curDetection,
    qualityGate: finalQualityGate,
    channels: curChannels,
    vocalChannels,
    instChannels,
    drumsChannels,
    bassChannels,
    otherChannels,
    daw4StemStats,
    stageReports,
    precisionRepair,
    stemStats,
    phaseGStats,
    r07Stats,
    neuralStats,
    vocalStats,
    modified,
    timingMs: +(performance.now() - t0).toFixed(2),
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

    if (cmd === 'webgpu_4stem_status') {
      try {
        const status = await getDemucs4Stem().getStatus();
        self.postMessage({ type: 'done', id, status });
      } catch (err) {
        self.postMessage({ type: 'done', id, status: { webgpuReady: false, error: String(err?.message || err) } });
      }
      return;
    }

    const myJob = ++activeJobId;
    try {
      if (cmd === 'webgpu_4stem_prepare') {
        const res = await getDemucs4Stem().ensureSession({
          onProgress: p => {
            if (myJob !== activeJobId) return;
            if (p.stage === 'download') {
              const mbDone = (p.loadedBytes / 1048576).toFixed(1);
              const mbTot = (p.totalBytes / 1048576).toFixed(0);
              self.postMessage({ type: 'progress', id, stage: `⚡ WebGPU 4-스템 모델 다운로드 중 (${mbDone}/${mbTot} MB · 1회 로컬 캐시)`, pct: Math.round((p.pct || 0) * 0.9) });
            } else if (p.stage === 'compile') {
              self.postMessage({ type: 'progress', id, stage: '⚡ WebGPU GPU 셰이더 컴파일 중…', pct: 95 });
            }
          },
        });
        const status = await getDemucs4Stem().getStatus();
        self.postMessage({ type: 'done', id, result: res, status });
        return;
      } else if (cmd === 'webgpu_4stem_clear_cache') {
        await getDemucs4Stem().clearCache();
        const status = await getDemucs4Stem().getStatus();
        self.postMessage({ type: 'done', id, status });
        return;
      } else if (cmd === 'preview_stem') {
        const tPrev = performance.now();
        const sel = highlight(msg.channels, msg.sampleRate);
        const hop = (2 ** Math.round(Math.log2(0.043 * msg.sampleRate))) >> 2;
        const at = Math.round(sel.startSec * msg.sampleRate);
        const begin = Math.max(0, (Math.floor(at / hop) - 24) * hop);
        const src = msg.channels.map(x => x.subarray(begin, Math.min(x.length, at + sel.channels[0].length + 4 * hop)));
        let previewGuide = null;
        try {
          const adapter = getNeuralAdapter();
          previewGuide = await adapter.estimateVocalCirmGuide(src, msg.sampleRate, { modelId: 'ms-vocalsep-cirm-v2' });
        } catch (_) {
          previewGuide = null;
        }
        const out = processStemSeparatedRestoration(src, msg.sampleRate, {
          tier: msg.options?.tier || 'standard',
          focus: msg.options?.focus || 'studio_life',
          sampleOffset: begin,
          returnStems: true,
          neuralGuide: previewGuide,
        });
        const gPrev = processPhaseG(out.channels, msg.sampleRate, {
          tier: msg.options?.tier || 'standard',
          focus: msg.options?.focus || 'studio_life',
          sampleOffset: begin,
        });
        let finalPrevCh = gPrev.applied ? gPrev.channels : out.channels;
        let finalPrevVoc = out.vocalChannels;
        let finalPrevInst = out.instChannels;
        let lifePrev = null;
        if (msg.options?.lifeMode !== false) {
          lifePrev = processStudioLifeRestoration(finalPrevCh, msg.sampleRate, {
            tier: msg.options?.tier || 'standard',
            focus: msg.options?.focus || 'studio_life',
            vocalChannels: finalPrevVoc,
            instChannels: finalPrevInst,
          });
          if (lifePrev.applied) {
            finalPrevCh = lifePrev.channels;
            if (lifePrev.vocalChannels) finalPrevVoc = lifePrev.vocalChannels;
            if (lifePrev.instChannels) finalPrevInst = lifePrev.instChannels;
          }
        }
        const clipLen = sel.channels[0].length;
        const clip = arr => arr ? arr.map(x => x.slice(at - begin, at - begin + clipLen)) : null;
        const clipped = clip(finalPrevCh);
        const clippedVoc = clip(finalPrevVoc);
        const clippedInst = clip(finalPrevInst);
        const result = {
          channels: clipped,
          vocalChannels: clippedVoc,
          instChannels: clippedInst,
          modified: out.applied || gPrev.applied || Boolean(lifePrev?.applied),
          preview: true,
          stemMode: true,
          startSec: sel.startSec,
          stats: { ...out.stats, phaseG: gPrev.stats, studioLife: lifePrev?.stats || null },
          timingMs: +(performance.now() - tPrev).toFixed(1),
        };
        const tr = [
          ...clipped.map(x => x.buffer),
          ...(clippedVoc ? clippedVoc.map(x => x.buffer) : []),
          ...(clippedInst ? clippedInst.map(x => x.buffer) : []),
        ];
        self.postMessage({ type: 'done', id, result }, tr);
      } else if (cmd === 'preview_phase_a' || cmd === 'restore_phase_a') {
        const {runPhaseA} = await import('../core/phase-a.mjs');
        if (myJob !== activeJobId) return;
        const rev = msg.options?.revision === 3 ? 3 : msg.options?.revision === 2 ? 2 : 1;
        const result = runPhaseA(msg.channels, msg.sampleRate, {
          tier: msg.options?.tier, preview: cmd === 'preview_phase_a',
          revision: rev,
        });
        self.postMessage({type:'done', id, result}, result.channels.map(x => x.buffer));
      } else if (cmd === 'analyze') {
        self.postMessage({ type: 'progress', id, stage: 'analyze', pct: 15 });
        const analysis = analyzeAudio({
          channels: msg.channels,
          sampleRate: msg.sampleRate,
          label: msg.label,
        });
        if (myJob !== activeJobId) return;
        const detection = analysis.ok ? detectDefects(analysis) : null;
        let precision = null, groups;
        if (analysis.ok) {
          self.postMessage({ type: 'progress', id, stage: 'precision_scan', pct: 70 });
          precision = runPrecisionScan(msg.channels, msg.sampleRate, value => { groups = value; });
          if (myJob !== activeJobId) return;
        }
        const key = analysis.ok && await inputKey(msg);
        if (myJob !== activeJobId) return;
        lastInput = key ? { key, analysis, groups } : null;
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
      } else if (cmd === 'restore_unified') {
        const result = await runUnifiedRestoration(msg, myJob);
        if (!result || myJob !== activeJobId) return;
        const transfers = [
          ...(Array.isArray(result.channels) ? result.channels.map(ch => ch.buffer) : []),
          ...(Array.isArray(result.vocalChannels) ? result.vocalChannels.map(ch => ch.buffer) : []),
          ...(Array.isArray(result.instChannels) ? result.instChannels.map(ch => ch.buffer) : []),
          ...(Array.isArray(result.drumsChannels) ? result.drumsChannels.map(ch => ch.buffer) : []),
          ...(Array.isArray(result.bassChannels) ? result.bassChannels.map(ch => ch.buffer) : []),
          ...(Array.isArray(result.otherChannels) ? result.otherChannels.map(ch => ch.buffer) : []),
        ];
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
