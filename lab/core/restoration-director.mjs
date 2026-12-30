/**
 * MASTER STUDIO® RESTORATION LAB — V0.4: Context-Aware AI Restoration Director (Offline KO/EN)
 *
 * Translates natural-language Korean/English restoration requests into structured:
 *  - Preservation Locks (timbre, punch/transients, stereo width, loudness)
 *  - Targeted Restoration Goals (clipping/clicks, phase/delay, hiss/comb/metallic shimmer, D02a BWE)
 *  - Evidence-Grounded Execution Recipe (cross-checked against actual V0.2 measured defects D01–D12)
 *  - Honest Feasibility Notes (explicitly flags stem-dependent or irreversible defects)
 *
 * Runs 100% locally with zero audio upload and $0 API cost; schema is cleanly pluggable into
 * an optional JSON-only LLM Worker in future phases without touching any DSP/UI contracts.
 */

import { clamp } from './dsp-math.mjs';

function hasAny(text, patterns) {
  return patterns.some(re => re.test(text));
}

export function planRestorationDirective(promptText, analysisResult, detectionResult) {
  const raw = String(promptText || '').trim();
  const q = raw.toLowerCase();

  // 1. Parse User Preservation Locks
  const locks = {
    timbre: hasAny(q, [/음색.*(유지|보존|그대로|건드리|살려)/, /원본.*(유지|보존|최대|그대로)/, /preserve.*timbre/, /keep.*tone/, /transparent/]),
    punch: hasAny(q, [/타격감.*(유지|보존|살려|건드리)/, /킥.*(살려|유지|건드리)/, /펀치.*(유지|살려)/, /keep.*punch/, /preserve.*transient/]),
    width: hasAny(q, [/공간감.*(유지|보존|살려|건드리)/, /스테레오.*(유지|보존|살려)/, /와이드.*유지/, /preserve.*width/, /keep.*stereo/]),
    loudness: hasAny(q, [/음량.*(유지|그대로)/, /볼륨.*(유지|그대로)/, /keep.*loudness/]),
  };

  // 2. Parse Targeted Restoration Intents
  const intents = {
    clipAndClick: hasAny(q, [/클리핑/, /찌그러/, /찢어/, /클릭/, /틱.*노이즈/, /잡음.*끊/, /clip/, /click/, /glitch/]),
    phaseAndMono: hasAny(q, [/위상/, /모노/, /저역.*사라/, /지연/, /phase/, /mono/, /delay/]),
    hissAndComb: hasAny(q, [/히스/, /화이트.*노이즈/, /잡음/, /노이즈/, /험/, /빗살/, /치찰/, /hiss/, /noise/, /hum/, /comb/]),
    metallicShimmer: hasAny(q, [/금속/, /[쇠쇳]\s*소리/, /보코더/, /인공/, /로봇/, /철.*소리/, /거친.*고역/, /metallic/, /vocoder/, /shimmer/, /harsh/]),
    vocalFocus: hasAny(q, [/보컬/, /목소리/, /치찰/, /시빌/, /먹먹.*보컬/, /vocal/, /voice/, /sibilan/, /de-?ess/]),
    bandwidthExtend: hasAny(q, [/고역.*(열어|확장|살려|복원|답답|막혔|먹먹)/, /공기감/, /컷오프/, /대역.*확장/, /air/, /bandwidth/, /bwe/, /cutoff/, /open.*high/]),
    dynamics: hasAny(q, [/다이내믹.*(살려|복원|확장)/, /과압축/, /답답.*압축/, /dynamic.*recover/, /expand/]),
    onlySafe: hasAny(q, [/만\s*(잡|정리|복구|복원|제거)/, /최소/, /보수/, /살짝/, /약하게/, /gentl(e|y)/, /subtl(e|y)/, /only\s+/]),
    strong: hasAny(q, [/적극/, /강하게/, /확실/, /최대.*복원/, /aggressive/, /strong/]),
  };

  const anyExplicitTarget =
    intents.clipAndClick ||
    intents.phaseAndMono ||
    intents.hissAndComb ||
    intents.metallicShimmer ||
    intents.vocalFocus ||
    intents.bandwidthExtend ||
    intents.dynamics;

  // Strength bias based on user intent & preservation locks
  let strengthScale = 1.0;
  if (locks.timbre || intents.onlySafe) strengthScale *= 0.72;
  if (intents.strong && !locks.timbre) strengthScale *= 1.18;

  // 3. Cross-check against ACTUAL measured defects (never hallucinate fixes for non-existent defects!)
  const findings = detectionResult?.findings || [];
  const byId = Object.fromEntries(findings.map(f => [f.defectId, f]));
  const spec = analysisResult?.analysis?.spectral;
  const cutoffDetected = Boolean(spec?.bandwidthCutoff?.detected);
  const cutoffHz = cutoffDetected ? spec.bandwidthCutoff.cutoffHz : null;

  const modules = {
    R05: { enabled: false, strength: 0.60, reason: '' },
    R04: { enabled: false, strength: 0.65, reason: '' },
    R03: { enabled: false, strength: 0.55, reason: '' },
    R01: { enabled: false, strength: 0.45, reason: '' },
    R02: { enabled: false, strength: 0.40, reason: '' },
    R06: { enabled: false, strength: 0.30, reason: '' },
  };

  // A request to preserve a voice is not a request to process a vocal stem.
  const narrow = /[쇠쇳]\s*소리|금속[^\n,]{0,12}만|금속성\s*(?:소리|떨림|고역)?\s*(?:제거|줄|완화)|(?:reduce|remove)\s+metallic|only\s+(?:the\s+)?metallic|metallic.*(?:only|keep|preserv)/.test(q);
  if (narrow && intents.metallicShimmer && !intents.clipAndClick && !intents.phaseAndMono &&
      !intents.hissAndComb && !intents.dynamics && !/확장|열어|bandwidth|bwe/.test(q)) {
    const strength = intents.strong ? 0.55 : intents.onlySafe ? 0.45 : 0.5;
    const summary = '고역의 금속성 떨림만 점검해요.';
    modules.R01 = { enabled: true, strength, metalOnly: true, reason: summary };
    return {
      ok: true, prompt: raw, actionMode: 'manual_dsp', locks, intents, modules, summary,
      neural: { enabled: false, strength: 0, enableBwe: false, vocalEnabled: false, vocalStrength: 0 },
      rationale: ['반복되는 떨림이 뚜렷한 구간만 줄이고 불확실하면 원음을 유지해요.'],
      honestWarnings: [],
    };
  }

  let useNeuralN01 = false;
  let neuralStrength = 0.55;
  let enableBwe = false;
  const rationale = [];
  const honestWarnings = [];

  // R05: Clipping (D09) / Clicks (D10)
  const d09 = byId.D09;
  const d10 = byId.D10;
  if ((!anyExplicitTarget || intents.clipAndClick) && (d09?.autoProcessAllowed || d10?.autoProcessAllowed)) {
    const base = Math.max(d09?.recommendedStrength || 0, d10?.recommendedStrength || 0, 0.55);
    modules.R05 = {
      enabled: true,
      strength: +clamp(base * strengthScale, 0.25, 0.75).toFixed(2),
      reason: '검출된 경미/중간 클리핑(AR 보간) 또는 고립 클릭 안전 복구',
    };
    rationale.push(`R05 활성 (${Math.round(modules.R05.strength * 100)}%): ${modules.R05.reason}`);
  } else if (intents.clipAndClick && d09?.detected && !d09.autoProcessAllowed) {
    honestWarnings.push('심한 불가역 클리핑(> 1.5 ms) 비중이 높아 자동 보간을 차단했어요(파형 손실 복구 불가).');
  }

  // R04: Phase / Delay (D07) / HF Flutter (D08)
  const d07 = byId.D07;
  const d08 = byId.D08;
  if ((!anyExplicitTarget || intents.phaseAndMono) && (d07?.autoProcessAllowed || d08?.autoProcessAllowed)) {
    const widthCap = locks.width ? 0.55 : 0.75;
    const base = Math.max(d07?.recommendedStrength || 0, d08?.recommendedStrength || 0, 0.55);
    modules.R04 = {
      enabled: true,
      strength: +clamp(base * strengthScale, 0.25, widthCap).toFixed(2),
      reason: locks.width ? '공간감 보존 잠금 하에 저역 위상/지연만 최소 정렬' : '저역 위상·GCC-PHAT 지연 및 고역 플러터 안정화',
    };
    rationale.push(`R04 활성 (${Math.round(modules.R04.strength * 100)}%): ${modules.R04.reason}`);
  }

  // R03: Comb (D02b) / Hiss & Hum (D12)
  const d02 = byId.D02;
  const d12 = byId.D12;
  const needR03 = (d02?.autoProcessAllowed && d02.recommendedProcessor === 'R03') || d12?.autoProcessAllowed;
  if ((!anyExplicitTarget || intents.hissAndComb || intents.metallicShimmer) && needR03) {
    const base = Math.max(d02?.recommendedStrength || 0, d12?.recommendedStrength || 0, 0.50);
    modules.R03 = {
      enabled: true,
      strength: +clamp(base * strengthScale, 0.20, locks.timbre ? 0.45 : 0.60).toFixed(2),
      reason: '슬라이딩 9-프레임 HPSS로 배음·타격감을 보호하며 빗살/히스 억제',
    };
    rationale.push(`R03 활성 (${Math.round(modules.R03.strength * 100)}%): ${modules.R03.reason}`);
  }

  // R01: Metallic Shimmer (D02c) / Smearing (D01)
  const d01 = byId.D01;
  const needR01 = (d02?.autoProcessAllowed && d02.recommendedProcessor === 'R01') || d01?.autoProcessAllowed;
  if ((!anyExplicitTarget || intents.metallicShimmer) && needR01) {
    const base = Math.max(d02?.recommendedStrength || 0, d01?.recommendedStrength || 0, 0.45);
    modules.R01 = {
      enabled: true,
      strength: +clamp(base * strengthScale, 0.20, locks.timbre ? 0.40 : 0.55).toFixed(2),
      reason: '문제 구간(timeRanges) 한정 영위상 동적 금속성 변조 완화',
    };
    rationale.push(`R01 활성 (${Math.round(modules.R01.strength * 100)}%): ${modules.R01.reason}`);
  }

  // R02: Transient Degradation (D03) — strictly blocked if user locked punch/timbre!
  const d03 = byId.D03;
  if (!anyExplicitTarget && !locks.punch && !locks.timbre && d03?.autoProcessAllowed) {
    modules.R02 = {
      enabled: true,
      strength: +clamp((d03.recommendedStrength || 0.35) * strengthScale, 0.15, 0.45).toFixed(2),
      reason: '저하된 어택 대비 제한적 보강',
    };
    rationale.push(`R02 활성 (${Math.round(modules.R02.strength * 100)}%): ${modules.R02.reason}`);
  } else if (locks.punch) {
    rationale.push('R02 잠금(OFF): 사용자 요청에 따라 원곡 타격감/트랜지언트 구조를 그대로 보호');
  }

  // N01: MS-Restorer-SpecNet-v2 (Stereo Mid/Side ONNX + optional D02a Neural SBR BWE)
  const wantNeuralForBwe = intents.bandwidthExtend && cutoffDetected;
  const wantNeuralForArtifacts =
    intents.metallicShimmer ||
    (intents.hissAndComb && (d02?.detected || d12?.detected)) ||
    (intents.strong && (d02?.detected || d12?.detected || cutoffDetected));

  if (wantNeuralForBwe || wantNeuralForArtifacts) {
    useNeuralN01 = true;
    enableBwe = wantNeuralForBwe || (cutoffDetected && !locks.timbre);
    neuralStrength = +clamp((locks.timbre ? 0.40 : 0.62) * strengthScale, 0.25, 0.78).toFixed(2);
    rationale.push(
      `N01 ONNX 활성 (${Math.round(neuralStrength * 100)}%): MS-Restorer-SpecNet-v2 스테레오 M/S 복원` +
      (enableBwe ? ` + ${cutoffHz} Hz 상단 Neural SBR 추정 대역확장` : '')
    );
    if (enableBwe) {
      honestWarnings.push(`${cutoffHz} Hz 이상 대역 확장은 통계적 추정 재합성(Neural SBR)이며 사라진 원본 정보의 완벽 복구가 아니에요.`);
    }
  } else if (intents.bandwidthExtend && !cutoffDetected) {
    honestWarnings.push('현재 음원에서 12–16 kHz 대역폭 컷오프(D02a)가 관측되지 않아 불필요한 고역 합성을 차단했어요.');
  }

  // N02: MS-VocalSep-Mini-v1 Residual-Conserving Vocal-Stem Restoration (D11 / D06)
  let useVocalN02 = false;
  let vocalStrength = 0.58;
  if (intents.vocalFocus || (intents.metallicShimmer && byId.D11?.detected)) {
    useVocalN02 = true;
    vocalStrength = +clamp((locks.timbre ? 0.42 : 0.62) * strengthScale, 0.25, 0.78).toFixed(2);
    rationale.push(`N02 보컬 스템 복원 활성 (${Math.round(vocalStrength * 100)}%): MS-VocalSep-Mini-v1 잔차 보존(Mix + ΔVocal)으로 악기 무변경 유지`);
  }

  // Stem-dependent & experimental honesty notes
  if (intents.metallicShimmer && byId.D11?.detected && !useVocalN02) {
    honestWarnings.push('D11 보컬 결함은 스템 분리 전 혼합 스테레오 계측이므로 보수적 강도와 Quality Gate로 악기 훼손을 차단해요.');
  }
  if (intents.dynamics) {
    honestWarnings.push('R06 다이내믹 확장은 실험 기능이라 자동 활성화하지 않아요. 필요 시 Experimental 모드에서 직접 비교해 주세요.');
  }

  const activeDspCount = Object.values(modules).filter(m => m.enabled).length;
  const anyNeural = useNeuralN01 || useVocalN02;
  const actionMode = anyNeural
    ? 'neural_hybrid'
    : activeDspCount > 0
      ? 'manual_dsp'
      : 'passthrough';

  const summary =
    actionMode === 'passthrough'
      ? (raw
          ? '요청하신 항목에 해당하는 고신뢰 결함이 관측되지 않아 원본 음원을 무변형 보존하도록 설정했어요.'
          : '고신뢰 자동 보정 대상이 없어 원본 음원을 그대로 유지해요.')
      : `${anyNeural ? 'V0.5 AI 하이브리드(DSP + ONNX)' : '맞춤 V0.2 DSP'} 레시피 생성 완료 · 활성 모듈 ${activeDspCount + (useNeuralN01 ? 1 : 0) + (useVocalN02 ? 1 : 0)}개`;

  return {
    ok: true,
    prompt: raw,
    actionMode,
    locks,
    intents,
    modules,
    neural: {
      enabled: useNeuralN01,
      modelId: 'ms-restorer-specnet-v2',
      strength: neuralStrength,
      enableBwe,
      cutoffHz: enableBwe ? cutoffHz : null,
      lockWidth: locks.width,
      vocalEnabled: useVocalN02,
      vocalStrength,
    },
    rationale,
    honestWarnings,
    summary,
  };
}

/**
 * PHASE I: Evidence-Grounded Auto-Preset Recommendation based strictly on measured telemetry
 * (D01–D12, RL-07 precision cues, 31-band HF roll-off slope, and crest factor). Never guesses!
 */
export function recommendRestorationPreset(analysisResult, detectionResult, precisionScan = null) {
  const findings = detectionResult?.findings || [];
  const byId = Object.fromEntries(findings.map(f => [f.defectId, f]));
  const an = analysisResult?.analysis || {};
  const bands31 = an.spectral?.bands31Db || [];
  const cues = precisionScan?.cues || [];
  const hasCue = (k) => cues.some(c => c.kind === k);

  // Measure harmonic upper-band air deficit from 31-band spectrum:
  // indices 24..26 (~5k-8kHz) vs 28..30 (~12.5k-20kHz)
  const avgBand = (lo, hi) => {
    let s = 0, c = 0;
    for (let i = lo; i <= hi; i++) {
      if (bands31[i] != null && Number.isFinite(bands31[i])) { s += bands31[i]; c++; }
    }
    return c > 0 ? s / c : -60;
  };
  const midHiDb = avgBand(24, 26);
  const airDb = avgBand(28, 30);
  const airDropDb = midHiDb - airDb;
  const lowMidDb = avgBand(10, 13); // ~200-400 Hz mud region
  const bodyDb = avgBand(15, 20);   // ~630-2000 Hz body
  const mudExcessDb = lowMidDb - bodyDb;

  const cutoffDetected = Boolean(an.spectral?.bandwidthCutoff?.detected);
  const harshScore =
    (byId.D02?.detected && byId.D02.recommendedProcessor !== 'BWE' ? (byId.D02.severity || 0.4) * 1.4 : 0) +
    (byId.D11?.detected ? (byId.D11.severity || 0.4) * 1.3 : 0) +
    (hasCue('metallic-am') || hasCue('metallic-comb') ? 0.85 : 0) +
    (hasCue('upper-harmonics') || hasCue('mono-upper-harmonics') ? 0.55 : 0);

  const reverbScore =
    (byId.D01?.detected ? (byId.D01.severity || 0.4) * 1.25 : 0) +
    (hasCue('reverb-metallic-tail') ? 0.95 : 0) +
    (hasCue('reverb-pre-echo') ? 0.70 : 0);

  const punchMuffleScore =
    (cutoffDetected ? 1.05 : 0) +
    (airDropDb > 16.0 ? clamp((airDropDb - 16.0) / 10, 0, 0.85) : 0) +
    (mudExcessDb > 9.0 ? clamp((mudExcessDb - 9.0) / 7, 0, 0.65) : 0) +
    (byId.D06?.detected ? (byId.D06.severity || 0.3) * 0.85 : 0) +
    (byId.D03?.detected || byId.D05?.detected ? 0.45 : 0);

  const detectedCount = detectionResult?.summary?.detectedCount || 0;
  const autoEligibleCount = detectionResult?.summary?.autoEligibleCount || 0;

  // Clean track with 0 auto-eligible defects & 0 precision cues & no steep cutoff -> honestly recommend Conservative!
  if (autoEligibleCount === 0 && cues.length === 0 && !cutoffDetected) {
    return {
      tier: 'conservative',
      focus: 'balanced',
      tierLabel: '원음 보존',
      focusLabel: '균형 복원',
      reason: '뚜렷한 음향 결함이 관측되지 않았어요. 원음 보존(무변형) 또는 가벼운 균형 복원을 권장해요.',
    };
  }

  let focus = 'balanced';
  let focusLabel = '균형 복원';
  let reason = '복합적인 AI 잔여 성분이 관측돼 균형 복원(cIRM 3-스템 + WPE + 고역 정리)을 추천해요.';

  const maxScore = Math.max(harshScore, reverbScore, punchMuffleScore);
  const spread = [harshScore, reverbScore, punchMuffleScore].filter(s => s >= maxScore * 0.72 && s >= 0.45).length;

  if (spread >= 2 || maxScore < 0.42) {
    focus = 'balanced';
    focusLabel = '균형 복원';
    reason = `여러 대역(검출 ${detectedCount}건·정밀 ${cues.length}건)이 함께 관측돼 균형 복원을 추천해요.`;
  } else if (reverbScore === maxScore) {
    focus = 'dereverb';
    focusLabel = '플라스틱 잔향 제거';
    reason = '보컬 뒤 번짐·인공 잔향 꼬리 신호가 우세해 보컬 전용 WPE 잔향 제거를 추천해요.';
  } else if (harshScore === maxScore) {
    focus = 'vocal_clean';
    focusLabel = '보컬 쇳소리·치찰';
    reason = '고역 금속성 변조·치찰·거친 배음 비중이 높아 보컬 쇳소리·치찰 집중 정리를 추천해요.';
  } else {
    focus = 'punch_clear';
    focusLabel = '먹먹함·타격 살리기';
    reason = cutoffDetected
      ? `고역 컷오프(${an.spectral.bandwidthCutoff.cutoffHz} Hz) 및 답답함이 관측돼 먹먹함·타격 살리기(BWE v2)를 추천해요.`
      : '고역 롤오프 또는 저중역 먹먹함이 관측돼 먹먹함·타격 살리기를 추천해요.';
  }

  const tier = (cutoffDetected || maxScore >= 0.95) ? 'active' : 'standard';
  const tierLabel = tier === 'active' ? '적극 복원+AI' : '표준 AI 정리';
  return { tier, focus, tierLabel, focusLabel, reason };
}
