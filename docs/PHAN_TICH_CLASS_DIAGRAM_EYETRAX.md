# Phân tích Class Diagram — EyeTrax

**Mục đích:** Chuẩn bị dữ liệu đầu vào để vẽ biểu đồ lớp UML (StarUML / PlantUML) cho báo cáo đồ án.  
**Phạm vi phân tích:** Source code hiện tại trong repo `EyeTrax` (phiên bản 0.4.0).  
**Ngày phân tích:** 05/06/2026

**Phạm vi biểu đồ đề xuất:** Chrome Extension + Python Gaze Service + thư viện core `eyetrax`.  
**Loại trừ:** Desktop Controller (không tồn tại), ứng dụng desktop độc lập (`demo.py`, `virtualcam.py`), điều khiển chuột toàn hệ điều hành.

---

## 1. Tổng quan kiến trúc class/module của hệ thống

### 1.1 Hệ thống hiện tại gồm những phần nào?

EyeTrax là hệ thống **theo dõi ánh mắt qua webcam** và **tương tác trang web trong Chrome**, gồm 4 tầng chính:

| Tầng | Thư mục / Package | Công nghệ | Vai trò |
|------|-------------------|-----------|---------|
| **Core Library** | `src/eyetrax/` | Python (OpenCV, MediaPipe, scikit-learn) | Trích xuất đặc trưng mắt, huấn luyện/dự đoán gaze, hiệu chuẩn, làm mượt |
| **Gaze Service (Backend)** | `src/eyetrax_service/` | FastAPI + uvicorn + WebSocket | API REST + stream gaze JSON cho Extension |
| **Chrome Extension** | `chrome-extension/` | JavaScript MV3 | Popup điều khiển, service worker nhận WS, content script overlay + click/scroll |
| **Dữ liệu & cấu hình** | `config/`, `models/` | JSON + pickle | Cấu hình service; profile hiệu chuẩn (`.pkl`) |

**Không có:** React/Vue Dashboard, Desktop Controller, backend đám mây.

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Chrome Extension (MV3)                          │
│  popup.js ──HTTP──►  service_worker.js ──WS──►  gaze_overlay.js     │
└──────────────────────────────┬──────────────────────────────────────┘
                               │ localhost:8765
┌──────────────────────────────▼──────────────────────────────────────┐
│              EyeTrax Gaze Service (FastAPI)                        │
│  routes/* ──► GazeLoop ──► GazeEstimator + BaseSmoother             │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────┐
│                    Core Library (eyetrax)                          │
│  gaze.py │ models/ │ filters/ │ calibration/ │ utils/              │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
                    Webcam ──► MediaPipe ──► ML Model ──► models/*.pkl
```

### 1.2 Backend có những module/class chính nào?

**Package `eyetrax_service` (Web Server):**

| Class / Module | File | Vai trò |
|----------------|------|---------|
| `EyeTrax Gaze Service` (facade) | `main.py`, `routes/*` | FastAPI app, đăng ký router, lifespan |
| `GazeLoop` | `gaze_loop.py` | Orchestrator: webcam → gaze → broadcast WS |
| `Settings` (+ nested dataclasses) | `config.py` | Đọc `config/eyetrax.json` |
| `SessionInfo`, `SetupProgress`, `TrackingPhase` | `session.py` | Trạng thái onboarding / tracking |
| `onboarding` (module) | `onboarding.py` | Kiểm tra camera, hướng dẫn tư thế, test độ chính xác |
| Routes | `routes/health.py`, `websocket.py`, `tracking.py`, `profile.py` | REST + WebSocket endpoints |

**Package `eyetrax` (Core):**

| Class / Module | File | Vai trò |
|----------------|------|---------|
| `GazeEstimator` | `gaze.py` | MediaPipe landmarks + blink + ML predict |
| `BaseModel` + implementations | `models/base.py`, `ridge.py`, … | Hồi quy tọa độ gaze |
| `BaseSmoother` + implementations | `filters/base.py`, `kalman_ema.py`, … | Làm mượt tọa độ |
| Calibration modules | `calibration/nine_point.py`, … | Thu mẫu 9 điểm, 5 điểm, … |
| Utils | `utils/video.py`, `screen.py`, `draw.py` | Mở webcam, kích thước màn hình |

### 1.3 Frontend hoặc Dashboard có những component/class chính nào?

**Không có Dashboard web riêng (React/Vue).** Giao diện người dùng là **Chrome Extension popup**:

| Logical Class | File | Vai trò |
|---------------|------|---------|
| `PopupExtension` | `popup/popup.js`, `popup.html` | 3 tab (Control / Calibration / Settings), wizard onboarding, gọi REST API |
| `DemoPage` (tùy chọn) | `pages/demo.html` | Trang demo độc lập, kết nối WS trực tiếp |

Popup quản lý state-driven UI: kết nối server, danh sách profile, bước onboarding, lưu cài đặt vào `chrome.storage.sync`.

### 1.4 Chrome Extension có những file/class/module chính nào?

| Thành phần | File | Vai trò |
|------------|------|---------|
| `manifest.json` | `chrome-extension/manifest.json` | MV3: permissions, service worker, content scripts |
| `ServiceWorker` | `background/service_worker.js` | WebSocket client, reconnect, broadcast gaze tới tab |
| `GazeOverlay` | `content/gaze_overlay.js` | Hiển thị chấm gaze, hit-test DOM, blink-click, blink-scroll |
| `PopupExtension` | `popup/popup.js` | HTTP client tới service, điều khiển tracking |
| CSS | `content/gaze_overlay.css` | Style overlay, vùng scroll, hiệu ứng focus |

### 1.5 Luồng xử lý chính của hệ thống

#### Luồng A — Khởi động & Onboarding (lần đầu)

1. User mở **Popup** → `GET /health` kiểm tra service.
2. `POST /tracking/start` → `GazeLoop.begin_tracking_session()` xác định `first_time` / `returning`.
3. Lần lượt: `POST /tracking/step/camera` → `step/posture` → `step/calibrate` (9 điểm) → `step/accuracy`.
4. `POST /tracking/finish` → `GazeLoop.finish_tracking()` → bật background thread stream gaze.
5. Popup gửi `chrome.runtime.sendMessage({type:'RECONNECT'})` → **ServiceWorker** kết nối `ws://127.0.0.1:8765/gaze`.

#### Luồng B — Gaze Tracking (runtime)

```
Webcam
  → GazeLoop._run()
    → GazeEstimator.extract_features(frame)  // landmarks + blink
    → GazeEstimator.predict(features)      // tọa độ màn hình
    → BaseSmoother.step(x, y)              // làm mượt
    → JSON {"type":"gaze","x","y","blink","fps","ts"}
  → WebSocket /gaze
  → ServiceWorker.handleGaze()
  → GazeOverlay.showGaze()
    → runHitTest() highlight phần tử
    → onBlinkAction() → click hoặc scroll
```

#### Luồng C — Hiệu chuẩn 9 điểm

1. `run_9_point_calibration(estimator, camera_index)` mở OpenCV fullscreen.
2. Hiển thị lần lượt 9 điểm lưới → thu `(features, screen_xy)`.
3. `GazeEstimator.train(X, y)` → `save_profile(name)` → `models/<name>.pkl`.

#### Luồng D — Người dùng quay lại (đã có profile)

Chỉ cần: camera → posture → finish (bỏ qua calibrate/accuracy).

---

## 2. Danh sách class chính nên đưa vào Class Diagram

> Ghi chú: Extension dùng JavaScript thủ tục (không có ES6 class). Trong UML ghi stereotype `<<extension>>` cho các module logic.

---

### EyeTrax Gaze Service

* **File:** `src/eyetrax_service/main.py`, `src/eyetrax_service/routes/*.py`
* **Vai trò:** Lớp facade — FastAPI application nhận HTTP/WebSocket từ Extension, ủy quyền cho `GazeLoop`.
* **Thuộc tính chính:** `gaze_loop: GazeLoop`, `settings: Settings`
* **Phương thức chính:** `create_app()`, `GET /health`, `POST /tracking/*`, `POST /profile/*`, `WS /gaze`
* **Ghi chú:** **Có** — đại diện tầng Communication / Web Server, là điểm vào của Extension.

---

### GazeLoop

* **File:** `src/eyetrax_service/gaze_loop.py`
* **Vai trò:** Orchestrator trung tâm — quản lý session, profile, calibration, vòng lặp gaze trong background thread, pub/sub WebSocket.
* **Thuộc tính chính:** `_settings`, `_estimator`, `_smoother`, `session`, `model_loaded`, `active_profile`, `_subscribers`, `_thread`
* **Phương thức chính:** `begin_tracking_session()`, `run_calibration()`, `load_profile()`, `save_profile()`, `finish_tracking()`, `start()`, `stop_tracking()`, `_run()`, `subscribe()`, `_broadcast()`
* **Ghi chú:** **Có** — lớp quan trọng nhất của backend, nối tất cả thành phần xử lý gaze.

---

### Settings

* **File:** `src/eyetrax_service/config.py`
* **Vai trò:** Đọc và cung cấp cấu hình service từ `config/eyetrax.json`.
* **Thuộc tính chính:** `service: ServiceSettings` (host, port), `gaze: GazeSettings` (camera, filter, calibration_method), `profile: ProfileSettings` (default, models_dir)
* **Phương thức chính:** `load(path)`, `models_path()`, `model_file(name)`
* **Ghi chú:** **Có** — thể hiện lớp cấu hình / Storage config phía server.

---

### SessionInfo

* **File:** `src/eyetrax_service/session.py`
* **Vai trò:** Trạng thái phiên tracking và tiến trình onboarding.
* **Thuộc tính chính:** `phase: TrackingPhase`, `mode`, `setup: SetupProgress`, `accuracy_mae_px`, `last_message`
* **Phương thức chính:** (qua `SetupProgress`) `ready_for_tracking()`, `to_dict()`, `steps_for_first_time()`, `steps_for_returning()`
* **Ghi chú:** **Có** — mô tả luồng Start Tracking trong báo cáo.

---

### GazeEstimator

* **File:** `src/eyetrax/gaze.py`
* **Vai trò:** Lõi gaze estimation — MediaPipe Face Landmarker, chuẩn hóa landmark, phát hiện nháy mắt (EAR), huấn luyện/dự đoán qua ML model.
* **Thuộc tính chính:** `model: BaseModel`, `_face_landmarker`, `_ear_history`, `_blink_ratio`
* **Phương thức chính:** `extract_features(image)`, `train(X, y)`, `predict(X)`, `load_model(path)`, `save_model(path)`, `close()`
* **Ghi chú:** **Có** — trung tâm Gaze Processing Layer.

---

### BaseModel *(abstract)*

* **File:** `src/eyetrax/models/base.py`
* **Vai trò:** Interface chung cho mô hình hồi quy gaze (train/predict/save/load).
* **Thuộc tính chính:** `scaler: StandardScaler`, `variable_scaling`
* **Phương thức chính:** `train()`, `predict()`, `save()`, `load()`, `_native_train()`, `_native_predict()` *(abstract)*
* **Ghi chú:** **Có** — thể hiện abstraction ML layer.

---

### RidgeModel

* **File:** `src/eyetrax/models/ridge.py`
* **Vai trò:** Implementation mặc định của `BaseModel` (sklearn Ridge).
* **Thuộc tính chính:** `model: Ridge`, `alpha: float`
* **Phương thức chính:** `_native_train()`, `_native_predict()`
* **Ghi chú:** **Có** — đại diện 1 concrete model (tránh vẽ 4 model giống nhau).

---

### BaseSmoother *(abstract)*

* **File:** `src/eyetrax/filters/base.py`
* **Vai trò:** Interface làm mượt tọa độ gaze.
* **Thuộc tính chính:** `debug: dict`
* **Phương thức chính:** `step(x, y) → Tuple[int, int]`
* **Ghi chú:** **Có** — abstraction Gaze Processing (filter).

---

### KalmanEMASmoother

* **File:** `src/eyetrax/filters/kalman_ema.py` (kế thừa `KalmanSmoother` → `BaseSmoother`)
* **Vai trò:** Bộ lọc mặc định trong config (`filter: "kalman_ema"`) — Kalman + EMA.
* **Thuộc tính chính:** `kf: KalmanFilter`, `ema_alpha`, `ema_x`, `ema_y`
* **Phương thức chính:** `step()`, `tune(estimator, camera_index)`
* **Ghi chú:** **Có** — đại diện smoothing layer (1 implementation đủ cho báo cáo).

---

### Calibration9P `<<module>>`

* **File:** `src/eyetrax/calibration/nine_point.py`
* **Vai trò:** Hiệu chuẩn 9 điểm lưới 3×3 — thu mẫu và gọi `GazeEstimator.train()`.
* **Thuộc tính chính:** —
* **Phương thức chính:** `run_9_point_calibration(estimator, camera_index)`
* **Ghi chú:** **Có** — yêu cầu đồ án nhắc calibration 9 điểm; code là function module, không phải class.

---

### PopupExtension `<<extension>>`

* **File:** `chrome-extension/popup/popup.js`
* **Vai trò:** UI điều khiển — onboarding wizard, start/stop tracking, load/calibrate profile, settings.
* **Thuộc tính chính:** `state` (serverConnected, phase, setup, profiles, onboarding), `API = 'http://127.0.0.1:8765'`
* **Phương thức chính:** `fetchHealth()`, `postJson()`, `handleStartTracking()`, `executeOnboardingStep()`, `finishTracking()`, `saveSettings()`
* **Ghi chú:** **Có** — đại diện Dashboard/UI layer (thay cho React dashboard không tồn tại).

---

### ServiceWorker `<<extension>>`

* **File:** `chrome-extension/background/service_worker.js`
* **Vai trò:** WebSocket client — nhận gaze stream, reconnect, broadcast tới content script.
* **Thuộc tính chính:** `ws`, `connectionStatus`, `autoReconnect`, `serviceInfo`
* **Phương thức chính:** `connect()`, `disconnect()`, `handleGaze()`, `sendToTab()`, `fetchHealth()`, `scheduleReconnect()`
* **Ghi chú:** **Có** — cầu nối real-time giữa service và overlay.

---

### GazeOverlay `<<extension>>`

* **File:** `chrome-extension/content/gaze_overlay.js`
* **Vai trò:** Interaction layer — hiển thị chấm gaze, hit-test phần tử DOM, blink-click (vùng giữa), blink-scroll (vùng trên/dưới 10%).
* **Thuộc tính chính:** `settings`, `lastGazeVp`, `lastHighlighted`, `lastZone`, `wasBlinking`
* **Phương thức chính:** `showGaze()`, `runHitTest()`, `onBlinkAction()`, `activateTarget()`, `performScroll()`, `toViewport()`, `hideOverlay()`
* **Ghi chú:** **Có** — thể hiện click/scroll bằng gaze. **Lưu ý mã nguồn:** click hiện qua **nháy mắt**, không phải dwell; `dwellTimeMs` có UI popup nhưng content script chưa áp dụng.

---

### Các class khác (cân nhắc, không bắt buộc trong biểu đồ chính)

| Class/Module | File | Đưa vào biểu đồ? |
|--------------|------|-------------------|
| `KalmanSmoother` | `filters/kalman.py` | Tùy chọn — nếu vẽ chuỗi kế thừa đầy đủ |
| `ElasticNetModel`, `LinearSVRModel`, `TinyMLPModel` | `models/*.py` | Không — trùng vai trò RidgeModel |
| `KDESmoother`, `NoSmoother` | `filters/*.py` | Không — trùng vai trò KalmanEMA |
| `onboarding` module | `onboarding.py` | Không — dependency của GazeLoop |
| `Calibration5P`, `dense_grid`, `lissajous` | `calibration/*.py` | Không — trùng vai trò Calibration9P |
| Pydantic DTOs (`StartRequest`, …) | `routes/*.py` | Không — chỉ là request schema |

---

## 3. Phân nhóm class theo package/module

Đề xuất package UML phù hợp với source code thực tế:

```
EyeTrax System
├── Extension Layer                    (chrome-extension/)
│   ├── PopupExtension
│   ├── ServiceWorker
│   └── GazeOverlay
│
├── Communication Layer                (eyetrax_service/)
│   ├── EyeTrax Gaze Service
│   └── GazeLoop
│
├── Session & Config Layer             (eyetrax_service/)
│   ├── Settings
│   └── SessionInfo
│
├── Gaze Processing Layer              (eyetrax/)
│   ├── GazeEstimator
│   ├── BaseModel
│   ├── RidgeModel
│   ├── BaseSmoother
│   └── KalmanEMASmoother
│
├── Calibration Layer                  (eyetrax/calibration/)
│   └── Calibration9P <<module>>
│
└── Data / Storage Layer
    ├── Settings → config/eyetrax.json
    ├── GazeLoop → models/*.pkl (profile)
    └── PopupExtension → chrome.storage.sync (user prefs)
```

**Mapping thư mục → package:**

| Package UML | Thư mục source |
|-------------|---------------|
| Extension Layer | `chrome-extension/` |
| Communication Layer | `src/eyetrax_service/main.py`, `routes/` |
| Session & Config Layer | `src/eyetrax_service/config.py`, `session.py` |
| Gaze Processing Layer | `src/eyetrax/gaze.py`, `models/`, `filters/` |
| Calibration Layer | `src/eyetrax/calibration/` |
| Data / Storage Layer | `config/`, `models/`, `chrome.storage.sync` |

---

## 4. Quan hệ giữa các class

### 4.1 Composition (class quản lý vòng đời)

**EyeTrax Gaze Service *── GazeLoop**

* **Loại quan hệ:** Composition (`*--`)
* **Lý do:** FastAPI app tạo và sở hữu `GazeLoop` qua `app.state.gaze_loop`; vòng đời gắn với service.
* **Vẽ trong biểu đồ:** Có

**GazeLoop *── Settings**

* **Loại quan hệ:** Composition
* **Lý do:** `GazeLoop.__init__(settings)` — settings không tồn tại độc lập ngoài loop.
* **Vẽ trong biểu đồ:** Có

**GazeLoop *── SessionInfo**

* **Loại quan hệ:** Composition
* **Lý do:** `self.session = SessionInfo()` — trạng thái phiên thuộc về GazeLoop.
* **Vẽ trong biểu đồ:** Có

**GazeLoop *── GazeEstimator**

* **Loại quan hệ:** Composition (0..1 khi chưa khởi tạo)
* **Lý do:** GazeLoop tạo/load estimator, điều khiển train/calibrate.
* **Vẽ trong biểu đồ:** Có

**GazeLoop *── BaseSmoother**

* **Loại quan hệ:** Composition (0..1 sau `prepare_smoother`)
* **Lý do:** Smoother được build và dùng trong `_run()`.
* **Vẽ trong biểu đồ:** Có

**GazeEstimator *── BaseModel**

* **Loại quan hệ:** Composition
* **Lý do:** `self.model: BaseModel` — estimator không hoạt động không có model.
* **Vẽ trong biểu đồ:** Có

### 4.2 Inheritance (kế thừa)

**RidgeModel ──|> BaseModel**

* **Loại quan hệ:** Generalization / Inheritance (`<|--`)
* **Lý do:** `class RidgeModel(BaseModel)` implement abstract methods.
* **Vẽ trong biểu đồ:** Có

**KalmanEMASmoother ──|> KalmanSmoother ──|> BaseSmoother**

* **Loại quan hệ:** Inheritance chain
* **Lý do:** `KalmanEMASmoother(KalmanSmoother)`, `KalmanSmoother(BaseSmoother)`.
* **Vẽ trong biểu đồ:** Có (có thể gộp KalmanSmoother nếu muốn gọn hơn)

### 4.3 Dependency (sử dụng / phụ thuộc)

**GazeLoop ..> Calibration9P**

* **Loại quan hệ:** Dependency (`..>`)
* **Lý do:** `run_calibration()` gọi `run_9_point_calibration()` khi `method="9p"`.
* **Vẽ trong biểu đồ:** Có

**Calibration9P ..> GazeEstimator**

* **Loại quan hệ:** Dependency
* **Lý do:** Module nhận `estimator` làm tham số, gọi `train()`.
* **Vẽ trong biểu đồ:** Có

**PopupExtension ..> EyeTrax Gaze Service**

* **Loại quan hệ:** Dependency
* **Lý do:** HTTP REST (`fetch`, `postJson`) tới `http://127.0.0.1:8765`.
* **Vẽ trong biểu đồ:** Có

**ServiceWorker ..> EyeTrax Gaze Service**

* **Loại quan hệ:** Dependency
* **Lý do:** WebSocket client `ws://127.0.0.1:8765/gaze`.
* **Vẽ trong biểu đồ:** Có

**ServiceWorker ..> GazeOverlay**

* **Loại quan hệ:** Dependency
* **Lý do:** `chrome.tabs.sendMessage({type:'EYETRAX_GAZE'})`.
* **Vẽ trong biểu đồ:** Có

**PopupExtension ..> GazeOverlay**

* **Loại quan hệ:** Dependency
* **Lý do:** Broadcast `EYETRAX_SETTINGS` khi user đổi cài đặt.
* **Vẽ trong biểu đồ:** Tùy chọn (có thể bỏ để giảm cạnh)

**GazeLoop ..> models/*.pkl**

* **Loại quan hệ:** Dependency (file storage)
* **Lý do:** `load_profile()`, `save_profile()` đọc/ghi pickle.
* **Vẽ trong biểu đồ:** Không (dùng note hoặc mô tả trong Settings)

### 4.4 Association (sử dụng lâu dài, không sở hữu)

**GazeLoop ── Webcam** (qua `open_camera`, `iter_frames`)

* **Loại quan hệ:** Association
* **Lý do:** GazeLoop đọc frame từ camera index trong settings; không sở hữu thiết bị.
* **Vẽ trong biểu đồ:** Không (external device — mô tả bằng note)

---

## 5. Các class/module không nên đưa vào biểu đồ

| Thành phần | Lý do loại trừ |
|------------|----------------|
| **MediaPipe, OpenCV, sklearn, FastAPI, uvicorn** | Thư viện bên ngoài |
| **`pyproject.toml`, `uv.lock`, `manifest.json`, `eyetrax.json`** | File cấu hình / build |
| **`constants.py`** (landmark indices) | Hằng số, không phải domain class |
| **`utils/video.py`, `screen.py`, `draw.py`** | Helper nhỏ, chi tiết triển khai |
| **`cli.py`, `scripts/*.ps1`** | CLI / launcher, không thuộc kiến trúc runtime |
| **`demo.py`, `virtualcam.py`, `build_model.py`** | Ứng dụng desktop độc lập, ngoài phạm vi Extension |
| **ElasticNet, SVR, TinyMLP, KDE, NoSmoother** | Trùng vai trò với Ridge / KalmanEMA |
| **Calibration 5p, dense, lissajous, adaptive** | Trùng vai trò Calibration9P |
| **`BlueNoiseSampler`** | Chi tiết adaptive calibration, không dùng trong luồng 9p mặc định |
| **Pydantic `StartRequest`, `CalibrateRequest`, …** | DTO API, không phải business entity |
| **`ProfileManager`** | **Không tồn tại** — logic nằm trong `GazeLoop` |
| **Desktop Controller** | **Không tồn tại** trong source |
| **CSS, HTML chi tiết popup** | UI quá chi tiết cho class diagram |
| **`dwellTimeMs`, `clickEnabled` settings** | Có UI nhưng chưa implement trong content script |

---

## 6. Đề xuất Class Diagram mức báo cáo đồ án (8–15 class)

### 6.1 Danh sách 13 class đề xuất

| # | Class | Package | Lý do chọn |
|---|-------|---------|------------|
| 1 | EyeTrax Gaze Service | Communication | Điểm vào backend |
| 2 | GazeLoop | Communication | Orchestrator trung tâm |
| 3 | Settings | Session & Config | Cấu hình server + đường dẫn profile |
| 4 | SessionInfo | Session & Config | Onboarding state |
| 5 | GazeEstimator | Gaze Processing | Webcam → features → predict |
| 6 | BaseModel | Gaze Processing | Abstraction ML |
| 7 | RidgeModel | Gaze Processing | Model mặc định |
| 8 | BaseSmoother | Gaze Processing | Abstraction filter |
| 9 | KalmanEMASmoother | Gaze Processing | Filter mặc định |
| 10 | Calibration9P | Calibration | Hiệu chuẩn 9 điểm |
| 11 | PopupExtension | Extension | UI / điều khiển |
| 12 | ServiceWorker | Extension | WebSocket client |
| 13 | GazeOverlay | Extension | Click + scroll trong tab |

### 6.2 Sơ đồ bố cục đề xuất

```
                    [EyeTrax Gaze Service]
                            ◆
                       [GazeLoop]
              ◆─────────┼─────────◆─────────◆
         [Settings] [SessionInfo] [GazeEstimator] ◆ [BaseSmoother]
                                              ◆           △
                                        [BaseModel]  [KalmanEMASmoother]
                                              △
                                        [RidgeModel]

              [Calibration9P] ──uses──► [GazeEstimator]

    [PopupExtension] ──HTTP──► [EyeTrax Gaze Service]
    [ServiceWorker]  ──WS────► [EyeTrax Gaze Service]
    [ServiceWorker]  ──msg───► [GazeOverlay]
```

### 6.3 Coverage checklist (yêu cầu đồ án)

| Yêu cầu | Class thể hiện | Trạng thái |
|---------|----------------|------------|
| Webcam/video input | `GazeLoop._run()` + `GazeEstimator.extract_features()` | Có |
| Gaze tracking/estimation | `GazeEstimator`, `BaseModel`, `RidgeModel` | Có |
| Calibration 9 điểm | `Calibration9P` | Có |
| Gaze data processing | `BaseSmoother`, `KalmanEMASmoother` | Có |
| Chrome Extension | `PopupExtension`, `ServiceWorker`, `GazeOverlay` | Có |
| Click bằng gaze | `GazeOverlay.onBlinkAction()` → `activateTarget()` | Có (blink-click) |
| Scroll bằng gaze | `GazeOverlay.performScroll()` | Có (blink-scroll) |
| Communication web server | `EyeTrax Gaze Service`, `ServiceWorker` | Có |
| Dashboard | `PopupExtension` (thay dashboard web) | Có |
| Lưu profile/calibration | `GazeLoop.save_profile()`, `Settings.model_file()` | Có |
| Desktop Controller | — | Không có trong code |

---

## 7. Bảng tóm tắt class để đưa vào báo cáo

| STT | Tên class/module | Vai trò | Thuộc tính chính | Phương thức chính | Quan hệ với class khác |
|-----|------------------|---------|------------------|-------------------|------------------------|
| 1 | EyeTrax Gaze Service | FastAPI facade, REST + WS | `gaze_loop`, `settings` | `create_app()`, route handlers | ◆ GazeLoop; ◆ Settings |
| 2 | GazeLoop | Vòng gaze, session, profile, broadcast | `_estimator`, `_smoother`, `session`, `active_profile` | `begin_tracking_session()`, `run_calibration()`, `finish_tracking()`, `_run()` | ◆ Settings, SessionInfo, GazeEstimator, BaseSmoother; ..> Calibration9P |
| 3 | Settings | Cấu hình service | `service`, `gaze`, `profile` | `load()`, `model_file()` | Được GazeLoop sở hữu |
| 4 | SessionInfo | Trạng thái onboarding/tracking | `phase`, `mode`, `setup` | `ready_for_tracking()` (qua SetupProgress) | Được GazeLoop sở hữu |
| 5 | GazeEstimator | Trích xuất feature + dự đoán gaze | `model`, `_face_landmarker`, `_ear_history` | `extract_features()`, `train()`, `predict()`, `save_model()` | ◆ BaseModel; được Calibration9P sử dụng |
| 6 | BaseModel | Interface ML gaze | `scaler`, `variable_scaling` | `train()`, `predict()`, `save()`, `load()` | Được GazeEstimator sở hữu; RidgeModel kế thừa |
| 7 | RidgeModel | Hồi quy Ridge (mặc định) | `model`, `alpha` | `_native_train()`, `_native_predict()` | △ BaseModel |
| 8 | BaseSmoother | Interface làm mượt gaze | `debug` | `step(x, y)` | KalmanEMASmoother kế thừa; GazeLoop sở hữu |
| 9 | KalmanEMASmoother | Kalman + EMA (mặc định) | `kf`, `ema_alpha`, `ema_x`, `ema_y` | `step()`, `tune()` | △ KalmanSmoother → BaseSmoother |
| 10 | Calibration9P | Hiệu chuẩn 9 điểm | — | `run_9_point_calibration()` | ..> GazeEstimator |
| 11 | PopupExtension | UI popup Extension | `state`, `API` | `fetchHealth()`, `handleStartTracking()`, `finishTracking()` | ..> EyeTrax Gaze Service |
| 12 | ServiceWorker | WS client MV3 | `ws`, `connectionStatus`, `autoReconnect` | `connect()`, `handleGaze()`, `sendToTab()` | ..> Service (WS); ..> GazeOverlay |
| 13 | GazeOverlay | Overlay + tương tác DOM | `settings`, `lastGazeVp`, `lastHighlighted` | `showGaze()`, `runHitTest()`, `onBlinkAction()`, `performScroll()` | Nhận message từ ServiceWorker |

---

## 8. PlantUML Class Diagram

Dán vào [PlantUML Online](https://www.plantuml.com/plantuml/uml) hoặc plugin VS Code / StarUML để xuất PNG/SVG chèn Word.

```plantuml
@startuml EyeTrax_Class_Diagram
' Phong cach StarUML: trang den, 3 ngan, khong mau me
skinparam shadowing false
skinparam monochrome true
skinparam classAttributeIconSize 0
skinparam classFontStyle bold
skinparam defaultFontSize 11
skinparam linetype ortho
hide empty members

package "Communication Layer" {
  class "EyeTrax Gaze Service" as Service {
    gaze_loop : GazeLoop
    settings : Settings
    --
    GET_health()
    POST_tracking()
    POST_profile()
    WS_gaze()
  }

  class GazeLoop {
    _settings : Settings
    _estimator : GazeEstimator
    _smoother : BaseSmoother
    session : SessionInfo
    model_loaded : bool
    active_profile : string
    --
    begin_tracking_session()
    run_calibration()
    load_profile()
    save_profile()
    finish_tracking()
    start()
    stop_tracking()
    _run()
  }
}

package "Session and Config Layer" {
  class Settings {
    service : ServiceSettings
    gaze : GazeSettings
    profile : ProfileSettings
    --
    load()
    model_file()
    models_path()
  }

  class SessionInfo {
    phase : TrackingPhase
    mode : string
    setup : SetupProgress
    accuracy_mae_px : float
    last_message : string
    --
    ready_for_tracking()
  }
}

package "Gaze Processing Layer" {
  class GazeEstimator {
    model : BaseModel
    _face_landmarker
    _ear_history : deque
    --
    extract_features()
    train()
    predict()
    load_model()
    save_model()
  }

  abstract class BaseModel {
    scaler : StandardScaler
    variable_scaling
    --
    train()
    predict()
    save()
    load()
  }

  class RidgeModel {
    model : Ridge
    alpha : float
    --
    _native_train()
    _native_predict()
  }

  abstract class BaseSmoother {
    debug : dict
    --
    step()
  }

  class KalmanSmoother {
    kf : KalmanFilter
    --
    step()
    tune()
  }

  class KalmanEMASmoother {
    ema_alpha : float
    ema_x : float
    ema_y : float
    --
    step()
  }
}

package "Calibration Layer" {
  class "Calibration9P\n<<module>>" as Cal9P {
    --
    run_9_point_calibration()
  }
}

package "Extension Layer" {
  class "PopupExtension\n<<extension>>" as Popup {
    state : object
    serverConnected : bool
    phase : string
    setup : object
    --
    postJson()
    handleStartTracking()
    finishTracking()
    fetchHealth()
  }

  class "ServiceWorker\n<<extension>>" as SW {
    ws : WebSocket
    connectionStatus : string
    autoReconnect : bool
    --
    connect()
    handleGaze()
    disconnect()
    sendToTab()
  }

  class "GazeOverlay\n<<extension>>" as Overlay {
    settings : object
    lastGazeVp : object
    lastHighlighted : Element
    --
    showGaze()
    runHitTest()
    onBlinkAction()
    performScroll()
  }
}

' Composition
Service *-- GazeLoop
GazeLoop *-- Settings
GazeLoop *-- SessionInfo
GazeLoop *-- GazeEstimator
GazeLoop *-- BaseSmoother
GazeEstimator *-- BaseModel

' Inheritance
RidgeModel -up-|> BaseModel
KalmanEMASmoother -up-|> KalmanSmoother
KalmanSmoother -up-|> BaseSmoother

' Dependency
GazeLoop ..> Cal9P : uses
Cal9P ..> GazeEstimator
Popup ..> Service : HTTP
SW ..> Service : WebSocket
SW ..> Overlay : message

note bottom of Overlay
  Blink-click (center zone)
  Blink-scroll (top/bottom 10%)
  DOM only - no OS mouse control
end note

note bottom of GazeEstimator
  Webcam input via GazeLoop._run()
  MediaPipe + EAR blink detection
end note

@enduml
```

---

## Phụ lục — Xác nhận phạm vi

| Kiểm tra | Kết quả |
|----------|---------|
| Không Desktop Controller | Đạt — không có trong source |
| Không điều khiển chuột OS | Đạt — chỉ DOM trong Chrome tab |
| Không React/Vue Dashboard | Đạt — Popup Extension thay thế |
| Calibration 9 điểm | Đạt — `nine_point.py`, mặc định `9p` |
| Class không tự bịa | Đạt — Extension dùng stereotype `<<extension>>` cho module JS |

---

*Tài liệu phục vụ Chương Thiết kế hệ thống / Biểu đồ lớp UML — Đồ án EyeTrax.*
