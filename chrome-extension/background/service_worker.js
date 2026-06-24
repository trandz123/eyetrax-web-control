/**
 * EyeTrax — Service Worker (MV3)
 *
 * Trách nhiệm:
 *  - Duy trì kết nối WebSocket tới Python service (127.0.0.1:8765)
 *  - Nhận gaze JSON → broadcast tới tab đang active
 *  - Tự reconnect khi mất kết nối (exponential backoff)
 *  - Dùng chrome.alarms để tránh service worker bị Chrome kill khi idle
 */

const WS_URL     = 'ws://127.0.0.1:8765/gaze';
const HEALTH_URL = 'http://127.0.0.1:8765/health';

const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS  = 30000;
const KEEPALIVE_MINUTES = 0.4; // ~24s — dưới ngưỡng Chrome kill (~30s idle)

// ------------------------------------------------------------------ //
//  State                                                               //
// ------------------------------------------------------------------ //

let ws               = null;
let reconnectDelay   = RECONNECT_BASE_MS;
let reconnectTimer   = null;
let connectionStatus = 'disconnected'; // 'connected' | 'disconnected' | 'error'
let serviceInfo      = {};             // data từ /health khi connect
let autoReconnect    = true;           // false khi user bấm Dừng / Ngắt

// ------------------------------------------------------------------ //
//  WebSocket                                                           //
// ------------------------------------------------------------------ //

function connect() {
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) {
    return;
  }

  clearTimeout(reconnectTimer);

  try {
    ws = new WebSocket(WS_URL);
  } catch (err) {
    onDisconnected('error');
    return;
  }

  ws.onopen = () => {
    reconnectDelay = RECONNECT_BASE_MS; // reset backoff
    fetchHealth();
    setStatus('connected');
    console.log('[EyeTrax] Connected to', WS_URL);
  };

  ws.onmessage = ({ data }) => {
    try {
      const msg = JSON.parse(data);
      if (msg.type === 'gaze') handleGaze(msg);
      // 'ping' messages từ server — bỏ qua
    } catch (_) {}
  };

  ws.onclose = ()  => onDisconnected('disconnected');
  ws.onerror = ()  => onDisconnected('error');
}

function disconnect(pauseReconnect = false) {
  clearTimeout(reconnectTimer);
  if (ws) { ws.onclose = null; ws.onerror = null; ws.close(); ws = null; }
  if (pauseReconnect) {
    autoReconnect = false;
  }
  setStatus('disconnected');
}

function onDisconnected(reason) {
  setStatus(reason);
  if (autoReconnect) {
    scheduleReconnect();
  }
}

function hideGazeOnAllTabs() {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (!tab.id) continue;
      chrome.tabs.sendMessage(tab.id, { type: 'EYETRAX_STOP' }).catch(() => {});
    }
  });
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(async () => {
    await fetchHealth();
    if (!serviceInfo.stream_active) {
      setStatus('disconnected');
      return;
    }
    connect();
    reconnectDelay = Math.min(reconnectDelay * 1.5, RECONNECT_MAX_MS);
  }, reconnectDelay);
  console.log(`[EyeTrax] Reconnecting in ${reconnectDelay}ms…`);
}

// ------------------------------------------------------------------ //
//  Gaze broadcasting                                                   //
// ------------------------------------------------------------------ //

/**
 * Gửi gaze tới tab đang active trong mọi Chrome window.
 * Nếu content script chưa inject (tab mở trước khi load extension),
 * tự inject lại qua chrome.scripting.executeScript.
 */
function handleGaze(gaze) {
  const extPrefix = chrome.runtime.getURL('');
  chrome.tabs.query({ active: true }, (tabs) => {
    for (const tab of tabs) {
      if (!tab.id || !tab.url) continue;
      if (tab.url.startsWith('chrome://')) continue;
      if (tab.url.startsWith('chrome-extension://') && !tab.url.startsWith(extPrefix)) continue;
      sendToTab(tab.id, gaze);
    }
  });
}

function sendToTab(tabId, gaze) {
  chrome.tabs.sendMessage(tabId, { type: 'EYETRAX_GAZE', gaze })
    .catch(() => {
      // Content script chưa inject → inject động rồi gửi lại
      injectAndSend(tabId, gaze);
    });
}

function injectAndSend(tabId, gaze) {
  chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/gaze_overlay.js'],
  }).then(() => {
    chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content/gaze_overlay.css'],
    }).catch(() => {});
    // Gửi sau khi inject xong
    setTimeout(() => {
      chrome.tabs.sendMessage(tabId, { type: 'EYETRAX_GAZE', gaze }).catch(() => {});
    }, 100);
  }).catch(() => {
    // Tab không cho inject (PDF, chrome://, v.v.) — im lặng
  });
}

// ------------------------------------------------------------------ //
//  Health check                                                        //
// ------------------------------------------------------------------ //

async function fetchHealth() {
  try {
    const res  = await fetch(HEALTH_URL);
    serviceInfo = await res.json();
  } catch (_) {
    serviceInfo = {};
  }
}

// ------------------------------------------------------------------ //
//  Status helpers                                                      //
// ------------------------------------------------------------------ //

function setStatus(s) {
  connectionStatus = s;
  // Thông báo popup nếu đang mở
  chrome.runtime.sendMessage({ type: 'EYETRAX_STATUS', status: s, info: serviceInfo })
    .catch(() => {}); // popup không mở → lỗi bình thường
  // Cập nhật icon badge
  const badges = { connected: { text: '●', color: '#22c55e' },
                   disconnected: { text: '○', color: '#94a3b8' },
                   error: { text: '!', color: '#ef4444' } };
  const b = badges[s] || badges.disconnected;
  chrome.action.setBadgeText({ text: b.text });
  chrome.action.setBadgeBackgroundColor({ color: b.color });
}

// ------------------------------------------------------------------ //
//  Message handler (popup / content script)                           //
// ------------------------------------------------------------------ //

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.type) {
    case 'GET_STATUS':
      sendResponse({ status: connectionStatus, info: serviceInfo });
      return true;

    case 'RECONNECT':
      autoReconnect = true;
      disconnect();
      fetchHealth().then(() => {
        if (serviceInfo.stream_active) connect();
        else setStatus('disconnected');
      });
      sendResponse({ ok: true });
      return true;

    case 'STOP_TRACKING':
      disconnect(true);
      hideGazeOnAllTabs();
      sendResponse({ ok: true });
      return true;

    case 'DISCONNECT':
      disconnect(true);
      hideGazeOnAllTabs();
      sendResponse({ ok: true });
      return true;

    case 'REFRESH_STATUS':
      // Popup vừa load profile / calibrate → cập nhật lại serviceInfo
      fetchHealth().then(() => {
        setStatus(connectionStatus);
        sendResponse({ ok: true });
      });
      return true;
  }
});

// ------------------------------------------------------------------ //
//  Keep-alive (chống Chrome kill service worker khi idle)             //
// ------------------------------------------------------------------ //

chrome.alarms.create('eyetrax-keepalive', { periodInMinutes: KEEPALIVE_MINUTES });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'eyetrax-keepalive') return;
  if (!autoReconnect) return;
  fetchHealth().then(() => {
    if (!serviceInfo.stream_active) return;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      connect();
    }
  });
});

// ------------------------------------------------------------------ //
//  Bootstrap — chi ket noi WS khi service dang stream gaze            //
// ------------------------------------------------------------------ //

fetchHealth().then(() => {
  if (serviceInfo.stream_active) {
    connect();
  } else {
    setStatus('disconnected');
  }
});
