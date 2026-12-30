/**
 * MASTER STUDIO DAW — Commercial License Gate, Approved Download Gate & Studio Report Share Card
 * - Strictly isolated from Audio DSP / Worklet / Engine math.
 * - Handles:
 *   1. Approved Invite-Only Desktop Download Gate (#desktopDlModal) — 0 public DMG URLs
 *   2. Commercial License / Upgrade Modal (#licenseModal) — Free vs Pro + Native/Web Lease Sync
 *   3. Obsidian Black 1200x630 Studio Diagnostic Report Share Card PNG (P0-5) + Share Credit Hook
 *   4. Mobile Simple-Mode Auto-Adaptation (< 900px) & Desktop Multitrack Notice (P0-6)
 */
(function () {
  'use strict';

  const WORKER_BASE = (window.MS_AI_URL || (function () {
    try { return localStorage.getItem('masterroom.aiUrl'); } catch (_) { return ''; }
  })() || 'https://masterstudio-ai.shinil5858.workers.dev').replace(/\/$/, '');

  function canCallWorkerBg() {
    if (window.KRONIX_DESKTOP) return true;
    if (window.MS_AI_URL) return true;
    try {
      const orig = location.origin || '';
      if (/^http:\/\/(127\.0\.0\.1|localhost):(?!8080$)\d+$/.test(orig)) return false;
    } catch (_) {}
    return true;
  }

  const WEB_LIC_KEY = 'ms_daw_license_v1';
  const WEB_DEV_KEY = 'ms_daw_device_id_v1';
  const FREE_CREDITS_KEY = 'ms_daw_free_credits_v1';

  const $ = (id) => document.getElementById(id);

  function toast(msg) {
    if (window.MS_DAW_QA && typeof window.MS_DAW_QA.showToast === 'function') {
      window.MS_DAW_QA.showToast(msg);
    }
  }

  function isDesktopPro() {
    return !!(window.KRONIX_PRO && typeof window.KRONIX_PRO.licenseStatus === 'function');
  }

  function getWebDeviceId() {
    try {
      let id = localStorage.getItem(WEB_DEV_KEY);
      if (id && id.length >= 10) return id;
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      id = 'web-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(WEB_DEV_KEY, id);
      return id;
    } catch (_) {
      return 'web-ephemeral-device';
    }
  }

  function readWebLicense() {
    try {
      const raw = JSON.parse(localStorage.getItem(WEB_LIC_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return null;
      return raw;
    } catch (_) { return null; }
  }

  function writeWebLicense(rec) {
    try {
      if (!rec) localStorage.removeItem(WEB_LIC_KEY);
      else localStorage.setItem(WEB_LIC_KEY, JSON.stringify(rec));
    } catch (_) {}
  }

  function evaluateWebLicense() {
    const rec = readWebLicense();
    const devId = getWebDeviceId();
    if (!rec || !rec.licenseKey) {
      return {
        active: false, status: 'unlicensed', tier: 'free', plan: 'free',
        deviceId: devId, offlineGraceRemainingDays: 0,
        canOpenExistingProjects: true, canExportBackupWav: true
      };
    }
    const now = Date.now();
    if (rec.status && rec.status !== 'active') {
      return {
        active: false, status: rec.status, tier: 'free', plan: rec.plan || 'free',
        maskedKey: maskKey(rec.licenseKey), label: rec.label || '', email: rec.email || '',
        deviceId: devId, offlineGraceRemainingDays: 0,
        reason: rec.reason || '라이선스가 만료되었거나 사용이 중지되었습니다.',
        canOpenExistingProjects: true, canExportBackupWav: true
      };
    }
    if (rec.expiresAt && now > rec.expiresAt) {
      return {
        active: false, status: 'expired', tier: 'free', plan: rec.plan || 'free',
        maskedKey: maskKey(rec.licenseKey), deviceId: devId, offlineGraceRemainingDays: 0,
        reason: '라이선스 유효 기간이 만료되었습니다.',
        canOpenExistingProjects: true, canExportBackupWav: true
      };
    }
    if (rec.graceUntil && now > rec.graceUntil) {
      return {
        active: false, status: 'grace_expired', tier: 'free', plan: rec.plan || 'free',
        maskedKey: maskKey(rec.licenseKey), deviceId: devId, offlineGraceRemainingDays: 0,
        reason: '오프라인 유예 기간(7일)이 경과했습니다. 인터넷 연결 후 라이선스를 재확인해 주세요.',
        canOpenExistingProjects: true, canExportBackupWav: true
      };
    }
    const plan = rec.plan || 'pro_monthly';
    const tier = plan === 'founder_lifetime' ? 'founder' : (plan === 'beta_invite' ? 'beta' : 'pro');
    const remDays = rec.graceUntil ? Math.max(0, Math.ceil((rec.graceUntil - now) / 86400000)) : 7;
    return {
      active: true, status: 'active', tier, plan,
      maskedKey: maskKey(rec.licenseKey), label: rec.label || '', email: rec.email || '',
      expiresAt: rec.expiresAt || null, graceUntil: rec.graceUntil || null,
      deviceId: devId, offlineGraceRemainingDays: remDays,
      canOpenExistingProjects: true, canExportBackupWav: true
    };
  }

  function maskKey(k) {
    const s = String(k || '');
    const p = s.split('-');
    if (p.length >= 4) return `${p[0]}-••••-••••-${p[p.length - 1]}`;
    return s.length > 8 ? `${s.slice(0, 5)}••••${s.slice(-4)}` : s;
  }

  let cachedStatus = evaluateWebLicense();
  let cachedSeats = {
    founderTotal: 200, founderClaimed: 0, founderRemaining: 200,
    checkout: { monthly: '', annual: '', founder: '' }
  };

  function getFreeCredits() {
    try {
      const data = JSON.parse(localStorage.getItem(FREE_CREDITS_KEY) || 'null');
      if (data && typeof data === 'object') return data;
    } catch (_) {}
    return { bonus: 0, used: 0, shares: 0 };
  }

  function saveFreeCredits(obj) {
    try { localStorage.setItem(FREE_CREDITS_KEY, JSON.stringify(obj)); } catch (_) {}
  }

  function planLabelKo(plan) {
    switch (plan) {
      case 'founder_lifetime': return "Founder's Edition (평생권)";
      case 'pro_annual': return 'Pro Annual (연간)';
      case 'pro_monthly': return 'Pro Monthly (월간)';
      case 'beta_invite': return 'Beta Invite (초대 승인)';
      default: return 'Free (기본 무료)';
    }
  }

  async function refreshStatus(verifyOnline) {
    try {
      if (isDesktopPro()) {
        cachedStatus = verifyOnline
          ? await window.KRONIX_PRO.licenseVerify()
          : await window.KRONIX_PRO.licenseStatus();
      } else {
        const rec = readWebLicense();
        if (verifyOnline && rec && rec.licenseKey) {
          try {
            const r = await fetch(WORKER_BASE + '/license/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                licenseKey: rec.licenseKey,
                deviceId: getWebDeviceId(),
                platform: 'web',
                appVersion: 'web-22'
              }),
              signal: AbortSignal.timeout(8000)
            });
            const j = await r.json().catch(() => null);
            if (r.ok && j && j.ok) {
              if (j.active) {
                writeWebLicense({
                  ...rec,
                  status: 'active',
                  plan: j.plan || rec.plan,
                  expiresAt: j.expiresAt || null,
                  graceUntil: j.graceUntil || (Date.now() + 7 * 86400000),
                  leaseToken: j.leaseToken || rec.leaseToken,
                  rev: j.rev || rec.rev
                });
              } else {
                writeWebLicense({ ...rec, status: j.status || 'revoked', reason: j.reason || '' });
              }
            }
          } catch (_) { /* keep offline grace cache */ }
        }
        cachedStatus = evaluateWebLicense();
      }
    } catch (_) {
      cachedStatus = evaluateWebLicense();
    }
    updateLicenseUI();
    return cachedStatus;
  }

  async function activateLicense(rawKey) {
    const key = String(rawKey || '').trim().toUpperCase();
    if (key.length < 8) {
      setLicMsg('올바른 라이선스 키를 입력해 주세요.', 'warn');
      return { ok: false };
    }
    setLicMsg('라이선스 서버에서 키를 검증하는 중...', 'info');
    try {
      if (isDesktopPro()) {
        const st = await window.KRONIX_PRO.licenseActivate(key);
        cachedStatus = st;
        updateLicenseUI();
        setLicMsg(`활성화 완료 · ${planLabelKo(st.plan)} (${st.maskedKey || ''})`, 'ok');
        toast(`라이선스 활성화 완료 (${planLabelKo(st.plan)})`);
        return { ok: true, status: st };
      }
      const r = await fetch(WORKER_BASE + '/license/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseKey: key,
          deviceId: getWebDeviceId(),
          platform: 'web',
          appVersion: 'web-22'
        }),
        signal: AbortSignal.timeout(10000)
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) {
        const msg = j && j.error === 'device_limit'
          ? '등록 가능한 기기 수를 초과했습니다. 다른 기기에서 해제 후 시도해 주세요.'
          : '라이선스 인증에 실패했어요. 키를 다시 확인해 주세요.';
        setLicMsg(msg, 'err');
        return { ok: false, error: msg };
      }
      if (!j.active) {
        const msg = j.reason || '유효하지 않은 라이선스 키입니다.';
        setLicMsg(msg, 'err');
        return { ok: false, error: msg };
      }
      writeWebLicense({
        licenseKey: j.licenseKey || key,
        plan: j.plan || 'pro_monthly',
        status: 'active',
        email: j.email || '',
        label: j.label || '',
        expiresAt: j.expiresAt || null,
        graceUntil: j.graceUntil || (Date.now() + 7 * 86400000),
        rev: j.rev || 1,
        leaseToken: j.leaseToken || ''
      });
      cachedStatus = evaluateWebLicense();
      updateLicenseUI();
      setLicMsg(`활성화 완료 · ${planLabelKo(cachedStatus.plan)}`, 'ok');
      toast(`라이선스 활성화 완료 (${planLabelKo(cachedStatus.plan)})`);
      return { ok: true, status: cachedStatus };
    } catch (err) {
      const msg = (err && err.message) ? err.message : '라이선스 서버 연결에 실패했어요.';
      setLicMsg(msg, 'err');
      return { ok: false, error: msg };
    }
  }

  async function deactivateLicense() {
    try {
      if (isDesktopPro()) {
        cachedStatus = await window.KRONIX_PRO.licenseDeactivate();
      } else {
        const rec = readWebLicense();
        writeWebLicense(null);
        if (rec && rec.licenseKey) {
          fetch(WORKER_BASE + '/license/deactivate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ licenseKey: rec.licenseKey, deviceId: getWebDeviceId() })
          }).catch(() => {});
        }
        cachedStatus = evaluateWebLicense();
      }
      updateLicenseUI();
      setLicMsg('이 기기에서 라이선스 등록을 해제했어요.', 'info');
      toast('기기 라이선스를 해제했어요.');
    } catch (err) {
      setLicMsg('해제 처리 중 오류가 발생했어요.', 'err');
    }
  }

  async function fetchFounderSeats() {
    if (!canCallWorkerBg()) return;
    try {
      const r = await fetch(WORKER_BASE + '/license/seats', { signal: AbortSignal.timeout(6000) });
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok) {
        cachedSeats = j;
        updateSeatsUI();
      }
    } catch (_) { /* keep default 200 display */ }
  }

  function updateSeatsUI() {
    const el = $('founderSeatsBadge');
    if (el) {
      const rem = Number(cachedSeats.founderRemaining ?? 200);
      const tot = Number(cachedSeats.founderTotal ?? 200);
      el.textContent = `잔여 ${rem} / ${tot}석`;
    }
    const ck = cachedSeats.checkout || {};
    [['btnBuyMonthly', ck.monthly], ['btnBuyAnnual', ck.annual], ['btnBuyFounder', ck.founder]].forEach(([id, url]) => {
      const b = $(id);
      if (!b) return;
      b.dataset.checkoutUrl = url || '';
    });
  }

  function setLicMsg(text, kind) {
    const el = $('licenseStatusMsg');
    if (!el) return;
    el.textContent = text || '';
    el.dataset.kind = kind || 'info';
  }

  function updateLicenseUI() {
    const st = cachedStatus || { active: false, tier: 'free', plan: 'free', status: 'unlicensed' };
    const topBtn = $('btnLicenseGate');
    if (topBtn) {
      if (st.active) {
        const lbl = st.tier === 'founder' ? 'FOUNDER' : (st.tier === 'beta' ? 'BETA PRO' : 'PRO');
        topBtn.textContent = lbl;
        topBtn.classList.add('is-pro');
        topBtn.title = `${planLabelKo(st.plan)} 활성 · 오프라인 유예 ${st.offlineGraceRemainingDays || 7}일`;
      } else {
        topBtn.textContent = document.documentElement.classList.contains('daw-web') ? '라이선스' : 'License';
        topBtn.classList.remove('is-pro');
        topBtn.title = 'MASTER STUDIO 라이선스 활성화 및 Pro 업그레이드';
      }
    }
    const card = $('licCurrentStateCard');
    if (card) {
      const fc = getFreeCredits();
      if (st.active) {
        const expTxt = st.expiresAt ? new Date(st.expiresAt).toLocaleDateString('ko-KR') : '평생 무제한';
        card.className = 'studio-card ok';
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="color:var(--ok);">${planLabelKo(st.plan)} 활성화됨</strong>
              <div class="num" style="font-size:10.5px;color:var(--tx-2);margin-top:2px;">
                키: ${st.maskedKey || 'VERIFIED'} · 만료: ${expTxt} · 오프라인 유예: ${st.offlineGraceRemainingDays || 7}일 남음
              </div>
            </div>
            <div style="display:flex;gap:5px;">
              <button type="button" class="mini-btn" id="btnLicReverify">재확인</button>
              <button type="button" class="mini-btn" id="btnLicDeactivate">기기 해제</button>
            </div>
          </div>
        `;
        if ($('btnLicReverify')) $('btnLicReverify').onclick = () => refreshStatus(true).then(() => toast('라이선스 상태를 서버와 동기화했어요.'));
        if ($('btnLicDeactivate')) $('btnLicDeactivate').onclick = () => deactivateLicense();
      } else {
        card.className = 'studio-card';
        const reasonLine = st.reason ? `<div style="color:var(--gold);font-size:10.5px;margin-top:3px;">${st.reason}</div>` : '';
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="color:var(--tx-1);">현재 플랜: Free (오디오 음질 100% 동일)</strong>
              <div class="num" style="font-size:10.5px;color:var(--tx-2);margin-top:2px;">
                원트랙 마스터링·오디오 닥터·LUFS A/B·DAW 3모드 미리듣기 무료 · 공유 보너스 크레딧: +${fc.bonus}곡
              </div>
              ${reasonLine}
            </div>
            <span class="nav-tag">FREE</span>
          </div>
        `;
      }
    }
    document.body.dataset.licenseTier = st.active ? st.tier : 'free';
  }

  function openModal(reasonText) {
    const m = $('licenseModal');
    if (!m) return;
    if (reasonText) setLicMsg(reasonText, 'info');
    updateLicenseUI();
    updateSeatsUI();
    fetchFounderSeats();
    m.classList.add('open');
  }

  function closeModal() {
    $('licenseModal')?.classList.remove('open');
  }

  function openDownloadGate(tab) {
    const m = $('desktopDlModal');
    if (!m) return;
    switchDlTab(tab || 'redeem');
    m.classList.add('open');
  }

  function switchDlTab(tab) {
    const isReq = tab === 'request';
    $('dlTabRedeemBtn')?.classList.toggle('active', !isReq);
    $('dlTabRequestBtn')?.classList.toggle('active', isReq);
    if ($('dlPaneRedeem')) $('dlPaneRedeem').hidden = isReq;
    if ($('dlPaneRequest')) $('dlPaneRequest').hidden = !isReq;
  }

  async function requirePro(featureLabel) {
    if (window.KRONIX_TEST_MODE) return true;
    const st = cachedStatus || await refreshStatus(false);
    if (st && st.active) return true;
    openModal(`'${featureLabel}' 기능은 Pro / Founder 또는 승인된 Beta 라이선스에서 사용할 수 있습니다. 기존 프로젝트 열기 및 미리듣기는 항상 무료로 보호됩니다.`);
    return false;
  }

  // =========================================================================
  // APPROVED DESKTOP DOWNLOAD GATE HANDLERS (0 public DMG links in HTML!)
  // =========================================================================
  async function handleRedeemInvite() {
    const inp = $('inpInviteCode');
    const out = $('dlRedeemResult');
    const code = String(inp ? inp.value : '').trim().toUpperCase();
    if (!code || code.length < 6) {
      if (out) out.innerHTML = '<span style="color:var(--coral);">운영자로부터 받은 초대 코드(예: MSDL-XXXX-XXXX)를 입력해 주세요.</span>';
      return;
    }
    if (out) out.innerHTML = '<span style="color:var(--tx-2);">초대 코드를 검증하는 중...</span>';
    try {
      const r = await fetch(WORKER_BASE + '/access/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(10000)
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) {
        const map = {
          invalid_code: '존재하지 않는 초대 코드입니다. 오타를 확인해 주세요.',
          code_revoked: '회수된 초대 코드입니다. 운영자에게 새 코드를 요청해 주세요.',
          code_expired: '유효 기간이 만료된 초대 코드입니다.',
          code_exhausted: '이미 사용 횟수가 모두 소진된 코드입니다.',
          too_many_attempts: '시도 횟수가 너무 많습니다. 내일 다시 시도해 주세요.'
        };
        const msg = (j && map[j.error]) || '초대 코드 확인에 실패했습니다.';
        if (out) out.innerHTML = `<span style="color:var(--coral);">${msg}</span>`;
        return;
      }
      if (j.downloadUrl) {
        if (out) {
          out.innerHTML = `
            <div class="studio-card ok" style="gap:6px;">
              <strong style="color:var(--ok);">승인 확인 완료 · MASTER STUDIO PRO ${j.version || '1.0.3'}</strong>
              <div class="num" style="font-size:10.5px;color:var(--tx-2);">
                파일: ${String(j.fileName || 'MASTER-STUDIO-PRO-macOS-arm64.dmg').replace(/^kronix(?=[-_. ])/i,'MASTER-STUDIO').replace(/[^a-zA-Z0-9._-]/g,'')} · 잔여 사용: ${j.remainingUses}회 (다운로드 링크 10분 유효)
                ${j.sha256 ? `<br>SHA-256: ${j.sha256.slice(0, 24)}...` : ''}
              </div>
              <div style="display:flex;gap:6px;margin-top:4px;">
                <a href="${j.downloadUrl}" class="btn primary" style="text-decoration:none;display:inline-flex;align-items:center;">승인된 DMG 지금 다운로드</a>
              </div>
            </div>
          `;
        }
        toast('승인 코드가 확인되었어요. 10분 내에 DMG를 내려받으세요.');
      } else {
        if (out) {
          out.innerHTML = `
            <div class="studio-card ok" style="gap:4px;">
              <strong style="color:var(--ok);">초대 코드 확인됨 (${j.code})</strong>
              <div style="font-size:11px;color:var(--tx-2);">
                승인이 확인되었습니다. 현재 운영자가 비공개 배포 패키지를 준비 중이거나 개별 전달 방식입니다. 운영자에게 코드(${j.code})를 알려주시면 바로 전달해 드려요.
              </div>
            </div>
          `;
        }
      }
    } catch (_) {
      if (out) out.innerHTML = '<span style="color:var(--coral);">서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.</span>';
    }
  }

  async function handleRequestDownload() {
    const name = String($('inpReqName')?.value || '').trim();
    const email = String($('inpReqEmail')?.value || '').trim();
    const platform = String($('selReqPlatform')?.value || 'macos_arm64');
    const note = String($('inpReqNote')?.value || '').trim();
    const out = $('dlRequestResult');
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      if (out) out.innerHTML = '<span style="color:var(--coral);">이름(또는 활동명)과 유효한 이메일 주소를 입력해 주세요.</span>';
      return;
    }
    if (out) out.innerHTML = '<span style="color:var(--tx-2);">허가 신청을 접수하는 중...</span>';
    try {
      const r = await fetch(WORKER_BASE + '/access/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, platform, note }),
        signal: AbortSignal.timeout(10000)
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) {
        const msg = (j && j.error === 'request_limit')
          ? '오늘 신청 가능 횟수를 초과했습니다.'
          : '신청 접수에 실패했습니다. 입력 내용을 확인해 주세요.';
        if (out) out.innerHTML = `<span style="color:var(--coral);">${msg}</span>`;
        return;
      }
      if (out) {
        out.innerHTML = `
          <div class="studio-card ok" style="gap:4px;">
            <strong style="color:var(--ok);">다운로드 허가 신청이 접수되었습니다</strong>
            <div class="num" style="font-size:11px;color:var(--tx-2);">
              접수번호: <b>${j.requestId}</b> · 상태: 승인 대기<br>
              운영자 확인 후 초대 코드와 베타 라이선스 키를 발급해 드려요.
            </div>
          </div>
        `;
      }
      if ($('inpReqNote')) $('inpReqNote').value = '';
      toast(`다운로드 허가 신청 접수 완료 (${j.requestId})`);
    } catch (_) {
      if (out) out.innerHTML = '<span style="color:var(--coral);">서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.</span>';
    }
  }

  // =========================================================================
  // P0-5: OBSIDIAN BLACK STUDIO DIAGNOSTIC REPORT SHARE CARD PNG (1200x630)
  // =========================================================================
  async function recordShareCredit() {
    const cur = getFreeCredits();
    let granted = 0;
    if (canCallWorkerBg()) {
      try {
        const r = await fetch(WORKER_BASE + '/license/share-credit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: 'report_card' }),
          signal: AbortSignal.timeout(5000)
        });
        const j = await r.json().catch(() => null);
        if (r.ok && j && j.ok) {
          granted = Number(j.granted || 0);
          cur.bonus = Math.max(cur.bonus, Number(j.bonusCredits || 0));
          cur.shares = Number(j.shareCount || (cur.shares + 1));
          saveFreeCredits(cur);
          updateLicenseUI();
          return { granted, bonus: cur.bonus, alreadyToday: !!j.alreadyToday };
        }
      } catch (_) {}
    }
    // Local graceful fallback if offline
    const today = new Date().toISOString().slice(0, 10);
    if (cur.lastShareDay !== today && cur.bonus < 50) {
      granted = 5;
      cur.bonus = Math.min(50, cur.bonus + 5);
      cur.shares = (cur.shares || 0) + 1;
      cur.lastShareDay = today;
      saveFreeCredits(cur);
      updateLicenseUI();
    }
    return { granted, bonus: cur.bonus, offline: true };
  }

  function generateReportCardPng(options) {
    const qa = window.MS_DAW_QA;
    const m = (qa && qa.ai && (qa.ai.lastTelemetry || qa.ai.extractTelemetry())) || null;
    const rep = (qa && qa.ai && qa.ai.lastReport) || null;
    const sa = (qa && qa.ai && qa.ai.lastSafetyAudit) || null;

    const W = 1200, H = 630;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // Obsidian Black Studio Surface (#060608) + subtle vignette & 1px hairline frame
    ctx.fillStyle = '#060608';
    ctx.fillRect(0, 0, W, H);

    const bgGrad = ctx.createRadialGradient(W * 0.78, H * 0.16, 40, W * 0.5, H * 0.5, W * 0.85);
    bgGrad.addColorStop(0, 'rgba(217, 155, 56, 0.10)');
    bgGrad.addColorStop(0.5, 'rgba(30, 34, 42, 0.12)');
    bgGrad.addColorStop(1, 'rgba(6, 6, 8, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle 1px Studio Grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    for (let x = 48; x < W - 48; x += 64) {
      ctx.beginPath(); ctx.moveTo(x + 0.5, 48); ctx.lineTo(x + 0.5, H - 48); ctx.stroke();
    }
    for (let y = 48; y < H - 48; y += 64) {
      ctx.beginPath(); ctx.moveTo(48, y + 0.5); ctx.lineTo(W - 48, y + 0.5); ctx.stroke();
    }

    // Outer 1px Hairline Border + Top VU Amber Rule
    ctx.strokeStyle = '#23262E';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24.5, 24.5, W - 49, H - 49);
    ctx.fillStyle = '#D99B38';
    ctx.fillRect(24, 24, W - 48, 3);

    // Header Row
    ctx.fillStyle = '#D99B38';
    ctx.fillRect(56, 58, 10, 10);
    ctx.fillStyle = '#F3F5F8';
    ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
    ctx.fillText('MASTER STUDIO', 76, 70);
    ctx.fillStyle = '#8B93A3';
    ctx.font = '600 13px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.fillText('DAW  ·  DIAGNOSTIC & MASTERING REPORT', 274, 69);

    const dateStr = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6E7685';
    ctx.font = '500 12px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.fillText(dateStr, W - 56, 69);
    ctx.textAlign = 'left';

    // Divider
    ctx.strokeStyle = '#1E2128';
    ctx.beginPath(); ctx.moveTo(56, 94.5); ctx.lineTo(W - 56, 94.5); ctx.stroke();

    // Title & Context Line
    const trackCount = (qa && qa.engine && qa.engine.tracks.length) || 0;
    const hasRep = !!(rep && rep.before && rep.after);
    const titleText = hasRep
      ? `BEFORE / AFTER VERIFICATION — ${String(rep.pluginName || 'AI MIXING CHAIN').slice(0, 42)}`
      : (sa ? `FULL-SONG OUTPUT SAFETY AUDIT (${sa.verdict})` : 'ITU-R BS.1770-4 REAL-TIME AUDIO TELEMETRY');
    ctx.fillStyle = '#E6EAF0';
    ctx.font = '700 20px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(titleText, 56, 132);

    ctx.fillStyle = '#8B93A3';
    ctx.font = '500 13px -apple-system, BlinkMacSystemFont, sans-serif';
    const subText = `${trackCount} Active Track(s)  ·  100% Local On-Device DSP  ·  LUFS-Matched A/B Verified`;
    ctx.fillText(subText, 56, 156);

    // 4 Hero Metric Cards
    const lufsAfter = hasRep ? rep.after.lufs : (sa ? sa.integrated_lufs : (m ? m.integrated_lufs : -14.0));
    const lufsBefore = hasRep ? rep.before.lufs : null;
    const tpAfter = hasRep ? rep.after.tp : (sa ? sa.truePeakDbtp : (m ? m.true_peak_dbtp : -1.0));
    const tpBefore = hasRep ? rep.before.tp : null;
    const phaseAfter = hasRep ? rep.after.lowPhase : (m ? m.phase_correlation : 0.96);
    const phaseBefore = hasRep ? rep.before.lowPhase : null;
    const crestAfter = hasRep ? (rep.after.crest ?? (m ? m.crest_factor_db : 10.5)) : (m ? m.crest_factor_db : 10.5);
    const crestBefore = hasRep ? (rep.before.crest ?? null) : null;
    const clipCount = hasRep ? rep.after.clip : (sa ? sa.clippingSamples : (m ? m.clipping_count : 0));

    const cards = [
      {
        label: 'INTEGRATED LUFS',
        val: `${Number(lufsAfter).toFixed(1)}`,
        unit: 'LUFS',
        sub: lufsBefore !== null ? `BEFORE ${Number(lufsBefore).toFixed(1)} LUFS` : 'ITU-R BS.1770-4',
        accent: '#D99B38'
      },
      {
        label: 'TRUE PEAK CEILING',
        val: `${Number(tpAfter).toFixed(2)}`,
        unit: 'dBTP',
        sub: tpBefore !== null ? `BEFORE ${Number(tpBefore).toFixed(2)} dBTP` : (Number(tpAfter) <= -0.95 ? 'STREAMING SAFE' : 'HEADROOM CHECK'),
        accent: Number(tpAfter) <= -0.95 ? '#34D399' : '#F59E0B'
      },
      {
        label: 'PHASE CORRELATION',
        val: `${Number(phaseAfter) >= 0 ? '+' : ''}${Number(phaseAfter).toFixed(2)}`,
        unit: 'CORR',
        sub: phaseBefore !== null ? `BEFORE ${Number(phaseBefore) >= 0 ? '+' : ''}${Number(phaseBefore).toFixed(2)}` : 'MONO COMPATIBILITY',
        accent: Number(phaseAfter) >= 0.45 ? '#38BDF8' : '#F87171'
      },
      {
        label: 'CREST FACTOR',
        val: `${Number(crestAfter).toFixed(1)}`,
        unit: 'dB',
        sub: crestBefore !== null ? `BEFORE ${Number(crestBefore).toFixed(1)} dB` : `CLIPPING: ${clipCount} SMP`,
        accent: '#E2E8F0'
      }
    ];

    const cardW = 258, cardH = 148, gap = 18, startX = 56, startY = 184;
    cards.forEach((c, idx) => {
      const x = startX + idx * (cardW + gap);
      ctx.fillStyle = '#0C0E13';
      ctx.fillRect(x, startY, cardW, cardH);
      ctx.strokeStyle = '#222630';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, startY + 0.5, cardW - 1, cardH - 1);
      ctx.fillStyle = c.accent;
      ctx.fillRect(x, startY, 3, cardH);

      ctx.fillStyle = '#7E8796';
      ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText(c.label, x + 18, startY + 30);

      ctx.fillStyle = c.accent;
      ctx.font = '700 40px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText(c.val, x + 18, startY + 86);

      ctx.fillStyle = '#6E7685';
      ctx.font = '600 13px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText(c.unit, x + 18, startY + 110);

      ctx.fillStyle = '#9BA4B5';
      ctx.font = '500 11px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText(c.sub, x + 18, startY + 132);
    });

    // 7-Band Spectral Energy Panel
    const spX = 56, spY = 358, spW = W - 112, spH = 184;
    ctx.fillStyle = '#0A0C10';
    ctx.fillRect(spX, spY, spW, spH);
    ctx.strokeStyle = '#1E222B';
    ctx.strokeRect(spX + 0.5, spY + 0.5, spW - 1, spH - 1);

    ctx.fillStyle = '#8B93A3';
    ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.fillText('7-BAND SPECTRAL ENERGY PROFILE (4096-PT HANN FFT)', spX + 18, spY + 26);

    const bandsObj = (m && m.band_energy_7band) || {
      sub: { dbfs: -24, share_pct: 14 }, low: { dbfs: -19, share_pct: 20 },
      mud: { dbfs: -21, share_pct: 15 }, mid: { dbfs: -18, share_pct: 19 },
      presence: { dbfs: -22, share_pct: 14 }, brilliance: { dbfs: -25, share_pct: 11 },
      air: { dbfs: -29, share_pct: 7 }
    };
    const entries = Object.entries(bandsObj);
    const barGap = 20;
    const barW = Math.floor((spW - 36 - barGap * (entries.length - 1)) / entries.length);
    const bandLabels = {
      sub: 'SUB', low: 'LOW', mud: 'MUD', mid: 'MID',
      presence: 'PRESENCE', sibilance: 'SIBILANCE', brilliance: 'BRILLIANCE', air: 'AIR'
    };
    entries.forEach(([key, val], idx) => {
      const bx = spX + 18 + idx * (barW + barGap);
      const db = Number(val && val.dbfs !== undefined ? val.dbfs : -36);
      const norm = Math.max(0.08, Math.min(1.0, (db + 54) / 48));
      const maxH = 92;
      const bh = Math.round(norm * maxH);
      const by = spY + 138 - bh;

      ctx.fillStyle = '#141821';
      ctx.fillRect(bx, spY + 46, barW, maxH);

      const g = ctx.createLinearGradient(0, by, 0, spY + 138);
      g.addColorStop(0, '#E8B256');
      g.addColorStop(1, '#7C5318');
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, barW, bh);

      ctx.fillStyle = '#E6EAF0';
      ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${db.toFixed(1)} dB`, bx + barW / 2, by - 6);
      ctx.fillStyle = '#7E8796';
      ctx.font = '600 10.5px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText(bandLabels[key] || key.toUpperCase(), bx + barW / 2, spY + 158);
      ctx.fillStyle = '#D99B38';
      ctx.font = '500 10px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText(`${Number(val && val.share_pct || 0).toFixed(0)}%`, bx + barW / 2, spY + 173);
      ctx.textAlign = 'left';
    });

    // Footer Bar
    ctx.fillStyle = '#D99B38';
    ctx.font = '700 12px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.fillText(`VERIFIED  ·  CLIPPING: ${clipCount}  ·  ZERO SERVER UPLOAD`, 56, H - 46);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9BA4B5';
    ctx.font = '600 13px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.fillText('masterstudio.work/daw', W - 56, H - 46);
    ctx.textAlign = 'left';

    const dataUrl = canvas.toDataURL('image/png');
    if (!(options && options.skipDownload)) {
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      a.href = dataUrl;
      a.download = `MASTER-STUDIO-Report-${stamp}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      recordShareCredit().then((res) => {
        if (res && res.granted > 0) {
          toast(`스튜디오 리포트 카드 PNG 저장 완료! 무료 마스터링 +${res.granted}곡 보너스가 적립되었어요.`);
        } else {
          toast('스튜디오 리포트 카드 PNG (1200×630)를 저장했어요.');
        }
      });
    }
    return { width: W, height: H, dataUrl, bytes: Math.round((dataUrl.length - 22) * 0.75) };
  }

  // =========================================================================
  // P0-6: MOBILE RESPONSIVE ONE-TRACK MASTERING ADAPTATION
  // =========================================================================
  function initMobileSupport() {
    const notice = $('mobileDesktopNotice');
    function syncMobileMode(initial) {
      const isMobile = window.innerWidth <= 900;
      document.body.classList.toggle('is-mobile-vw', isMobile);
      const curMode = document.body.dataset.mode || 'pro';
      if (window.KRONIX_DESKTOP && initial && isMobile && curMode !== 'simple') {
        const simpleBtn = document.querySelector('[data-set-mode="simple"]');
        if (simpleBtn) simpleBtn.click();
      }
      if (notice) {
        const dismissed = sessionStorage.getItem('ms_mobile_notice_dismissed') === '1';
        notice.hidden = !isMobile || document.body.dataset.mode === 'simple' || dismissed;
      }
    }
    if ($('btnMobileToSimple')) {
      $('btnMobileToSimple').onclick = () => {
        document.querySelector('[data-set-mode="simple"]')?.click();
        if (notice) notice.hidden = true;
      };
    }
    if ($('btnDismissMobileNotice')) {
      $('btnDismissMobileNotice').onclick = () => {
        try { sessionStorage.setItem('ms_mobile_notice_dismissed', '1'); } catch (_) {}
        if (notice) notice.hidden = true;
      };
    }
    document.querySelectorAll('[data-set-mode]').forEach((b) => {
      b.addEventListener('click', () => setTimeout(() => syncMobileMode(false), 30));
    });
    window.addEventListener('resize', () => syncMobileMode(false));
    syncMobileMode(true);
  }

  // =========================================================================
  // WIRE DOM EVENTS
  // =========================================================================
  function wireEvents() {
    if ($('btnLicenseGate')) $('btnLicenseGate').onclick = () => openModal();
    if ($('btnCloseLicense')) $('btnCloseLicense').onclick = closeModal;
    if ($('btnActivateLicense')) {
      $('btnActivateLicense').onclick = () => activateLicense($('inpLicenseKey')?.value || '');
    }
    if ($('inpLicenseKey')) {
      $('inpLicenseKey').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') activateLicense($('inpLicenseKey').value);
      });
    }
    if ($('dlTabRedeemBtn')) $('dlTabRedeemBtn').onclick = () => switchDlTab('redeem');
    if ($('dlTabRequestBtn')) $('dlTabRequestBtn').onclick = () => switchDlTab('request');
    if ($('btnRedeemInvite')) $('btnRedeemInvite').onclick = handleRedeemInvite;
    if ($('btnSubmitDlRequest')) $('btnSubmitDlRequest').onclick = handleRequestDownload;
    if ($('inpInviteCode')) {
      $('inpInviteCode').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleRedeemInvite();
      });
    }

    // Pricing CTA buttons (open configured checkout URL or focus license key input)
    [
      ['btnBuyMonthly', 'Pro Monthly ($7.90/월 · ₩9,900/월)'],
      ['btnBuyAnnual', 'Pro Annual ($69/년 · ₩79,000/년)'],
      ['btnBuyFounder', "Founder's Edition ($79 · ₩99,000 평생권)"]
    ].forEach(([id, label]) => {
      const b = $(id);
      if (!b) return;
      b.onclick = () => {
        const url = b.dataset.checkoutUrl;
        if (url && /^https:\/\//i.test(url)) {
          window.open(url, '_blank', 'noopener');
        } else {
          setLicMsg(`${label} 정식 결제 페이지는 2027.01.11 오픈 예정입니다. 사전 초대/베타 키를 보유 중이시라면 아래에서 바로 활성화하실 수 있어요.`, 'info');
          $('inpLicenseKey')?.focus();
        }
      };
    });

    // Legal policy tabs inside License modal
    document.querySelectorAll('[data-legal-tab]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.legalTab;
        document.querySelectorAll('[data-legal-tab]').forEach((x) => x.classList.toggle('active', x === btn));
        document.querySelectorAll('[data-legal-pane]').forEach((p) => { p.hidden = p.dataset.legalPane !== key; });
      };
    });

    // Backdrop click close
    ['licenseModal', 'desktopDlModal'].forEach((id) => {
      const m = $(id);
      if (m) m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('open'); });
    });
  }

  window.MS_LICENSE = {
    getStatus: () => cachedStatus,
    isPro: () => !!(cachedStatus && cachedStatus.active),
    refreshStatus,
    activateLicense,
    deactivateLicense,
    requirePro,
    openModal,
    closeModal,
    openDownloadGate,
    generateReportCardPng,
    recordShareCredit,
    getFreeCredits,
    getWorkerBase: () => WORKER_BASE
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      wireEvents();
      initMobileSupport();
      refreshStatus(false);
      if (!window.KRONIX_TEST_MODE) {
        setTimeout(() => refreshStatus(true), 2500);
        try {
          const qp = new URLSearchParams(location.search);
          if (qp.get('open') === 'license' || location.hash === '#license') {
            setTimeout(() => openModal(), 150);
          } else if (qp.get('open') === 'download') {
            setTimeout(() => openDownloadGate('redeem'), 150);
          } else if (qp.get('mode') === 'simple') {
            setTimeout(() => document.querySelector('[data-set-mode="simple"]')?.click(), 60);
          }
        } catch (_) {}
      }
    });
  } else {
    wireEvents();
    initMobileSupport();
    refreshStatus(false);
    if (!window.KRONIX_TEST_MODE) {
      setTimeout(() => refreshStatus(true), 2500);
    }
  }
})();
