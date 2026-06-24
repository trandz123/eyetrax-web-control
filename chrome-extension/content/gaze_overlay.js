/**
 * EyeTrax — Content Script
 * Giữa màn hình: nhìn nút + nháy mắt = blink-click
 * Giữa màn hình: nhìn vào nút đủ dwellTimeMs  = dwell-click (tự động)
 * Mép trên/dưới (~10%): nháy mắt = scroll
 * Mép trái/phải (~8%, PRO): nháy mắt = lùi/tiến trang
 * Confirm-click PRO: blink lần 1 = chọn (cam), blink lần 2 trong cửa sổ = click thật
 * Media Control PRO: thanh nổi ⏪ ⏯ ⏩ 🔇 — nhìn + blink/dwell để điều khiển video
 *
 * Settings được đọc từ chrome.storage.sync, đồng bộ realtime qua
 * chrome.storage.onChanged và message EYETRAX_SETTINGS.
 */

(function () {
  'use strict';

  if (window.__eyetraxInjected) return;
  window.__eyetraxInjected = true;

  const DOT_ID         = 'eyetrax-gaze-dot';
  const FPS_ID         = 'eyetrax-gaze-fps';
  const ZONE_TOP_ID    = 'eyetrax-zone-top';
  const ZONE_BOTTOM_ID = 'eyetrax-zone-bottom';
  const ZONE_LEFT_ID   = 'eyetrax-zone-left';
  const ZONE_RIGHT_ID  = 'eyetrax-zone-right';
  const TOAST_ID       = 'eyetrax-scroll-toast';
  const MEDIA_BAR_ID   = 'eyetrax-media-bar';
  const REST_OVERLAY_ID = 'eyetrax-rest-overlay';

  const HIT_DEBOUNCE_MS   = 80;
  const CLICK_COOLDOWN_MS = 500;
  const NAV_COOLDOWN_MS   = 1000;
  const AUTO_RESUME_MS    = 500;

  /** Defaults phải khớp với SETTINGS_DEFAULTS trong popup.js */
  const DEFAULTS = {
    clickEnabled:          true,
    showGazeDot:           true,
    scrollEnabled:         true,
    scrollShowZones:       true,
    zoneHeightRatio:       0.1,
    scrollStepPx:          160,   // legacy — bị override bởi scrollSpeedMultiplier
    scrollCooldownMs:      500,
    dwellTimeMs:           800,   // ms nhìn giữ để tự click
    gazeMoveSensitivity:   5,     // 1-10: 1=bám nhanh/rung, 10=mượt/trễ nhẹ
    scrollSpeedMultiplier: 3,     // 1-10: số lần scroll step mỗi lần nháy mắt
    clickMode:             'both', // 'blink' | 'dwell' | 'both'
    gazeDotSize:           22,    // px: đường kính con trỏ gaze
    soundEnabled:          false, // âm thanh xác nhận khi click/scroll
    gazeDotColor:          '#ef4444', // màu con trỏ gaze (hex)
    navEnabled:            false, // PRO: điều hướng lùi/tiến bằng mắt
    navZoneWidthRatio:     0.08,  // độ rộng vùng mép trái/phải
    autoPauseEnabled:      false, // tự tạm dừng khi không thấy mặt
    autoPauseDelayMs:      3000,  // ms không thấy mặt trước khi tự pause
    confirmClickEnabled:   false, // chống click nhầm: blink 1=chọn, blink 2=click thật
    confirmWindowMs:       1500,  // ms cửa sổ xác nhận (500–3000)
    eyeClosePauseEnabled:  false, // nhắm cả 2 mắt >= N giây → tạm dừng / tiếp tục
    eyeClosePauseMs:       2000,  // ms nhắm mắt để kích hoạt (1000–5000)
    mediaControlEnabled:   false, // PRO: thanh media nổi — điều khiển video bằng mắt
    eyeRestEnabled:        false, // nhắc nghỉ mắt 20-20-20
    eyeRestIntervalMin:    20,    // phút tracking trước khi nhắc (5–60)
    eyeRestDurationSec:    20,    // giây nghỉ mỗi lần (10–60)
  };

  let settings     = { ...DEFAULTS };
  let lastHighlighted = null;
  let lastGazeVp   = { x: 0, y: 0 };
  let smoothVp     = null;
  let lastZone     = 'center';
  let hitDebounce  = null;
  let hideTimer    = null;
  let frameCount   = 0;
  let wasBlinking  = false;
  let lastClickMs  = 0;
  let lastScrollMs = 0;
  let lastNavMs    = 0;
  let toastTimer   = null;

  // Dwell-click state
  let dwellTimer  = null;
  let dwellTarget = null;

  // Confirm-click state (chống click nhầm — blink 2 bước)
  let confirmTarget = null;  // element đang chờ xác nhận blink lần 2
  let confirmTimer  = null;  // timer tự hủy sau confirmWindowMs

  // Pause state
  let isPaused = false;
  let pauseSource = 'none'; // 'none' | 'manual' | 'auto' | 'gesture'
  let faceLostSince = null;
  let faceOkSince = null;

  // Eye-close pause state (nhắm mắt >= N giây)
  let eyesClosedSince     = null;  // timestamp bắt đầu nhắm liên tục
  let eyeCloseToastLastMs = 0;     // throttle cập nhật toast đếm ngược

  // Eye rest state (nhắc nghỉ mắt 20-20-20)
  let eyeRestTickHandle      = null;  // setInterval — đếm giây tracking tích cực
  let eyeRestActiveSeconds   = 0;     // giây đã tracking kể từ lần nghỉ cuối
  let eyeRestActive          = false; // đang hiển thị overlay nghỉ mắt
  let eyeRestCountdownHandle = null;  // setInterval cho countdown
  let eyeRestCountdownLeft   = 0;     // giây còn lại trong kỳ nghỉ

  // Dot color cache (tránh set style mỗi frame nếu không đổi)
  let _lastDotColor = null;

  /** Chuyển hex 6 ký tự → rgba(r,g,b,a) */
  function hexToRgba(hex, alpha) {
    const h = hex.replace('#', '');
    if (h.length !== 6) return `rgba(239,68,68,${alpha})`;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function applyDotColor(dot) {
    const color = settings.gazeDotColor ?? '#ef4444';
    if (color === _lastDotColor) return;
    _lastDotColor = color;
    dot.style.background  = hexToRgba(color, 0.82);
    dot.style.boxShadow   = `0 0 10px ${hexToRgba(color, 0.55)}`;
  }

  // Sound
  let _audioCtx = null;

  function _getAudioCtx() {
    if (!_audioCtx || _audioCtx.state === 'closed') {
      try { _audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {}
    }
    return _audioCtx;
  }

  /**
   * Phát âm thanh xác nhận ngắn qua Web Audio API.
   * type: 'click' (880Hz) | 'scroll' (520Hz) | 'nav' (660Hz) | 'confirm-select' (440Hz) | 'confirm-cancel' (260Hz)
   */
  function playGazeSound(type) {
    if (!settings.soundEnabled) return;
    const ctx = _getAudioCtx();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      const now = ctx.currentTime;
      if (type === 'click') {
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now);
        osc.stop(now + 0.09);
      } else if (type === 'nav') {
        osc.frequency.value = 660;
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.08);
      } else if (type === 'confirm-select') {
        // Âm "ding" nhẹ — báo hiệu bước 1 đã chọn, chờ xác nhận
        osc.frequency.value = 440;
        gain.gain.setValueAtTime(0.10, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (type === 'confirm-cancel') {
        osc.frequency.value = 260;
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.08);
      } else {
        osc.frequency.value = 520;
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.start(now);
        osc.stop(now + 0.06);
      }
    } catch (_) {}
  }

  // ----------------------------------------------------------------
  //  Computed helpers (đọc settings live mỗi lần gọi)
  // ----------------------------------------------------------------

  /**
   * EMA alpha cho làm mượt vị trí gaze.
   * gazeMoveSensitivity 1→10 : alpha 0.15→0.75
   * alpha cao = mượt hơn (hơi trễ), alpha thấp = nhanh hơn (có thể rung nhẹ)
   */
  function getSmoothAlpha() {
    const s = Math.max(1, Math.min(10, settings.gazeMoveSensitivity ?? 5));
    return 0.15 + (s - 1) * (0.60 / 9);
  }

  /**
   * Số pixel cuộn mỗi lần nháy mắt.
   * scrollSpeedMultiplier 1→10 : 55→550 px
   */
  function getScrollStep() {
    const m = Math.max(1, Math.min(10, settings.scrollSpeedMultiplier ?? 3));
    return Math.round(m * 55);
  }

  // ----------------------------------------------------------------
  //  Storage
  // ----------------------------------------------------------------

  function loadSettings(cb) {
    chrome.storage.sync.get(DEFAULTS, (stored) => {
      settings = { ...DEFAULTS, ...stored };
      applyZoneVisibility();
      if (cb) cb();
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const key of Object.keys(changes)) {
      if (key in DEFAULTS) settings[key] = changes[key].newValue;
    }
    applyZoneVisibility();
    // Tắt eye rest tick khi feature bị disable
    if ('eyeRestEnabled' in changes && !changes.eyeRestEnabled.newValue) {
      stopEyeRestTick();
    }
  });

  // ----------------------------------------------------------------
  //  DOM helpers
  // ----------------------------------------------------------------

  function ensure(id, tag = 'div') {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement(tag);
      el.id = id;
      el.setAttribute('aria-hidden', 'true');
      document.documentElement.appendChild(el);
    }
    return el;
  }

  function ensureScrollZones() {
    const top = ensure(ZONE_TOP_ID);
    top.className = 'eyetrax-scroll-zone eyetrax-scroll-zone-top';
    top.innerHTML = '<span>↑ Nháy mắt — cuộn lên</span>';

    const bottom = ensure(ZONE_BOTTOM_ID);
    bottom.className = 'eyetrax-scroll-zone eyetrax-scroll-zone-bottom';
    bottom.innerHTML = '<span>↓ Nháy mắt — cuộn xuống</span>';

    applyZoneVisibility();
  }

  function ensureNavZones() {
    const left = ensure(ZONE_LEFT_ID);
    left.className = 'eyetrax-nav-zone eyetrax-nav-zone-left';
    left.innerHTML = '<span>◀ Lùi</span>';

    const right = ensure(ZONE_RIGHT_ID);
    right.className = 'eyetrax-nav-zone eyetrax-nav-zone-right';
    right.innerHTML = '<span>Tiến ▶</span>';

    applyZoneVisibility();
  }

  function applyZoneVisibility() {
    const scrollShow = settings.scrollEnabled && settings.scrollShowZones;
    const vh = `${settings.zoneHeightRatio * 100}vh`;
    for (const id of [ZONE_TOP_ID, ZONE_BOTTOM_ID]) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.classList.toggle('eyetrax-zone-hidden', !scrollShow);
      el.style.height = vh;
    }

    const navShow = settings.navEnabled;
    const vw = `${(settings.navZoneWidthRatio ?? 0.08) * 100}vw`;
    for (const id of [ZONE_LEFT_ID, ZONE_RIGHT_ID]) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.classList.toggle('eyetrax-zone-hidden', !navShow);
      el.style.width = vw;
    }

    applyMediaBarVisibility();
  }

  function toViewport(sx, sy) {
    const chromeUI = window.outerHeight - window.innerHeight;
    return { x: sx - window.screenX, y: sy - window.screenY - chromeUI };
  }

  function getScrollZone(y) {
    const h    = window.innerHeight;
    const band = h * settings.zoneHeightRatio;
    if (y < band)      return 'top';
    if (y > h - band)  return 'bottom';
    return 'center';
  }

  /**
   * Xác định vùng tương tác khi nháy mắt.
   * Ưu tiên scroll trên/dưới, sau đó nav trái/phải (chỉ vùng giữa dọc).
   */
  function getInteractionZone(x, y) {
    const scrollZone = getScrollZone(y);
    if (settings.scrollEnabled && scrollZone !== 'center') {
      return scrollZone === 'top' ? 'scroll-top' : 'scroll-bottom';
    }

    if (settings.navEnabled) {
      const w = window.innerWidth;
      const band = w * (settings.navZoneWidthRatio ?? 0.08);
      if (x < band) return 'nav-left';
      if (x > w - band) return 'nav-right';
    }

    return 'center';
  }

  function updateZoneUi(zone) {
    lastZone = zone;
    const top    = document.getElementById(ZONE_TOP_ID);
    const bottom = document.getElementById(ZONE_BOTTOM_ID);
    const left   = document.getElementById(ZONE_LEFT_ID);
    const right  = document.getElementById(ZONE_RIGHT_ID);

    if (top)    top.classList.toggle('eyetrax-zone-active', zone === 'scroll-top');
    if (bottom) bottom.classList.toggle('eyetrax-zone-active', zone === 'scroll-bottom');
    if (left)   left.classList.toggle('eyetrax-zone-active', zone === 'nav-left');
    if (right)  right.classList.toggle('eyetrax-zone-active', zone === 'nav-right');
  }

  function showScrollToast(label) {
    const toast = ensure(TOAST_ID);
    toast.textContent = label;
    toast.classList.add('eyetrax-toast-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('eyetrax-toast-show'), 700);
  }

  function findInteractive(el) {
    if (!el || el === document.documentElement || el === document.body) return null;
    return el.closest(
      'a[href], button, input:not([type="hidden"]), select, textarea, label, ' +
      '[role="button"], [role="link"], [role="checkbox"], [tabindex]:not([tabindex="-1"])'
    );
  }

  function findScrollableAt(vx, vy) {
    const dot = document.getElementById(DOT_ID);
    const prevVis = dot ? dot.style.visibility : '';
    if (dot) dot.style.visibility = 'hidden';
    let node = document.elementFromPoint(vx, vy);
    if (dot) dot.style.visibility = prevVis;

    while (node && node !== document.documentElement) {
      const st = getComputedStyle(node);
      const oy = st.overflowY;
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
          node.scrollHeight > node.clientHeight + 4) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function canClick(el) {
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    const st = getComputedStyle(el);
    if (st.pointerEvents === 'none' || st.visibility === 'hidden' || st.display === 'none') {
      return false;
    }
    return Date.now() - lastClickMs >= CLICK_COOLDOWN_MS;
  }

  function canScroll() {
    if (!settings.scrollEnabled) return false;
    return Date.now() - lastScrollMs >= settings.scrollCooldownMs;
  }

  function canNav() {
    if (!settings.navEnabled) return false;
    return Date.now() - lastNavMs >= NAV_COOLDOWN_MS;
  }

  // ----------------------------------------------------------------
  //  Auto pause khi rời mặt
  // ----------------------------------------------------------------

  function resetFacePresenceTimers() {
    faceLostSince = null;
    faceOkSince = null;
  }

  function triggerAutoPause() {
    if (pauseSource !== 'none') return;
    pauseSource = 'auto';
    isPaused = true;
    hideOverlay();
    showScrollToast('⏸ Tự tạm dừng — không thấy mặt');
    chrome.runtime.sendMessage({ type: 'EYETRAX_AUTO_PAUSE' }).catch(() => {});
    console.log('[EyeTrax] auto-pause — face lost');
  }

  function triggerAutoResume() {
    if (pauseSource !== 'auto') return;
    pauseSource = 'none';
    isPaused = false;
    resetFacePresenceTimers();
    showScrollToast('▶ Tự tiếp tục — đã thấy mặt');
    chrome.runtime.sendMessage({ type: 'EYETRAX_AUTO_RESUME' }).catch(() => {});
    console.log('[EyeTrax] auto-resume — face detected');
  }

  function handleFacePresence(gaze) {
    if (!settings.autoPauseEnabled) return;

    const faceOk = gaze.face_ok !== false;

    if (faceOk) {
      faceLostSince = null;
      if (pauseSource === 'auto') {
        if (!faceOkSince) faceOkSince = Date.now();
        if (Date.now() - faceOkSince >= AUTO_RESUME_MS) {
          triggerAutoResume();
        }
      } else {
        faceOkSince = null;
      }
      return;
    }

    faceOkSince = null;
    if (pauseSource === 'manual') return;

    if (!faceLostSince) faceLostSince = Date.now();
    const delay = Math.max(1000, settings.autoPauseDelayMs ?? 3000);
    if (Date.now() - faceLostSince >= delay) {
      triggerAutoPause();
    }
  }

  // ----------------------------------------------------------------
  //  Media Control (PRO) — thanh nổi điều khiển video
  // ----------------------------------------------------------------

  /** Tìm phần tử <video> đang hiển thị trên trang. */
  function findPageVideo() {
    const vids = Array.from(document.querySelectorAll('video'));
    return vids.find(v => v.offsetWidth > 0 && v.offsetHeight > 0 && !v.error) ?? null;
  }

  /**
   * Thực hiện hành động media và hiển thị toast phản hồi.
   * action: 'playpause' | 'backward' | 'forward' | 'mute'
   */
  function performMediaAction(action) {
    const video = findPageVideo();
    let toastText = '';

    if (action === 'playpause') {
      if (video) {
        if (video.paused || video.ended) { video.play().catch(() => {}); toastText = '▶ Đang phát'; }
        else { video.pause(); toastText = '⏸ Đã tạm dừng'; }
      } else {
        // Fallback: phím K (YouTube) hoặc Space
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keyup',  { key: 'k', code: 'KeyK', bubbles: true }));
        toastText = '⏯ Play / Pause';
      }
    } else if (action === 'backward') {
      if (video) {
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true }));
      }
      toastText = '⏪ -10 giây';
    } else if (action === 'forward') {
      if (video) {
        video.currentTime = Math.min(isFinite(video.duration) ? video.duration : 0, video.currentTime + 10);
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }));
      }
      toastText = '⏩ +10 giây';
    } else if (action === 'mute') {
      if (video) {
        video.muted = !video.muted;
        toastText = video.muted ? '🔇 Đã tắt tiếng' : '🔊 Đã bật tiếng';
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true }));
        toastText = '🔇 Tắt / Bật tiếng';
      }
    }

    if (toastText) showScrollToast(toastText);
    playGazeSound('click');
    console.log('[EyeTrax] media-action:', action, video ? `video@${Math.round(video?.currentTime ?? 0)}s` : '(no video)');
  }

  /** Tạo / cập nhật thanh media control nổi. */
  function ensureMediaBar() {
    let bar = document.getElementById(MEDIA_BAR_ID);
    if (bar) { applyMediaBarVisibility(); return bar; }

    bar = document.createElement('div');
    bar.id = MEDIA_BAR_ID;
    bar.setAttribute('aria-hidden', 'true');

    const BUTTONS = [
      { action: 'backward',  emoji: '⏪', lbl: '-10s'      },
      { action: 'playpause', emoji: '⏯',  lbl: 'Play/Pause' },
      { action: 'forward',   emoji: '⏩',  lbl: '+10s'      },
      { action: 'mute',      emoji: '🔇',  lbl: 'Tiếng'     },
    ];

    for (const { action, emoji, lbl } of BUTTONS) {
      const btn = document.createElement('button');
      btn.className = 'eyetrax-media-btn';
      btn.dataset.eyetraxMedia = action;
      btn.tabIndex = 0;
      btn.innerHTML =
        `<span class="eyetrax-media-emoji">${emoji}</span>` +
        `<span class="eyetrax-media-lbl">${lbl}</span>`;
      btn.addEventListener('click', () => performMediaAction(action));
      bar.appendChild(btn);
    }

    document.documentElement.appendChild(bar);
    applyMediaBarVisibility();
    return bar;
  }

  /** Hiện/ẩn thanh media theo settings. */
  function applyMediaBarVisibility() {
    const bar = document.getElementById(MEDIA_BAR_ID);
    if (!bar) return;
    bar.classList.toggle('eyetrax-media-visible', settings.mediaControlEnabled === true);
  }

  // ----------------------------------------------------------------
  //  Eye Rest Reminder (nhắc nghỉ mắt 20-20-20)
  // ----------------------------------------------------------------

  /** Tạo overlay nghỉ mắt nếu chưa có. */
  function ensureRestOverlay() {
    let el = document.getElementById(REST_OVERLAY_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = REST_OVERLAY_ID;
    el.innerHTML = `
      <div class="eyetrax-rest-card">
        <span class="eyetrax-rest-icon">👁️</span>
        <div class="eyetrax-rest-title">Nghỉ mắt một chút!</div>
        <div class="eyetrax-rest-tip">Nhìn ra xa khoảng 6 mét<br>hoặc nhắm mắt thư giãn</div>
        <div class="eyetrax-rest-countdown">20</div>
        <div class="eyetrax-rest-progress">
          <div class="eyetrax-rest-progress-bar"></div>
        </div>
        <span class="eyetrax-rest-skip" id="eyetrax-rest-skip-btn">Bỏ qua</span>
      </div>
    `;
    document.documentElement.appendChild(el);
    document.getElementById('eyetrax-rest-skip-btn')
      ?.addEventListener('click', () => endEyeRest());
    return el;
  }

  /** Cập nhật số đếm và thanh tiến trình trên overlay. */
  function updateRestOverlay(remaining, total) {
    const overlay = document.getElementById(REST_OVERLAY_ID);
    if (!overlay) return;
    const countEl = overlay.querySelector('.eyetrax-rest-countdown');
    const barEl   = overlay.querySelector('.eyetrax-rest-progress-bar');
    if (countEl) countEl.textContent = Math.max(0, remaining);
    if (barEl)   barEl.style.width   = `${Math.max(0, (remaining / total) * 100)}%`;
  }

  /** Bắt đầu tick đếm giây tracking tích cực. */
  function startEyeRestTick() {
    if (!settings.eyeRestEnabled) return;
    if (eyeRestTickHandle) return; // đang chạy rồi
    eyeRestTickHandle = setInterval(() => {
      if (isPaused || eyeRestActive) return; // không đếm khi pause hoặc đang nghỉ
      eyeRestActiveSeconds++;
      const threshold = Math.max(1, settings.eyeRestIntervalMin ?? 20) * 60;
      if (eyeRestActiveSeconds >= threshold) {
        eyeRestActiveSeconds = 0;
        triggerEyeRest();
      }
    }, 1000);
    console.log('[EyeTrax] eye-rest tick started, interval=',
      settings.eyeRestIntervalMin ?? 20, 'min');
  }

  /** Dừng tick (khi tracking stop hoặc feature tắt). */
  function stopEyeRestTick() {
    clearInterval(eyeRestTickHandle);
    eyeRestTickHandle = null;
    eyeRestActiveSeconds = 0;
    if (eyeRestActive) endEyeRest();
  }

  /** Kích hoạt overlay nghỉ mắt và đếm ngược. */
  function triggerEyeRest() {
    if (eyeRestActive) return;
    eyeRestActive = true;
    const duration = Math.max(5, settings.eyeRestDurationSec ?? 20);
    eyeRestCountdownLeft = duration;

    const overlay = ensureRestOverlay();
    updateRestOverlay(duration, duration);
    overlay.classList.add('eyetrax-rest-visible');

    // Tạm dừng tracking trong kỳ nghỉ
    isPaused = true;
    pauseSource = 'rest';
    hideOverlay(); // ẩn dot + highlight, nhưng overlay rest vẫn còn

    playGazeSound('confirm-select');
    console.log('[EyeTrax] eye-rest: START, duration=', duration, 's');

    eyeRestCountdownHandle = setInterval(() => {
      eyeRestCountdownLeft = Math.max(0, eyeRestCountdownLeft - 1);
      updateRestOverlay(eyeRestCountdownLeft, duration);
      if (eyeRestCountdownLeft <= 0) endEyeRest();
    }, 1000);
  }

  /** Kết thúc kỳ nghỉ, resume tracking, reset timer. */
  function endEyeRest() {
    clearInterval(eyeRestCountdownHandle);
    eyeRestCountdownHandle = null;
    eyeRestActive = false;

    const overlay = document.getElementById(REST_OVERLAY_ID);
    if (overlay) overlay.classList.remove('eyetrax-rest-visible');

    // Resume tracking nếu đang pause bởi rest
    if (pauseSource === 'rest') {
      isPaused = false;
      pauseSource = 'none';
      resetFacePresenceTimers();
    }

    showScrollToast('✅ Nghỉ mắt xong! Tiếp tục theo dõi');
    console.log('[EyeTrax] eye-rest: END');
  }

  // ----------------------------------------------------------------
  //  Eye-close pause (nhắm mắt >= N giây → pause / resume)
  // ----------------------------------------------------------------

  /**
   * Gọi mỗi frame. Phát hiện nhắm mắt liên tục >= eyeClosePauseMs.
   * - Không có mặt (face_ok=false): bỏ qua, reset đếm.
   * - Nhắm mắt thường (<= 0.5s): không hiện toast (tránh nhiễu).
   * - Nhắm >= 0.5s: hiện đếm ngược.
   * - Nhắm >= eyeClosePauseMs: toggle pause/resume.
   */
  function handleEyeClosePause(blink, faceOk) {
    if (!settings.eyeClosePauseEnabled) {
      eyesClosedSince = null;
      return;
    }

    // Không detect khi mặt không thấy (tránh xung đột auto-pause)
    if (faceOk === false) {
      eyesClosedSince = null;
      eyeCloseToastLastMs = 0;
      return;
    }

    const threshold = Math.max(1000, settings.eyeClosePauseMs ?? 2000);
    const now = Date.now();

    if (!blink) {
      // Mắt mở → reset đếm
      eyesClosedSince = null;
      eyeCloseToastLastMs = 0;
      return;
    }

    // Mắt đang nhắm
    if (!eyesClosedSince) {
      eyesClosedSince = now;
      return;
    }

    const held = now - eyesClosedSince;

    // Hiện đếm ngược sau 0.5s (tránh nhiễu với chớp mắt tự nhiên)
    if (held >= 500 && now - eyeCloseToastLastMs > 150) {
      eyeCloseToastLastMs = now;
      const remaining = Math.max(0, ((threshold - held) / 1000)).toFixed(1);
      const toast = ensure(TOAST_ID);
      toast.className = '';
      toast.classList.add('eyetrax-toast-show', 'eyetrax-toast-eye-close');
      if (!isPaused) {
        toast.textContent = `😑 Đang nhắm… ${remaining}s → tạm dừng`;
      } else if (pauseSource === 'gesture') {
        toast.textContent = `😑 Đang nhắm… ${remaining}s → tiếp tục`;
      }
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toast.classList.remove('eyetrax-toast-show', 'eyetrax-toast-eye-close');
      }, 400);
    }

    // Đã đủ ngưỡng → kích hoạt
    if (held >= threshold) {
      eyesClosedSince = null; // reset ngay, tránh trigger liên tục
      eyeCloseToastLastMs = 0;

      if (!isPaused) {
        // Đang chạy → pause bằng cử chỉ
        isPaused = true;
        pauseSource = 'gesture';
        hideOverlay();
        const toast = ensure(TOAST_ID);
        toast.className = '';
        toast.classList.add('eyetrax-toast-show', 'eyetrax-toast-eye-close');
        toast.textContent = '⏸ Đã tạm dừng — nhắm mắt để tiếp tục';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('eyetrax-toast-show', 'eyetrax-toast-eye-close'), 2500);
        chrome.runtime.sendMessage({ type: 'EYETRAX_GESTURE_PAUSE' }).catch(() => {});
        console.log('[EyeTrax] eye-close: PAUSE');
      } else if (pauseSource === 'gesture') {
        // Đang pause bởi cử chỉ → resume
        isPaused = false;
        pauseSource = 'none';
        resetFacePresenceTimers();
        const toast = ensure(TOAST_ID);
        toast.className = '';
        toast.classList.add('eyetrax-toast-show', 'eyetrax-toast-eye-close');
        toast.textContent = '▶ Đã tiếp tục — EyeTrax hoạt động';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('eyetrax-toast-show', 'eyetrax-toast-eye-close'), 2000);
        chrome.runtime.sendMessage({ type: 'EYETRAX_GESTURE_RESUME' }).catch(() => {});
        console.log('[EyeTrax] eye-close: RESUME');
      }
      // Nếu pauseSource là 'manual' hoặc 'auto' → không override pause đó
    }
  }

  // ----------------------------------------------------------------
  //  Confirm-click (chống click nhầm)
  // ----------------------------------------------------------------

  /**
   * Hủy trạng thái đang chờ xác nhận — không click.
   * silent=true: không phát âm / không toast (dùng khi chuyển sang confirm mới).
   */
  function clearConfirm(silent) {
    clearTimeout(confirmTimer);
    confirmTimer = null;
    if (confirmTarget) {
      confirmTarget.classList.remove('eyetrax-confirm-pending');
      confirmTarget.style.removeProperty('--eyetrax-confirm-ms');
      if (!silent) playGazeSound('confirm-cancel');
      confirmTarget = null;
    }
  }

  /**
   * Bắt đầu chờ xác nhận trên phần tử el.
   * Blink tiếp theo trong confirmWindowMs → click thật.
   */
  function startConfirm(el) {
    if (confirmTarget === el) return; // đang chờ cùng element, giữ nguyên
    clearConfirm(true);              // hủy confirm cũ (im lặng, bắt đầu mới)
    const ms = Math.max(500, settings.confirmWindowMs ?? 1500);
    confirmTarget = el;
    el.style.setProperty('--eyetrax-confirm-ms', `${ms}ms`);
    el.classList.add('eyetrax-confirm-pending');
    playGazeSound('confirm-select');

    // Hiển thị toast chờ xác nhận
    const toast = ensure(TOAST_ID);
    toast.className = '';
    toast.classList.add('eyetrax-toast-show', 'eyetrax-toast-confirm');
    toast.textContent = '👁 Nháy mắt lần nữa để xác nhận';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('eyetrax-toast-show', 'eyetrax-toast-confirm'), ms + 200);

    confirmTimer = setTimeout(() => {
      clearConfirm(false);
      console.log('[EyeTrax] confirm-click timeout — hủy');
    }, ms);
  }

  // ----------------------------------------------------------------
  //  Dwell-click
  // ----------------------------------------------------------------

  function cancelDwell() {
    clearTimeout(dwellTimer);
    dwellTimer = null;
    if (dwellTarget) {
      dwellTarget.classList.remove('eyetrax-dwelling');
      dwellTarget.style.removeProperty('--eyetrax-dwell-ms');
      dwellTarget = null;
    }
  }

  /**
   * Bắt đầu đếm ngược dwell cho phần tử el.
   * Nếu đang đếm cho cùng el → không làm gì (giữ nguyên bộ đếm).
   * Nếu khác el → hủy bộ đếm cũ, bắt đầu bộ mới.
   */
  function startDwell(el) {
    if (dwellTarget === el) return;
    cancelDwell();
    // Chỉ chạy dwell nếu mode là 'dwell' hoặc 'both'
    if (!settings.clickEnabled) return;
    if (settings.clickMode === 'blink') return;

    const ms = Math.max(200, settings.dwellTimeMs ?? 800);
    dwellTarget = el;
    el.style.setProperty('--eyetrax-dwell-ms', `${ms}ms`);
    el.classList.add('eyetrax-dwelling');

    dwellTimer = setTimeout(() => {
      const target = dwellTarget;
      cancelDwell();
      if (target) {
        activateTarget(target, lastGazeVp.x, lastGazeVp.y);
        console.log('[EyeTrax] dwell-click', target.tagName,
          target.id || target.className?.toString?.().slice(0, 40));
      }
    }, ms);
  }

  // ----------------------------------------------------------------
  //  Highlight & click
  // ----------------------------------------------------------------

  function clearHighlight() {
    cancelDwell();
    // Hủy confirm nếu gaze rời khỏi element đang pending (có thể là gaze drift)
    // Chỉ hủy nếu confirmTarget khác lastHighlighted — tức là gaze chuyển hẳn
    if (confirmTarget && confirmTarget !== lastHighlighted) {
      clearConfirm(false);
    }
    if (lastHighlighted) {
      lastHighlighted.classList.remove('eyetrax-focus', 'eyetrax-dwell-active');
      lastHighlighted = null;
    }
  }

  function performScroll(zone) {
    if (!canScroll()) return;

    const step  = getScrollStep();
    const delta = zone === 'top' ? -step : step;
    const target = findScrollableAt(lastGazeVp.x, lastGazeVp.y);

    lastScrollMs = Date.now();
    if (target) {
      target.scrollBy({ top: delta, behavior: 'smooth' });
    } else {
      window.scrollBy({ top: delta, behavior: 'smooth' });
    }

    const label = zone === 'top' ? '↑ Cuộn lên' : '↓ Cuộn xuống';
    showScrollToast(label);
    playGazeSound('scroll');
    console.log('[EyeTrax] blink-scroll', zone, `step=${step}px`,
      target?.id || target?.className || 'window');
  }

  function performNav(direction) {
    if (!canNav()) return;

    lastNavMs = Date.now();

    if (direction === 'back') {
      window.history.back();
      showScrollToast('◀ Quay lại trang trước');
      console.log('[EyeTrax] nav-back');
    } else {
      window.history.forward();
      showScrollToast('▶ Tiến trang');
      console.log('[EyeTrax] nav-forward');
    }

    playGazeSound('nav');
  }

  function runHitTest(vx, vy) {
    lastGazeVp = { x: vx, y: vy };
    const zone = getInteractionZone(vx, vy);
    updateZoneUi(zone);

    if (zone === 'scroll-top' || zone === 'scroll-bottom' ||
        zone === 'nav-left' || zone === 'nav-right') {
      clearHighlight();
      return;
    }

    const dot = document.getElementById(DOT_ID);
    const prevVis = dot ? dot.style.visibility : '';
    if (dot) dot.style.visibility = 'hidden';

    const el = document.elementFromPoint(vx, vy);
    if (dot) dot.style.visibility = prevVis;

    const target = findInteractive(el);
    if (!target) {
      clearHighlight();
      return;
    }

    if (target !== lastHighlighted) {
      if (lastHighlighted) {
        lastHighlighted.classList.remove('eyetrax-focus', 'eyetrax-dwell-active');
      }
      target.classList.add('eyetrax-focus');
      lastHighlighted = target;
    }

    // Bắt đầu đếm dwell — nếu cùng element thì giữ nguyên bộ đếm
    startDwell(target);
  }

  function activateTarget(el, vx, vy) {
    if (!canClick(el)) return;

    if (el.tagName === 'LABEL' && el.htmlFor) {
      const linked = document.getElementById(el.htmlFor);
      if (linked) {
        activateTarget(linked, vx, vy);
        return;
      }
    }

    lastClickMs = Date.now();
    playGazeSound('click');
    el.classList.add('eyetrax-dwell-active');
    setTimeout(() => el.classList.remove('eyetrax-dwell-active'), 400);

    try {
      if (typeof el.focus === 'function') el.focus({ preventScroll: true });
    } catch (_) {}

    if (typeof el.click === 'function') {
      el.click();
    } else {
      const opts = { bubbles: true, cancelable: true, view: window, clientX: vx, clientY: vy, button: 0 };
      for (const type of ['mousedown', 'mouseup', 'click']) {
        el.dispatchEvent(new MouseEvent(type, opts));
      }
    }
  }

  function onBlinkAction() {
    const zone = getInteractionZone(lastGazeVp.x, lastGazeVp.y);

    // Scroll / nav không bị ảnh hưởng bởi confirm-click
    if (zone === 'scroll-top' || zone === 'scroll-bottom') {
      clearConfirm(true); // scroll hủy confirm im lặng
      performScroll(zone === 'scroll-top' ? 'top' : 'bottom');
      return;
    }

    if (zone === 'nav-left' || zone === 'nav-right') {
      clearConfirm(true);
      performNav(zone === 'nav-left' ? 'back' : 'forward');
      return;
    }

    // Chỉ blink-click nếu mode là 'blink' hoặc 'both'
    if (!settings.clickEnabled || settings.clickMode === 'dwell') return;
    if (!lastHighlighted) return;

    if (settings.confirmClickEnabled) {
      // --- Chế độ xác nhận 2 bước ---
      if (confirmTarget === lastHighlighted) {
        // Blink lần 2 trên cùng element → click thật
        clearConfirm(true);
        cancelDwell();
        activateTarget(lastHighlighted, lastGazeVp.x, lastGazeVp.y);
        console.log('[EyeTrax] confirm-click CONFIRMED', lastHighlighted.tagName,
          lastHighlighted.id || lastHighlighted.className?.toString?.().slice(0, 40));
      } else {
        // Blink lần 1 → bắt đầu chờ xác nhận
        cancelDwell();
        startConfirm(lastHighlighted);
        console.log('[EyeTrax] confirm-click SELECT', lastHighlighted.tagName,
          lastHighlighted.id || lastHighlighted.className?.toString?.().slice(0, 40));
      }
    } else {
      // --- Chế độ bình thường (1 bước) ---
      cancelDwell();
      activateTarget(lastHighlighted, lastGazeVp.x, lastGazeVp.y);
      console.log('[EyeTrax] blink-click', lastHighlighted.tagName,
        lastHighlighted.id || lastHighlighted.className?.toString?.().slice(0, 40));
    }
  }

  // ----------------------------------------------------------------
  //  Gaze frame
  // ----------------------------------------------------------------

  function showGaze(gaze) {
    handleFacePresence(gaze);
    handleEyeClosePause(gaze.blink, gaze.face_ok); // phải trước isPaused check để resume hoạt động
    startEyeRestTick(); // khởi động tick lần đầu tiên nhận gaze (idempotent)
    if (isPaused) return;

    const dot = ensure(DOT_ID);
    const fps = ensure(FPS_ID);

    frameCount++;
    if (frameCount <= 3) {
      console.log('[EyeTrax] gaze frame', frameCount, gaze);
    }

    document.dispatchEvent(new CustomEvent('eyetrax:gaze', { bubbles: true, detail: gaze }));

    if (gaze.blink) {
      if (gaze.face_ok === false) {
        wasBlinking = true;
        return;
      }
      if (!wasBlinking) onBlinkAction();
      wasBlinking = true;

      if (settings.showGazeDot) {
        dot.classList.add('eyetrax-blink');
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => dot.classList.add('eyetrax-hidden'), 200);
      }
      fps.textContent = '';
      return;
    }

    wasBlinking = false;
    clearTimeout(hideTimer);

    const { x, y } = toViewport(gaze.x, gaze.y);
    if (!smoothVp) {
      smoothVp = { x, y };
    } else {
      const a = getSmoothAlpha();
      smoothVp.x = a * smoothVp.x + (1 - a) * x;
      smoothVp.y = a * smoothVp.y + (1 - a) * y;
    }

    if (settings.showGazeDot) {
      const sz = `${settings.gazeDotSize ?? 22}px`;
      dot.style.width  = sz;
      dot.style.height = sz;
      applyDotColor(dot);
      dot.classList.remove('eyetrax-hidden', 'eyetrax-blink');
      dot.style.left = smoothVp.x + 'px';
      dot.style.top  = smoothVp.y + 'px';
      fps.textContent = gaze.fps ? `${Math.round(gaze.fps)} fps` : '';
      fps.style.left = (smoothVp.x + 16) + 'px';
      fps.style.top  = (smoothVp.y - 20) + 'px';
    } else {
      dot.classList.add('eyetrax-hidden');
      fps.textContent = '';
    }

    clearTimeout(hitDebounce);
    hitDebounce = setTimeout(() => runHitTest(smoothVp.x, smoothVp.y), HIT_DEBOUNCE_MS);
  }

  function hideOverlay() {
    smoothVp = null;
    cancelDwell();
    clearConfirm(true); // dừng tracking → hủy confirm im lặng
    clearHighlight();
    wasBlinking = false;
    eyesClosedSince = null;    // reset eye-close countdown
    eyeCloseToastLastMs = 0;
    resetFacePresenceTimers();
    // Không stopEyeRestTick() ở đây vì hideOverlay gọi khi tạm dừng (pause)
    // Tick vẫn chạy nhưng không đếm khi isPaused=true
    clearTimeout(hitDebounce);
    clearTimeout(hideTimer);
    const dot = document.getElementById(DOT_ID);
    if (dot) dot.classList.add('eyetrax-hidden');
    const fpsEl = document.getElementById(FPS_ID);
    if (fpsEl) fpsEl.textContent = '';
    for (const id of [ZONE_TOP_ID, ZONE_BOTTOM_ID, ZONE_LEFT_ID, ZONE_RIGHT_ID]) {
      const el = document.getElementById(id);
      if (el) el.classList.remove('eyetrax-zone-active');
    }
  }

  // ----------------------------------------------------------------
  //  Message handler
  // ----------------------------------------------------------------

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'EYETRAX_GAZE')     showGaze(msg.gaze);
    if (msg.type === 'EYETRAX_STOP') {
      isPaused = false;
      pauseSource = 'none';
      stopEyeRestTick();
      hideOverlay();
    }
    if (msg.type === 'EYETRAX_SETTINGS') {
      settings = { ...settings, ...msg.settings };
      _lastDotColor = null; // force re-apply color
      applyZoneVisibility(); // cũng gọi applyMediaBarVisibility() bên trong
      ensureMediaBar();      // tạo bar nếu chưa có
    }
    if (msg.type === 'EYETRAX_PAUSE') {
      isPaused = true;
      pauseSource = msg.source === 'manual' ? 'manual' : 'auto';
      resetFacePresenceTimers();
      hideOverlay();
    }
    if (msg.type === 'EYETRAX_RESUME') {
      isPaused = false;
      pauseSource = 'none';
      resetFacePresenceTimers();
    }
  });

  loadSettings(() => {
    ensure(DOT_ID);
    ensure(FPS_ID);
    ensureScrollZones();
    ensureNavZones();
    ensure(TOAST_ID);
    ensureMediaBar();
  });
})();
