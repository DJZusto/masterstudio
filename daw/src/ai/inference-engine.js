/**
 * MASTER STUDIO Next-Gen AI DAW — 3-Stage Ear-Equipped Inference Engine
 * Pipeline:
 *   1. EAR   : Real Audio Telemetry JSON (ITU-R BS.1770 LUFS, 4x True Peak, Phase, 7-Band FFT,
 *              Masking Conflict Matrix, 3D Stage Clash Detector, Audio Doctor Defect Scan)
 *   2. BRAIN : Layer 1 (17 Base Domains) -> Layer 2 (MS Signature Highest-Priority Guardrails)
 *              + 30 Master Style Profiles + User Taste Memory + Optional BYOK LLM
 *   3. HAND  : Bi-Directional Reversible Named Insert Patches + Post-Application Re-Analysis
 *              + Before/After Verification Report (Cmd+R)
 */
(function (root) {
  'use strict';

  const TASTE_KEY = 'ms_daw_user_taste_v1';

  const PLATFORM_TARGETS = [
    { id: 'stream_std', name_ko: '표준 스트리밍 A', name_en: 'Standard Streaming A', lufs: -14.0, tp: -1.0, codec: 'Ogg / AAC' },
    { id: 'stream_lossless', name_ko: '무손실 하이파이', name_en: 'Lossless Hi-Fi', lufs: -16.0, tp: -1.0, codec: 'AAC / ALAC' },
    { id: 'video_stream', name_ko: '영상 스트리밍', name_en: 'Video Platform', lufs: -14.0, tp: -1.0, codec: 'Opus / AAC' },
    { id: 'hifi_club', name_ko: '하이파이 마스터', name_en: 'Hi-Fi Master', lufs: -14.0, tp: -1.0, codec: 'FLAC / AAC' },
    { id: 'stream_alt', name_ko: '글로벌 스트리밍 B', name_en: 'Global Streaming B', lufs: -14.0, tp: -2.0, codec: 'AAC 256k' },
    { id: 'stream_eu', name_ko: '유럽 스트리밍 C', name_en: 'EU Streaming C', lufs: -15.0, tp: -1.0, codec: 'FLAC / MP3' },
    { id: 'ebu_r128', name_ko: '방송 표준 EBU R128', name_en: 'Broadcast EBU R128', lufs: -23.0, tp: -1.0, codec: 'Linear PCM' },
  ];

  const INSTRUMENT_GUIDES = [
    {
      role: 'vocal',
      title_ko: '리드 보컬 믹싱 핵심 요령',
      title_en: 'Lead Vocal Mixing Essentials',
      summary_ko: '85~100 Hz HPF로 팝 노이즈를 걷어내고, 260 Hz 뭉침 정리 후 2.8 kHz 명료도와 11.5 kHz 에어감을 균형 있게 엽니다.',
      checklist_ko: ['HPF 85~100 Hz 적용', '250~320 Hz 머드 -2 dB 정리', '6.5~7.5 kHz 치찰음 협대역 디에싱', '프리딜레이 25~35 ms 룸/홀 AUX 센드'],
      demoPlugin: 'MS Vocal Starter Guide',
      demoPatch: { hpfHz: 90, eq: [{ type: 'peaking', freq: 270, q: 1.4, gainDb: -2.0 }, { type: 'peaking', freq: 2800, q: 1.5, gainDb: 1.6 }, { type: 'highshelf', freq: 11500, q: 0.7, gainDb: 1.4 }], auxReverb: 0.16 },
    },
    {
      role: 'drums',
      title_ko: '드럼 버스 펀치 & 어택 요령',
      title_en: 'Drum Bus Punch & Transient Control',
      summary_ko: '어택 20~30 ms의 느린 컴프레서로 타격 순간을 통과시키고, 테이프 새츄레이션으로 쫀득한 결속감을 만듭니다.',
      checklist_ko: ['30 Hz 이하 초저역 정리', '80~100 Hz 킥 펀치 보강', '250~400 Hz 종이상자 공명 감쇄', '병렬 테이프 SAT 15~25%'],
      demoPlugin: 'MS Drum Punch Guide',
      demoPatch: { hpfHz: 30, eq: [{ type: 'peaking', freq: 88, q: 1.3, gainDb: 1.8 }, { type: 'peaking', freq: 380, q: 1.6, gainDb: -2.0 }], satMode: 'tape', satDrive: 0.22 },
    },
    {
      role: 'bass',
      title_ko: '베이스 저역 중심 & 킥 분리 요령',
      title_en: 'Bass Low-End Focus & Kick Separation',
      summary_ko: '120 Hz 이하를 모노로 고정하고, 킥 펀치 대역을 살짝 양보하면서 700~900 Hz 배음으로 폰 스피커에서도 들리게 합니다.',
      checklist_ko: ['120 Hz 이하 모노 포커싱', '킥 대역(60~100 Hz) 상호 양보', '800 Hz 배음 미세 부스트로 가청성 확보', '일정한 레벨 유지를 위한 부드러운 압축'],
      demoPlugin: 'MS Bass Focus Guide',
      demoPatch: { hpfHz: 28, monoBelowHz: 120, eq: [{ type: 'peaking', freq: 820, q: 1.4, gainDb: 1.5 }], satMode: 'tube', satDrive: 0.16 },
    },
    {
      role: 'keys',
      title_ko: '건반 · 패드 보컬 자리 비우기',
      title_en: 'Keys & Pad Space Carving',
      summary_ko: '건반은 200~400 Hz와 2~3 kHz에서 보컬과 가장 많이 충돌합니다. 100 Hz HPF와 중앙 대역 정리로 넓은 무대를 만듭니다.',
      checklist_ko: ['90~120 Hz HPF로 베이스 자리 확보', '280 Hz 머드 -2.5 dB 정리', '2.4 kHz 보컬 포켓 살짝 비우기', '좌우 패닝으로 스테레오 여백 확보'],
      demoPlugin: 'MS Keys Pocket Guide',
      demoPatch: { hpfHz: 105, eq: [{ type: 'peaking', freq: 290, q: 1.4, gainDb: -2.4 }, { type: 'peaking', freq: 2400, q: 1.5, gainDb: -1.6 }] },
    },
    {
      role: 'synth',
      title_ko: '신스 · 아르페지오 선명도 & 입체감',
      title_en: 'Synth Clarity & Stereo Motion',
      summary_ko: '4~7 kHz 거친 자극은 다듬고, 템포 동기 1/8 딜레이로 보컬을 방해하지 않으면서 리듬감을 채웁니다.',
      checklist_ko: ['120 Hz HPF 적용', '4.5~6.5 kHz 귀 피로 대역 제어', '좌우 반대편 패닝으로 건반과 분리', '템포 1/8 AUX 딜레이 활용'],
      demoPlugin: 'MS Synth Polish Guide',
      demoPatch: { hpfHz: 120, eq: [{ type: 'peaking', freq: 5200, q: 1.8, gainDb: -1.8 }], auxDelay: 0.22 },
    },
  ];

  class MSInferenceEngine {
    constructor(audioEngine) {
      this.audio = audioEngine;
      this.knowledge = root.MS_KNOWLEDGE || { base_domains: [], ms_signature: {}, master_profiles: { profiles: [] }, quick_actions: { tabs: [], actions: [] } };
      this.taste = this.loadTaste();
      this.byok = { provider: 'openai_compat', endpoint: '', apiKey: '', model: '' };
      this.lastTelemetry = null;
      this.lastDiagnostics = [];
      this.dismissedRules = new Set();
      this.lastReport = null;
      this.chatLog = [];
    }

    dismissFinding(ruleId, patch) {
      if (ruleId) this.dismissedRules.add(ruleId);
      this.recordTasteFeedback(false, patch);
    }

    resetDismissed() {
      this.dismissedRules.clear();
    }

    loadTaste() {
      try {
        const raw = localStorage.getItem(TASTE_KEY);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      return { brightness_bias: 0, low_end_weight: 0, compression_density: 0, stereo_width_pref: 0, sat_warmth: 0, accepted: 0, rejected: 0 };
    }

    recordTasteFeedback(accepted, patch) {
      const step = accepted ? 0.12 : -0.18;
      if (accepted) this.taste.accepted++;
      else this.taste.rejected++;
      if (patch && Array.isArray(patch.eq)) {
        for (const b of patch.eq) {
          if (b.freq >= 8000 && b.gainDb > 0) this.taste.brightness_bias = Math.max(-1, Math.min(1, this.taste.brightness_bias + step));
          if (b.freq <= 180 && b.gainDb > 0) this.taste.low_end_weight = Math.max(-1, Math.min(1, this.taste.low_end_weight + step));
        }
      }
      try { localStorage.setItem(TASTE_KEY, JSON.stringify(this.taste)); } catch (_) {}
    }

    // -----------------------------------------------------------------------
    // STAGE 1: EAR — Extract Real Master + Per-Track Telemetry & Masking Matrix
    // -----------------------------------------------------------------------
    extractTelemetry() {
      const CORE = root.MS_METRICS_CORE;
      const mix = typeof this.audio.renderRepresentativeBuffers === 'function'
        ? this.audio.renderRepresentativeBuffers({ bypassAi: false })
        : this.audio.renderMixBuffers({ maxSec: 3.0, bypassAi: false });
      const m = CORE.analyzeStereoBuffer(mix.L, mix.R, mix.sr);
      m.analysis_scope = mix.scope || '대표 구간 실측';

      // Derived spectral differences for rule evaluation
      const b = m.band_energy_7band;
      m.band_diff_mud_vs_presence = Number((b.mud.dbfs - b.presence.dbfs).toFixed(2));
      m.band_diff_box_vs_presence = Number((b.box.dbfs - b.presence.dbfs).toFixed(2));
      m.band_diff_sibilance_vs_presence = Number((b.sibilance.dbfs - b.presence.dbfs).toFixed(2));
      m.band_diff_air_vs_presence = Number((b.air.dbfs - b.presence.dbfs).toFixed(2));
      m.band_diff_air_vs_bass = Number((b.air.dbfs - b.bass.dbfs).toFixed(2));
      m.band_diff_sub_vs_bass = Number((b.sub.dbfs - b.bass.dbfs).toFixed(2));
      m.band_diff_bass_vs_presence = Number((b.bass.dbfs - b.presence.dbfs).toFixed(2));
      m.hum_max_prom_db = Math.max(m.hum_50hz_prom_db, m.hum_60hz_prom_db);

      // Per-track spectral analysis at the song's loudest representative section (max 6 active tracks)
      const trackSpecs = [];
      const activeTracks = this.audio.tracks.filter((t) => !t.mute).slice(0, 6);
      const trackStart = mix.bestStartSec || 0;
      for (const t of activeTracks) {
        const tb = this.audio.renderMixBuffers({ startSec: trackStart, maxSec: 1.5, onlyTrackId: t.id, bypassAi: false });
        const tm = CORE.analyzeStereoBuffer(tb.L, tb.R, tb.sr);
        trackSpecs.push({ id: t.id, name: t.name, role: t.role, pan: t.pan, depth: t.depth, color: t.color, metrics: tm });
      }

      const maskingConflicts = [];
      const stageClashes = [];
      const bandKeys = ['sub', 'bass', 'mud', 'box', 'presence', 'sibilance', 'air'];
      for (let i = 0; i < trackSpecs.length; i++) {
        for (let j = i + 1; j < trackSpecs.length; j++) {
          const a = trackSpecs[i], c = trackSpecs[j];
          let worstBand = null, worstScore = 0;
          for (const bk of bandKeys) {
            const eA = a.metrics.band_energy_7band[bk].dbfs;
            const eC = c.metrics.band_energy_7band[bk].dbfs;
            // Both tracks carry strong energy in the same frequency band
            const joint = Math.min(eA, eC);
            if (joint > -34) {
              const score = Math.min(1, (joint + 34) / 22);
              if (score > worstScore) { worstScore = score; worstBand = bk; }
            }
          }
          if (worstBand && worstScore > 0.35) {
            const spatialDist = Math.hypot(a.pan - c.pan, a.depth - c.depth);
            const item = {
              trackA: a.name, trackAId: a.id,
              trackB: c.name, trackBId: c.id,
              band: worstBand,
              severity: Number(worstScore.toFixed(2)),
              spatialDist: Number(spatialDist.toFixed(2)),
              is3DClash: spatialDist < 0.42 && worstScore > 0.45 && !(a.role === 'drums' && c.role === 'bass'),
            };
            maskingConflicts.push(item);
            if (item.is3DClash) stageClashes.push(item);
          }
        }
      }

      m.masking_conflicts = maskingConflicts;
      m.masking_conflict_count = maskingConflicts.length;
      m.stage_clashes = stageClashes;
      m.track_specs = trackSpecs;
      // AI-generated pre-baked reverb/compression source awareness
      m.ai_prebaked_detected = (m.crest_factor_db < 9.5 && m.lra_lu < 4.5) || m.hf_shimmer_crest_db > 13.5 || m.low_end_phase_correlation < 0.4;
      this.lastTelemetry = m;
      return m;
    }

    // -----------------------------------------------------------------------
    // STAGE 2: BRAIN — Evaluate 17 Base Domains + MS Signature Override
    // -----------------------------------------------------------------------
    applyMsGuardrails(patch) {
      const p = JSON.parse(JSON.stringify(patch || {}));
      const notes = [];
      const guard = this.knowledge.ms_signature?.ear_fatigue_guardrails || { harsh_band_hz: [4000, 8000], max_boost_in_harsh_band_db: 1.2, air_open_start_hz: 10500 };

      if (Array.isArray(p.eq)) {
        const extraAir = [];
        for (const b of p.eq) {
          // Ear fatigue guardrail: block harsh 4-8 kHz over-boost, redirect to smooth 11.5 kHz air
          if (b.freq >= guard.harsh_band_hz[0] && b.freq <= guard.harsh_band_hz[1] && b.gainDb > guard.max_boost_in_harsh_band_db) {
            const overflow = b.gainDb - guard.max_boost_in_harsh_band_db;
            b.gainDb = guard.max_boost_in_harsh_band_db;
            extraAir.push({ type: 'highshelf', freq: 11500, q: 0.7, gainDb: Number(Math.min(2.0, overflow).toFixed(2)) });
            notes.push('MS 귀 피로도 가드레일: 4-8kHz 과부스트 차단 → 11.5kHz 에어 개방으로 전환');
          }
          // Original preservation max single boost/cut
          if (b.gainDb > 3.5) { b.gainDb = 3.5; notes.push('MS 원본 보존: 단일 부스트 +3.5 dB 상한 적용'); }
          if (b.gainDb < -6.0 && b.type !== 'notch') { b.gainDb = -6.0; }
          // Apply subtle user taste personalization
          if (b.freq >= 9000 && b.gainDb > 0) {
            b.gainDb = Number(Math.max(0.4, b.gainDb * (1 + this.taste.brightness_bias * 0.25)).toFixed(2));
          }
        }
        p.eq.push(...extraAir);
      }
      if (p.ceilingDbtp !== undefined && p.ceilingDbtp > -1.0) {
        p.ceilingDbtp = -1.0;
        notes.push('MS 안전 천장: True Peak -1.0 dBTP 강제 보호');
      }
      return { patch: p, guardrailNotes: notes };
    }

    evaluateCondition(val, cond) {
      if (val === undefined || val === null || Number.isNaN(val)) return false;
      if (cond.op === '>') return val > cond.value;
      if (cond.op === '<') return val < cond.value;
      if (cond.op === '>=') return val >= cond.value;
      if (cond.op === '<=') return val <= cond.value;
      return false;
    }

    diagnose() {
      const m = this.extractTelemetry();
      // Collect active (non-bypassed) diagnostic rule IDs currently applied on master or tracks
      const activeDiagRules = new Set();
      const collectInserts = (list) => {
        if (!Array.isArray(list)) return;
        for (const ins of list) {
          if (!ins || ins.bypass || typeof ins.domainId !== 'string') continue;
          if (ins.domainId.startsWith('diag_')) activeDiagRules.add(ins.domainId.slice(5));
        }
      };
      collectInserts(this.audio.master && this.audio.master.inserts);
      for (const t of (this.audio.tracks || [])) collectInserts(t.inserts);

      const findings = [];
      for (const dom of this.knowledge.base_domains) {
        for (const r of dom.rules) {
          if (this.dismissedRules.has(r.id) || activeDiagRules.has(r.id)) continue;
          // Streaming-safe limiter output (<= -1.00 dBTP, 0 clips) should not falsely loop GS_01_HOT_BUS
          if (r.id === 'GS_01_HOT_BUS' && m.true_peak_dbtp <= -1.0 && m.clipping_count === 0) continue;
          if (this.evaluateCondition(m[r.metric], r.condition)) {
            const rawParams = Object.assign({}, r.prescription.params);
            if (rawParams.monoBelowHz && m.low_end_phase_correlation < 0) {
              rawParams.invertLowR = true;
            }
            const guarded = this.applyMsGuardrails(rawParams);
            findings.push({
              ruleId: r.id,
              domainId: dom.domain_id,
              domainTitleKo: dom.title_ko,
              standardRef: dom.standard_ref,
              severity: r.severity,
              metric: r.metric,
              measuredValue: m[r.metric],
              symptomKo: r.symptom_ko,
              causeKo: r.cause_ko,
              rationaleKo: r.rationale_ko,
              pluginName: r.prescription.plugin,
              patch: guarded.patch,
              guardrailNotes: guarded.guardrailNotes,
            });
          }
        }
      }
      const order = { critical: 0, high: 1, medium: 2, low: 3 };
      findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
      this.lastDiagnostics = findings;
      return { telemetry: m, findings };
    }

    // Audio Doctor Checklist (Original Source + AI-Generated Deep Cleaner)
    runAudioDoctor() {
      const m = this.extractTelemetry();
      const issues = [
        {
          id: 'doc_dc', label_ko: 'DC 오프셋 편향', measured: m.dc_offset.toFixed(5),
          status: m.dc_offset > 0.005 ? 'warn' : 'ok',
          fixPlugin: 'MS Doctor DC Filter', fixPatch: { dcRemove: true, hpfHz: 20 },
        },
        {
          id: 'doc_clip', label_ko: '디지털 클리핑 샘플', measured: m.clipping_count + ' samples',
          status: m.clipping_count > 0 ? 'critical' : 'ok',
          fixPlugin: 'MS Doctor Peak Guard', fixPatch: { ceilingDbtp: -1.0 },
        },
        {
          id: 'doc_hum', label_ko: '전원 험 (50/60 Hz)', measured: '+' + m.hum_max_prom_db.toFixed(1) + ' dB',
          status: m.hum_max_prom_db > 9.0 ? 'warn' : 'ok',
          fixPlugin: 'MS Doctor Hum Notch', fixPatch: { eq: [{ type: 'notch', freq: m.hum_60hz_prom_db >= m.hum_50hz_prom_db ? 60 : 50, q: 12, gainDb: -15 }] },
        },
        {
          id: 'doc_click', label_ko: '클릭 / 팝 임펄스', measured: m.click_count + ' events',
          status: m.click_count > 12 ? 'warn' : 'ok',
          fixPlugin: 'MS Doctor Smooth', fixPatch: { hpfHz: 28 },
        },
        {
          id: 'doc_phase', label_ko: '저역 위상 붕괴 (<120Hz)', measured: (m.low_end_phase_correlation >= 0 ? '+' : '') + m.low_end_phase_correlation.toFixed(2),
          status: m.low_end_phase_correlation < 0.65 ? 'critical' : 'ok',
          fixPlugin: 'MS AI Phase Rescue', fixPatch: { monoBelowHz: 125, invertLowR: m.low_end_phase_correlation < 0 },
        },
        {
          id: 'doc_shimmer', label_ko: 'AI 음원 고역 쉬머 아티팩트', measured: m.hf_shimmer_crest_db.toFixed(1) + ' dB crest',
          status: m.hf_shimmer_crest_db > 13.5 ? 'warn' : 'ok',
          fixPlugin: 'MS AI Shimmer Cleaner', fixPatch: { eq: [{ type: 'peaking', freq: 6800, q: 2.3, gainDb: -3.2 }, { type: 'peaking', freq: 12400, q: 2.0, gainDb: -2.6 }] },
        },
      ];
      return { telemetry: m, issues };
    }

    // Master Profile & Reference Track Matching
    matchMasterProfile(profileId) {
      const prof = (this.knowledge.master_profiles?.profiles || []).find((p) => p.id === profileId);
      if (!prof) return null;
      const m = this.extractTelemetry();
      const targetBands = prof.target_7band_dbfs;
      const bandCenters = { sub: 42, bass: 110, mud: 290, box: 580, presence: 1800, sibilance: 5200, air: 12000 };
      const eq = [];
      // Compare relative spectral shape (normalized by mean dB across 7 bands)
      const keys = Object.keys(bandCenters);
      const meanCur = keys.reduce((s, k) => s + m.band_energy_7band[k].dbfs, 0) / keys.length;
      const meanTgt = keys.reduce((s, k) => s + targetBands[k], 0) / keys.length;

      for (const k of keys) {
        const curRel = m.band_energy_7band[k].dbfs - meanCur;
        const tgtRel = targetBands[k] - meanTgt;
        const diff = (tgtRel - curRel) * 0.42; // 42% musical blend (MS original preservation)
        if (Math.abs(diff) >= 0.7) {
          eq.push({
            type: k === 'air' ? 'highshelf' : (k === 'sub' ? 'lowshelf' : 'peaking'),
            freq: bandCenters[k],
            q: k === 'mud' || k === 'box' ? 1.4 : 1.1,
            gainDb: Number(Math.max(-3.5, Math.min(3.0, diff)).toFixed(2)),
          });
        }
      }
      const guarded = this.applyMsGuardrails({
        eq,
        monoBelowHz: 120,
        ceilingDbtp: -1.0,
      });
      return { profile: prof, patch: guarded.patch, guardrailNotes: guarded.guardrailNotes };
    }

    matchReferenceTrack() {
      if (!this.audio.referenceMetrics) return null;
      const ref = this.audio.referenceMetrics;
      const cur = this.extractTelemetry();
      const centers = { sub: 45, bass: 115, mud: 295, box: 580, presence: 1850, sibilance: 5400, air: 12000 };
      const keys = Object.keys(centers);
      const meanCur = keys.reduce((s, k) => s + cur.band_energy_7band[k].dbfs, 0) / keys.length;
      const meanRef = keys.reduce((s, k) => s + ref.band_energy_7band[k].dbfs, 0) / keys.length;
      const eq = [];
      for (const k of keys) {
        const delta = ((ref.band_energy_7band[k].dbfs - meanRef) - (cur.band_energy_7band[k].dbfs - meanCur)) * 0.5;
        if (Math.abs(delta) >= 0.6) {
          eq.push({ type: k === 'air' ? 'highshelf' : 'peaking', freq: centers[k], q: 1.2, gainDb: Number(Math.max(-4.0, Math.min(3.0, delta)).toFixed(2)) });
        }
      }
      const guarded = this.applyMsGuardrails({ eq, monoBelowHz: 120, ceilingDbtp: -1.0 });
      return { refName: this.audio.referenceName, patch: guarded.patch, guardrailNotes: guarded.guardrailNotes };
    }

    computePlatformForecast(m) {
      const tele = m || this.lastTelemetry || this.extractTelemetry();
      return PLATFORM_TARGETS.map((p) => {
        const gainAdj = Number((p.lufs - tele.integrated_lufs).toFixed(1));
        const projTp = Number((tele.true_peak_dbtp + Math.min(0, gainAdj)).toFixed(2));
        const tpRisk = tele.true_peak_dbtp > p.tp ? 'warn' : 'ok';
        const dynStatus = gainAdj < -3.5 ? '과도 감쇄 주의' : (gainAdj > 4.0 ? '음량 여유' : '최적 범위');
        return {
          id: p.id, name_ko: p.name_ko, name_en: p.name_en,
          targetLufs: p.lufs, targetTp: p.tp, codec: p.codec,
          gainAdjDb: gainAdj, projectedTp: projTp, tpRisk, dynStatus,
        };
      });
    }

    // -----------------------------------------------------------------------
    // 2-Layer MIX MAP Numeric Scores (Right: Mix [Balance/Clarity/Space], Left: Master [Tone/Punch/Dynamics])
    computeMixMap2Layer(m) {
      const tele = m || this.lastTelemetry || this.extractTelemetry();
      const b = tele.band_energy_7band;
      const clamp100 = (x) => Math.max(15, Math.min(100, Math.round(x)));
      const mudPen = Math.max(0, (b.mud.dbfs - b.presence.dbfs) - 5.0) * 5;
      const sibPen = Math.max(0, (b.sibilance.dbfs - b.presence.dbfs) - 3.5) * 6;
      const phasePen = tele.low_end_phase_correlation < 0.7 ? (0.7 - tele.low_end_phase_correlation) * 50 : 0;
      const maskPen = tele.masking_conflict_count * 7;

      const mixBalance = clamp100(92 - mudPen - maskPen);
      const mixClarity = clamp100(94 - mudPen * 0.8 - sibPen);
      const mixSpace = clamp100(90 - phasePen - Math.abs(tele.stereo_width - 0.34) * 90);

      const masterTone = clamp100(93 - sibPen - Math.abs((b.air.dbfs - b.bass.dbfs) + 14) * 1.4);
      const masterPunch = clamp100(92 - Math.abs(tele.crest_factor_db - 10.5) * 4.5);
      const masterDyn = clamp100(95 - (tele.true_peak_dbtp > -1.0 ? 25 : 0) - (tele.clipping_count > 0 ? 35 : 0) - Math.max(0, 7.5 - tele.plr_db) * 8);

      return {
        mix: { balance: mixBalance, clarity: mixClarity, space: mixSpace },
        master: { tone: masterTone, punch: masterPunch, dynamics: masterDyn },
        aiPreBaked: !!tele.ai_prebaked_detected,
      };
    }

    // «✦ 믹스 다 해줘» — 1-Click Full-Song AI Mix with Elapsed Time & 1-Click Pre-Mix Restore
    runFullAutoMix() {
      const t0 = performance.now();
      this.audio.saveSnapshot('AI 믹스 직전 원본 (자동 백업)');
      const preSnapId = this.audio.snapshots[0].id;
      const before = this.extractTelemetry();
      const isAiPreBaked = !!before.ai_prebaked_detected;
      let applied = 0;

      // 1. Audio Doctor Rescue (DC, Hum, Low-End Phase, AI Shimmer)
      const doc = this.runAudioDoctor();
      for (const iss of doc.issues) {
        if (iss.status !== 'ok') {
          this.audio.addInsert('master', iss.fixPlugin, this.applyMsGuardrails(iss.fixPatch).patch, iss.id);
          applied++;
        }
      }

      // 2. Per-Track Intelligent Role Staging (HPF, Anti-Mud, Panning Separation, AI-Aware Reverb Trim)
      for (const t of this.audio.tracks) {
        if (t.role === 'keys') {
          t.hpfHz = Math.max(t.hpfHz, 95);
          t.pan = t.pan === 0 ? -0.35 : t.pan;
          this.audio.addInsert(t.id, 'MS Auto Keys Carve', { eq: [{ type: 'peaking', freq: 285, q: 1.4, gainDb: -2.4 }, { type: 'peaking', freq: 2400, q: 1.5, gainDb: -1.4 }] }, 'automix_keys');
          applied++;
        } else if (t.role === 'synth') {
          t.hpfHz = Math.max(t.hpfHz, 110);
          t.pan = t.pan === 0 ? 0.38 : t.pan;
          applied++;
        } else if (t.role === 'vocal') {
          t.hpfHz = Math.max(t.hpfHz, 90);
          t.pan = 0;
          if (isAiPreBaked) t.auxReverb = Math.min(t.auxReverb, 0.08); // Avoid doubling pre-baked reverb
          this.audio.addInsert(t.id, 'MS Auto Vocal Polish', this.applyMsGuardrails({ eq: [{ type: 'peaking', freq: 270, q: 1.4, gainDb: -1.6 }, { type: 'peaking', freq: 2900, q: 1.5, gainDb: 1.5 }, { type: 'highshelf', freq: 11500, q: 0.7, gainDb: 1.4 }] }).patch, 'automix_vox');
          applied++;
        } else if (t.role === 'bass') {
          t.pan = 0;
          this.audio.addInsert(t.id, 'MS Auto Bass Pocket', { monoBelowHz: 120, eq: [{ type: 'peaking', freq: 115, q: 1.7, gainDb: -1.6 }] }, 'automix_bass');
          applied++;
        }
      }

      // 3. Master Safety Ceiling (-1.0 dBTP) + MS Signature Polish + LUFS-Matched A/B
      this.audio.addInsert('master', 'MS Auto Master Glue', this.applyMsGuardrails({
        hpfHz: 28,
        monoBelowHz: 120,
        eq: [
          { type: 'peaking', freq: 295, q: 1.3, gainDb: -1.4 },
          { type: 'highshelf', freq: 11500, q: 0.7, gainDb: isAiPreBaked ? 0.8 : 1.4 },
        ],
        ceilingDbtp: -1.0,
      }).patch, 'automix_master');
      applied++;

      const after = this.extractTelemetry();
      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
      const report = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        target: 'full_mix',
        pluginName: `AI 자동 믹스 (${applied}단계 · ${elapsedSec}초${isAiPreBaked ? ' · AI소스 감쇄 보호' : ''})`,
        preSnapId,
        elapsedSec,
        appliedCount: applied,
        aiPreBakedProtected: isAiPreBaked,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        before: {
          lufs: before.integrated_lufs, tp: before.true_peak_dbtp, phase: before.phase_correlation,
          lowPhase: before.low_end_phase_correlation, crest: before.crest_factor_db, clip: before.clipping_count,
          mud: before.band_energy_7band.mud.dbfs, sib: before.band_energy_7band.sibilance.dbfs, air: before.band_energy_7band.air.dbfs,
        },
        after: {
          lufs: after.integrated_lufs, tp: after.true_peak_dbtp, phase: after.phase_correlation,
          lowPhase: after.low_end_phase_correlation, crest: after.crest_factor_db, clip: after.clipping_count,
          mud: after.band_energy_7band.mud.dbfs, sib: after.band_energy_7band.sibilance.dbfs, air: after.band_energy_7band.air.dbfs,
        },
        verified: after.clipping_count === 0 && after.true_peak_dbtp <= -0.95,
      };
      this.lastReport = report;
      return report;
    }

    // Build Step-by-Step Watch Mode Plan for a Single Track («체인 AI 조율 — 보면서»)
    buildTrackWatchPlan(trackId) {
      const t = this.audio.getTrack(trackId);
      if (!t) return [];
      const guide = INSTRUMENT_GUIDES.find((g) => g.role === t.role) || INSTRUMENT_GUIDES[0];
      return [
        {
          step: 1, title: `[1/3] ${t.name} 불필요 저역·럼블 정리 (HPF)`,
          reason: `${t.role === 'bass' || t.role === 'drums' ? '28 Hz' : '90 Hz'} HPF로 서브 헤드룸을 비워 믹스 선명도를 확보합니다.`,
          plugin: 'MS Watch HPF', patch: { hpfHz: (t.role === 'bass' || t.role === 'drums') ? 28 : 90 },
        },
        {
          step: 2, title: `[2/3] ${t.name} 역할 맞춤 스펙트럼 조율`,
          reason: guide.summary_ko,
          plugin: guide.demoPlugin, patch: guide.demoPatch,
        },
        {
          step: 3, title: `[3/3] ${t.name} 아날로그 배음 · LUFS 매칭 검증`,
          reason: '4× 병렬 새츄레이션으로 밀도를 보강하고 LUFS 동일 음량 A/B 및 True Peak 안전선을 검증합니다.',
          plugin: 'MS Watch SAT Polish', patch: { satMode: t.role === 'drums' ? 'tape' : 'tube', satDrive: 0.18, ceilingDbtp: -1.0 },
        },
      ];
    }
    // -----------------------------------------------------------------------
    applyAndVerify(target, pluginName, rawPatch, domainId) {
      const before = this.extractTelemetry();
      const guarded = this.applyMsGuardrails(rawPatch);
      const ins = this.audio.addInsert(target, pluginName, guarded.patch, domainId);
      const after = this.extractTelemetry();
      this.recordTasteFeedback(true, guarded.patch);

      const report = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        target,
        pluginName,
        insertId: ins.id,
        guardrailNotes: guarded.guardrailNotes,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        before: {
          lufs: before.integrated_lufs,
          tp: before.true_peak_dbtp,
          phase: before.phase_correlation,
          lowPhase: before.low_end_phase_correlation,
          crest: before.crest_factor_db,
          clip: before.clipping_count,
          mud: before.band_energy_7band.mud.dbfs,
          sib: before.band_energy_7band.sibilance.dbfs,
          air: before.band_energy_7band.air.dbfs,
        },
        after: {
          lufs: after.integrated_lufs,
          tp: after.true_peak_dbtp,
          phase: after.phase_correlation,
          lowPhase: after.low_end_phase_correlation,
          crest: after.crest_factor_db,
          clip: after.clipping_count,
          mud: after.band_energy_7band.mud.dbfs,
          sib: after.band_energy_7band.sibilance.dbfs,
          air: after.band_energy_7band.air.dbfs,
        },
        verified: after.clipping_count === 0 && after.true_peak_dbtp <= -0.95,
      };
      this.lastReport = report;
      return report;
    }

    // Local Unlimited Free 17-Domain Chat + Optional BYOK Deep Chat
    async askCopilot(userMessage) {
      const msg = (userMessage || '').trim();
      const { telemetry, findings } = this.diagnose();
      let replyKo = '';
      let suggestedAction = null;

      if (/믹싱해줘|믹스 다|자동 믹스|auto mix/i.test(msg)) {
        const rep = this.runFullAutoMix();
        replyKo = `«AI 믹스를 마쳤습니다 (${rep.elapsedSec}초 · ${rep.appliedCount}단계 적용)»\n실측 결과: LUFS ${rep.before.lufs} → ${rep.after.lufs}, True Peak ${rep.after.tp} dBTP, 저역 위상 ${rep.before.lowPhase} → ${rep.after.lowPhase}, 클리핑 ${rep.after.clip}건. 마음에 들지 않으면 '믹스 전 원복' 버튼으로 한 번에 돌아갈 수 있어요.`;
      } else if (/킥이 물러|킥 펀치|드럼 약해|kick/i.test(msg)) {
        replyKo = `드럼·킥 펀치감(60-200 Hz: ${telemetry.band_energy_7band.bass.dbfs} dBFS, Crest ${telemetry.crest_factor_db} dB)을 살리기 위해 85 Hz +2.0 dB 펀치 부스트와 120 Hz 모노 정리 + 22ms 어택 테이프 펀치를 추천해요.`;
        suggestedAction = { label: '킥·드럼 펀치 적용', target: this.audio.tracks.find((t) => t.role === 'drums')?.id || 'master', plugin: 'MS Kick Punch', patch: { eq: [{ type: 'peaking', freq: 85, q: 1.3, gainDb: 2.0 }, { type: 'peaking', freq: 340, q: 1.5, gainDb: -1.8 }], satMode: 'tape', satDrive: 0.24 } };
      } else if (/붕붕|머드|답답|탁해|mud/i.test(msg)) {
        replyKo = `실측 결과 200-400 Hz 머드 대역이 ${telemetry.band_energy_7band.mud.dbfs} dBFS로 측정됐어요. 290 Hz 완만한 감쇄(-2.8 dB)로 안개 낀 탁함만 걷어내고 LUFS 동일 음량으로 비교해 볼까요?`;
        suggestedAction = { label: '머드 정리 적용 (MS Sculpt EQ)', target: 'master', plugin: 'MS Sculpt EQ', patch: { eq: [{ type: 'peaking', freq: 290, q: 1.3, gainDb: -2.8 }] } };
      } else if (/치찰|날카|따가|귀|피로|sib|harsh/i.test(msg)) {
        replyKo = `3-8 kHz 대역이 ${telemetry.band_energy_7band.sibilance.dbfs} dBFS입니다. MS 귀 피로도 가드레일 기준으로 6.6 kHz 협대역 디에싱(-3.5 dB)을 추천해요.`;
        suggestedAction = { label: '치찰음 완화 적용 (MS De-Esser)', target: 'master', plugin: 'MS Precision De-Esser', patch: { eq: [{ type: 'peaking', freq: 6600, q: 2.4, gainDb: -3.5 }] } };
      } else if (/위상|모노|ai|쉬머|phase|shimmer/i.test(msg)) {
        replyKo = `현재 저역 위상 상관계수 ${telemetry.low_end_phase_correlation}, 고역 쉬머 지수 ${telemetry.hf_shimmer_crest_db} dB입니다. 125 Hz 이하 모노 정렬 + 고역 쉬머 클리닝으로 즉시 복원할 수 있어요.`;
        suggestedAction = { label: 'AI 음원 종합 구원 적용', target: 'master', plugin: 'MS AI Deep Cleaner', patch: { monoBelowHz: 125, invertLowR: telemetry.low_end_phase_correlation < 0, eq: [{ type: 'peaking', freq: 6800, q: 2.2, gainDb: -3.2 }, { type: 'peaking', freq: 12400, q: 2.0, gainDb: -2.6 }], ceilingDbtp: -1.0 } };
      } else if (/보컬|목소리|vocal/i.test(msg)) {
        replyKo = `보컬 존재감(0.8-3 kHz: ${telemetry.band_energy_7band.presence.dbfs} dBFS)을 살리면서 반주 충돌을 피하려면 2.8 kHz +1.6 dB와 11.5 kHz 에어 +1.4 dB 조합이 안전해요.`;
        suggestedAction = { label: '보컬 앞으로 적용', target: this.audio.selectedTrackId, plugin: 'MS Vocal Presence', patch: { eq: [{ type: 'peaking', freq: 2800, q: 1.4, gainDb: 1.6 }, { type: 'highshelf', freq: 11500, q: 0.7, gainDb: 1.4 }] } };
      } else if (findings.length > 0) {
        const top = findings[0];
        replyKo = `[17대 도메인 실측 진단] 현재 최우선 과제는 '${top.symptomKo}'입니다. ${top.rationaleKo} (현재 LUFS ${telemetry.integrated_lufs}, TP ${telemetry.true_peak_dbtp} dBTP, 저역 위상 ${telemetry.low_end_phase_correlation})`;
        suggestedAction = { label: top.pluginName + ' 바로 맞추기', target: 'master', plugin: top.pluginName, patch: top.patch };
      } else {
        replyKo = `현재 믹스 밸런스가 매우 안정적이에요! (LUFS ${telemetry.integrated_lufs}, True Peak ${telemetry.true_peak_dbtp} dBTP, 위상 ${telemetry.phase_correlation}, 클리핑 0건). 원하시는 장르 스타일이나 세부 톤 방향을 말씀해 주세요.`;
      }

      // Optional BYOK external LLM enhancement if user provided their own API key
      if (this.byok.apiKey && this.byok.endpoint) {
        try {
          const resp = await fetch(this.byok.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.byok.apiKey },
            body: JSON.stringify({
              model: this.byok.model || 'gpt-4o-mini',
              messages: [
                { role: 'system', content: 'You are MASTER STUDIO AI Audio Engineer. Respond concisely in Korean (~해요 style) grounded strictly in the provided ITU-R BS.1770 telemetry JSON.' },
                { role: 'user', content: `Telemetry: ${JSON.stringify({ lufs: telemetry.integrated_lufs, tp: telemetry.true_peak_dbtp, phase: telemetry.phase_correlation, lowPhase: telemetry.low_end_phase_correlation, bands: telemetry.band_energy_7band })}\nQuestion: ${msg}` },
              ],
            }),
          });
          if (resp.ok) {
            const j = await resp.json();
            const txt = j?.choices?.[0]?.message?.content;
            if (txt) replyKo = '[BYOK] ' + txt;
          }
        } catch (_) {}
      }

      const entry = { user: msg, reply: replyKo, suggestedAction, ts: new Date().toLocaleTimeString('ko-KR', { hour12: false }) };
      this.chatLog.push(entry);
      return entry;
    }
  }

  root.MS_AI = {
    MSInferenceEngine,
    PLATFORM_TARGETS,
    INSTRUMENT_GUIDES,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
