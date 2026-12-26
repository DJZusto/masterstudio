/**
 * MASTER STUDIO Next-Gen AI DAW — AI Engine V2.0 (Closed-Loop Autonomous Reasoning)
 * Upgrades V1 with:
 *   1. 3-Pass Autonomous Iterative Self-Verifying AI Mix Loop (with Automatic Regression Rollback)
 *   2. Song Section Segmentation (INTRO / VERSE / CHORUS / OUTRO) + Auto Multi-Point Gain Automation
 *   3. Compound Multi-Intent Korean/English Natural-Language Console Command Compiler
 *   4. Integrated YIN Vocal Pitch Diagnostics & Scale Pitch Correction Hook
 */
(function (root) {
  'use strict';

  class MSAIEngineV2 {
    constructor(audioEngine, baseAi) {
      this.audio = audioEngine;
      this.baseAi = baseAi;
      this.sections = [];
      this.lastPitchReport = null;
      this.lastIterativeTrace = null;
    }

    // -----------------------------------------------------------------------
    // 1. Song Section Segmentation & Auto Chorus Multi-Point Gain Automation
    // -----------------------------------------------------------------------
    detectSections() {
      const PL = root.MS_PITCH_LYRIC;
      if (!PL) return [];
      const mix = this.audio.renderMixBuffers({ maxSec: this.audio.duration, bypassAi: false });
      this.sections = PL.detectSongSections(mix.L, mix.R, mix.sr);
      return this.sections;
    }

    applySectionAutomation(targetTrackId, chorusLiftDb, verseTrimDb) {
      const lift = Number((chorusLiftDb === undefined ? 1.2 : Math.max(-4, Math.min(4, chorusLiftDb))).toFixed(2));
      const vTrim = Number((verseTrimDb === undefined ? -0.3 : Math.max(-4, Math.min(4, verseTrimDb))).toFixed(2));
      if (!this.sections.length) this.detectSections();
      const t = targetTrackId
        ? this.audio.getTrack(targetTrackId)
        : (this.audio.tracks.find((x) => x.role === 'vocal') || this.audio.getTrack(this.audio.selectedTrackId));
      if (!t || !t.clips.length || !this.sections.length) return null;

      const c = t.clips[0];
      const pts = [];
      for (const seg of this.sections) {
        const db = seg.label === 'CHORUS' ? lift : (seg.label === 'VERSE' ? vTrim : 0);
        const t0 = Math.max(0.02, seg.start - c.start);
        const t1 = Math.min(c.duration - 0.02, seg.end - c.start);
        if (t1 <= t0 + 0.1) continue;
        const ramp = Math.min(0.25, (t1 - t0) * 0.2);
        pts.push({ t: Number(t0.toFixed(3)), db: 0 });
        pts.push({ t: Number((t0 + ramp).toFixed(3)), db });
        pts.push({ t: Number((t1 - ramp).toFixed(3)), db });
        pts.push({ t: Number(t1.toFixed(3)), db: 0 });
      }
      pts.sort((a, b) => a.t - b.t);
      c.gainPoints = pts;
      this.audio.pushHistory(`Section Automation (${t.name}: Chorus ${lift >= 0 ? '+' : ''}${lift} dB)`);
      if (this.audio.playing) this.audio.restartPlayback();
      return { trackName: t.name, points: pts.length, chorusLiftDb: lift, sections: this.sections };
    }

    // -----------------------------------------------------------------------
    // 2. 3-PASS AUTONOMOUS ITERATIVE SELF-VERIFYING AI MIX LOOP
    // -----------------------------------------------------------------------
    runAutonomousIterativeMix(opts) {
      const o = opts || {};
      const targetLufs = o.targetLufs !== undefined ? o.targetLufs : -14.0;
      const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.audio.saveSnapshot('자율 3단계 AI 믹스 직전 백업');
      const preSnapId = this.audio.snapshots[0].id;
      const passes = [];

      const snapSummary = (label, m, actions, rolledBack) => ({
        label,
        actions: actions || [],
        rolledBack: !!rolledBack,
        lufs: m.integrated_lufs,
        tp: m.true_peak_dbtp,
        phase: m.phase_correlation,
        lowPhase: m.low_end_phase_correlation,
        mud: m.band_energy_7band.mud.dbfs,
        sib: m.band_energy_7band.sibilance.dbfs,
        air: m.band_energy_7band.air.dbfs,
        lra: m.lra_lu,
        clip: m.clipping_count,
      });

      // PASS 0: Baseline Ear Scan
      const m0 = this.baseAi.extractTelemetry();
      const isAiPreBaked = !!m0.ai_prebaked_detected;
      passes.push(snapSummary('Pass 0 · 원본 실측', m0, [isAiPreBaked ? 'AI 사전처리 소스 감지(과개입 방지)' : '표준 멀티트랙 스캔']));

      // PASS 1: Structural Cleanup, Per-Track Anti-Phase Rescue at Source, Role HPF, Panning & Masking
      const snapBeforeP1 = this.audio.serializeParams();
      const p1Actions = [];
      for (const t of this.audio.tracks) {
        if (t.role === 'bass') {
          t.pan = 0;
          const tb = this.audio.renderMixBuffers({ maxSec: 4.0, onlyTrackId: t.id, bypassAi: false });
          const tm = root.MS_METRICS_CORE.analyzeStereoBuffer(tb.L, tb.R, tb.sr);
          const inv = tm.low_end_phase_correlation < 0;
          this.audio.addInsert(t.id, 'MS V2 Bass Phase & Center', { monoBelowHz: 140, invertLowR: inv, eq: [{ type: 'peaking', freq: 115, q: 1.6, gainDb: -1.4 }] }, 'v2_p1_bass');
          p1Actions.push(inv ? 'Bass 역위상 원천 복원 + 140Hz 모노' : 'Bass 140Hz 모노 정렬');
        } else if (t.role === 'keys') {
          t.hpfHz = Math.max(t.hpfHz, 95);
          if (Math.abs(t.pan) < 0.1) t.pan = -0.34;
          this.audio.addInsert(t.id, 'MS V2 Keys Pocket', { eq: [{ type: 'peaking', freq: 285, q: 1.4, gainDb: -2.2 }, { type: 'peaking', freq: 2400, q: 1.5, gainDb: -1.3 }] }, 'v2_p1_keys');
          p1Actions.push('Keys 머드/보컬포켓 정리');
        } else if (t.role === 'synth') {
          t.hpfHz = Math.max(t.hpfHz, 110);
          if (Math.abs(t.pan) < 0.1) t.pan = 0.36;
        } else if (t.role === 'vocal') {
          t.hpfHz = Math.max(t.hpfHz, 90);
          t.pan = 0;
          if (isAiPreBaked) t.auxReverb = Math.min(t.auxReverb, 0.08);
        }
      }
      // Run Master Audio Doctor AFTER source-level bass phase cleanup so we never double-invert
      const doc = this.baseAi.runAudioDoctor();
      for (const iss of doc.issues) {
        if (iss.status !== 'ok') {
          this.audio.addInsert('master', iss.fixPlugin, this.baseAi.applyMsGuardrails(iss.fixPatch).patch, 'v2_p1_' + iss.id);
          p1Actions.push(iss.fixPlugin);
        }
      }
      let m1 = this.baseAi.extractTelemetry();
      let p1Rollback = false;
      if (m1.clipping_count > m0.clipping_count || (m0.low_end_phase_correlation > 0.5 && m1.low_end_phase_correlation < m0.low_end_phase_correlation - 0.18)) {
        this.audio.restoreParams(snapBeforeP1);
        m1 = this.baseAi.extractTelemetry();
        p1Rollback = true;
      }
      passes.push(snapSummary('Pass 1 · 복원 · 역할 분리', m1, p1Actions.length ? p1Actions : ['기초 밸런스 양호'], p1Rollback));

      // PASS 2: Closed-Loop Residual Spectral & Loudness Convergence
      const snapBeforeP2 = this.audio.serializeParams();
      const p2Actions = [];
      const p2Eq = [];
      const mudGap = m1.band_energy_7band.mud.dbfs - m1.band_energy_7band.presence.dbfs;
      const sibGap = m1.band_energy_7band.sibilance.dbfs - m1.band_energy_7band.presence.dbfs;
      const airGap = m1.band_energy_7band.air.dbfs - m1.band_energy_7band.presence.dbfs;

      if (mudGap > 6.0) {
        const cut = Number(Math.max(-3.2, -(mudGap - 5.2) * 0.45).toFixed(2));
        p2Eq.push({ type: 'peaking', freq: 290, q: 1.35, gainDb: cut });
        p2Actions.push(`잔여 머드 290Hz ${cut}dB 수렴`);
      }
      if (sibGap > 3.2) {
        const cut = Number(Math.max(-3.5, -(sibGap - 2.6) * 0.5).toFixed(2));
        p2Eq.push({ type: 'peaking', freq: 6600, q: 2.3, gainDb: cut });
        p2Actions.push(`치찰음 6.6kHz ${cut}dB 제어`);
      }
      if (airGap < -10.5 && !isAiPreBaked) {
        const boost = Number(Math.min(2.0, (-10.5 - airGap) * 0.25 + 0.6).toFixed(2));
        p2Eq.push({ type: 'highshelf', freq: 11500, q: 0.7, gainDb: boost });
        p2Actions.push(`에어감 11.5kHz +${boost}dB 개방`);
      }

      // Loudness convergence toward targetLufs (guarded within safe trim & headroom)
      const lufsErr = targetLufs - m1.integrated_lufs;
      const safeTrimDelta = Math.abs(lufsErr) > 0.6
        ? Number(Math.max(-4.5, Math.min(4.5, lufsErr * 0.72)).toFixed(2))
        : 0;
      if (Math.abs(safeTrimDelta) >= 0.3) {
        this.audio.master.trimDb = Number(Math.max(-12, Math.min(12, this.audio.master.trimDb + safeTrimDelta)).toFixed(2));
        p2Actions.push(`목표 음량(${targetLufs} LUFS) 보정 ${safeTrimDelta >= 0 ? '+' : ''}${safeTrimDelta}dB`);
      }
      if (p2Eq.length) {
        const guarded = this.baseAi.applyMsGuardrails({ eq: p2Eq, ceilingDbtp: -1.0 });
        this.audio.addInsert('master', 'MS V2 Residual EQ', guarded.patch, 'v2_p2_eq');
      }

      let m2 = this.baseAi.extractTelemetry();
      let p2Rollback = false;
      if (m2.clipping_count > 0 || m2.true_peak_dbtp > -0.95) {
        this.audio.restoreParams(snapBeforeP2);
        m2 = this.baseAi.extractTelemetry();
        p2Rollback = true;
        p2Actions.push('안전 가드 발동: 과개입 자동 롤백');
      }
      passes.push(snapSummary('Pass 2 · 스펙트럼 · LUFS 수렴', m2, p2Actions.length ? p2Actions : ['목표 대역 이미 수렴'], p2Rollback));

      // PASS 3: Section Segmentation + Auto Chorus Gain Automation + True-Peak & LUFS A/B Lock
      const p3Actions = [];
      const secs = this.detectSections();
      if (secs.some((s) => s.label === 'CHORUS') && m2.lra_lu < 6.0) {
        const aut = this.applySectionAutomation(null, 1.1, -0.25);
        if (aut) p3Actions.push(`코러스 자동 오토메이션 (+${aut.chorusLiftDb}dB · ${aut.points}노드)`);
      }
      this.audio.master.ceilingDbtp = -1.0;
      this.audio.addInsert('master', 'MS V2 True-Peak Guard', { hpfHz: 26, monoBelowHz: 120, ceilingDbtp: -1.0 }, 'v2_p3_guard');
      p3Actions.push('True Peak -1.0 dBTP · LUFS A/B 잠금');

      const m3 = this.baseAi.extractTelemetry();
      passes.push(snapSummary('Pass 3 · 구간 오토 · 최종 검증', m3, p3Actions, false));

      const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart) / 1000).toFixed(2);
      const trace = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        targetLufs,
        elapsedSec,
        preSnapId,
        aiPreBakedProtected: isAiPreBaked,
        sections: secs,
        passes,
        verified: m3.clipping_count === 0 && m3.true_peak_dbtp <= -0.95,
      };
      this.lastIterativeTrace = trace;

      // Sync to Cmd+R Verification Report
      this.baseAi.lastReport = {
        timestamp: trace.timestamp,
        target: 'autonomous_v2',
        pluginName: `AI 자율 3단계 수렴 믹스 (${elapsedSec}초 · 목표 ${targetLufs} LUFS)`,
        preSnapId,
        elapsedSec,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        before: passes[0],
        after: passes[passes.length - 1],
        passes,
        verified: trace.verified,
      };
      return trace;
    }

    // -----------------------------------------------------------------------
    // 3. COMPOUND MULTI-INTENT NATURAL-LANGUAGE COMMAND COMPILER
    // -----------------------------------------------------------------------
    parseCompoundIntents(rawText) {
      const text = (rawText || '').trim();
      const clauses = text
        .split(/(?:고\s+|다음\s+|후에\s+|그리고\s+|및\s+|,|\/|\band\b|\bthen\b)/i)
        .map((s) => s.trim())
        .filter(Boolean);
      const intents = [];

      for (const cl of clauses) {
        const dbMatch = cl.match(/([+-]?\d+(?:\.\d+)?)\s*dB/i);
        const hzMatch = cl.match(/(\d+(?:\.\d+)?)\s*(khz|hz)/i);
        const lufsMatch = cl.match(/(-?\d+(?:\.\d+)?)\s*lufs/i);
        const dbNum = dbMatch ? parseFloat(dbMatch[1]) : null;
        const hzNum = hzMatch ? (hzMatch[2].toLowerCase() === 'khz' ? parseFloat(hzMatch[1]) * 1000 : parseFloat(hzMatch[1])) : null;

        if (/자율|3단계|믹싱해줘|믹스\s*다|자동\s*믹스|auto\s*mix/i.test(cl)) {
          intents.push({ type: 'autonomous_mix', targetLufs: lufsMatch ? parseFloat(lufsMatch[1]) : -14.0, raw: cl });
        } else if (lufsMatch) {
          intents.push({ type: 'target_lufs', targetLufs: parseFloat(lufsMatch[1]), raw: cl });
        } else if (/코러스|후렴/i.test(cl)) {
          const lift = dbNum !== null ? dbNum : (/줄|낮/i.test(cl) ? -1.0 : 1.5);
          intents.push({ type: 'chorus_auto', liftDb: lift, raw: cl });
        } else if (hzNum && /줄|깎|정리|덜|붕붕|컷|cut|reduce/i.test(cl)) {
          intents.push({ type: 'eq_custom', freq: hzNum, gainDb: -(Math.abs(dbNum || 2.8)), raw: cl });
        } else if (hzNum && /올|띄|부스트|살|boost/i.test(cl)) {
          intents.push({ type: 'eq_custom', freq: hzNum, gainDb: Math.abs(dbNum || 2.0), raw: cl });
        } else if (/피치|음정|튜닝|pitch|tune/i.test(cl)) {
          intents.push({ type: 'pitch_fix', apply: /보정|맞|고|fix|correct/i.test(cl), raw: cl });
        } else if (/보컬|목소리|vocal/i.test(cl) && /띄|올|앞으로|키|부스트|선명/i.test(cl)) {
          intents.push({ type: 'vocal_boost', gainDb: Math.abs(dbNum || 1.5), raw: cl });
        } else if (/붕붕|머드|탁해|답답|mud/i.test(cl)) {
          intents.push({ type: 'cut_mud', gainDb: -(Math.abs(dbNum || 2.8)), raw: cl });
        } else if (/치찰|날카|따가|귀|harsh|sib/i.test(cl)) {
          intents.push({ type: 'tame_sibilance', gainDb: -(Math.abs(dbNum || 3.2)), raw: cl });
        } else if (/에어|화사|밝게|실크|air|bright/i.test(cl)) {
          intents.push({ type: 'open_air', gainDb: Math.abs(dbNum || 1.8), raw: cl });
        } else if (/킥|드럼|펀치|kick|punch/i.test(cl)) {
          intents.push({ type: 'kick_punch', gainDb: Math.abs(dbNum || 2.0), raw: cl });
        } else if (/모노|위상|phase|mono/i.test(cl)) {
          intents.push({ type: 'low_mono', hz: hzNum || 120, raw: cl });
        } else if (/넓|와이드|wide|스테레오/i.test(cl)) {
          intents.push({ type: 'stereo_width', width: /줄|좁|모아/i.test(cl) ? 0.85 : 1.18, raw: cl });
        } else if (/쉬머|ai\s*음원|딥\s*클리너|shimmer/i.test(cl)) {
          intents.push({ type: 'ai_rescue', raw: cl });
        }
      }
      return intents;
    }

    async executeCompoundCommand(userText) {
      const intents = this.parseCompoundIntents(userText);
      if (!intents.length) {
        // Fallback to V1 diagnostic copilot + optional BYOK
        return await this.baseAi.askCopilot(userText);
      }

      this.audio.saveSnapshot('AI 명령 직전 백업');
      const preSnapId = this.audio.snapshots[0].id;
      const before = this.baseAi.extractTelemetry();
      const executedLog = [];

      for (const it of intents) {
        if (it.type === 'autonomous_mix') {
          const tr = this.runAutonomousIterativeMix({ targetLufs: it.targetLufs });
          executedLog.push(`자율 3단계 믹스 완료 (${tr.elapsedSec}초, 목표 ${it.targetLufs} LUFS)`);
        } else if (it.type === 'chorus_auto') {
          const r = this.applySectionAutomation(null, it.liftDb, -0.2);
          executedLog.push(`코러스 구간 보컬 ${it.liftDb >= 0 ? '+' : ''}${it.liftDb} dB 다점 오토메이션 (${r ? r.points : 0}노드)`);
        } else if (it.type === 'eq_custom') {
          const g = this.baseAi.applyMsGuardrails({ eq: [{ type: 'peaking', freq: it.freq, q: 1.5, gainDb: it.gainDb }] });
          this.audio.addInsert('master', `MS NL EQ ${Math.round(it.freq)}Hz`, g.patch, 'nl_eq');
          executedLog.push(`${Math.round(it.freq)} Hz ${it.gainDb >= 0 ? '+' : ''}${it.gainDb} dB EQ 적용` + (g.guardrailNotes.length ? ` (${g.guardrailNotes[0]})` : ''));
        } else if (it.type === 'vocal_boost') {
          const vox = this.audio.tracks.find((t) => t.role === 'vocal') || this.audio.getTrack(this.audio.selectedTrackId);
          if (vox) {
            this.audio.addInsert(vox.id, 'MS NL Vocal Lift', this.baseAi.applyMsGuardrails({ gainDb: it.gainDb, eq: [{ type: 'peaking', freq: 2800, q: 1.4, gainDb: 1.2 }] }).patch, 'nl_vox');
            executedLog.push(`${vox.name} +${it.gainDb} dB 존재감 보강`);
          }
        } else if (it.type === 'cut_mud') {
          this.audio.addInsert('master', 'MS NL Mud Carve', { eq: [{ type: 'peaking', freq: 285, q: 1.35, gainDb: it.gainDb }] }, 'nl_mud');
          executedLog.push(`285 Hz 머드 ${it.gainDb} dB 정리`);
        } else if (it.type === 'tame_sibilance') {
          this.audio.addInsert('master', 'MS NL De-Esser', { eq: [{ type: 'peaking', freq: 6600, q: 2.4, gainDb: it.gainDb }] }, 'nl_sib');
          executedLog.push(`6.6 kHz 치찰음 ${it.gainDb} dB 완화`);
        } else if (it.type === 'open_air') {
          const g = this.baseAi.applyMsGuardrails({ eq: [{ type: 'highshelf', freq: 11500, q: 0.7, gainDb: it.gainDb }] });
          this.audio.addInsert('master', 'MS NL Air Shelf', g.patch, 'nl_air');
          executedLog.push(`11.5 kHz 에어감 +${it.gainDb} dB 개방`);
        } else if (it.type === 'kick_punch') {
          const drm = this.audio.tracks.find((t) => t.role === 'drums') || this.audio.getTrack(this.audio.selectedTrackId);
          this.audio.addInsert(drm.id, 'MS NL Kick Punch', { eq: [{ type: 'peaking', freq: 85, q: 1.3, gainDb: it.gainDb }], satMode: 'tape', satDrive: 0.22 }, 'nl_kick');
          executedLog.push(`${drm.name} 85 Hz 펀치 +${it.gainDb} dB + 테이프 SAT`);
        } else if (it.type === 'low_mono') {
          const curM = this.baseAi.extractTelemetry();
          this.audio.addInsert('master', 'MS NL Low Mono', { monoBelowHz: it.hz, invertLowR: curM.low_end_phase_correlation < 0 }, 'nl_mono');
          executedLog.push(`${Math.round(it.hz)} Hz 이하 저역 모노 위상 정렬`);
        } else if (it.type === 'stereo_width') {
          this.audio.master.stereoWidth = it.width;
          executedLog.push(`스테레오 폭 ${Math.round(it.width * 100)}% 조정`);
        } else if (it.type === 'ai_rescue') {
          const curM = this.baseAi.extractTelemetry();
          this.audio.addInsert('master', 'MS AI Deep Cleaner', { monoBelowHz: 125, invertLowR: curM.low_end_phase_correlation < 0, eq: [{ type: 'peaking', freq: 6800, q: 2.2, gainDb: -3.2 }, { type: 'peaking', freq: 12400, q: 2.0, gainDb: -2.6 }], ceilingDbtp: -1.0 }, 'nl_ai_rescue');
          executedLog.push('AI 음원 위상·쉬머 딥 클리닝 적용');
        } else if (it.type === 'pitch_fix') {
          const pRes = this.runVocalPitchAction(it.apply);
          executedLog.push(pRes.summary);
        } else if (it.type === 'target_lufs') {
          const cur = this.baseAi.extractTelemetry();
          const delta = Number(Math.max(-8, Math.min(8, it.targetLufs - cur.integrated_lufs)).toFixed(2));
          this.audio.master.trimDb = Number(Math.max(-12, Math.min(12, this.audio.master.trimDb + delta)).toFixed(2));
          this.audio.master.ceilingDbtp = -1.0;
          executedLog.push(`목표 음량 ${it.targetLufs} LUFS 정렬 (마스터 트림 ${delta >= 0 ? '+' : ''}${delta} dB · -1.0 dBTP 보호)`);
        }
      }

      this.audio.recomputeLufsAbTrim();
      if (this.audio.playing) this.audio.restartPlayback();
      const after = this.baseAi.extractTelemetry();

      const replyKo = `[AI V2 복합 명령 ${executedLog.length}건 실행 및 실측 검증]\n` +
        executedLog.map((x, i) => `${i + 1}. ${x}`).join('\n') +
        `\n실측: LUFS ${before.integrated_lufs} → ${after.integrated_lufs} | TP ${after.true_peak_dbtp} dBTP | Low Phase ${after.low_end_phase_correlation} | Clip ${after.clipping_count}`;

      const entry = {
        user: userText,
        reply: replyKo,
        preSnapId,
        executedCount: executedLog.length,
        before,
        after,
        ts: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
      };
      this.baseAi.chatLog.push(entry);
      return entry;
    }

    // -----------------------------------------------------------------------
    // 4. Vocal Pitch Analyze & Scale Pitch Correction Action
    // -----------------------------------------------------------------------
    runVocalPitchAction(applyFix, rootKey, scaleType) {
      const PL = root.MS_PITCH_LYRIC;
      const vox = this.audio.tracks.find((t) => t.role === 'vocal') || this.audio.getTrack(this.audio.selectedTrackId);
      if (!PL || !vox) return { summary: '보컬 트랙을 찾을 수 없습니다.', report: null };
      const rk = rootKey !== undefined ? rootKey : 0; // C
      const sc = scaleType || 'major';
      const before = PL.analyzeTrackPitch(vox.buffers[0], vox.buffers[1], this.audio.sampleRate, rk, sc);
      if (!applyFix) {
        this.lastPitchReport = before;
        return {
          summary: `${vox.name} 피치 진단(${before.root_key} ${sc}): 평균 오차 ±${before.avg_abs_cents} cents, 이탈 구간 ${before.off_regions.length}곳`,
          report: before,
        };
      }
      const fixedBufs = PL.applyScalePitchCorrection(vox.buffers[0], vox.buffers[1], this.audio.sampleRate, rk, sc, 0.88);
      vox.buffers = fixedBufs;
      vox.frozen = false; vox.frozenBuffers = null;
      const after = PL.analyzeTrackPitch(vox.buffers[0], vox.buffers[1], this.audio.sampleRate, rk, sc);
      this.lastPitchReport = after;
      this.audio.pushHistory(`Vocal Pitch Correction (${vox.name})`);
      if (this.audio.playing) this.audio.restartPlayback();
      return {
        summary: `${vox.name} 스케일 피치 보정 완료: 평균 오차 ±${before.avg_abs_cents} → ±${after.avg_abs_cents} cents`,
        before,
        after,
        report: after,
      };
    }
  }

  root.MS_AI_V2 = {
    MSAIEngineV2,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
