/**
 * MASTER STUDIO Next-Gen AI DAW — AI Engine V2 UI Controller
 * Wires:
 *   - 3-Pass Autonomous Self-Verifying AI Mix Loop + Pass-by-Pass Convergence Log + 1-Click Revert
 *   - Song Section Pills (INTRO / VERSE / CHORUS / OUTRO) + Auto Chorus Multi-Point Gain Automation
 *   - Compound Multi-Intent Korean/English Natural-Language Console Chat + 1-Click Command Undo
 *   - Vocal AI Tab: Real YIN Pitch Deviation Curve Canvas (±50c) + Scale Pitch Correction + Vocal Phrase Slicer + Opt-In Local Whisper
 *   - Enhanced Cmd+R Report with Pass-by-Pass Convergence Table
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  const V2 = window.MS_AI_V2;
  const PL = window.MS_PITCH_LYRIC;
  if (!QA || !V2) return;

  const { engine, ai } = QA;
  const aiV2 = new V2.MSAIEngineV2(engine, ai);
  const $ = (id) => document.getElementById(id);

  let lastV2SnapId = null;
  let aiBusy = false;
  let aiHideTimer = 0;

  const yieldUiFrame = () => new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const fallback = setTimeout(finish, 48);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(() => { clearTimeout(fallback); finish(); }, 16));
    }
  });

  // -------------------------------------------------------------------------
  // 0. Unified AI Copilot Progress Controller (Visible Across All AI Actions)
  // -------------------------------------------------------------------------
  const aiProgress = {
    start(stage, step, detail) {
      clearTimeout(aiHideTimer);
      aiBusy = true;
      this.update(4, stage || 'AI 코파일럿 실행 중...', step || '', detail || '');
      if ($('btnAutonomousMix')) $('btnAutonomousMix').disabled = true;
      if ($('btnAiSend')) $('btnAiSend').disabled = true;
    },
    update(pct, stage, step, detail) {
      const wrap = $('aiProgressWrap');
      if (!wrap) return;
      const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
      wrap.classList.remove('done', 'error');
      wrap.classList.add('active');
      if ($('aiProgStage') && stage !== undefined) $('aiProgStage').textContent = stage;
      if ($('aiProgStep') && step !== undefined) $('aiProgStep').textContent = step;
      if ($('aiProgPct')) $('aiProgPct').textContent = `${p}%`;
      if ($('aiProgFill')) $('aiProgFill').style.width = `${p}%`;
      if ($('aiProgBarAria')) $('aiProgBarAria').setAttribute('aria-valuenow', String(p));
      if ($('aiProgDetail') && detail !== undefined) $('aiProgDetail').textContent = detail;
    },
    finish(stage, detail, isError) {
      aiBusy = false;
      const wrap = $('aiProgressWrap');
      if (wrap) {
        wrap.classList.remove('active', 'done', 'error');
        wrap.classList.add(isError ? 'error' : 'done');
        if ($('aiProgStage')) $('aiProgStage').textContent = stage || (isError ? '실행 중 오류 발생' : 'AI 적용 및 검증 완료');
        if ($('aiProgPct')) $('aiProgPct').textContent = isError ? 'ERR' : '100%';
        if ($('aiProgFill')) $('aiProgFill').style.width = '100%';
        if ($('aiProgBarAria')) $('aiProgBarAria').setAttribute('aria-valuenow', '100');
        if ($('aiProgDetail') && detail !== undefined) $('aiProgDetail').textContent = detail;
      }
      if ($('btnAutonomousMix')) {
        $('btnAutonomousMix').disabled = false;
        $('btnAutonomousMix').textContent = '3단계 자율 수렴 실행';
      }
      if ($('btnAiSend')) {
        $('btnAiSend').disabled = false;
        $('btnAiSend').textContent = '실행';
      }
      clearTimeout(aiHideTimer);
      aiHideTimer = setTimeout(() => {
        if (!aiBusy && $('aiProgressWrap')) {
          $('aiProgressWrap').classList.remove('active', 'done', 'error');
        }
      }, 5000);
    },
    async runTask(title, detail, workFn) {
      if (aiBusy) return null;
      this.start(title, '1/2', detail || '오디오 실측 및 DSP 처방 준비 중...');
      await yieldUiFrame();
      try {
        this.update(45, title, '1/2', 'DSP 파라미터 적용 · LUFS/위상 사후 검증 중...');
        await yieldUiFrame();
        const res = await workFn();
        if ($('aiProgStep')) $('aiProgStep').textContent = '2/2';
        this.finish(`${title} 완료`, typeof res === 'string' ? res : '사후 실측 검증 통과', false);
        return res;
      } catch (err) {
        this.finish(`${title} 실패`, err && err.message ? err.message : '오류가 발생했습니다.', true);
        throw err;
      }
    },
    isBusy() { return aiBusy; },
  };
  QA.aiProgress = aiProgress;

  // -------------------------------------------------------------------------
  // 1. Song Section Detection & Pills + Auto Chorus Automation
  // -------------------------------------------------------------------------
  function renderSectionPills() {
    const box = $('sectionPills');
    if (!box) return;
    if (!engine.tracks.length) {
      box.innerHTML = '<span style="font-size:9.5px;color:var(--tx-3);">음원 로드 시 구간 자동 감지</span>';
      return;
    }
    const secs = aiV2.detectSections();
    box.innerHTML = '';
    for (const s of secs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sec-pill' + (s.label === 'CHORUS' ? ' chorus' : '');
      b.textContent = `${s.label} ${s.start.toFixed(0)}-${s.end.toFixed(0)}s`;
      b.title = `클릭하여 ${s.label} 구간(${s.start}s)으로 이동 · 평균 ${s.avgDb} dBFS`;
      b.onclick = () => {
        engine.seek(s.start);
        QA.showToast(`${s.label} 구간 (${s.start}s)으로 이동했어요.`);
      };
      box.appendChild(b);
    }
  }

  if ($('btnChorusAuto')) {
    $('btnChorusAuto').onclick = async () => {
      if (!engine.tracks.length) { QA.showToast('먼저 음원(+ 음원)이나 가상악기를 추가해 주세요.'); return; }
      if (aiBusy) return;
      await aiProgress.runTask('코러스 자동 오토메이션', '곡 에너지 구간 분석 및 다점 게인 곡선 생성', async () => {
        const res = aiV2.applySectionAutomation(null, 1.2, -0.25);
        if (!res) return '기존 편집을 유지했어요. 추가로 보정할 구간이 없어요.';
        QA.refreshAllDiagnostics();
        QA.showToast(`✦ ${res.trackName} 코러스 +1.2 dB 다점 오토메이션 적용 (${res.points}노드)`);
        return `${res.trackName} · +1.2 dB (${res.points}노드 적용)`;
      });
    };
  }

  // -------------------------------------------------------------------------
  // 2. 3-Pass Autonomous Iterative AI Mix Loop + Convergence Trace
  // -------------------------------------------------------------------------
  function passRowHtml(p) {
    const punchTxt = p.punch !== undefined ? ` | Pn${p.punch}` : '';
    return `
      <div class="v2-pass-row ${p.rolledBack ? 'rb' : 'ok'}">
        <span>${p.label}</span>
        <span>${p.lufs}LU | ${p.tp}TP${punchTxt}</span>
      </div>
    `;
  }

  function renderTraceLog(trace) {
    const el = $('v2TraceLog');
    if (!el || !trace) return;
    el.innerHTML = trace.passes.map(passRowHtml).join('');
    if(ai.lastReport?.mixReport) {
      const open=document.createElement('button');
      open.type='button';
      open.className='btn';
      open.textContent=QA.ui.lang==='en'?'View mix report':'믹싱 리포트 보기';
      open.onclick=()=>QA.openReportModal();
      el.append(open);
    }
  }

  if ($('btnAutonomousMix')) {
    $('btnAutonomousMix').onclick = async () => {
      if (!engine.tracks.length) { QA.showToast('먼저 음원(+ 음원)이나 가상악기를 추가해 주세요.'); return; }
      if (aiBusy) return;
      const btn = $('btnAutonomousMix');
      const traceEl = $('v2TraceLog');
      if (traceEl) traceEl.innerHTML = '';
      const tgt = parseFloat($('selAiTargetLufs')?.value || '-14');

      aiProgress.start('자율 3단계 AI 수렴 시작...', '1/7', `목표 ${tgt} LUFS · True Peak -1.0 dBTP`);
      btn.textContent = '실행 중... 5%';
      try {
        const trace = await aiV2.runAutonomousIterativeMixAsync({ targetLufs: tgt }, (ev) => {
          aiProgress.update(ev.pct, ev.stage, ev.step, ev.detail);
          btn.textContent = `수렴 실행 중... ${Math.round(ev.pct)}%`;
          if (ev.pass && traceEl) {
            traceEl.insertAdjacentHTML('beforeend', passRowHtml(ev.pass));
          }
        });
        lastV2SnapId = trace.preSnapId;
        if ($('btnRevertV2Mix')) $('btnRevertV2Mix').disabled = false;
        renderTraceLog(trace);
        renderSectionPills();
        if (engine.playing) engine.restartPlayback();
        QA.renderTrackHeaders();
        QA.renderMixer();
        QA.renderInserts();
        QA.refreshAllDiagnostics(true);
        const fin = trace.passes[trace.passes.length - 1];
        if (trace.preservedOriginal && !trace.fullSongRolledBack) {
          aiProgress.finish(`원음 유지 권장 (${trace.elapsedSec}초)`, '밸런스·타격감·출력 안전 — 불필요 보정 0건', false);
          QA.showToast('원곡 밸런스·타격감이 이미 안정적이어서 불필요한 자동 보정을 생략했어요.');
        } else if (trace.fullSongRolledBack) {
          aiProgress.finish('전곡 검증 롤백 보호 완료', '품질 저하가 감지되어 직전 원본을 유지했어요', false);
          QA.showToast('전곡 출력/타격감 저하가 감지되어 원본으로 자동 복구했어요.');
        } else {
          aiProgress.finish(`AI 정밀 수렴 · 검증 완료 (${trace.elapsedSec}초)`, `LUFS ${fin.lufs} · TP ${fin.tp} dBTP · Punch ${fin.punch ?? 0} dB · Clip ${fin.clip}`, false);
          QA.showToast(`✦ AI 정밀 수렴 완료 (${trace.elapsedSec}초) · LUFS ${fin.lufs} · TP ${fin.tp} dBTP · Clip ${fin.clip}`);
        }
      } catch (err) {
        aiProgress.finish('자율 3단계 실행 오류', err && err.message ? err.message : '알 수 없는 오류', true);
      }
    };
  }

  if ($('btnRevertV2Mix')) {
    $('btnRevertV2Mix').onclick = () => {
      if (lastV2SnapId && engine.loadSnapshot(lastV2SnapId)) {
        if (engine.playing) engine.restartPlayback();
        QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts(); QA.refreshAllDiagnostics();
        if ($('v2TraceLog')) $('v2TraceLog').innerHTML = '<div style="color:var(--teal);">직전 원본 상태로 100% 원복되었습니다.</div>';
        QA.showToast('자율 AI 믹스 직전 상태로 복구했어요.');
      }
    };
  }

  // -------------------------------------------------------------------------
  // 3. Compound Natural-Language Multi-Command Console Override
  // -------------------------------------------------------------------------
  async function handleV2Chat(customPrompt) {
    const inp = $('aiChatInput');
    const txt = (customPrompt !== undefined ? customPrompt : (inp ? inp.value : '')).trim();
    if (!txt || aiBusy) return;
    if (!engine.tracks.length) { QA.showToast('먼저 음원(+ 음원)이나 가상악기를 추가해 주세요.'); return; }
    if (inp && customPrompt === undefined) inp.value = '';

    const sendBtn = $('btnAiSend');
    aiProgress.start('AI 코파일럿 명령 실행 중...', '', txt);
    if (sendBtn) sendBtn.textContent = '...';

    let entry = null;
    try {
      entry = await aiV2.executeCompoundCommand(txt, (ev) => {
        aiProgress.update(ev.pct, ev.stage, ev.step, ev.detail);
        if (sendBtn) sendBtn.textContent = `${Math.round(ev.pct)}%`;
      });
    } catch (err) {
      aiProgress.finish('AI 명령 실행 오류', err && err.message ? err.message : '오류 발생', true);
      return;
    }

    QA.renderTrackHeaders();
    QA.renderMixer();
    QA.renderInserts();
    QA.refreshAllDiagnostics(true);
    renderSectionPills();
    drawPitchCurve();
    aiProgress.finish('AI 명령 실행 · 검증 완료', entry && entry.after ? `LUFS ${entry.after.integrated_lufs} · TP ${entry.after.true_peak_dbtp} dBTP` : '응답 완료', false);

    const log = $('aiChatLog');
    if (log) {
      const b = document.createElement('div');
      b.className = 'chat-bubble ai';
      const question=document.createElement('div'),answer=document.createElement('div');
      question.style.cssText='color:var(--tx-3);font-size:10px;margin-bottom:2px';
      question.textContent=entry.user; answer.style.whiteSpace='pre-line';answer.textContent=entry.reply;
      b.append(question,answer);
      if (entry.preSnapId) {
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button'; undoBtn.className = 'btn'; undoBtn.style.marginTop = '5px';
        undoBtn.textContent = '↩ 이 복합 명령 1클릭 원복';
        undoBtn.onclick = () => {
          if (engine.loadSnapshot(entry.preSnapId)) {
            if (engine.playing) engine.restartPlayback();
            QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts(); QA.refreshAllDiagnostics();
            QA.showToast('복합 명령 직전 상태로 복구했어요.');
          }
        };
        b.appendChild(undoBtn);
      }
      log.prepend(b);
    }
  }

  if ($('btnAiSend')) $('btnAiSend').onclick = () => handleV2Chat();
  if ($('aiChatInput')) $('aiChatInput').onkeydown = (e) => { if (e.key === 'Enter') handleV2Chat(); };
  document.querySelectorAll('#nlExampleChips button').forEach((b) => {
    b.onclick = () => handleV2Chat(b.dataset.nl);
  });

  // -------------------------------------------------------------------------
  // 4. Vocal AI Tab — YIN Pitch Curve Canvas & On-Device Lyric Pipeline
  // -------------------------------------------------------------------------
  function drawPitchCurve() {
    const canvas = $('pitchCurveCanvas');
    if (!canvas) return;
    const w = canvas.clientWidth || 540, h = canvas.clientHeight || 165;
    if (w < 20 || h < 20) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(0, 0, w, h);

    // Safe Zone (±18 cents green band)
    const centsToY = (c) => h / 2 - (Math.max(-55, Math.min(55, c)) / 55) * (h * 0.44);
    const yTopSafe = centsToY(18), yBotSafe = centsToY(-18);
    ctx.fillStyle = 'rgba(92, 214, 141, 0.09)';
    ctx.fillRect(0, yTopSafe, w, yBotSafe - yTopSafe);
    ctx.strokeStyle = 'rgba(232, 184, 86, 0.35)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    ctx.fillStyle = '#6f7c91'; ctx.font = '9px monospace';
    ctx.fillText('+50c', 4, 12);
    ctx.fillText('0c', 4, h / 2 - 3);
    ctx.fillText('-50c', 4, h - 5);

    const rep = aiV2.lastPitchReport;
    if (!rep || !rep.frames.length) {
      ctx.fillStyle = '#8b96a9'; ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(document.body.dataset.lang==='en'?'Choose Analyze pitch (YIN) to measure the vocal pitch curve.':'[피치 진단 (YIN)]을 눌러 보컬 음정 곡선을 실측하세요', w / 2, h / 2 + 4);
      return;
    }

    const dur = Math.max(1, engine.duration);
    for (const f of rep.frames) {
      const x = 28 + (f.t / dur) * (w - 36);
      const y = centsToY(f.cents);
      ctx.fillStyle = f.isOff ? '#f06578' : '#38d9c8';
      ctx.beginPath(); ctx.arc(x, y, f.isOff ? 3.2 : 2.2, 0, Math.PI * 2); ctx.fill();
    }
    if ($('pitchSummaryBadge')) {
      $('pitchSummaryBadge').textContent = `${rep.root_key} ${rep.scale} · 평균 ±${rep.avg_abs_cents}c · 이탈 ${rep.off_regions.length}곳`;
    }
  }

  if ($('btnPitchScan')) {
    $('btnPitchScan').onclick = () => {
      const rk = parseInt($('selPitchKey')?.value || '0', 10);
      const sc = $('selPitchScale')?.value || 'major';
      const r = aiV2.runVocalPitchAction(false, rk, sc);
      drawPitchCurve();
      QA.showToast(r.summary);
    };
  }
  if ($('btnPitchFix')) {
    $('btnPitchFix').onclick = () => {
      const rk = parseInt($('selPitchKey')?.value || '0', 10);
      const sc = $('selPitchScale')?.value || 'major';
      const r = aiV2.runVocalPitchAction(true, rk, sc);
      QA.buildWaveCache();
      QA.refreshAllDiagnostics();
      drawPitchCurve();
      QA.showToast(r.summary);
    };
  }

  if ($('btnVocalSlice')) {
    $('btnVocalSlice').onclick = () => {
      const vox = engine.tracks.find((t) => t.role === 'vocal') || engine.getTrack(engine.selectedTrackId);
      if (!PL || !vox) return;
      const phrases = PL.sliceVocalPhrases(vox.buffers[0], vox.buffers[1], engine.sampleRate);
      if (phrases.length) {
        engine.lyrics = phrases;
        if (window.MS_PRO_UI) window.MS_PRO_UI.renderLyricChips();
        if ($('whisperStatus')) $('whisperStatus').textContent = `완료: ${vox.name}에서 보컬 발성 구간 ${phrases.length}개를 가사 띠에 자동 배치했어요. (더블클릭 편집)`;
        QA.showToast(`보컬 구간 ${phrases.length}개 자동 분할 완료`);
      }
    };
  }

  if ($('btnLocalWhisper')) {
    $('btnLocalWhisper').onclick = async () => {
      const vox = engine.tracks.find((t) => t.role === 'vocal') || engine.getTrack(engine.selectedTrackId);
      if (!PL || !vox) return;
      const st = $('whisperStatus');
      try {
        const res = await PL.runOnDemandLocalWhisper(vox.buffers[0], vox.buffers[1], engine.sampleRate, (msg) => {
          if (st) st.textContent = msg;
        });
        if (res.length) {
          engine.lyrics = res;
          if (window.MS_PRO_UI) window.MS_PRO_UI.renderLyricChips();
          if (st) st.textContent = `로컬 Whisper 완료: ${res.length}개 가사 구간 추출 (서버 전송 0건)`;
          QA.showToast(`로컬 Whisper 가사 ${res.length}줄 추출 완료`);
        } else if (st) {
          st.textContent = '음성 언어가 감지되지 않았습니다 (신스 데모 대신 실제 보컬 녹음을 불러와 보세요).';
        }
      } catch (err) {
        if (st) st.textContent = '오프라인/모델 로드 제한으로 즉시 실행 가능한 [보컬 구간 자동 분할]을 사용해 주세요.';
      }
    };
  }

  // Upgrade Cmd+R Report button to include Pass-by-Pass V2 Convergence Table if available
  const origReportClick = $('btnReport')?.onclick;
  if ($('btnReport')) {
    $('btnReport').onclick = () => {
      if (origReportClick) origReportClick();
      const rep = ai.lastReport;
      if (rep && !rep.mixReport && Array.isArray(rep.passes) && $('reportModalBody')) {
        const tbl = document.createElement('div');
        tbl.className = 'studio-card ok';
        tbl.innerHTML = `
          <strong style="color:var(--gold);">AI ENGINEER V3 — 단계별 수렴 · 원음 보호 이력</strong>
          <table class="data-tbl num" style="margin-top:4px;">
            <thead><tr><th>단계</th><th>LUFS</th><th>TP (dBTP)</th><th>Punch (dB)</th><th>Low Phase</th><th>Clip</th><th>상태</th></tr></thead>
            <tbody>
              ${rep.passes.map((p) => `<tr><td>${p.label}</td><td>${p.lufs}</td><td>${p.tp}</td><td>${p.punch ?? '--'}</td><td>${p.lowPhase}</td><td>${p.clip}</td><td>${p.rolledBack ? '롤백 보호' : 'PASS'}</td></tr>`).join('')}
            </tbody>
          </table>
        `;
        $('reportModalBody').prepend(tbl);
      }
    };
  }

  // Redraw pitch canvas when Vocal AI tab opens
  document.querySelectorAll('[data-btab="vocalai"]').forEach((b) => {
    b.addEventListener('click', () => setTimeout(drawPitchCurve, 30));
  });

  window.MS_AI_V2_UI = { aiV2, aiProgress, renderSectionPills, drawPitchCurve, handleV2Chat };
  renderSectionPills();
})();
