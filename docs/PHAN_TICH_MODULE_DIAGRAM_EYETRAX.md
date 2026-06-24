# Phân tích Sơ đồ cấu trúc module — EyeTrax

**Mục đích:** Chuẩn bị dữ liệu đầu vào để vẽ **Sơ đồ cấu trúc module** (PlantUML / draw.io / vẽ tay) cho báo cáo đồ án.  
**Phạm vi:** Chrome Extension + Python Gaze Service + Core `eyetrax` + Webcam + Profile Storage.  
**Loại trừ:** Desktop Controller (không tồn tại trong source), ứng dụng desktop độc lập (`demo.py`, `virtualcam.py`).  
**Ngày phân tích:** 05/06/2026

---

## 1. Tổng quan cấu trúc module hệ thống EyeTrax

EyeTrax là hệ thống **theo dõi ánh mắt qua webcam** và **tương tác trang web trong Chrome**, chạy hoàn toàn trên máy người dùng (localhost). Hệ thống gồm **4 nhóm module lớn**:

| Nhóm | Mô tả |
|------|-------|
| **Chrome Extension** | Giao diện người dùng, nhận gaze realtime, điều khiển DOM |
| **Python Gaze Service** | API REST + WebSocket, điều phối session và vòng lặp tracking |
| **Core EyeTrax** | Xử lý ảnh, ước lượng gaze, hiệu chuẩn, làm mượt |
| **Dữ liệu & thiết bị ngoài** | Webcam, file cấu hình JSON, profile `.pkl`, Browser DOM |

### Bảng module và vai trò

| # | Tên module | Vai trò chính | Thư mục / file source | Input chính | Output chính | Đưa vào sơ đồ? |
|---|------------|---------------|----------------------|-------------|--------------|----------------|
| 1 | **Chrome Extension Module** | Đóng gói toàn bộ Extension MV3 | `chrome-extension/` | Gaze JSON (WS), REST response | Chrome message, DOM action | **Có** — nhóm client |
| 2 | **Popup / UI Module** | Wizard onboarding, điều khiển tracking, cài đặt | `chrome-extension/popup/popup.js`, `popup.html` | Thao tác người dùng, `/health`, `/tracking/*` | REST request, `RECONNECT`/`STOP_TRACKING` message | **Có** — giao diện điều khiển |
| 3 | **Service Worker Module** | WebSocket client, relay gaze tới tab active | `chrome-extension/background/service_worker.js` | Gaze JSON từ WS, Chrome message | `EYETRAX_GAZE`, `EYETRAX_STOP` message | **Có** — cầu nối Extension ↔ Backend |
| 4 | **Gaze Overlay Module** | Hiển thị chấm gaze, hit-test, blink-click/scroll | `chrome-extension/content/gaze_overlay.js`, `gaze_overlay.css` | `EYETRAX_GAZE` message, `chrome.storage.sync` | DOM click/scroll, overlay UI | **Có** — tầng tương tác trình duyệt |
| 5 | **Python Gaze Service Module** | FastAPI server, điều phối toàn bộ backend | `src/eyetrax_service/` | REST request, WS connect | JSON response, gaze stream | **Có** — nhóm backend |
| 6 | **REST API Routes Module** | Health, tracking, profile endpoints | `src/eyetrax_service/routes/` | HTTP request | JSON response | **Gộp** vào Gaze Service (không tách riêng trên sơ đồ) |
| 7 | **WebSocket Module** | Push gaze JSON ~30 fps | `src/eyetrax_service/routes/websocket.py` | `asyncio.Queue` từ GazeLoop | `{"type":"gaze",...}` | **Gộp** vào Gaze Service (ghi nhãn WS trên mũi tên) |
| 8 | **GazeLoop Module** | Vòng lặp tracking, session, profile, broadcast | `src/eyetrax_service/gaze_loop.py` | Webcam frame, settings, profile | Gaze JSON payload, session state | **Có** — orchestrator xử lý |
| 9 | **Session / Onboarding Module** | Trạng thái wizard, kiểm tra camera/tư thế/accuracy | `session.py`, `onboarding.py` | API step request | `SetupProgress`, phase | **Gộp** vào GazeLoop (bước thiết lập, không cần hộp riêng) |
| 10 | **Tracking Module (Core)** | Trích xuất đặc trưng, dự đoán gaze, blink | `src/eyetrax/gaze.py` (`GazeEstimator`) | Video frame (numpy) | Feature vector, `(x,y)`, blink flag | **Có** — lõi CV/ML |
| 11 | **Calibration Module** | Hiệu chuẩn 9 điểm (mặc định), train model | `src/eyetrax/calibration/` | Webcam frame + điểm màn hình | Model đã train (trong `GazeEstimator`) | **Có** — nghiệp vụ quan trọng đồ án |
| 12 | **Gaze Estimation / ML Model Module** | Hồi quy tọa độ gaze từ đặc trưng | `src/eyetrax/models/` (`RidgeModel` mặc định) | Feature vector | `(x_raw, y_raw)` pixel màn hình | **Gộp** vào GazeEstimator (hoặc ghi chú "Model" nhỏ) |
| 13 | **Smoothing / Filter Module** | Làm mượt tọa độ gaze | `src/eyetrax/filters/` (`KalmanEMASmoother` mặc định) | `(x_raw, y_raw)` | `(x, y)` đã làm mượt | **Có** — bước xử lý sau predict |
| 14 | **Profile / Storage Module** | Lưu/tải model hiệu chuẩn `.pkl` | `models/*.pkl`, `GazeLoop.load/save_profile()`, `models/base.py` | Model đã train | File `models/<name>.pkl` | **Có** — lưu trữ profile người dùng |
| 15 | **Config Module** | Cấu hình service, camera, filter, profile | `config/eyetrax.json`, `src/eyetrax_service/config.py` | File JSON | `Settings` dataclass | **Gộp** — hộp nhỏ hoặc ghi chú, không cần module riêng lớn |
| 16 | **Webcam Input Module** | Thu frame từ camera | `src/eyetrax/utils/video.py` | Thiết bị camera (`camera_index`) | Frame OpenCV (numpy) | **Có** — nguồn đầu vào vật lý |
| 17 | **Browser DOM** | Đích tương tác click/scroll | DOM API trong `gaze_overlay.js` | Tọa độ viewport, blink event | `element.click()`, `scrollBy()` | **Có** — đầu ra cuối cùng |
| 18 | **Utils Module** | Helper: màn hình, vẽ, video | `src/eyetrax/utils/` | — | Kích thước màn hình, frame generator | **Không** — helper nội bộ |
| 19 | **Standalone Apps** | Demo desktop, virtual cam, build model CLI | `src/eyetrax/app/` | — | — | **Không** — ngoài luồng Extension |
| 20 | **Scripts PowerShell** | Khởi chạy service | `scripts/*.ps1` | — | Process `eyetrax-service` | **Không** — tiện ích triển khai |

**Xác nhận:** **Desktop Controller không tồn tại** trong source code (đã grep toàn repo — chỉ xuất hiện trong tài liệu loại trừ).

---

## 2. Cây thư mục / module chính

```
EyeTrax/
├── chrome-extension/                    # Chrome Extension (MV3)
│   ├── manifest.json                    # Khai báo permissions, SW, content scripts
│   ├── background/
│   │   └── service_worker.js            # Service Worker — WebSocket client
│   ├── content/
│   │   ├── gaze_overlay.js              # GazeOverlay — overlay + DOM interaction
│   │   └── gaze_overlay.css
│   ├── popup/
│   │   ├── popup.html
│   │   └── popup.js                     # Popup UI — REST API client
│   ├── pages/
│   │   └── demo.html                    # Demo tĩnh (không trong manifest)
│   └── icons/
│
├── config/
│   └── eyetrax.json                     # Cấu hình mặc định (host, port, filter, 9p)
│
├── models/
│   └── *.pkl                            # Profile hiệu chuẩn (gitignored)
│
├── scripts/                             # PowerShell launch helpers
│   ├── start_tracking.ps1
│   ├── run_daily.ps1
│   ├── run_service_daily.ps1
│   └── first_calibration.ps1
│
├── src/
│   ├── eyetrax/                         # Core library
│   │   ├── gaze.py                      # GazeEstimator
│   │   ├── constants.py
│   │   ├── cli.py
│   │   ├── calibration/                 # 9p, 5p, dense, lissajous, adaptive
│   │   │   ├── common.py
│   │   │   ├── nine_point.py            # Mặc định cho Extension
│   │   │   ├── five_point.py
│   │   │   ├── dense_grid.py
│   │   │   ├── lissajous.py
│   │   │   └── adaptive.py
│   │   ├── models/                      # ridge, elastic_net, svr, tiny_mlp
│   │   │   ├── base.py
│   │   │   └── ridge.py                 # Mặc định
│   │   ├── filters/                     # kalman, kalman_ema, kde, noop
│   │   │   ├── base.py
│   │   │   └── kalman_ema.py            # Mặc định
│   │   ├── utils/
│   │   │   ├── video.py                 # open_camera, iter_frames
│   │   │   ├── screen.py
│   │   │   └── draw.py
│   │   └── app/                         # Standalone (ngoài Extension)
│   │       ├── demo.py
│   │       ├── virtualcam.py
│   │       └── build_model.py
│   │
│   └── eyetrax_service/                 # Python backend
│       ├── main.py                      # Entry: eyetrax-service
│       ├── config.py                    # Settings loader
│       ├── gaze_loop.py                 # GazeLoop orchestrator
│       ├── session.py                   # TrackingPhase, SetupProgress
│       ├── onboarding.py                # Camera/posture/accuracy (OpenCV UI)
│       └── routes/
│           ├── health.py                # GET /health
│           ├── websocket.py             # WS /gaze
│           ├── tracking.py              # POST /tracking/*
│           └── profile.py               # GET/POST /profile/*
│
├── docs/                                # Tài liệu phân tích UML
├── pyproject.toml
└── README.md
```

---

## 3. Phân tích từng module chính

### 3.1. Popup / UI Module

- **Vị trí source:** `chrome-extension/popup/popup.js`, `chrome-extension/popup/popup.html`
- **Chức năng:** Giao diện 3 tab (Control / Calibration / Settings); wizard onboarding (camera → tư thế → hiệu chuẩn 9 điểm → accuracy); kiểm tra kết nối server; bắt đầu/dừng tracking; quản lý danh sách profile; lưu cài đặt scroll/click vào `chrome.storage.sync`.
- **Thành phần con:** State-driven UI (`state` object), `ONBOARDING_STEPS`, REST helper (`fetch` tới `http://127.0.0.1:8765`), tab renderers.
- **Dữ liệu đầu vào:** Thao tác người dùng; response từ `GET /health`, `POST /tracking/*`, `GET /profile/list`.
- **Dữ liệu đầu ra:** REST request (JSON); `chrome.runtime.sendMessage({ type: 'RECONNECT' })` sau `finish`; `chrome.runtime.sendMessage({ type: 'STOP_TRACKING' })` khi dừng.
- **Module phụ thuộc:** Python Gaze Service (REST API).
- **Module được gọi bởi:** Người dùng (click popup).
- **Ghi chú:** Không tham gia vòng lặp gaze realtime; chỉ kích hoạt Service Worker kết nối WS.

---

### 3.2. Service Worker Module

- **Vị trí source:** `chrome-extension/background/service_worker.js`
- **Chức năng:** Duy trì WebSocket tới `ws://127.0.0.1:8765/gaze`; nhận gaze JSON và broadcast tới tab active; tự reconnect (exponential backoff); `chrome.alarms` keep-alive; inject động content script nếu thiếu.
- **Thành phần con:** `connect()`, `handleGaze()`, `sendToTab()`, `injectAndSend()`, `fetchHealth()`, message handler.
- **Dữ liệu đầu vào:** Gaze JSON từ WebSocket; message từ Popup (`RECONNECT`, `STOP_TRACKING`).
- **Dữ liệu đầu ra:** `chrome.tabs.sendMessage({ type: 'EYETRAX_GAZE', gaze })`; `EYETRAX_STOP`; badge icon status.
- **Module phụ thuộc:** WebSocket Module (Python), Gaze Overlay (qua Chrome message).
- **Module được gọi bởi:** Popup (RECONNECT/STOP), Chrome (alarm, startup).
- **Ghi chú:** MV3 service worker — không giữ state lâu nếu không có alarm.

---

### 3.3. Gaze Overlay Module

- **Vị trí source:** `chrome-extension/content/gaze_overlay.js`, `chrome-extension/content/gaze_overlay.css`
- **Chức năng:** Hiển thị chấm gaze và FPS; chuyển tọa độ màn hình → viewport (`toViewport`); hit-test DOM (`elementFromPoint`, debounce 80ms); blink-click (vùng giữa 80% màn hình); blink-scroll (vùng trên/dưới 10%).
- **Thành phần con:** Overlay DOM elements, scroll zones, toast, settings loader từ `chrome.storage.sync`.
- **Dữ liệu đầu vào:** `{ type: 'EYETRAX_GAZE', gaze: { x, y, blink, fps, ts } }`; settings (scrollEnabled, clickEnabled, …).
- **Dữ liệu đầu ra:** `element.click()`, `window.scrollBy()`; highlight element; ẩn overlay khi `EYETRAX_STOP`.
- **Module phụ thuộc:** Service Worker (message), Browser DOM.
- **Module được gọi bởi:** Service Worker; Chrome (content script auto-inject trên `<all_urls>`).
- **Ghi chú:** Trong tài liệu gọi là **GazeOverlay**; implementation là IIFE trong content script, không có class riêng.

---

### 3.4. Python Gaze Service Module

- **Vị trí source:** `src/eyetrax_service/main.py`, `src/eyetrax_service/routes/*`
- **Chức năng:** Khởi tạo FastAPI app + uvicorn trên `127.0.0.1:8765`; đăng ký router health/tracking/profile/websocket; quản lý lifespan (start/stop GazeLoop); CORS cho Extension.
- **Thành phần con:** `create_app()`, routers (`health`, `tracking`, `profile`, `websocket`), `GazeLoop` trong `app.state`.
- **Dữ liệu đầu vào:** HTTP request, WebSocket connect.
- **Dữ liệu đầu ra:** JSON REST response; gaze stream qua WS.
- **Module phụ thuộc:** GazeLoop, Config Module.
- **Module được gọi bởi:** Popup (REST), Service Worker (WS), scripts PowerShell (`eyetrax-service`).
- **Ghi chú:** Entry point CLI: `eyetrax-service` (định nghĩa trong `pyproject.toml`).

---

### 3.5. GazeLoop Module

- **Vị trí source:** `src/eyetrax_service/gaze_loop.py`
- **Chức năng:** Orchestrator backend: quản lý session onboarding; load/save profile; chạy calibration; khởi động daemon thread `_run()`; pub/sub broadcast gaze tới WebSocket subscribers.
- **Thành phần con:** `begin_tracking_session()`, `run_calibration()`, `load_profile()`, `save_profile()`, `prepare_smoother()`, `start()`, `stop()`, `subscribe()`, `_broadcast()`, `_run()`.
- **Dữ liệu đầu vào:** Webcam frame; `Settings`; profile `.pkl`; API step commands.
- **Dữ liệu đầu ra:** Gaze JSON payload; `session_dict()`; file `.pkl`.
- **Module phụ thuộc:** GazeEstimator, Calibration, Smoother, Webcam utils, Profile Storage, Session/Onboarding.
- **Module được gọi bởi:** REST routes, WebSocket route, `main.py` lifespan.
- **Ghi chú:** Pipeline trong `_run()`: `extract_features → predict → smoother.step → _broadcast`.

---

### 3.6. GazeEstimator (Tracking Module)

- **Vị trí source:** `src/eyetrax/gaze.py`
- **Chức năng:** MediaPipe Face Landmarker trích xuất landmark mắt; tính EAR phát hiện blink; `train()` sau calibration; `predict()` qua ML model (Ridge mặc định); `save_model()` / `load_model()`.
- **Thành phần con:** MediaPipe task cache (`~/.cache/eyetrax/mediapipe/`), `BaseModel` (Ridge), feature extraction, blink detection.
- **Dữ liệu đầu vào:** Video frame (numpy BGR); feature/target arrays (khi train).
- **Dữ liệu đầu ra:** `(features, blink)`; `(x_raw, y_raw)` pixel; model pickle.
- **Module phụ thuộc:** ML Model Module (`models/ridge.py`), MediaPipe (thư viện ngoài — không vẽ riêng).
- **Module được gọi bởi:** GazeLoop, Calibration Module.
- **Ghi chú:** Gộp RidgeModel bên trong — không cần hộp ML riêng trên sơ đồ mức đồ án.

---

### 3.7. Calibration Module (9 điểm)

- **Vị trí source:** `src/eyetrax/calibration/nine_point.py` (mặc định), `common.py`, các file 5p/dense/lissajous
- **Chức năng:** Hiển thị 9 điểm lưới trên màn hình; chờ khuôn mặt 2 giây; thu mẫu feature tại mỗi điểm; gọi `gaze_estimator.train(feats, targs)`.
- **Thành phần con:** `wait_for_face_and_countdown`, `compute_grid_points`, `_pulse_and_capture`, `run_9_point_calibration`.
- **Dữ liệu đầu vào:** Webcam frame; tọa độ 9 điểm màn hình; `GazeEstimator`.
- **Dữ liệu đầu ra:** Model đã train (trong `GazeEstimator`); sau đó `save_profile()` → `.pkl`.
- **Module phụ thuộc:** GazeEstimator, Webcam, Screen utils.
- **Module được gọi bởi:** GazeLoop (`run_calibration`), route `POST /tracking/step/calibrate`, `POST /profile/calibrate`.
- **Ghi chú:** Mặc định `calibration_method: "9p"` trong `config/eyetrax.json`.

---

### 3.8. Smoothing / Filter Module

- **Vị trí source:** `src/eyetrax/filters/` — mặc định `kalman_ema.py`
- **Chức năng:** Làm mượt tọa độ gaze sau predict; `KalmanEMASmoother` = Kalman filter + EMA (`ema_alpha` từ config).
- **Thành phần con:** `BaseSmoother`, `KalmanSmoother`, `KalmanEMASmoother`, `KDESmoother`, `NoSmoother`; factory `make_kalman()`.
- **Dữ liệu đầu vào:** `(x_raw, y_raw)` integer pixel.
- **Dữ liệu đầu ra:** `(x, y)` đã làm mượt.
- **Module phụ thuộc:** OpenCV Kalman (thư viện ngoài); GazeEstimator (khi `tune()`).
- **Module được gọi bởi:** GazeLoop (`_build_smoother`, `_run()`).
- **Ghi chú:** `prepare_smoother()` gọi trước `start()` — kalman variants mở cửa sổ OpenCV khi tune.

---

### 3.9. Profile / Storage Module

- **Vị trí source:** `models/*.pkl`, `src/eyetrax/models/base.py`, `GazeLoop.load_profile()` / `save_profile()`, `config.py` (`model_file()`)
- **Chức năng:** Lưu/tải model hiệu chuẩn dạng pickle; danh sách profile; mặc định `models/main.pkl`.
- **Thành phần con:** `BaseModel.save()` / `load()`, `list_profiles()`, `Settings.models_path()`.
- **Dữ liệu đầu vào:** Model đã train (Ridge + StandardScaler).
- **Dữ liệu đầu ra:** File `models/<profile_name>.pkl`; danh sách tên profile.
- **Module phụ thuộc:** Filesystem.
- **Module được gọi bởi:** GazeLoop, route `/profile/*`, CLI `--profile`.
- **Ghi chú:** `models/*.pkl` gitignored — dữ liệu cá nhân người dùng.

---

### 3.10. Config Module

- **Vị trí source:** `config/eyetrax.json`, `src/eyetrax_service/config.py`
- **Chức năng:** Cấu hình host/port (8765), camera_index, filter (`kalman_ema`), calibration_method (`9p`), profile default (`main`), models_dir.
- **Thành phần con:** `ServiceSettings`, `GazeSettings`, `ProfileSettings`, `Settings.load()`.
- **Dữ liệu đầu vào:** File JSON; CLI override (`--port`, `--config`).
- **Dữ liệu đầu ra:** `Settings` dataclass.
- **Module phụ thuộc:** Không.
- **Module được gọi bởi:** `main.py`, `GazeLoop`.
- **Ghi chú:** Trên sơ đồ có thể ghi chú nhỏ hoặc bỏ qua — không phải luồng runtime chính.

---

### 3.11. Webcam Input Module

- **Vị trí source:** `src/eyetrax/utils/video.py`
- **Chức năng:** `open_camera(camera_index)` mở thiết bị; `iter_frames(cap)` generator đọc frame liên tục.
- **Thành phần con:** OpenCV `VideoCapture` wrapper.
- **Dữ liệu đầu vào:** `camera_index` (mặc định 0).
- **Dữ liệu đầu ra:** Frame BGR (numpy array).
- **Module phụ thuộc:** Webcam hardware, OpenCV (thư viện ngoài).
- **Module được gọi bởi:** GazeLoop `_run()`, Calibration, Onboarding.
- **Ghi chú:** Thể hiện trên sơ đồ như thiết bị ngoài "Webcam".

---

### 3.12. Session / Onboarding Module

- **Vị trí source:** `src/eyetrax_service/session.py`, `src/eyetrax_service/onboarding.py`
- **Chức năng:** State machine wizard (`TrackingPhase`, `SetupProgress`); kiểm tra camera (`check_camera`); hướng dẫn tư thế; test độ chính xác gaze (OpenCV UI).
- **Thành phần con:** `SessionInfo`, `begin_tracking_session()`, `finish_tracking()`, các hàm onboarding.
- **Dữ liệu đầu vào:** API step request từ Popup.
- **Dữ liệu đầu ra:** `session_dict()` với `camera_ok`, `posture_ok`, `calibrated_ok`, `accuracy_ok`, `ready_for_tracking`.
- **Module phụ thuộc:** GazeEstimator, Webcam.
- **Module được gọi bởi:** GazeLoop, routes `/tracking/step/*`.
- **Ghi chú:** Gộp vào GazeLoop trên sơ đồ module — không cần hộp riêng.

---

## 4. Phân tích quan hệ giữa các module

### 4.1. Quan hệ Chrome Extension ↔ Backend

**Popup / UI Module → Python Gaze Service Module**

- **Loại quan hệ:** REST API (HTTP)
- **Dữ liệu truyền đi:** `GET /health`; `POST /tracking/start|finish|stop`; `POST /tracking/step/camera|posture|calibrate|accuracy`; `GET /profile/list`; `POST /profile/load`
- **Mục đích:** Onboarding, điều khiển session, quản lý profile
- **Vẽ trong sơ đồ:** **Có** — nhãn `REST API`

---

**Popup / UI Module → Service Worker Module**

- **Loại quan hệ:** Chrome runtime message
- **Dữ liệu truyền đi:** `{ type: 'RECONNECT' }`, `{ type: 'STOP_TRACKING' }`
- **Mục đích:** Kích hoạt WS sau `finish`; ngắt WS và ẩn overlay khi dừng
- **Vẽ trong sơ đồ:** **Có** — nhãn `Chrome Message`

---

**Service Worker Module → WebSocket Module (Gaze Service)**

- **Loại quan hệ:** WebSocket client ↔ server
- **Dữ liệu truyền đi:** `{"type":"gaze","x":int,"y":int,"blink":bool,"fps":float,"ts":float}` hoặc `{"type":"ping"}`
- **Mục đích:** Nhận gaze realtime ~30 fps
- **Vẽ trong sơ đồ:** **Có** — nhãn `WebSocket`

---

**Service Worker Module → Gaze Overlay Module**

- **Loại quan hệ:** Chrome tabs message (`chrome.tabs.sendMessage`)
- **Dữ liệu truyền đi:** `{ type: 'EYETRAX_GAZE', gaze }`, `{ type: 'EYETRAX_STOP' }`
- **Mục đích:** Relay gaze tới tab active; dừng overlay
- **Vẽ trong sơ đồ:** **Có** — nhãn `Chrome Message`

---

**Gaze Overlay Module → Browser DOM**

- **Loại quan hệ:** DOM API
- **Dữ liệu truyền đi:** Tọa độ viewport; blink trigger
- **Mục đích:** `elementFromPoint`, `click()`, `scrollBy()`
- **Vẽ trong sơ đồ:** **Có** — nhãn `DOM click/scroll`

---

### 4.2. Quan hệ Backend nội bộ

**REST API Routes → GazeLoop Module**

- **Loại quan hệ:** Gọi hàm (sync/async qua executor)
- **Dữ liệu truyền đi:** Request body (profile_name, method); session state
- **Mục đích:** Điều khiển onboarding và lifecycle tracking
- **Vẽ trong sơ đồ:** **Gộp** — Routes nằm trong khối Gaze Service

---

**WebSocket Module → GazeLoop Module**

- **Loại quan hệ:** Pub/Sub (`subscribe()` → `asyncio.Queue`)
- **Dữ liệu truyền đi:** Gaze JSON payload
- **Mục đích:** Push stream tới Extension client
- **Vẽ trong sơ đồ:** **Có** — mũi tên nội bộ Gaze Service hoặc GazeLoop → WS

---

**GazeLoop Module → Webcam Input Module**

- **Loại quan hệ:** Gọi hàm
- **Dữ liệu truyền đi:** `camera_index`; nhận frame BGR
- **Mục đích:** Nguồn video cho vòng lặp tracking và calibration
- **Vẽ trong sơ đồ:** **Có** — nhãn `Frame`

---

**GazeLoop Module → GazeEstimator Module**

- **Loại quan hệ:** Gọi hàm
- **Dữ liệu truyền đi:** Frame → `(features, blink)` → `(x_raw, y_raw)`
- **Mục đích:** Trích xuất đặc trưng và dự đoán gaze
- **Vẽ trong sơ đồ:** **Có**

---

**GazeEstimator Module → ML Model Module (RidgeModel)**

- **Loại quan hệ:** Gọi hàm nội bộ (`predict`, `train`)
- **Dữ liệu truyền đi:** Feature vector → tọa độ pixel
- **Mục đích:** Ánh xạ đặc trưng mắt → vị trí nhìn trên màn hình
- **Vẽ trong sơ đồ:** **Tùy chọn** — gộp trong GazeEstimator hoặc hộp nhỏ "ML Model"

---

**GazeLoop Module → Smoothing Module**

- **Loại quan hệ:** Gọi hàm (`smoother.step(x_raw, y_raw)`)
- **Dữ liệu truyền đi:** Tọa độ thô → tọa độ mượt
- **Mục đích:** Giảm nhiễu, ổn định chấm gaze
- **Vẽ trong sơ đồ:** **Có**

---

**GazeLoop Module → Calibration Module**

- **Loại quan hệ:** Gọi hàm blocking (`run_9_point_calibration`)
- **Dữ liệu truyền đi:** Webcam + điểm màn hình → model trained
- **Mục đích:** Hiệu chuẩn cá nhân hóa gaze
- **Vẽ trong sơ đồ:** **Có** — nhánh thiết lập (không phải mỗi frame)

---

**GazeLoop Module ↔ Profile / Storage Module**

- **Loại quan hệ:** Đọc/ghi file
- **Dữ liệu truyền đi:** `models/<name>.pkl` (pickle RidgeModel + scaler)
- **Mục đích:** Lưu profile sau calibrate; tải khi returning user
- **Vẽ trong sơ đồ:** **Có** — nhãn `Profile .pkl`

---

**Config Module → GazeLoop / Gaze Service**

- **Loại quan hệ:** Đọc file cấu hình
- **Dữ liệu truyền đi:** `Settings` (host, port, filter, camera_index, …)
- **Mục đích:** Tham số hóa runtime
- **Vẽ trong sơ đồ:** **Tùy chọn** — ghi chú nhỏ

---

### 4.3. Bảng tóm tắt quan hệ chính (theo yêu cầu)

| Quan hệ | Loại | Dữ liệu | Vẽ? |
|---------|------|---------|-----|
| Popup → Python Gaze Service | REST API | JSON request/response | Có |
| ServiceWorker → Python Gaze Service | WebSocket | Gaze JSON | Có |
| ServiceWorker → GazeOverlay | Chrome message | `EYETRAX_GAZE` | Có |
| GazeLoop → Webcam | Gọi hàm | Video frame | Có |
| GazeLoop → GazeEstimator | Gọi hàm | Frame → features → (x,y) | Có |
| GazeEstimator → Model | Gọi hàm | Features → (x_raw, y_raw) | Gộp |
| GazeLoop → Smoother | Gọi hàm | (x_raw, y_raw) → (x, y) | Có |
| GazeLoop → Calibration9P | Gọi hàm | Frames + screen points → trained model | Có |
| GazeLoop ↔ models/*.pkl | Đọc/ghi file | Pickle model | Có |
| GazeOverlay → Browser DOM | DOM API | Click, scroll | Có |

---

## 5. Luồng dữ liệu tổng quát giữa các module

### 5.1. Luồng A — Onboarding (thiết lập, một lần hoặc khi cần)

```
Người dùng
  → Popup UI (chọn profile, bấm từng bước)
  → REST API (/tracking/start, /step/camera, /step/posture, /step/calibrate, /step/accuracy, /finish)
  → GazeLoop (session state)
  → [bước calibrate] Calibration 9 điểm
       → Webcam (frame)
       → GazeEstimator.extract_features (thu mẫu)
       → GazeEstimator.train
       → save_profile → models/<name>.pkl
  → Popup gửi RECONNECT
  → Service Worker kết nối WebSocket
```

| Bước | Input | Output |
|------|-------|--------|
| Popup → REST | Click người dùng, profile name | HTTP JSON |
| REST → GazeLoop | Step command | `session_dict()`, phase update |
| Calibrate | Webcam frames + 9 screen points | Trained RidgeModel |
| Save profile | Model trong memory | `models/main.pkl` (ví dụ) |
| Finish | `ready_for_tracking=true` | `GazeLoop.start()` bật thread |

---

### 5.2. Luồng B — Gaze tracking realtime (vòng lặp ~30 fps)

```
Webcam (hardware)
  → open_camera / iter_frames          [frame BGR, numpy]
  → GazeLoop._run()
  → GazeEstimator.extract_features()   [(features, blink)]
  → [nếu không blink] GazeEstimator.predict()  [(x_raw, y_raw) pixel màn hình]
  → KalmanEMASmoother.step()           [(x, y) đã làm mượt]
  → _broadcast()                       [{"type":"gaze","x","y","blink","fps","ts"}]
  → asyncio.Queue (subscriber)
  → WebSocket /gaze send_json
  → ServiceWorker.handleGaze()
  → chrome.tabs.sendMessage(EYETRAX_GAZE)
  → GazeOverlay.showGaze()
       → toViewport(x, y)              [tọa độ viewport]
       → hiển thị chấm gaze
       → runHitTest() → highlight element
  → [khi blink] onBlinkAction()
       → vùng trên/dưới: scrollBy()
       → vùng giữa: element.click()
  → Browser DOM (phản hồi trang web)
```

| Bước | Input | Output |
|------|-------|--------|
| **Webcam** | Ánh sáng / hình ảnh khuôn mặt | Frame video raw |
| **GazeLoop** | Frame + model đã load + smoother | Điều phối pipeline, tạo JSON |
| **GazeEstimator** | Frame BGR | Landmark features; `(x_raw, y_raw)`; blink flag |
| **Model predict** | Feature vector 1×N | Tọa độ pixel thô trên màn hình |
| **Smoother** | `(x_raw, y_raw)` | `(x, y)` ổn định hơn |
| **JSON gaze** | Tọa độ + metadata | Chuỗi JSON qua WS |
| **ServiceWorker** | JSON gaze | Chrome message tới tab |
| **GazeOverlay** | Gaze object + settings | Vị trí chấm; hành động DOM |
| **DOM** | Click/scroll event | Trang web phản hồi |

**Trường hợp blink:** Khi `features is None` hoặc `blink=true`, GazeLoop gửi `blink: true`, `x:0, y:0` — GazeOverlay dùng `lastGazeVp` để xác định vùng scroll/click.

---

### 5.3. Luồng C — Returning user (đã có profile)

```
Popup → POST /tracking/start
  → GazeLoop kiểm tra models/<profile>.pkl tồn tại
  → load_profile() → model_loaded=true, mode="returning"
  → Bỏ qua bước calibrate (calibrated_ok=true)
  → Các bước camera, posture, accuracy (hoặc skip)
  → finish → start stream
```

---

## 6. Các module / file không nên đưa vào sơ đồ

| Thành phần | Lý do loại |
|------------|------------|
| **Desktop Controller** | Không tồn tại trong source code |
| **OpenCV, MediaPipe, sklearn, FastAPI, uvicorn** | Thư viện ngoài — chỉ ghi trong mô tả kỹ thuật, không vẽ hộp riêng |
| **`src/eyetrax/app/demo.py`** | Demo desktop toàn màn hình — ngoài luồng Extension |
| **`src/eyetrax/app/virtualcam.py`** | Virtual webcam — ngoài luồng Extension |
| **`src/eyetrax/app/build_model.py`** | CLI build model — không dùng trong Extension |
| **`chrome-extension/pages/demo.html`** | Trang demo tĩnh, không trong manifest |
| **`scripts/*.ps1`** | Script khởi chạy — tiện ích triển khai, không phải module logic |
| **`src/eyetrax/utils/draw.py`** | Helper vẽ OpenCV — nội bộ calibration/onboarding |
| **`src/eyetrax/cli.py`** | Shared CLI args — không thuộc luồng Extension |
| **`src/eyetrax/constants.py`** | Chỉ số landmark — chi tiết implementation |
| **`src/eyetrax/_version.py`** | Metadata phiên bản |
| **`src/eyetrax/calibration/five_point.py`, `dense_grid.py`, `lissajous.py`, `adaptive.py`** | Phương pháp calibrate thay thế — mặc định dùng 9p, không cần tách trên sơ đồ |
| **`src/eyetrax/models/elastic_net.py`, `svr.py`, `tiny_mlp.py`** | Model thay thế — mặc định Ridge |
| **`src/eyetrax/filters/kalman.py`, `kde.py`, `noop.py`** | Filter thay thế — mặc định kalman_ema |
| **`gaze_overlay.css`, `popup.html`** | File UI/CSS — chi tiết trình bày, không phải module logic |
| **`icons/`, `LICENSE`, `CITATION.cff`, `uv.lock`** | Tài nguyên / metadata dự án |
| **REST routes từng file** (`health.py`, `tracking.py`, …) | Gộp trong khối Gaze Service |
| **Session / Onboarding chi tiết** | Gộp trong GazeLoop |

---

## 7. Đề xuất sơ đồ cấu trúc module mức báo cáo đồ án

### 7.1. Danh sách 10 module chính đề xuất

| STT | Module trên sơ đồ | Layer |
|-----|-------------------|-------|
| 1 | Người dùng / Chrome Browser | External |
| 2 | Popup UI Module | Chrome Extension |
| 3 | Service Worker Module | Chrome Extension |
| 4 | Gaze Overlay Module | Chrome Extension |
| 5 | Python Gaze Service | Backend |
| 6 | GazeLoop Module | Backend / Core bridge |
| 7 | GazeEstimator Module | Core Processing |
| 8 | Calibration 9 điểm | Core Processing |
| 9 | Smoothing Module | Core Processing |
| 10 | Profile Storage (`models/*.pkl`) | Storage |
| 11 | Webcam | External Input |
| 12 | Browser DOM | External Output |

*(12 thành phần gồm 2 external + 10 logic — phù hợp yêu cầu 8–12 module)*

### 7.2. Bố cục đề xuất

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        NGƯỜI DÙNG / CHROME BROWSER                          │
└─────────────────────────────────────────────────────────────────────────────┘
         │                                    ▲
         │ thao tác                           │ click / scroll
         ▼                                    │
┌──────────────────── CHROME EXTENSION ────────────────────┐
│  ┌─────────────┐   Chrome Msg   ┌──────────────────┐   │
│  │  Popup UI   │───────────────►│ Service Worker   │   │
│  └──────┬──────┘                └────────┬─────────┘   │
│         │ REST API                       │ Chrome Msg    │
│         │                                ▼               │
│         │                       ┌──────────────────┐     │
│         │                       │  Gaze Overlay    │─────┼──► Browser DOM
│         │                       └──────────────────┘     │
└─────────┼──────────────────────────────────────────────┘
          │ REST API                          ▲ WebSocket
          ▼                                   │
┌──────────────── PYTHON GAZE SERVICE ───────────────────┐
│  ┌─────────────────────────────────────────────────┐   │
│  │              GazeLoop Module                     │   │
│  └───────┬──────────────┬──────────────┬──────────┘   │
└──────────┼──────────────┼──────────────┼───────────────┘
           │              │              │
           ▼              ▼              ▼
┌────────────── CORE EYETRAX PROCESSING ──────────────────┐
│  Webcam ──► GazeEstimator ──► Smoothing Module          │
│                 ▲                                        │
│                 │ train                                  │
│         Calibration 9 điểm                               │
└──────────────────────────────────────────────────────────┘
           ▲                              │
           │ Frame                        │ Profile .pkl
           │                              ▼
      [ Webcam ]                  [ Profile Storage ]
```

### 7.3. Nguyên tắc vẽ

- **Trái:** Người dùng, Chrome Browser
- **Trên-trái:** Chrome Extension (3 module)
- **Giữa:** Python Gaze Service + GazeLoop
- **Dưới / phải:** Core Processing (GazeEstimator, Calibration, Smoothing)
- **Ngoài:** Webcam (trái-dưới), Profile Storage (phải), Browser DOM (phải-trên)
- **Mũi tên có nhãn:** REST API, WebSocket, Chrome Message, Frame, Gaze JSON, Profile .pkl, DOM action
- **Không vẽ:** Desktop Controller, thư viện ngoài, file nhỏ

---

## 8. PlantUML — Sơ đồ cấu trúc module

```plantuml
@startuml
title Sơ đồ cấu trúc module hệ thống EyeTrax

skinparam monochrome true
skinparam shadowing false
skinparam defaultFontName Arial
skinparam packageStyle rectangle
skinparam arrowColor black
skinparam rectangleBorderColor black
skinparam rectangleFontColor black

actor "Người dùng" as User

rectangle "Chrome Browser" as Browser {
}

package "Chrome Extension" {
  rectangle "Popup UI Module\n(popup.js)" as Popup
  rectangle "Service Worker Module\n(service_worker.js)" as SW
  rectangle "Gaze Overlay Module\n(gaze_overlay.js)" as Overlay
}

package "Python Gaze Service" as PGS {
  rectangle "GazeLoop Module\n(gaze_loop.py)" as GazeLoop
  note right of GazeLoop
    REST Routes:
    /health, /tracking/*, /profile/*
    WebSocket: /gaze
  end note
}

package "Core EyeTrax Processing" as Core {
  rectangle "GazeEstimator Module\n(gaze.py)" as Estimator
  rectangle "Calibration 9 điểm\n(nine_point.py)" as Calib
  rectangle "Smoothing Module\n(kalman_ema.py)" as Smooth
}

database "Profile Storage\nmodels/*.pkl" as Storage

component "Webcam" as Webcam
component "Browser DOM" as DOM

' --- User interactions ---
User --> Popup : thao tác UI
User --> Browser : duyệt web

' --- Extension internal ---
Popup --> SW : Chrome Message\n(RECONNECT / STOP)
SW --> Overlay : Chrome Message\n(EYETRAX_GAZE)
Overlay --> DOM : DOM click/scroll

' --- Extension <-> Backend ---
Popup --> GazeLoop : REST API\n(/health, /tracking/*, /profile/*)
SW --> GazeLoop : WebSocket\n(Gaze JSON)

' --- Backend <-> Core ---
GazeLoop --> Estimator : gọi hàm\nextract / predict
GazeLoop --> Calib : gọi hàm\n(run_9_point)
GazeLoop --> Smooth : gọi hàm\nstep(x,y)
GazeLoop --> Storage : đọc/ghi\nProfile .pkl

' --- Core pipeline ---
Webcam --> GazeLoop : Frame
Calib --> Estimator : train model
Estimator --> Smooth : (x_raw, y_raw)

' --- Output path ---
GazeLoop --> SW : Gaze JSON\nqua WebSocket
Overlay --> Browser : overlay UI

@enduml
```

**Ghi chú khi vẽ lại bằng tay / draw.io:**

- Dùng hình chữ nhật đơn giản, nền trắng, viền đen.
- Nhóm 3 khối Extension trong một khung lớn.
- GazeLoop đại diện cho cả FastAPI service (routes gộp bên trong).
- ML Model (Ridge) gộp trong GazeEstimator — không cần hộp riêng.
- Mũi tên WebSocket đi từ GazeLoop (hoặc Gaze Service) tới Service Worker.

---

## 9. Mô tả đưa vào Word (8–10 dòng)

Hệ thống EyeTrax được tổ chức theo kiến trúc module phân tầng, gồm ba nhóm chính: Chrome Extension (giao diện và tương tác trình duyệt), Python Gaze Service (giao tiếp API/WebSocket và điều phối phiên tracking), và Core EyeTrax (xử lý ảnh, ước lượng gaze, hiệu chuẩn và làm mượt). Chrome Extension gồm Popup UI (điều khiển onboarding và tracking qua REST API), Service Worker (nhận luồng gaze realtime qua WebSocket) và Gaze Overlay (hiển thị chấm gaze, thực hiện click/scroll trên DOM). Python Gaze Service với module GazeLoop đóng vai trò trung tâm: quản lý trạng thái phiên, điều phối vòng lặp xử lý từ webcam và phát broadcast dữ liệu gaze dạng JSON. Core EyeTrax thực hiện trích xuất đặc trưng khuôn mặt (GazeEstimator), hiệu chuẩn chín điểm (Calibration), dự đoán tọa độ nhìn và làm mượt bằng bộ lọc Kalman-EMA (Smoothing). Module Profile Storage lưu trữ mô hình hiệu chuẩn cá nhân dưới dạng file `.pkl` trong thư mục `models/`. Webcam là nguồn dữ liệu video đầu vào; Browser DOM là đích cuối cùng nơi hệ thống thực hiện thao tác click và scroll. Kiến trúc module tách biệt rõ client (Extension), server (Python Service) và lõi xử lý (Core), giúp hệ thống dễ bảo trì, dễ mở rộng và phù hợp triển khai cục bộ trên máy người dùng.

---

## Phụ lục — Kiểm tra đối chiếu source

| Hạng mục | Trạng thái |
|----------|------------|
| Chrome Extension MV3 | Đạt — `manifest.json` v0.4.0 |
| Python Gaze Service port 8765 | Đạt — `config/eyetrax.json` |
| Calibration 9 điểm mặc định | Đạt — `calibration_method: "9p"` |
| Filter kalman_ema mặc định | Đạt — `filter: "kalman_ema"` |
| WebSocket `/gaze` | Đạt — `routes/websocket.py` |
| GazeOverlay blink-click/scroll | Đạt — `gaze_overlay.js` |
| Profile `models/*.pkl` | Đạt — `GazeLoop.save_profile()` |
| Desktop Controller | **Không có** — đã xác nhận |
| Dashboard web riêng | **Không có** |

---

*Tài liệu phân tích dựa trên source code repo EyeTrax phiên bản Extension 0.4.0, ngày 05/06/2026.*
