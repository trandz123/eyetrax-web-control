/**
 * EyeTrax Popup — v0.4 Redesigned
 *
 * Kiến trúc: State-driven UI với 3 tab và onboarding wizard.
 * API endpoints / logic backend KHÔNG thay đổi.
 */

'use strict';

const API = 'http://127.0.0.1:8765';

// ================================================================
//  Settings defaults (phải khớp với content script)
// ================================================================
const SETTINGS_DEFAULTS = {
  scrollEnabled: true,
  scrollShowZones: false,
  clickEnabled: true,
  showGazeDot: true,
  dwellTimeMs: 800,
  gazeMoveSensitivity: 5,
  scrollSpeedMultiplier: 3,
  zoneHeightRatio: 0.1,    // 0.05–0.25: độ rộng vùng scroll mép màn hình
  clickMode: 'both',       // 'blink' | 'dwell' | 'both'
  gazeDotSize: 22,         // px: kích thước con trỏ gaze
  soundEnabled: false,     // âm thanh xác nhận khi click/scroll
  gazeDotColor: '#ef4444', // màu con trỏ gaze (hex)
  navEnabled: false,       // PRO: điều hướng lùi/tiến bằng mắt
  navZoneWidthRatio: 0.08, // độ rộng vùng mép trái/phải (8%)
  autoPauseEnabled: false, // tự tạm dừng khi không thấy mặt
  autoPauseDelayMs: 3000,  // ms không thấy mặt trước khi tự pause
  confirmClickEnabled: false, // chống click nhầm: blink 1=chọn, blink 2=click thật
  confirmWindowMs: 1500,      // ms cửa sổ xác nhận (500–3000)
  eyeClosePauseEnabled: false, // nhắm cả 2 mắt >= N giây → tạm dừng / tiếp tục
  eyeClosePauseMs: 2000,       // ms nhắm mắt để kích hoạt (1000–5000)
  mediaControlEnabled: false,  // PRO: thanh media nổi ⏪ ⏯ ⏩ 🔇
  eyeRestEnabled: false,        // nhắc nghỉ mắt 20-20-20
  eyeRestIntervalMin: 20,       // phút tracking trước khi nhắc (5–60)
  eyeRestDurationSec: 20,       // giây nghỉ mỗi lần (10–60)
};

// ================================================================
//  Application State
// ================================================================
const state = {
  // Connectivity
  serverConnected: false,
  // Per-session setup
  cameraReady: false,
  modelReady: false,
  calibrationReady: false,  // model_loaded từ /health
  activeProfile: null,
  isTracking: false,
  // Health raw data
  mode: 'idle',       // 'idle' | 'first_time' | 'returning'
  phase: 'idle',
  setup: {},          // { camera_ok, posture_ok, calibrated_ok, accuracy_ok }
  rawHealth: {},
  // UI state
  isLoading: false,
  isPaused: false,
  autoPaused: false,
  activeTab: 'control',
  // Onboarding
  onboarding: {
    active: false,
    steps: [],         // filtered ONBOARDING_STEPS cho mode hiện tại
    currentIdx: 0,     // index trong onboarding.steps
    doneIds: [],       // id của các bước đã hoàn thành
    loading: false,
    error: null,
    success: null,
  },
  // Profile list
  profiles: [],
  // Debug
  debugMode: false,
  debugSettings: { ...SETTINGS_DEFAULTS },
  // Realtime gaze data từ WebSocket (cập nhật ~5fps qua EYETRAX_GAZE_DEBUG)
  rt: { fps: null, x: null, y: null, blink: false, faceOk: true, ts: 0 },
};

// ================================================================
//  Onboarding step definitions
//  (endpoint / healthKey giữ nguyên theo API backend)
// ================================================================
const ONBOARDING_STEPS = [
  {
    id: 'camera',
    icon: '📷',
    title: 'Kiểm tra camera',
    desc: 'Hệ thống sẽ kiểm tra webcam và quyền truy cập camera. Một cửa sổ nhỏ có thể hiện lên trên màn hình.',
    btn: 'Kiểm tra camera',
    endpoint: '/tracking/step/camera',
    healthKey: 'camera_ok',
    timeout: 30_000,
  },
  {
    id: 'posture',
    icon: '🧍',
    title: 'Căn chỉnh khuôn mặt',
    desc: 'Ngồi thẳng, giữ khuôn mặt trong khung hình và nhìn vào giữa màn hình. Đợi cho đến khi vòng tròn chuyển sang màu xanh lá.',
    btn: 'Tôi đã sẵn sàng',
    endpoint: '/tracking/step/posture',
    healthKey: 'posture_ok',
    timeout: 120_000,
  },
  {
    id: 'calibrate',
    icon: '🎯',
    title: 'Hiệu chuẩn 9 điểm',
    desc: 'Nhìn lần lượt vào từng điểm xuất hiện trên màn hình. Hệ thống sẽ học hướng nhìn của bạn để tăng độ chính xác.',
    btn: 'Bắt đầu hiệu chuẩn',
    endpoint: '/tracking/step/calibrate',
    healthKey: 'calibrated_ok',
    timeout: 180_000,
    getBody: () => ({
      profile_name: document.getElementById('input-profile-name')?.value?.trim()
        || state.activeProfile || 'main',
      method: '9p',
    }),
  },
  {
    id: 'accuracy',
    icon: '🎯',
    title: 'Kiểm tra độ chính xác',
    desc: 'Nhìn vào 5 điểm xuất hiện trên màn hình. Hệ thống đo sai lệch giữa nơi bạn nhìn và điểm mục tiêu (MAE). Nếu chưa đạt bạn vẫn có thể bỏ qua để dùng thử.',
    btn: 'Bắt đầu kiểm tra',
    endpoint: '/tracking/step/accuracy',
    healthKey: 'accuracy_ok',
    timeout: 120_000,
  },
];

// ================================================================
//  API Helpers
// ================================================================
async function fetchHealth() {
  try {
    const res = await fetch(`${API}/health`, { signal: AbortSignal.timeout(3000) });
    return await res.json();
  } catch {
    return null;
  }
}

async function postJson(path, body = {}, timeoutMs = 60_000) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? data.message ?? res.statusText);
  return data;
}

async function refreshHealthUi() {
  const h = await fetchHealth();
  if (h) updateUIState(h);
  else updateUIState(null, 'disconnected');
  return h;
}

// ================================================================
//  Error message translation
// ================================================================
function friendlyError(msg) {
  if (!msg) return 'Đã xảy ra lỗi không xác định.';
  const s = msg.toLowerCase();
  if (s.includes('failed to fetch') || s.includes('networkerror') || s.includes('fetch')) {
    return 'Không kết nối được với EyeTrax Server. Vui lòng kiểm tra server Python đã chạy chưa.';
  }
  if (s.includes('timeouterror') || s.includes('timeout')) {
    return 'Quá thời gian chờ. Cửa sổ có thể chưa hoàn thành hoặc bị đóng sớm.';
  }
  if (s.includes('aborterror')) return 'Yêu cầu bị hủy.';
  return msg;
}

// ================================================================
//  UI Utilities
// ================================================================
function setText(id, txt) { const el = document.getElementById(id); if (el) el.textContent = txt; }
function setHidden(id, hide) { const el = document.getElementById(id); if (el) el.classList.toggle('hidden', !!hide); }
function setDisabled(id, v) { const el = document.getElementById(id); if (el) el.disabled = v; }

let _toastTimer;
function showToast(msg, ms = 2800) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function setStatusItem(prefix, text, cls) {
  const val = document.getElementById(`si-${prefix}`);
  const dot = document.getElementById(`si-${prefix}-dot`);
  if (val) { val.textContent = text; val.className = `si-val ${cls}`; }
  if (dot) dot.className = `si-dot ${cls}`;
}

function showStepStatus(elId, type, html) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (type === 'hide') { el.className = 'sstatus'; return; }
  el.className = `sstatus ${type} show`;
  el.innerHTML = html;
}

// ================================================================
//  Tab switching
// ================================================================
function switchTab(tab) {
  state.activeTab = tab;
  ['control', 'calibration', 'settings'].forEach((t) => {
    const btn = document.getElementById(`tab-${t}`);
    const pane = document.getElementById(`pane-${t}`);
    const active = t === tab;
    btn?.classList.toggle('active', active);
    pane?.classList.toggle('active', active);
    btn?.setAttribute('aria-selected', String(active));
  });
  if (tab === 'settings') renderDebugPanel();
  if (tab === 'calibration') renderCalibrationTab();
}

// ================================================================
//  renderStatus() — header pill + status list (5 dòng)
// ================================================================
function renderStatus() {
  const { serverConnected, cameraReady, modelReady, calibrationReady,
    isTracking, activeProfile } = state;

  // Header pill
  const pill = document.getElementById('header-pill');
  const pillTxt = document.getElementById('header-pill-text');
  if (isTracking) {
    pill.className = 'hpill tracking';
    pillTxt.textContent = 'Đang theo dõi';
  } else if (!serverConnected) {
    pill.className = 'hpill error';
    pillTxt.textContent = 'Chưa kết nối';
  } else if (calibrationReady && modelReady) {
    pill.className = 'hpill ready';
    pillTxt.textContent = 'Sẵn sàng';
  } else {
    pill.className = 'hpill idle';
    pillTxt.textContent = 'Đang thiết lập';
  }

  // Status list — 5 dòng
  setStatusItem('server',
    serverConnected ? 'Đã kết nối' : 'Chưa kết nối',
    serverConnected ? 'ok' : 'err');

  setStatusItem('camera',
    !serverConnected ? '—' : cameraReady ? 'Sẵn sàng' : 'Chưa kiểm tra',
    cameraReady ? 'ok' : 'dim');

  setStatusItem('model',
    !serverConnected ? '—' : modelReady ? 'Sẵn sàng' : 'Chưa sẵn sàng',
    modelReady ? 'ok' : 'dim');

  setStatusItem('calib',
    !serverConnected ? '—'
      : calibrationReady ? `Profile: ${activeProfile || '—'}`
        : 'Cần hiệu chuẩn',
    !serverConnected ? 'dim' : calibrationReady ? 'ok' : 'warn');

  setStatusItem('tracking',
    isTracking ? 'Đang hoạt động' : 'Đang tắt',
    isTracking ? 'ok' : 'dim');
}

// ================================================================
//  renderControlTab()
// ================================================================
function renderControlTab() {
  const { serverConnected, calibrationReady, isTracking, activeProfile, isLoading, mode } = state;

  // Tracking banner
  setHidden('track-banner', !isTracking);
  if (isTracking) {
    const banner = document.getElementById('track-banner');
    if (banner) banner.classList.toggle('paused', state.isPaused);
    setText('track-banner-title',
      state.isPaused ? '⏸ EyeTrax đã tạm dừng' : 'EyeTrax đang hoạt động');
    setText('track-banner-sub', `Profile: ${activeProfile || '—'}`);
  }

  // Alert
  const alertEl = document.getElementById('ctrl-alert');
  const alertTitle = document.getElementById('ctrl-alert-title');
  const alertDesc = document.getElementById('ctrl-alert-desc');
  alertEl.classList.add('hidden');

  // Build action HTML
  let html = '';

  if (!serverConnected) {
    alertEl.className = 'alert err';
    alertTitle.textContent = 'Chưa kết nối hệ thống';
    alertDesc.textContent = 'Không kết nối được với EyeTrax. Vui lòng kết nối lại';
    alertEl.classList.remove('hidden');
    html = `<button id="btn-main-reconnect" class="btn btn-primary btn-w"
              aria-label="Thử kết nối lại với server">
              🔄 Kết nối lại
            </button>`;

  } else if (isTracking) {
    const pauseId = state.isPaused ? 'btn-main-resume' : 'btn-main-pause';
    const pauseLbl = state.isPaused ? '▶ Tiếp tục theo dõi' : '⏸ Tạm dừng';
    const pauseCls = state.isPaused ? 'btn-primary' : 'btn-warning';
    html = `
      <button id="${pauseId}" class="btn ${pauseCls} btn-w"
        aria-label="${state.isPaused ? 'Tiếp tục theo dõi gaze' : 'Tạm dừng theo dõi gaze'}">
        ${pauseLbl}
      </button>
      <button id="btn-main-stop" class="btn btn-muted btn-w"
        aria-label="Dừng điều khiển bằng mắt" style="margin-top:6px">
        ⏹ Dừng hẳn
      </button>`;

  } else if (!calibrationReady) {
    if (mode === 'first_time' || mode === 'idle') {
      alertEl.className = 'alert info';
      alertTitle.textContent = 'Chào mừng đến với EyeTrax!';
      alertDesc.textContent = 'Hoàn tất thiết lập lần đầu để bắt đầu điều khiển trình duyệt bằng ánh mắt.';
    } else {
      alertEl.className = 'alert warn';
      alertTitle.textContent = 'Chưa có dữ liệu hiệu chuẩn';
      alertDesc.textContent = 'Sang tab Hiệu chuẩn để tạo profile trước khi bắt đầu.';
    }
    alertEl.classList.remove('hidden');
    html = `<button id="btn-main-setup" class="btn btn-primary btn-w"
              aria-label="Mở hướng dẫn thiết lập từng bước">
              🚀 Thiết lập EyeTrax
            </button>`;

  } else {
    // Has profile — ready
    html = `
      <button id="btn-main-start" class="btn btn-success btn-w"
              aria-label="Bắt đầu điều khiển trình duyệt bằng ánh mắt"
              ${isLoading ? 'disabled' : ''}>
        ${isLoading
        ? '<span class="spin"></span> Đang khởi động…'
        : '▶ Bắt đầu điều khiển'}
      </button>
      <div class="bgroup bgroup-mt">
        <button id="btn-main-recal" class="btn btn-muted btn-sm"
                aria-label="Mở wizard hiệu chuẩn lại từ đầu">
          🎯 Hiệu chuẩn lại
        </button>
        <button id="btn-main-check" class="btn btn-muted btn-sm"
                aria-label="Chạy kiểm tra camera và tư thế nhanh">
          📷 Kiểm tra nhanh
        </button>
      </div>`;
  }

  document.getElementById('ctrl-actions').innerHTML = html;

  // Bind new buttons
  document.getElementById('btn-main-reconnect')?.addEventListener('click', handleReconnect);
  document.getElementById('btn-main-stop')?.addEventListener('click', handleStopTracking);
  document.getElementById('btn-main-pause')?.addEventListener('click', handlePauseTracking);
  document.getElementById('btn-main-resume')?.addEventListener('click', handleResumeTracking);
  document.getElementById('btn-main-setup')?.addEventListener('click', () => startOnboarding(false));
  document.getElementById('btn-main-start')?.addEventListener('click', handleStartTracking);
  document.getElementById('btn-main-recal')?.addEventListener('click', () => startOnboarding(true));
  document.getElementById('btn-main-check')?.addEventListener('click', handleQuickCheck);
}

// ================================================================
//  renderCalibrationTab()
// ================================================================
function renderCalibrationTab() {
  const { activeProfile, modelReady, profiles } = state;

  setText('calib-profile-name', activeProfile || 'Chưa có profile');
  setText('calib-model-status',
    modelReady ? '✓ Mô hình AI đã sẵn sàng' : '○ Mô hình AI chưa sẵn sàng');

  // Populate profile dropdown
  const sel = document.getElementById('select-profile');
  if (sel && profiles.length > 0) {
    sel.innerHTML = profiles.map(p => `<option value="${p}">${p}</option>`).join('');
    if (activeProfile && profiles.includes(activeProfile)) sel.value = activeProfile;
  } else if (sel && profiles.length === 0) {
    sel.innerHTML = '<option value="">— Chưa có profile —</option>';
  }

  // Disable load/calibrate if server not connected
  setDisabled('btn-load', !state.serverConnected);
  setDisabled('btn-calibrate', !state.serverConnected);
}

// ================================================================
//  renderSettingsTab()
// ================================================================
function renderSettingsTab() {
  setDisabled('btn-reconnect', state.serverConnected);
  setDisabled('btn-disconnect', !state.serverConnected);
}

// ================================================================
//  renderDebugPanel()
// ================================================================
function renderDebugPanel() {
  const el = document.getElementById('debug-content');
  if (!el) return;
  const h = state.rawHealth;
  const cfg = state.debugSettings || {};

  const serverVal = state.serverConnected ? 'Đã kết nối' : 'Mất kết nối';
  const cameraVal = state.cameraReady ? 'Sẵn sàng' : 'Chưa sẵn sàng';
  const modelVal = state.modelReady ? 'Đã tải' : 'Chưa tải';
  const calibVal = state.calibrationReady ? 'Hoàn tất' : 'Chưa có';
  const trackingVal = state.isTracking ? 'Đang chạy' : 'Dừng';
  const profileVal = state.activeProfile ?? '—';
  const dwellVal = `${cfg.dwellTimeMs ?? SETTINGS_DEFAULTS.dwellTimeMs} ms`;
  const sensVal = String(cfg.gazeMoveSensitivity ?? SETTINGS_DEFAULTS.gazeMoveSensitivity);
  const scrollVal = `${cfg.scrollSpeedMultiplier ?? SETTINGS_DEFAULTS.scrollSpeedMultiplier}x`;
  const calPoints = h.setup?.calibrated_ok ? '9 điểm' : '—';
  const navVal = cfg.navEnabled ? 'Bật' : 'Tắt';
  const autoPauseVal = cfg.autoPauseEnabled ? 'Bật' : 'Tắt';
  const confirmVal = cfg.confirmClickEnabled
    ? `Bật (${cfg.confirmWindowMs ?? SETTINGS_DEFAULTS.confirmWindowMs}ms)` : 'Tắt';
  const eyeCloseVal = cfg.eyeClosePauseEnabled
    ? `Bật (${(cfg.eyeClosePauseMs ?? SETTINGS_DEFAULTS.eyeClosePauseMs) / 1000}s)` : 'Tắt';
  const mediaVal = cfg.mediaControlEnabled ? 'Bật' : 'Tắt';
  const eyeRestVal = cfg.eyeRestEnabled
    ? `${cfg.eyeRestIntervalMin ?? 20}p / ${cfg.eyeRestDurationSec ?? 20}s` : 'Tắt';

  // Runtime values — từ state.rt (WebSocket ~5fps) với fallback sang health polling
  const rt = state.rt;
  const rtFresh = rt.ts && (Date.now() - rt.ts < 2000); // dữ liệu còn trong 2s
  const fpsVal   = rtFresh && rt.fps  != null ? `${Math.round(rt.fps)} fps`
                 : h.fps   != null            ? `${Math.round(h.fps)} fps`
                 : state.isTracking           ? '…' : '—';
  const gazeXVal = rtFresh && rt.x    != null ? `${rt.x} px`
                 : h.gaze_x != null           ? `${Math.round(h.gaze_x)} px` : '—';
  const gazeYVal = rtFresh && rt.y    != null ? `${rt.y} px`
                 : h.gaze_y != null           ? `${Math.round(h.gaze_y)} px` : '—';
  const blinkVal = rtFresh ? (rt.blink ? '😑 Nháy' : rt.faceOk ? '👁 Mở' : '❌ Mất mặt') : '—';
  const phaseVal = h.phase ? h.phase : '—';

  const rows = [
    // ── Trạng thái hệ thống ──────────────────────────────────────────
    ['Máy chủ',      serverVal,  state.serverConnected  ? '' : 'err'],
    ['Camera',       cameraVal,  state.cameraReady      ? '' : 'warn'],
    ['Mô hình AI',   modelVal,   state.modelReady       ? '' : 'warn'],
    ['Hiệu chuẩn',   calibVal,   state.calibrationReady ? '' : 'dim'],
    ['Hồ sơ',        profileVal, profileVal === '—'     ? 'dim' : ''],
    ['Phase',        phaseVal,   phaseVal === 'tracking' ? '' : 'dim'],
    ['Theo dõi mắt', trackingVal, state.isTracking      ? '' : 'dim'],
    // ── Realtime (WS ~5fps) ──────────────────────────────────────────
    ['FPS',          fpsVal,     fpsVal === '—'  ? 'dim' : ''],
    ['Gaze X',       gazeXVal,   gazeXVal === '—' ? 'dim' : ''],
    ['Gaze Y',       gazeYVal,   gazeYVal === '—' ? 'dim' : ''],
    ['Mắt',          blinkVal,   blinkVal === '—' ? 'dim' : ''],
    // ── Cài đặt ──────────────────────────────────────────────────────
    ['T.gian nhìn giữ', dwellVal, ''],
    ['Độ mượt',        sensVal,   ''],
    ['Tốc độ cuộn',    scrollVal, ''],
    ['Điều hướng',     navVal,    cfg.navEnabled         ? '' : 'dim'],
    ['Tự pause mặt',   autoPauseVal, cfg.autoPauseEnabled ? '' : 'dim'],
    ['Xác nhận click', confirmVal, cfg.confirmClickEnabled ? '' : 'dim'],
    ['Nhắm mắt pause', eyeCloseVal, cfg.eyeClosePauseEnabled ? '' : 'dim'],
    ['Media control',  mediaVal,  cfg.mediaControlEnabled ? '' : 'dim'],
    ['Nghỉ mắt',       eyeRestVal, cfg.eyeRestEnabled    ? '' : 'dim'],
    ['Điểm hiệu chỉnh', calPoints, calPoints === '—'     ? 'dim' : ''],
  ];

  el.innerHTML = rows.map(([k, v, cls]) =>
    `<span class="dg-key">${k}</span><span class="dg-val ${cls}">${v}</span>`
  ).join('');
}

// ================================================================
//  updateUIState() — đọc health, cập nhật state, re-render
// ================================================================
function updateUIState(health, connStatus) {
  if (health) {
    state.rawHealth = health;
    state.serverConnected = true;
    state.phase = health.phase ?? 'idle';
    state.mode = health.mode ?? 'idle';
    state.setup = health.setup ?? {};
    state.modelReady = !!health.model_loaded;
    state.calibrationReady = !!health.model_loaded;
    state.activeProfile = health.active_profile ?? null;
    state.isTracking = !!health.stream_active;
    state.cameraReady = !!(health.setup?.camera_ok);
  }

  const isDown = !health || connStatus === 'disconnected' || connStatus === 'error';
  if (isDown) {
    state.serverConnected = false;
    state.isTracking = false;
    state.cameraReady = false;
    state.modelReady = false;
    state.calibrationReady = false;
  }

  renderStatus();
  renderControlTab();
  renderCalibrationTab();
  renderSettingsTab();
  renderDebugPanel();
}

// ================================================================
//  Onboarding — start / render / execute
// ================================================================

/**
 * @param {boolean} forceCalibrate — true = bắt đầu ở bước calibrate
 */
function startOnboarding(forceCalibrate = false) {
  const profileName = state.activeProfile
    || document.getElementById('input-profile-name')?.value?.trim()
    || 'main';
  document.getElementById('input-profile-name').value = profileName;

  // Gọi /tracking/start nền — truyền force_recalibrate để backend reset về first_time
  postJson('/tracking/start', {
    profile_name: profileName,
    force_recalibrate: forceCalibrate,
  }, 10_000).catch(() => { });

  // Xác định các bước cần chạy từ state hiện tại (đã có từ health check)
  const isFirstTime = state.mode === 'first_time' || !state.modelReady;
  // forceCalibrate: luôn dùng đủ bước (kể cả calibrate + accuracy) dù đã có profile
  const steps = (isFirstTime || forceCalibrate)
    ? ONBOARDING_STEPS
    : ONBOARDING_STEPS.filter(s => s.id !== 'calibrate' && s.id !== 'accuracy');

  // forceCalibrate: reset toàn bộ doneIds — người dùng muốn làm lại từ đầu
  // (không giữ state cũ; tránh các bước hiện dấu ✓ ngay khi wizard mới mở)
  const doneIds = [];
  if (!forceCalibrate) {
    if (state.setup?.camera_ok)    doneIds.push('camera');
    if (state.setup?.posture_ok)   doneIds.push('posture');
    if (state.setup?.calibrated_ok) doneIds.push('calibrate');
    if (state.setup?.accuracy_ok)  doneIds.push('accuracy');
  }

  // Tìm bước cần làm đầu tiên (forceCalibrate luôn bắt đầu từ bước 0)
  let startIdx = forceCalibrate
    ? 0
    : steps.findIndex(s => !doneIds.includes(s.id));
  if (startIdx < 0) startIdx = 0;

  state.onboarding = {
    active: true,
    steps,
    currentIdx: startIdx,
    doneIds,
    loading: false,
    error: null,
    success: null,
    accuracyFailed: false,
    accuracyMae: null,
    accuracyThreshold: null,
  };

  setHidden('ob-overlay', false);
  renderOnboardingStep();
}

function closeOnboarding() {
  state.onboarding.active = false;
  setHidden('ob-overlay', true);
}

function renderOnboardingStep() {
  const ob = state.onboarding;
  const steps = ob.steps;
  const step = steps[ob.currentIdx];
  if (!step) return;

  // --- Progress indicator ---
  let progHtml = '';
  steps.forEach((s, i) => {
    const done = ob.doneIds.includes(s.id);
    const active = i === ob.currentIdx;
    const cls = done ? 'prog-step done' : active ? 'prog-step active' : 'prog-step';
    progHtml += `<div class="${cls}"><div class="prog-circle">${done ? '✓' : i + 1}</div></div>`;
    if (i < steps.length - 1) {
      progHtml += `<div class="prog-line${done ? ' done' : ''}"></div>`;
    }
  });
  document.getElementById('prog-row').innerHTML = progHtml;

  // --- Step content ---
  document.getElementById('ob-icon').textContent = step.icon;
  document.getElementById('ob-step-num').textContent = `Bước ${ob.currentIdx + 1} / ${steps.length}`;
  document.getElementById('ob-step-title').textContent = step.title;
  document.getElementById('ob-step-desc').textContent = step.desc;

  // --- Status ---
  const obStatus = document.getElementById('ob-status');
  if (ob.loading) {
    showStepStatus('ob-status', 'loading',
      '<span class="spin spin-dark"></span>&nbsp; Đang thực hiện… Cửa sổ có thể mở trên màn hình.');
  } else if (ob.error) {
    showStepStatus('ob-status', 'error', `✗ ${ob.error}`);
  } else if (ob.success) {
    showStepStatus('ob-status', 'success', `✓ ${ob.success}`);
  } else {
    obStatus.className = 'sstatus';
  }

  // --- MAE card (chỉ hiện khi accuracy failed) ---
  const maeCard = document.getElementById('ob-mae-card');
  if (maeCard) {
    const showMae = step.id === 'accuracy' && ob.accuracyFailed && !ob.loading;
    maeCard.classList.toggle('hidden', !showMae);
    if (showMae) {
      const mae = ob.accuracyMae ?? 0;
      const thr = ob.accuracyThreshold ?? 350;
      const MAX_BAR = 800;
      const fillPct = Math.min(100, Math.round(mae / MAX_BAR * 100));
      const grade = mae <= thr ? { cls: 'ok', lbl: 'Đạt' }
        : mae <= 600 ? { cls: 'warn', lbl: 'Chưa đạt — có thể dùng thử' }
          : { cls: 'err', lbl: 'Kém — nên hiệu chuẩn lại' };
      const tip = mae <= 600
        ? 'Gaze hơi lệch. Bạn vẫn có thể dùng thử, hoặc quay lại hiệu chuẩn ở điều kiện sáng hơn.'
        : 'Gaze lệch nhiều. Nguyên nhân thường gặp: ánh sáng kém, tư thế thay đổi, nhìn lệch điểm khi hiệu chuẩn. Thử hiệu chuẩn lại.';
      maeCard.innerHTML = `
        <div class="mae-row">
          <span class="mae-label">Sai lệch trung bình (MAE)</span>
          <span class="mae-value ${grade.cls}">${mae}px</span>
        </div>
        <div class="mae-bar-wrap">
          <div class="mae-bar-fill ${grade.cls}" style="width:${fillPct}%"></div>
        </div>
        <div class="mae-row">
          <span class="mae-label">Ngưỡng đạt</span>
          <span style="font-size:12px;color:var(--text-3)">≤ ${thr}px</span>
        </div>
        <div class="mae-row">
          <span class="mae-label">Đánh giá</span>
          <span class="mae-value ${grade.cls}">${grade.lbl}</span>
        </div>
        <div class="mae-tip">${tip}</div>`;
    }
  }

  // --- Action button ---
  const btnAction = document.getElementById('btn-ob-action');
  const isDone = ob.doneIds.includes(step.id);
  const isLast = ob.currentIdx === steps.length - 1;

  if (isDone) {
    btnAction.textContent = isLast ? '🎉 Hoàn tất và bắt đầu dùng' : 'Tiếp theo →';
    btnAction.className = `btn btn-w ${isLast ? 'btn-success' : 'btn-muted'}`;
  } else if (step.id === 'accuracy' && ob.accuracyFailed && !ob.loading) {
    btnAction.textContent = '↺ Thử lại';
    btnAction.className = 'btn btn-primary btn-w';
  } else {
    btnAction.textContent = ob.loading ? 'Đang thực hiện…' : step.btn;
    btnAction.className = 'btn btn-primary btn-w';
  }
  btnAction.disabled = ob.loading;

  // --- Skip accuracy button ---
  const btnSkip = document.getElementById('btn-ob-skip-accuracy');
  if (btnSkip) {
    const showSkip = step.id === 'accuracy' && ob.accuracyFailed && !ob.loading;
    btnSkip.classList.toggle('hidden', !showSkip);
    btnSkip.disabled = ob.loading;
  }

  // --- Back button — hiện khi không phải bước đầu tiên ---
  const btnBack = document.getElementById('btn-ob-back');
  const canGoBack = ob.currentIdx > 0;
  btnBack.classList.toggle('hidden', !canGoBack);
  btnBack.disabled = ob.loading;
}

async function executeOnboardingStep() {
  const ob = state.onboarding;
  const step = ob.steps[ob.currentIdx];
  if (!step) return;

  // Nếu bước đã xong → advance
  if (ob.doneIds.includes(step.id)) {
    const isLast = ob.currentIdx === ob.steps.length - 1;
    if (isLast) {
      await finishTracking();
    } else {
      ob.currentIdx++;
      ob.error = ob.success = null;
      renderOnboardingStep();
    }
    return;
  }

  // Thực thi bước
  ob.loading = true;
  ob.error = null;
  ob.success = null;
  renderOnboardingStep();

  try {
    const body = step.getBody ? step.getBody() : {};
    const data = await postJson(step.endpoint, body, step.timeout);
    ob.loading = false;

    // Accuracy step: khi fail hiển thị MAE card thay vì chỉ error text
    if (step.id === 'accuracy' && data.ok === false) {
      ob.accuracyFailed = true;
      ob.accuracyMae = data.mae_px ?? null;
      ob.accuracyThreshold = data.threshold_px ?? 350;
      ob.error = null; // dùng MAE card thay cho error text
      renderOnboardingStep();
      return;
    }

    if (data.ok !== false) {
      ob.accuracyFailed = false;
      ob.doneIds.push(step.id);
      ob.success = data.message || 'Bước hoàn thành!';

      // Refresh health để đồng bộ trạng thái
      const h = await fetchHealth();
      if (h) updateUIState(h);

      // Load lại profile list nếu vừa calibrate
      if (step.id === 'calibrate' && data.ok !== false) {
        await loadProfileList();
        const name = step.getBody?.()?.profile_name || state.activeProfile || 'main';
        const sel = document.getElementById('select-profile');
        if (sel) sel.value = name;
      }

      renderOnboardingStep();

      // Tự động chuyển bước sau 1.4 giây nếu không phải bước cuối
      const isLast = ob.currentIdx === ob.steps.length - 1;
      if (!isLast) {
        setTimeout(() => {
          if (!state.onboarding.loading) {
            ob.currentIdx++;
            ob.error = ob.success = null;
            renderOnboardingStep();
          }
        }, 1400);
      }
    } else {
      ob.error = data.message || 'Bước chưa thành công. Vui lòng thử lại.';
      renderOnboardingStep();
    }
  } catch (err) {
    ob.loading = false;
    ob.error = friendlyError(err.message);
    renderOnboardingStep();
  }
}

function goBackOnboardingStep() {
  const ob = state.onboarding;
  if (ob.loading || ob.currentIdx <= 0) return;
  ob.currentIdx--;
  ob.error = ob.success = null;
  ob.accuracyFailed = false;
  renderOnboardingStep();
}

async function handleSkipAccuracy() {
  const ob = state.onboarding;
  ob.loading = true;
  ob.accuracyFailed = false;
  ob.error = null;
  renderOnboardingStep();
  try {
    await postJson('/tracking/step/accuracy/skip', {}, 10_000);
    ob.loading = false;
    ob.doneIds.push('accuracy');
    ob.success = 'Đã bỏ qua kiểm tra — gaze có thể chưa chính xác hoàn toàn.';
    const h = await fetchHealth();
    if (h) updateUIState(h);
    renderOnboardingStep();
    const isLast = ob.currentIdx === ob.steps.length - 1;
    if (!isLast) {
      setTimeout(() => {
        if (!state.onboarding.loading) {
          ob.currentIdx++;
          ob.error = ob.success = null;
          renderOnboardingStep();
        }
      }, 1400);
    }
  } catch (err) {
    ob.loading = false;
    ob.error = friendlyError(err.message);
    renderOnboardingStep();
  }
}

async function finishTracking() {
  const ob = state.onboarding;
  ob.loading = true;
  ob.success = null;
  renderOnboardingStep();

  try {
    await postJson('/tracking/finish', {}, 30_000);
    chrome.runtime.sendMessage({ type: 'RECONNECT' });
    const h = await fetchHealth();
    if (h) updateUIState(h);
    closeOnboarding();
    showToast('✓ EyeTrax đang hoạt động!');
  } catch (err) {
    ob.loading = false;
    ob.error = friendlyError(err.message);
    renderOnboardingStep();
  }
}

// ================================================================
//  Control tab actions
// ================================================================
async function handleStartTracking() {
  const profileName = state.activeProfile || 'main';
  state.isLoading = true;
  renderControlTab();

  try {
    await postJson('/tracking/start', { profile_name: profileName }, 10_000);
    const h = await fetchHealth();
    if (h) updateUIState(h);

    if (h?.ready_for_tracking && !h?.stream_active) {
      // Tất cả bước đã OK → bật stream ngay
      await postJson('/tracking/finish', {}, 30_000);
      chrome.runtime.sendMessage({ type: 'RECONNECT' });
      const h2 = await fetchHealth();
      if (h2) updateUIState(h2);
      showToast('▶ Bắt đầu điều khiển bằng mắt');
    } else {
      // Cần thiết lập thêm → mở wizard
      startOnboarding(false);
    }
  } catch (err) {
    showToast('✗ ' + friendlyError(err.message));
    const h = await fetchHealth();
    updateUIState(h);
  } finally {
    state.isLoading = false;
    renderControlTab();
  }
}

function _broadcastToTabs(msg) {
  chrome.tabs.query({}, (tabs) => {
    tabs.forEach(t => { if (t.id) chrome.tabs.sendMessage(t.id, msg).catch(() => { }); });
  });
}

function handlePauseTracking() {
  state.isPaused = true;
  state.autoPaused = false;
  _broadcastToTabs({ type: 'EYETRAX_PAUSE', source: 'manual' });
  renderControlTab();
  showToast('⏸ Đã tạm dừng — gaze không hoạt động');
}

function handleResumeTracking() {
  state.isPaused = false;
  state.autoPaused = false;
  _broadcastToTabs({ type: 'EYETRAX_RESUME' });
  renderControlTab();
  showToast('▶ Tiếp tục theo dõi');
}

async function handleStopTracking() {
  state.isPaused = false;
  state.autoPaused = false;
  const btn = document.getElementById('btn-main-stop');
  if (btn) btn.disabled = true;
  try {
    await postJson('/tracking/stop', {}, 10_000);
    chrome.runtime.sendMessage({ type: 'STOP_TRACKING' }, async () => {
      const h = await fetchHealth();
      updateUIState(h);
      showToast('⏹ Đã dừng điều khiển');
    });
  } catch (err) {
    showToast('✗ ' + friendlyError(err.message));
    chrome.runtime.sendMessage({ type: 'STOP_TRACKING' }, async () => {
      const h = await fetchHealth();
      updateUIState(h);
    });
  } finally {
    if (btn) btn.disabled = false;
    renderControlTab();
  }
}

function handleReconnect() {
  setText('header-pill-text', 'Đang kết nối…');
  chrome.runtime.sendMessage({ type: 'RECONNECT' });
  setTimeout(refreshHealthUi, 1200);
}

async function handleQuickCheck() {
  const profileName = state.activeProfile || 'main';
  showToast('Đang mở kiểm tra camera và tư thế…');
  try {
    await postJson('/tracking/start', { profile_name: profileName }, 10_000);
    const h = await fetchHealth();
    if (h) updateUIState(h);
    startOnboarding(false);
  } catch (err) {
    showToast('✗ ' + friendlyError(err.message));
  }
}

// ================================================================
//  Profile operations (Calibration tab)
// ================================================================
async function loadProfileList() {
  try {
    const res = await fetch(`${API}/profile/list`, { signal: AbortSignal.timeout(3000) });
    const data = await res.json();
    state.profiles = data.profiles ?? [];
  } catch {
    state.profiles = [];
  }
  renderCalibrationTab();
}

// ================================================================
//  Settings — save / load
// ================================================================
function saveSettings(partial) {
  chrome.storage.sync.get(SETTINGS_DEFAULTS, (stored) => {
    const payload = { ...SETTINGS_DEFAULTS, ...stored, ...partial };
    chrome.storage.sync.set(payload, () => {
      chrome.tabs.query({}, (tabs) => {
        for (const tab of tabs) {
          if (!tab.id) continue;
          chrome.tabs.sendMessage(tab.id, {
            type: 'EYETRAX_SETTINGS',
            settings: payload,
          }).catch(() => { });
        }
      });
    });
  });
}

function loadSettingsUi() {
  chrome.storage.sync.get(SETTINGS_DEFAULTS, (stored) => {
    // Feature toggles (Control tab)
    const chkClick = document.getElementById('chk-click');
    const chkScroll = document.getElementById('chk-scroll');
    const chkDot = document.getElementById('chk-show-dot');
    const chkZones = document.getElementById('chk-scroll-zones');
    if (chkClick) chkClick.checked = stored.clickEnabled !== false;
    if (chkScroll) chkScroll.checked = stored.scrollEnabled !== false;
    if (chkDot) chkDot.checked = stored.showGazeDot !== false;
    if (chkZones) chkZones.checked = stored.scrollShowZones === true;
    const chkSound = document.getElementById('chk-sound');
    if (chkSound) chkSound.checked = stored.soundEnabled === true;
    const chkNav = document.getElementById('chk-nav');
    if (chkNav) chkNav.checked = stored.navEnabled === true;
    const chkAutoPause = document.getElementById('chk-auto-pause');
    if (chkAutoPause) chkAutoPause.checked = stored.autoPauseEnabled === true;
    const chkConfirmClick = document.getElementById('chk-confirm-click');
    if (chkConfirmClick) chkConfirmClick.checked = stored.confirmClickEnabled === true;
    const chkEyeClose = document.getElementById('chk-eye-close-pause');
    if (chkEyeClose) chkEyeClose.checked = stored.eyeClosePauseEnabled === true;
    const chkMedia = document.getElementById('chk-media-control');
    if (chkMedia) chkMedia.checked = stored.mediaControlEnabled === true;
    const chkEyeRest = document.getElementById('chk-eye-rest');
    if (chkEyeRest) chkEyeRest.checked = stored.eyeRestEnabled === true;

    // Sliders (Settings tab)
    const dwell = stored.dwellTimeMs ?? SETTINGS_DEFAULTS.dwellTimeMs;
    const sens = stored.gazeMoveSensitivity ?? SETTINGS_DEFAULTS.gazeMoveSensitivity;
    const scrollSp = stored.scrollSpeedMultiplier ?? SETTINGS_DEFAULTS.scrollSpeedMultiplier;
    const zoneH = Math.round((stored.zoneHeightRatio ?? SETTINGS_DEFAULTS.zoneHeightRatio) * 100);
    const dotSize = stored.gazeDotSize ?? SETTINGS_DEFAULTS.gazeDotSize;
    const clickMode = stored.clickMode ?? SETTINGS_DEFAULTS.clickMode;
    const autoPauseDelay = Math.round(
      (stored.autoPauseDelayMs ?? SETTINGS_DEFAULTS.autoPauseDelayMs) / 1000
    );
    const eyeCloseSec = Math.round(
      (stored.eyeClosePauseMs ?? SETTINGS_DEFAULTS.eyeClosePauseMs) / 1000
    );
    const eyeRestInterval = stored.eyeRestIntervalMin ?? SETTINGS_DEFAULTS.eyeRestIntervalMin;
    const eyeRestDuration = stored.eyeRestDurationSec ?? SETTINGS_DEFAULTS.eyeRestDurationSec;

    const rngDwell = document.getElementById('rng-dwell');
    const rngSens = document.getElementById('rng-sensitivity');
    const rngScroll = document.getElementById('rng-scrollspeed');
    const rngZone = document.getElementById('rng-zone-height');
    const rngDot = document.getElementById('rng-dot-size');
    const rngAutoPause = document.getElementById('rng-auto-pause-delay');
    const rngEyeClose = document.getElementById('rng-eye-close-pause');
    if (rngDwell) rngDwell.value = dwell;
    if (rngSens) rngSens.value = sens;
    if (rngScroll) rngScroll.value = scrollSp;
    if (rngZone) rngZone.value = zoneH;
    if (rngDot) rngDot.value = dotSize;
    if (rngAutoPause) rngAutoPause.value = autoPauseDelay;
    if (rngEyeClose) rngEyeClose.value = eyeCloseSec;
    const rngEyeRestInterval = document.getElementById('rng-eye-rest-interval');
    const rngEyeRestDuration = document.getElementById('rng-eye-rest-duration');
    if (rngEyeRestInterval) rngEyeRestInterval.value = eyeRestInterval;
    if (rngEyeRestDuration) rngEyeRestDuration.value = eyeRestDuration;

    setText('val-dwell', `${dwell}ms`);
    setText('val-sensitivity', String(sens));
    setText('val-scrollspeed', `${scrollSp}x`);
    setText('val-zone-height', `${zoneH}%`);
    setText('val-dot-size', `${dotSize}px`);
    setText('val-auto-pause-delay', `${autoPauseDelay}s`);
    setText('val-eye-close-pause', `${eyeCloseSec}s`);
    setText('val-eye-rest-interval', `${eyeRestInterval} phút`);
    setText('val-eye-rest-duration', `${eyeRestDuration}s`);

    // Chế độ click segmented control
    document.querySelectorAll('[name="click-mode"]').forEach(r => {
      r.checked = r.value === clickMode;
    });
    _updateClickModeDesc(clickMode);

    // Màu con trỏ gaze
    const dotColor = stored.gazeDotColor ?? SETTINGS_DEFAULTS.gazeDotColor;
    _applyDotColorToUi(dotColor);

    // Cache for debug panel
    state.debugSettings = { ...stored };
  });
}

const DOT_COLOR_PRESETS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff',
];

function _applyDotColorToUi(hex) {
  const normalized = (hex || '#ef4444').toUpperCase();
  const pick = document.getElementById('pick-dot-color');
  const txt = document.getElementById('txt-dot-color');
  const swatch = document.getElementById('color-swatch-preview');
  if (pick) pick.value = normalized;
  if (txt) txt.value = normalized;
  if (swatch) swatch.style.background = normalized;
  txt?.classList.remove('invalid');

  // Update active preset button
  document.querySelectorAll('.color-preset').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === normalized.toLowerCase());
  });
}

function _renderColorPresets() {
  const container = document.getElementById('color-presets');
  if (!container) return;
  container.innerHTML = '';
  const stored = SETTINGS_DEFAULTS.gazeDotColor;
  DOT_COLOR_PRESETS.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'color-preset';
    btn.style.background = c;
    btn.title = c;
    btn.dataset.color = c.toLowerCase();
    btn.setAttribute('aria-label', `Chọn màu ${c}`);
    btn.addEventListener('click', () => {
      saveSettings({ gazeDotColor: c });
      _applyDotColorToUi(c);
    });
    container.appendChild(btn);
  });
}

function _isValidHex(v) {
  return /^#[0-9A-Fa-f]{6}$/.test(v);
}

function _updateClickModeDesc(mode) {
  const desc = {
    blink: 'Chỉ nháy mắt mới click. Nhìn giữ không có tác dụng.',
    dwell: 'Nhìn giữ vào nút đủ thời gian thì tự click. Nháy mắt không click.',
    both: 'Nháy mắt hoặc nhìn giữ đủ thời gian đều có thể click.',
  };
  setText('seg-click-mode-desc', desc[mode] ?? desc.both);
}

// ================================================================
//  Bind static event listeners
// ================================================================
function bindEvents() {
  // ---- Tab navigation ----
  document.getElementById('tab-control')
    ?.addEventListener('click', () => switchTab('control'));
  document.getElementById('tab-calibration')
    ?.addEventListener('click', () => switchTab('calibration'));
  document.getElementById('tab-settings')
    ?.addEventListener('click', () => switchTab('settings'));

  // Onboarding overlay
  document.getElementById('btn-ob-close')
    ?.addEventListener('click', closeOnboarding);
  document.getElementById('btn-ob-action')
    ?.addEventListener('click', executeOnboardingStep);
  document.getElementById('btn-ob-skip-accuracy')
    ?.addEventListener('click', handleSkipAccuracy);
  document.getElementById('btn-ob-back')
    ?.addEventListener('click', goBackOnboardingStep);

  // ---- Calibration tab ----
  document.getElementById('btn-load')
    ?.addEventListener('click', handleLoadProfile);
  document.getElementById('btn-calibrate')
    ?.addEventListener('click', handleCalibrate);

  // ---- Settings tab — connection ----
  document.getElementById('btn-reconnect')
    ?.addEventListener('click', handleReconnect);
  document.getElementById('btn-disconnect')
    ?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'DISCONNECT' }, () => {
        updateUIState(null, 'disconnected');
        showToast('Đã ngắt kết nối');
      });
    });

  // ---- Settings tab — sliders ----
  document.getElementById('rng-dwell')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-dwell', `${v}ms`);
      state.debugSettings.dwellTimeMs = v;
      saveSettings({ dwellTimeMs: v });
    });
  document.getElementById('rng-sensitivity')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-sensitivity', String(v));
      state.debugSettings.gazeMoveSensitivity = v;
      saveSettings({ gazeMoveSensitivity: v });
    });
  document.getElementById('rng-scrollspeed')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-scrollspeed', `${v}x`);
      state.debugSettings.scrollSpeedMultiplier = v;
      saveSettings({ scrollSpeedMultiplier: v });
    });

  // ---- Settings tab — reset ----
  document.getElementById('btn-reset-settings')
    ?.addEventListener('click', handleResetSettings);

  // ---- Settings tab — debug accordion ----
  document.getElementById('btn-dbg-accordion')
    ?.addEventListener('click', () => {
      const body = document.getElementById('dbg-body');
      const chevron = document.getElementById('dbg-chevron');
      const btn = document.getElementById('btn-dbg-accordion');
      const isOpen = !body.classList.contains('hidden');
      body.classList.toggle('hidden', isOpen);
      chevron.classList.toggle('open', !isOpen);
      btn.setAttribute('aria-expanded', String(!isOpen));
      if (!isOpen) renderDebugPanel();
    });

  // ---- Settings tab — debug mode toggle ----
  document.getElementById('chk-debug')
    ?.addEventListener('change', (e) => {
      state.debugMode = e.target.checked;
      renderDebugPanel();
    });

  // ---- Settings tab — zone height + dot size + click mode ----
  document.getElementById('rng-zone-height')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-zone-height', `${v}%`);
      saveSettings({ zoneHeightRatio: v / 100 });
    });

  document.getElementById('rng-dot-size')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-dot-size', `${v}px`);
      saveSettings({ gazeDotSize: v });
    });

  document.querySelectorAll('[name="click-mode"]').forEach(r => {
    r.addEventListener('change', (e) => {
      if (e.target.checked) {
        saveSettings({ clickMode: e.target.value });
        _updateClickModeDesc(e.target.value);
      }
    });
  });

  // ---- Feature toggles (control tab) ----
  document.getElementById('chk-click')
    ?.addEventListener('change', (e) => saveSettings({ clickEnabled: e.target.checked }));
  document.getElementById('chk-scroll')
    ?.addEventListener('change', (e) => saveSettings({ scrollEnabled: e.target.checked }));
  document.getElementById('chk-show-dot')
    ?.addEventListener('change', (e) => saveSettings({ showGazeDot: e.target.checked }));
  document.getElementById('chk-scroll-zones')
    ?.addEventListener('change', (e) => saveSettings({ scrollShowZones: e.target.checked }));
  document.getElementById('chk-sound')
    ?.addEventListener('change', (e) => saveSettings({ soundEnabled: e.target.checked }));

  document.getElementById('chk-nav')
    ?.addEventListener('change', (e) => saveSettings({ navEnabled: e.target.checked }));

  document.getElementById('chk-auto-pause')
    ?.addEventListener('change', (e) => saveSettings({ autoPauseEnabled: e.target.checked }));

  document.getElementById('chk-confirm-click')
    ?.addEventListener('change', (e) => saveSettings({ confirmClickEnabled: e.target.checked }));

  document.getElementById('chk-eye-close-pause')
    ?.addEventListener('change', (e) => saveSettings({ eyeClosePauseEnabled: e.target.checked }));

  document.getElementById('chk-media-control')
    ?.addEventListener('change', (e) => saveSettings({ mediaControlEnabled: e.target.checked }));

  document.getElementById('chk-eye-rest')
    ?.addEventListener('change', (e) => saveSettings({ eyeRestEnabled: e.target.checked }));

  document.getElementById('rng-eye-rest-interval')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-eye-rest-interval', `${v} phút`);
      saveSettings({ eyeRestIntervalMin: v });
    });

  document.getElementById('rng-eye-rest-duration')
    ?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      setText('val-eye-rest-duration', `${v}s`);
      saveSettings({ eyeRestDurationSec: v });
    });

  document.getElementById('rng-eye-close-pause')
    ?.addEventListener('input', (e) => {
      const sec = Number(e.target.value);
      setText('val-eye-close-pause', `${sec}s`);
      saveSettings({ eyeClosePauseMs: sec * 1000 });
    });

  document.getElementById('rng-auto-pause-delay')
    ?.addEventListener('input', (e) => {
      const sec = Number(e.target.value);
      setText('val-auto-pause-delay', `${sec}s`);
      saveSettings({ autoPauseDelayMs: sec * 1000 });
    });

  // ---- Màu con trỏ ----
  _renderColorPresets();

  document.getElementById('pick-dot-color')
    ?.addEventListener('input', (e) => {
      const hex = e.target.value;
      _applyDotColorToUi(hex);
      saveSettings({ gazeDotColor: hex });
    });

  document.getElementById('txt-dot-color')
    ?.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      const hex = raw.startsWith('#') ? raw : '#' + raw;
      const valid = _isValidHex(hex);
      e.target.classList.toggle('invalid', !valid);
      if (valid) {
        const upper = hex.toUpperCase();
        const pick = document.getElementById('pick-dot-color');
        const swatch = document.getElementById('color-swatch-preview');
        if (pick) pick.value = upper;
        if (swatch) swatch.style.background = upper;
        document.querySelectorAll('.color-preset').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.color === hex.toLowerCase());
        });
        saveSettings({ gazeDotColor: hex });
      }
    });

  document.getElementById('txt-dot-color')
    ?.addEventListener('blur', (e) => {
      const raw = e.target.value.trim();
      const hex = raw.startsWith('#') ? raw : '#' + raw;
      if (!_isValidHex(hex)) {
        // Revert to last valid stored color
        chrome.storage.sync.get({ gazeDotColor: SETTINGS_DEFAULTS.gazeDotColor }, (s) => {
          _applyDotColorToUi(s.gazeDotColor);
        });
      }
    });
}

// ================================================================
//  Reset settings
// ================================================================
function handleResetSettings() {
  chrome.storage.sync.set(SETTINGS_DEFAULTS, () => {
    // Update sliders
    const rngDwell = document.getElementById('rng-dwell');
    const rngSens = document.getElementById('rng-sensitivity');
    const rngScroll = document.getElementById('rng-scrollspeed');
    if (rngDwell) rngDwell.value = SETTINGS_DEFAULTS.dwellTimeMs;
    if (rngSens) rngSens.value = SETTINGS_DEFAULTS.gazeMoveSensitivity;
    if (rngScroll) rngScroll.value = SETTINGS_DEFAULTS.scrollSpeedMultiplier;
    const rngZone = document.getElementById('rng-zone-height');
    const rngDot = document.getElementById('rng-dot-size');
    if (rngZone) rngZone.value = Math.round(SETTINGS_DEFAULTS.zoneHeightRatio * 100);
    if (rngDot) rngDot.value = SETTINGS_DEFAULTS.gazeDotSize;
    setText('val-dwell', `${SETTINGS_DEFAULTS.dwellTimeMs}ms`);
    setText('val-sensitivity', String(SETTINGS_DEFAULTS.gazeMoveSensitivity));
    setText('val-scrollspeed', `${SETTINGS_DEFAULTS.scrollSpeedMultiplier}x`);
    setText('val-zone-height', `${Math.round(SETTINGS_DEFAULTS.zoneHeightRatio * 100)}%`);
    setText('val-dot-size', `${SETTINGS_DEFAULTS.gazeDotSize}px`);
    document.querySelectorAll('[name="click-mode"]').forEach(r => {
      r.checked = r.value === SETTINGS_DEFAULTS.clickMode;
    });
    _updateClickModeDesc(SETTINGS_DEFAULTS.clickMode);
    // Update feature toggles
    const chkClick = document.getElementById('chk-click');
    const chkScroll = document.getElementById('chk-scroll');
    const chkDot = document.getElementById('chk-show-dot');
    const chkZones = document.getElementById('chk-scroll-zones');
    if (chkClick) chkClick.checked = SETTINGS_DEFAULTS.clickEnabled;
    if (chkScroll) chkScroll.checked = SETTINGS_DEFAULTS.scrollEnabled;
    if (chkDot) chkDot.checked = SETTINGS_DEFAULTS.showGazeDot;
    if (chkZones) chkZones.checked = SETTINGS_DEFAULTS.scrollShowZones;
    const chkSound = document.getElementById('chk-sound');
    if (chkSound) chkSound.checked = SETTINGS_DEFAULTS.soundEnabled;
    const chkNav = document.getElementById('chk-nav');
    if (chkNav) chkNav.checked = SETTINGS_DEFAULTS.navEnabled;
    const chkAutoPause = document.getElementById('chk-auto-pause');
    if (chkAutoPause) chkAutoPause.checked = SETTINGS_DEFAULTS.autoPauseEnabled;
    const chkConfirmClick = document.getElementById('chk-confirm-click');
    if (chkConfirmClick) chkConfirmClick.checked = SETTINGS_DEFAULTS.confirmClickEnabled;
    const chkEyeClose = document.getElementById('chk-eye-close-pause');
    if (chkEyeClose) chkEyeClose.checked = SETTINGS_DEFAULTS.eyeClosePauseEnabled;
    const chkMedia = document.getElementById('chk-media-control');
    if (chkMedia) chkMedia.checked = SETTINGS_DEFAULTS.mediaControlEnabled;
    const chkEyeRest = document.getElementById('chk-eye-rest');
    if (chkEyeRest) chkEyeRest.checked = SETTINGS_DEFAULTS.eyeRestEnabled;
    const rngEyeRestInterval = document.getElementById('rng-eye-rest-interval');
    const rngEyeRestDuration = document.getElementById('rng-eye-rest-duration');
    if (rngEyeRestInterval) rngEyeRestInterval.value = SETTINGS_DEFAULTS.eyeRestIntervalMin;
    if (rngEyeRestDuration) rngEyeRestDuration.value = SETTINGS_DEFAULTS.eyeRestDurationSec;
    setText('val-eye-rest-interval', `${SETTINGS_DEFAULTS.eyeRestIntervalMin} phút`);
    setText('val-eye-rest-duration', `${SETTINGS_DEFAULTS.eyeRestDurationSec}s`);
    const rngEyeClose = document.getElementById('rng-eye-close-pause');
    if (rngEyeClose) rngEyeClose.value = Math.round(SETTINGS_DEFAULTS.eyeClosePauseMs / 1000);
    setText('val-eye-close-pause', `${Math.round(SETTINGS_DEFAULTS.eyeClosePauseMs / 1000)}s`);
    const rngAutoPause = document.getElementById('rng-auto-pause-delay');
    if (rngAutoPause) {
      rngAutoPause.value = Math.round(SETTINGS_DEFAULTS.autoPauseDelayMs / 1000);
    }
    setText('val-auto-pause-delay', `${Math.round(SETTINGS_DEFAULTS.autoPauseDelayMs / 1000)}s`);
    _applyDotColorToUi(SETTINGS_DEFAULTS.gazeDotColor);
    // Broadcast to content scripts
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        if (!tab.id) continue;
        chrome.tabs.sendMessage(tab.id, {
          type: 'EYETRAX_SETTINGS', settings: SETTINGS_DEFAULTS,
        }).catch(() => { });
      }
    });
    state.debugSettings = { ...SETTINGS_DEFAULTS };
    renderDebugPanel();
    showToast('✓ Đã khôi phục cài đặt mặc định');
  });
}

// ================================================================
//  Calibration tab handlers (kept as separate functions for clarity)
// ================================================================
async function handleLoadProfile() {
  const name = document.getElementById('select-profile')?.value;
  if (!name) return;

  const btn = document.getElementById('btn-load');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span>';
  showStepStatus('calib-status', 'loading',
    `<span class="spin spin-dark"></span>&nbsp; Đang tải profile "<b>${name}</b>"…`);

  try {
    const res = await fetch(`${API}/profile/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      showStepStatus('calib-status', 'success', `✓ Đã tải profile "${name}"`);
      chrome.runtime.sendMessage({ type: 'REFRESH_STATUS' });
      const h = await fetchHealth();
      if (h) updateUIState(h);
      showToast(`✓ Profile "${name}" đã được tải`);
    } else {
      showStepStatus('calib-status', 'error',
        `✗ ${data.detail ?? 'Không thể tải profile'}`);
    }
  } catch (err) {
    showStepStatus('calib-status', 'error', `✗ ${friendlyError(err.message)}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Tải profile';
    setTimeout(() => showStepStatus('calib-status', 'hide', ''), 4000);
  }
}

async function handleCalibrate() {
  const profileName = document.getElementById('input-profile-name')?.value?.trim() || 'main';
  const method = document.getElementById('select-method')?.value || '9p';

  const btn = document.getElementById('btn-calibrate');
  btn.disabled = true;
  showStepStatus('calib-status', 'loading',
    `<span class="spin spin-dark"></span>&nbsp; Đang hiệu chuẩn "${method}" → profile "<b>${profileName}</b>"…`);

  try {
    const res = await fetch(`${API}/profile/calibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, profile_name: profileName }),
      signal: AbortSignal.timeout(120_000),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      showStepStatus('calib-status', 'success',
        `✓ Hiệu chuẩn xong! Profile "<b>${data.profile ?? profileName}</b>" đã lưu.`);
      await loadProfileList();
      const sel = document.getElementById('select-profile');
      if (sel) sel.value = profileName;
      chrome.runtime.sendMessage({ type: 'REFRESH_STATUS' });
      const h = await fetchHealth();
      if (h) updateUIState(h);
      showToast(`✓ Profile "${profileName}" đã hiệu chuẩn xong`);
    } else {
      showStepStatus('calib-status', 'error',
        `✗ ${data.detail ?? 'Hiệu chuẩn thất bại'}`);
    }
  } catch (err) {
    showStepStatus('calib-status', 'error', `✗ ${friendlyError(err.message)}`);
  } finally {
    btn.disabled = false;
    setTimeout(() => showStepStatus('calib-status', 'hide', ''), 6000);
  }
}

// ================================================================
//  Chrome runtime message listener
// ================================================================
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'EYETRAX_STATUS') {
    if (msg.status === 'connected') {
      refreshHealthUi();
    } else {
      updateUIState(null, msg.status);
    }
  }
});

// ================================================================
//  Init
// ================================================================
async function init() {
  loadSettingsUi();
  bindEvents();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'EYETRAX_AUTO_PAUSE') {
      state.isPaused = true;
      state.autoPaused = true;
      renderControlTab();
      showToast('⏸ Tự tạm dừng — không thấy khuôn mặt');
    }
    if (msg.type === 'EYETRAX_AUTO_RESUME') {
      state.isPaused = false;
      state.autoPaused = false;
      renderControlTab();
      showToast('▶ Tự tiếp tục — đã thấy khuôn mặt');
    }
    // Realtime gaze từ service worker (~5fps) — chỉ cập nhật khi debug panel mở
    if (msg.type === 'EYETRAX_GAZE_DEBUG') {
      const g = msg.gaze;
      state.rt = {
        fps:    g.fps    ?? null,
        x:      g.x      ?? null,
        y:      g.y      ?? null,
        blink:  !!g.blink,
        faceOk: g.face_ok !== false,
        ts:     Date.now(),
      };
      if (state.debugMode) renderDebugPanel();
    }
  });

  // Lấy trạng thái từ service worker, rồi fetch health thật sự
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, async (resp) => {
    if (chrome.runtime.lastError || !resp) {
      await refreshHealthUi();
      return;
    }
    const h = await fetchHealth();
    if (h) {
      updateUIState(h, resp.status);
    } else {
      updateUIState(null, resp.status ?? 'disconnected');
    }
  });

  await loadProfileList();

  // Polling health mỗi 5 giây — cập nhật phase/profile/model (gaze realtime qua WS)
  setInterval(async () => {
    const h = await fetchHealth();
    if (h) updateUIState(h, 'connected');
  }, 5000);
}

init();
