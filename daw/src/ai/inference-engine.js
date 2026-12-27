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
      this.lastHealth = null;
      this.lastDiagnostics = [];
      this.lastSafetyAudit = null;
      this.lastSafetyParamSig = '';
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
    // STAGE 1: EAR — Extract Fast Representative Master + ALL-Track Telemetry
    // (PHASE 03-A: zero 6-track truncation; each track analyzed on its own active
    // window + full-song envelope peak; separated cleanly from full-song safety audit)
    // -----------------------------------------------------------------------
    extractTelemetry() {
      const CORE = root.MS_METRICS_CORE;
      const mix = typeof this.audio.renderRepresentativeBuffers === 'function'
        ? this.audio.renderRepresentativeBuffers({ bypassAi: false })
        : this.audio.renderMixBuffers({ maxSec: 3.0, bypassAi: false });
      const m = CORE.analyzeStereoBuffer(mix.L, mix.R, mix.sr);
      m.analysis_mode = 'representative_fast';
      m.analysis_scope = mix.scope || '대표 구간 실측';
      m.envelope_peak_lin = mix.envelopePeakLin !== undefined ? mix.envelopePeakLin : 0;
      m.envelope_peak_sec = mix.envelopePeakSec !== undefined ? mix.envelopePeakSec : 0;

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

      // ALL active tracks analyzed (respecting Solo & MixBus mute — zero 6-track cap!)
      const anySolo = this.audio.tracks.some((t) => t.solo);
      const activeTracks = this.audio.tracks.filter((t) => {
        if (this.audio.mixBus && this.audio.mixBus.mute && t.bus === 'MixBus 1') return false;
        return !t.mute && (!anySolo || t.solo);
      });
      const trackStats = mix.trackStats || null;
      const trackWinSec = activeTracks.length > 24 ? 0.5 : (activeTracks.length > 10 ? 0.9 : 1.5);
      const trackSpecs = [];
      for (const t of activeTracks) {
        const st = trackStats && trackStats.get(t.id);
        const startSec = st ? st.activeWindowSec : (mix.bestStartSec || 0);
        const tb = this.audio.renderMixBuffers({ startSec, maxSec: trackWinSec, onlyTrackId: t.id, bypassAi: false });
        const tm = CORE.analyzeStereoBuffer(tb.L, tb.R, tb.sr);
        trackSpecs.push({
          id: t.id,
          name: t.name,
          role: t.role,
          pan: t.pan,
          depth: t.depth,
          color: t.color,
          activeWindowSec: startSec,
          fullPeakLin: st ? st.fullPeakLin : Number(Math.pow(10, tm.sample_peak_dbfs / 20).toFixed(6)),
          fullPeakDbfs: st ? st.fullPeakDbfs : tm.sample_peak_dbfs,
          fullPeakSec: st ? st.fullPeakSec : startSec,
          fullRmsDbfs: st ? st.fullRmsDbfs : tm.integrated_lufs,
          clipSamples: st ? st.clipSamples : tm.clipping_count,
          activeDurationSec: st ? st.activeDurationSec : tb.L.length / tb.sr,
          isSilent: st ? st.isSilent : tm.sample_peak_dbfs < -90,
          metrics: tm,
        });
      }

      m.total_track_count = this.audio.tracks.length;
      m.active_track_count = activeTracks.length;
      m.analyzed_track_count = trackSpecs.length;
      m.safety_audit_fresh = !!(this.lastSafetyAudit && this.lastSafetyParamSig === this.audio.serializeParams());

      const maskingConflicts = [];
      const stageClashes = [];
      const bandKeys = ['sub', 'bass', 'mud', 'box', 'presence', 'sibilance', 'air'];
      for (let i = 0; i < trackSpecs.length; i++) {
        for (let j = i + 1; j < trackSpecs.length; j++) {
          const a = trackSpecs[i], c = trackSpecs[j];
          let worstBand = null, worstJoint = -999;
          for (const bk of bandKeys) {
            const eA = a.metrics.band_energy_7band[bk].dbfs;
            const eC = c.metrics.band_energy_7band[bk].dbfs;
            // Both tracks carry strong energy in the same frequency band;
            // weight masker dominance (0.65*min + 0.35*max) per Zwicker psychoacoustic masking
            const minE = Math.min(eA, eC);
            const maxE = Math.max(eA, eC);
            if (minE > -34) {
              const effJoint = 0.65 * minE + 0.35 * maxE;
              if (effJoint > worstJoint) {
                worstJoint = effJoint;
                worstBand = bk;
              }
            }
          }
          const worstScore = worstBand ? Math.min(1, (worstJoint + 34) / 22) : 0;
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
    // STAGE 2: BRAIN — PHASE 03-B Real Mixing Engineer Diagnosis & Guardrails
    // Preserves original timbre, natural harmonics, transient punch & dynamics.
    // Prevents unnecessary auto-corrections on healthy, well-balanced mixes.
    // -----------------------------------------------------------------------
    applyMsGuardrails(patch) {
      const p = JSON.parse(JSON.stringify(patch || {}));
      const notes = [];
      const guard = this.knowledge.ms_signature?.ear_fatigue_guardrails || { harsh_band_hz: [4000, 8000], max_boost_in_harsh_band_db: 1.0, air_open_start_hz: 10500 };
      const maxHarshBoost = Math.min(1.0, guard.max_boost_in_harsh_band_db || 1.0);
      const isAiPreBaked = !!(this.lastTelemetry && this.lastTelemetry.ai_prebaked_detected);

      if (Array.isArray(p.eq)) {
        const extraAir = [];
        for (const b of p.eq) {
          // Ear fatigue guardrail: block harsh 4-8 kHz over-boost, redirect to smooth 11.5 kHz air
          if (b.freq >= guard.harsh_band_hz[0] && b.freq <= guard.harsh_band_hz[1] && b.gainDb > maxHarshBoost) {
            const overflow = b.gainDb - maxHarshBoost;
            b.gainDb = maxHarshBoost;
            extraAir.push({ type: 'highshelf', freq: 11500, q: 0.7, gainDb: Number(Math.min(1.6, overflow).toFixed(2)) });
            notes.push('MS 귀 피로도 가드레일: 4-8kHz 과부스트 차단 → 11.5kHz 에어 개방으로 전환');
          }
          // Original timbre preservation max single boost/cut
          if (b.gainDb > 2.8) { b.gainDb = 2.8; notes.push('MS 원음 보존: 단일 부스트 +2.8 dB 상한 적용'); }
          if (b.gainDb < -4.5 && b.type !== 'notch') { b.gainDb = -4.5; notes.push('MS 원음 보존: 단일 감쇄 -4.5 dB 하한 적용'); }
          // Apply subtle user taste personalization
          if (b.freq >= 9000 && b.gainDb > 0) {
            b.gainDb = Number(Math.max(0.4, Math.min(2.2, b.gainDb * (1 + this.taste.brightness_bias * 0.2))).toFixed(2));
          }
        }
        p.eq.push(...extraAir);
      }
      // Protect natural harmonics from over-saturation (especially on dense / pre-baked sources)
      if (p.satDrive !== undefined && p.satDrive > 0.18) {
        p.satDrive = isAiPreBaked ? 0.08 : 0.18;
        notes.push('MS 배음 보존: 과도한 새츄레이션 상한 제한');
      }
      if (p.drive !== undefined && p.drive > 0.18) {
        p.drive = isAiPreBaked ? 0.08 : 0.18;
        notes.push('MS 배음 보존: 과도한 드라이브 상한 제한');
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

    // PHASE 03-B: Objective Mix Health Assessment — distinguishes clean, well-balanced mixes
    // (where original timbre & dynamics should be kept untouched) from genuine engineering problems.
    assessMixHealth(m, safetyAudit) {
      const tele = m || this.lastTelemetry || this.extractTelemetry();
      const sa = safetyAudit || (this.isSafetyAuditFresh() ? this.lastSafetyAudit : null);
      const reasons = [];
      let criticalCount = 0;
      let issueCount = 0;

      const anyTrackClip = (tele.track_specs || []).some((ts) => !ts.isSilent && (ts.clipSamples > 0 || ts.fullPeakDbfs > -0.25));
      if (tele.clipping_count > 0 || tele.true_peak_dbtp > -0.95 || (sa && sa.verdict === 'OVERLOAD') || anyTrackClip) {
        criticalCount++;
        reasons.push('출력 피크/클리핑 헤드룸 문제 감지');
      }
      const anyTrackLowPhaseBad = (tele.track_specs || []).some((ts) =>
        !ts.isSilent &&
        ((ts.metrics.low_end_rms_dbfs !== undefined ? ts.metrics.low_end_rms_dbfs > -36 : ts.fullPeakDbfs > -30)) &&
        ts.metrics.low_end_phase_correlation < 0.35
      );
      if (tele.low_end_phase_correlation < 0.55 || tele.phase_correlation < 0.2 || (sa && sa.worst_low_phase < 0.0) || anyTrackLowPhaseBad) {
        criticalCount++;
        reasons.push('저역/전체 위상 상쇄 위험 감지');
      }
      const hfLevelDbfs = Math.max(tele.band_energy_7band.sibilance.dbfs, tele.band_energy_7band.air.dbfs);
      if (tele.dc_offset > 0.005) { issueCount++; reasons.push('DC 오프셋 편향'); }
      if (tele.hum_max_prom_db > 9.0) { issueCount++; reasons.push('50/60 Hz 전원 험'); }
      if (tele.hf_shimmer_crest_db > 14.0 && hfLevelDbfs > -26.0) { issueCount++; reasons.push('고역 금속성 쉬머 아티팩트'); }
      if (tele.band_diff_mud_vs_presence > 7.5) { issueCount++; reasons.push('200-400 Hz 머드 과잉'); }
      if (tele.band_diff_box_vs_presence > 6.5) { issueCount++; reasons.push('400-800 Hz 박스 공명 과잉'); }
      if (tele.band_diff_sibilance_vs_presence > 4.2) { issueCount++; reasons.push('3-8 kHz 치찰음/자극 과다'); }
      if (tele.band_diff_sub_vs_bass > 4.5) { issueCount++; reasons.push('20-60 Hz 초저역 럼블 과다'); }
      if (tele.band_diff_bass_vs_presence > 11.5) { issueCount++; reasons.push('60-200 Hz 저역 과밀'); }
      if (tele.band_diff_air_vs_presence < -14.0) { issueCount++; reasons.push('초고역 에어 대역 부족'); }
      if (tele.crest_factor_db < 6.0 || tele.plr_db < 6.0) { issueCount++; reasons.push('과압축/펀치 손실 위험'); }
      if (tele.integrated_lufs < -26.0 && tele.integrated_lufs > -68.0) { issueCount++; reasons.push('평균 레벨 지나치게 낮음'); }

      // Non-bass track sub-rumble check
      const nonBassRumble = (tele.track_specs || []).some((ts) => {
        if (ts.isSilent || ts.role === 'bass' || ts.role === 'drums') return false;
        const t = this.audio.getTrack(ts.id);
        const sub = ts.metrics.band_energy_7band.sub.dbfs;
        const bass = ts.metrics.band_energy_7band.bass.dbfs;
        return sub > -28 && sub > bass - 6 && (!t || (t.hpfHz || 0) < 75);
      });
      if (nonBassRumble) { issueCount++; reasons.push('비저역 트랙 초저역 럼블 감지'); }

      // Vocal-specific sibilance check
      const vocalSib = (tele.track_specs || []).some((ts) => {
        if (ts.isSilent || ts.role !== 'vocal') return false;
        const b = ts.metrics.band_energy_7band;
        return b.sibilance.dbfs > -26 && (b.sibilance.dbfs - b.presence.dbfs) > 4.0;
      });
      if (vocalSib) { issueCount++; reasons.push('보컬 트랙 치찰음 돌출'); }

      // Severe inter-track frequency masking check
      const severeMask = (tele.masking_conflicts || []).some((c) => {
        if (c.severity < 0.48) return false;
        const a = (tele.track_specs || []).find((x) => x.id === c.trackAId);
        const b = (tele.track_specs || []).find((x) => x.id === c.trackBId);
        if (!a || !b || a.isSilent || b.isSilent) return false;
        if ((a.role === 'drums' && b.role === 'bass') || (a.role === 'bass' && b.role === 'drums')) {
          return c.severity >= 0.72 && (c.band === 'bass' || c.band === 'sub');
        }
        const eA = a.metrics.band_energy_7band[c.band]?.dbfs ?? -120;
        const eB = b.metrics.band_energy_7band[c.band]?.dbfs ?? -120;
        return Math.min(eA, eB) > -28;
      });
      if (severeMask) { issueCount++; reasons.push('트랙 간 심각한 주파수 마스킹 충돌'); }

      const score = Math.max(15, Math.min(100, Math.round(100 - criticalCount * 28 - issueCount * 11)));
      const keepOriginalRecommended = criticalCount === 0 && issueCount === 0;
      const punch = tele.transient_punch_db !== undefined ? tele.transient_punch_db : 0;
      const keepOriginalReasonKo = keepOriginalRecommended
        ? `현재 믹스는 원곡 음색·자연 배음·타격감(Punch ${punch} dB)·위상(${tele.low_end_phase_correlation >= 0 ? '+' : ''}${tele.low_end_phase_correlation})·출력 헤드룸이 모두 안정적이에요. 불필요한 자동 보정 없이 원음을 유지하는 것을 권장해요.`
        : `${criticalCount > 0 ? `긴급 ${criticalCount}건` : ''}${criticalCount > 0 && issueCount > 0 ? ' · ' : ''}${issueCount > 0 ? `조율 권장 ${issueCount}건` : ''} (${reasons.slice(0, 3).join(', ')})`;

      return {
        keepOriginalRecommended,
        healthScore: score,
        criticalCount,
        issueCount,
        reasonsKo: reasons,
        keepOriginalReasonKo,
      };
    }

    // PHASE 03-B: Source-First Per-Track Mixing Engineer Diagnosis
    // Fixes issues on the exact offending track rather than smearing the whole Master Bus.
    buildSourceFindings(m, activeDiagRules, safetyAudit) {
      const findings = [];
      const covered = { overload: false, masking: false, phase: false, sibilance: false };
      const specs = m.track_specs || [];
      if (!specs.length) return { findings, covered };

      const ROLE_PRIORITY = { vocal: 5, drums: 4, bass: 4, lead: 3, guitar: 2, keys: 2, synth: 1, pad: 1, other: 1 };
      const BAND_FREQ = { sub: 48, bass: 115, mud: 290, box: 560, presence: 2200, sibilance: 5600, air: 11500 };
      const BAND_LABEL = { sub: '20-60Hz', bass: '60-200Hz', mud: '200-400Hz', box: '400-800Hz', presence: '0.8-3kHz', sibilance: '3-8kHz', air: '8-20kHz' };

      // 1. Source Overload Attribution (from Full-Song Safety Audit OR per-track full-song peak scan)
      let hotTrack = null;
      let hotPeakDbfs = -99;
      let hotSec = 0;
      if (safetyAudit && safetyAudit.verdict === 'OVERLOAD' && safetyAudit.overloadEvents && safetyAudit.overloadEvents.length) {
        const topEv = safetyAudit.overloadEvents[0];
        if (topEv.contributors && topEv.contributors.length) {
          const c0 = topEv.contributors[0];
          hotTrack = specs.find((s) => s.id === c0.id) || null;
          hotPeakDbfs = topEv.samplePeakDbfs;
          hotSec = topEv.peakSec;
        }
      }
      if (!hotTrack) {
        for (const ts of specs) {
          if (!ts.isSilent && (ts.clipSamples > 0 || ts.fullPeakDbfs > -0.25) && ts.fullPeakDbfs > hotPeakDbfs) {
            hotTrack = ts;
            hotPeakDbfs = ts.fullPeakDbfs;
            hotSec = ts.fullPeakSec;
          }
        }
      }
      if (hotTrack) {
        const ruleId = `SRC_OVERLOAD_TRIM_${hotTrack.id}`;
        if (!this.dismissedRules.has(ruleId) && !activeDiagRules.has(ruleId)) {
          const overshoot = Math.max(0.8, hotPeakDbfs + 1.5);
          const trimDb = Number((-Math.min(4.5, Math.max(2.0, overshoot))).toFixed(1));
          findings.push({
            ruleId,
            domainId: '01_gain_staging',
            domainTitleKo: '원인 트랙 게인 스테이징',
            standardRef: 'AES17 / EBU R68 Source Headroom',
            severity: 'critical',
            category: 'overload',
            targetTrackId: hotTrack.id,
            targetLabel: hotTrack.name,
            metric: 'fullPeakDbfs',
            measuredValue: hotPeakDbfs,
            symptomKo: `[${hotTrack.name}] ${hotSec.toFixed(2)}s 구간 출력 과부하 (${hotPeakDbfs >= 0 ? '+' : ''}${hotPeakDbfs.toFixed(1)} dBFS)`,
            causeKo: '특정 트랙의 순간 피크가 버스 헤드룸을 초과해 마스터 리미터 왜곡·클리핑을 유발하고 있습니다.',
            rationaleKo: `마스터 리미터로 전체 타격감을 누르지 않고 원인 트랙(${hotTrack.name}) 입력 게인만 ${trimDb} dB 정리해 안전 헤드룸을 확보해요.`,
            preserveNoteKo: '마스터 다이내믹과 타격감을 유지한 채 원인 트랙만 정밀 감쇄해요.',
            pluginName: `MS Source Trim (${hotTrack.name})`,
            patch: { gainDb: trimDb },
            guardrailNotes: [],
          });
          covered.overload = true;
        }
      }

      // 2. Role-Aware Surgical Masking Carve (NEVER carve Lead Vocal or Kick when colliding with backing!)
      const maskCandidates = (m.masking_conflicts || [])
        .filter((c) => c.severity >= 0.48)
        .sort((a, b) => b.severity - a.severity);
      let maskAdded = 0;
      for (const c of maskCandidates) {
        if (maskAdded >= 2) break;
        const a = specs.find((s) => s.id === c.trackAId);
        const b = specs.find((s) => s.id === c.trackBId);
        if (!a || !b || a.isSilent || b.isSilent) continue;
        const eA = a.metrics.band_energy_7band[c.band]?.dbfs ?? -120;
        const eB = b.metrics.band_energy_7band[c.band]?.dbfs ?? -120;
        if (Math.min(eA, eB) <= -28) continue;
        // Skip natural drums+bass blend unless extreme bass overlap
        if ((a.role === 'drums' && b.role === 'bass') || (a.role === 'bass' && b.role === 'drums')) {
          if (c.severity < 0.72 || (c.band !== 'bass' && c.band !== 'sub')) continue;
        }
        const prioA = ROLE_PRIORITY[a.role] || 1;
        const prioB = ROLE_PRIORITY[b.role] || 1;
        // Pick the lower-priority (supporting) track to carve; if tied, pick the one slightly louder in that band
        let victim = prioA < prioB ? a : (prioB < prioA ? b : (eA >= eB ? a : b));
        let hero = victim === a ? b : a;
        // Double protection: if victim is vocal and hero is not vocal, swap so we never hollow out Lead Vocal
        if (victim.role === 'vocal' && hero.role !== 'vocal') {
          const tmp = victim; victim = hero; hero = tmp;
        }
        const ruleId = `SRC_MASK_${victim.id}_${c.band}`;
        if (this.dismissedRules.has(ruleId) || activeDiagRules.has(ruleId)) continue;

        const freq = BAND_FREQ[c.band] || 290;
        const cutDb = Number((-Math.min(2.6, Math.max(1.8, 1.5 + c.severity * 1.1))).toFixed(1));
        const guarded = this.applyMsGuardrails({
          eq: [{ type: 'peaking', freq, q: 1.6, gainDb: cutDb }],
        });
        findings.push({
          ruleId,
          domainId: '03_eq_masking',
          domainTitleKo: '트랙 간 마스킹 정리',
          standardRef: 'Zwicker Critical Band Surgical Carving',
          severity: c.severity >= 0.65 ? 'high' : 'medium',
          category: 'masking',
          protectedRole: hero.role,
          targetTrackId: victim.id,
          targetLabel: victim.name,
          metric: 'masking_severity',
          measuredValue: c.severity,
          symptomKo: `[${victim.name}] ↔ ${hero.name} ${BAND_LABEL[c.band] || c.band} 대역 마스킹 충돌`,
          causeKo: `${victim.name}의 ${BAND_LABEL[c.band] || c.band} 에너지가 ${hero.name}의 핵심 대역과 겹쳐 선명도를 가리고 있습니다.`,
          rationaleKo: `${hero.name} 원음은 건드리지 않고 ${victim.name}의 ${freq} Hz만 ${cutDb} dB(Q 1.6) 좁게 비워 주연 악기 자리를 열어요.`,
          preserveNoteKo: `${hero.name} 원음과 전체 마스터 톤을 그대로 지키며 충돌 트랙만 최소 정리해요.`,
          pluginName: `MS Mask Carve (${victim.name})`,
          patch: guarded.patch,
          guardrailNotes: guarded.guardrailNotes,
        });
        covered.masking = true;
        maskAdded++;
      }

      // 3. Per-Track Low-End Phase Rescue (only on the offending track! Uses stereo low_end_rms_dbfs
      // so even completely inverted anti-phase bass that cancels in mono L+R is caught 100%!)
      for (const ts of specs) {
        if (ts.isSilent) continue;
        const lowActive = ts.metrics.low_end_rms_dbfs !== undefined
          ? ts.metrics.low_end_rms_dbfs > -36
          : (ts.fullPeakDbfs > -30);
        if (lowActive && ts.metrics.low_end_phase_correlation < 0.35) {
          const ruleId = `SRC_LOW_PHASE_${ts.id}`;
          if (this.dismissedRules.has(ruleId) || activeDiagRules.has(ruleId)) continue;
          const invertLowR = ts.metrics.low_end_phase_correlation < -0.15;
          findings.push({
            ruleId,
            domainId: '06_phase_mono_compat',
            domainTitleKo: '트랙 저역 위상 정렬',
            standardRef: 'AES TD1008 Low-End Mono Compatibility',
            severity: 'critical',
            category: 'phase',
            targetTrackId: ts.id,
            targetLabel: ts.name,
            metric: 'low_end_phase_correlation',
            measuredValue: ts.metrics.low_end_phase_correlation,
            symptomKo: `[${ts.name}] 저역(<120Hz) 위상 상쇄 (${ts.metrics.low_end_phase_correlation.toFixed(2)})`,
            causeKo: `${ts.name} 트랙의 좌우 저역 위상이 어긋나 모노 재생 시 저역 펀치가 사라집니다.`,
            rationaleKo: `다른 트랙의 스테레오 공간감은 유지하고 ${ts.name}의 120 Hz 이하만 중앙 정렬해 단단한 저역을 복원해요.`,
            preserveNoteKo: '전곡 스테레오 폭은 보존하고 위상 문제 트랙의 저역만 교정해요.',
            pluginName: `MS Low Phase (${ts.name})`,
            patch: { monoBelowHz: 120, invertLowR },
            guardrailNotes: [],
          });
          covered.phase = true;
        }
      }

      // 4. Non-Bass/Non-Drum Track Sub-Rumble HPF Cleanup
      for (const ts of specs) {
        if (ts.isSilent || ts.role === 'bass' || ts.role === 'drums') continue;
        const trk = this.audio.getTrack(ts.id);
        const curHpf = trk ? (trk.hpfHz || 0) : 0;
        const sub = ts.metrics.band_energy_7band.sub.dbfs;
        const bass = ts.metrics.band_energy_7band.bass.dbfs;
        if (curHpf < 75 && sub > -28 && sub > bass - 6) {
          const ruleId = `SRC_SUB_HPF_${ts.id}`;
          if (this.dismissedRules.has(ruleId) || activeDiagRules.has(ruleId)) continue;
          findings.push({
            ruleId,
            domainId: '03_eq_masking',
            domainTitleKo: '비저역 트랙 럼블 정리',
            standardRef: 'Surgical High-Pass Filtering',
            severity: 'medium',
            category: 'cleanup',
            targetTrackId: ts.id,
            targetLabel: ts.name,
            metric: 'sub_dbfs',
            measuredValue: sub,
            symptomKo: `[${ts.name}] 불필요한 초저역 럼블 (${sub.toFixed(1)} dBFS)`,
            causeKo: '비저역 악기에 혼입된 60 Hz 이하 저역이 킥·베이스 헤드룸을 잠식하고 있습니다.',
            rationaleKo: `킥·베이스는 건드리지 않고 ${ts.name}에만 85 Hz HPF를 적용해 저역 투명도를 높여요.`,
            preserveNoteKo: '악기의 배음·중고역 음색은 그대로 두고 불필요한 초저역만 덜어내요.',
            pluginName: `MS Clean HPF (${ts.name})`,
            patch: { hpfHz: 85 },
            guardrailNotes: [],
          });
        }
      }

      // 5. Vocal-Only Surgical Sibilance De-Essing (protects cymbals/overheads/master air)
      for (const ts of specs) {
        if (ts.isSilent || ts.role !== 'vocal') continue;
        const b = ts.metrics.band_energy_7band;
        const sibDiff = Number((b.sibilance.dbfs - b.presence.dbfs).toFixed(2));
        if (b.sibilance.dbfs > -26 && sibDiff > 4.0) {
          const ruleId = `SRC_VOX_SIB_${ts.id}`;
          if (this.dismissedRules.has(ruleId) || activeDiagRules.has(ruleId)) continue;
          const cutDb = Number((-Math.min(3.2, Math.max(2.2, (sibDiff - 2.5) * 0.65))).toFixed(1));
          const guarded = this.applyMsGuardrails({
            eq: [{ type: 'peaking', freq: 6600, q: 2.5, gainDb: cutDb }],
          });
          findings.push({
            ruleId,
            domainId: '10_vocal_deesser',
            domainTitleKo: '보컬 치찰음 정밀 완화',
            standardRef: 'ANSI S3.5 / Narrow-Band Vocal De-Essing',
            severity: 'high',
            category: 'balance',
            targetTrackId: ts.id,
            targetLabel: ts.name,
            metric: 'vocal_sibilance_diff',
            measuredValue: sibDiff,
            symptomKo: `[${ts.name}] 치찰음(3-8kHz) 돌출 (+${sibDiff.toFixed(1)} dB)`,
            causeKo: '보컬의 6-7 kHz 자음 에너지가 돌출되어 귀 피로를 유발할 수 있습니다.',
            rationaleKo: `마스터 고역이나 심벌을 깎지 않고 ${ts.name}의 6.6 kHz만 Q 2.5로 ${cutDb} dB 좁게 다듬어요.`,
            preserveNoteKo: '심벌·전체 에어감은 그대로 유지하고 보컬 치찰음만 좁게 완화해요.',
            pluginName: `MS Vocal De-Esser (${ts.name})`,
            patch: guarded.patch,
            guardrailNotes: guarded.guardrailNotes,
          });
          covered.sibilance = true;
        }
      }

      return { findings, covered };
    }

    diagnose() {
      const m = this.extractTelemetry();
      const freshSafety = this.isSafetyAuditFresh() ? this.lastSafetyAudit : null;
      const health = this.assessMixHealth(m, freshSafety);
      this.lastHealth = health;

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

      // Clean, balanced, dynamic mix -> keep original untouched (zero unnecessary auto-correction!)
      if (health.keepOriginalRecommended) {
        this.lastDiagnostics = [];
        return { telemetry: m, health, findings: [] };
      }

      // 1. Source-first per-track engineer findings
      const src = this.buildSourceFindings(m, activeDiagRules, freshSafety);
      const findings = src.findings.slice();

      // 2. Restrained Master-Level rules (suppress cosmetic nagging & avoid duplicating source fixes)
      const COSMETIC_RULES = new Set([
        'SAT_01_STERILE_DIGITAL', // Never nag to saturate clean dynamic acoustic/natural mixes
        'BUS_01_GLUE_READY',      // Never treat healthy -16 LUFS dynamic mixes as a defect
        'AUT_01_FLAT_LRA',        // Avoid unsolicited section automation nagging
        'PAN_01_NARROW_STAGE',    // Avoid unsolicited stereo widening on intimate/mono-intended mixes
        'REV_01_AUX_CLEAN',       // Redundant with SB_01_MUD_EXCESS
      ]);
      let masterPhaseAdded = src.covered.phase;
      let masterSibAdded = src.covered.sibilance;

      for (const dom of this.knowledge.base_domains) {
        for (const r of dom.rules) {
          if (this.dismissedRules.has(r.id) || activeDiagRules.has(r.id)) continue;
          if (COSMETIC_RULES.has(r.id)) continue;
          // Preserve natural dynamic acoustic mixes (only flag extreme spike > 18 dB crest)
          if (r.id === 'CMP_01_EXCESS_CREST' && m.crest_factor_db <= 18.0) continue;
          // Streaming-safe limiter output (<= -1.00 dBTP, 0 clips) should not falsely loop GS_01_HOT_BUS
          if (r.id === 'GS_01_HOT_BUS' && ((m.true_peak_dbtp <= -1.0 && m.clipping_count === 0) || src.covered.overload)) continue;
          if (r.id === 'GS_02_CLIPPING_DETECTED' && src.covered.overload) continue;
          if (r.id === 'EQ_02_MASKING_PAIR' && src.covered.masking) continue;
          // Only flag metallic AI shimmer when 6-15kHz actually has audible energy (> -26 dBFS)
          if (r.id === 'AI_01_SHIMMER_DETECTED' && Math.max(m.band_energy_7band.sibilance.dbfs, m.band_energy_7band.air.dbfs) <= -26.0) continue;
          if ((r.id === 'PH_01_LOW_PHASE_COLLAPSE' || r.id === 'AI_02_PHASE_RESCUE') && masterPhaseAdded) continue;
          if ((r.id === 'VOX_01_SIBILANCE_HIGH' || r.id === 'DEQ_01_HARSH_PEAK') && masterSibAdded) continue;

          if (this.evaluateCondition(m[r.metric], r.condition)) {
            const rawParams = Object.assign({}, r.prescription.params);
            if (rawParams.monoBelowHz && m.low_end_phase_correlation < 0) {
              rawParams.invertLowR = true;
            }
            const guarded = this.applyMsGuardrails(rawParams);
            const cat = /GS_|MST_/.test(r.id) ? 'overload'
              : (/PH_|AI_02/.test(r.id) ? 'phase'
              : (/RST_|EQ_01|AI_01/.test(r.id) ? 'cleanup'
              : (/EQ_02/.test(r.id) ? 'masking' : 'balance')));
            findings.push({
              ruleId: r.id,
              domainId: dom.domain_id,
              domainTitleKo: dom.title_ko,
              standardRef: dom.standard_ref,
              severity: r.severity,
              category: cat,
              targetTrackId: 'master',
              targetLabel: 'MASTER',
              metric: r.metric,
              measuredValue: m[r.metric],
              symptomKo: r.symptom_ko,
              causeKo: r.cause_ko,
              rationaleKo: r.rationale_ko,
              preserveNoteKo: '원곡 음색·타격감 손실을 막기 위해 MS 최소 개입 상한과 동음량 검증을 적용해요.',
              pluginName: r.prescription.plugin,
              patch: guarded.patch,
              guardrailNotes: guarded.guardrailNotes,
            });
            if (r.id === 'PH_01_LOW_PHASE_COLLAPSE' || r.id === 'AI_02_PHASE_RESCUE') masterPhaseAdded = true;
            if (r.id === 'VOX_01_SIBILANCE_HIGH' || r.id === 'DEQ_01_HARSH_PEAK') masterSibAdded = true;
          }
        }
      }
      const order = { critical: 0, high: 1, medium: 2, low: 3 };
      findings.sort((a, b) => {
        const sevDiff = (order[a.severity] ?? 9) - (order[b.severity] ?? 9);
        if (sevDiff !== 0) return sevDiff;
        // Source-track surgical fixes rank ahead of global Master Bus fixes at equal severity
        const aSrc = a.targetTrackId && a.targetTrackId !== 'master' ? 0 : 1;
        const bSrc = b.targetTrackId && b.targetTrackId !== 'master' ? 0 : 1;
        return aSrc - bSrc;
      });
      this.lastDiagnostics = findings;
      return { telemetry: m, health, findings };
    }

    // PHASE 03-A: Dedicated Full-Song Output Safety Inspection (separated from fast AI advice!)
    // Measures 100% of the actual printMix() output with ZERO parameter mutations.
    async runFullSongSafetyAudit(opts) {
      if (typeof this.audio.inspectFullSongOutput !== 'function') {
        throw new Error('Full-song safety inspector unavailable');
      }
      const sig = this.audio.serializeParams();
      const audit = await this.audio.inspectFullSongOutput(opts);
      audit.paramSig = sig;
      this.lastSafetyAudit = audit;
      this.lastSafetyParamSig = sig;
      return audit;
    }

    isSafetyAuditFresh() {
      return !!(this.lastSafetyAudit && this.lastSafetyParamSig === this.audio.serializeParams());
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
          status: (m.hf_shimmer_crest_db > 13.5 && Math.max(m.band_energy_7band.sibilance.dbfs, m.band_energy_7band.air.dbfs) > -26.0) ? 'warn' : 'ok',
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

    // «✦ 믹스 다 해줘» — Conservative Source-First AI Mix with Original Preservation Gate
    runFullAutoMix() {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.audio.saveSnapshot('AI 믹스 직전 원본 (자동 백업)');
      const preSnapId = this.audio.snapshots[0].id;
      const { telemetry: before, health, findings } = this.diagnose();
      const isAiPreBaked = !!before.ai_prebaked_detected;
      let applied = 0;

      // Original Preservation Gate: do NOT blindly apply EQ/limiting to already balanced mixes!
      if (health && health.keepOriginalRecommended) {
        const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) / 1000).toFixed(2);
        const CORE = root.MS_METRICS_CORE;
        const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
          ? CORE.compareBeforeAfterMatched(before, before, { ceilingDbtp: this.audio.master.ceilingDbtp })
          : null;
        const report = {
          timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
          target: 'full_mix',
          targetLabel: 'ALL',
          pluginName: `원음 보존 유지 (${elapsedSec}초 · 불필요한 보정 0건)`,
          preSnapId,
          elapsedSec,
          appliedCount: 0,
          preservedOriginal: true,
          aiPreBakedProtected: isAiPreBaked,
          lufsMatchedAbTrimDb: 0,
          matchedComparison,
          before: this._buildCompactMetricView(before),
          after: this._buildCompactMetricView(before),
          verified: true,
        };
        this.lastReport = report;
        return report;
      }

      // Apply only genuinely diagnosed source-first / critical fixes (with regression guard)
      for (const f of findings.slice(0, 6)) {
        const rep = this.applyAndVerify(f.targetTrackId || 'master', f.pluginName, f.patch, 'diag_' + f.ruleId, { saveSnapshot: false });
        if (!rep.rolledBack) applied++;
      }

      const after = this.extractTelemetry();
      const CORE = root.MS_METRICS_CORE;
      const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
        ? CORE.compareBeforeAfterMatched(before, after, { ceilingDbtp: this.audio.master.ceilingDbtp })
        : null;
      const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) / 1000).toFixed(2);
      const report = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        target: 'full_mix',
        targetLabel: 'ALL',
        pluginName: `AI 정밀 믹스 (${applied}단계 · ${elapsedSec}초${isAiPreBaked ? ' · AI소스 감쇄 보호' : ''})`,
        preSnapId,
        elapsedSec,
        appliedCount: applied,
        preservedOriginal: applied === 0,
        aiPreBakedProtected: isAiPreBaked,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        matchedComparison,
        before: this._buildCompactMetricView(before),
        after: this._buildCompactMetricView(after),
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
    // STAGE 3: HAND — PHASE 03-C Verified Apply with Equal-Loudness Comparison
    // & Automatic Regression Rollback Guard (Sync Fast Path + Async Full-Song Path)
    // -----------------------------------------------------------------------
    _buildCompactMetricView(m) {
      return {
        lufs: m.integrated_lufs,
        tp: m.true_peak_dbtp !== undefined ? m.true_peak_dbtp : m.truePeakDbtp,
        phase: m.phase_correlation,
        lowPhase: m.low_end_phase_correlation,
        crest: m.crest_factor_db,
        punch: m.transient_punch_db !== undefined ? m.transient_punch_db : 0,
        clip: m.clipping_count !== undefined ? m.clipping_count : (m.clippingSamples || 0),
        mud: m.band_energy_7band?.mud?.dbfs ?? -120,
        sib: m.band_energy_7band?.sibilance?.dbfs ?? -120,
        air: m.band_energy_7band?.air?.dbfs ?? -120,
      };
    }

    applyAndVerify(target, pluginName, rawPatch, domainId, opts) {
      const o = opts || {};
      const CORE = root.MS_METRICS_CORE;
      const before = this.extractTelemetry();
      const snapBefore = this.audio.serializeParams();
      if (o.saveSnapshot !== false) {
        this.audio.saveSnapshot(`AI 적용 직전: ${pluginName}`);
      }
      const preSnapId = this.audio.snapshots && this.audio.snapshots[0] ? this.audio.snapshots[0].id : null;
      const guarded = o.skipGuardrails ? { patch: JSON.parse(JSON.stringify(rawPatch || {})), guardrailNotes: [] } : this.applyMsGuardrails(rawPatch);
      const ins = this.audio.addInsert(target, pluginName, guarded.patch, domainId);
      this.audio.master.lufsMatchEnabled = true;
      this.audio.recomputeLufsAbTrim();
      const after = this.extractTelemetry();

      const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
        ? CORE.compareBeforeAfterMatched(before, after, { ceilingDbtp: this.audio.master.ceilingDbtp })
        : null;

      let rolledBack = false;
      let rollbackReasonKo = '';
      if (!o.allowRegression && matchedComparison && matchedComparison.regressed) {
        this.audio.restoreParams(snapBefore);
        rolledBack = true;
        rollbackReasonKo = matchedComparison.regressionReasonsKo.join(' / ');
      } else {
        this.recordTasteFeedback(true, guarded.patch);
      }

      const finalAfter = rolledBack ? before : after;
      const targetTrk = target && target !== 'master' ? this.audio.getTrack(target) : null;
      const report = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        target: target || 'master',
        targetLabel: targetTrk ? targetTrk.name : 'MASTER',
        pluginName,
        insertId: rolledBack ? null : ins.id,
        preSnapId,
        guardrailNotes: guarded.guardrailNotes,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        verificationScope: 'representative_fast',
        rolledBack,
        rollbackReasonKo,
        matchedComparison,
        before: this._buildCompactMetricView(before),
        after: this._buildCompactMetricView(finalAfter),
        verified: !rolledBack && (matchedComparison ? matchedComparison.safetyPassed : (finalAfter.clipping_count === 0 && finalAfter.true_peak_dbtp <= -0.95)),
      };
      this.lastReport = report;
      return report;
    }

    // PHASE 03-C: Full-Song Verified Apply
    // Measures actual full-song printMix() output before & after, sets exact full-song
    // LUFS-matched A/B trim, and automatically rolls back if full-song safety/punch/phase regresses.
    async applyAndVerifyFull(target, pluginName, rawPatch, domainId, opts) {
      const o = opts || {};
      const CORE = root.MS_METRICS_CORE;
      const canFull = typeof this.audio.inspectFullSongOutput === 'function';
      const beforeFast = this.extractTelemetry();
      const prevSafetyCache = this.lastSafetyAudit;
      const prevSafetySig = this.lastSafetyParamSig;
      const beforeAudit = canFull
        ? (this.isSafetyAuditFresh() ? this.lastSafetyAudit : await this.runFullSongSafetyAudit({ includeTail: !!o.includeTail }))
        : null;

      const snapBefore = this.audio.serializeParams();
      if (o.saveSnapshot !== false) {
        this.audio.saveSnapshot(`AI 적용 직전: ${pluginName}`);
      }
      const preSnapId = this.audio.snapshots && this.audio.snapshots[0] ? this.audio.snapshots[0].id : null;
      const guarded = o.skipGuardrails ? { patch: JSON.parse(JSON.stringify(rawPatch || {})), guardrailNotes: [] } : this.applyMsGuardrails(rawPatch);
      const ins = this.audio.addInsert(target, pluginName, guarded.patch, domainId);
      this.audio.master.lufsMatchEnabled = true;

      const afterFast = this.extractTelemetry();
      const afterAudit = canFull ? await this.runFullSongSafetyAudit({ includeTail: !!o.includeTail }) : null;

      // Use exact full-song BS.1770 LUFS delta for equal-loudness A/B audition when available
      if (beforeAudit && afterAudit && beforeAudit.integrated_lufs > -68 && afterAudit.integrated_lufs > -68) {
        const fullDelta = beforeAudit.integrated_lufs - afterAudit.integrated_lufs;
        this.audio.master.abTrimDb = Number(Math.max(-9, Math.min(9, fullDelta)).toFixed(2));
        this.audio.syncLiveParams();
      } else {
        this.audio.recomputeLufsAbTrim();
      }

      const cmpBefore = beforeAudit || beforeFast;
      const cmpAfter = afterAudit || afterFast;
      const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
        ? CORE.compareBeforeAfterMatched(cmpBefore, cmpAfter, { ceilingDbtp: this.audio.master.ceilingDbtp })
        : null;

      let rolledBack = false;
      let rollbackReasonKo = '';
      if (!o.allowRegression && matchedComparison && matchedComparison.regressed) {
        this.audio.restoreParams(snapBefore);
        this.lastSafetyAudit = prevSafetyCache || beforeAudit;
        this.lastSafetyParamSig = prevSafetySig || this.audio.serializeParams();
        rolledBack = true;
        rollbackReasonKo = matchedComparison.regressionReasonsKo.join(' / ');
      } else {
        this.recordTasteFeedback(true, guarded.patch);
      }

      const finalAfter = rolledBack ? cmpBefore : cmpAfter;
      const targetTrk = target && target !== 'master' ? this.audio.getTrack(target) : null;
      const report = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        target: target || 'master',
        targetLabel: targetTrk ? targetTrk.name : 'MASTER',
        pluginName,
        insertId: rolledBack ? null : ins.id,
        preSnapId,
        guardrailNotes: guarded.guardrailNotes,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        verificationScope: afterAudit ? 'full_song_printMix' : 'representative_fast',
        fullSongAuditBefore: beforeAudit,
        fullSongAuditAfter: rolledBack ? beforeAudit : afterAudit,
        rolledBack,
        rollbackReasonKo,
        matchedComparison,
        before: this._buildCompactMetricView(cmpBefore),
        after: this._buildCompactMetricView(finalAfter),
        verified: !rolledBack && (matchedComparison ? matchedComparison.safetyPassed : true),
      };
      this.lastReport = report;
      return report;
    }

    // Local Unlimited Free 17-Domain Chat + Optional BYOK Deep Chat
    async askCopilot(userMessage) {
      const msg = (userMessage || '').trim();
      const { telemetry, health, findings } = this.diagnose();
      let replyKo = '';
      let suggestedAction = null;

      if (/믹싱해줘|믹스 다|자동 믹스|auto mix/i.test(msg)) {
        const rep = this.runFullAutoMix();
        replyKo = rep.preservedOriginal
          ? `«원음 유지 권장»\n${health.keepOriginalReasonKo}`
          : `«AI 정밀 믹스를 마쳤습니다 (${rep.elapsedSec}초 · ${rep.appliedCount}단계 적용)»\n실측 결과: LUFS ${rep.before.lufs} → ${rep.after.lufs}, True Peak ${rep.after.tp} dBTP, 타격감(Punch) ${rep.before.punch} → ${rep.after.punch} dB, 저역 위상 ${rep.before.lowPhase} → ${rep.after.lowPhase}, 클리핑 ${rep.after.clip}건. 마음에 들지 않으면 '믹스 전 원복' 버튼으로 한 번에 돌아갈 수 있어요.`;
      } else if (/킥이 물러|킥 펀치|드럼 약해|kick/i.test(msg)) {
        replyKo = `드럼·킥 펀치감(60-200 Hz: ${telemetry.band_energy_7band.bass.dbfs} dBFS, Punch ${telemetry.transient_punch_db} dB)을 살리기 위해 85 Hz +1.8 dB 펀치 보강과 340 Hz -1.6 dB 정리를 추천해요.`;
        suggestedAction = { label: '킥·드럼 펀치 적용', target: this.audio.tracks.find((t) => t.role === 'drums')?.id || 'master', plugin: 'MS Kick Punch', patch: { eq: [{ type: 'peaking', freq: 85, q: 1.3, gainDb: 1.8 }, { type: 'peaking', freq: 340, q: 1.5, gainDb: -1.6 }], satMode: 'tape', satDrive: 0.16 } };
      } else if (/붕붕|머드|답답|탁해|mud/i.test(msg)) {
        const mudSrc = findings.find((f) => f.category === 'masking' && f.targetTrackId !== 'master');
        const tgt = mudSrc ? mudSrc.targetTrackId : 'master';
        const tgtLbl = mudSrc ? mudSrc.targetLabel : 'MASTER';
        replyKo = `실측 결과 200-400 Hz 머드 대역이 ${telemetry.band_energy_7band.mud.dbfs} dBFS로 측정됐어요. ${tgtLbl}에서 290 Hz 완만한 감쇄(-2.4 dB)로 탁함만 걷어내고 동음량(LUFS 매칭)으로 비교해 볼까요?`;
        suggestedAction = { label: `머드 정리 적용 (${tgtLbl})`, target: tgt, plugin: 'MS Sculpt EQ', patch: { eq: [{ type: 'peaking', freq: 290, q: 1.35, gainDb: -2.4 }] } };
      } else if (/치찰|날카|따가|귀|피로|sib|harsh/i.test(msg)) {
        const vox = this.audio.tracks.find((t) => t.role === 'vocal');
        const tgt = vox ? vox.id : 'master';
        replyKo = `3-8 kHz 대역이 ${telemetry.band_energy_7band.sibilance.dbfs} dBFS입니다. 심벌·에어감을 보존하면서 ${vox ? vox.name : '마스터'}의 6.6 kHz만 협대역 디에싱(-2.8 dB)하는 것을 추천해요.`;
        suggestedAction = { label: `치찰음 완화 적용 (${vox ? vox.name : 'MASTER'})`, target: tgt, plugin: 'MS Precision De-Esser', patch: { eq: [{ type: 'peaking', freq: 6600, q: 2.5, gainDb: -2.8 }] } };
      } else if (/위상|모노|ai|쉬머|phase|shimmer/i.test(msg)) {
        replyKo = `현재 저역 위상 상관계수 ${telemetry.low_end_phase_correlation}, 고역 쉬머 지수 ${telemetry.hf_shimmer_crest_db} dB입니다. 125 Hz 이하 모노 정렬 + 고역 쉬머 클리닝으로 즉시 복원할 수 있어요.`;
        suggestedAction = { label: 'AI 음원 종합 구원 적용', target: 'master', plugin: 'MS AI Deep Cleaner', patch: { monoBelowHz: 125, invertLowR: telemetry.low_end_phase_correlation < 0, eq: [{ type: 'peaking', freq: 6800, q: 2.2, gainDb: -3.0 }, { type: 'peaking', freq: 12400, q: 2.0, gainDb: -2.4 }], ceilingDbtp: -1.0 } };
      } else if (/보컬|목소리|vocal/i.test(msg)) {
        replyKo = `보컬 존재감(0.8-3 kHz: ${telemetry.band_energy_7band.presence.dbfs} dBFS)을 살리면서 반주 충돌을 피하려면 2.8 kHz +1.4 dB와 11.5 kHz 에어 +1.2 dB 조합이 안전해요.`;
        suggestedAction = { label: '보컬 앞으로 적용', target: this.audio.tracks.find((t) => t.role === 'vocal')?.id || this.audio.selectedTrackId, plugin: 'MS Vocal Presence', patch: { eq: [{ type: 'peaking', freq: 2800, q: 1.4, gainDb: 1.4 }, { type: 'highshelf', freq: 11500, q: 0.7, gainDb: 1.2 }] } };
      } else if (findings.length > 0) {
        const top = findings[0];
        replyKo = `[엔지니어 실측 진단 · 대상: ${top.targetLabel || 'MASTER'}] 최우선 과제는 '${top.symptomKo}'입니다. ${top.rationaleKo} (현재 LUFS ${telemetry.integrated_lufs}, TP ${telemetry.true_peak_dbtp} dBTP, Punch ${telemetry.transient_punch_db} dB, 저역 위상 ${telemetry.low_end_phase_correlation})`;
        suggestedAction = { label: `${top.pluginName} 바로 맞추기`, target: top.targetTrackId || 'master', plugin: top.pluginName, patch: top.patch };
      } else {
        replyKo = `${health ? health.keepOriginalReasonKo : ''} (LUFS ${telemetry.integrated_lufs}, True Peak ${telemetry.true_peak_dbtp} dBTP, Punch ${telemetry.transient_punch_db} dB, 위상 ${telemetry.phase_correlation}, 클리핑 0건). 원하시는 장르 스타일이나 세부 톤 방향만 알려 주세요.`;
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
