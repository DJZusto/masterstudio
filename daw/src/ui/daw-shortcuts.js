/**
 * MASTER STUDIO DAW — Unified Pro Studio Keymap Engine & Everywhere Context Menus
 * - 50+ flagship workstation keyboard shortcuts covering Transport, Edit Tools, Clip Micro-Edit,
 *   Track/Mixer, View/Zoom/Zones, File/AI/Mastering
 * - Interactive Custom Key Rebinding Modal (? / F1 / Topbar Keyboard Icon) persisted in localStorage
 * - Context-aware Right-Click Menus across EVERY studio zone:
 *   Arrange Clip / Empty Timeline / Ruler / Track Header / Left Inspector / MixConsole / Master Strip
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  if (!QA) return;
  const { engine, ui } = QA;
  const $ = (id) => document.getElementById(id);

  const STORAGE_KEY = 'ms_kronix_keymap_v1';
  const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  const STUDIO_SWATCHES = ['#3c6ea3', '#2f7a62', '#61579c', '#996a3a', '#9b4863', '#4c7591', '#7c6f9f', '#3d7d8a'];

  // -------------------------------------------------------------------------
  // 1. Key Normalization & Formatting Helpers
  // -------------------------------------------------------------------------
  function normalizeComboFromEvent(e) {
    const parts = [];
    if (e.metaKey || e.ctrlKey) parts.push('Mod');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');

    let k = e.key;
    if (e.code === 'Comma') k=',';
    else if (e.code === 'Period') k='.';
    else if (e.code === 'Space') k = 'Space';
    else if (k === ' ') k = 'Space';
    else if (k === '?') {
      // Shift+/ produces '?'
      if (!parts.includes('Shift')) parts.push('Shift');
      k = '/';
    } else if (k === '+') {
      k = '=';
    } else if (k.length === 1) {
      k = k.toUpperCase();
    }
    // Ignore bare modifier presses
    if (['Meta', 'Control', 'Alt', 'Shift'].includes(k)) return null;
    parts.push(k);
    return parts.join('+');
  }

  function formatComboDisplay(combo) {
    if (!combo) return '';
    return combo
      .replace(/Mod\+/g, IS_MAC ? '⌘' : 'Ctrl+')
      .replace(/Alt\+/g, IS_MAC ? '⌥' : 'Alt+')
      .replace(/Shift\+/g, IS_MAC ? '⇧' : 'Shift+')
      .replace('ArrowUp', '↑')
      .replace('ArrowDown', '↓')
      .replace('ArrowLeft', '←')
      .replace('ArrowRight', '→')
      .replace('Backspace', '⌫')
      .replace('Delete', 'Del')
      .replace('Enter', '↵')
      .replace('Space', 'Space');
  }

  // -------------------------------------------------------------------------
  // 2. Helper Actions for Track / Clip / Navigation
  // -------------------------------------------------------------------------
  function nudgeBars(bars) {
    const barSec = (60 / Math.max(40, engine.bpm)) * 4;
    const next = Math.max(0, Math.min(engine.duration, engine.getCurrentTime() + bars * barSec));
    engine.seek(next);
    QA.showToast(`${bars > 0 ? '+' : ''}${bars}마디 이동 (${next.toFixed(2)}s)`);
  }

  function selectTrackOffset(delta) {
    if (!engine.tracks.length) return;
    const idx = engine.tracks.findIndex((t) => t.id === engine.selectedTrackId);
    const nextIdx = Math.max(0, Math.min(engine.tracks.length - 1, (idx < 0 ? 0 : idx) + delta));
    engine.selectedTrackId = engine.tracks[nextIdx].id;
    QA.renderTrackHeaders();
    QA.renderMixer();
    QA.renderInserts();
    QA.updateGuideStrip();
    if (window.MS_PRO_UI) window.MS_PRO_UI.onTrackSelected();
  }

  function openBottomTab(tabName) {
    QA.toggleBottom(true);
    const btn = document.querySelector(`[data-btab="${tabName}"]`);
    if (btn) btn.click();
  }

  function renameTrackPrompt(trackId) {
    const t = engine.getTrack(trackId || engine.selectedTrackId);
    if (!t) return;
    const next = window.prompt(document.body.dataset.lang==='en'?'Track name':'트랙 이름을 입력하세요:', t.name);
    if (next && next.trim()) {
      t.name = next.trim().slice(0, 26);
      engine.pushHistory('Rename Track');
      QA.renderTrackHeaders();
      QA.renderMixer();
      QA.renderInspector();
      QA.showToast(`트랙 이름 변경: ${t.name}`);
    }
  }

  function duplicateTrack(trackId) {
    const t = engine.getTrack(trackId || engine.selectedTrackId);
    if (!t) return;
    const left = new Float32Array(t.buffers[0]);
    const clone = {
      ...t,
      id: 'trk_' + Date.now() + '_' + Math.floor(Math.random() * 999),
      name: (t.name + ' Copy').slice(0, 24),
      eq: (t.eq || []).map((b) => ({ ...b })),
      comp: t.comp ? { ...t.comp } : { on: false, topology: 'VCA', thresholdDb: -16, ratio: 2.5, attackMs: 18, releaseMs: 100 },
      inserts: (t.inserts || []).map((ins) => ({ ...ins, id: 'ins_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6) })),
      automation: JSON.parse(JSON.stringify(t.automation || { volume: [], pan: [], auxReverb: [], auxDelay: [] })),
      sidechain: JSON.parse(JSON.stringify(t.sidechain || { enabled: false, sourceTrackId: null, thresholdDb: -24, depthDb: 6, attackMs: 8, releaseMs: 140, hpfHz: 60 })),
      buffers: [left, t.buffers[0] === t.buffers[1] ? left : new Float32Array(t.buffers[1])],
      clips: (t.clips || []).map((c, idx) => ({ ...c, id: 'c_' + Date.now() + '_' + idx, gainPoints: (c.gainPoints || []).map((p) => ({ ...p })) })),
      frozen: false,
      frozenBuffers: null,
    };
    const idx = engine.tracks.findIndex((x) => x.id === t.id);
    engine.tracks.splice(idx + 1, 0, clone);
    engine.selectedTrackId = clone.id;
    engine.pushHistory('Duplicate Track ' + t.name);
    QA.buildWaveCache();
    QA.renderTrackHeaders();
    QA.renderMixer();
    QA.renderInserts();
    QA.refreshAllDiagnostics();
    QA.showToast(`'${t.name}' 트랙을 복제했어요.`);
  }

  function deleteTrack(trackId) {
    const t = engine.getTrack(trackId || engine.selectedTrackId);
    if (!t) return;
    engine.tracks = engine.tracks.filter((x) => x.id !== t.id);
    engine.linkedTrackIds.delete(t.id);
    engine.selectedTrackId = engine.tracks[0]?.id || null;
    if (engine.playing) engine.restartPlayback();
    engine.pushHistory('Delete Track ' + t.name);
    QA.buildWaveCache();
    QA.renderTrackHeaders();
    QA.renderMixer();
    QA.renderInserts();
    QA.refreshAllDiagnostics();
    QA.showToast(`'${t.name}' 트랙을 삭제했어요.`);
  }

  function deleteSelectedClipOrRange() {
    const ME = window.MS_MICRO_EDIT;
    if (ME && ME.state && ME.state.selRange && ME.state.selRange.end > ME.state.selRange.start) {
      $('btnRangeSilence')?.click();
      return;
    }
    const t = engine.getTrack(engine.selectedTrackId);
    if (!t || !t.clips.length) return;
    const cur = engine.getCurrentTime();
    let idx = t.clips.findIndex((c) => cur >= c.start && cur <= c.start + c.duration);
    if (idx < 0) idx = t.clips.length - 1;
    t.clips.splice(idx, 1);
    if (engine.playing) engine.restartPlayback();
    engine.pushHistory('Delete Clip');
    QA.refreshAllDiagnostics();
    QA.showToast('선택 클립을 삭제했어요 (⌘Z로 복구 가능)');
  }

  // -------------------------------------------------------------------------
  // 3. Complete Studio Shortcut Registry (6 Categories, 50+ Actions)
  // -------------------------------------------------------------------------
  const ACTIONS = [
    // --- Transport & Navigation ---
    { id: 'play_pause', cat: '트랜스포트 · 탐색', label: '재생 / 일시정지', key: 'Space', run: () => $('btnPlay')?.click() },
    { id: 'stop_return', cat: '트랜스포트 · 탐색', label: '정지 후 처음으로 복귀 (001.1.00)', key: 'Enter', alt: 'Home', run: () => $('btnStop')?.click() },
    { id: 'nudge_back', cat: '트랜스포트 · 탐색', label: '1마디 뒤로 이동', key: ',', alt: 'ArrowLeft', run: () => nudgeBars(-1) },
    { id: 'nudge_fwd', cat: '트랜스포트 · 탐색', label: '1마디 앞으로 이동', key: '.', alt: 'ArrowRight', run: () => nudgeBars(1) },
    { id: 'jump_back', cat: '트랜스포트 · 탐색', label: '4마디 뒤로 점프', key: 'Shift+,', run: () => nudgeBars(-4) },
    { id: 'jump_fwd', cat: '트랜스포트 · 탐색', label: '4마디 앞으로 점프', key: 'Shift+.', run: () => nudgeBars(4) },
    { id: 'toggle_loop', cat: '트랜스포트 · 탐색', label: '루프 사이클(Cycle) 토글', key: 'L', alt: '/', run: () => $('btnLoop')?.click() },
    { id: 'toggle_metro', cat: '트랜스포트 · 탐색', label: '메트로놈 클릭 토글', key: 'K', run: () => $('btnMetro')?.click() },
    { id: 'prev_track', cat: '트랜스포트 · 탐색', label: '이전 트랙 선택', key: 'ArrowUp', run: () => selectTrackOffset(-1) },
    { id: 'next_track', cat: '트랜스포트 · 탐색', label: '다음 트랙 선택', key: 'ArrowDown', run: () => selectTrackOffset(1) },

    // --- Edit Tools ---
    { id: 'tool_select', cat: '편집 도구', label: '선택 / 이동 도구 (Pointer)', key: '1', alt: 'V', run: () => window.MS_MICRO_EDIT?.setTool('select') },
    { id: 'tool_range', cat: '편집 도구', label: '구간 선택 도구 (Marquee)', key: '2', alt: 'R', run: () => window.MS_MICRO_EDIT?.setTool('range') },
    { id: 'tool_razor', cat: '편집 도구', label: '가위 분할 도구 (Razor)', key: '3', alt: 'C', run: () => window.MS_MICRO_EDIT?.setTool('razor') },
    { id: 'tool_gain', cat: '편집 도구', label: '게인 오토메이션 펜', key: '4', alt: 'P', run: () => window.MS_MICRO_EDIT?.setTool('gain') },
    { id: 'cycle_snap', cat: '편집 도구', label: '그리드 스냅 전환', key: 'G', alt: 'J', run: () => window.MS_PRO_UI?.cycleSnap() },
    { id: 'toggle_zc', cat: '편집 도구', label: '제로크로싱(ZC) 스냅 분할 토글', key: 'Q', run: () => $('btnZeroCross')?.click() },

    // --- Clip & Micro Editing ---
    { id: 'split_clip', cat: '클립 · 파형 편집', label: '플레이헤드 위치 분할 (5ms 페이드)', key: 'B', alt: 'Mod+T', run: () => $('btnSplitClip')?.click() },
    { id: 'dup_clip', cat: '클립 · 파형 편집', label: '선택 클립 바로 뒤 복제', key: 'Mod+D', run: () => { if (engine.duplicateSelectedClip()) QA.showToast('바로 뒤 클립 복제'); } },
    { id: 'copy_clip', cat: '클립 · 파형 편집', label: '선택 클립 복사', key: 'Mod+C', run: () => { if (engine.copySelectedClip()) QA.showToast('클립 복사됨'); } },
    { id: 'cut_clip', cat: '클립 · 파형 편집', label: '선택 클립 잘라내기', key: 'Mod+X', run: () => { if (engine.cutSelectedClip()) QA.showToast('클립 잘라내기'); } },
    { id: 'paste_clip', cat: '클립 · 파형 편집', label: '플레이헤드 위치에 붙여넣기', key: 'Mod+V', run: () => { if (engine.pasteClipAtPlayhead()) QA.showToast('클립 붙여넣기'); } },
    { id: 'delete_clip', cat: '클립 · 파형 편집', label: '선택 구간 무음 / 클립 삭제', key: 'Backspace', alt: 'Delete', run: () => deleteSelectedClipOrRange() },
    { id: 'norm_clip', cat: '클립 · 파형 편집', label: '선택 클립 게인 정규화 (0 dB)', key: 'N', run: () => $('btnMicroNormalize')?.click() },
    { id: 'phase_clip', cat: '클립 · 파형 편집', label: '선택 클립 위상 반전 (Ø)', key: 'Shift+P', run: () => $('btnMicroPhase')?.click() },
    { id: 'rev_clip', cat: '클립 · 파형 편집', label: '선택 클립 역재생 (⇄)', key: 'Shift+R', run: () => $('btnMicroReverse')?.click() },
    { id: 'undo', cat: '클립 · 파형 편집', label: '실행 취소 (Undo)', key: 'Mod+Z', run: () => $('btnUndo')?.click() },
    { id: 'redo', cat: '클립 · 파형 편집', label: '다시 실행 (Redo)', key: 'Mod+Shift+Z', run: () => $('btnRedo')?.click() },

    // --- Track & MixConsole ---
    { id: 'mute_track', cat: '트랙 · 믹서', label: '선택 트랙 뮤트 (Mute)', key: 'M', run: () => {
      if (!engine.selectedTrackId) return;
      engine.toggleTrackMute(engine.selectedTrackId); QA.renderTrackHeaders(); QA.renderMixer();
    } },
    { id: 'solo_track', cat: '트랙 · 믹서', label: '선택 트랙 솔로 (Solo)', key: 'S', run: () => {
      if (!engine.selectedTrackId) return;
      engine.toggleTrackSolo(engine.selectedTrackId); QA.renderTrackHeaders(); QA.renderMixer();
    } },
    { id: 'unmute_all', cat: '트랙 · 믹서', label: '모든 트랙 뮤트 해제', key: 'Alt+M', run: () => {
      engine.tracks.forEach((t) => { t.mute = false; }); engine.syncLiveParams();
      QA.renderTrackHeaders(); QA.renderMixer(); QA.showToast('모든 트랙 뮤트를 해제했어요.');
    } },
    { id: 'unsolo_all', cat: '트랙 · 믹서', label: '모든 트랙 솔로 해제', key: 'Alt+S', run: () => {
      engine.tracks.forEach((t) => { t.solo = false; }); engine.syncLiveParams();
      QA.renderTrackHeaders(); QA.renderMixer(); QA.showToast('모든 트랙 솔로를 해제했어요.');
    } },
    { id: 'arm_track', cat: '트랙 · 믹서', label: '선택 트랙 녹음 대기 (Arm)', key: 'Shift+A', run: () => {
      const t = engine.getTrack(engine.selectedTrackId); if (!t) return;
      t.arm = !t.arm; QA.renderTrackHeaders();
    } },
    { id: 'link_track', cat: '트랙 · 믹서', label: '선택 트랙 링크 토글', key: 'Mod+L', run: () => $('btnLinkSel')?.click() },
    { id: 'freeze_track', cat: '트랙 · 믹서', label: '선택 트랙 프리즈 (오프라인 캐시)', key: 'F', run: () => $('btnTrackFreeze')?.click() },
    { id: 'rename_track', cat: '트랙 · 믹서', label: '선택 트랙 이름 변경', key: 'F2', run: () => renameTrackPrompt() },
    { id: 'dup_track', cat: '트랙 · 믹서', label: '선택 트랙 복제', key: 'Mod+Shift+D', run: () => duplicateTrack() },
    { id: 'toggle_sat', cat: '트랙 · 믹서', label: '선택 트랙 SAT 새츄레이션 토글', key: 'Shift+S', run: () => {
      const t = engine.getTrack(engine.selectedTrackId); if (!t) return;
      t.satOn = !t.satOn; if (t.satOn && t.sat < 0.1) t.sat = 0.22;
      engine.restartPlayback(); QA.renderTrackHeaders(); QA.renderMixer();
      QA.showToast(`${t.name} SAT ${t.satOn ? 'ON' : 'OFF'}`);
    } },
    { id: 'reset_faders', cat: '트랙 · 믹서', label: '모든 페이더 0.0 dB 리셋', key: 'Alt+0', run: () => $('btnResetFaders')?.click() },
    { id: 'fold_faders', cat: '트랙 · 믹서', label: '페이더 → 입력 게인(Trim) 접기', key: 'Mod+Shift+G', run: () => $('btnFoldGain')?.click() },

    // --- View, Zoom & Zones ---
    { id: 'zoom_in', cat: '화면 · 줌 · 패널', label: '타임라인 가로 줌 인', key: 'H', alt: '=', run: () => $('btnZoomIn')?.click() },
    { id: 'zoom_out', cat: '화면 · 줌 · 패널', label: '타임라인 가로 줌 아웃', key: 'Shift+H', alt: '-', run: () => $('btnZoomOut')?.click() },
    { id: 'trk_h_plus', cat: '화면 · 줌 · 패널', label: '트랙 세로 높이 확대', key: 'Shift+ArrowUp', run: () => $('btnTrkHPlus')?.click() },
    { id: 'trk_h_minus', cat: '화면 · 줌 · 패널', label: '트랙 세로 높이 축소', key: 'Shift+ArrowDown', run: () => $('btnTrkHMinus')?.click() },
    { id: 'zoom_fit', cat: '화면 · 줌 · 패널', label: '전체 곡 화면 맞춤', key: 'Z', run: () => $('btnFitAll')?.click() },
    { id: 'micro_zoom', cat: '화면 · 줌 · 패널', label: '2000% 미세 파형 줌 토글', key: 'Shift+Z', run: () => $('btnMicroZoom')?.click() },
    { id: 'toggle_insp', cat: '화면 · 줌 · 패널', label: '좌측 채널 인스펙터 열기/닫기', key: 'I', run: () => QA.toggleInspector() },
    { id: 'toggle_mixer', cat: '화면 · 줌 · 패널', label: '하단 믹서 콘솔 열기/닫기', key: 'X', alt: 'F3', run: () => QA.toggleBottom() },
    { id: 'toggle_ai', cat: '화면 · 줌 · 패널', label: '우측 AI 코파일럿 열기/닫기', key: 'A', run: () => QA.toggleRight() },
    { id: 'cycle_auto_lane', cat: '화면 · 줌 · 패널', label: '트랙 오토메이션 레인 순환 (OFF/볼륨/팬/센드)', key: 'Alt+A', run: () => {
      const sel = $('selAutoLane'); if (!sel) return;
      sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
      sel.dispatchEvent(new Event('change'));
    } },
    { id: 'open_micro', cat: '화면 · 줌 · 패널', label: '정밀 파형 에디터 열기', key: 'E', run: () => openBottomTab('microedit') },
    { id: 'open_eq', cat: '화면 · 줌 · 패널', label: '8-Band EQ / 컴프레서 열기', key: 'Shift+E', run: () => openBottomTab('plugins') },
    { id: 'open_synth', cat: '화면 · 줌 · 패널', label: '내장 가상악기(MIDI) 열기', key: 'F4', run: () => openBottomTab('synth') },
    { id: 'open_quick60', cat: '화면 · 줌 · 패널', label: '60+ 퀵 액션 보드 열기', key: 'F5', run: () => openBottomTab('quick60') },
    { id: 'open_stage', cat: '화면 · 줌 · 패널', label: '3D 무대 패닝 뷰 열기', key: 'F6', run: () => openBottomTab('stage') },
    { id: 'open_doctor', cat: '화면 · 줌 · 패널', label: '오디오 닥터 열기', key: 'F7', run: () => openBottomTab('doctor') },

    // --- File, AI & Mastering ---
    { id: 'open_audio', cat: '파일 · AI · 마스터링', label: '음원 파일 불러오기', key: 'Mod+O', run: () => $('btnLoadAudio')?.click() },
    { id: 'open_bounce', cat: '파일 · AI · 마스터링', label: '고급 바운스 / 스템 내보내기', key: 'Mod+B', run: () => $('btnOpenBounce')?.click() },
    { id: 'open_report', cat: '파일 · AI · 마스터링', label: 'AI 사후 검증 실측 리포트', key: 'Mod+R', run: () => QA.openReportModal() },
    { id: 'send_master', cat: '파일 · AI · 마스터링', label: '프로 마스터링(MS-9000)으로 바로 보내기', key: 'Mod+Shift+M', run: () => QA.sendMixToMastering('master') },
    { id: 'toggle_ab', cat: '파일 · AI · 마스터링', label: 'LUFS 자동 매칭 A/B 비교 토글', key: 'Alt+B', run: () => $('btnAbLufs')?.click() },
    { id: 'save_snap', cat: '파일 · AI · 마스터링', label: '세션 스냅샷 저장', key: 'Mod+Shift+S', run: () => $('btnSnap')?.click() },
    { id: 'add_lyric', cat: '파일 · AI · 마스터링', label: '플레이헤드 위치에 가사 마커 추가', key: 'Shift+L', run: () => $('btnAddLyric')?.click() },
    { id: 'open_keymap', cat: '파일 · AI · 마스터링', label: '단축키 전체 보기 / 커스텀 지정', key: 'Shift+/', alt: 'F1', run: () => openShortcutsModal() },
  ];

  // Load custom user overrides from localStorage
  let customMap = {};
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (saved && typeof saved === 'object') customMap = saved;
  } catch (e) {}

  function getActiveKey(action) {
    return customMap[action.id] || action.key;
  }

  function getActionKeyLabel(actionId) {
    const act = ACTIONS.find((a) => a.id === actionId);
    return act ? formatComboDisplay(getActiveKey(act)) : '';
  }

  function saveCustomMap() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(customMap)); } catch (e) {}
  }

  // -------------------------------------------------------------------------
  // 4. Global Keydown Dispatcher (With Interactive Rebind Capture Mode)
  // -------------------------------------------------------------------------
  let capturingActionId = null;

  window.addEventListener('keydown', (e) => {
    if(document.body.inert)return;
    // Rebind Capture Mode inside Shortcuts Modal
    if (capturingActionId) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        capturingActionId = null;
        renderShortcutsList();
        return;
      }
      const combo = normalizeComboFromEvent(e);
      if (!combo) return;
      // Clear duplicate binding if another action held this exact primary combo
      for (const act of ACTIONS) {
        if (act.id !== capturingActionId && getActiveKey(act) === combo) {
          delete customMap[act.id];
        }
      }
      customMap[capturingActionId] = combo;
      saveCustomMap();
      const target = ACTIONS.find((a) => a.id === capturingActionId);
      capturingActionId = null;
      renderShortcutsList();
      QA.showToast(`단축키 변경 완료: ${target?.label || ''} → ${formatComboDisplay(combo)}`);
      return;
    }

    const modal=document.querySelector('.modal-backdrop.open');
    if (modal && modal.id!=='shortcutsModal') {
      if (e.key==='Escape' && modal.id==='bounceModal') $('btnCloseBounce').click();
      if (e.key==='Escape' && modal.id==='newSessionModal') $('btnCloseNewSession')?.click();
      return;
    }
    if (e.isComposing || document.activeElement?.isContentEditable) return;
    if (e.key === 'Escape') {
      closeContextMenu();
      $('shortcutsModal')?.classList.remove('open');
      return;
    }

    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if ($('shortcutsModal')?.classList.contains('open')) return;

    const combo = normalizeComboFromEvent(e);
    if (!combo) return;

    // Match active primary key first, then fallback alt key (unless overridden)
    let matched = ACTIONS.find((a) => getActiveKey(a) === combo);
    if (!matched) matched = ACTIONS.find((a) => !customMap[a.id] && a.alt === combo);

    if (matched) {
      e.preventDefault();
      matched.run();
    }
  });

  // -------------------------------------------------------------------------
  // 5. Interactive Keyboard Shortcuts & Custom Key-Binding Modal (? / F1)
  // -------------------------------------------------------------------------
  function renderShortcutsList(filterText) {
    const body = $('shortcutsModalBody');
    if (!body) return;
    const q = (filterText !== undefined ? filterText : ($('keymapSearch')?.value || '')).trim().toLowerCase();
    body.innerHTML = '';

    const cats = Array.from(new Set(ACTIONS.map((a) => a.cat)));
    for (const cat of cats) {
      const items = ACTIONS.filter((a) => a.cat === cat && (!q || (document.body.dataset.lang==='en' && window.msWorkspaceEnglish(a.label+'').toLowerCase().includes(q)) || a.label.toLowerCase().includes(q) || a.cat.toLowerCase().includes(q) || getActiveKey(a).toLowerCase().includes(q)));
      if (!items.length) continue;

      const sec = document.createElement('div');
      sec.className = 'km-section';
      sec.innerHTML = `<div class="km-cat">${cat}</div>`;
      const grid = document.createElement('div');
      grid.className = 'km-grid';

      for (const act of items) {
        const isCap = capturingActionId === act.id;
        const row = document.createElement('div');
        row.className = 'km-row' + (isCap ? ' capturing' : '');
        const keyBtn = document.createElement('button');
        keyBtn.type = 'button';
        keyBtn.className = 'km-key-btn' + (customMap[act.id] ? ' custom' : '');
        keyBtn.textContent = isCap ? '새 키를 누르세요...' : formatComboDisplay(getActiveKey(act));
        keyBtn.title = '클릭 후 원하는 키 조합을 눌러 단축키를 직접 변경하세요';
        keyBtn.onclick = () => {
          capturingActionId = isCap ? null : act.id;
          renderShortcutsList();
        };
        const lbl = document.createElement('span');
        lbl.className = 'km-lbl';
        lbl.textContent = act.label;
        row.append(lbl, keyBtn);
        grid.appendChild(row);
      }
      sec.appendChild(grid);
      body.appendChild(sec);
    }
  }

  function openShortcutsModal() {
    capturingActionId = null;
    closeContextMenu();
    renderShortcutsList('');
    if ($('keymapSearch')) $('keymapSearch').value = '';
    $('shortcutsModal')?.classList.add('open');
  }

  if ($('btnOpenShortcuts')) $('btnOpenShortcuts').onclick = openShortcutsModal;
  if ($('btnCloseShortcuts')) $('btnCloseShortcuts').onclick = () => { capturingActionId = null; $('shortcutsModal')?.classList.remove('open'); };
  if ($('keymapSearch')) $('keymapSearch').oninput = (e) => renderShortcutsList(e.target.value);
  if ($('btnResetKeymap')) {
    $('btnResetKeymap').onclick = () => {
      customMap = {};
      saveCustomMap();
      capturingActionId = null;
      renderShortcutsList();
      QA.showToast('모든 단축키를 스튜디오 기본값으로 복원했어요.');
    };
  }

  // -------------------------------------------------------------------------
  // 6. Everywhere Native Context Menu Engine (#dawCtxMenu)
  // -------------------------------------------------------------------------
  function closeContextMenu() {
    $('dawCtxMenu')?.classList.remove('open');
    $('trkCtxMenu')?.classList.remove('open');
  }

  function openContextMenu(x, y, items) {
    const menu = $('dawCtxMenu');
    if (!menu) return;
    $('studioNavPopover')?.classList.remove('open');
    $('studioPrefsPopover')?.classList.remove('open');
    $('masterHandoffPopover')?.classList.remove('open');
    $('directDownloadPopover')?.classList.remove('open');
    $('btnDirectDownload')?.setAttribute('aria-expanded', 'false');
    $('trkCtxMenu')?.classList.remove('open');

    menu.innerHTML = '';
    for (const item of items) {
      if (item.sep) {
        const hr = document.createElement('div');
        hr.className = 'ctx-sep';
        menu.appendChild(hr);
        continue;
      }
      if (item.header) {
        const hd = document.createElement('div');
        hd.className = 'ctx-hdr';
        hd.textContent = item.header;
        menu.appendChild(hd);
        continue;
      }
      if (item.swatches) {
        const swRow = document.createElement('div');
        swRow.className = 'ctx-swatches';
        for (const col of STUDIO_SWATCHES) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-sw-dot' + (item.currentColor === col ? ' on' : '');
          b.style.background = col;
          b.title = '트랙 색상 변경';
          b.onclick = () => { closeContextMenu(); item.onPick(col); };
          swRow.appendChild(b);
        }
        menu.appendChild(swRow);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      if (item.danger) btn.className = 'danger';
      if (item.disabled) btn.disabled = true;
      const kText = item.actionId ? getActionKeyLabel(item.actionId) : (item.shortcut || '');
      btn.innerHTML = `<span>${item.label}</span>${kText ? `<kbd>${kText}</kbd>` : ''}`;
      btn.onclick = () => {
        closeContextMenu();
        if (item.onClick) item.onClick();
      };
      menu.appendChild(btn);
    }

    menu.classList.add('open');
    const mw = menu.offsetWidth || 236;
    const mh = menu.offsetHeight || 280;
    const px = Math.max(6, Math.min(window.innerWidth - mw - 8, x));
    const py = Math.max(6, Math.min(window.innerHeight - mh - 8, y));
    menu.style.left = px + 'px';
    menu.style.top = py + 'px';
  }

  window.addEventListener('click', closeContextMenu);

  // Build Zone-Specific Menus
  function buildTrackMenu(t) {
    return [
      { header: `TRACK · ${t.name}` },
      { label: '트랙 이름 변경', actionId: 'rename_track', onClick: () => renameTrackPrompt(t.id) },
      { label: '트랙 복제', actionId: 'dup_track', onClick: () => duplicateTrack(t.id) },
      {
        swatches: true,
        currentColor: t.color,
        onPick: (col) => {
          t.color = col;
          QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInspector();
        },
      },
      { sep: true },
      { label: t.mute ? '뮤트 해제 (Mute OFF)' : '뮤트 (Mute)', actionId: 'mute_track', onClick: () => { engine.toggleTrackMute(t.id); QA.renderTrackHeaders(); QA.renderMixer(); } },
      { label: t.solo ? '솔로 해제 (Solo OFF)' : '솔로 (Solo)', actionId: 'solo_track', onClick: () => { engine.toggleTrackSolo(t.id); QA.renderTrackHeaders(); QA.renderMixer(); } },
      { label: t.arm ? '녹음 대기 해제 (Arm OFF)' : '녹음 대기 (Arm)', actionId: 'arm_track', onClick: () => { t.arm = !t.arm; QA.renderTrackHeaders(); } },
      { label: engine.linkedTrackIds.has(t.id) ? '트랙 링크 해제' : '트랙 링크 묶기', actionId: 'link_track', onClick: () => { engine.toggleTrackLink(t.id); QA.renderTrackHeaders(); } },
      { label: t.frozen ? '트랙 프리즈 해제' : '트랙 프리즈 (오프라인 캐시)', actionId: 'freeze_track', onClick: () => $('btnTrackFreeze')?.click() },
      { sep: true },
      { label: t.satOn ? 'SAT 새츄레이션 끄기' : 'SAT 새츄레이션 켜기', actionId: 'toggle_sat', onClick: () => { t.satOn = !t.satOn; if (t.satOn && t.sat < 0.1) t.sat = 0.22; engine.restartPlayback(); QA.renderTrackHeaders(); QA.renderMixer(); } },
      { label: '8-Band EQ / 컴프레서 열기', actionId: 'open_eq', onClick: () => openBottomTab('plugins') },
      { label: '채널 AI 단일 분석 실행', onClick: () => QA.analyzeSingleTrack && QA.analyzeSingleTrack(t) },
      { label: '이 트랙만 WAV 스템 내보내기', onClick: () => QA.bounceFile(t.id,null,'STEM_'+t.name+'.wav') },
      { sep: true },
      { label: '트랙 삭제', danger: true, onClick: () => deleteTrack(t.id) },
    ];
  }

  function buildClipMenu(t, clip, clickSec) {
    return [
      { header: `CLIP · ${t.name}` },
      { label: '클릭 위치에서 정밀 분할 (5ms 페이드)', actionId: 'split_clip', onClick: () => { engine.seek(clickSec); $('btnSplitClip')?.click(); } },
      { label: '클립 바로 뒤 복제', actionId: 'dup_clip', onClick: () => { if (engine.duplicateSelectedClip()) QA.showToast('바로 뒤 클립 복제'); } },
      { label: '클립 복사', actionId: 'copy_clip', onClick: () => { if (engine.copySelectedClip()) QA.showToast('클립 복사됨'); } },
      { label: '클립 잘라내기', actionId: 'cut_clip', onClick: () => { if (engine.cutSelectedClip()) QA.showToast('클립 잘라내기'); } },
      { label: '이 위치에 붙여넣기', actionId: 'paste_clip', disabled: !engine.clipboardClip, onClick: () => { engine.seek(clickSec); if (engine.pasteClipAtPlayhead()) QA.showToast('클립 붙여넣기'); } },
      { sep: true },
      { label: '정밀 파형 에디터로 열기', actionId: 'open_micro', onClick: () => openBottomTab('microedit') },
      { label: '클립 게인 정규화 (0 dB)', actionId: 'norm_clip', onClick: () => $('btnMicroNormalize')?.click() },
      { label: clip.invertPhase ? '위상 반전 해제 (Ø)' : '위상 반전 (Ø)', actionId: 'phase_clip', onClick: () => $('btnMicroPhase')?.click() },
      { label: clip.reversed ? '역재생 해제 (⇄)' : '역재생 (Reverse ⇄)', actionId: 'rev_clip', onClick: () => $('btnMicroReverse')?.click() },
      { label: '게인 오토메이션 노드 초기화', onClick: () => $('btnClearGainEnv')?.click() },
      { sep: true },
      { label: '클립 삭제', actionId: 'delete_clip', danger: true, onClick: () => {
        t.clips = t.clips.filter((c) => c.id !== clip.id);
        if (engine.playing) engine.restartPlayback();
        engine.pushHistory('Delete Clip');
        QA.refreshAllDiagnostics();
        QA.showToast('클립을 삭제했어요.');
      } },
    ];
  }

  function buildArrangeEmptyMenu(clickSec) {
    return [
      { header: 'ARRANGE · TIMELINE' },
      { label: '도구: 선택 / 이동', actionId: 'tool_select', onClick: () => window.MS_MICRO_EDIT?.setTool('select') },
      { label: '도구: 구간 선택 (Marquee)', actionId: 'tool_range', onClick: () => window.MS_MICRO_EDIT?.setTool('range') },
      { label: '도구: 가위 분할 (Razor)', actionId: 'tool_razor', onClick: () => window.MS_MICRO_EDIT?.setTool('razor') },
      { label: '도구: 게인 오토메이션 펜', actionId: 'tool_gain', onClick: () => window.MS_MICRO_EDIT?.setTool('gain') },
      { sep: true },
      { label: '여기에 클립 붙여넣기', actionId: 'paste_clip', disabled: !engine.clipboardClip, onClick: () => { engine.seek(clickSec); engine.pasteClipAtPlayhead(); } },
      { label: '여기에 가사 마커 추가', actionId: 'add_lyric', onClick: () => { engine.seek(clickSec); $('btnAddLyric')?.click(); } },
      { label: '루프 사이클 토글', actionId: 'toggle_loop', onClick: () => $('btnLoop')?.click() },
      { label: '그리드 스냅 전환', actionId: 'cycle_snap', onClick: () => window.MS_PRO_UI?.cycleSnap() },
      { label: '전체 곡 화면 맞춤', actionId: 'zoom_fit', onClick: () => $('btnFitAll')?.click() },
      { sep: true },
      { label: '+ 음원 파일 불러오기', actionId: 'open_audio', onClick: () => $('btnLoadAudio')?.click() },
      { label: '+ 내장 가상악기(MIDI) 열기', actionId: 'open_synth', onClick: () => openBottomTab('synth') },
      { label: '단축키 전체 보기 / 커스텀 지정', actionId: 'open_keymap', onClick: openShortcutsModal },
    ];
  }

  function buildMixerStripMenu(trackId, isMaster) {
    if (isMaster) {
      return [
        { header: 'STEREO OUT · MASTER' },
        { label: '마스터 페이더 0.0 dB 리셋', onClick: () => { engine.master.faderDb = 0; engine.syncLiveParams(); QA.renderMixer(); } },
        { label: '모든 페이더 0.0 dB 리셋', actionId: 'reset_faders', onClick: () => $('btnResetFaders')?.click() },
        { label: '페이더 → 입력 게인(Trim) 접기', actionId: 'fold_faders', onClick: () => $('btnFoldGain')?.click() },
        { sep: true },
        { label: 'LUFS 매칭 A/B 비교 토글', actionId: 'toggle_ab', onClick: () => $('btnAbLufs')?.click() },
        { label: 'AI 사후 검증 실측 리포트', actionId: 'open_report', onClick: () => QA.openReportModal() },
        { label: '프로 마스터링(MS-9000)으로 바로 보내기', actionId: 'send_master', onClick: () => QA.sendMixToMastering('master') },
        { label: '고급 바운스 / 멀티 스템 내보내기', actionId: 'open_bounce', onClick: () => $('btnOpenBounce')?.click() },
      ];
    }
    const t = engine.getTrack(trackId);
    if (!t) {
      return [
        { header: 'MIXCONSOLE' },
        { label: '새 빈 트랙 추가', onClick: () => $('btnAddEmptyTrack')?.click() },
        { label: '새 곡 작업 시작 (작업실 비우기)', onClick: () => $('btnNewSession')?.click() },
        { sep: true },
        { label: '모든 페이더 0.0 dB 리셋', actionId: 'reset_faders', onClick: () => $('btnResetFaders')?.click() },
        { label: '페이더 → 입력 게인 접기', actionId: 'fold_faders', onClick: () => $('btnFoldGain')?.click() },
        { label: '모든 트랙 뮤트 해제', actionId: 'unmute_all', onClick: () => ACTIONS.find((a) => a.id === 'unmute_all').run() },
        { label: '모든 트랙 솔로 해제', actionId: 'unsolo_all', onClick: () => ACTIONS.find((a) => a.id === 'unsolo_all').run() },
        { sep: true },
        { label: '프로 마스터링(MS-9000)으로 보내기', actionId: 'send_master', onClick: () => QA.sendMixToMastering('master') },
      ];
    }
    return [
      { header: `MIXER · ${t.name}` },
      { label: '페이더 0.0 dB 리셋', onClick: () => { engine.setTrackFader(t.id, 0); QA.renderTrackHeaders(); QA.renderMixer(); } },
      { label: '팬 중앙(C) 리셋', onClick: () => { t.pan = 0; engine.syncLiveParams(); QA.renderMixer(); QA.renderInspector(); } },
      { label: '입력 게인(Trim) 0.0 dB 리셋', onClick: () => { t.trimDb = 0; engine.syncLiveParams(); QA.renderMixer(); QA.renderInspector(); } },
      { sep: true },
      { label: `라우팅 전환 (현재: ${t.bus === 'Master' ? 'Master 직결' : 'MixBus 1'})`, onClick: () => {
        t.bus = t.bus === 'Master' ? 'MixBus 1' : 'Master';
        engine.restartPlayback(); QA.renderInspector();
        QA.showToast(`${t.name} 라우팅 → ${t.bus}`);
      } },
      { label: t.satOn ? 'SAT 새츄레이션 끄기' : 'SAT 새츄레이션 켜기', actionId: 'toggle_sat', onClick: () => { t.satOn = !t.satOn; if (t.satOn && t.sat < 0.1) t.sat = 0.22; engine.restartPlayback(); QA.renderTrackHeaders(); QA.renderMixer(); } },
      { label: '8-Band EQ / 컴프레서 열기', actionId: 'open_eq', onClick: () => openBottomTab('plugins') },
      { label: '이 트랙 AI 인서트 모두 제거', onClick: () => { t.inserts = []; engine.recomputeLufsAbTrim(); if (engine.playing) engine.restartPlayback(); QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts(); QA.refreshAllDiagnostics(); QA.showToast(`${t.name} AI 인서트를 초기화했어요.`); } },
      { sep: true },
      { label: '프로 마스터링(MS-9000)으로 보내기', actionId: 'send_master', onClick: () => QA.sendMixToMastering('master') },
    ];
  }

  // Unified Delegated Right-Click Listener across the entire DAW Workspace
  document.addEventListener('contextmenu', (e) => {
    // Allow native browser context menu inside text inputs
    if (['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) return;
    if (!e.target.closest('#dawRoot')) return;
    e.preventDefault();

    // 1) Track Header Row
    const trkRow = e.target.closest('.trk-row');
    if (trkRow && trkRow.dataset.trackId) {
      const t = engine.getTrack(trkRow.dataset.trackId);
      if (t) {
        engine.selectedTrackId = t.id;
        QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts();
        openContextMenu(e.clientX, e.clientY, buildTrackMenu(t));
        return;
      }
    }

    // 2) Left Channel Strip Inspector
    if (e.target.closest('#paneInspector')) {
      const t = engine.getTrack(engine.selectedTrackId);
      if (t) { openContextMenu(e.clientX, e.clientY, buildTrackMenu(t)); return; }
    }

    // 3) Arrange Timeline Canvas (Hit-test Clip vs Empty Space/Ruler)
    const tlCanvas = e.target.closest('#timelineCanvas');
    if (tlCanvas) {
      const rect = tlCanvas.getBoundingClientRect();
      const hit = window.MS_MICRO_EDIT?.hitTest ? window.MS_MICRO_EDIT.hitTest(e.clientX - rect.left, e.clientY - rect.top) : null;
      if (hit && hit.track && hit.clip) {
        engine.selectedTrackId = hit.track.id;
        QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts();
        openContextMenu(e.clientX, e.clientY, buildClipMenu(hit.track, hit.clip, hit.sec));
        return;
      }
      const clickSec = hit ? hit.sec : Math.max(0, ui.scrollSec + (e.clientX - rect.left) / ui.pxPerSec);
      openContextMenu(e.clientX, e.clientY, buildArrangeEmptyMenu(clickSec));
      return;
    }

    // 4) MixConsole Channel Strip
    const chStrip = e.target.closest('.ch-strip');
    if (chStrip) {
      const isMaster = chStrip.classList.contains('master-strip');
      if (chStrip.dataset.trackId) {
        engine.selectedTrackId = chStrip.dataset.trackId;
        QA.renderTrackHeaders(); QA.renderMixer(); QA.renderInserts();
      }
      openContextMenu(e.clientX, e.clientY, buildMixerStripMenu(chStrip.dataset.trackId, isMaster));
      return;
    }

    // 5) Fallback Studio Context Menu (Topbar / Empty Drawer / Right Panel)
    openContextMenu(e.clientX, e.clientY, [
      { header: 'MASTER STUDIO DAW' },
      { label: '재생 / 일시정지', actionId: 'play_pause', onClick: () => $('btnPlay')?.click() },
      { label: '정지 후 처음으로 복귀', actionId: 'stop_return', onClick: () => $('btnStop')?.click() },
      { label: '메트로놈 토글', actionId: 'toggle_metro', onClick: () => $('btnMetro')?.click() },
      { sep: true },
      { label: '모든 트랙 뮤트 해제', actionId: 'unmute_all', onClick: () => ACTIONS.find((a) => a.id === 'unmute_all').run() },
      { label: '모든 트랙 솔로 해제', actionId: 'unsolo_all', onClick: () => ACTIONS.find((a) => a.id === 'unsolo_all').run() },
      { label: '모든 페이더 0.0 dB 리셋', actionId: 'reset_faders', onClick: () => $('btnResetFaders')?.click() },
      { sep: true },
      { label: '+ 음원 파일 불러오기', actionId: 'open_audio', onClick: () => $('btnLoadAudio')?.click() },
      { label: '프로 마스터링(MS-9000)으로 보내기', actionId: 'send_master', onClick: () => QA.sendMixToMastering('master') },
      { label: '단축키 전체 보기 / 커스텀 지정', actionId: 'open_keymap', onClick: openShortcutsModal },
    ]);
  }, true);

  window.MS_SHORTCUTS = {
    actions: ACTIONS,
    openShortcutsModal,
    openContextMenu,
    closeContextMenu,
  };
})();
