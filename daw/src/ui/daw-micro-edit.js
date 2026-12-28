/**
 * MASTER STUDIO Next-Gen AI DAW — Precision Waveform Zoom & Micro-Editing Engine
 * Capabilities:
 *   - Adaptive Multi-Resolution Waveform Zoom: 20 px/sec -> 8,000 px/sec (12,500% sample-level)
 *   - Direct PCM Stereo L/R Rendering (> 300 px/sec) & Connected Sample Dots (≥ 5 px/sample)
 *   - Waveform Vertical Amplitude Zoom (x1 / x2 / x4 without altering audio)
 *   - Interactive Overview Minimap Scrollbar
 *   - 4 Direct Manipulation Tools: Move/Trim/Fade (V), Range Select (R), Razor Split (C), Gain Pen (P)
 *   - Zero-Crossing Snap (ZC) + Auto 5ms De-Click Split + Auto Equal-Power Overlap Crossfade (X)
 *   - Multi-Point Clip Gain Envelope Automation (±24 dB, real-time per-pixel waveform scaling)
 *   - Dedicated Magnified Stereo L/R Precision Editor Tab (#btab-microedit)
 */
(function () {
  'use strict';

  const QA = window.MS_DAW_QA;
  if (!QA) return;
  const { engine, ui } = QA;
  const $ = (id) => document.getElementById(id);

  function syncScopeLabels() {
    const en = document.body.dataset.lang === 'en';
    const key = $('bandKey');
    key.querySelector('b').textContent = en ? 'LO' : '저';
    key.childNodes[1].textContent = en ? ' MID ' : ' 중 ';
    key.querySelector('i').textContent = en ? 'HI' : '고';
    key.title = en ? 'Dominant band, split near 250 Hz and 4 kHz' : '약 250 Hz와 4 kHz 기준으로 가장 강한 대역을 표시해요';
    $('btnMicroZoomIn').textContent = en ? 'Zoom in' : '확대';
    $('btnMicroZoomOut').textContent = en ? 'Zoom out' : '축소';
    $('btnMicroSample').title = en ? 'Toggle sample view at playhead' : '재생 위치에서 개별 샘플을 확인해요';
  }
  syncScopeLabels();
  new MutationObserver(syncScopeLabels).observe(document.body,{attributes:true,attributeFilter:['data-lang']});

  const AUTO_META = {
    volume: { label: '볼륨', color: '#38d9c8', min: -48, max: 6, fmt: (v) => (v >= 0 ? '+' : '') + v.toFixed(1) + 'dB' },
    pan: { label: '패닝', color: '#c48bff', min: -1, max: 1, fmt: (v) => Math.abs(v) < 0.02 ? 'C' : (v < 0 ? 'L' + Math.round(-v * 100) : 'R' + Math.round(v * 100)) },
    auxReverb: { label: '리버브', color: '#60a5fa', min: 0, max: 1, fmt: (v) => Math.round(v * 100) + '%' },
    auxDelay: { label: '딜레이', color: '#f59e0b', min: 0, max: 1, fmt: (v) => Math.round(v * 100) + '%' },
  };

  const me = {
    tool: 'select',      // select | range | razor | gain
    autoLane: 'off',     // off | volume | pan | auxReverb | auxDelay
    zeroCross: true,
    waveAmp: 1.0,        // 1, 1.5, 2, 3, 4 visual vertical zoom
    waveView: 'spectral',  // stereo (Auto L/R) | spectral (3-band frequency tint) | mono (Combined full-height)
    selRange: null,      // { trackId, start, end }
    hoverX: -1,
    hoverY: -1,
    hoverSec: 0,
    microPxPerSec: 256,  // Magnified bottom scope zoom (up to 18 px/sample)
    microScrollSec: 0,
    drag: null,
  };

  function autoValToY(lane, val, trackY, th) {
    const m = AUTO_META[lane];
    if (!m) return trackY + th * 0.5;
    const norm = Math.max(0, Math.min(1, (val - m.min) / (m.max - m.min)));
    return trackY + th - 7 - norm * Math.max(10, th - 26);
  }

  function yToAutoVal(lane, y, trackY, th) {
    const m = AUTO_META[lane];
    if (!m) return 0;
    const norm = 1 - Math.max(0, Math.min(1, (y - (trackY + 19)) / Math.max(10, th - 26)));
    return m.min + norm * (m.max - m.min);
  }

  function setAutoLane(lane) {
    me.autoLane = AUTO_META[lane] ? lane : 'off';
    const sel = $('selAutoLane');
    if (sel) {
      sel.value = me.autoLane;
      sel.classList.toggle('active', me.autoLane !== 'off');
    }
    updateHud();
  }

  function getSnapStepSec() {
    const val = $('selSnapGrid') ? $('selSnapGrid').value : '8';
    if (val === 'off') return 0;
    if (val === '10ms') return 0.01;
    const div = parseInt(val, 10) || 8;
    const beatSec = 60 / engine.bpm;
    return beatSec / (div / 4);
  }

  function snapSec(sec) {
    const step = getSnapStepSec();
    if (!step) return Math.max(0, sec);
    return Math.max(0, Math.round(sec / step) * step);
  }

  function setTool(t) {
    me.tool = t;
    document.querySelectorAll('#tlToolSeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === t);
    });
    const c = $('timelineCanvas');
    if (c) {
      c.style.cursor = t === 'razor' ? 'crosshair' : (t === 'gain' ? 'ns-resize' : (t === 'range' ? 'text' : 'default'));
    }
    updateHud();
  }

  function updateHud() {
    const hud = $('microHud');
    const names = { select: '이동(V)', range: '구간(R)', razor: '가위(C)', gain: '게인펜(P)' };
    const rngTxt = me.selRange
      ? ` · 선택 Δ${((me.selRange.end - me.selRange.start) * 1000).toFixed(1)}ms`
      : '';
    const autoTxt = me.autoLane !== 'off' && AUTO_META[me.autoLane]
      ? ` · 오토[${AUTO_META[me.autoLane].label}]`
      : '';
    if (hud) {
      hud.textContent = `도구: ${names[me.tool]} · ${me.hoverSec.toFixed(3)}s${rngTxt}${autoTxt} · ZC ${me.zeroCross ? 'ON' : 'OFF'}`;
    }
    const selTrk = engine.getTrack(engine.selectedTrackId);
    if ($('btnAutoClear')) {
      $('btnAutoClear').disabled = !(me.autoLane !== 'off' && selTrk && engine.hasTrackAutomation(selTrk, me.autoLane));
    }
    const hasRng = !!(me.selRange && me.selRange.end - me.selRange.start > 0.005);
    if ($('btnRangeSilence')) $('btnRangeSilence').disabled = !hasRng;
    if ($('btnRangeZoom')) $('btnRangeZoom').disabled = !hasRng;
    if ($('btnMiSilence')) $('btnMiSilence').disabled = !hasRng;
    if ($('btnMiIsolate')) $('btnMiIsolate').disabled = !hasRng;
  }

  function updateMicroInspector() {
    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) return;
    const c = t.clips[0];
    const xfs = engine.getTrackCrossfades(t);
    const pos=engine.getCurrentTime();
    const en=document.body.dataset.lang==='en';
    const focus=t.clips.find(v=>v.start<=pos&&pos<v.start+v.duration)||c;
    $('microScopeInfo').textContent=t.name+'  ·  '+pos.toFixed(3)+' s';
    $('clipTimingStats').textContent=focus ? (en?'Start ':'시작 ')+focus.start.toFixed(3)+(en?'s · Length ':'s · 길이 ')+focus.duration.toFixed(3)+(en?'s · Offset ':'s · 오프셋 ')+(focus.offset||0).toFixed(3)+'s' : '—';
    if(focus){
      $('microClipGainVal').textContent=(focus.gainDb||0).toFixed(1)+' dB';
      for(const [key,val] of [['numFadeInMs',Math.round((focus.fadeIn||0)*1000)],['numFadeOutMs',Math.round((focus.fadeOut||0)*1000)],['rngMicroClipGain',focus.gainDb||0]]){
        const el=$(key); if(document.activeElement!==el && Number(el.value)!==val)el.value=val;
      }
    }
    if ($('microTrackTitle')) $('microTrackTitle').textContent = t.name + (t.frozen ? ' [❄]' : '');
    if ($('microClipCount')) $('microClipCount').textContent = `${t.clips.length} 클립 · XF ${xfs.length}`;
    if ($('miCursorMs')) $('miCursorMs').textContent = (engine.getCurrentTime() * 1000).toFixed(1) + ' ms';
    if (c) {
      const g = c.gainDb || 0;
      if ($('miClipGain')) $('miClipGain').textContent = (g >= 0 ? '+' : '') + g.toFixed(1) + ' dB';
      if ($('miFadeMs')) $('miFadeMs').textContent = `${Math.round((c.fadeIn || 0) * 1000)} / ${Math.round((c.fadeOut || 0) * 1000)} ms`;
      if ($('btnMicroPhase')) $('btnMicroPhase').classList.toggle('active', !!c.invertPhase);
      if ($('btnMicroReverse')) $('btnMicroReverse').classList.toggle('active', !!c.reversed);
      if ($('btnMiFadeCurve')) $('btnMiFadeCurve').textContent = '커브: ' + (c.fadeCurve === 'lin' ? 'Linear' : 'S-Curve');
      const pSt = Number(c.pitchSemitones || 0);
      const tSt = Number(c.timeStretch || 1.0);
      if ($('rngClipPitch') && document.activeElement !== $('rngClipPitch')) $('rngClipPitch').value = String(pSt);
      if ($('valClipPitch')) $('valClipPitch').textContent = (pSt > 0 ? '+' : '') + pSt.toFixed(1) + ' st';
      if ($('rngClipStretch') && document.activeElement !== $('rngClipStretch')) $('rngClipStretch').value = String(tSt);
      if ($('valClipStretch')) $('valClipStretch').textContent = tSt.toFixed(2) + '×';
    }
  }

  // =========================================================================
  // 1. ULTRA-PRECISION PHYSICAL-PIXEL STEREO L/R & OSCILLOSCOPE WAVEFORM ENGINE
  // =========================================================================
  function waveDensity(c){
    if(ui.liteMode) return 1;
    const rect=c.getBoundingClientRect(), scale=rect.width/Math.max(1,c.clientWidth);
    // Bound canvas allocation on very large displays.
    return Math.min((devicePixelRatio||1)*scale,8192/Math.max(c.clientWidth,c.clientHeight,1),
      Math.sqrt(12582912/Math.max(1,c.clientWidth*c.clientHeight)));
  }


  // Display-only approximate band energy, memoized by PCM channel and sample rate.
  const colors = new WeakMap();
  function bands(buf,sr) {
    let cache=colors.get(buf);
    if(cache?.sr===sr)return cache;
    const a=1-Math.exp(-2*Math.PI*250/sr), b=1-Math.exp(-2*Math.PI*4000/sr);
    const bins=new Uint8Array(Math.ceil(buf.length/512));
    cache={sr,at(i){
      const k=Math.floor(i/512);
      if(bins[k])return bins[k];
      let low=0,wide=0,L=0,M=0,H=0;
      const start=k*512,end=Math.min(buf.length,start+512);
      for(let j=Math.max(0,start-128);j<end;j++){
        const x=buf[j];low+=a*(x-low);wide+=b*(x-wide);
        if(j>=start){L+=low*low;M+=(wide-low)**2;H+=(x-wide)**2}
      }
      return bins[k]=L>M&&L>H?1:H>M?3:2;
    }};
    colors.set(buf,cache);return cache;
  }
  function drawClipWaveform(ctx, t, c, cx, cy, cw, ch, viewStartSec, pxPerSec, splitStereo) {
    const webWave = !window.KRONIX_DESKTOP;
    const sr = engine.sampleRate;
    const srcL = t.buffers[0], srcR = t.buffers[1] || srcL;
    const mip = ui.waveMipmaps ? ui.waveMipmaps.get(t.id) : null;
    const scaleX = (typeof ctx.getTransform === 'function' ? ctx.getTransform().a : 1) || 1;
    const dpr = scaleX;
    const viewW = ctx.canvas.width / dpr;
    const visX0 = Math.max(0, Math.floor(cx));
    const visX1 = Math.min(Math.ceil(viewW), Math.ceil(cx + cw));
    if (visX1 <= visX0 || ch < 6) return;

    const hasPts = Array.isArray(c.gainPoints) && c.gainPoints.length > 0;
    const baseLin = window.MS_AUDIO.dbToLin(c.gainDb || 0);
    const ampScale = me.waveAmp;

    // Robust visual calibration: 98.5th-percentile reference so quiet stems shine cleanly without hiding transients
    const peakRef = mip ? Math.max(mip.p99Peak || 0, mip.maxAbs * 0.54) : 0.7;
    const visScale = peakRef > 0.008 ? Math.max(1.04, Math.min(3.8, 0.90 / peakRef)) : 1.0;
    const shapeAmp = (v) => {
      const a = Math.min(1, Math.abs(v));
      return (v < 0 ? -1 : 1) * (a > 0.0005 ? Math.pow(a, 0.80) : 0);
    };

    // Auto Dual-Lane Stereo L/R when audio is genuine stereo & lane has comfortable height
    const isGenuineStereo = mip ? !!mip.isStereo : (srcL !== srcR);
    const useDualStereo = splitStereo || (me.waveView !== 'mono' && isGenuineStereo && ch >= 38);
    const isSpectral = !splitStereo && me.waveView === 'spectral';

    const colStep = 1 / dpr; // Exact 1 physical Retina pixel column (0.5 CSS px on 2x display!)
    const samplesPerCol = (sr / pxPerSec) * colStep;
    const lanes = useDualStereo
      ? [
          { chIdx: 0, label: 'L', buf: srcL, pyr: mip ? mip.L : null, y0: cy, h: ch * 0.5 },
          { chIdx: 1, label: 'R', buf: srcR, pyr: mip ? mip.R : null, y0: cy + ch * 0.5, h: ch * 0.5 },
        ]
      : [
          { chIdx: -1, label: '', buf: srcL, bufR: srcR, pyr: mip ? mip.L : null, pyrR: mip ? mip.R : null, y0: cy, h: ch },
        ];

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx, cy, cw, ch);
    ctx.clip();
    ctx.globalAlpha = t.mute ? 0.24 : 1;

    // Subtle Stereo L / R Divider Hairline
    if (useDualStereo) {
      const divY = Math.round((cy + ch * 0.5) * dpr) / dpr;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
      ctx.fillRect(visX0, divY, visX1 - visX0, colStep);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fillRect(visX0, divY + colStep, visX1 - visX0, colStep);
    }

    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      const midY = lane.y0 + lane.h * 0.5;
      const halfH = Math.max(3, lane.h * 0.455);

      // Subtle Studio Reference Guides: -6 dB hairlines (tall lanes) + crisp 0 axis
      if (lane.h >= 34) {
        const g6 = halfH * 0.56;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
        ctx.fillRect(visX0, midY - g6, visX1 - visX0, colStep);
        ctx.fillRect(visX0, midY + g6, visX1 - visX0, colStep);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(visX0, Math.round(midY * dpr) / dpr, visX1 - visX0, colStep);

      if (useDualStereo && cw > 64 && !splitStereo) {
        ctx.fillStyle = lane.chIdx === 0 ? 'rgba(226, 232, 240, 0.50)' : 'rgba(147, 197, 253, 0.50)';
        ctx.font = '700 8px "SF Mono", ui-monospace, monospace';
        ctx.fillText(lane.label, Math.max(cx + 4, visX0 + 3), lane.y0 + 9);
      }

      // TIER 2: SMOOTH ANTIALIASED OSCILLOSCOPE + ZERO-CROSSING TICKS + PCM SAMPLE DOTS (Micro-Zoom!)
      if (!isSpectral && samplesPerCol < 3.2) {
        const buf = lane.buf;
        const bufR = lane.bufR || buf;
        const combineMono = lane.chIdx === -1 && buf !== bufR;
        const t0 = Math.max(c.start, viewStartSec);
        const t1 = Math.min(c.start + c.duration, viewStartSec + viewW / pxPerSec);
        const s0 = Math.max(0, Math.floor((t0-c.start)*sr));
        const s1 = Math.min(Math.floor(c.duration*sr)-1,Math.ceil((t1-c.start)*sr));
        if (s1 < s0) continue;

        const step = 1;
        const ptsX = [];
        const ptsY = [];
        const zcXs = [];
        let prevS = 0;

        for (let j=s0; j<=s1; ++j) {
          const localSec=j/sr;
          const s=Math.floor(c.offset*sr)+(c.reversed?Math.floor(c.duration*sr)-1-j:j);
          if(s<0||s>=buf.length)continue;
          const x = (c.start + localSec - viewStartSec) * pxPerSec;
          const raw = combineMono ? (buf[s] + bufR[s]) * 0.5 : buf[s];
          const g = (hasPts ? window.MS_AUDIO.dbToLin(engine.evalClipGainDb(c, localSec)) : baseLin) * ampScale * visScale * (c.invertPhase ? -1 : 1);
          const v = Math.max(-1, Math.min(1, raw * g));
          const y = midY - v * halfH;
          if (ptsX.length && ((prevS < 0 && raw >= 0) || (prevS > 0 && raw <= 0))) {
            const frac = Math.abs(prevS) / Math.max(1e-9, Math.abs(prevS) + Math.abs(raw));
            zcXs.push(ptsX[ptsX.length - 1] + (x - ptsX[ptsX.length - 1]) * frac);
          }
          prevS = raw;
          ptsX.push(x);
          ptsY.push(y);
        }

        if (ptsX.length > 0) {
          // Soft area under oscilloscope curve
          ctx.beginPath();
          ctx.moveTo(ptsX[0], midY);
          for (let i = 0; i < ptsX.length; i++) ctx.lineTo(ptsX[i], ptsY[i]);
          ctx.lineTo(ptsX[ptsX.length - 1], midY);
          ctx.closePath();
          ctx.fillStyle = lane.chIdx === 1 ? 'rgba(147, 197, 253, 0.22)' : 'rgba(241, 246, 255, 0.24)';
          ctx.fill();

          // Razor-sharp oscilloscope trace
          ctx.strokeStyle = lane.chIdx === 1 ? '#bae6fd' : '#f8fafc';
          ctx.lineWidth = 1.3;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(ptsX[0], ptsY[0]);
          for (let i = 1; i < ptsX.length; i++) ctx.lineTo(ptsX[i], ptsY[i]);
          ctx.stroke();

          // Zero-crossing micro-ticks along unity axis when zoomed in (> 2400 px/s)
          if (pxPerSec >= 2400 && zcXs.length) {
            ctx.fillStyle = 'rgba(56, 217, 200, 0.72)';
            for (let zi = 0; zi < zcXs.length; zi++) {
              ctx.fillRect(zcXs[zi] - 0.5, midY - 3, 1, 6);
            }
          }

          // Individual PCM sample nodes at detail zoom
          if (pxPerSec / sr >= 5 && step === 1) {
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#111318';
            ctx.lineWidth = 0.8;
            for (let i = 0; i < ptsX.length; i++) {
              ctx.beginPath();
              ctx.arc(ptsX[i], ptsY[i], 2.0, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
        continue;
      }

      // TIER 1: BATCHED 1-PHYSICAL-PIXEL VERTICAL PEAK NEEDLE + TRUE RMS CORE + EDGE TIPS + CLIP LED
      // Zero diagonal zigzag smearing -> razor-sharp transient valleys at every zoom level!
      const buf = lane.buf;
      const bufR = lane.bufR || buf;
      const combineMono = lane.chIdx === -1 && mip && mip.isStereo;
      const pyr = lane.pyr;
      const pyrR = lane.pyrR || pyr;
      const bufLen = buf.length;

      const useDirect = !pyr || samplesPerCol <= 96;
      const lvl = pyr
        ? (samplesPerCol <= 384 ? pyr.l0 : (samplesPerCol <= 1536 ? pyr.l1 : (samplesPerCol <= 6144 ? pyr.l2 : pyr.l3)))
        : null;
      const lvlR = (combineMono && pyrR)
        ? (samplesPerCol <= 384 ? pyrR.l0 : (samplesPerCol <= 1536 ? pyrR.l1 : (samplesPerCol <= 6144 ? pyrR.l2 : pyrR.l3)))
        : null;

      // Batch paths into minimal GPU draw calls for blazing fast Retina rendering
      const pPeak = new Path2D();
      const pRms = new Path2D();
      const pTips = new Path2D();
      const pClip = new Path2D();
      // Optional 3-band spectral tint paths (Low / Mid / High)
      const pSpecLow = isSpectral ? new Path2D() : null;
      const pSpecMid = isSpectral ? new Path2D() : null;
      const pSpecHi = isSpectral ? new Path2D() : null;
      const pSpecLowRms = isSpectral ? new Path2D() : null;
      const pSpecMidRms = isSpectral ? new Path2D() : null;
      const pSpecHiRms = isSpectral ? new Path2D() : null;

      const tint=isSpectral?bands(buf,sr):null;
      const startPix = Math.floor(visX0 * dpr);
      const endPix = Math.ceil(visX1 * dpr);
      const tipH = colStep;

      for (let ip = startPix; ip <= endPix; ip++) {
        const px = ip / dpr;
        const globalSec = viewStartSec + px / pxPerSec;
        const localSec = globalSec - c.start;
        if (localSec < 0 || localSec > c.duration) continue;

        const srcSec = c.offset + (c.reversed ? Math.max(0,c.duration-localSec-colStep/pxPerSec) : localSec);
        const sStart = Math.max(0, Math.floor(srcSec * sr));
        const sEnd = Math.min(bufLen - 1, Math.max(sStart, Math.floor((srcSec + colStep / pxPerSec) * sr)));

        let mn = 0, mx = 0, rm = 0;
        if (webWave && !useDirect && (!combineMono || samplesPerCol<=384)) {
          // Only aggregate complete buckets. Partial buckets at the two ends
          // are read from the PCM so a hit cannot smear into adjacent columns.
          if(sStart>=bufLen)continue;
          const end=Math.min(bufLen, Math.max(sStart+1,Math.floor((srcSec+colStep/pxPerSec)*sr)));
          let j=sStart,sq=0;
          const fine=pyr.l0, step=fine.block;
          while(j<end){
            if(!combineMono && j%step===0 && j+step<=end){
              const block=(j%lvl.block===0 && j+lvl.block<=end)?lvl:fine;
              const k=j/block.block;
              mn=Math.min(mn,block.min[k]);mx=Math.max(mx,block.max[k]);
              sq+=block.rms[k]*block.rms[k]*block.block;j+=block.block;
            }else{
              const v=combineMono?(buf[j]+bufR[j])*.5:buf[j];
              mn=Math.min(mn,v);mx=Math.max(mx,v);sq+=v*v;j++;
            }
          }
          rm=Math.sqrt(sq/Math.max(1,end-sStart));
        } else if (useDirect) {
          let sq = 0, cnt = 0;

          for (let s = sStart; s <= sEnd; s++) {
            const v = combineMono ? (buf[s] + bufR[s]) * 0.5 : buf[s];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
            sq += v * v;
            cnt++;
                      }
          rm = cnt ? Math.sqrt(sq / cnt) : 0;

        } else {
          const b0 = Math.max(0, Math.floor(sStart / lvl.block));
          const b1 = Math.min(lvl.max.length - 1, Math.max(b0, Math.floor(sEnd / lvl.block)));
          let rSq = 0, cnt = 0;
          for (let b = b0; b <= b1; b++) {
            let bMn = lvl.min[b], bMx = lvl.max[b], bRm = lvl.rms[b];
            if (lvlR) {
              if (lvlR.min[b] < bMn) bMn = lvlR.min[b];
              if (lvlR.max[b] > bMx) bMx = lvlR.max[b];
              bRm = Math.max(bRm, lvlR.rms[b]);
            }
            if (bMn < mn) mn = bMn;
            if (bMx > mx) mx = bMx;
            rSq += bRm * bRm;

            cnt++;
          }
          rm = cnt ? Math.sqrt(rSq / cnt) : 0;

        }

        const rawPeak = Math.max(Math.abs(mn), Math.abs(mx));
        const gRaw = (hasPts ? window.MS_AUDIO.dbToLin(engine.evalClipGainDb(c, localSec)) : baseLin);
        const isClipped = rawPeak * gRaw >= 0.992;
        const g = gRaw * ampScale * visScale * (c.invertPhase ? -1 : 1);

        const hi = shapeAmp(g >= 0 ? mx * g : mn * g);
        const lo = shapeAmp(g >= 0 ? mn * g : mx * g);
        const rAmp = Math.min(0.95, Math.abs(shapeAmp(rm * g * (webWave ? 1 : 1.12))));

        const topY = midY - hi * halfH;
        const botY = midY - lo * halfH;
        const peakH = Math.max(colStep, botY - topY);

        const rTopY = Math.max(topY, midY - rAmp * halfH);
        const rBotY = Math.min(botY, midY + rAmp * halfH);
        const rmsH = Math.max(0, rBotY - rTopY);

        if (isSpectral) {
          const band=tint.at((sStart+sEnd)>>>1);
          if (band===1) {
            pSpecLow.rect(px, topY, colStep, peakH);
            if (rmsH >= colStep) pSpecLowRms.rect(px, rTopY, colStep, rmsH);
          } else if (band===3) {
            pSpecHi.rect(px, topY, colStep, peakH);
            if (rmsH >= colStep) pSpecHiRms.rect(px, rTopY, colStep, rmsH);
          } else {
            pSpecMid.rect(px, topY, colStep, peakH);
            if (rmsH >= colStep) pSpecMidRms.rect(px, rTopY, colStep, rmsH);
          }
        } else {
          pPeak.rect(px, topY, colStep, peakH);
          if (rmsH >= colStep) pRms.rect(px, rTopY, colStep, rmsH);
        }

        // Razor-sharp 1 physical pixel peak-envelope micro-tips (zero zigzag smearing!)
        if (peakH >= 2.0) {
          pTips.rect(px, topY, colStep, tipH);
          pTips.rect(px, botY - tipH, colStep, tipH);
        }
        // True 0 dBFS digital clip warning caps
        if (isClipped) {
          pClip.rect(px, lane.y0 + 1, colStep, Math.max(2, tipH * 2.5));
          pClip.rect(px, lane.y0 + lane.h - Math.max(3, tipH * 2.5), colStep, Math.max(2, tipH * 2.5));
        }
      }

      if (isSpectral) {
        // Low (Sub/Bass Warm Amber-Coral), Mid (Vocal/Body Crisp Pearl), High (Sibilance/Hi-Hat Ice Cyan)
        if(webWave){
          ctx.fillStyle=t.color;ctx.fill(pSpecLow);ctx.fill(pSpecMid);ctx.fill(pSpecHi);
          ctx.globalAlpha*=.66;
        }
        ctx.fillStyle = webWave?'#eea95c55':'rgba(251, 146, 60, 0.44)'; ctx.fill(pSpecLow);
        ctx.fillStyle = webWave?'#ffdfab':'rgba(253, 186, 116, 0.90)'; ctx.fill(pSpecLowRms);
        ctx.fillStyle = webWave?'#d9faff18':'rgba(232, 242, 255, 0.42)'; ctx.fill(pSpecMid);
        ctx.fillStyle = 'rgba(248, 251, 255, 0.88)'; ctx.fill(pSpecMidRms);
        ctx.fillStyle = webWave?'#37dcebaf':'rgba(103, 232, 249, 0.48)'; ctx.fill(pSpecHi);
        ctx.fillStyle = 'rgba(165, 243, 252, 0.92)'; ctx.fill(pSpecHiRms);
        if(webWave)ctx.globalAlpha=t.mute ? .24 : 1;
      } else {
        // Native Studio Dual-Tone Matte White/Ice Waveform (Subtle L/R tint distinction)
        ctx.fillStyle = splitStereo ? '#a0daf9a0' : t.color;
        ctx.fill(pPeak);
        ctx.fillStyle = lane.chIdx === 1 ? '#d7f6ffd9' : '#ffffffdc';
        ctx.fill(pRms);
      }
      ctx.fillStyle = webWave?'#ffffff55':'rgba(255, 255, 255, 0.94)';
      ctx.fill(pTips);
      ctx.fillStyle = '#ff5a67';
      ctx.fill(pClip);
    }

    ctx.restore();
  }

  // Offscreen Static Waveform Layer Cache (Eliminates 60fps redraw of all waveforms -> ~0.08ms GPU blit!)
  const waveLayer = document.createElement('canvas');
  let lastStaticKey = '';
  let lastFrameKey = '';

  function buildStaticWaveLayer(w, h, dpr, startSec, endSec, rulerH, barRulerH, markerH, uiScale, scrollY) {
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (waveLayer.width !== pw || waveLayer.height !== ph) {
      waveLayer.width = pw; waveLayer.height = ph;
    }
    const ctx = waveLayer.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#1b1c1f';
    ctx.fillRect(0, 0, w, h);

    // Pro Workstation Alternating 2-Bar Musical Shading
    const beatSec = 60 / engine.bpm;
    const barSec = beatSec * 4;
    if (ui.pxPerSec < 350) {
      const firstBar = Math.max(0, Math.floor(startSec / barSec));
      for (let bar = firstBar; bar * barSec <= endSec + barSec; bar++) {
        if (Math.floor(bar / 2) % 2 === 0) {
          const bx0 = (bar * barSec - startSec) * ui.pxPerSec;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.022)';
          ctx.fillRect(bx0, rulerH, barSec * ui.pxPerSec, h - rulerH);
        }
      }
    }

    // 1) Top 24px Bar Ruler + Iconic Yellow Cycle Stripe
    ctx.fillStyle = '#25272b';
    ctx.fillRect(0, 0, w, barRulerH);
    if (engine.loop) {
      const lx0 = Math.max(0, (0 - startSec) * ui.pxPerSec);
      const lx1 = Math.min(w, (engine.duration - startSec) * ui.pxPerSec);
      if (lx1 > lx0) {
        ctx.fillStyle = window.KRONIX_DESKTOP ? '#b9881b' : '#d8450a';
        ctx.fillRect(lx0, 0, lx1 - lx0, 7);
        ctx.fillStyle = window.KRONIX_DESKTOP ? '#e5b22e' : '#ff6321';
        ctx.fillRect(lx0, 0, lx1 - lx0, 1.5);
      }
    }
    ctx.fillStyle = '#111214';
    ctx.fillRect(0, barRulerH - 1, w, 1);

    // 2) Global Arrangement Marker Track (Scales dynamically to full song duration!)
    ctx.fillStyle = '#202226';
    ctx.fillRect(0, barRulerH, w, markerH);
    const totalD = Math.max(8, engine.duration || 16);
    const markers = [
      { label: 'INTRO', s: 0, e: totalD * 0.20, col: '#333842' },
      { label: 'VERSE', s: totalD * 0.20, e: totalD * 0.50, col: '#2d3948' },
      { label: 'CHORUS', s: totalD * 0.50, e: totalD * 0.80, col: '#38465e' },
      { label: 'OUTRO', s: totalD * 0.80, e: totalD, col: '#31353e' },
    ];
    for (const mk of markers) {
      const mx0 = (mk.s - startSec) * ui.pxPerSec;
      const mw = (mk.e - mk.s) * ui.pxPerSec;
      if (mx0 + mw < 0 || mx0 > w) continue;
      ctx.fillStyle = mk.col;
      ctx.fillRect(mx0 + 0.5, barRulerH + 1, Math.max(1, mw - 1), markerH - 2);
      ctx.fillStyle = '#c8d0dc';
      ctx.font = `600 ${(8.5 * uiScale).toFixed(1)}px -apple-system, BlinkMacSystemFont, sans-serif`;
      if(Math.min(w,mx0+mw)-Math.max(0,mx0)>ctx.measureText(mk.label).width+10)ctx.fillText(mk.label, Math.max(mx0,0) + 6, barRulerH + markerH * 0.68);
    }
    ctx.fillStyle = '#111214';
    ctx.fillRect(0, rulerH - 1, w, 1);

    ctx.font = `600 ${(9.5 * uiScale).toFixed(1)}px "SF Mono", ui-monospace, Menlo, monospace`;
    ctx.fillStyle = '#a5adb9';

    if (ui.pxPerSec >= 350) {
      const stepSec = [.001,.002,.005,.01,.02,.05,.1,.2,.5,1].find(v=>v*ui.pxPerSec>=70*uiScale)||1;
      const firstTick = Math.floor(startSec / stepSec) * stepSec;
      for (let t = firstTick; t <= endSec + stepSec; t += stepSec) {
        const x = (t - startSec) * ui.pxPerSec;
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath(); ctx.moveTo(x, rulerH); ctx.lineTo(x, h); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath(); ctx.moveTo(x, barRulerH * 0.48); ctx.lineTo(x, barRulerH); ctx.stroke();
        ctx.fillText(t < 10 ? (t * 1000).toFixed(0) + 'ms' : t.toFixed(stepSec<.01?3:2) + 's', x + 3, barRulerH - 4);
      }
    } else {
      const firstBar = Math.max(0, Math.floor(startSec / barSec));
      for (let bar = firstBar; bar * barSec <= endSec + barSec; bar++) {
        const x = (bar * barSec - startSec) * ui.pxPerSec;
        ctx.strokeStyle = 'rgba(255,255,255,0.075)';
        ctx.beginPath(); ctx.moveTo(x, rulerH); ctx.lineTo(x, h); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.24)';
        ctx.beginPath(); ctx.moveTo(x, barRulerH * 0.42); ctx.lineTo(x, barRulerH); ctx.stroke();
        if(bar % Math.max(1,Math.ceil(35/(barSec*ui.pxPerSec)))===0){
          ctx.fillStyle='#e3e9f2';ctx.fillText(String(bar+1).padStart(2,'0'),x+5,barRulerH-4);
          if(barSec*ui.pxPerSec>112){ctx.fillStyle='#94a3b8';ctx.fillText((bar*barSec).toFixed(2)+' s',x+32,barRulerH-4)}
        }
        for (let b = 1; b < 4; b++) {
          const bx = ((bar * barSec + b * beatSec) - startSec) * ui.pxPerSec;
          ctx.strokeStyle = 'rgba(255,255,255,0.026)';
          ctx.beginPath(); ctx.moveTo(bx, rulerH); ctx.lineTo(bx, h); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.beginPath(); ctx.moveTo(bx, barRulerH * 0.72); ctx.lineTo(bx, barRulerH); ctx.stroke();
        }
      }
    }

    function roundRectPath(c2d, x, y, width, height, r) {
      const rr = Math.min(r, width / 2, height / 2);
      c2d.beginPath();
      c2d.moveTo(x + rr, y);
      c2d.arcTo(x + width, y, x + width, y + height, rr);
      c2d.arcTo(x + width, y + height, x, y + height, rr);
      c2d.arcTo(x, y + height, x, y, rr);
      c2d.arcTo(x, y, x + width, y, rr);
      c2d.closePath();
    }

    // Clip all Track Lanes cleanly below the Bar Ruler & Arrangement Markers so scrolling never overlaps Ruler!
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, rulerH, w, Math.max(1, h - rulerH));
    ctx.clip();

    for (let idx = 0; idx < engine.tracks.length; idx++) {
      const t = engine.tracks[idx];
      const y = rulerH + idx * ui.trackHeight - scrollY;
      const th = ui.trackHeight;
      if (y + th < rulerH || y > h) continue;

      if (t.id === engine.selectedTrackId) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
        ctx.fillRect(0, y, w, th);
      }
      // Exact 1px lane separator matching left .trk-row border-bottom (#111214)
      ctx.fillStyle = '#111214';
      ctx.fillRect(0, y + th - 1, w, 1);

      for (const c of t.clips) {
        const cx = (c.start - startSec) * ui.pxPerSec;
        const cw = c.duration * ui.pxPerSec;
        if (cx + cw < 0 || cx > w) continue;

        const ry = y + 2;
        const rh = th - 5;
        const hdrH = Math.round(16 * uiScale);

        // Native Solid Richly-Tinted Audio Region Block (Zero Hollow Dark Neon Boxes!)
        ctx.save();
        roundRectPath(ctx, cx, ry, cw, rh, window.KRONIX_DESKTOP?5:3);
        ctx.fillStyle = '#10151c';
        ctx.fill();
        ctx.clip();


        const sel = t.id === engine.selectedTrackId;
        ctx.fillStyle = t.color;
        ctx.globalAlpha = t.mute ? .045 : sel ? .19 : .105;
        ctx.fillRect(cx, ry, cw, rh);
        ctx.globalAlpha = 1;
        const shade = ctx.createLinearGradient(0,ry,0,ry+rh);
        shade.addColorStop(0,'#ffffff12'); shade.addColorStop(.24,'#00000026'); shade.addColorStop(.65,'#00000000'); shade.addColorStop(1,'#00000034');
        ctx.fillStyle=shade;ctx.fillRect(cx,ry,cw,rh);
        const step=barSec*ui.pxPerSec;
        if(step>8) for(let gx=-(startSec*ui.pxPerSec)%step;gx<w;gx+=step){
          ctx.fillStyle='#ffffff18';ctx.fillRect(gx,ry+hdrH,1,rh-hdrH);
          if(step>80)for(let k=1;k<4;k++){ctx.fillStyle='#ffffff09';ctx.fillRect(gx+k*step/4,ry+hdrH,.75,rh-hdrH)}
        }
        ctx.fillStyle=t.color;ctx.globalAlpha=sel ? .94 : (window.KRONIX_DESKTOP ? .19 : .28);
        ctx.fillRect(cx,ry,cw,hdrH);ctx.globalAlpha=1;
        ctx.fillStyle='#ffffff28';ctx.fillRect(cx,ry,cw,1);
        ctx.fillStyle='#00000080';ctx.fillRect(cx,ry+hdrH-1,cw,1);
        ctx.fillStyle=t.color;ctx.fillRect(cx,ry,2,rh);
        // Crisp White Title inside Colored Region Header
        ctx.fillStyle = '#ffffff';
        ctx.font = `600 ${(11 * uiScale).toFixed(1)}px -apple-system, BlinkMacSystemFont, sans-serif`;
        const pTag = Math.abs(c.pitchSemitones || 0) > 0.05 ? ` ${(c.pitchSemitones > 0 ? '+' : '') + Number(c.pitchSemitones).toFixed(1)}st` : '';
        const sTag = Math.abs((c.timeStretch || 1) - 1) > 0.01 ? ` ${Number(c.timeStretch).toFixed(2)}×` : '';
        const tags = (c.invertPhase ? ' Ø' : '') + (c.reversed ? ' ⇄' : '') + (c.gainDb ? ` ${(c.gainDb > 0 ? '+' : '') + c.gainDb}dB` : '') + pTag + sTag;

        const left=Math.max(0,cx)+10, right=Math.min(w,cx+cw)-10;
        const ink=sel?'#11151b':(window.KRONIX_DESKTOP?t.color:'#e2edf4');
        ctx.fillStyle=ink;
        const title=t.name+tags;
        const meta=(t.buffers.length>1?'ST':'MONO')+'   '+c.duration.toFixed(2)+' s';
        if(right-left>ctx.measureText(title).width+130){
          ctx.save();ctx.textAlign='right';ctx.font='600 10px monospace';
          ctx.fillText(meta,right,ry+hdrH*.72);ctx.restore();
        }
        if(window.KRONIX_DESKTOP && right-left>15)ctx.fillText(title,left,ry+hdrH*.72);
        else if(right-left>15){
          ctx.save();ctx.beginPath();ctx.rect(left,ry,right-left,hdrH);ctx.clip();
          ctx.fillText(title,left,ry+hdrH*.72);ctx.restore();
        }
        ctx.save(); if(t.mute)ctx.globalAlpha=.35;

        // High-Res Adaptive Waveform
        drawClipWaveform(ctx, t, c, cx + 1, ry + hdrH + 1, Math.max(2, cw - 2), rh - hdrH - 3, startSec, ui.pxPerSec, false);

        ctx.restore();
        // Subtle Clean Fade-In & Fade-Out Shading
        const fiPx = Math.min(cw * 0.45, Math.max(4, (c.fadeIn || 0.005) * ui.pxPerSec));
        const foPx = Math.min(cw * 0.45, Math.max(4, (c.fadeOut || 0.04) * ui.pxPerSec));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.moveTo(cx, ry + hdrH); ctx.lineTo(cx + fiPx, ry + hdrH);
        ctx.quadraticCurveTo(cx + fiPx * 0.35, ry + hdrH, cx, ry + rh);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx + cw, ry + hdrH); ctx.lineTo(cx + cw - foPx, ry + hdrH);
        ctx.quadraticCurveTo(cx + cw - foPx * 0.35, ry + hdrH, cx + cw, ry + rh);
        ctx.fill();


        if(cw>=18 && me.autoLane==='off'){
          for(const [edge,dx] of [[cx,fiPx],[cx+cw,-foPx]]){
            const top=ry+hdrH, x=edge+dx;
            ctx.strokeStyle='#f4f7ffbb';ctx.lineWidth=1.15;ctx.beginPath();
            ctx.moveTo(x,top);ctx.quadraticCurveTo(edge+dx*.35,top,edge,ry+rh);ctx.stroke();
            ctx.fillStyle='#0c1117';ctx.fillRect(x-4,top-4,8,8);
            ctx.fillStyle=sel?'#fff6dc':'#c4ccd9';ctx.fillRect(x-3,top-3,6,6);
            ctx.fillStyle='#28313e';ctx.fillRect(x-1,top-1,2,2);
          }
        }
        // Multi-Point Gain Envelope Curve (subtle until Gain Pen active or nodes exist)
        const dbToGy = db=>gainY(db,y,th,hdrH);
        const pts = Array.isArray(c.gainPoints) && c.gainPoints.length ? c.gainPoints : [];
        if (pts.length > 0 || me.tool === 'gain') {
          ctx.strokeStyle = 'rgba(235, 193, 98, 0.85)';
          ctx.lineWidth = me.tool === 'gain' ? 1.6 : 1.1;
          ctx.beginPath();
          if (pts.length === 0) {
            const gy = dbToGy(c.gainDb || 0);
            ctx.moveTo(cx + 2, gy); ctx.lineTo(cx + cw - 2, gy);
          } else {
            ctx.moveTo(cx + 2, dbToGy((c.gainDb || 0) + pts[0].db));
            for (const p of pts) ctx.lineTo(cx + p.t * ui.pxPerSec, dbToGy((c.gainDb || 0) + p.db));
            ctx.lineTo(cx + cw - 2, dbToGy((c.gainDb || 0) + pts[pts.length - 1].db));
          }
          ctx.save();ctx.strokeStyle='#000c';ctx.lineWidth+=2;ctx.stroke();ctx.restore();ctx.stroke();
          let prevLabel=-100;
          for (const p of pts) {
            const nx = cx + p.t * ui.pxPerSec;
            const ny = dbToGy((c.gainDb || 0) + p.db);
            ctx.fillStyle = '#f0c766';
            ctx.beginPath(); ctx.arc(nx, ny, 3.8, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#111316'; ctx.lineWidth = 1.1; ctx.stroke();
            if(nx>prevLabel+62&&nx>=0&&nx+60<Math.min(cx+cw,w)&&th>65){
              const ty=ny<ry+hdrH+19?ny+17:ny-8;
              ctx.font='bold 10px monospace';ctx.fillStyle='#100f0ee8';ctx.fillRect(nx+5,ty-10,54,14);
              ctx.fillStyle='#ffda86';ctx.fillText(((c.gainDb||0)+p.db).toFixed(1)+' dB',nx+8,ty);
              prevLabel=nx;
            }
          }
        }
        ctx.restore();

        // Crisp Hairline Region Frame (white highlight when selected, subtle dark seam otherwise)
        roundRectPath(ctx, cx + 0.5, ry + 0.5, cw - 1, rh - 1, 5);
        ctx.strokeStyle = t.id === engine.selectedTrackId ? 'rgba(255, 255, 255, 0.42)' : 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Automatic Equal-Power Overlap Crossfade (X) Overlays
      const xfs = engine.getTrackCrossfades(t);
      for (const xf of xfs) {
        const x0 = (xf.start - startSec) * ui.pxPerSec;
        const x1 = (xf.end - startSec) * ui.pxPerSec;
        if (x1 < 0 || x0 > w) continue;
        ctx.save();
        const top=y+2+Math.round(16*uiScale),bottom=y+th-4,span=x1-x0;
        ctx.fillStyle='#06141cd9';ctx.fillRect(x0,top,span,bottom-top);
        for(const incoming of [true,false]){
          ctx.beginPath();
          for(let i=0;i<=64;i++){
            const u=i/64, level=incoming?Math.sin(u*Math.PI/2):Math.cos(u*Math.PI/2);
            ctx.lineTo(x0+span*u,bottom-(bottom-top-3)*level);
          }
          ctx.strokeStyle=incoming?'#64f6df':'#ffd48a';ctx.lineWidth=1.6;ctx.stroke();
        }
        const label='XF '+Math.round(xf.dur*1000)+' ms';
        ctx.fillStyle='#dafffc';ctx.font='bold 10px monospace';ctx.textAlign='center';
        if(span>ctx.measureText(label).width+6)ctx.fillText(label,(x0+x1)/2,bottom-6);
        ctx.restore();
      }

      // PHASE 05: Track Automation Lane Overlay (Volume / Pan / AUX Reverb / AUX Delay)
      if (me.autoLane !== 'off' && AUTO_META[me.autoLane]) {
        const lane = me.autoLane;
        const meta = AUTO_META[lane];
        const pts = (t.automation && Array.isArray(t.automation[lane])) ? t.automation[lane] : [];
        const isSel = t.id === engine.selectedTrackId;
        ctx.save();
        ctx.fillStyle = isSel ? 'rgba(9, 13, 20, 0.63)' : 'rgba(9, 13, 20, 0.52)';
        ctx.fillRect(0, y + 17, w, th - 19);
        // Reference baseline (0 dB / Center / 0%)
        const refVal = lane === 'volume' ? 0 : (lane === 'pan' ? 0 : 0.25);
        const refY = autoValToY(lane, refVal, y, th);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, refY); ctx.lineTo(w, refY); ctx.stroke();
        ctx.setLineDash([]);

        const baseVal = engine.evalTrackAutomation(t, lane, 0);
        const endVal = engine.evalTrackAutomation(t, lane, Math.max(0.1, engine.duration));
        ctx.strokeStyle = meta.color;
        ctx.globalAlpha = isSel ? 0.96 : 0.52;
        ctx.lineWidth = isSel ? 2.0 : 1.3;
        ctx.beginPath();
        if (pts.length === 0) {
          const ly = autoValToY(lane, baseVal, y, th);
          ctx.moveTo(0, ly); ctx.lineTo(w, ly);
        } else {
          ctx.moveTo(0, autoValToY(lane, baseVal, y, th));
          for (const p of pts) {
            ctx.lineTo((p.time - startSec) * ui.pxPerSec, autoValToY(lane, p.value, y, th));
          }
          ctx.lineTo(w, autoValToY(lane, endVal, y, th));
        }
        ctx.save();ctx.strokeStyle='#05080e';ctx.lineWidth+=2.5;ctx.stroke();ctx.restore();ctx.stroke();
        let labelEnd=-1;
        // Breakpoint handles
        for (const p of pts) {
          const nx = (p.time - startSec) * ui.pxPerSec;
          if (nx < -12 || nx > w + 12) continue;
          const ny = autoValToY(lane, p.value, y, th);
          ctx.fillStyle = meta.color;
          ctx.beginPath(); ctx.arc(nx, ny, isSel ? 4.4 : 3.2, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#0c0f14'; ctx.lineWidth = 1.2; ctx.stroke();
          if (isSel) {
            ctx.fillStyle = '#f8fafc';
            ctx.font = '600 9px ui-monospace, monospace';
            const text=meta.fmt(p.value), tw=ctx.measureText(text).width;
            if(nx+6>labelEnd && nx+tw+12<w){
              const ty=Math.max(y+30,ny-5);
              ctx.fillStyle='#080b10ed';ctx.fillRect(nx+6,ty-10,tw+8,13);
              ctx.fillStyle=meta.color;ctx.fillText(text,nx+10,ty);labelEnd=nx+tw+16;
            }
          }
        }
        if (isSel) {
          ctx.fillStyle = meta.color;
          ctx.font = '700 9px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillText(`AUTO · ${meta.label} (${pts.length})`, 8, y + th - 6);
        }
        ctx.restore();
      }
    }

    // End Track Lanes Clip Mask & Offscreen Static Layer
    ctx.restore();
    ctx.restore();
  }

  function drawTimelineFrame() {
    const canvas = $('timelineCanvas');
    const wrap = $('timelineWrap');
    if (!canvas || !wrap || ui.mode === 'simple') return;
    const dpr = waveDensity(canvas);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (w < 10 || h < 10) return;

    const cssRulerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ruler-h')) || 40;
    const uiScale = cssRulerH / 40;
    const barRulerH = Math.round(cssRulerH * 0.60);
    const markerH = cssRulerH - barRulerH;
    const rulerH = cssRulerH;
    const startSec = ui.scrollSec;
    const endSec = startSec + w / ui.pxPerSec;
    const scrollY = $('trackHeaderList') ? $('trackHeaderList').scrollTop : 0;
    const cur = engine.getCurrentTime();

    // Compact structural fingerprint to detect any visual change without redrawing needlessly
    let trkSig = `${ui.waveMipmaps ? ui.waveMipmaps.size : 0}|`;
    for (let i = 0; i < engine.tracks.length; i++) {
      const tr = engine.tracks[i];
      const ap = (me.autoLane !== 'off' && tr.automation && Array.isArray(tr.automation[me.autoLane])) ? tr.automation[me.autoLane] : null;
      const autoSig = ap ? ap.map((p) => `${p.time}:${p.value}`).join(',') : '';
      trkSig += `${tr.id}:${tr.name}:${tr.mute ? 1 : 0}:${tr.color}:${tr.clips.length}:A[${autoSig}]`;
      for (let j = 0; j < tr.clips.length; j++) {
        const cl = tr.clips[j];
        trkSig += `[${cl.start},${cl.duration},${cl.offset},${cl.gainDb || 0},${cl.fadeIn || 0},${cl.fadeOut || 0},${cl.invertPhase ? 1 : 0},${cl.reversed ? 1 : 0},${cl.pitchSemitones || 0},${cl.timeStretch || 1},${JSON.stringify(cl.gainPoints||[])}]`;
      }
      trkSig += ';';
    }
    const staticKey = `${w}|${h}|${dpr}|${startSec}|${scrollY}|${ui.pxPerSec.toFixed(2)}|${ui.trackHeight}|${engine.selectedTrackId}|${me.waveAmp}|${me.waveView}|${me.autoLane}|${engine.loop ? 1 : 0}|${engine.bpm}|${engine.duration.toFixed(2)}|${me.tool === 'gain' ? 1 : 0}|${trkSig}`;
    const rangeKey = me.selRange ? `${me.selRange.start.toFixed(3)}:${me.selRange.end.toFixed(3)}` : '';
    const hoverKey = me.tool === 'razor' ? Math.round(me.hoverX) : -1;
    const scope=ui.bottomOpen&&ui.activeBTab==='microedit'?$('microWaveCanvas'):null;
    const detail=scope?[scope.clientWidth,scope.clientHeight,me.microScrollSec,me.microPxPerSec].join(':'):'';
    const frameKey = `${ui.lang}|${detail}|${staticKey}|${Math.round(cur*engine.sampleRate)}|${rangeKey}|${hoverKey}|${engine.playing ? 1 : 0}`;

    // ZERO CPU WHEN IDLE: skip all canvas work if nothing changed!
    if (frameKey === lastFrameKey && !me.drag) return;
    lastFrameKey = frameKey;

    if (staticKey !== lastStaticKey) {
      buildStaticWaveLayer(w, h, dpr, startSec, endSec, rulerH, barRulerH, markerH, uiScale, scrollY);
      lastStaticKey = staticKey;
      drawMinimap(w);
    }

    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw; canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    // 0.08ms GPU Blit of cached static waveforms + grid + ruler!
    ctx.save();ctx.resetTransform();ctx.drawImage(waveLayer,0,0);ctx.restore();

    // Range Marquee Highlight
    if (me.selRange && me.selRange.end > me.selRange.start) {
      const rx0 = (me.selRange.start - startSec) * ui.pxPerSec;
      const rx1 = (me.selRange.end - startSec) * ui.pxPerSec;
      ctx.fillStyle = 'rgba(56, 217, 200, 0.16)';
      ctx.fillRect(rx0, rulerH, rx1 - rx0, h - rulerH);
      ctx.strokeStyle = '#38d9c8';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(rx0, rulerH, rx1 - rx0, h - rulerH);
    }

    // Razor Hover Hairline
    if (me.tool === 'razor' && me.hoverX >= 0) {
      ctx.strokeStyle = '#f06578';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(me.hoverX, rulerH); ctx.lineTo(me.hoverX, h); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Crisp White Studio Playhead with Inverted Pentagon Cap
    const px = (cur - startSec) * ui.pxPerSec;
    if (px >= 0 && px <= w) {
      ctx.strokeStyle = '#f8fafc';
      ctx.fillStyle='#07090c88';ctx.fillRect(px-1.6,8,3.2,h);
      ctx.lineWidth = 1.15;
      ctx.beginPath(); ctx.moveTo(px, 8); ctx.lineTo(px, h); ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(px - 5, 8); ctx.lineTo(px + 5, 8);
      ctx.lineTo(px + 5, 14); ctx.lineTo(px, 20); ctx.lineTo(px - 5, 14);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    if (engine.playing && ui.frameCount % 6 === 0) drawMinimap(w);
    if (ui.bottomOpen && ui.activeBTab === 'microedit') {
      drawMicroScope();
      updateMicroInspector();
    }

    // Live Playback Real-Time Momentary LUFS & Phase Correlation update (throttled to ~10Hz)
    if (engine.playing && ui.frameCount % 6 === 0) {
      if ($('rtLufs')) $('rtLufs').textContent = engine.liveMomentaryLufs.toFixed(1) + ' M';
      if ($('rtLowPhase')) $('rtLowPhase').textContent = (engine.livePhaseCorr >= 0 ? '+' : '') + engine.livePhaseCorr.toFixed(2);
    }
  }

  // =========================================================================
  // 2. OVERVIEW MINIMAP BAR
  // =========================================================================
  function drawMinimap(timelineW) {
    const canvas = $('minimapCanvas');
    const bar = $('minimapBar');
    if (!canvas || !bar) return;
    const dpr = waveDensity(canvas);
    const w = bar.clientWidth, h = bar.clientHeight;
    if (w < 20 || h < 6) return;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);

    const dur = Math.max(1, engine.duration);
    const sel = engine.getTrack(engine.selectedTrackId);
    const peaks = sel ? ui.wavePeaks.get(sel.id) : null;
    if (peaks) {
      const col = 1 / dpr;
      const pPath = new Path2D();
      const maxP = Math.max(0.05, ui.waveMipmaps.get(sel.id)?.maxAbs || 1);
      for (let x = 0; x < w; x += col) {
        const idx = Math.min(peaks.length - 1, Math.floor((x / w) * peaks.length));
        const bh = Math.max(col, Math.min(1, peaks[idx] / maxP) * (h - 2));
        pPath.rect(x, (h - bh) * 0.5, col, bh);
      }
      ctx.fillStyle = 'rgba(125, 211, 252, 0.52)';
      ctx.fill(pPath);
    }
    // Gold viewport window bracket
    const visDur = Math.min(dur, (timelineW || w) / ui.pxPerSec);
    const vx0 = (ui.scrollSec / dur) * w;
    const vw = Math.max(14, (visDur / dur) * w);
    ctx.fillStyle = 'rgba(232,184,86,0.16)';
    ctx.fillRect(vx0, 0, vw, h);
    ctx.strokeStyle = '#e8b856';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(vx0 + 0.5, 0.5, vw - 1, h - 1);

    // Playhead dot
    const px = (engine.getCurrentTime() / dur) * w;
    ctx.fillStyle = '#f06578';
    ctx.fillRect(px, 0, 1.5, h);
    ctx.restore();
  }

  (function bindMinimapDrag() {
    const bar = $('minimapBar');
    if (!bar) return;
    let dragging = false;
    function scrub(clientX) {
      const rect = bar.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const wrap = $('timelineWrap');
      const visDur = (wrap ? wrap.clientWidth : 800) / ui.pxPerSec;
      ui.scrollSec = Math.max(0, Math.min(Math.max(0, engine.duration - visDur * 0.5), frac * engine.duration - visDur * 0.5));
    }
    bar.addEventListener('pointerdown', (e) => { dragging = true; scrub(e.clientX); });
    window.addEventListener('pointermove', (e) => { if (dragging) scrub(e.clientX); });
    window.addEventListener('pointerup', () => { dragging = false; });
  })();

  // =========================================================================
  // 3. MAGNIFIED STEREO L/R PRECISION WAVEFORM EDITOR (#btab-microedit)
  // =========================================================================
  function drawMicroScope() {
    if (!ui.bottomOpen || ui.activeBTab !== 'microedit') return;
    const canvas = $('microWaveCanvas');
    if (!canvas) return;
    const dpr = waveDensity(canvas);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 20 || h < 20) return;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#09131a';
    ctx.fillRect(0, 0, w, h);

    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) { ctx.restore(); return; }

    // L / R Channel Divider & Labels
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();



    // Millisecond Grid
    const startSec = me.microScrollSec;
    const endSec = startSec + w / me.microPxPerSec;

    const samples=me.microPxPerSec>=5*engine.sampleRate;
    const step=samples?Math.ceil(84*engine.sampleRate/me.microPxPerSec)/engine.sampleRate:
      [.0001,.0002,.0005,.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,4].find(delta=>delta*me.microPxPerSec>=78)||4;
    ctx.fillStyle='#acb9cb';ctx.font='10px monospace';
    for (let s = Math.floor(startSec / step) * step; s <= endSec + step; s += step) {
      const x = (s - startSec) * me.microPxPerSec;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      const label=samples?'#'+Math.round(s*engine.sampleRate):(s*1000).toFixed(step<.001?1:0)+'ms';
      if(x>=0 && x+ctx.measureText(label).width+4<w)ctx.fillText(label,x+3,h-4);
    }

    for (const c of t.clips) {
      const cx = (c.start - startSec) * me.microPxPerSec;
      const cw = c.duration * me.microPxPerSec;
      if (cx + cw < 0 || cx > w) continue;
      drawClipWaveform(ctx, t, c, cx, 4, cw, h - 18, startSec, me.microPxPerSec, true);
    }

    for(const [name,y] of [['L',6],['R',h/2+2]]){
      ctx.fillStyle='#030b12dc';ctx.fillRect(4,y,18,16);ctx.fillStyle=name==='L'?'#f0f6ff':'#92ddff';
      ctx.font='bold 11px monospace';ctx.fillText(name,10,y+12);
    }
    // Selected Range Overlay
    if (me.selRange && me.selRange.end > me.selRange.start) {
      const rx0 = (me.selRange.start - startSec) * me.microPxPerSec;
      const rx1 = (me.selRange.end - startSec) * me.microPxPerSec;
      ctx.fillStyle = 'rgba(56,217,200,0.18)';
      ctx.fillRect(rx0, 0, rx1 - rx0, h);
      ctx.strokeStyle = '#38d9c8'; ctx.strokeRect(rx0, 0, rx1 - rx0, h);
    }

    // Playhead
    const px = (engine.getCurrentTime() - startSec) * me.microPxPerSec;
    if (px >= 0 && px <= w) {
      ctx.strokeStyle = '#f06578'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
    }
    ctx.restore();
  }

  // =========================================================================
  // 4. DIRECT MANIPULATION ON TIMELINE (MOVE, TRIM, FADE, CROSSFADE, GAIN PEN, RANGE, RAZOR)
  // =========================================================================
  function gainY(db,y,h,header){
    return y+h-6-(Math.max(-24,Math.min(24,db))+24)/48*(h-header-10);
  }
  function gainNorm(y,trackY){
    const header=Math.round(16*(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ruler-h'))||40)/40);
    return Math.max(0,Math.min(1,(trackY+ui.trackHeight-6-y)/Math.max(1,ui.trackHeight-header-10)));
  }
  function hitTestTimeline(x, y) {
    const rulerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ruler-h')) || 40;
    const scrollY = $('trackHeaderList') ? $('trackHeaderList').scrollTop : 0;
    const sec = ui.scrollSec + x / ui.pxPerSec;
    if (y <= rulerH) return { kind: 'ruler', sec };
    const idx = Math.floor((y - rulerH + scrollY) / ui.trackHeight);
    const track = engine.tracks[idx];
    if (!track) return { kind: 'empty', sec };
    const trackY = rulerH + idx * ui.trackHeight - scrollY;
    if (me.autoLane !== 'off' && AUTO_META[me.autoLane]) {
      const pts = (track.automation && Array.isArray(track.automation[me.autoLane])) ? track.automation[me.autoLane] : [];
      for (let pi = 0; pi < pts.length; pi++) {
        const nx = (pts[pi].time - ui.scrollSec) * ui.pxPerSec;
        const ny = autoValToY(me.autoLane, pts[pi].value, trackY, ui.trackHeight);
        if (Math.hypot(x - nx, y - ny) < 11) {
          return { kind: 'auto_node', track, lane: me.autoLane, ptIdx: pi, trackY, sec };
        }
      }
      if (y >= trackY + 16) return { kind: 'auto_lane', track, lane: me.autoLane, trackY, sec };
    }
    for (let ci = track.clips.length - 1; ci >= 0; ci--) {
      const c = track.clips[ci];
      const cx = (c.start - ui.scrollSec) * ui.pxPerSec;
      const cw = c.duration * ui.pxPerSec;
      if (x >= cx - 7 && x <= cx + cw + 7) {
        // Check existing gain envelope node
        const pts = Array.isArray(c.gainPoints) ? c.gainPoints : [];
        const dbToGy = db=>gainY(db,trackY,ui.trackHeight,Math.round(16*rulerH/40));
        for (let pi = 0; pi < pts.length; pi++) {
          const nx = cx + pts[pi].t * ui.pxPerSec;
          const ny = dbToGy((c.gainDb || 0) + pts[pi].db);
          if (Math.hypot(x - nx, y - ny) < 10) return { kind: 'gain_node', track, clip: c, ptIdx: pi, trackY, sec };
        }
        // Check corner fade handles
        const fiPx = Math.min(cw * 0.45, Math.max(4, (c.fadeIn || 0.005) * ui.pxPerSec));
        const foPx = Math.min(cw * 0.45, Math.max(4, (c.fadeOut || 0.04) * ui.pxPerSec));
        if (Math.abs(x - (cx + fiPx)) < 9 && Math.abs(y-trackY-2-Math.round(16*rulerH/40)) <= 8) return { kind: 'fade_in', track, clip: c, sec };
        if (Math.abs(x - (cx + cw - foPx)) < 9 && Math.abs(y-trackY-2-Math.round(16*rulerH/40)) <= 8) return { kind: 'fade_out', track, clip: c, sec };
        // Check left/right edge trim
        if (Math.abs(x - cx) <= 7) return { kind: 'trim_l', track, clip: c, sec };
        if (Math.abs(x - (cx + cw)) <= 7) return { kind: 'trim_r', track, clip: c, sec };
        return { kind: 'clip', track, clip: c, trackY, sec };
      }
    }
    return { kind: 'track_empty', track, sec };
  }

  (function bindMicroTimelineEvents() {
    const canvas = $('timelineCanvas');
    const wrap = $('timelineWrap');
    if (!canvas || !wrap) return;

    canvas.style.touchAction = 'pan-y';
    const moveTool = document.querySelector('#tlToolSeg [data-tool="select"]');
    if (moveTool) moveTool.title += ' · ⌘/Ctrl+드래그: 스냅 없이 이동';
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary || me.drag || e.altKey) return;
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left)*canvas.clientWidth/rect.width, y = (e.clientY - rect.top)*canvas.clientHeight/rect.height;
      const hit = hitTestTimeline(x, y);

      if (hit.track) {
        engine.selectedTrackId = hit.track.id;
        QA.renderTrackHeaders();
        QA.renderMixer();
        QA.renderInserts();
        if (window.MS_PRO_UI) window.MS_PRO_UI.onTrackSelected();
      }

      if (hit.kind === 'ruler') {
        engine.seek(snapSec(hit.sec));
        return;
      }

      // TRACK AUTOMATION LANE EDITING (Click add / Drag breakpoint / DblClick delete)
      if (hit.kind === 'auto_node' || hit.kind === 'auto_lane') {
        const lane = hit.lane;
        const t = hit.track;
        let ptIdx = hit.ptIdx;
        if (ptIdx === undefined) {
          const val = yToAutoVal(lane, y, hit.trackY, ui.trackHeight);
          const tSec = snapSec(hit.sec);
          const pts = engine.setTrackAutomationPoint(t.id, lane, tSec, val, true);
          ptIdx = pts ? pts.findIndex((p) => Math.abs(p.time - tSec) < 0.03) : -1;
        }
        if (ptIdx >= 0 && t.automation && t.automation[lane] && t.automation[lane][ptIdx]) {
          me.drag = { type: 'auto_node', track: t, lane, pt: t.automation[lane][ptIdx], trackY: hit.trackY };
          updateHud();
        }
        return;
      }

      // RAZOR TOOL (C): Instant Zero-Crossing 5ms Split
      if (me.tool === 'razor' && hit.track) {
        const splitPos = me.zeroCross ? hit.sec : snapSec(hit.sec);
        if (engine.splitAtTime(hit.track.id, splitPos, me.zeroCross)) {
          QA.showToast(`✂ 정밀 분할 완료 (${(splitPos * 1000).toFixed(1)}ms · 5ms 페이드${me.zeroCross ? ' · ZC' : ''})`);
        }
        return;
      }

      // RANGE TOOL (R) or Shift+Drag
      if (me.tool === 'range' || e.shiftKey) {
        const s0 = snapSec(hit.sec);
        me.selRange = { trackId: hit.track?.id || engine.selectedTrackId, start: s0, end: s0 };
        me.drag = { type: 'range', anchorSec: s0 };
        updateHud();
        return;
      }

      // GAIN PEN TOOL (P) or dragging existing Gain Envelope Node
      if (hit.kind === 'gain_node' || (me.tool === 'gain' && hit.clip)) {
        const c = hit.clip;
        if (!Array.isArray(c.gainPoints)) c.gainPoints = [];
        let ptIdx = hit.ptIdx;
        if (ptIdx === undefined) {
          const localT = Math.max(0.01, Math.min(c.duration - 0.01, hit.sec - c.start));
          const norm = gainNorm(y,hit.trackY);
          const db = Number(((norm * 48 - 24) - (c.gainDb || 0)).toFixed(1));
          c.gainPoints.push({ t: Number(localT.toFixed(3)), db });
          c.gainPoints.sort((a, b) => a.t - b.t);
          ptIdx = c.gainPoints.findIndex((p) => Math.abs(p.t - localT) < 0.002);
        }
        me.drag = { type: 'gain_node', clip: c, pt: c.gainPoints[ptIdx], trackY: hit.trackY };
        return;
      }

      // SELECT/MOVE TOOL (V): Fade Handles, Edge Trim, Clip Drag Move (w/ Auto Crossfade!)
      if (hit.kind === 'fade_in') {
        me.drag = { type: 'fade_in', clip: hit.clip };
      } else if (hit.kind === 'fade_out') {
        me.drag = { type: 'fade_out', clip: hit.clip };
      } else if (hit.kind === 'trim_l') {
        me.drag = { type: 'trim_l', clip: hit.clip, origStart: hit.clip.start, origOff: hit.clip.offset, origDur: hit.clip.duration };
      } else if (hit.kind === 'trim_r') {
        me.drag = { type: 'trim_r', clip: hit.clip, origDur: hit.clip.duration };
      } else if (hit.kind === 'clip') {
        engine.seek(snapSec(hit.sec));
        me.drag = { type: 'move_clip', track: hit.track, clip: hit.clip, startX: e.clientX, origStart: hit.clip.start,
          pointer: e.pointerId, origDuration: engine.duration, moved: false };
        canvas.setPointerCapture(e.pointerId);
      } else {
        engine.seek(snapSec(hit.sec));
      }
    });

    canvas.addEventListener('dblclick', (e) => {
      const rect = canvas.getBoundingClientRect();
      const hit = hitTestTimeline((e.clientX - rect.left)*canvas.clientWidth/rect.width, (e.clientY - rect.top)*canvas.clientHeight/rect.height);
      if (hit.kind === 'auto_node') {
        engine.removeTrackAutomationPoint(hit.track.id, hit.lane, hit.ptIdx);
        updateHud();
        QA.refreshAllDiagnostics();
        QA.showToast('트랙 오토메이션 포인트를 삭제했어요.');
        return;
      }
      if (hit.kind === 'gain_node') {
        hit.clip.gainPoints.splice(hit.ptIdx, 1);
        engine.pushHistory('Delete Gain Point');
        QA.refreshAllDiagnostics();
        QA.showToast('게인 오토메이션 포인트를 삭제했어요.');
      }
    });

    window.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left)*canvas.clientWidth/rect.width, y = (e.clientY - rect.top)*canvas.clientHeight/rect.height;
      if (x >= 0 && x <= canvas.clientWidth && y >= 0 && y <= canvas.clientHeight) {
        me.hoverX = x; me.hoverY = y;
        me.hoverSec = Math.max(0, ui.scrollSec + x / ui.pxPerSec);
        if(!me.drag && me.tool==='gain')canvas.style.cursor=hitTestTimeline(x,y).kind==='gain_node'?'ns-resize':'crosshair';
        if (!me.drag && me.tool === 'select') {
          const hit = hitTestTimeline(x, y);
          canvas.style.cursor = (hit.kind === 'trim_l' || hit.kind === 'trim_r') ? 'ew-resize'
            : (hit.kind === 'fade_in' || hit.kind === 'fade_out') ? 'col-resize'
            : (hit.kind === 'gain_node' ? 'ns-resize' : (hit.kind === 'clip' ? 'grab' : 'default'));
        }
        updateHud();
      }
      if (!me.drag) return;
      const curSec = Math.max(0, ui.scrollSec + ((e.clientX - rect.left)*canvas.clientWidth/rect.width) / ui.pxPerSec);
      const d = me.drag;
      if (d.type === 'range') {
        const s = snapSec(curSec);
        me.selRange.start = Math.min(d.anchorSec, s);
        me.selRange.end = Math.max(d.anchorSec, s);
        updateHud();
      } else if (d.type === 'move_clip') {
        if (e.pointerId !== d.pointer) return;
        const deltaSec = (e.clientX - d.startX)*canvas.clientWidth/rect.width / ui.pxPerSec;
        if (Math.abs(e.clientX - d.startX) > (e.metaKey || e.ctrlKey ? 0 : 3)) d.moved = true;
        if (d.moved) {
          const raw = d.origStart + deltaSec;
          d.clip.start = Math.max(0, e.metaKey || e.ctrlKey ? raw : snapSec(raw));
          engine.duration = Math.max(d.origDuration, d.clip.start + d.clip.duration);
          canvas.style.cursor = 'grabbing';
        }
      } else if (d.type === 'trim_l') {
        const newStart = Math.max(0, Math.min(d.origStart + d.origDur - 0.05, snapSec(curSec)));
        const delta = newStart - d.origStart;
        if (d.origOff + delta >= 0) {
          d.clip.start = newStart;
          d.clip.offset = d.origOff + delta;
          d.clip.duration = d.origDur - delta;
        }
      } else if (d.type === 'trim_r') {
        const maxDur = (engine.getTrack(engine.selectedTrackId)?.buffers[0].length / engine.sampleRate) - d.clip.offset;
        d.clip.duration = Math.max(0.05, Math.min(maxDur, snapSec(curSec) - d.clip.start));
      } else if (d.type === 'fade_in') {
        d.clip.fadeIn = Math.max(0.002, Math.min(d.clip.duration * 0.45, curSec - d.clip.start));
      } else if (d.type === 'fade_out') {
        d.clip.fadeOut = Math.max(0.002, Math.min(d.clip.duration * 0.45, (d.clip.start + d.clip.duration) - curSec));
      } else if (d.type === 'auto_node' && d.pt) {
        const meta = AUTO_META[d.lane];
        const tSec = Math.max(0, Math.min(Math.max(0.1, engine.duration), e.shiftKey ? curSec : snapSec(curSec)));
        const rawV = yToAutoVal(d.lane, y, d.trackY, ui.trackHeight);
        d.pt.time = Number(tSec.toFixed(3));
        d.pt.value = Number(Math.max(meta.min, Math.min(meta.max, rawV)).toFixed(d.lane === 'volume' ? 2 : 3));
        d.track.automation[d.lane].sort((a, b) => a.time - b.time);
        updateHud();
      } else if (d.type === 'gain_node' && d.pt) {
        d.pt.t = Number(Math.max(0.01, Math.min(d.clip.duration - 0.01, curSec - d.clip.start)).toFixed(3));
        const norm = gainNorm(y,d.trackY);
        d.pt.db = Number(((norm * 48 - 24) - (d.clip.gainDb || 0)).toFixed(1));
        d.clip.gainPoints.sort((a, b) => a.t - b.t);
      }
    });

    function cancelMove(e) {
      const d = me.drag;
      if (d?.type !== 'move_clip' || d.pointer !== e.pointerId) return;
      d.clip.start = d.origStart;
      engine.duration = d.origDuration;
      me.drag = null;
      canvas.style.cursor = 'grab';
    }
    canvas.addEventListener('lostpointercapture', cancelMove);
    canvas.addEventListener('pointercancel', cancelMove);
    window.addEventListener('pointerup', (e) => {
      if (!me.drag) return;
      const d = me.drag;
      if (d.type === 'move_clip' && e.pointerId !== d.pointer) return;
      me.drag = null;
      if (d.type === 'move_clip') canvas.style.cursor = 'grab';
      if (d.type === 'move_clip' && d.moved && d.clip.start !== d.origStart) {
        const xfs = engine.getTrackCrossfades(d.track);
        engine.pushHistory('Move Clip');
        if (engine.playing) engine.restartPlayback();
        QA.refreshAllDiagnostics();
        if (xfs.length) QA.showToast(`자동 동일파워 크로스페이드 활성화 (${Math.round(xfs[0].dur * 1000)}ms)`);
      } else if (d.type === 'auto_node') {
        engine.pushHistory(`Auto ${d.lane} (${d.track.name})`);
        if (engine.playing) engine.restartPlayback();
        updateHud();
        QA.refreshAllDiagnostics();
      } else if (['trim_l', 'trim_r', 'fade_in', 'fade_out', 'gain_node'].includes(d.type)) {
        engine.pushHistory('Micro Edit: ' + d.type);
        if (engine.playing) engine.restartPlayback();
        QA.refreshAllDiagnostics();
      }
    });

    // High-Range Cursor-Anchored Wheel Zoom (20 -> 8,000 px/sec = 12,500%!)
    wrap.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const cursorX = (e.clientX - rect.left)*canvas.clientWidth/rect.width;
        const anchorSec = ui.scrollSec + cursorX / ui.pxPerSec;
        const factor = e.deltaY < 0 ? 1.28 : 0.78;
        ui.pxPerSec = Math.max(20, Math.min(8000, ui.pxPerSec * factor));
        ui.scrollSec = Math.max(0, anchorSec - cursorX / ui.pxPerSec);
        $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
      } else if (e.altKey) {
        e.preventDefault();
        ui.trackHeight = Math.max(54, Math.min(130, ui.trackHeight + (e.deltaY < 0 ? 8 : -8)));
        QA.renderTrackHeaders();
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const delta = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        ui.scrollSec = Math.max(0, Math.min(Math.max(0, engine.duration - 0.1), ui.scrollSec + delta / ui.pxPerSec));
      } else {
        // Plain vertical wheel scrolls track headers + timeline lanes in 1:1 pixel lock!
        const list = $('trackHeaderList');
        if (list) list.scrollTop += e.deltaY;
      }
    }, { passive: false });
  })();

  // =========================================================================
  // 5. BUTTON BINDINGS & SHORTCUTS (V / R / C / P + Micro Scope Controls)
  // =========================================================================
  document.querySelectorAll('#tlToolSeg button').forEach((b) => {
    b.onclick = () => setTool(b.dataset.tool);
  });
  if ($('btnZeroCross')) {
    $('btnZeroCross').onclick = () => {
      me.zeroCross = !me.zeroCross;
      $('btnZeroCross').classList.toggle('on', me.zeroCross);
      updateHud();
      QA.showToast(me.zeroCross ? 'ZC 제로크로싱 스냅 ON (무클릭 정밀 분할)' : 'ZC 제로크로싱 스냅 OFF');
    };
  }
  if ($('btnWaveView')) {
    const viewOrder = ['stereo', 'spectral', 'mono'];
    const viewLabels = { stereo: 'L/R', spectral: '3 BAND', mono: 'MONO' };
    const viewToasts = {
      stereo: '파형 모드: 스테레오 L/R 분리 (초정밀 피크+RMS)',
      spectral: '파형 모드: 3대역 주파수 스펙트럼 색상 (저역 주황 · 중역 백색 · 고역 시안)',
      mono: '파형 모드: 풀 높이 합산 MONO',
    };
    $('btnWaveView').onclick = () => {
      const idx = viewOrder.indexOf(me.waveView);
      me.waveView = viewOrder[(idx + 1) % viewOrder.length];
      $('bandKey').hidden=me.waveView!=='spectral';
      $('btnWaveView').textContent = viewLabels[me.waveView];
      $('btnWaveView').classList.toggle('on', me.waveView !== 'mono');
      QA.showToast(viewToasts[me.waveView]);
    };
  }
  if ($('btnWaveAmp')) {
    const ampSteps = [1, 1.5, 2, 3, 4];
    $('btnWaveAmp').onclick = () => {
      const idx = ampSteps.indexOf(me.waveAmp);
      me.waveAmp = ampSteps[(idx + 1) % ampSteps.length];
      $('btnWaveAmp').textContent = '×' + me.waveAmp;
      $('btnWaveAmp').classList.toggle('on', me.waveAmp > 1);
      QA.showToast(`파형 크기 ×${me.waveAmp} (오디오 볼륨 불변)`);
    };
  }
  if ($('btnMicroZoom')) {
    $('btnMicroZoom').onclick = () => {
      if (ui.pxPerSec < 1000) {
        const cur = engine.getCurrentTime();
        ui.pxPerSec = 1280; // 2000% micro-zoom!
        ui.scrollSec = Math.max(0, cur - 0.15);
      } else {
        ui.pxPerSec = 64;
        ui.scrollSec = 0;
      }
      $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
    };
  }
  // Override Zoom In/Out for full 8,000 px/sec micro-zoom range
  if ($('btnZoomIn')) $('btnZoomIn').onclick = () => {
    ui.pxPerSec = Math.min(8000, ui.pxPerSec * 1.45);
    $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
  };
  if ($('btnZoomOut')) $('btnZoomOut').onclick = () => {
    ui.pxPerSec = Math.max(20, ui.pxPerSec * 0.7);
    $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
  };
  if ($('btnSplitClip')) $('btnSplitClip').onclick = () => {
    if (engine.splitSelectedAtPlayhead(me.zeroCross)) {
      QA.showToast('✂ 5ms 페이드 정밀 분할 완료' + (me.zeroCross ? ' (ZC)' : ''));
    } else {
      QA.showToast('클립 내부 위치로 플레이헤드를 이동한 뒤 분할해 주세요.');
    }
  };

  // Range Actions
  const doRangeSilence = () => {
    if (!me.selRange || me.selRange.end <= me.selRange.start) return;
    if (engine.silenceRangeOnTrack(me.selRange.trackId, me.selRange.start, me.selRange.end)) {
      QA.buildWaveCache();
      QA.refreshAllDiagnostics();
      QA.showToast(`🔇 선택 구간 (${((me.selRange.end - me.selRange.start) * 1000).toFixed(0)}ms) 5ms 부드러운 무음 처리 완료!`);
    }
  };
  if ($('btnRangeSilence')) $('btnRangeSilence').onclick = doRangeSilence;
  if ($('btnMiSilence')) $('btnMiSilence').onclick = doRangeSilence;
  if ($('btnRangeZoom')) $('btnRangeZoom').onclick = () => {
    if (!me.selRange || me.selRange.end <= me.selRange.start + 0.005) return;
    const wrap = $('timelineWrap');
    const span = me.selRange.end - me.selRange.start;
    ui.pxPerSec = Math.max(64, Math.min(8000, (wrap.clientWidth * 0.85) / span));
    ui.scrollSec = Math.max(0, me.selRange.start - span * 0.08);
    $('zoomReadout').textContent = Math.round((ui.pxPerSec / 64) * 100) + '%';
  };

  // Precision Stereo Scope Tab Controls

  const zoomMax=()=>engine.sampleRate*18;
  function setScope(value,anchor=engine.getCurrentTime(),x=$('microWaveCanvas').clientWidth/2){
    me.microPxPerSec=Math.max(40,Math.min(zoomMax(),value));
    me.microScrollSec=Math.max(0,anchor-x/me.microPxPerSec);
    const span=me.microPxPerSec/engine.sampleRate;
    $('microScopeZoom').textContent=span>=1?span.toFixed(1)+' px/smp':Math.round(me.microPxPerSec/64*100)+'%';
    $('btnMicroSample').setAttribute('aria-pressed',String(span>=5));
  }
  $('btnMicroZoomIn').onclick=()=>setScope(me.microPxPerSec*2);
  $('btnMicroZoomOut').onclick=()=>setScope(me.microPxPerSec/2);
  $('btnMicroSample').onclick=()=>setScope(me.microPxPerSec>=engine.sampleRate*5?1600:engine.sampleRate*9);
  $('microWaveCanvas')?.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const rect = e.target.getBoundingClientRect();
      const cx = (e.clientX - rect.left)*e.target.clientWidth/rect.width;
      const anchor = me.microScrollSec + cx / me.microPxPerSec;
      setScope(me.microPxPerSec*(e.deltaY<0?1.35:0.74),anchor,cx);
    } else {
      me.microScrollSec = Math.max(0, Math.min(Math.max(0, engine.duration - $('microWaveCanvas').clientWidth/me.microPxPerSec), me.microScrollSec + (e.deltaX || e.deltaY) / me.microPxPerSec));
    }
  }, { passive: false });
  $('microWaveCanvas')?.addEventListener('click', (e) => {
    const rect = e.target.getBoundingClientRect();
    const sec = Math.max(0, me.microScrollSec + ((e.clientX - rect.left)*e.target.clientWidth/rect.width) / me.microPxPerSec);
    if (me.tool === 'razor') {
      engine.splitAtTime(engine.selectedTrackId, sec, me.zeroCross);
      QA.showToast(`✂ 정밀 파형 분할 (${(sec * 1000).toFixed(1)}ms)`);
    } else {
      engine.seek(sec);
    }
  });

  if ($('btnMiZcSplit')) $('btnMiZcSplit').onclick = () => {
    if (engine.splitSelectedAtPlayhead(true)) QA.showToast('✂ 제로크로싱(ZC) 5ms 무클릭 분할 완료');
    else QA.showToast('플레이헤드를 클립 안쪽으로 이동해 주세요.');
  };
  if ($('btnMiIsolate')) $('btnMiIsolate').onclick = () => {
    if (me.selRange && engine.isolateRangeOnTrack(me.selRange.trackId, me.selRange.start, me.selRange.end, me.zeroCross)) {
      QA.showToast('◫ 선택 구간을 독립 클립으로 분리 추출했어요.');
    }
  };
  if ($('btnMicroNormalize')) $('btnMicroNormalize').onclick = () => {
    const db = engine.normalizeSelectedClip(-1.0);
    QA.refreshAllDiagnostics();
    QA.showToast(`📈 클립 피크 노멀라이즈 완료 (${db >= 0 ? '+' : ''}${db} dB → -1.0 dBFS)`);
  };
  if ($('btnMicroPhase')) $('btnMicroPhase').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t && t.clips[0]) {
      t.clips[0].invertPhase = !t.clips[0].invertPhase;
      if (engine.playing) engine.restartPlayback();
      QA.refreshAllDiagnostics();
      QA.showToast(t.clips[0].invertPhase ? 'Ø 클립 위상 반전 ON' : 'Ø 클립 위상 정상 복귀');
    }
  };
  if ($('btnMicroReverse')) $('btnMicroReverse').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t && t.clips[0]) {
      t.clips[0].reversed = !t.clips[0].reversed;
      QA.refreshAllDiagnostics();
      QA.showToast(t.clips[0].reversed ? '⇄ 클립 역재생(Reverse) ON' : '⇄ 정방향 복귀');
    }
  };
  if ($('btnMiFadeCurve')) $('btnMiFadeCurve').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t && t.clips[0]) {
      t.clips[0].fadeCurve = t.clips[0].fadeCurve === 'lin' ? 'exp' : 'lin';
      QA.showToast('페이드 커브: ' + (t.clips[0].fadeCurve === 'lin' ? 'Linear' : 'Equal-Power S-Curve'));
    }
  };
  if ($('rngClipPitch')) {
    $('rngClipPitch').oninput = () => {
      const v = Number($('rngClipPitch').value);
      if ($('valClipPitch')) $('valClipPitch').textContent = (v > 0 ? '+' : '') + v.toFixed(1) + ' st';
    };
    $('rngClipPitch').onchange = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t || !t.clips.length) return;
      const v = Number($('rngClipPitch').value);
      engine.setClipPitchStretch(t.id, t.clips[0].id, v, t.clips[0].timeStretch ?? 1.0);
      QA.refreshAllDiagnostics();
      QA.showToast(`${t.name} 클립 피치: ${(v > 0 ? '+' : '') + v.toFixed(1)} 반음 (WSOLA)`);
    };
  }
  if ($('rngClipStretch')) {
    $('rngClipStretch').oninput = () => {
      const v = Number($('rngClipStretch').value);
      if ($('valClipStretch')) $('valClipStretch').textContent = v.toFixed(2) + '×';
    };
    $('rngClipStretch').onchange = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t || !t.clips.length) return;
      const v = Number($('rngClipStretch').value);
      engine.setClipPitchStretch(t.id, t.clips[0].id, t.clips[0].pitchSemitones ?? 0, v);
      QA.refreshAllDiagnostics();
      QA.showToast(`${t.name} 타임 스트레치: ${v.toFixed(2)}× (음정 유지 WSOLA)`);
    };
  }
  if ($('btnClipPtReset')) {
    $('btnClipPtReset').onclick = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t || !t.clips.length) return;
      engine.setClipPitchStretch(t.id, t.clips[0].id, 0, 1.0);
      updateMicroInspector();
      QA.refreshAllDiagnostics();
      QA.showToast(`${t.name} 피치·타임 스트레치를 원본으로 복원했어요.`);
    };
  }
  if ($('btnClearGainEnv')) $('btnClearGainEnv').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) {
      t.clips.forEach((c) => { c.gainPoints = []; c.gainDb = 0; });
      if (engine.playing) engine.restartPlayback();
      QA.refreshAllDiagnostics();
      QA.showToast('클립 게인 및 다점 오토메이션 커브를 초기화했어요.');
    }
  };

  if ($('selAutoLane')) {
    $('selAutoLane').onchange = (e) => {
      setAutoLane(e.target.value);
      if (me.autoLane !== 'off') {
        QA.showToast(`트랙 오토메이션 [${AUTO_META[me.autoLane].label}] 편집 모드 — 클릭 추가 · 드래그 조절 · 더블클릭 삭제`);
      }
    };
  }
  if ($('btnAutoClear')) {
    $('btnAutoClear').onclick = () => {
      const t = engine.getTrack(engine.selectedTrackId);
      if (!t || me.autoLane === 'off') return;
      engine.clearTrackAutomation(t.id, me.autoLane);
      updateHud();
      QA.refreshAllDiagnostics();
      QA.showToast(`${t.name} ${AUTO_META[me.autoLane].label} 오토메이션을 초기화했어요.`);
    };
  }

  window.MS_MICRO_EDIT = {
    state: me,
    setTool,
    setAutoLane,
    hitTest: hitTestTimeline,
    drawFrame: drawTimelineFrame,
    drawMicroScope,
  };
})();
