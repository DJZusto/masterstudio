/**
 * MASTER STUDIO — MARS-01 Real-Time Ear-Equipped Studio Companion (Concept A)
 * Matte Dark-Titanium Desktop Studio Robot with:
 *   - BPM-Synced Groove Head Bob & Live Audio-Reactive 8-Bar Waveform Eyes
 *   - 5 Live States: idle | groove | thinking | alert | verified (w/ Thumbs-Up!)
 *   - Real-Time Telemetry Coaching Speech Bubble with 1-Click Reversible DSP Actions
 *   - Free Drag Positioning, Topbar/Inspector ON/OFF Toggle, Zero Idle CPU
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  if (!QA) return;
  const { engine, ai, ui } = QA;
  const $ = (id) => document.getElementById(id);

  const PREF_KEY = 'ms_daw_mars_pref_v2';
  let pref = { visible: false, mutedCoach: false };
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
    if (saved && typeof saved === 'object') pref = Object.assign(pref, saved);
  } catch (_) {}

  function savePref() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (_) {}
  }

  const state = {
    mood: 'idle',          // idle | groove | thinking | alert | verified
    moodHoldUntil: 0,
    bubbleOpen: false,
    bubbleAction: null,
    lastCoachAt: 0,
    lastTipRuleId: '',
    dragging: false,
    moved: false,
    posX: null,
    posY: null,
    rafId: 0,
    frame: 0,
  };

  // Build Floating MARS-01 Studio Robot Dock
  const host = $('timelineWrap') || document.body;
  const dock = document.createElement('div');
  dock.id = 'marsDock';
  dock.className = 'mars-dock';
  dock.dataset.mood = 'idle';
  dock.setAttribute('aria-label', 'MARS-01 실시간 AI 스튜디오 어시스턴트');

  dock.innerHTML = `
    <div class="mars-bubble" id="marsBubble" role="status" aria-live="polite">
      <div class="mars-bubble-hdr">
        <span class="mars-name"><i class="mars-dot"></i>MARS-01</span>
        <button type="button" class="mars-x" id="btnMarsBubbleClose" title="말풍선 닫기">×</button>
      </div>
      <div class="mars-bubble-msg" id="marsBubbleMsg">안녕하세요! 음원을 올리면 실시간으로 듣고 믹싱을 도와드릴게요.</div>
      <div class="mars-bubble-acts" id="marsBubbleActs"></div>
    </div>
    <button type="button" class="mars-avatar-btn" id="btnMarsAvatar" title="MARS-01 (클릭: 퀵 코칭 · 드래그: 위치 이동)">
      <svg class="mars-svg" viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="mTiGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#585f6d"/>
            <stop offset="48%" stop-color="#313640"/>
            <stop offset="100%" stop-color="#1b1e25"/>
          </linearGradient>
          <linearGradient id="mHeadBand" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#3e4450"/>
            <stop offset="50%" stop-color="#6e7687"/>
            <stop offset="100%" stop-color="#3e4450"/>
          </linearGradient>
          <linearGradient id="mVisorGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#181c26"/>
            <stop offset="100%" stop-color="#07090d"/>
          </linearGradient>
        </defs>
        <ellipse cx="90" cy="166" rx="34" ry="6" fill="rgba(0,0,0,0.48)" class="mars-shadow"/>
        <g class="mars-body-anim">
          <!-- Headphones Arch -->
          <path d="M35 84 C35 30, 145 30, 145 84" fill="none" stroke="url(#mHeadBand)" stroke-width="8.5" stroke-linecap="round"/>
          <path d="M40 82 C40 36, 140 36, 140 82" fill="none" stroke="#22252d" stroke-width="3.6" stroke-linecap="round"/>
          <!-- Brushed Steel Earcups -->
          <rect x="23" y="66" width="15" height="34" rx="6.5" fill="url(#mTiGrad)" stroke="#70788a" stroke-width="1.4"/>
          <rect x="142" y="66" width="15" height="34" rx="6.5" fill="url(#mTiGrad)" stroke="#70788a" stroke-width="1.4"/>
          <rect x="28" y="74" width="3" height="18" rx="1.5" class="mars-led"/>
          <rect x="149" y="74" width="3" height="18" rx="1.5" class="mars-led"/>
          <!-- Matte Titanium Head Shell -->
          <rect x="38" y="45" width="104" height="74" rx="25" fill="url(#mTiGrad)" stroke="#727b8d" stroke-width="1.4"/>
          <!-- Subtle Top Specular Edge -->
          <path d="M58 49 H122" stroke="rgba(255,255,255,0.22)" stroke-width="1.5" stroke-linecap="round"/>
          <!-- Flush Obsidian Glass Visor -->
          <rect x="49" y="55" width="82" height="54" rx="16" fill="url(#mVisorGrad)" stroke="#303644" stroke-width="1.4"/>

          <!-- FACE 1: IDLE / GROOVE / THINKING (Live 8-Bar Audio-Reactive Waveform Eyes + VU Smile) -->
          <g class="mars-face mars-face-wave" id="marsFaceWave">
            <rect class="m-bar" data-bi="0" x="60" y="78" width="3.2" height="10" rx="1.5"/>
            <rect class="m-bar" data-bi="1" x="66" y="72" width="3.2" height="22" rx="1.5"/>
            <rect class="m-bar" data-bi="2" x="72" y="75" width="3.2" height="16" rx="1.5"/>
            <rect class="m-bar" data-bi="3" x="78" y="79" width="3.2" height="8" rx="1.5"/>
            <rect class="m-bar" data-bi="4" x="99" y="79" width="3.2" height="8" rx="1.5"/>
            <rect class="m-bar" data-bi="5" x="105" y="75" width="3.2" height="16" rx="1.5"/>
            <rect class="m-bar" data-bi="6" x="111" y="72" width="3.2" height="22" rx="1.5"/>
            <rect class="m-bar" data-bi="7" x="117" y="78" width="3.2" height="10" rx="1.5"/>
            <!-- Warm Amber VU Smile -->
            <path d="M79 99 Q90 105.5 101 99" fill="none" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="2.8 2.2"/>
          </g>

          <!-- FACE 2: ALERT (Sharp Amber Clipping/Phase Waveform Spikes) -->
          <g class="mars-face mars-face-alert">
            <polyline points="58,83 64,83 67,69 71,95 75,74 79,83 84,83" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <polyline points="96,83 101,83 105,74 109,95 113,69 116,83 122,83" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <line x1="81" y1="99" x2="99" y2="99" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round"/>
          </g>

          <!-- FACE 3: VERIFIED (Emerald Happy Curved Eyes + Checkmark Smile) -->
          <g class="mars-face mars-face-ok">
            <path d="M61 84 Q70 73 79 84" fill="none" stroke="#34d399" stroke-width="3.2" stroke-linecap="round"/>
            <path d="M101 84 Q110 73 119 84" fill="none" stroke="#34d399" stroke-width="3.2" stroke-linecap="round"/>
            <path d="M84 96 L89 101 L98 92" fill="none" stroke="#34d399" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>
          </g>

          <!-- Compact Floating Hover Torso + Articulated Mini Arms -->
          <rect x="61" y="123" width="58" height="33" rx="14" fill="url(#mTiGrad)" stroke="#626a7a" stroke-width="1.3"/>
          <rect x="77" y="133" width="26" height="5.5" rx="2.7" fill="#12151b"/>
          <rect x="79" y="134.5" width="14" height="2.6" rx="1.3" class="mars-led" id="marsChestLed"/>
          <!-- Left Arm (Normal vs Verified Thumbs-Up!) -->
          <g class="mars-arm-l">
            <rect x="48" y="126" width="10" height="22" rx="5" fill="url(#mTiGrad)" stroke="#626a7a" stroke-width="1.2"/>
          </g>
          <g class="mars-arm-thumb">
            <path d="M55 135 Q41 132 41 118" fill="none" stroke="#4f5664" stroke-width="7.5" stroke-linecap="round"/>
            <circle cx="41" cy="115" r="5" fill="#5e6676" stroke="#858fa3" stroke-width="1.1"/>
            <line x1="41" y1="112" x2="41" y2="105" stroke="#34d399" stroke-width="3.2" stroke-linecap="round"/>
          </g>
          <!-- Right Arm -->
          <rect x="122" y="126" width="10" height="22" rx="5" fill="url(#mTiGrad)" stroke="#626a7a" stroke-width="1.2"/>
        </g>
      </svg>
      <span class="mars-badge-pill">MARS</span>
    </button>
  `;
  host.appendChild(dock);

  const bubble = $('marsBubble');
  const bubbleMsg = $('marsBubbleMsg');
  const bubbleActs = $('marsBubbleActs');
  const avatarBtn = $('btnMarsAvatar');
  const bars = Array.from(dock.querySelectorAll('.m-bar'));

  function setVisible(v) {
    pref.visible = !!v;
    dock.classList.toggle('hidden', !pref.visible);
    if ($('btnMarsToggle')) {
      $('btnMarsToggle').classList.toggle('active', pref.visible);
      $('btnMarsToggle').classList.toggle('on', pref.visible);
    }
    if ($('chkMarsPref')) {
      $('chkMarsPref').checked = pref.visible;
    }
    savePref();
    if (pref.visible && !state.rafId) {
      state.rafId = requestAnimationFrame(tick);
    } else if (!pref.visible && state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  function setMood(mood, holdMs) {
    state.mood = mood;
    state.moodHoldUntil = holdMs ? Date.now() + holdMs : 0;
    dock.dataset.mood = mood;
    const beatSec = Math.max(0.28, Math.min(0.85, 60 / (engine.bpm || 120)));
    dock.style.setProperty('--mars-beat', beatSec.toFixed(3) + 's');
  }

  function say(message, actions, mood, holdMs) {
    if (!pref.visible) return;
    if (mood) setMood(mood, holdMs || 4500);
    if (bubbleMsg) bubbleMsg.textContent = message;
    if (bubbleActs) {
      bubbleActs.innerHTML = '';
      (actions || []).forEach((act) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini-btn ' + (act.primary ? 'ai' : '');
        b.textContent = act.label;
        b.onclick = (e) => {
          e.stopPropagation();
          if (typeof act.onClick === 'function') act.onClick();
        };
        bubbleActs.appendChild(b);
      });
    }
    state.bubbleOpen = true;
    bubble.classList.add('open');
    clampDockToHost();
  }

  function closeBubble() {
    state.bubbleOpen = false;
    bubble.classList.remove('open');
  }

  if ($('btnMarsBubbleClose')) {
    $('btnMarsBubbleClose').onclick = (e) => {
      e.stopPropagation();
      closeBubble();
    };
  }

  // Click MARS-01 -> Smart Contextual Quick Menu & Real-Time Diagnosis
  function openSmartCoachMenu() {
    if (!engine.tracks.length) {
      say(
        '음원 파일(WAV/MP3)을 타임라인에 드롭하시면 제가 바로 듣고 믹싱을 도와드릴게요!',
        [
          { label: '+ 음원 불러오기', primary: true, onClick: () => $('audioFileInput')?.click() },
          { label: '가상악기 열기', onClick: () => { document.querySelector('[data-btab="synth"]')?.click(); closeBubble(); } },
        ],
        'idle',
        0
      );
      return;
    }

    const m = ai.lastTelemetry;
    const topFind = (ai.lastDiagnostics || [])[0];
    if (topFind) {
      const mLine = m ? ` (현재 ${m.integrated_lufs.toFixed(1)} LUFS · TP ${m.true_peak_dbtp.toFixed(2)} dBTP)` : '';
      say(
        `${topFind.symptomKo}${mLine} — 바로 정리해볼까요?`,
        [
          {
            label: '1클릭 적용',
            primary: true,
            onClick: async () => {
              const doFix = () => {
                const rep = ai.applyAndVerify('master', topFind.pluginName, topFind.patch, 'diag_' + topFind.ruleId);
                if (engine.playing) engine.restartPlayback();
                QA.renderInserts(); QA.renderInspector(); QA.renderMixer(); QA.refreshAllDiagnostics(true);
                say(`적용 및 검증 완료! TP ${rep.after.tp} dBTP · 클리핑 ${rep.after.clip}`, [
                  { label: 'A/B 비교', primary: true, onClick: () => $('btnAbLufs')?.click() },
                  { label: '리포트', onClick: () => $('btnReport')?.click() },
                ], 'verified', 5000);
                return `TP ${rep.after.tp} dBTP · Clip ${rep.after.clip}`;
              };
              if (QA.aiProgress) {
                await QA.aiProgress.runTask(`MARS: ${topFind.pluginName.replace(/^MS\s+/i, '')}`, topFind.symptomKo, doFix);
              } else {
                doFix();
              }
            },
          },
          {
            label: '3단계 자율 믹스',
            onClick: () => { closeBubble(); $('btnAutonomousMix')?.click(); },
          },
          {
            label: 'A/B 비교',
            onClick: () => $('btnAbLufs')?.click(),
          },
        ],
        topFind.severity === 'critical' ? 'alert' : 'groove',
        5000
      );
    } else {
      const mLine = m ? `LUFS ${m.integrated_lufs.toFixed(1)} · TP ${m.true_peak_dbtp.toFixed(2)} dBTP · 저역 위상 ${m.low_end_phase_correlation >= 0 ? '+' : ''}${m.low_end_phase_correlation.toFixed(2)}` : '밸런스가 안정적이에요!';
      say(
        `전 대역 안전 범위예요! ${mLine}`,
        [
          { label: '3단계 자율 믹스', primary: true, onClick: () => { closeBubble(); $('btnAutonomousMix')?.click(); } },
          { label: '마스터링 보내기 ↗', onClick: () => $('btnGoMastering')?.click() },
          { label: '귀 휴식 게임', onClick: () => { closeBubble(); $('btnBreakoutOpen')?.click(); } },
        ],
        'verified',
        4500
      );
    }
  }

  // Smooth Drag Positioning + Real-Bounds Clamping (Zero Overflow w/ Open Bubble!)
  function clampDockToHost() {
    if (state.posX === null || state.posY === null) return;
    const parentRect = host.getBoundingClientRect();
    const dw = dock.offsetWidth || 68;
    const dh = dock.offsetHeight || 72;
    const maxX = Math.max(8, parentRect.width - dw - 8);
    const maxY = Math.max(46, parentRect.height - dh - 8);
    state.posX = Math.max(8, Math.min(maxX, state.posX));
    state.posY = Math.max(46, Math.min(maxY, state.posY));
    dock.style.left = state.posX + 'px';
    dock.style.top = state.posY + 'px';
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  }

  let dragOffX = 0, dragOffY = 0;
  avatarBtn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    state.dragging = true;
    state.moved = false;
    const rect = dock.getBoundingClientRect();
    dragOffX = e.clientX - rect.left;
    dragOffY = e.clientY - rect.top;
    avatarBtn.setPointerCapture(e.pointerId);
  });
  avatarBtn.addEventListener('pointermove', (e) => {
    if (!state.dragging) return;
    const parentRect = host.getBoundingClientRect();
    const dw = dock.offsetWidth || 68;
    const dh = dock.offsetHeight || 72;
    const maxX = Math.max(8, parentRect.width - dw - 8);
    const maxY = Math.max(46, parentRect.height - dh - 8);
    const nx = Math.max(8, Math.min(maxX, e.clientX - parentRect.left - dragOffX));
    const ny = Math.max(46, Math.min(maxY, e.clientY - parentRect.top - dragOffY));
    if (Math.abs(nx - (state.posX ?? nx)) > 2 || Math.abs(ny - (state.posY ?? ny)) > 2) {
      state.moved = true;
    }
    state.posX = nx;
    state.posY = ny;
    dock.style.left = nx + 'px';
    dock.style.top = ny + 'px';
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  });
  const endDrag = (e, cancelled) => {
    if (!state.dragging) return;
    state.dragging = false;
    try { avatarBtn.releasePointerCapture(e.pointerId); } catch (_) {}
    if (!cancelled && !state.moved) {
      if (state.bubbleOpen) closeBubble();
      else openSmartCoachMenu();
    }
  };
  avatarBtn.addEventListener('pointerup', (e) => endDrag(e, false));
  avatarBtn.addEventListener('pointercancel', (e) => endDrag(e, true));
  window.addEventListener('resize', clampDockToHost);

  // Hook into AI Copilot Progress Controller so MARS reacts in real time (thinking -> verified/alert)
  function hookAiProgress() {
    const prog = QA.aiProgress;
    if (!prog || prog._marsHooked) return;
    prog._marsHooked = true;
    const origStart = prog.start.bind(prog);
    const origFinish = prog.finish.bind(prog);
    prog.start = (stage, step, detail) => {
      origStart(stage, step, detail);
      setMood('thinking', 30000);
    };
    prog.finish = (stage, detail, isError) => {
      origFinish(stage, detail, isError);
      if (isError) {
        say(`${stage || '실행 중 오류'} — ${detail || ''}`, [], 'alert', 5000);
      } else {
        say(`${stage || 'AI 검증 완료'} · ${detail || ''}`, [
          { label: 'A/B 비교', primary: true, onClick: () => $('btnAbLufs')?.click() },
          { label: '리포트', onClick: () => $('btnReport')?.click() },
        ], 'verified', 5500);
      }
    };
  }
  hookAiProgress();

  // Bind Topbar / AI Copilot Panel ON/OFF Toggle
  if ($('btnMarsToggle')) {
    $('btnMarsToggle').onclick = () => {
      setVisible(!pref.visible);
      QA.showToast(pref.visible ? 'MARS-01 AI 어시스턴트를 켰어요.' : 'MARS-01을 숨겼어요. (언제든 다시 켤 수 있어요)');
    };
  }

  // Zero-Idle-CPU Reactive Loop: Only animates waveform eye bars while playing or thinking!
  function updateWaveformEyes() {
    if (!pref.visible || ui.liteMode) return;
    const isBusy = QA.aiProgress && QA.aiProgress.isBusy();
    const now = Date.now();

    if (isBusy) {
      if (state.mood !== 'thinking') setMood('thinking', 2000);
    } else if (now > state.moodHoldUntil) {
      const m = ai.lastTelemetry;
      const hasDanger = m && (m.clipping_count > 0 || m.true_peak_dbtp > -0.8 || m.low_end_phase_correlation < 0.35);
      if (hasDanger && engine.tracks.length) {
        if (state.mood !== 'alert') setMood('alert', 0);
      } else if (engine.playing) {
        if (state.mood !== 'groove') setMood('groove', 0);
      } else if (state.mood !== 'idle') {
        setMood('idle', 0);
      }
    }

    // Audio-reactive 8-bar waveform eyes (runs at ~12Hz ONLY during playback or AI thinking!)
    if ((engine.playing || isBusy) && state.frame % 5 === 0) {
      const lvl = engine.playing
        ? Math.max(0.18, Math.min(1.0, (engine.liveMomentaryLufs + 42) / 34))
        : 0.72;
      const t = now * 0.008;
      const weights = [0.42, 0.96, 0.74, 0.36, 0.36, 0.74, 0.96, 0.42];
      for (let i = 0; i < bars.length; i++) {
        const wave = isBusy
          ? 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 - i * 0.55))
          : 0.35 + 0.65 * Math.abs(Math.sin(t + i * 0.9));
        const h = Math.max(4, Math.min(26, 4 + weights[i] * lvl * wave * 23));
        bars[i].setAttribute('height', h.toFixed(1));
        bars[i].setAttribute('y', (83 - h * 0.5).toFixed(1));
      }
      const chest = $('marsChestLed');
      if (chest) chest.setAttribute('width', (6 + lvl * 16).toFixed(1));

      // Proactive Live Ear Coaching while playing (suppressed during live audio recording!)
      if (engine.playing && !engine.recording && !state.bubbleOpen && now - state.lastCoachAt > 9000) {
        const top = (ai.lastDiagnostics || [])[0];
        if (top && top.ruleId !== state.lastTipRuleId) {
          state.lastCoachAt = now;
          state.lastTipRuleId = top.ruleId;
          openSmartCoachMenu();
        }
      }
    }
  }

  function tick() {
    if (!pref.visible) { state.rafId = 0; return; }
    state.frame++;
    updateWaveformEyes();
    state.rafId = requestAnimationFrame(tick);
  }

  if ($('chkMarsPref')) {
    $('chkMarsPref').checked = !!pref.visible;
    $('chkMarsPref').addEventListener('change', (e) => setVisible(!!e.target.checked));
  }

  setVisible(pref.visible);

  window.MS_MARS = {
    setVisible,
    setMood,
    say,
    closeBubble,
    openSmartCoachMenu,
  };
})();
