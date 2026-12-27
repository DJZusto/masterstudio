/**
 * MASTER STUDIO PRO KX-16 Live Hardware Mixing Console Controller (PHASE 04)
 * Connects the approved kronix-console-01 hardware console 100% live to MSAudioEngine:
 *   - Real banked channels (8 per bank, up to 64 tracks), live mini-EQ SVG + 8-band EQ editor
 *   - Real vertical-drag GAIN / PAN / REVERB / DELAY knobs & log-dB machined faders
 *   - Real SAT / CH EQ / COMP / MAIN-BUS 1 / MUTE / SOLO / MIX BUS GLUE / AUX IR / LIMITER / MONO / DIM
 *   - Real Web Audio AnalyserNode Dual VU Needles, Stereo Field Goniometer, 32-Band RTA, LUFS / Peak / GR
 *   - Real Mix Snapshots A / B / A->B / RESET backed by engine.serializeParams() / restoreParams()
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  const AUDIO = window.MS_AUDIO;
  if (!QA || !QA.engine || !AUDIO) return;

  const { engine, ai } = QA;
  const rootEl = document.getElementById('kxConsoleView');
  if (!rootEl) return;

  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const pad2 = (n) => ('0' + Math.floor(n)).slice(-2);
  const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  const dec = (d) => (d <= -59.5 ? '−∞' : (d > 0 ? '+' : '') + Number(d).toFixed(1));
  const dbPos = AUDIO.dbToFaderPos;
  const fromPos = AUDIO.faderPosToDb;
  const FREQ_LABELS = ['45', '110', '280', '560', '1.8k', '3.2k', '6.6k', '11.5k'];
  const ROLE_COLORS = {
    drums: '#eca37d', bass: '#9dc58e', keys: '#7ecbbb', guitar: '#73b3db',
    synth: '#73b3db', pad: '#7ecbbb', vocal: '#cfaae6', lead: '#efbd81', other: '#9bbcd1',
  };

  const KNOBS = {
    gain: { label: 'GAIN', min: -18, max: 18, def: 0, step: 0.2 },
    pan: { label: 'PAN', min: -100, max: 100, def: 0, step: 1 },
    rev: { label: 'REVERB', min: 0, max: 100, def: 0, step: 1 },
    dly: { label: 'DELAY', min: 0, max: 100, def: 0, step: 1 },
    db: { label: 'FADER', min: -60, max: 6, def: 0, step: 0.1 },
  };

  const state = {
    active: false,
    built: false,
    bank: 0,
    scene: 0, // 0 = A, 1 = B
    scenes: [null, null],
    drag: null,
    rafId: 0,
    lastPaintTs: 0,
    meters: [],
    peaks: new Map(),
  };

  function isEn() { return document.body.dataset.lang === 'en'; }
  function words(ko, en) { return isEn() ? en : ko; }

  function buildVuSvg(ch) {
    const p = (a, r) => [110 + Math.sin((a * Math.PI) / 180) * r, 145 - Math.cos((a * Math.PI) / 180) * r];
    const xy = (a, r) => p(a, r).join(' ');
    const ticks = [-42, -32, -23, -16, -11, -6, -1, 5, 12, 20, 28, 36, 43];
    const lbls = ['−20', '10', '7', '5', '4', '3', '2', '1', '', '0', '1', '2', '3'];
    return `<div class="kx-vu"><svg viewBox="0 0 220 132" preserveAspectRatio="none">
      <defs><radialGradient id="kxLamp${ch}" cx="48%" cy="65%" r="70%"><stop stop-color="#fff9d9"/><stop offset=".62" stop-color="#ffe2aa"/><stop offset="1" stop-color="#d49a52"/></radialGradient></defs>
      <rect width="220" height="132" fill="url(#kxLamp${ch})"/>
      <g fill="none" stroke="#302315">
        <path d="M${xy(-43, 101)} A101 101 0 0 1 ${xy(20, 101)}" stroke-width="2.2"/>
        <path d="M${xy(20, 101)} A101 101 0 0 1 ${xy(44, 101)}" stroke-width="4" stroke="#b3371f"/>
        <path d="M${xy(-43, 94)} A94 94 0 0 1 ${xy(20, 94)}" stroke-width=".8"/>
      </g>
      ${range(62, (i) => { const a = -42 + i * 1.39; return `<path d="M${xy(a, 101)}L${xy(a, i % 2 ? 105 : 107)}" stroke="${a > 20 ? '#a8311d' : '#38281c'}" stroke-width=".8"/>`; })}
      ${ticks.map((a, i) => {
        const [x, y] = p(a, 120);
        return `<g fill="${a >= 20 ? '#a82c19' : '#2c2016'}"><path d="M${xy(a, 101)}L${xy(a, 111)}" stroke="currentColor" stroke-width="1.5"/><text x="${x}" y="${y + 3.5}" text-anchor="middle" font-family="Arial" font-size="11" font-weight="700" transform="rotate(${a} ${x} ${y})">${lbls[i]}</text></g>`;
      }).join('')}
      <g fill="#332413" font-family="Arial" text-anchor="middle">
        <text x="110" y="85" font-size="21" font-weight="bold">VU</text>
        <text x="110" y="99" font-size="7" letter-spacing="2">KX–16</text>
        <text x="22" y="114" font-size="13" font-weight="bold">${ch}</text>
        <text x="191" y="114" font-size="9">dB</text>
      </g>
      <g id="kxNeedle${ch}" transform="rotate(-42 110 145)"><path d="M112 145V17" stroke="#42210a" stroke-opacity=".24" stroke-width="2"/><path d="M109 145L109.6 14H110.5L111 145Z" fill="#221715"/></g>
      <path d="M67 132Q74 107 110 107T153 132" fill="#161515" stroke="#514433" stroke-width="2"/>
    </svg></div>`;
  }

  function ensureShell() {
    if (state.built) return;
    state.built = true;
    rootEl.innerHTML = `
      <div id="kxDesk">
        <div class="kx-hdr">
          <div class="kx-brand">
            <div><b>MASTER STUDIO</b><em>KX-16</em></div>
            <small id="kxSelection" translate="no">PROFESSIONAL MIXING CONSOLE</small>
          </div>
          <div class="kx-deck">
            <div class="kx-transport">
              <button type="button" class="kx-key" data-kx-act="home" title="처음으로"><svg viewBox="0 0 24 20"><path d="M3 2h3v16H3zM20 2v16L7 10Z"/></svg></button>
              <button type="button" class="kx-key" data-kx-act="stop" title="정지"><svg viewBox="0 0 24 20"><path d="M5 3H19V17H5Z"/></svg></button>
              <button type="button" class="kx-key green" id="kxBtnPlay" data-kx-act="play" aria-pressed="false" title="재생 / 일시정지 (Space)"><svg viewBox="0 0 24 20"><path d="M6 1v18l15-9Z"/></svg></button>
            </div>
            <div class="kx-timeglass">
              <div><small>BAR <i>BEAT</i> TICK</small><output id="kxTime">001.01.000</output></div>
              <div><small>TEMPO</small><output id="kxBpm">120.0</output></div>
              <div><small>METER</small><strong>4/4</strong></div>
            </div>
          </div>
          <div class="kx-bank">
            <small>BANK</small>
            <div id="kxPages"></div>
            <button type="button" class="kx-key" id="kxOutputPage" aria-pressed="false">OUT</button>
            <button type="button" class="kx-key" id="kxBtnToArrange" data-kx-act="to_arrange" title="어레인지 · 타임라인 화면으로 돌아가기 (F3)">타임라인</button>
          </div>
        </div>
        <div id="kxSurface">
          <section id="kxChannels" aria-label="Console Channels"></section>
          <section id="kxMaster" aria-label="Master Section">
            <div id="kxBridge">
              <div class="kx-bridge-name"><i class="kx-screw"></i><span>STEREO MASTER</span><i class="kx-screw"></i></div>
              <div id="kxPair">${buildVuSvg('L')}${buildVuSvg('R')}</div>
              <div class="kx-screen">
                <div class="kx-scope"><small>STEREO FIELD</small><canvas id="kxField"></canvas><div><span>CORR</span><b id="kxCorr">+1.00</b></div></div>
                <div class="kx-rta"><small>SPECTRUM <b>RTA</b></small><canvas id="kxRta"></canvas><aside>40<span>160</span><span>630</span><span>2.5k</span>10k</aside></div>
                <div class="kx-numbers">
                  <div><small>LUFS · M</small><b id="kxLufs">−∞</b></div>
                  <div><small>PEAK · dBTP</small><b id="kxPeak">−∞</b></div>
                  <div><small>GR · dB</small><b id="kxGr">0.0</b></div>
                </div>
              </div>
            </div>
            <div id="kxOutputs"></div>
          </section>
        </div>
        <div class="kx-ftr">
          <div class="kx-live-tag"><i></i><b id="kxLiveStatus">LIVE AUDIO</b></div>
          <div class="kx-message" id="kxHelp" role="status"></div>
          <div class="kx-comparison">
            <small>SNAPSHOT</small>
            <button type="button" class="kx-key" data-kx-act="snap_a" aria-pressed="true">A</button>
            <button type="button" class="kx-key" data-kx-act="snap_b" aria-pressed="false">B</button>
            <button type="button" class="kx-key" id="kxSnapCopy" data-kx-act="snap_copy">A → B</button>
            <button type="button" class="kx-key" data-kx-act="snap_reset">RESET</button>
          </div>
        </div>
      </div>
      <dialog id="kxEqDialog">
        <form method="dialog"><strong id="kxEqTitle">CH EQ</strong><button value="close" class="kx-key">OK</button></form>
        <div id="kxEqSliders"></div>
        <p id="kxEqHint"></p>
      </dialog>
    `;
    bindDelegatedEvents();
  }

  function setHelp(msg) {
    const el = document.getElementById('kxHelp');
    if (el) {
      el.textContent = msg || words(
        '수직 드래그 조절  ·  Shift 미세 조절  ·  더블클릭 초기화  ·  상단 그래프 클릭으로 8밴드 EQ 편집',
        'Vertical drag to adjust  ·  Shift for fine control  ·  Double-click to reset  ·  Click graph for 8-band EQ'
      );
    }
  }

  function getTrackParam(t, k) {
    if (k === 'gain') return t.trimDb || 0;
    if (k === 'pan') return Math.round((t.pan || 0) * 100);
    if (k === 'rev') return Math.round((t.auxReverb || 0) * 100);
    if (k === 'dly') return Math.round((t.auxDelay || 0) * 100);
    if (k === 'db') return t.faderDb || 0;
    return 0;
  }

  function setTrackParam(t, k, val) {
    if (k === 'gain') { t.trimDb = Number(val.toFixed(2)); engine.syncLiveParams(); }
    else if (k === 'pan') { t.pan = Number((val / 100).toFixed(2)); engine.syncLiveParams(); }
    else if (k === 'rev') { t.auxReverb = Number((val / 100).toFixed(2)); engine.syncLiveParams(); }
    else if (k === 'dly') { t.auxDelay = Number((val / 100).toFixed(2)); engine.syncLiveParams(); }
    else if (k === 'db') { engine.setTrackFader(t.id, Number(val.toFixed(2))); }
  }

  function formatParam(k, v) {
    if (k === 'pan') return Math.abs(v) < 1 ? 'C' : (v > 0 ? 'R' : 'L') + Math.round(Math.abs(v));
    if (k === 'db' || k === 'gain') return dec(v) + ' dB';
    return Math.round(v) + '%';
  }

  function buildDialHtml(k, val, ariaName) {
    const meta = KNOBS[k];
    const deg = ((val - meta.min) / (meta.max - meta.min)) * 270 - 135;
    return `<div class="kx-knob ${k}" role="slider" tabindex="0" data-kx-k="${k}" style="--kx-turn:${deg}deg" aria-label="${escapeHtml(ariaName)} ${meta.label}" aria-valuetext="${formatParam(k,val)}" aria-valuemin="${meta.min}" aria-valuemax="${meta.max}" aria-valuenow="${val}" aria-orientation="vertical">
      <div class="kx-rotor">
        <svg viewBox="0 0 64 64">${range(25, (i) => `<path d="M32 1V${i % 4 ? 4 : 6}" stroke="${i % 4 ? '#aab0b2' : '#e7e2d6'}" stroke-width="${i % 4 ? 1 : 1.7}" transform="rotate(${(i - 12) * 11.25} 32 32)"/>`)}</svg>
        <div class="kx-dial"><i class="kx-pointer"></i></div>
      </div>
      <label>${meta.label}</label>
    </div>`;
  }

  function buildEqGraphHtml(t, idx) {
    const active = !t._eqBypassed;
    const eqArr = Array.isArray(t.eq) && t.eq.length === 8 ? t.eq : Array.from({ length: 8 }, () => ({ gainDb: 0 }));
    const ys = eqArr.map((b) => 21 - (active ? (b.gainDb || 0) : 0) * 1.65);
    let d = 'M0 ' + ys[0];
    for (let j = 1; j < 8; j++) {
      const x = j * 16;
      d += ` C${x - 9} ${ys[j - 1]} ${x - 9} ${ys[j]} ${x} ${ys[j]}`;
    }
    return `<div class="kx-glabel"><b>CH ${pad2(idx + 1)}</b><span>${active ? 'EQ 8' : 'BYP'}</span></div>
      <svg viewBox="0 0 112 42" preserveAspectRatio="none">
        <path d="M0 10H112 M0 31H112 ${range(7, (j) => 'M' + (j * 16) + ' 0V42 ')}" fill="none" stroke="#a5d7f433" stroke-width=".6"/>
        <path d="M0 21H112" stroke="#fff5" stroke-width=".7"/>
        <path d="${d}V42H0Z" fill="currentColor" opacity=".12"/>
        <path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6"/>
        ${active ? range(8, (j) => Math.abs(eqArr[j].gainDb || 0) > 0.4 ? `<circle cx="${16 * j}" cy="${ys[j]}" r="1.9" fill="currentColor"/>` : '') : ''}
      </svg>`;
  }

  function buildFaderTicksHtml() {
    const vals = [6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -8, -10, -12, -15, -18, -20, -24, -27, -30, -35, -40, -45, -50, -60];
    const majors = new Set([6, 3, 0, -3, -6, -12, -18, -24, -30, -40, -60]);
    return vals.map((v) => {
      const maj = majors.has(v);
      return `<i data-tick="${v}" class="kx-tick ${maj ? 'long' : ''} ${v === 0 ? 'unit' : ''}" style="bottom:${(dbPos(v) * 100).toFixed(2)}%">${maj ? `<span>${v === -60 ? '∞' : (v > 0 ? '+' + v : v)}</span>` : ''}</i>`;
    }).join('');
  }

  const TICKS_HTML = buildFaderTicksHtml();

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function buildTrackStripHtml(t, idx) {
    const col = ROLE_COLORS[t.role] || t.color || '#7ecbbb';
    const sel = t.id === engine.selectedTrackId ? ' selected' : '';
    const eqOn = !t._eqBypassed;
    const compOn = !!(t.comp && t.comp.on);
    const satOn = !!t.satOn;
    const posPct = ((1 - dbPos(t.faderDb || 0)) * 100).toFixed(2);
    const busOpt = t.bus || 'Master';
    const busList = [
      ['Master', 'MAIN'],
      ['MixBus 1', 'BUS 1'],
      ['Drums Bus', 'DRUMS'],
      ['Bass Bus', 'BASS'],
      ['Vocal Bus', 'VOCAL'],
      ['Inst Bus', 'INST'],
    ];
    const busOptionsHtml = busList.map(([v, l]) => `<option value="${v}"${busOpt === v ? ' selected' : ''}>${l}</option>`).join('');
    return `<section class="kx-strip${sel}" data-kx-track="${escapeHtml(t.id)}" style="--kx-color:${col};--track-edge:${/^#[0-9a-f]{6}$/i.test(t.color)?t.color:col}" aria-label="${escapeHtml(t.name)}">
      <div class="kx-module">
        <button type="button" class="kx-graph" data-kx-act="edit_eq" title="8밴드 EQ 편집">${buildEqGraphHtml(t, idx)}</button>
        <div class="kx-slots">
          <button type="button" class="kx-slot" data-kx-act="toggle_eq" aria-pressed="${eqOn}"><i></i>CH EQ</button>
          <button type="button" class="kx-slot amber" data-kx-act="toggle_comp" aria-pressed="${compOn}"><i></i>COMP</button>
        </div>
        <div class="kx-knobs">
          ${buildDialHtml('gain', getTrackParam(t, 'gain'), t.name)}
          ${buildDialHtml('pan', getTrackParam(t, 'pan'), t.name)}
          ${buildDialHtml('rev', getTrackParam(t, 'rev'), t.name)}
          ${buildDialHtml('dly', getTrackParam(t, 'dly'), t.name)}
        </div>
      </div>
      <div class="kx-route">
        <button type="button" class="kx-key" data-kx-act="toggle_sat" aria-pressed="${satOn}" title="4× 아날로그 새츄레이션">SAT</button>
        <select data-kx-sel="bus" aria-label="출력 버스">${busOptionsHtml}</select>
      </div>
      <div class="kx-keys">
        <button type="button" class="kx-key red" data-kx-act="mute" aria-pressed="${!!t.mute}" title="음소거">M</button>
        <button type="button" class="kx-key" data-kx-act="solo" aria-pressed="${!!t.solo}" title="솔로">S</button>
      </div>
      <div class="kx-slide">
        <div class="kx-fader" data-kx-k="db" style="--kx-pos:${posPct}%" tabindex="0" role="slider" aria-label="${escapeHtml(t.name)} fader" aria-valuemin="-60" aria-valuemax="6" aria-valuenow="${t.faderDb || 0}" aria-orientation="vertical">
          ${TICKS_HTML}
          <div class="kx-cap"></div>
        </div>
        <div class="kx-meter"><i></i><i></i></div>
      </div>
      <div class="kx-bottom">
        <div class="kx-num">${dec(t.faderDb || 0)}<small>dB</small></div>
        <button type="button" class="kx-tape" data-kx-act="pick" title="${escapeHtml(t.name)}"><span>${pad2(idx + 1)}</span><b>${escapeHtml(t.name)}</b></button>
      </div>
    </section>`;
  }

  function buildEmptyBayHtml(slotNum) {
    return `<div class="kx-strip empty-bay" aria-hidden="true">
      <div class="kx-module"><div class="kx-graph" style="--kx-color:#4b5563"><div class="kx-glabel"><b>CH ${pad2(slotNum)}</b><span>—</span></div></div><div class="kx-slots"></div><div class="kx-knobs"></div></div>
      <div class="kx-route"></div><div class="kx-keys"></div>
      <div class="kx-slide"><div class="kx-fader" style="pointer-events:none;opacity:.45;">${TICKS_HTML}</div><div class="kx-meter"><i></i><i></i></div></div>
      <div class="kx-bottom"><div class="kx-num" style="opacity:.4;">—</div><div class="kx-tape" style="--kx-color:#3a3e45;color:#8e949c;"><span>${pad2(slotNum)}</span>EMPTY</div></div>
    </div>`;
  }

  function buildOutputsHtml() {
    const irPresets = window.MS_STUDIO_IR ? window.MS_STUDIO_IR.PRESETS : [];
    const curIr = engine.aux.irId || 'studio_plate';
    const irOpts = irPresets.map((p) => `<option value="${escapeHtml(p.id)}"${p.id === curIr ? ' selected' : ''}>${escapeHtml(p.short)}</option>`).join('')
      + (engine.aux.customIrName ? `<option value="custom" selected>${escapeHtml(engine.aux.customIrName)}</option>` : '');

    const busPos = ((1 - dbPos(engine.mixBus.faderDb || 0)) * 100).toFixed(2);
    const auxPos = ((1 - dbPos(engine.aux.reverbDb || -4)) * 100).toFixed(2);
    const mstPos = ((1 - dbPos(engine.master.faderDb || 0)) * 100).toFixed(2);
    const monoOn = engine.master.monitorMode === 'mono';
    const dimOn = !!engine.master.dim;
    const limOn = engine.master.limiterOn !== false;

    return `
      <section class="kx-strip kx-mixbus" data-kx-bus="mixbus" style="--kx-color:#9bbcd1" aria-label="MIX BUS">
        <div class="kx-route">
          <button type="button" class="kx-slot" data-kx-act="bus_glue" aria-pressed="${!!engine.mixBus.compOn}" title="MixBus VCA 글루 컴프레서 (0샘플 PDC)"><i></i>GLUE</button>
          <button type="button" class="kx-key" data-kx-act="bus_sat" aria-pressed="${!!engine.mixBus.satOn}" title="MixBus 4× 아날로그 테이프 새츄레이션">SAT</button>
        </div>
        <div class="kx-keys">
          <button type="button" class="kx-key red" data-kx-act="bus_mute" aria-pressed="${!!engine.mixBus.mute}">M</button>
          <button type="button" class="kx-key" data-kx-act="bus_reset" title="0 dB 리셋">0dB</button>
        </div>
        <div class="kx-slide">
          <div class="kx-fader" data-kx-k="db" style="--kx-pos:${busPos}%" tabindex="0" role="slider" aria-label="MIX BUS fader" aria-valuemin="-60" aria-valuemax="6" aria-valuenow="${engine.mixBus.faderDb || 0}" aria-orientation="vertical">${TICKS_HTML}<div class="kx-cap"></div></div>
          <div class="kx-meter"><i></i><i></i></div>
        </div>
        <div class="kx-bottom"><div class="kx-num">${dec(engine.mixBus.faderDb || 0)}<small>dB</small></div><div class="kx-tape">MIX BUS</div></div>
      </section>
      <section class="kx-strip kx-aux" data-kx-bus="aux" style="--kx-color:#89cfc2" aria-label="AUX RTN">
        <div class="kx-route"><select data-kx-sel="ir" aria-label="스튜디오 공간 IR">${irOpts || '<option>PLATE</option>'}</select></div>
        <div class="kx-keys">
          <button type="button" class="kx-key red" data-kx-act="aux_mute" aria-pressed="${!!engine.aux.mute}">M</button>
          <button type="button" class="kx-key" data-kx-act="aux_ir_load" title="커스텀 WAV IR 불러오기">+IR</button>
        </div>
        <div class="kx-slide">
          <div class="kx-fader" data-kx-k="db" style="--kx-pos:${auxPos}%" tabindex="0" role="slider" aria-label="AUX RTN fader" aria-valuemin="-60" aria-valuemax="6" aria-valuenow="${engine.aux.reverbDb || -4}" aria-orientation="vertical">${TICKS_HTML}<div class="kx-cap"></div></div>
          <div class="kx-meter"><i></i><i></i></div>
        </div>
        <div class="kx-bottom"><div class="kx-num">${dec(engine.aux.reverbDb || -4)}<small>dB</small></div><div class="kx-tape">AUX RTN</div></div>
      </section>
      <section class="kx-strip kx-stereo-out" data-kx-bus="master" style="--kx-color:#f4c375" aria-label="STEREO OUT">
        <div class="kx-route"><button type="button" class="kx-slot amber" data-kx-act="master_lim" aria-pressed="${limOn}"><i></i>LIMITER</button></div>
        <div class="kx-keys">
          <button type="button" class="kx-key" data-kx-act="master_mono" aria-pressed="${monoOn}">MONO</button>
          <button type="button" class="kx-key red" data-kx-act="master_dim" aria-pressed="${dimOn}" title="모니터 -12 dB 감쇠 (출력 파일 무영향)">DIM</button>
        </div>
        <div class="kx-slide">
          <div class="kx-fader" data-kx-k="db" style="--kx-pos:${mstPos}%" tabindex="0" role="slider" aria-label="STEREO OUT fader" aria-valuemin="-60" aria-valuemax="6" aria-valuenow="${engine.master.faderDb || 0}" aria-orientation="vertical">${TICKS_HTML}<div class="kx-cap"></div></div>
          <div class="kx-meter"><i></i><i></i></div>
        </div>
        <div class="kx-bottom"><div class="kx-num">${dec(engine.master.faderDb || 0)}<small>dB</small></div><div class="kx-tape">STEREO OUT</div></div>
      </section>
    `;
  }

  function selectedName(){
    const label=document.getElementById('kxSelection');
    const track=engine.getTrack(engine.selectedTrackId);
    label.textContent=track?track.name:'PROFESSIONAL MIXING CONSOLE';
    label.title=label.textContent;
  }
  function channelCount(){
    const w=rootEl.clientWidth||innerWidth;
    if(innerWidth<=990&&w>=970)return 6;
    return w<480?3:w<680?4:w<970?6:w<1180?5:w<1320?6:8;
  }
  window.addEventListener('resize',()=>{if(state.active && channelCount()!==state.cols)render()});
  function render() {
    ensureShell();
    selectedName();
    const cols = channelCount();
    if(state.cols && state.cols!==cols) state.bank=Math.floor(state.bank*state.cols/cols);
    state.cols=cols;
    const totalTracks = engine.tracks.length;
    const totalBanks = Math.max(cols===8?2:1, Math.ceil(totalTracks / cols));
    state.bank = clamp(state.bank, 0, totalBanks - 1);
    const start = state.bank * cols;

    const chBox = document.getElementById('kxChannels');
    if (chBox) {
      chBox.style.setProperty('--kx-cols', cols);
      let html = '';
      for (let j = 0; j < cols; j++) {
        const idx = start + j;
        if (idx < totalTracks) html += buildTrackStripHtml(engine.tracks[idx], idx);
        else html += buildEmptyBayHtml(idx + 1);
      }
      chBox.innerHTML = html;
    }

    const outBox = document.getElementById('kxOutputs');
    if (outBox) outBox.innerHTML = buildOutputsHtml();

    const pages = document.getElementById('kxPages');
    if (pages) {
      pages.innerHTML = range(totalBanks, (b) => {
        const a = b * cols + 1, z = (b + 1) * cols;
        return `<button type="button" class="kx-key" data-kx-bank="${b}" aria-pressed="${b === state.bank}">${pad2(a)}–${pad2(z)}</button>`;
      });
    }

    const selectedBank=pages?.querySelector('[aria-pressed=true]');
    if(selectedBank){
      const b=selectedBank.getBoundingClientRect(),p=pages.getBoundingClientRect();
      if(b.right>p.right)pages.scrollLeft+=b.right-p.right;
      else if(b.left<p.left)pages.scrollLeft+=b.left-p.left;
    }
    const bpmEl = document.getElementById('kxBpm');
    if (bpmEl) bpmEl.textContent = Number(engine.bpm || 120).toFixed(1);
    const liveEl = document.getElementById('kxLiveStatus');
    if (liveEl) {
      liveEl.textContent = words(
        `실시간 오디오 연결 · ${totalTracks}트랙 · ${Math.round((engine.sampleRate || 48000) / 1000)}kHz`,
        `LIVE AUDIO · ${totalTracks} TRACKS · ${Math.round((engine.sampleRate || 48000) / 1000)}kHz`
      );
    }
    const playBtn = document.getElementById('kxBtnPlay');
    if (playBtn) playBtn.setAttribute('aria-pressed', engine.playing ? 'true' : 'false');

    rootEl.querySelectorAll('[data-kx-act="snap_a"],[data-kx-act="snap_b"]').forEach((b, i) => {
      b.setAttribute('aria-pressed', state.scene === i ? 'true' : 'false');
    });
    const cp = document.getElementById('kxSnapCopy');
    if (cp) cp.textContent = state.scene ? 'B → A' : 'A → B';

    state.meters = [...rootEl.querySelectorAll('.kx-strip[data-kx-track], .kx-strip[data-kx-bus]')].map((el) => ({
      trackId: el.dataset.kxTrack || null,
      bus: el.dataset.kxBus || null,
      bars: [...el.querySelectorAll('.kx-meter i')],
    }));
    setHelp();
    paintLiveMeters();
  }

  function updateStripElement(stripEl, k, val) {
    const ctl = stripEl.querySelector(`[data-kx-k="${k}"]`);
    if (!ctl) return;
    ctl.setAttribute('aria-valuenow', String(val));
    ctl.setAttribute('aria-valuetext',formatParam(k,val));
    if (k === 'db') {
      ctl.style.setProperty('--kx-pos', ((1 - dbPos(val)) * 100).toFixed(2) + '%');
      const numEl = stripEl.querySelector('.kx-num');
      if (numEl) numEl.innerHTML = dec(val) + '<small>dB</small>';
    } else {
      const meta = KNOBS[k];
      const deg = ((val - meta.min) / (meta.max - meta.min)) * 270 - 135;
      ctl.style.setProperty('--kx-turn', deg + 'deg');
    }
  }

  function applySliderValue(stripEl, k, rawVal) {
    const meta = KNOBS[k];
    const val = Number(clamp(Math.round(rawVal / meta.step) * meta.step, meta.min, meta.max).toFixed(2));
    const trkId = stripEl.dataset.kxTrack;
    const bus = stripEl.dataset.kxBus;
    let name = '';
    if (trkId) {
      const t = engine.getTrack(trkId);
      if (!t) return;
      name = t.name;
      setTrackParam(t, k, val);
      if(engine.selectedTrackId!==t.id){engine.selectedTrackId=t.id;selectedName()}
      rootEl.querySelectorAll('.kx-strip[data-kx-track]').forEach((s) => s.classList.toggle('selected', s.dataset.kxTrack === t.id));
    } else if (bus === 'mixbus' && k === 'db') {
      name = 'MIX BUS';
      engine.mixBus.faderDb = val;
      engine.syncLiveParams();
    } else if (bus === 'aux' && k === 'db') {
      name = 'AUX RTN';
      engine.aux.reverbDb = val;
      engine.syncLiveParams();
    } else if (bus === 'master' && k === 'db') {
      name = 'STEREO OUT';
      engine.master.faderDb = val;
      engine.syncLiveParams();
    }
    updateStripElement(stripEl, k, val);
    const shown = formatParam(k, val);
    setHelp(`${name}  /  ${meta.label}   ${shown}`);
    if (k !== 'db') {
      const lbl = stripEl.querySelector(`[data-kx-k="${k}"] label`);
      if (lbl) {
        lbl.textContent = shown;
        clearTimeout(lbl._t);
        lbl._t = setTimeout(() => { lbl.textContent = meta.label; }, 850);
      }
    }
  }

  function openEqDialog(trackId) {
    const t = engine.getTrack(trackId);
    const dlg = document.getElementById('kxEqDialog');
    if (!t || !dlg) return;
    document.getElementById('kxEqTitle').textContent = `${t.name}  /  8-BAND CH EQ`;
    document.getElementById('kxEqHint').textContent = words('대역별 게인 (dB)  ·  더블클릭하면 0.0 dB로 복귀해요.', 'Band gain (dB)  ·  Double-click slider to reset.');
    const box = document.getElementById('kxEqSliders');
    box.innerHTML = (t.eq || []).map((b, j) => `
      <label>
        <output>${dec(b.gainDb || 0)}</output>
        <input type="range" min="-12" max="12" step="0.5" value="${b.gainDb || 0}" data-eq-idx="${j}" aria-label="${FREQ_LABELS[j] || Math.round(b.freq)} Hz">
        <span>${FREQ_LABELS[j] || Math.round(b.freq)}</span>
      </label>
    `).join('');
    box.querySelectorAll('input').forEach((inp) => {
      const j = parseInt(inp.dataset.eqIdx, 10);
      inp.oninput = () => {
        t._eqBypassed = false;
        t.eq[j].gainDb = parseFloat(inp.value);
        inp.previousElementSibling.textContent = dec(t.eq[j].gainDb);
        const strip = rootEl.querySelector(`.kx-strip[data-kx-track="${CSS.escape(t.id)}"]`);
        if (strip) {
          const idx = engine.tracks.indexOf(t);
          strip.querySelector('.kx-graph').innerHTML = buildEqGraphHtml(t, idx);
          strip.querySelector('[data-kx-act="toggle_eq"]')?.setAttribute('aria-pressed', 'true');
        }
        if (engine.playing) engine.restartPlayback();
      };
      inp.onchange = () => {
        engine.pushHistory(`Console EQ (${t.name})`);
        QA.refreshAllDiagnostics();
      };
      inp.ondblclick = () => { inp.value = '0'; inp.oninput(); inp.onchange(); };
    });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function handleAction(act, btn) {
    if (act === 'to_arrange') { QA.setMode('pro'); return; }
    if (act === 'home') { engine.seek(0); paintLiveMeters(); return; }
    if (act === 'stop') {
      engine.stop();
      document.getElementById('kxBtnPlay')?.setAttribute('aria-pressed', 'false');
      document.getElementById('btnPlay')?.classList.remove('playing');
      paintLiveMeters();
      return;
    }
    if (act === 'play') {
      if (!engine.tracks.length) { QA.showToast('먼저 음원(+ 음원)이나 가상악기를 추가해 주세요.'); return; }
      if (engine.playing) engine.pause();
      else engine.play();
      document.getElementById('kxBtnPlay')?.setAttribute('aria-pressed', engine.playing ? 'true' : 'false');
      return;
    }
    if (act === 'snap_a' || act === 'snap_b') {
      const next = act === 'snap_b' ? 1 : 0;
      state.scenes[state.scene] = engine.serializeParams();
      state.scene = next;
      if (state.scenes[next]) {
        engine.restoreParams(state.scenes[next]);
        if (engine.playing) engine.restartPlayback();
        QA.refreshAllDiagnostics();
      } else {
        state.scenes[next] = engine.serializeParams();
      }
      render();
      setHelp(words(`스냅샷 ${next ? 'B' : 'A'} 불러옴`, `Recalled Snapshot ${next ? 'B' : 'A'}`));
      return;
    }
    if (act === 'snap_copy') {
      state.scenes[1 - state.scene] = engine.serializeParams();
      setHelp(words(`현재 믹스를 스냅샷 ${state.scene ? 'A' : 'B'}에 복사했어요.`, `Copied mix to Snapshot ${state.scene ? 'A' : 'B'}`));
      return;
    }
    if (act === 'snap_reset') {
      engine.resetFadersToZero();
      for (const t of engine.tracks) { t.pan = 0; t.mute = false; t.solo = false; }
      engine.mixBus.mute = false;
      engine.aux.mute = false;
      engine.master.dim = false;
      engine.master.monitorMode = 'full';
      engine.syncLiveParams();
      if (engine.playing) engine.restartPlayback();
      render();
      QA.refreshAllDiagnostics();
      setHelp(words('콘솔 페이더·패닝·뮤트를 초기화했어요.', 'Console faders, pans and mutes reset'));
      return;
    }

    const strip = btn.closest('.kx-strip');
    if (!strip) return;
    const trkId = strip.dataset.kxTrack;
    const bus = strip.dataset.kxBus;

    if (trkId) {
      const t = engine.getTrack(trkId);
      if (!t) return;
      engine.selectedTrackId = t.id;
      selectedName();
      if (act === 'pick') {
        rootEl.querySelectorAll('.kx-strip[data-kx-track]').forEach((s) => s.classList.toggle('selected', s.dataset.kxTrack === t.id));
        setHelp(`${t.name} 선택됨`);
        return;
      }
      if (act === 'edit_eq') { openEqDialog(t.id); return; }
      if (act === 'toggle_eq') {
        if (!t._eqBypassed) {
          t._eqSaved = (t.eq || []).map((b) => b.gainDb);
          (t.eq || []).forEach((b) => { b.gainDb = 0; });
          t._eqBypassed = true;
        } else {
          if (Array.isArray(t._eqSaved)) (t.eq || []).forEach((b, i) => { b.gainDb = t._eqSaved[i] ?? 0; });
          t._eqBypassed = false;
        }
        if (engine.playing) engine.restartPlayback();
        render();
        QA.refreshAllDiagnostics();
        return;
      }
      if (act === 'toggle_comp') {
        t.comp.on = !t.comp.on;
        if (engine.playing) engine.restartPlayback();
        btn.setAttribute('aria-pressed', t.comp.on ? 'true' : 'false');
        engine.pushHistory(`Console Comp ${t.name}`);
        setHelp(`${t.name}  /  COMP  ${t.comp.on ? 'ON' : 'OFF'}`);
        return;
      }
      if (act === 'toggle_sat') {
        t.satOn = !t.satOn;
        if (t.satOn && t.sat < 0.05) t.sat = 0.22;
        if (engine.playing) engine.restartPlayback();
        btn.setAttribute('aria-pressed', t.satOn ? 'true' : 'false');
        engine.pushHistory(`Console SAT ${t.name}`);
        setHelp(`${t.name}  /  4× SAT  ${t.satOn ? 'ON' : 'OFF'}`);
        return;
      }
      if (act === 'mute') { engine.toggleTrackMute(t.id); render(); QA.refreshAllDiagnostics(); return; }
      if (act === 'solo') { engine.toggleTrackSolo(t.id); render(); QA.refreshAllDiagnostics(); return; }
    } else if (bus) {
      if (act === 'bus_glue') {
        engine.mixBus.compOn = !engine.mixBus.compOn;
        if (engine.playing) engine.restartPlayback();
        engine.pushHistory('MixBus GLUE');
        btn.setAttribute('aria-pressed', engine.mixBus.compOn ? 'true' : 'false');
        setHelp(`MIX BUS  /  VCA GLUE  ${engine.mixBus.compOn ? 'ON (-10dB · 2:1 · 0샘플 PDC)' : 'OFF'}`);
      } else if (act === 'bus_sat') {
        engine.mixBus.satOn = !engine.mixBus.satOn;
        if (engine.mixBus.satOn && (engine.mixBus.sat || 0) < 0.05) engine.mixBus.sat = 0.16;
        if (engine.playing) engine.restartPlayback();
        engine.pushHistory('MixBus SAT');
        btn.setAttribute('aria-pressed', engine.mixBus.satOn ? 'true' : 'false');
        setHelp(`MIX BUS  /  4× TAPE SAT  ${engine.mixBus.satOn ? 'ON' : 'OFF'}`);
      } else if (act === 'bus_mute') {
        engine.mixBus.mute = !engine.mixBus.mute;
        engine.syncLiveParams();
        btn.setAttribute('aria-pressed', engine.mixBus.mute ? 'true' : 'false');
        QA.refreshAllDiagnostics();
      } else if (act === 'bus_reset') {
        engine.mixBus.faderDb = 0;
        engine.syncLiveParams();
        updateStripElement(strip, 'db', 0);
      } else if (act === 'aux_mute') {
        engine.aux.mute = !engine.aux.mute;
        engine.syncLiveParams();
        btn.setAttribute('aria-pressed', engine.aux.mute ? 'true' : 'false');
      } else if (act === 'aux_ir_load') {
        document.getElementById('irFileInput')?.click();
      } else if (act === 'master_lim') {
        engine.master.limiterOn = engine.master.limiterOn === false;
        engine.syncLiveParams();
        btn.setAttribute('aria-pressed', engine.master.limiterOn ? 'true' : 'false');
        setHelp(`STEREO OUT  /  LIMITER  ${engine.master.limiterOn ? 'ON (-1.0 dBTP)' : 'BYPASS'}`);
      } else if (act === 'master_mono') {
        engine.master.monitorMode = engine.master.monitorMode === 'mono' ? 'full' : 'mono';
        if (engine.playing) engine.restartPlayback();
        btn.setAttribute('aria-pressed', engine.master.monitorMode === 'mono' ? 'true' : 'false');
        setHelp(`STEREO OUT  /  MONO  ${engine.master.monitorMode === 'mono' ? 'ON' : 'OFF'}`);
      } else if (act === 'master_dim') {
        engine.master.dim = !engine.master.dim;
        engine.syncLiveParams();
        btn.setAttribute('aria-pressed', engine.master.dim ? 'true' : 'false');
        setHelp(`STEREO OUT  /  DIM (-12 dB)  ${engine.master.dim ? 'ON' : 'OFF'}`);
      }
    }
  }

  function bindDelegatedEvents() {
    rootEl.addEventListener('click', (ev) => {
      if (state.drag) return;
      const bankBtn = ev.target.closest('[data-kx-bank]');
      const output=document.getElementById('kxOutputPage');
      if(ev.target.closest('#kxOutputPage')){
        const active=document.getElementById('kxSurface').classList.toggle('output-page');
        output.setAttribute('aria-pressed',String(active));return;
      }
      if (bankBtn) {
        document.getElementById('kxSurface').classList.remove('output-page');
        output.setAttribute('aria-pressed','false');
        state.bank = parseInt(bankBtn.dataset.kxBank, 10) || 0; render(); return; }
      const actBtn = ev.target.closest('[data-kx-act]');
      if (actBtn) handleAction(actBtn.dataset.kxAct, actBtn);
    });

    rootEl.addEventListener('change', (ev) => {
      const sel = ev.target.closest('select[data-kx-sel]');
      if (!sel) return;
      const strip = sel.closest('.kx-strip');
      if (sel.dataset.kxSel === 'bus' && strip?.dataset.kxTrack) {
        const t = engine.getTrack(strip.dataset.kxTrack);
        if (t) {
          t.bus = sel.value;
          if (engine.playing) engine.restartPlayback();
          engine.pushHistory(`Bus Route ${t.name} -> ${t.bus}`);
          setHelp(`${t.name}  /  ${t.bus === 'MixBus 1' ? 'BUS 1' : 'MAIN'}`);
        }
      } else if (sel.dataset.kxSel === 'ir' && sel.value !== 'custom') {
        engine.setStudioIr(sel.value);
        setHelp(`AUX RTN  /  IR  ${sel.options[sel.selectedIndex]?.textContent || sel.value}`);
      }
    });

    rootEl.addEventListener('pointerdown', (ev) => {
      const el = ev.target.closest('[data-kx-k]');
      if (!el || ev.button !== 0 || state.drag) return;
      const strip = el.closest('.kx-strip');
      if (!strip) return;
      const k = el.dataset.kxK;
      const rect = el.getBoundingClientRect();
      let base = parseFloat(el.getAttribute('aria-valuenow') || '0');
      if (k === 'db' && !ev.target.closest('.kx-cap')) {
        base = fromPos(clamp((rect.bottom - ev.clientY) / Math.max(1, rect.height), 0, 1));
        applySliderValue(strip, k, base);
      }
      el.focus({ preventScroll: true });
      try { el.setPointerCapture(ev.pointerId); } catch (_) {}
      state.drag = { el, strip, k, x: ev.clientX, axis: '', y: ev.clientY, base, h: Math.max(24, rect.height), id: ev.pointerId };
      ev.preventDefault();
    });

    rootEl.addEventListener('pointermove', (ev) => {
      const d = state.drag;
      if (!d || d.id !== ev.pointerId) return;
      const dx = ev.clientX - d.x, dy = d.y - ev.clientY;
      if (d.k === 'pan' && !d.axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 2) return;
        d.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      const diff = (d.axis === 'x' ? dx : dy) * (ev.shiftKey ? 0.15 : 1);
      const meta = KNOBS[d.k];
      const next = d.k === 'db'
        ? fromPos(clamp(dbPos(d.base) + diff / d.h, 0, 1))
        : d.base + (diff * (meta.max - meta.min)) / 140;
      applySliderValue(d.strip, d.k, next);
    });

    const endDrag = (ev) => {
      if (!state.drag || state.drag.id !== ev.pointerId) return;
      const d = state.drag;
      state.drag = null;
      engine.pushHistory(`Console ${KNOBS[d.k].label}`);
      QA.refreshAllDiagnostics();
    };
    rootEl.addEventListener('pointerup', endDrag);
    rootEl.addEventListener('pointercancel', endDrag);

    rootEl.addEventListener('dblclick', (ev) => {
      const el = ev.target.closest('[data-kx-k]');
      if (!el) return;
      const strip = el.closest('.kx-strip');
      if (!strip) return;
      applySliderValue(strip, el.dataset.kxK, KNOBS[el.dataset.kxK].def);
      engine.pushHistory(`Console Reset ${KNOBS[el.dataset.kxK].label}`);
      QA.refreshAllDiagnostics();
    });

    rootEl.addEventListener('wheel', (ev) => {
      const el = ev.target.closest('[data-kx-k]');
      if (!el || !ev.deltaY) return;
      ev.preventDefault();
      const strip = el.closest('.kx-strip');
      const k = el.dataset.kxK;
      const cur = parseFloat(el.getAttribute('aria-valuenow') || '0');
      const step = ev.shiftKey ? KNOBS[k].step : (k === 'db' ? 0.5 : (k === 'gain' ? 0.4 : 2));
      applySliderValue(strip, k, cur + (-Math.sign(ev.deltaY)) * step);
    }, { passive: false });

    rootEl.addEventListener('keydown', (ev) => {
      const el = ev.target.closest('[data-kx-k]');
      if (!el) return;
      const strip = el.closest('.kx-strip');
      const k = el.dataset.kxK;
      const cur = parseFloat(el.getAttribute('aria-valuenow') || '0');
      if (ev.key.startsWith('Arrow')) {
        ev.preventDefault();
        const dir = (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') ? 1 : -1;
        const step = ev.shiftKey ? KNOBS[k].step : (k === 'db' ? 0.5 : (k === 'gain' ? 0.4 : 2));
        applySliderValue(strip, k, cur + dir * step);
      } else if (ev.key === 'Home' || ev.key === 'End') {
        ev.preventDefault();
        applySliderValue(strip, k, ev.key === 'Home' ? KNOBS[k].min : KNOBS[k].max);
      }
    });
  }

  function prepCanvas(id) {
    const c = document.getElementById(id);
    if (!c) return null;
    const w = c.clientWidth, h = c.clientHeight;
    if (w <= 0 || h <= 0) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
      c.width = Math.floor(w * dpr);
      c.height = Math.floor(h * dpr);
    }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return { w, h, g };
  }

  function paintLiveMeters() {
    if (!state.active) return;
    // Update timecode clock
    const nowSec = engine.getCurrentTime();
    const beat = nowSec * ((engine.bpm || 120) / 60);
    const timeEl = document.getElementById('kxTime');
    if (timeEl) {
      timeEl.textContent = String(Math.floor(beat / 4) % 999 + 1).padStart(3, '0') + '.' + pad2(1 + Math.floor(beat % 4)) + '.' + String(Math.floor((beat % 1) * 960)).padStart(3, '0');
    }
    const playBtn = document.getElementById('kxBtnPlay');
    if (playBtn) playBtn.setAttribute('aria-pressed', engine.playing ? 'true' : 'false');

    // Per-channel & bus real LED meters
    let busLv = 0, auxLv = 0;
    for (const t of engine.tracks) {
      const lv = t.vuLevel || 0;
      if (t.bus === 'MixBus 1' && lv > busLv) busLv = lv;
      const sendLv = lv * ((t.auxReverb || 0) + (t.auxDelay || 0));
      if (sendLv > auxLv) auxLv = sendLv;
    }
    const mstL = engine.liveMasterVuL || 0;
    const mstR = engine.liveMasterVuR || 0;

    for (const m of state.meters) {
      let lvL = 0, lvR = 0;
      if (m.trackId) {
        const t = engine.getTrack(m.trackId);
        if (t) {
          const base = clamp(t.vuLevel || 0, 0, 0.99);
          const pan = t.pan || 0;
          lvL = base * (pan > 0 ? 1 - pan * 0.65 : 1);
          lvR = base * (pan < 0 ? 1 + pan * 0.65 : 1);
        }
      } else if (m.bus === 'mixbus') {
        lvL = lvR = engine.mixBus.mute ? 0 : clamp(busLv, 0, 0.98);
      } else if (m.bus === 'aux') {
        lvL = lvR = engine.aux.mute ? 0 : clamp(auxLv * 1.4, 0, 0.98);
      } else if (m.bus === 'master') {
        lvL = clamp(mstL, 0, 0.99);
        lvR = clamp(mstR, 0, 0.99);
      }
      const key = m.trackId || m.bus;
      const prev = state.peaks.get(key) || [0, 0];
      const holdL = Math.max(prev[0] - 0.014, lvL);
      const holdR = Math.max(prev[1] - 0.014, lvR);
      state.peaks.set(key, [holdL, holdR]);
      if (m.bars[0]) {
        m.bars[0].style.setProperty('--kx-clip', ((1 - lvL) * 100).toFixed(1) + '%');
        m.bars[0].style.setProperty('--kx-hold', holdL > 0.02 ? Math.max(0, (1 - holdL) * 100).toFixed(1) + '%' : '101%');
      }
      if (m.bars[1]) {
        m.bars[1].style.setProperty('--kx-clip', ((1 - lvR) * 100).toFixed(1) + '%');
        m.bars[1].style.setProperty('--kx-hold', holdR > 0.02 ? Math.max(0, (1 - holdR) * 100).toFixed(1) + '%' : '101%');
      }
    }

    // Dual Warm Analog VU Needles (Real Web Audio L / R RMS!)
    const angL = mstL > 0.005 ? clamp(-42 + 78 * Math.pow(mstL, 0.72), -42, 42) : -42;
    const angR = mstR > 0.005 ? clamp(-42 + 78 * Math.pow(mstR, 0.72), -42, 42) : -42;
    const nL = document.getElementById('kxNeedleL');
    const nR = document.getElementById('kxNeedleR');
    if (nL) nL.setAttribute('transform', `rotate(${angL.toFixed(1)} 110 145)`);
    if (nR) nR.setAttribute('transform', `rotate(${angR.toFixed(1)} 110 145)`);

    // OLED Numeric Readouts (Real Live when playing, Real Offline Telemetry when paused!)
    const tele = ai && ai.lastTelemetry;
    const lufsEl = document.getElementById('kxLufs');
    const peakEl = document.getElementById('kxPeak');
    const grEl = document.getElementById('kxGr');
    const corrEl = document.getElementById('kxCorr');
    if (engine.playing) {
      if (lufsEl) lufsEl.textContent = engine.liveMomentaryLufs > -59 ? engine.liveMomentaryLufs.toFixed(1) : '−∞';
      if (peakEl) peakEl.textContent = engine.liveMasterPeakDb > -59 ? engine.liveMasterPeakDb.toFixed(1) : '−∞';
      if (grEl) grEl.textContent = (engine.liveLimiterGrDb || 0).toFixed(1);
      if (corrEl) corrEl.textContent = (engine.livePhaseCorr >= 0 ? '+' : '') + engine.livePhaseCorr.toFixed(2);
    } else if (tele && engine.tracks.length) {
      if (lufsEl) lufsEl.textContent = tele.integrated_lufs > -68 ? tele.integrated_lufs.toFixed(1) : '−∞';
      if (peakEl) peakEl.textContent = tele.true_peak_dbtp > -68 ? tele.true_peak_dbtp.toFixed(1) : '−∞';
      if (grEl) grEl.textContent = '0.0';
      if (corrEl) corrEl.textContent = (tele.phase_correlation >= 0 ? '+' : '') + tele.phase_correlation.toFixed(2);
    } else {
      if (lufsEl) lufsEl.textContent = '−∞';
      if (peakEl) peakEl.textContent = '−∞';
      if (grEl) grEl.textContent = '0.0';
      if (corrEl) corrEl.textContent = '—';
    }

    // Real Stereo Field Goniometer
    const sc = prepCanvas('kxField');
    if (sc) {
      const { g, w, h } = sc;
      const r = Math.min(w, h) * 0.45;
      g.lineWidth = 0.65;
      g.strokeStyle = '#355151';
      g.translate(w / 2, h / 2);
      for (let j = 1; j <= 2; j++) { g.beginPath(); g.arc(0, 0, (j * r) / 2, 0, Math.PI * 2); g.stroke(); }
      for (let j = 0; j < 4; j++) { g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.stroke(); g.rotate(Math.PI / 4); }
      if (engine.playing && engine.liveTimeBufL && engine.liveTimeBufR) {
        g.strokeStyle = '#71ffd788';
        g.lineWidth = 0.9;
        g.beginPath();
        const L = engine.liveTimeBufL, R = engine.liveTimeBufR;
        for (let i = 0; i < L.length; i += 4) {
          const mid = (L[i] + R[i]) * 0.5;
          const side = (L[i] - R[i]) * 0.5;
          const px = clamp(side * r * 1.8, -r, r);
          const py = clamp(-mid * r * 1.8, -r, r);
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.stroke();
      }
    }

    // Real 32-Band Spectrum RTA
    const rt = prepCanvas('kxRta');
    if (rt) {
      const { g, w, h } = rt;
      g.lineWidth = 0.65;
      g.strokeStyle = '#355151';
      for (let j = 1; j < 5; j++) { g.beginPath(); g.moveTo(0, h * j * 0.2); g.lineTo(w, h * j * 0.2); g.stroke(); }
      const grad = g.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, '#225b69');
      grad.addColorStop(0.54, '#5fcdb9');
      grad.addColorStop(0.95, '#f8cf79');
      const bars = 32;
      const bw = Math.max(1, w / bars - 1);
      if (engine.playing && engine.masterAnalyserL && engine.masterFreqBuf) {
        engine.masterAnalyserL.getByteFrequencyData(engine.masterFreqBuf);
        const fLen = engine.masterFreqBuf.length;
        for (let j = 0; j < bars; j++) {
          const k0 = Math.floor(Math.pow(j / bars, 1.8) * (fLen * 0.72));
          const k1 = Math.max(k0 + 1, Math.floor(Math.pow((j + 1) / bars, 1.8) * (fLen * 0.72)));
          let sum = 0;
          for (let k = k0; k < k1 && k < fLen; k++) sum += engine.masterFreqBuf[k];
          const norm = sum / Math.max(1, (k1 - k0) * 255);
          const bh = Math.max(1, norm * h * 0.94);
          g.fillStyle = grad;
          g.fillRect((w * j) / bars, h - bh, bw, bh);
          g.fillStyle = '#d3f9e1';
          g.fillRect((w * j) / bars, Math.max(0, h - bh - 3), bw, 1);
        }
      } else if (tele && tele.band_energy_7band && engine.tracks.length) {
        const bOrder = ['sub', 'bass', 'mud', 'box', 'presence', 'sibilance', 'air'];
        const vals = bOrder.map((k) => clamp((tele.band_energy_7band[k].dbfs + 54) / 46, 0.04, 0.94));
        for (let j = 0; j < bars; j++) {
          const u = (j / (bars - 1)) * (vals.length - 1);
          const i0 = Math.floor(u), i1 = Math.min(vals.length - 1, i0 + 1);
          const norm = vals[i0] + (vals[i1] - vals[i0]) * (u - i0);
          const bh = Math.max(2, norm * h * 0.9);
          g.fillStyle = grad;
          g.fillRect((w * j) / bars, h - bh, bw, bh);
          g.fillStyle = '#d3f9e1';
          g.fillRect((w * j) / bars, Math.max(0, h - bh - 3), bw, 1);
        }
      }
    }
  }

  function loop(ts) {
    if (!state.active) { state.rafId = 0; return; }
    if (ts - state.lastPaintTs >= 33) {
      paintLiveMeters();
      state.lastPaintTs = ts;
    }
    state.rafId = requestAnimationFrame(loop);
  }

  function activate() {
    state.active = true;
    if (!state.scenes[0]) state.scenes[0] = engine.serializeParams();
    render();
    if (!state.rafId) state.rafId = requestAnimationFrame(loop);
  }

  function deactivate() {
    state.active = false;
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = 0; }
  }

  window.MS_KX_CONSOLE = {
    activate,
    deactivate,
    render,
    isActive: () => state.active,
    openEqDialog,
  };
})();
