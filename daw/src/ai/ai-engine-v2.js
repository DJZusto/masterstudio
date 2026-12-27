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

  function mixSignature(engine) {
    const state=JSON.parse(engine.serializeParams());
    for (const key of ['lyrics','selectedTrackId','linked']) delete state[key];
    delete state.master.abBypass;
    return JSON.stringify(state);
  }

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
      if (!PL || !this.audio.tracks.length) return [];
      const dur = Math.max(0.5, this.audio.duration || 0);
      // Fast 16x decimated RMS envelope sum for long songs (>30s) -> 500x faster on 4-min multitrack stems!
      if (dur > 30) {
        const sr = this.audio.sampleRate || 44100;
        const decim = 16;
        const fastSr = sr / decim;
        const fastLen = Math.max(16, Math.floor(dur * fastSr));
        const fastL = new Float32Array(fastLen);
        const fastR = new Float32Array(fastLen);
        const anySolo=this.audio.tracks.some(t=>t.solo);
        const active=this.audio.tracks.filter(t=>{
          const bus=this.audio.groupBuses?.[t.bus];
          return !t.mute && (!anySolo || t.solo) && !bus?.mute && t.buffers?.[0] &&
            !(this.audio.mixBus?.mute && (t.bus==='MixBus 1'||bus?.out==='MixBus 1'));
        });
        for (const t of active) {
          const g = root.MS_AUDIO ? root.MS_AUDIO.dbToLin((t.faderDb || 0) + (t.trimDb || 0)) : 1;
          const bL = t.buffers[0], bR = t.buffers[1] || bL;
          for (const c of t.clips) {
            const cStart = Math.max(0, Math.floor(c.start * fastSr));
            const cEnd = Math.min(fastLen, Math.floor((c.start + c.duration) * fastSr));
            const offSamples = Math.floor((c.offset || 0) * sr);
            for (let fi = cStart; fi < cEnd; fi++) {
              const delta=(fi-cStart)*decim;
              const sIdx=offSamples+(c.reversed?Math.round(c.duration*sr)-1-delta:delta);
              if (sIdx >= 0 && sIdx < bL.length) {
                fastL[fi] += bL[sIdx] * g;
                fastR[fi] += bR[sIdx] * g;
              }
            }
          }
        }
        this.sections = PL.detectSongSections(fastL, fastR, fastSr);
        return this.sections;
      }
      const mix = this.audio.renderMixBuffers({ maxSec: dur, bypassAi: false });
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

      let points=0;
      for(const c of t.clips) {
      if (c.gainPoints?.length) continue;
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
      if (pts.length && pts.some(p=>p.db!==0)) {
        c.gainPoints = pts;
        points+=pts.length;
      }
      }
      if (!points) return null;
      this.audio.pushHistory(`Section Automation (${t.name}: Chorus ${lift >= 0 ? '+' : ''}${lift} dB)`);
      if (this.audio.playing) this.audio.restartPlayback();
      return { trackName: t.name, points, chorusLiftDb: lift, sections: this.sections };
    }

    // -----------------------------------------------------------------------
    // 2. PHASE 03-B/C: ORIGINAL-PRESERVING AUTONOMOUS ITERATIVE AI MIX LOOP
    //    - Health Gate: skips unnecessary edits on clean, dynamic mixes
    //    - Source-First Surgical Pass 1 (fixes offending tracks, protects vocals/punch)
    //    - Transient Punch + Equal-Loudness (LUFS-Matched) + Full-Song Rollback Guard
    // -----------------------------------------------------------------------
    _makeSnapSummary(label, m, actions, rolledBack) {
      return {
        label,
        actions: actions || [],
        rolledBack: !!rolledBack,
        lufs: m.integrated_lufs,
        tp: m.true_peak_dbtp !== undefined ? m.true_peak_dbtp : m.truePeakDbtp,
        phase: m.phase_correlation,
        lowPhase: m.low_end_phase_correlation,
        crest: m.crest_factor_db,
        punch: m.transient_punch_db !== undefined ? m.transient_punch_db : 0,
        mud: m.band_energy_7band?.mud?.dbfs ?? -120,
        sib: m.band_energy_7band?.sibilance?.dbfs ?? -120,
        air: m.band_energy_7band?.air?.dbfs ?? -120,
        lra: m.lra_lu,
        clip: m.clipping_count !== undefined ? m.clipping_count : (m.clippingSamples || 0),
      };
    }

    _hasPassRegressed(beforeM, afterM, checkCeiling) {
      if (afterM.clipping_count > beforeM.clipping_count) return true;
      if (checkCeiling && (afterM.clipping_count > 0 || (afterM.true_peak_dbtp > -0.95 && afterM.true_peak_dbtp > beforeM.true_peak_dbtp + 0.2))) return true;
      if (beforeM.low_end_phase_correlation > 0.5 && afterM.low_end_phase_correlation < beforeM.low_end_phase_correlation - 0.18) return true;
      const bPunch = beforeM.transient_punch_db || 0;
      const aPunch = afterM.transient_punch_db || 0;
      if (bPunch >= 1.5 && (aPunch - bPunch) < -1.8) return true;
      return false;
    }

    _mixSections() {
      const duration=this.audio.duration;
      if (!(duration>0)) return [];
      const raw=duration<8 ? [] : this.detectSections();
      if(!raw.length) return [{start:0,end:duration,label:'FULL'}];
      const sections=raw.map(({start,end,label})=>({start,end,label}));
      sections[sections.length-1].end=duration;
      return sections;
    }

    _mixReport(trace) {
      const e=this.audio;
      const sections=trace.sections.map(s=>({start:s.start,end:s.end,label:s.label}));
      const tracks=[];
      for(const t of e.tracks) {
        const ins=t.inserts.find(x=>x.domainId==='v2_role_space' && !x.bypass);
        const patch=ins?.patch?.roleSpace;
        if (!patch?.freq || t.sidechain?.enabled) continue;
        const control=root.MS_AUDIO.roleEnvelope(e,t,patch,e.sampleRate,e.duration);
        if(!control) continue;
        for(const [index,curve] of (control.bands||[control]).entries()) {
          const segments=sections.map(s=>{
            let peak=0,at=s.start,count=0;
            for(let i=Math.ceil(s.start/curve.hopSec);i*curve.hopSec<s.end && i<curve.grDbCurve.length;i++) {
              const value=curve.grDbCurve[i];
              if(value>peak){peak=value;at=i*curve.hopSec;}
              if(value>=0.1) count++;
            }
            let freq=curve.freq;
            for(const change of curve.changes||[]) if(change.frame*curve.hopSec<=at+0.01) freq=change.freq;
            return {freq,peak:+peak.toFixed(2),at:+at.toFixed(3),seconds:+(count*curve.hopSec).toFixed(2)};
          });
          tracks.push({name:t.name,role:t.role,keyRole:patch.keyRole,kind:patch.keyTrackId!=null?'instrument':patch.keyRole==='drums'?'bass':patch.backingVocal?'backing':'bed',
            band:control.bands?.length>1 ? index+1 : null,
            freq:curve.freq,segments,peak:+curve.peakGrDb.toFixed(2)});
        }
      }
      return {sections,tracks,signature:mixSignature(e),target:trace.targetLufs,
        count:e.tracks.length,duration:e.duration,rolledBack:!!trace.fullSongRolledBack};
    }

    _roleSpace(actions,sections=this._mixSections()) {
      const engine = this.audio;
      const style = [...engine.master.inserts].reverse().find(i=>!i.bypass && i.domainId?.startsWith('style_'));
      const category = this.baseAi.knowledge?.master_profiles?.profiles?.find(p=>'style_'+p.id===style?.domainId)?.category;
      const gentle = ['Acoustic','Jazz','Classical','Ambient'].includes(category);
      const voiceDepth = gentle ? 0.55 : ['Pop','Voice','Ballad','R&B'].includes(category) ? 1.4 : 1;
      const bassDepth = gentle ? 0.45 : ['EDM','Hip-Hop','Funk'].includes(category) ? 1.5 : 1;
      const candidates = [];
      // Respect previously chosen targets and user bypass on subsequent passes.
      const assigned = new Set();
      for (const track of engine.tracks) {
        for (const ins of track.inserts) {
          if (ins.domainId === 'v2_role_space' && ins.patch?.roleSpace?.keyTrackId==null) assigned.add(ins.patch?.roleSpace?.backingVocal ? 'backing' : ins.patch?.roleSpace?.keyRole);
        }
      }
      const occupied=t=>t.inserts.some(i=>i.domainId==='v2_role_space' || i.domainId?.includes('SRC_MASK_'));
      for (const t of engine.tracks) {
        const bass = t.role==='bass';
        const backing=t.role==='vocal' && root.MS_AUDIO.vocalPart(t)==='backing';
        if ((!backing && !bass && !['keys','guitar','synth'].includes(t.role)) ||
            occupied(t)) continue;
        const group=backing?'backing':bass?'drums':'vocal';
        if (assigned.has(group)) continue;
        const roleSpace = {mode:'band',keyRole:bass?'drums':'vocal',backingVocal:backing,
          depthDb:backing ? Math.min(0.85,voiceDepth*0.7) : bass ? bassDepth : voiceDepth};
        const curve = root.MS_AUDIO.roleEnvelope(engine,t,roleSpace,engine.sampleRate,engine.duration,sections);
        if (curve) candidates.push({t,group,roleSpace,score:curve.overlap*curve.peakGrDb});
      }
      for (const role of ['drums','vocal','backing']) {
        const best = candidates.filter(x=>x.group===role).sort((a,b)=>b.score-a.score)[0];
        if (!best) continue;
        const label = role==='drums' ? 'MS Kick EQ' : role==='backing' ? 'MS Backing EQ' : 'MS Vocal EQ';
        engine.addInsert(best.t.id,label,{roleSpace:best.roleSpace},'v2_role_space');
        actions.push('['+best.t.name+'] '+label);
      }
      if (!root.MS_METRICS_CORE?.fftInPlace || !sections.length) return;
      // Only unoccupied accompaniment can yield space. Use a specific source
      // ID so a mute, deletion or another take cannot silently change the key.
      const beds=['keys','guitar','synth'];
      const possible=engine.tracks.filter(t=>!t.mute && !t.frozen && t.clips?.length &&
        t.buffers?.[0] && (beds.includes(t.role)||t.role==='lead'||t.role==='drums'));
      const pairs=[];
      const protectedIds=new Set();
      let available=2;
      for(const t of engine.tracks) for(const ins of t.inserts) {
        const id=ins.patch?.roleSpace?.keyTrackId;
        if(id!=null){protectedIds.add(id);available--;}
      }
      if(available<=0)return;
      const ranking={lead:4,drums:3,guitar:2,keys:2,synth:1};
      for(const t of possible) {
        if(!beds.includes(t.role)||occupied(t)||t.sidechain?.enabled||protectedIds.has(t.id))continue;
        for(const key of possible) {
          if(key.role===t.role || key.id==null || key.id===t.id)continue;
          const priority=ranking[key.role]-ranking[t.role];
          if(priority<0 || key.inserts.some(i=>i.patch?.roleSpace?.keyTrackId!=null))continue;
          pairs.push({t,key,priority});
        }
      }
      // Bound full-resolution work on large sessions, then select by measured overlap.
      const active=[];
      for(const {t,key} of pairs.sort((a,b)=>b.priority-a.priority).slice(0,12)){
        const roleSpace={mode:'band',keyRole:key.role,keyTrackId:key.id,depthDb:gentle?0.4:0.75};
        const env=root.MS_AUDIO.roleEnvelope(engine,t,roleSpace,engine.sampleRate,engine.duration,sections);
        if(!env || env.overlap*env.hopSec<0.2)continue;
        active.push({t,key,roleSpace,score:env.overlap*env.peakGrDb});
      }
      // Select compatible pairs jointly. A greedy first cut can consume the
      // common lead of two stronger combined conflicts. Never form a cycle.
      let selected=[],bestScore=0;
      for(const a of active){
        if(a.score>bestScore){selected=[a];bestScore=a.score;}
        if(available<2)continue;
        for(const b of active){
          if(a.t===b.t || a.key===b.t || a.t===b.key)continue;
          if(a.score+b.score>bestScore){selected=[a,b];bestScore=a.score+b.score;}
        }
      }
      for(const {t,roleSpace} of selected){
        engine.addInsert(t.id,'MS Instrument EQ',{roleSpace},'v2_role_space');
        actions.push('['+t.name+'] MS Instrument EQ');
      }
    }

    _runSourceSurgicalPass1(m0, safetyAudit, sections) {
      const p1Actions = [];
      const diag = this.baseAi.diagnose();
      const useSpace = !!(safetyAudit && root.MS_AUDIO?.roleEnvelope && !this.audio.master.abBypass);
      const sourceFindings = (diag.findings || []).filter(f => {
        if (!f.targetTrackId || f.targetTrackId === 'master') return false;
        if (!useSpace || f.category !== 'masking') return true;
        const role = this.audio.getTrack(f.targetTrackId)?.role;
        // Do not stack constant masking cuts on tracks handled by time-dependent gain.
        return !((role==='vocal' && f.protectedRole==='vocal') || (['keys','guitar','synth'].includes(role) && f.protectedRole==='vocal') ||
          (role==='drums' && f.protectedRole==='bass') || (role==='bass' && f.protectedRole==='drums'));
      });
      for (const f of sourceFindings.slice(0, 5)) {
        const rep = this.baseAi.applyAndVerify(f.targetTrackId, f.pluginName, f.patch, 'v2_p1_' + f.ruleId, { saveSnapshot: false });
        if (!rep.rolledBack) {
          p1Actions.push(`[${f.targetLabel}] ${f.pluginName.replace(/^MS\s+/i, '')}`);
        }
      }
      // Run Audio Doctor ONLY for unresolved objective source defects (DC, Hum, Shimmer, residual Low Phase)
      const doc = this.baseAi.runAudioDoctor();
      for (const iss of doc.issues) {
        if (iss.status === 'ok') continue;
        if (iss.id === 'doc_clip' && sourceFindings.some((f) => f.category === 'overload')) continue;
        if (iss.id === 'doc_phase' && sourceFindings.some((f) => f.category === 'phase')) continue;
        const rep = this.baseAi.applyAndVerify('master', iss.fixPlugin, iss.fixPatch, 'v2_p1_' + iss.id, { saveSnapshot: false });
        if (!rep.rolledBack) p1Actions.push(iss.fixPlugin);
      }
      // AI pre-baked source: trim excess synthetic reverb send gently without coloring dry audio
      if (m0.ai_prebaked_detected) {
        for (const t of this.audio.tracks) {
          if (t.role === 'vocal' && t.auxReverb > 0.1) {
            t.auxReverb = 0.08;
            p1Actions.push('AI 소스 잔향 중복 방지');
          }
        }
      }
      if (useSpace) this._roleSpace(p1Actions,sections);
      return p1Actions;
    }

    runAutonomousIterativeMix(opts) {
      const o = opts || {};
      const CORE = root.MS_METRICS_CORE;
      const targetLufs = o.targetLufs !== undefined ? o.targetLufs : -14.0;
      const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.audio.saveSnapshot('자율 3단계 AI 믹스 직전 백업');
      const preSnapId = this.audio.snapshots[0].id;
      const passes = [];

      // PASS 0: Baseline Ear Scan + Original Preservation Health Gate
      const m0 = this.baseAi.extractTelemetry();
      const isAiPreBaked = !!m0.ai_prebaked_detected;
      const health0 = typeof this.baseAi.assessMixHealth === 'function'
        ? this.baseAi.assessMixHealth(m0, this.baseAi.isSafetyAuditFresh() ? this.baseAi.lastSafetyAudit : null)
        : { keepOriginalRecommended: false };
      passes.push(this._makeSnapSummary('Pass 0 · 원본 실측', m0, [isAiPreBaked ? 'AI 사전처리 소스 감지(과개입 방지)' : '전 트랙 정밀 스캔']));

      if (health0.keepOriginalRecommended && !o.forceProcess) {
        passes.push(this._makeSnapSummary('원음 보존 완료', m0, ['밸런스·타격감·위상·출력 안전 — 불필요한 보정 생략']));
        const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
          ? CORE.compareBeforeAfterMatched(m0, m0, { ceilingDbtp: this.audio.master.ceilingDbtp })
          : null;
        const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart) / 1000).toFixed(2);
        const trace = {
          timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
          targetLufs,
          elapsedSec,
          preSnapId,
          preservedOriginal: true,
          health: health0,
          aiPreBakedProtected: isAiPreBaked,
          sections: this.detectSections(),
          passes,
          matchedComparison,
          verificationScope: 'representative_fast',
          verified: true,
        };
        this.lastIterativeTrace = trace;
        this.baseAi.lastReport = {
          timestamp: trace.timestamp,
          target: 'autonomous_v3',
          targetLabel: 'ALL',
          pluginName: `원음 보존 유지 (${elapsedSec}초 · 불필요 보정 0건)`,
          preSnapId,
          elapsedSec,
          preservedOriginal: true,
          lufsMatchedAbTrimDb: 0,
          verificationScope: 'representative_fast',
          matchedComparison,
          before: passes[0],
          after: passes[passes.length - 1],
          passes,
          verified: true,
        };
        return trace;
      }

      // PASS 1: Source-First Surgical Cleanup (only tracks with measured defects)
      const snapBeforeP1 = this.audio.serializeParams();
      const p1Actions = this._runSourceSurgicalPass1(m0, null);
      let m1 = this.baseAi.extractTelemetry();
      let p1Rollback = false;
      if (this._hasPassRegressed(m0, m1, false)) {
        this.audio.restoreParams(snapBeforeP1);
        m1 = this.baseAi.extractTelemetry();
        p1Rollback = true;
        p1Actions.push('원음·타격감 보호 가드: Pass 1 자동 롤백');
      }
      passes.push(this._makeSnapSummary('Pass 1 · 원인 트랙 정밀 정리', m1, p1Actions.length ? p1Actions : ['트랙별 결함 없음'], p1Rollback));

      // PASS 2: Conservative Residual Spectral & Safe Headroom Convergence
      const snapBeforeP2 = this.audio.serializeParams();
      const p2Actions = [];
      const p2Eq = [];
      const mudGap = m1.band_energy_7band.mud.dbfs - m1.band_energy_7band.presence.dbfs;
      const sibGap = m1.band_energy_7band.sibilance.dbfs - m1.band_energy_7band.presence.dbfs;
      const airGap = m1.band_energy_7band.air.dbfs - m1.band_energy_7band.presence.dbfs;

      if (mudGap > 6.8) {
        const cut = Number(Math.max(-2.6, -(mudGap - 5.8) * 0.42).toFixed(2));
        p2Eq.push({ type: 'peaking', freq: 290, q: 1.4, gainDb: cut });
        p2Actions.push(`잔여 머드 290Hz ${cut}dB 수렴`);
      }
      if (sibGap > 3.8) {
        const cut = Number(Math.max(-2.8, -(sibGap - 3.0) * 0.45).toFixed(2));
        p2Eq.push({ type: 'peaking', freq: 6600, q: 2.4, gainDb: cut });
        p2Actions.push(`치찰음 6.6kHz ${cut}dB 제어`);
      }
      if (airGap < -13.0 && !isAiPreBaked) {
        const boost = Number(Math.min(1.5, (-13.0 - airGap) * 0.22 + 0.5).toFixed(2));
        p2Eq.push({ type: 'highshelf', freq: 11500, q: 0.7, gainDb: boost });
        p2Actions.push(`에어감 11.5kHz +${boost}dB 개방`);
      }

      const lufsErr = m1.integrated_lufs <= -68 ? 0 : targetLufs - m1.integrated_lufs;
      const needsLoudnessMove = o.matchTargetLufs || m1.integrated_lufs < -24.0 || m1.true_peak_dbtp > -0.95;
      const safeTrimDelta = (needsLoudnessMove && Math.abs(lufsErr) > 1.0)
        ? Number(Math.max(-4.0, Math.min(3.5, lufsErr * 0.68)).toFixed(2))
        : 0;
      if (Math.abs(safeTrimDelta) >= 0.4) {
        this.audio.master.trimDb = Number(Math.max(-12, Math.min(12, this.audio.master.trimDb + safeTrimDelta)).toFixed(2));
        p2Actions.push(`헤드룸·음량 보정 ${safeTrimDelta >= 0 ? '+' : ''}${safeTrimDelta}dB`);
      }
      if (p2Eq.length) {
        const guarded = this.baseAi.applyMsGuardrails({ eq: p2Eq, ceilingDbtp: -1.0 });
        this.audio.addInsert('master', 'MS V3 Residual EQ', guarded.patch, 'v2_p2_eq');
      }

      let m2 = this.baseAi.extractTelemetry();
      let p2Rollback = false;
      if (this._hasPassRegressed(m1, m2, true)) {
        this.audio.restoreParams(snapBeforeP2);
        m2 = this.baseAi.extractTelemetry();
        p2Rollback = true;
        p2Actions.push('원음·타격감 보호 가드: Pass 2 자동 롤백');
      }
      passes.push(this._makeSnapSummary('Pass 2 · 잔여 톤 · 헤드룸 수렴', m2, p2Actions.length ? p2Actions : ['목표 밸런스 수렴 완료'], p2Rollback));

      // PASS 3: Conditional Safety Ceiling (only if needed) & LUFS-Matched A/B Lock
      const snapBeforeP3 = this.audio.serializeParams();
      const p3Actions = [];
      const secs = this.detectSections();
      const needsSafetyGuard = m2.true_peak_dbtp > -1.05 || m2.clipping_count > 0 || m2.low_end_phase_correlation < 0.65 || m2.dc_offset > 0.005;
      this.audio.master.ceilingDbtp = -1.0;
      this.audio.master.lufsMatchEnabled = true;
      if (needsSafetyGuard) {
        const gPatch = { ceilingDbtp: -1.0 };
        if (m2.dc_offset > 0.005) { gPatch.dcRemove = true; gPatch.hpfHz = 24; }
        if (m2.low_end_phase_correlation < 0.65) { gPatch.monoBelowHz = 120; gPatch.invertLowR = m2.low_end_phase_correlation < -0.15; }
        this.audio.addInsert('master', 'MS V3 Safety Guard', gPatch, 'v2_p3_guard');
        p3Actions.push('출력 안전 가드 (-1.0 dBTP) · 동음량 A/B 잠금');
      } else {
        this.audio.recomputeLufsAbTrim();
        p3Actions.push('투명 마스터 유지 · 동음량 A/B 잠금');
      }

      let m3 = this.baseAi.extractTelemetry();
      let p3Rollback = false;
      if (this._hasPassRegressed(m2, m3, true)) {
        this.audio.restoreParams(snapBeforeP3);
        m3 = this.baseAi.extractTelemetry();
        p3Rollback = true;
        p3Actions.push('안전 가드 발동: Pass 3 자동 롤백');
      }
      passes.push(this._makeSnapSummary('Pass 3 · 동음량 · 안전 검증', m3, p3Actions, p3Rollback));

      const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
        ? CORE.compareBeforeAfterMatched(m0, m3, { ceilingDbtp: this.audio.master.ceilingDbtp })
        : null;
      const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart) / 1000).toFixed(2);
      const trace = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        targetLufs,
        elapsedSec,
        preSnapId,
        preservedOriginal: false,
        health: health0,
        aiPreBakedProtected: isAiPreBaked,
        sections: secs,
        passes,
        matchedComparison,
        verificationScope: 'representative_fast',
        verified: m3.clipping_count === 0 && m3.true_peak_dbtp <= -0.95 && (!matchedComparison || !matchedComparison.regressed),
      };
      this.lastIterativeTrace = trace;

      this.baseAi.lastReport = {
        timestamp: trace.timestamp,
        target: 'autonomous_v3',
        targetLabel: 'ALL',
        pluginName: `AI 정밀 3단계 수렴 (${elapsedSec}초 · 원음·타격감 보호)`,
        preSnapId,
        elapsedSec,
        preservedOriginal: false,
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        verificationScope: 'representative_fast',
        matchedComparison,
        before: passes[0],
        after: passes[passes.length - 1],
        passes,
        verified: trace.verified,
      };
      return trace;
    }

    // Async frame-yielding 3-Pass Autonomous AI Mix + PHASE 03-C Full-Song printMix() Verification
    async runAutonomousIterativeMixAsync(opts, onProgress) {
      const o = opts || {};
      const CORE = root.MS_METRICS_CORE;
      const emit = (pct, stage, step, detail, passObj) => {
        if (typeof onProgress === 'function') {
          onProgress({ pct, stage, step, detail, pass: passObj || null });
        }
      };
      const yieldFrame = () => new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const fallback = setTimeout(finish, 48);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => setTimeout(() => { clearTimeout(fallback); finish(); }, 16));
        }
      });

      const targetLufs = o.targetLufs !== undefined ? o.targetLufs : -14.0;
      const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const canFullSong = typeof OfflineAudioContext !== 'undefined' && typeof this.baseAi.runFullSongSafetyAudit === 'function';

      emit(5, '스냅샷 백업 · 원본 정밀 스캔 준비', '1/7', '롤백 가드 스냅샷 저장 중...');
      this.audio.saveSnapshot('자율 3단계 AI 믹스 직전 백업');
      const preSnapId = this.audio.snapshots[0].id;
      const snapBeforeAll = this.audio.serializeParams();
      const passes = [];
      await yieldFrame();

      // PASS 0: Baseline Ear Scan + Full-Song Pre-Audit (when available) + Mix Health Gate
      emit(14, 'Pass 0 · 전 트랙·전곡 원본 실측 중', '2/7', 'LUFS · True Peak · 타격감 · 위상 · 7대역 FFT 추출');
      await yieldFrame();
      const beforeAudit = canFullSong
        ? (this.baseAi.isSafetyAuditFresh() ? this.baseAi.lastSafetyAudit : await this.baseAi.runFullSongSafetyAudit({ includeTail: !!o.includeTail }))
        : null;
      const m0 = this.baseAi.extractTelemetry();
      const isAiPreBaked = !!m0.ai_prebaked_detected;
      const health0 = typeof this.baseAi.assessMixHealth === 'function'
        ? this.baseAi.assessMixHealth(m0, beforeAudit)
        : { keepOriginalRecommended: false };
      const p0 = this._makeSnapSummary('Pass 0 · 원본 실측', beforeAudit || m0, [isAiPreBaked ? 'AI 사전처리 소스 감지(과개입 방지)' : '전 트랙 정밀 스캔']);
      passes.push(p0);
      emit(24, 'Pass 0 완료 · 믹스 건강도 평가', '2/7', `원본 ${p0.lufs} LUFS · TP ${p0.tp} dBTP · Punch ${p0.punch} dB`, p0);
      await yieldFrame();

      // ORIGINAL PRESERVATION GATE: Clean, balanced, dynamic mix -> zero unnecessary edits!
      const safeOriginal = !beforeAudit || (beforeAudit.verdict === 'SAFE' &&
        beforeAudit.truePeakDbtp <= (this.audio.master.ceilingDbtp ?? -1));
      if (health0.keepOriginalRecommended && safeOriginal && !o.forceProcess) {
        const pKeep = this._makeSnapSummary('원음 보존 완료', beforeAudit || m0, ['원곡 음색·배음·타격감·출력 안전 — 불필요 보정 생략']);
        passes.push(pKeep);
        const cmpRef = beforeAudit || m0;
        const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
          ? CORE.compareBeforeAfterMatched(cmpRef, cmpRef, { ceilingDbtp: this.audio.master.ceilingDbtp })
          : null;
        const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart) / 1000).toFixed(2);
        const trace = {
          timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
          targetLufs,
          elapsedSec,
          preSnapId,
          preservedOriginal: true,
          health: health0,
          aiPreBakedProtected: isAiPreBaked,
          sections: this._mixSections(),
          passes,
          fullSongAuditBefore: beforeAudit,
          fullSongAuditAfter: beforeAudit,
          matchedComparison,
          verificationScope: beforeAudit ? 'full_song_printMix' : 'representative_fast',
          verified: true,
        };
        this.lastIterativeTrace = trace;
        this.baseAi.lastReport = {
        mixReport: this._mixReport(trace),
          timestamp: trace.timestamp,
          target: 'autonomous_v3',
          targetLabel: 'ALL',
          pluginName: `원음 보존 유지 (${elapsedSec}초 · 불필요 보정 0건)`,
          preSnapId,
          elapsedSec,
          preservedOriginal: true,
          lufsMatchedAbTrimDb: 0,
          verificationScope: trace.verificationScope,
          fullSongAuditBefore: beforeAudit,
          fullSongAuditAfter: beforeAudit,
          matchedComparison,
          before: p0,
          after: pKeep,
          passes,
          verified: true,
        };
        emit(100, `원음 유지 권장 (${elapsedSec}s)`, '7/7', '이미 균형이 좋아 불필요한 자동 보정을 생략했어요', pKeep);
        return trace;
      }

      // PASS 1: Source-First Surgical Fixes (offending tracks only, protecting vocals & transients)
      emit(36, 'Pass 1 · 원인 트랙 정밀 보정', '3/7', `${this.audio.tracks.length}개 트랙 중 결함 트랙만 선별 정리`);
      await yieldFrame();
      const snapBeforeP1 = this.audio.serializeParams();
      const secs=this._mixSections();
      const p1Actions = this._runSourceSurgicalPass1(m0, beforeAudit,secs);
      let m1 = this.baseAi.extractTelemetry();
      let p1Rollback = false;
      if (this._hasPassRegressed(m0, m1, false)) {
        this.audio.restoreParams(snapBeforeP1);
        m1 = this.baseAi.extractTelemetry();
        p1Rollback = true;
        p1Actions.push('원음·타격감 보호 가드: Pass 1 자동 롤백');
      }
      const p1 = this._makeSnapSummary('Pass 1 · 원인 트랙 정밀 정리', m1, p1Actions.length ? p1Actions : ['트랙별 결함 없음'], p1Rollback);
      passes.push(p1);
      emit(54, 'Pass 1 완료 · 잔여 스펙트럼 점검', '4/7', `LUFS ${m1.integrated_lufs} · Punch ${m1.transient_punch_db} dB · Low Phase ${m1.low_end_phase_correlation}`, p1);
      await yieldFrame();

      // PASS 2: Conservative Residual Spectral & Safe Headroom Convergence
      emit(66, 'Pass 2 · 잔여 7대역 스펙트럼 · 헤드룸 수렴', '5/7', '과잉 대역만 최소 개입으로 정리 중...');
      await yieldFrame();
      const snapBeforeP2 = this.audio.serializeParams();
      const p2Actions = [];
      const p2Eq = [];
      const mudGap = m1.band_energy_7band.mud.dbfs - m1.band_energy_7band.presence.dbfs;
      const sibGap = m1.band_energy_7band.sibilance.dbfs - m1.band_energy_7band.presence.dbfs;
      const airGap = m1.band_energy_7band.air.dbfs - m1.band_energy_7band.presence.dbfs;

      if (mudGap > 6.8) {
        const cut = Number(Math.max(-2.6, -(mudGap - 5.8) * 0.42).toFixed(2));
        p2Eq.push({ type: 'peaking', freq: 290, q: 1.4, gainDb: cut });
        p2Actions.push(`잔여 머드 290Hz ${cut}dB 수렴`);
      }
      if (sibGap > 3.8) {
        const cut = Number(Math.max(-2.8, -(sibGap - 3.0) * 0.45).toFixed(2));
        p2Eq.push({ type: 'peaking', freq: 6600, q: 2.4, gainDb: cut });
        p2Actions.push(`치찰음 6.6kHz ${cut}dB 제어`);
      }
      if (airGap < -13.0 && !isAiPreBaked) {
        const boost = Number(Math.min(1.5, (-13.0 - airGap) * 0.22 + 0.5).toFixed(2));
        p2Eq.push({ type: 'highshelf', freq: 11500, q: 0.7, gainDb: boost });
        p2Actions.push(`에어감 11.5kHz +${boost}dB 개방`);
      }

      const lufsErr = m1.integrated_lufs <= -68 ? 0 : targetLufs - m1.integrated_lufs;
      const needsLoudnessMove = o.matchTargetLufs || m1.integrated_lufs < -24.0 || m1.true_peak_dbtp > -0.95;
      const safeTrimDelta = (needsLoudnessMove && Math.abs(lufsErr) > 1.0)
        ? Number(Math.max(-4.0, Math.min(3.5, lufsErr * 0.68)).toFixed(2))
        : 0;
      if (Math.abs(safeTrimDelta) >= 0.4) {
        this.audio.master.trimDb = Number(Math.max(-12, Math.min(12, this.audio.master.trimDb + safeTrimDelta)).toFixed(2));
        p2Actions.push(`헤드룸·음량 보정 ${safeTrimDelta >= 0 ? '+' : ''}${safeTrimDelta}dB`);
      }
      if (p2Eq.length) {
        const guarded = this.baseAi.applyMsGuardrails({ eq: p2Eq, ceilingDbtp: -1.0 });
        this.audio.addInsert('master', 'MS V3 Residual EQ', guarded.patch, 'v2_p2_eq');
      }

      let m2 = this.baseAi.extractTelemetry();
      let p2Rollback = false;
      if (this._hasPassRegressed(m1, m2, true)) {
        this.audio.restoreParams(snapBeforeP2);
        m2 = this.baseAi.extractTelemetry();
        p2Rollback = true;
        p2Actions.push('원음·타격감 보호 가드: Pass 2 자동 롤백');
      }
      const p2 = this._makeSnapSummary('Pass 2 · 잔여 톤 · 헤드룸 수렴', m2, p2Actions.length ? p2Actions : ['목표 밸런스 수렴 완료'], p2Rollback);
      passes.push(p2);
      emit(78, 'Pass 2 완료 · 전곡 출력 안전 재검증 진입', '6/7', `LUFS ${m2.integrated_lufs} · TP ${m2.true_peak_dbtp} dBTP · Punch ${m2.transient_punch_db} dB`, p2);
      await yieldFrame();

      // PASS 3: Conditional Safety Guard + PHASE 03-C Full-Song printMix() Re-Verification & LUFS A/B Lock
      emit(88, 'Pass 3 · 전곡 출력 자동 재검증 · 동음량 매칭', '7/7', 'printMix 전곡 피크·타격감·동음량 A/B 검증 중...');
      await yieldFrame();

      const p3Actions = [];
      const needsSafetyGuard = m2.true_peak_dbtp > -1.05 || m2.clipping_count > 0 || m2.low_end_phase_correlation < 0.65 || m2.dc_offset > 0.005 || (beforeAudit && beforeAudit.verdict === 'OVERLOAD');
      this.audio.master.ceilingDbtp = -1.0;
      this.audio.master.lufsMatchEnabled = true;
      if (needsSafetyGuard) {
        const gPatch = { ceilingDbtp: -1.0 };
        if (m2.dc_offset > 0.005) { gPatch.dcRemove = true; gPatch.hpfHz = 24; }
        if (m2.low_end_phase_correlation < 0.65) { gPatch.monoBelowHz = 120; gPatch.invertLowR = m2.low_end_phase_correlation < -0.15; }
        this.audio.addInsert('master', 'MS V3 Safety Guard', gPatch, 'v2_p3_guard');
        p3Actions.push('출력 안전 가드 (-1.0 dBTP)');
      }

      const trialBus={};
      let afterAudit = canFullSong ? await this.baseAi.runFullSongSafetyAudit({ includeTail: !!o.includeTail, trialBus }) : null;
      let m3 = this.baseAi.extractTelemetry();

      // Per-track envelope maxima need not coincide. Recheck the rendered mix after each trim.
      let headroomAccDb = 0;
      // Only try a faster limiter for a modest overrun near the requested loudness.
      // The full print, not the estimated compressor makeup, decides acceptance.
      const ceiling = this.audio.master.ceilingDbtp;
      const over = afterAudit?.truePeakDbtp - ceiling;
      const gap = targetLufs - afterAudit?.integrated_lufs;
      if (over > 0 && over <= 3 && gap >= -1 && gap <= 1 && this.audio.master.limiterOn !== false &&
          !this.audio.master.abBypass && !this.audio.master.inserts.some(i => i.domainId === 'v2_p3_headroom')) {
        const peakControlDb = Math.min(4, over + 2.5);
        const trimDb = Number((Math.min(0, gap) - peakControlDb * 0.55).toFixed(2));
        const patch = {trimDb, peakControlDb, ceilingDbtp: ceiling};
        const trial = await this.audio.inspectFullSongOutput({includeTail: !!o.includeTail, peakTrial: patch,trialBus});
        if (trial?.verdict === 'SAFE' && trial.truePeakDbtp <= ceiling &&
            Math.abs(trial.integrated_lufs - targetLufs) <= 0.5 &&
            Math.abs(trial.transient_punch_db - afterAudit.transient_punch_db) <= 0.25 &&
            !CORE.compareBeforeAfterMatched(afterAudit, trial, {ceilingDbtp: ceiling}).regressed) {
          this.audio.addInsert('master', 'MS V3 Peak Headroom', patch, 'v2_p3_headroom');
          headroomAccDb = trimDb;
          afterAudit = trial;
          trial.paramSig = this.audio.serializeParams();
          this.baseAi.lastSafetyAudit = trial;
          this.baseAi.lastSafetyParamSig = trial.paramSig;
          m3 = this.baseAi.extractTelemetry();
        }
      }
      delete trialBus.take;
      for (let hTry = 0; hTry < 2 && afterAudit && (afterAudit.verdict === 'OVERLOAD' || afterAudit.truePeakDbtp > this.audio.master.ceilingDbtp + 0.05); hTry++) {
        const peak = Number.isFinite(afterAudit.truePeakDbtp) ? afterAudit.truePeakDbtp
          : 20 * Math.log10(Math.max(1e-12, this.audio.scanTimelineEnvelope().envelopePeakLin || 1e-12));
        const excess = peak - (this.audio.master.ceilingDbtp ?? -1);
        // A limiter releases some gain reduction when its input is trimmed.
        const margin = hTry ? 0.6 : (this.audio.master.limiterOn !== false && afterAudit.verdict === 'OVERLOAD' ? 1.15 : 0.45);
        const stepTrim = -Math.min(hTry ? 4 : 8, Math.max(0.25, excess + margin));
        headroomAccDb = Number((headroomAccDb + stepTrim).toFixed(2));
        this.audio.addInsert('master', 'MS V3 Peak Headroom', { trimDb: headroomAccDb, ceilingDbtp: -1.0 }, 'v2_p3_headroom');
        afterAudit = await this.baseAi.runFullSongSafetyAudit({ includeTail: !!o.includeTail });
        m3 = this.baseAi.extractTelemetry();
      }
      if (headroomAccDb < 0) {
        p3Actions.push(`전곡 피크 정밀 헤드룸 보정 (${headroomAccDb} dB)`);
      }

      // Compute exact full-song LUFS-matched A/B trim
      if (beforeAudit && afterAudit && beforeAudit.integrated_lufs > -68 && afterAudit.integrated_lufs > -68) {
        const fullDelta = beforeAudit.integrated_lufs - afterAudit.integrated_lufs;
        this.audio.master.abTrimDb = Number(Math.max(-9, Math.min(9, fullDelta)).toFixed(2));
        this.audio.syncLiveParams();
        p3Actions.push(`전곡 동음량 A/B 잠금 (${this.audio.master.abTrimDb >= 0 ? '+' : ''}${this.audio.master.abTrimDb} dB)`);
      } else {
        this.audio.recomputeLufsAbTrim();
        p3Actions.push(`동음량 A/B 잠금 (${this.audio.master.abTrimDb >= 0 ? '+' : ''}${this.audio.master.abTrimDb} dB)`);
      }

      const cmpBefore = beforeAudit || m0;
      const cmpAfter = afterAudit || m3;
      const matchedComparison = CORE && typeof CORE.compareBeforeAfterMatched === 'function'
        ? CORE.compareBeforeAfterMatched(cmpBefore, cmpAfter, { ceilingDbtp: this.audio.master.ceilingDbtp })
        : null;

      let fullRolledBack = false;
      if (matchedComparison && matchedComparison.regressed) {
        this.audio.restoreParams(snapBeforeAll);
        if (beforeAudit) {
          this.baseAi.lastSafetyAudit = beforeAudit;
          this.baseAi.lastSafetyParamSig = this.audio.serializeParams();
        }
        fullRolledBack = true;
        p3Actions.push('전곡 검증 롤백 가드 발동: ' + matchedComparison.regressionReasonsKo.join(', '));
      }

      const finalMetric = fullRolledBack ? cmpBefore : cmpAfter;
      const p3 = this._makeSnapSummary('Pass 3 · 전곡 안전 · 동음량 검증', finalMetric, p3Actions, fullRolledBack);
      passes.push(p3);

      const elapsedSec = (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart) / 1000).toFixed(2);
      const trace = {
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        targetLufs,
        elapsedSec,
        preSnapId,
        preservedOriginal: fullRolledBack,
        fullSongRolledBack: fullRolledBack,
        health: health0,
        aiPreBakedProtected: isAiPreBaked,
        sections: secs,
        passes,
        fullSongAuditBefore: beforeAudit,
        fullSongAuditAfter: fullRolledBack ? beforeAudit : afterAudit,
        matchedComparison,
        verificationScope: afterAudit ? 'full_song_printMix' : 'representative_fast',
        verified: !fullRolledBack && (matchedComparison ? matchedComparison.safetyPassed : (p3.clip === 0 && p3.tp <= -0.95)),
      };
      this.lastIterativeTrace = trace;

      this.baseAi.lastReport = {
        mixReport: this._mixReport(trace),
        timestamp: trace.timestamp,
        target: 'autonomous_v3',
        targetLabel: 'ALL',
        pluginName: fullRolledBack
          ? `전곡 검증 롤백 보호 (${elapsedSec}초 · 원본 복구)`
          : `AI 정밀 3단계 수렴 (${elapsedSec}초 · ${afterAudit ? '전곡 검증' : '대표 검증'})`,
        preSnapId,
        elapsedSec,
        preservedOriginal: fullRolledBack,
        rolledBack: fullRolledBack,
        rollbackReasonKo: fullRolledBack && matchedComparison ? matchedComparison.regressionReasonsKo.join(' / ') : '',
        lufsMatchedAbTrimDb: this.audio.master.abTrimDb,
        verificationScope: trace.verificationScope,
        fullSongAuditBefore: beforeAudit,
        fullSongAuditAfter: trace.fullSongAuditAfter,
        matchedComparison,
        before: p0,
        after: p3,
        passes,
        verified: trace.verified,
      };
      emit(100, fullRolledBack ? '품질 저하 감지로 원본 자동 복구' : `AI 정밀 수렴 · 검증 완료 (${elapsedSec}s)`, '7/7', `LUFS ${p3.lufs} · TP ${p3.tp} dBTP · Punch ${p3.punch} dB · Clip ${p3.clip}`, p3);
      return trace;
    }

    // -----------------------------------------------------------------------
    // 3. COMPOUND MULTI-INTENT NATURAL-LANGUAGE COMMAND COMPILER
    // -----------------------------------------------------------------------
    protectRequest(text) {
      return /하지\s*마|지\s*말|지\s*마|그대로|유지|건드리|빼고|제외|않[게아고]|금지|\b(?:don't|do not|keep|without|except)\b/i.test(text)
          || /(?:^|[^\d.])0(?:\.0+)?\s*db\b/i.test(text);
    }

    parseCompoundIntents(rawText) {
      const text = (rawText || '').trim();
      if (this.protectRequest(text)) return [];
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
          const lift = /줄|낮|내려|내리|감소|lower/i.test(cl) ? -Math.abs(dbNum ?? 1) : (dbNum ?? 1.5);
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

    async executeCompoundCommand(userText, onProgress) {
      const emit = (pct, stage, step, detail) => {
        if (typeof onProgress === 'function') onProgress({ pct, stage, step, detail });
      };
      const yieldFrame = () => new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const fallback = setTimeout(finish, 48);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => setTimeout(() => { clearTimeout(fallback); finish(); }, 16));
        }
      });

      emit(8, '자연어 명령 구문 분석 중', '', userText);
      await yieldFrame();
      if(this.protectRequest(userText)) {
        return {user:userText,reply:'유지하거나 제외할 조건이 있어 자동 적용을 멈췄어요. 바꿀 트랙과 수치만 알려 주세요.'};
      }
      const intents = this.parseCompoundIntents(userText);
      if (!intents.length) {
        emit(45, 'AI 코파일럿 진단 응답 생성 중', '1/2', '17대 도메인 실측 데이터 참조');
        await yieldFrame();
        const res = await this.baseAi.askCopilot(userText);
        emit(100, 'AI 코파일럿 응답 완료', '2/2', '제안된 처방을 확인하세요');
        return res;
      }

      const totalSteps = intents.length + 2;
      emit(14, '명령 실행 전 원본 실측 중', `1/${totalSteps}`, `감지된 복합 명령 ${intents.length}건`);
      await yieldFrame();
      this.audio.saveSnapshot('AI 명령 직전 백업');
      const preSnapId = this.audio.snapshots[0].id;
      const before = this.baseAi.extractTelemetry();
      const executedLog = [];

      for (let idx = 0; idx < intents.length; idx++) {
        const it = intents[idx];
        const stepNum = idx + 2;
        const pct = Math.min(82, Math.round(18 + ((idx + 1) / intents.length) * 64));
        emit(pct, `복합 명령 처리 (${idx + 1}/${intents.length})`, `${stepNum}/${totalSteps}`, it.raw || it.type);
        await yieldFrame();
        if (it.type === 'autonomous_mix') {
          const tr = await this.runAutonomousIterativeMixAsync({ targetLufs: it.targetLufs }, onProgress);
          executedLog.push(`자율 3단계 믹스 완료 (${tr.elapsedSec}초, 목표 ${it.targetLufs} LUFS)`);
        } else if (it.type === 'chorus_auto') {
          const r = this.applySectionAutomation(null, it.liftDb, 0);
          executedLog.push(`코러스 구간 보컬 ${it.liftDb >= 0 ? '+' : ''}${it.liftDb} dB 다점 오토메이션 (${r ? r.points : 0}노드)`);
        } else if (it.type === 'eq_custom') {
          const g = this.baseAi.applyMsGuardrails({ eq: [{ type: 'peaking', freq: it.freq, q: 1.5, gainDb: it.gainDb }] });
          this.audio.addInsert('master', `MS NL EQ ${Math.round(it.freq)}Hz`, g.patch, 'nl_eq');
          executedLog.push(`${Math.round(it.freq)} Hz ${it.gainDb >= 0 ? '+' : ''}${it.gainDb} dB EQ 적용` + (g.guardrailNotes.length ? ` (${g.guardrailNotes[0]})` : ''));
        } else if (it.type === 'vocal_boost') {
          const vox = this.audio.tracks.find((t) => t.role === 'vocal');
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
          if (drm) {
            this.audio.addInsert(drm.id, 'MS NL Kick Punch', { eq: [{ type: 'peaking', freq: 85, q: 1.3, gainDb: it.gainDb }], satMode: 'tape', satDrive: 0.22 }, 'nl_kick');
            executedLog.push(`${drm.name} 85 Hz 펀치 +${it.gainDb} dB + 테이프 SAT`);
          }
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
          const pRes = this.runVocalPitchAction(false);
          executedLog.push(pRes.summary);
        } else if (it.type === 'target_lufs') {
          const cur = this.baseAi.extractTelemetry();
          const delta = Number(Math.max(-8, Math.min(8, it.targetLufs - cur.integrated_lufs)).toFixed(2));
          this.audio.master.trimDb = Number(Math.max(-12, Math.min(12, this.audio.master.trimDb + delta)).toFixed(2));
          this.audio.master.ceilingDbtp = -1.0;
          executedLog.push(`목표 음량 ${it.targetLufs} LUFS 정렬 (마스터 트림 ${delta >= 0 ? '+' : ''}${delta} dB · -1.0 dBTP 보호)`);
        }
      }

      emit(90, 'LUFS A/B 매칭 · 사후 재분석 중', `${totalSteps}/${totalSteps}`, '적용 전후 실측값 검증');
      await yieldFrame();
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
      emit(100, `복합 명령 ${executedLog.length}건 적용 완료`, `${totalSteps}/${totalSteps}`, `LUFS ${before.integrated_lufs} → ${after.integrated_lufs} · TP ${after.true_peak_dbtp} dBTP`);
      return entry;
    }

    // -----------------------------------------------------------------------
    // 4. Vocal Pitch Analyze & Scale Pitch Correction Action
    // -----------------------------------------------------------------------
    runVocalPitchAction(applyFix, rootKey, scaleType) {
      const PL = root.MS_PITCH_LYRIC;
      const vox = this.audio.tracks.find((t) => t.role === 'vocal');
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
    mixSignature,
    MSAIEngineV2,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
