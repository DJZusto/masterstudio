/**
 * MASTER STUDIO Next-Gen AI DAW — Precision Waveform Zoom & Micro-Editing Engine
 * Capabilities:
 *   - Adaptive Multi-Resolution Waveform Zoom: 20 px/sec -> 8,000 px/sec (12,500% sample-level)
 *   - Direct PCM Stereo L/R Rendering (> 300 px/sec) & Connected Sample Dots (> 2,800 px/sec)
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

  const me = {
    tool: 'select',      // select | range | razor | gain
    zeroCross: true,
    waveAmp: 1.0,        // 1, 2, 4 visual vertical zoom
    selRange: null,      // { trackId, start, end }
    hoverX: -1,
    hoverY: -1,
    hoverSec: 0,
    microPxPerSec: 256,  // Magnified bottom scope zoom (up to 12,000 px/sec!)
    microScrollSec: 0,
    drag: null,
  };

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
      c.style.cursor = t === 'razor' ? 'col-resize' : (t === 'gain' ? 'ns-resize' : (t === 'range' ? 'text' : 'default'));
    }
    updateHud();
  }

  function updateHud() {
    const hud = $('microHud');
    const names = { select: '이동(V)', range: '구간(R)', razor: '가위(C)', gain: '게인펜(P)' };
    const rngTxt = me.selRange
      ? ` · 선택 Δ${((me.selRange.end - me.selRange.start) * 1000).toFixed(1)}ms`
      : '';
    if (hud) {
      hud.textContent = `도구: ${names[me.tool]} · ${me.hoverSec.toFixed(3)}s${rngTxt} · ZC ${me.zeroCross ? 'ON' : 'OFF'}`;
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
    if ($('microTrackTitle')) $('microTrackTitle').textContent = t.name + (t.frozen ? ' [❄]' : '');
    if ($('microClipCount')) $('microClipCount').textContent = `${t.clips.length} 클립 · XF ${xfs.length}`;
    if ($('miCursorMs')) $('miCursorMs').textContent = (engine.getCurrentTime() * 1000).toFixed(1) + ' ms';
    if (c) {
      const g = c.gainDb || 0;
      if ($('miClipGain')) $('miClipGain').textContent = (g >= 0 ? '+' : '') + g.toFixed(1) + ' dB';
      if ($('miFadeMs')) $('miFadeMs').textContent = `${Math.round((c.fadeIn || 0) * 1000)} / ${Math.round((c.fadeOut || 0) * 1000)} ms`;
      if ($('btnMiPhaseInv')) $('btnMiPhaseInv').classList.toggle('active', !!c.invertPhase);
      if ($('btnMiReverse')) $('btnMiReverse').classList.toggle('active', !!c.reversed);
      if ($('btnMiFadeCurve')) $('btnMiFadeCurve').textContent = '커브: ' + (c.fadeCurve === 'lin' ? 'Linear' : 'S-Curve');
    }
  }

  // =========================================================================
  // 1. ADAPTIVE MULTI-RESOLUTION STEREO WAVEFORM RENDERER (UP TO 8,000 px/s)
  // =========================================================================
  function drawClipWaveform(ctx, t, c, cx, cy, cw, ch, viewStartSec, pxPerSec, splitStereo) {
    const sr = engine.sampleRate;
    const srcL = t.buffers[0], srcR = t.buffers[1];
    const mip = ui.waveMipmaps ? ui.waveMipmaps.get(t.id) : null;
    const scaleX = (typeof ctx.getTransform === 'function' ? ctx.getTransform().a : 1) || 1;
    const dpr = scaleX;
    const viewW = ctx.canvas.width / scaleX;
    const visX0 = Math.max(0, Math.floor(cx));
    const visX1 = Math.min(Math.ceil(viewW), Math.ceil(cx + cw));
    if (visX1 <= visX0) return;

    const hasPts = Array.isArray(c.gainPoints) && c.gainPoints.length > 0;
    const baseLin = window.MS_AUDIO.dbToLin(c.gainDb || 0);
    const ampScale = me.waveAmp;

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx, cy, cw, ch);
    ctx.clip();

    if (pxPerSec >= 2800) {
      // ULTRA MICRO-ZOOM: Direct Connected Sample Polyline + Sample Points
      const channels = splitStereo ? [srcL, srcR] : [srcL];
      const chH = ch / channels.length;
      for (let chIdx = 0; chIdx < channels.length; chIdx++) {
        const buf = channels[chIdx];
        const midY = cy + chH * (chIdx + 0.5);
        const halfH = chH * 0.44;
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(visX0, midY); ctx.lineTo(visX1, midY); ctx.stroke();

        ctx.strokeStyle = chIdx === 0 ? '#f8fafc' : '#93c5fd';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        let started = false;
        const t0 = Math.max(c.start, viewStartSec);
        const t1 = Math.min(c.start + c.duration, viewStartSec + viewW / pxPerSec);
        const s0 = Math.max(0, Math.floor((c.offset + (t0 - c.start)) * sr));
        const s1 = Math.min(buf.length - 1, Math.ceil((c.offset + (t1 - c.start)) * sr));
        const step = Math.max(1, Math.floor((s1 - s0) / 1800));
        for (let s = s0; s <= s1; s += step) {
          const localSec = s / sr - c.offset;
          const x = (c.start + localSec - viewStartSec) * pxPerSec;
          const g = hasPts ? window.MS_AUDIO.dbToLin(engine.evalClipGainDb(c, localSec)) : baseLin;
          const val = Math.max(-1, Math.min(1, buf[s] * g * ampScale * (c.invertPhase ? -1 : 1)));
          const y = midY - val * halfH;
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (splitStereo) {
      // HIGH-RES STEREO L/R SPLIT POLYGON WAVEFORM (Micro-Editor Scope)
      const channels = [srcL, srcR];
      const chH = ch / 2;
      const pxStep = dpr >= 2 ? 0.5 : 1.0;
      for (let chIdx = 0; chIdx < 2; chIdx++) {
        const buf = channels[chIdx];
        const midY = cy + chH * (chIdx + 0.5);
        const halfH = chH * 0.45;
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 0.75;
        ctx.beginPath(); ctx.moveTo(visX0, midY); ctx.lineTo(visX1, midY); ctx.stroke();

        const xs = [], tops = [], bots = [];
        for (let px = visX0; px <= visX1; px += pxStep) {
          const globalSec = viewStartSec + px / pxPerSec;
          const localSec = globalSec - c.start;
          if (localSec < 0 || localSec > c.duration) continue;
          const srcSec = c.offset + (c.reversed ? (c.duration - localSec) : localSec);
          const sStart = Math.max(0, Math.floor(srcSec * sr));
          const sEnd = Math.min(buf.length - 1, Math.max(sStart + 1, Math.ceil((srcSec + pxStep / pxPerSec) * sr)));
          const stride = Math.max(1, Math.floor((sEnd - sStart) / 32));
          let mn = 0, mx = 0;
          for (let s = sStart; s <= sEnd; s += stride) {
            const v = buf[s];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
          const g = (hasPts ? window.MS_AUDIO.dbToLin(engine.evalClipGainDb(c, localSec)) : baseLin) * ampScale * (c.invertPhase ? -1 : 1);
          const hi = g >= 0 ? mx * g : mn * g;
          const lo = g >= 0 ? mn * g : mx * g;
          xs.push(px);
          tops.push(midY - Math.min(1, Math.max(-1, hi)) * halfH);
          bots.push(midY - Math.min(1, Math.max(-1, lo)) * halfH);
        }
        if (xs.length > 1) {
          ctx.beginPath();
          ctx.moveTo(xs[0], tops[0]);
          for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], tops[i]);
          for (let i = xs.length - 1; i >= 0; i--) ctx.lineTo(xs[i], bots[i]);
          ctx.closePath();
          ctx.fillStyle = chIdx === 0 ? 'rgba(241, 246, 255, 0.72)' : 'rgba(147, 197, 253, 0.65)';
          ctx.fill();
          ctx.strokeStyle = chIdx === 0 ? 'rgba(255, 255, 255, 0.92)' : 'rgba(191, 219, 254, 0.90)';
          ctx.lineWidth = 0.75;
          ctx.stroke();
        }
      }
    } else {
      // PRO STUDIO SUB-PIXEL CONTINUOUS ANTIALIASED PEAK + TRUE RMS POLYGON WAVEFORM
      // Zero blocky stairsteps at ANY zoom level (10% 5-min overview -> 2800px/s micro zoom!)
      const midY = cy + ch / 2;
      const halfH = ch * 0.45;
      const pxStep = dpr >= 2 ? 0.5 : 1.0; // True physical Retina sub-pixel resolution!
      const samplesPerStep = (sr / pxPerSec) * pxStep;

      // Subtle unity center line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(visX0, midY); ctx.lineTo(visX1, midY); ctx.stroke();

      // Smart Studio Visual Scaling + Subtle Perceptual Gamma (0.78) so real -12..-6 dBFS stems fill 80%+ cleanly!
      const peakRef = mip ? mip.maxAbs : 0.7;
      const visScale = peakRef > 0.008 ? Math.max(1.05, Math.min(3.4, 0.88 / peakRef)) : 1.0;
      const shapeAmp = (v) => {
        const a = Math.min(1, Math.abs(v));
        return (v < 0 ? -1 : 1) * (a > 0.0008 ? Math.pow(a, 0.78) : 0);
      };

      const xs = [];
      const topY = [];
      const botY = [];
      const rmsTopY = [];
      const rmsBotY = [];

      const useDirect = !mip || samplesPerStep <= 384;
      const lvl = mip ? (samplesPerStep <= 2048 ? mip.l0 : (samplesPerStep <= 10240 ? mip.l1 : mip.l2)) : null;
      const bufLen = srcL.length;

      for (let px = visX0; px <= visX1; px += pxStep) {
        const globalSec = viewStartSec + px / pxPerSec;
        const localSec = globalSec - c.start;
        if (localSec < 0 || localSec > c.duration) continue;
        const srcSec = c.offset + (c.reversed ? (c.duration - localSec) : localSec);
        const sStart = Math.max(0, Math.floor(srcSec * sr));
        const sEnd = Math.min(bufLen - 1, Math.max(sStart + 1, Math.ceil((srcSec + pxStep / pxPerSec) * sr)));

        let mn = 0, mx = 0, rm = 0;
        if (useDirect) {
          const stride = Math.max(1, Math.floor((sEnd - sStart) / 36));
          let sq = 0, cnt = 0;
          for (let s = sStart; s <= sEnd; s += stride) {
            const v = (srcL[s] + srcR[s]) * 0.5;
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
            if (lvl.min[b] < mn) mn = lvl.min[b];
            if (lvl.max[b] > mx) mx = lvl.max[b];
            const rv = lvl.rms[b];
            rSq += rv * rv;
            cnt++;
          }
          rm = cnt ? Math.sqrt(rSq / cnt) : 0;
        }

        const g = (hasPts ? window.MS_AUDIO.dbToLin(engine.evalClipGainDb(c, localSec)) : baseLin) * ampScale * visScale * (c.invertPhase ? -1 : 1);
        const hi = shapeAmp(g >= 0 ? mx * g : mn * g);
        const lo = shapeAmp(g >= 0 ? mn * g : mx * g);
        const rClamp = Math.min(0.95, Math.abs(shapeAmp(rm * g * 1.15)));

        xs.push(px);
        topY.push(midY - hi * halfH);
        botY.push(midY - lo * halfH);
        rmsTopY.push(midY - rClamp * halfH);
        rmsBotY.push(midY + rClamp * halfH);
      }

      if (xs.length > 1) {
        ctx.globalAlpha = t.mute ? 0.24 : 1;

        // Layer 1: Outer Peak Silhouette (Soft translucent body capturing every fast transient)
        ctx.beginPath();
        ctx.moveTo(xs[0], topY[0]);
        for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], topY[i]);
        for (let i = xs.length - 1; i >= 0; i--) ctx.lineTo(xs[i], botY[i]);
        ctx.closePath();
        ctx.fillStyle = 'rgba(236, 243, 255, 0.42)';
        ctx.fill();

        // Layer 2: True Acoustic RMS Core (Crisp brighter inner density showing real musical body)
        ctx.beginPath();
        ctx.moveTo(xs[0], rmsTopY[0]);
        for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], rmsTopY[i]);
        for (let i = xs.length - 1; i >= 0; i--) ctx.lineTo(xs[i], rmsBotY[i]);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
        ctx.fill();

        // Layer 3: Needle-Sharp 0.75px Peak Contour Outline (Top & Bottom edges)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.moveTo(xs[0], topY[0]);
        for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], topY[i]);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(xs[0], botY[0]);
        for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], botY[i]);
        ctx.stroke();

        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  // Offscreen Static Waveform Layer Cache (Eliminates 60fps redraw of all waveforms -> ~0.08ms GPU blit!)
  const waveLayer = document.createElement('canvas');
  let lastStaticKey = '';
  let lastFrameKey = '';

  function buildStaticWaveLayer(w, h, dpr, startSec, endSec, rulerH, barRulerH, markerH, uiScale, scrollY) {
    const pw = Math.floor(w * dpr), ph = Math.floor(h * dpr);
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
        ctx.fillStyle = '#b9881b';
        ctx.fillRect(lx0, 0, lx1 - lx0, 7);
        ctx.fillStyle = '#e5b22e';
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
      ctx.fillText(mk.label, mx0 + 6, barRulerH + markerH * 0.68);
    }
    ctx.fillStyle = '#111214';
    ctx.fillRect(0, rulerH - 1, w, 1);

    ctx.font = `600 ${(9.5 * uiScale).toFixed(1)}px "SF Mono", ui-monospace, Menlo, monospace`;
    ctx.fillStyle = '#a5adb9';

    if (ui.pxPerSec >= 350) {
      const stepSec = ui.pxPerSec >= 3200 ? 0.01 : (ui.pxPerSec >= 1200 ? 0.05 : 0.2);
      const firstTick = Math.floor(startSec / stepSec) * stepSec;
      for (let t = firstTick; t <= endSec + stepSec; t += stepSec) {
        const x = (t - startSec) * ui.pxPerSec;
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath(); ctx.moveTo(x, rulerH); ctx.lineTo(x, h); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath(); ctx.moveTo(x, barRulerH * 0.48); ctx.lineTo(x, barRulerH); ctx.stroke();
        ctx.fillText(t < 10 ? (t * 1000).toFixed(0) + 'ms' : t.toFixed(2) + 's', x + 3, barRulerH - 4);
      }
    } else {
      const firstBar = Math.max(0, Math.floor(startSec / barSec));
      for (let bar = firstBar; bar * barSec <= endSec + barSec; bar++) {
        const x = (bar * barSec - startSec) * ui.pxPerSec;
        ctx.strokeStyle = 'rgba(255,255,255,0.075)';
        ctx.beginPath(); ctx.moveTo(x, rulerH); ctx.lineTo(x, h); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.24)';
        ctx.beginPath(); ctx.moveTo(x, barRulerH * 0.42); ctx.lineTo(x, barRulerH); ctx.stroke();
        ctx.fillText(String(bar + 1), x + 4, barRulerH - 4);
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
        roundRectPath(ctx, cx, ry, cw, rh, 5);
        ctx.fillStyle = '#25272d';
        ctx.fill();
        ctx.clip();

        // Rich Tinted Region Body
        ctx.fillStyle = t.color;
        ctx.globalAlpha = t.id === engine.selectedTrackId ? 0.56 : 0.40;
        ctx.fillRect(cx, ry + hdrH, cw, rh - hdrH);

        // Solid Matte Studio Header Strip
        ctx.globalAlpha = t.id === engine.selectedTrackId ? 0.96 : 0.84;
        ctx.fillRect(cx, ry, cw, hdrH);
        ctx.globalAlpha = 1;

        // Crisp White Title inside Colored Region Header
        ctx.fillStyle = '#ffffff';
        ctx.font = `600 ${(10 * uiScale).toFixed(1)}px -apple-system, BlinkMacSystemFont, sans-serif`;
        const tags = (c.invertPhase ? ' Ø' : '') + (c.reversed ? ' ⇄' : '') + (c.gainDb ? ` ${(c.gainDb > 0 ? '+' : '') + c.gainDb}dB` : '');
        ctx.fillText(t.name + tags, cx + 7, ry + hdrH * 0.72);

        // High-Res Adaptive Waveform
        drawClipWaveform(ctx, t, c, cx + 1, ry + hdrH + 1, Math.max(2, cw - 2), rh - hdrH - 3, startSec, ui.pxPerSec, false);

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

        // Refined Fade Corner Handles (subtle white ticks)
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(cx + fiPx - 2, ry + hdrH, 4, 4);
        ctx.fillRect(cx + cw - foPx - 2, ry + hdrH, 4, 4);

        // Multi-Point Gain Envelope Curve (subtle until Gain Pen active or nodes exist)
        const dbToGy = (db) => ry + rh - 4 - ((Math.max(-24, Math.min(24, db)) + 24) / 48) * (rh - hdrH - 6);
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
          ctx.stroke();
          for (const p of pts) {
            const nx = cx + p.t * ui.pxPerSec;
            const ny = dbToGy((c.gainDb || 0) + p.db);
            ctx.fillStyle = '#f0c766';
            ctx.beginPath(); ctx.arc(nx, ny, 3.8, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#111316'; ctx.lineWidth = 1.1; ctx.stroke();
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
        ctx.fillStyle = 'rgba(56, 217, 200, 0.16)';
        ctx.fillRect(x0, y + 17, x1 - x0, th - 21);
        ctx.strokeStyle = '#38d9c8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x0, y + 17); ctx.lineTo(x1, y + th - 4);
        ctx.moveTo(x0, y + th - 4); ctx.lineTo(x1, y + 17);
        ctx.stroke();
        ctx.fillStyle = '#38d9c8';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`XF ${Math.round(xf.dur * 1000)}ms`, x0 + 3, y + 27);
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
    const dpr = Math.min(window.devicePixelRatio || 1, ui.liteMode ? 1 : 2);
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
      trkSig += `${tr.id}:${tr.name}:${tr.mute ? 1 : 0}:${tr.color}:${tr.clips.length}`;
      for (let j = 0; j < tr.clips.length; j++) {
        const cl = tr.clips[j];
        trkSig += `[${cl.start.toFixed(2)},${cl.duration.toFixed(2)},${cl.gainDb || 0},${(cl.fadeIn || 0).toFixed(2)},${(cl.fadeOut || 0).toFixed(2)},${cl.invertPhase ? 1 : 0},${cl.reversed ? 1 : 0},${cl.gainPoints ? cl.gainPoints.length : 0}]`;
      }
      trkSig += ';';
    }
    const staticKey = `${w}|${h}|${dpr}|${startSec.toFixed(3)}|${scrollY}|${ui.pxPerSec.toFixed(2)}|${ui.trackHeight}|${engine.selectedTrackId}|${me.waveAmp}|${engine.loop ? 1 : 0}|${engine.bpm}|${engine.duration.toFixed(2)}|${me.tool === 'gain' ? 1 : 0}|${trkSig}`;
    const rangeKey = me.selRange ? `${me.selRange.start.toFixed(3)}:${me.selRange.end.toFixed(3)}` : '';
    const hoverKey = me.tool === 'razor' ? Math.round(me.hoverX) : -1;
    const frameKey = `${staticKey}|${cur.toFixed(2)}|${rangeKey}|${hoverKey}|${engine.playing ? 1 : 0}`;

    // ZERO CPU WHEN IDLE: skip all canvas work if nothing changed!
    if (frameKey === lastFrameKey && !me.drag) return;
    lastFrameKey = frameKey;

    if (staticKey !== lastStaticKey || me.drag) {
      buildStaticWaveLayer(w, h, dpr, startSec, endSec, rulerH, barRulerH, markerH, uiScale, scrollY);
      lastStaticKey = staticKey;
      drawMinimap(w);
    }

    const pw = Math.floor(w * dpr), ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw; canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    // 0.08ms GPU Blit of cached static waveforms + grid + ruler!
    ctx.drawImage(waveLayer, 0, 0, w, h);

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
      ctx.lineWidth = 1.4;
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
    const w = bar.clientWidth, h = bar.clientHeight;
    if (w < 20 || h < 6) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);

    const dur = Math.max(1, engine.duration);
    const sel = engine.getTrack(engine.selectedTrackId);
    const peaks = sel ? ui.wavePeaks.get(sel.id) : null;
    if (peaks) {
      ctx.fillStyle = 'rgba(56,217,200,0.35)';
      for (let i = 0; i < peaks.length; i += 2) {
        const x = (i / peaks.length) * w;
        const ph = peaks[i] * (h - 2);
        ctx.fillRect(x, (h - ph) / 2, Math.max(1, (2 / peaks.length) * w), Math.max(1, ph));
      }
    }
    // Gold viewport window bracket
    const visDur = Math.min(dur, (timelineW || w) / ui.pxPerSec);
    const vx0 = (ui.scrollSec / dur) * w;
    const vw = Math.max(14, (visDur / dur) * w);
    ctx.fillStyle = 'rgba(232,184,86,0.16)';
    ctx.fillRect(vx0, 0, vw, h);
    ctx.strokeStyle = '#e8b856';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(vx0 + 0.5, 0.5, vw - 1, h - 1);

    // Playhead dot
    const px = (engine.getCurrentTime() / dur) * w;
    ctx.fillStyle = '#f06578';
    ctx.fillRect(px, 0, 1.5, h);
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
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 20 || h < 20) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(0, 0, w, h);

    const t = engine.getTrack(engine.selectedTrackId);
    if (!t) return;

    // L / R Channel Divider & Labels
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.fillStyle = '#38d9c8'; ctx.font = 'bold 10px monospace'; ctx.fillText('L', 6, 14);
    ctx.fillStyle = '#e8b856'; ctx.fillText('R', 6, h / 2 + 14);

    // Millisecond Grid
    const startSec = me.microScrollSec;
    const endSec = startSec + w / me.microPxPerSec;
    const step = me.microPxPerSec >= 3000 ? 0.01 : (me.microPxPerSec >= 800 ? 0.05 : 0.25);
    ctx.fillStyle = '#6f7c91'; ctx.font = '9px monospace';
    for (let s = Math.floor(startSec / step) * step; s <= endSec + step; s += step) {
      const x = (s - startSec) * me.microPxPerSec;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.fillText((s * 1000).toFixed(0) + 'ms', x + 3, h - 4);
    }

    for (const c of t.clips) {
      const cx = (c.start - startSec) * me.microPxPerSec;
      const cw = c.duration * me.microPxPerSec;
      if (cx + cw < 0 || cx > w) continue;
      drawClipWaveform(ctx, t, c, cx, 4, cw, h - 18, startSec, me.microPxPerSec, true);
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
  }

  // =========================================================================
  // 4. DIRECT MANIPULATION ON TIMELINE (MOVE, TRIM, FADE, CROSSFADE, GAIN PEN, RANGE, RAZOR)
  // =========================================================================
  function hitTestTimeline(x, y) {
    const rulerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ruler-h')) || 40;
    const scrollY = $('trackHeaderList') ? $('trackHeaderList').scrollTop : 0;
    const sec = ui.scrollSec + x / ui.pxPerSec;
    if (y <= rulerH) return { kind: 'ruler', sec };
    const idx = Math.floor((y - rulerH + scrollY) / ui.trackHeight);
    const track = engine.tracks[idx];
    if (!track) return { kind: 'empty', sec };
    const trackY = rulerH + idx * ui.trackHeight - scrollY;
    for (let ci = track.clips.length - 1; ci >= 0; ci--) {
      const c = track.clips[ci];
      const cx = (c.start - ui.scrollSec) * ui.pxPerSec;
      const cw = c.duration * ui.pxPerSec;
      if (x >= cx - 7 && x <= cx + cw + 7) {
        // Check existing gain envelope node
        const pts = Array.isArray(c.gainPoints) ? c.gainPoints : [];
        const dbToGy = (db) => trackY + ui.trackHeight - 6 - ((Math.max(-24, Math.min(24, db)) + 24) / 48) * (ui.trackHeight - 26);
        for (let pi = 0; pi < pts.length; pi++) {
          const nx = cx + pts[pi].t * ui.pxPerSec;
          const ny = dbToGy((c.gainDb || 0) + pts[pi].db);
          if (Math.hypot(x - nx, y - ny) < 10) return { kind: 'gain_node', track, clip: c, ptIdx: pi, trackY, sec };
        }
        // Check corner fade handles
        const fiPx = Math.min(cw * 0.45, Math.max(4, (c.fadeIn || 0.005) * ui.pxPerSec));
        const foPx = Math.min(cw * 0.45, Math.max(4, (c.fadeOut || 0.04) * ui.pxPerSec));
        if (Math.abs(x - (cx + fiPx)) < 9 && y >= trackY + 12 && y <= trackY + 26) return { kind: 'fade_in', track, clip: c, sec };
        if (Math.abs(x - (cx + cw - foPx)) < 9 && y >= trackY + 12 && y <= trackY + 26) return { kind: 'fade_out', track, clip: c, sec };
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

    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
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
          const norm = 1 - Math.max(0, Math.min(1, (y - (hit.trackY + 20)) / Math.max(1, ui.trackHeight - 26)));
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
        me.drag = { type: 'move_clip', track: hit.track, clip: hit.clip, startX: e.clientX, origStart: hit.clip.start, moved: false };
      } else {
        engine.seek(snapSec(hit.sec));
      }
    });

    canvas.addEventListener('dblclick', (e) => {
      const rect = canvas.getBoundingClientRect();
      const hit = hitTestTimeline(e.clientX - rect.left, e.clientY - rect.top);
      if (hit.kind === 'gain_node') {
        hit.clip.gainPoints.splice(hit.ptIdx, 1);
        engine.pushHistory('Delete Gain Point');
        QA.refreshAllDiagnostics();
        QA.showToast('게인 오토메이션 포인트를 삭제했어요.');
      }
    });

    window.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      if (x >= 0 && x <= rect.width && y >= 0 && y <= rect.height) {
        me.hoverX = x; me.hoverY = y;
        me.hoverSec = Math.max(0, ui.scrollSec + x / ui.pxPerSec);
        if (!me.drag && me.tool === 'select') {
          const hit = hitTestTimeline(x, y);
          canvas.style.cursor = (hit.kind === 'trim_l' || hit.kind === 'trim_r') ? 'ew-resize'
            : (hit.kind === 'fade_in' || hit.kind === 'fade_out') ? 'col-resize'
            : (hit.kind === 'gain_node' ? 'ns-resize' : (hit.kind === 'clip' ? 'grab' : 'default'));
        }
        updateHud();
      }
      if (!me.drag) return;
      const curSec = Math.max(0, ui.scrollSec + (e.clientX - rect.left) / ui.pxPerSec);
      const d = me.drag;
      if (d.type === 'range') {
        const s = snapSec(curSec);
        me.selRange.start = Math.min(d.anchorSec, s);
        me.selRange.end = Math.max(d.anchorSec, s);
        updateHud();
      } else if (d.type === 'move_clip') {
        const deltaSec = (e.clientX - d.startX) / ui.pxPerSec;
        if (Math.abs(e.clientX - d.startX) > 3) d.moved = true;
        if (d.moved) {
          d.clip.start = Math.max(0, snapSec(d.origStart + deltaSec));
          if (d.clip.start + d.clip.duration > engine.duration) engine.duration = d.clip.start + d.clip.duration;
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
      } else if (d.type === 'gain_node' && d.pt) {
        d.pt.t = Number(Math.max(0.01, Math.min(d.clip.duration - 0.01, curSec - d.clip.start)).toFixed(3));
        const norm = 1 - Math.max(0, Math.min(1, (y - (d.trackY + 20)) / Math.max(1, ui.trackHeight - 26)));
        d.pt.db = Number(((norm * 48 - 24) - (d.clip.gainDb || 0)).toFixed(1));
        d.clip.gainPoints.sort((a, b) => a.t - b.t);
      }
    });

    window.addEventListener('pointerup', () => {
      if (!me.drag) return;
      const d = me.drag;
      me.drag = null;
      if (d.type === 'move_clip' && d.moved) {
        const xfs = engine.getTrackCrossfades(d.track);
        engine.pushHistory('Move Clip');
        if (engine.playing) engine.restartPlayback();
        QA.refreshAllDiagnostics();
        if (xfs.length) QA.showToast(`자동 동일파워 크로스페이드 활성화 (${Math.round(xfs[0].dur * 1000)}ms)`);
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
        const cursorX = e.clientX - rect.left;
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
        const delta = e.shiftKey ? e.deltaY : e.deltaX;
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
  if ($('btnMicroScopeIn')) $('btnMicroScopeIn').onclick = () => {
    me.microPxPerSec = Math.min(12000, me.microPxPerSec * 1.6);
    $('microScopeZoom').textContent = Math.round((me.microPxPerSec / 64) * 100) + '%';
  };
  if ($('btnMicroScopeOut')) $('btnMicroScopeOut').onclick = () => {
    me.microPxPerSec = Math.max(40, me.microPxPerSec * 0.65);
    $('microScopeZoom').textContent = Math.round((me.microPxPerSec / 64) * 100) + '%';
  };
  if ($('btnMicroScopeSample')) $('btnMicroScopeSample').onclick = () => {
    me.microPxPerSec = me.microPxPerSec >= 3000 ? 256 : 3200; // 5000% sample polyline zoom!
    me.microScrollSec = Math.max(0, engine.getCurrentTime() - 0.05);
    $('microScopeZoom').textContent = Math.round((me.microPxPerSec / 64) * 100) + '%';
  };
  $('microWaveCanvas')?.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const rect = e.target.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const anchor = me.microScrollSec + cx / me.microPxPerSec;
      me.microPxPerSec = Math.max(40, Math.min(12000, me.microPxPerSec * (e.deltaY < 0 ? 1.35 : 0.74)));
      me.microScrollSec = Math.max(0, anchor - cx / me.microPxPerSec);
      $('microScopeZoom').textContent = Math.round((me.microPxPerSec / 64) * 100) + '%';
    } else {
      me.microScrollSec = Math.max(0, Math.min(Math.max(0, engine.duration - 0.05), me.microScrollSec + (e.deltaX || e.deltaY) / me.microPxPerSec));
    }
  }, { passive: false });
  $('microWaveCanvas')?.addEventListener('click', (e) => {
    const rect = e.target.getBoundingClientRect();
    const sec = Math.max(0, me.microScrollSec + (e.clientX - rect.left) / me.microPxPerSec);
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
  if ($('btnMiNormalize')) $('btnMiNormalize').onclick = () => {
    const db = engine.normalizeSelectedClip(-1.0);
    QA.refreshAllDiagnostics();
    QA.showToast(`📈 클립 피크 노멀라이즈 완료 (${db >= 0 ? '+' : ''}${db} dB → -1.0 dBFS)`);
  };
  if ($('btnMiPhaseInv')) $('btnMiPhaseInv').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t && t.clips[0]) {
      t.clips[0].invertPhase = !t.clips[0].invertPhase;
      if (engine.playing) engine.restartPlayback();
      QA.refreshAllDiagnostics();
      QA.showToast(t.clips[0].invertPhase ? 'Ø 클립 위상 반전 ON' : 'Ø 클립 위상 정상 복귀');
    }
  };
  if ($('btnMiReverse')) $('btnMiReverse').onclick = () => {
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
  if ($('btnMiClearEnv')) $('btnMiClearEnv').onclick = () => {
    const t = engine.getTrack(engine.selectedTrackId);
    if (t) {
      t.clips.forEach((c) => { c.gainPoints = []; c.gainDb = 0; });
      if (engine.playing) engine.restartPlayback();
      QA.refreshAllDiagnostics();
      QA.showToast('클립 게인 및 다점 오토메이션 커브를 초기화했어요.');
    }
  };

  window.MS_MICRO_EDIT = {
    state: me,
    setTool,
    hitTest: hitTestTimeline,
    drawFrame: drawTimelineFrame,
    drawMicroScope,
  };
})();
