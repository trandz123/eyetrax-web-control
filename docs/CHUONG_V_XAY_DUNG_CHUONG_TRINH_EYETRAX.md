# CHƯƠNG V: XÂY DỰNG CHƯƠNG TRÌNH — Dữ liệu phân tích & bản nháp báo cáo

> Tài liệu chuẩn bị viết **Chương V** cho báo cáo đồ án EyeTrax.  
> Phạm vi: Chrome Extension, Python Gaze Service, Core EyeTrax, webcam, hiệu chuẩn 9 điểm, gaze estimation, smoothing, WebSocket, GazeOverlay.  
> **Không** đưa Desktop Controller (không tồn tại trong source).  
> Cập nhật theo mã nguồn trong repo `EyeTrax` (phiên bản package `0.4.0`).

---

## 1. Tổng quan chương trình đã xây dựng

### 1.1. Bài toán giải quyết

EyeTrax giải quyết bài toán **theo dõi ánh nhìn (gaze tracking) bằng webcam thường** và **chuyển hóa ánh nhìn thành thao tác trên trình duyệt web** — hiển thị điểm nhìn, click và cuộn trang — mà không cần thiết bị eye tracker chuyên dụng.

### 1.2. Cách người dùng sử dụng

1. Cài Python package và Chrome Extension trên máy local.
2. Chạy **Python Gaze Service** (`eyetrax-service`) — service lắng nghe `127.0.0.1:8765`.
3. Mở Chrome Extension → popup hướng dẫn **onboarding** (kiểm tra webcam → căn tư thế → hiệu chuẩn 9 điểm → kiểm tra độ chính xác).
4. Bấm **Bắt đầu điều khiển** → service stream gaze qua WebSocket → extension vẽ overlay trên tab đang active.
5. Người dùng **nhìn** phần tử trên trang, **nháy mắt** để click; nhìn vùng mép trên/dưới và nháy mắt để scroll.
6. Bấm **Dừng điều khiển** để tắt stream.

### 1.3. Các thành phần chính

| Thành phần | Mô tả |
|------------|--------|
| **Core EyeTrax** (`src/eyetrax/`) | Thư viện Python: trích đặc trưng mắt/khuôn mặt, hiệu chuẩn, học máy, làm mượt |
| **Python Gaze Service** (`src/eyetrax_service/`) | FastAPI backend local: REST onboarding + WebSocket stream gaze |
| **Chrome Extension** (`chrome-extension/`) | Popup UI, Service Worker, Content Script GazeOverlay |
| **Webcam** | Chỉ Python mở camera (OpenCV); extension không dùng `getUserMedia` |
| **Profile/Config** | File `.pkl` trong `models/`, cấu hình `config/eyetrax.json` |

### 1.4. Mô hình triển khai

- **Local service**: Python chạy trên máy người dùng, bind `127.0.0.1`.
- **Chrome Extension MV3**: nhận gaze, overlay DOM, điều khiển trình duyệt.
- **Webcam**: input vật lý duy nhất cho pipeline gaze.

### 1.5. Dashboard / Web app riêng

**Không có.** Giao diện người dùng chính là **popup Chrome Extension** (3 tab: Điều khiển, Hiệu chuẩn, Cài đặt). Các cửa sổ OpenCV fullscreen chỉ dùng trong onboarding/calibration (chạy từ Python).

### 1.6. Desktop Controller

**Không tồn tại trong source code.** Repo có `eyetrax-demo` và `eyetrax-virtualcam` (ứng dụng desktop độc lập) nhưng **không thuộc luồng Extension** và **không đưa vào báo cáo** theo phạm vi đồ án.

---

## 2. Môi trường phát triển và công nghệ sử dụng

| STT | Công nghệ/Công cụ | Vai trò trong hệ thống |
|-----|-------------------|------------------------|
| 1 | Python ≥ 3.9 (khuyến nghị 3.10/3.11) | Ngôn ngữ lõi gaze tracking và backend service |
| 2 | JavaScript (ES6+) | Chrome Extension: popup, service worker, content script |
| 3 | FastAPI | Framework REST API cho onboarding, profile, health |
| 4 | Uvicorn | ASGI server chạy `eyetrax-service` |
| 5 | WebSockets (`websockets` lib) | Stream gaze realtime endpoint `/gaze` |
| 6 | OpenCV (`opencv-python`) | Đọc webcam, UI calibration/onboarding fullscreen |
| 7 | MediaPipe Face Landmarker | Nhận diện landmark khuôn mặt/mắt 3D |
| 8 | NumPy, SciPy | Tính toán vector đặc trưng, hình học đầu |
| 9 | scikit-learn | Ridge regression (mặc định) và các model gaze khác |
| 10 | Pickle (`.pkl`) | Lưu/tải model đã train (profile người dùng) |
| 11 | JSON (`config/eyetrax.json`) | Cấu hình service, camera, filter, thư mục model |
| 12 | Chrome Extension MV3 | Manifest, `chrome.storage.sync`, `chrome.scripting` |
| 13 | screeninfo | Lấy kích thước màn hình cho calibration và gaze |
| 14 | Hatchling / uv (`pyproject.toml`, `uv.lock`) | Đóng gói và quản lý dependency Python |
| 15 | Git | Quản lý mã nguồn dự án |
| 16 | Windows 10/11 | Hệ điều hành phát triển và chạy thử (script `.ps1`, hướng dẫn `HUONG_DAN_CHAY.md`) |

---

## 3. Cấu trúc thư mục dự án

```
EyeTrax/
├── README.md                    # Giới thiệu thư viện EyeTrax (upstream)
├── pyproject.toml               # Metadata, dependencies, entry points CLI
├── uv.lock                      # Lock file dependency (uv)
├── config/
│   └── eyetrax.json             # Cấu hình mặc định service/gaze/profile
├── models/
│   └── .gitkeep                 # Thư mục lưu profile *.pkl (gitignore nội dung)
├── scripts/
│   ├── start_tracking.ps1       # Khởi động service cho wizard popup
│   ├── run_service_daily.ps1    # Khởi động service --auto-track (đã có profile)
│   ├── first_calibration.ps1    # Script hỗ trợ calibration lần đầu
│   └── run_daily.ps1            # Script chạy hàng ngày
├── chrome-extension/
│   ├── manifest.json            # Manifest MV3
│   ├── background/
│   │   └── service_worker.js    # WebSocket client, broadcast gaze
│   ├── popup/
│   │   ├── popup.html           # Giao diện popup
│   │   └── popup.js             # Logic UI, gọi REST API
│   ├── content/
│   │   ├── gaze_overlay.js      # Overlay gaze, hit-test, blink-click/scroll
│   │   └── gaze_overlay.css     # Style chấm nhìn, vùng scroll, highlight
│   ├── pages/
│   │   └── demo.html            # Trang demo nội bộ extension
│   └── icons/                   # Icon extension
├── src/
│   ├── eyetrax/                 # Core library
│   │   ├── gaze.py              # GazeEstimator — trích đặc trưng, predict
│   │   ├── constants.py         # Chỉ số landmark mắt
│   │   ├── calibration/         # Hiệu chuẩn 9p, 5p, dense, lissajous
│   │   ├── models/              # Ridge, SVR, Elastic Net, Tiny MLP
│   │   ├── filters/             # Kalman, Kalman+EMA, KDE, NoSmoother
│   │   ├── utils/               # Camera, màn hình, vẽ
│   │   └── app/                 # CLI demo/virtualcam (ngoài phạm vi Extension)
│   └── eyetrax_service/         # Python Gaze Service
│       ├── main.py              # Entry point FastAPI + uvicorn
│       ├── gaze_loop.py         # Vòng lặp gaze background thread
│       ├── config.py            # Load Settings từ JSON
│       ├── session.py           # Trạng thái onboarding/tracking
│       ├── onboarding.py        # Kiểm tra camera, tư thế, accuracy test
│       └── routes/              # health, websocket, profile, tracking
└── docs/                        # Tài liệu phân tích UML, luồng, chương V
```

### Vai trò từng thư mục chính

| Thư mục | Vai trò |
|---------|---------|
| `chrome-extension/` | Phần mềm chạy trên Chrome: UI, kết nối backend, overlay và tương tác DOM |
| `src/eyetrax/` | Lõi computer vision + ML: từ frame webcam → tọa độ gaze màn hình |
| `src/eyetrax_service/` | Lớp dịch vụ bọc core, expose REST/WebSocket cho extension |
| `config/` | File cấu hình tĩnh JSON (host, port, camera, filter, profile mặc định) |
| `models/` | Lưu profile người dùng dạng `\<tên\>.pkl` sau hiệu chuẩn |
| `scripts/` | Script PowerShell tự động hóa khởi động service trên Windows |
| `docs/` | Tài liệu kỹ thuật phục vụ báo cáo đồ án |

> **Hình 5.1.** Cấu trúc thư mục dự án *(cần bổ sung ảnh chụp cây thư mục trong IDE hoặc sơ đồ)*

---

## 4. Phân tích mục 5.1: Thu thập dữ liệu, xây dựng cơ sở dữ liệu vật lý

### 4.1. Database quan hệ

**Không sử dụng** MySQL, PostgreSQL, SQL Server hay bất kỳ CSDL quan hệ nào. EyeTrax là hệ thống xử lý realtime, lưu trữ chủ yếu qua **file vật lý** và **bộ nhớ tạm (RAM)**.

### 4.2. Nơi lưu trữ dữ liệu

| Loại | Vị trí |
|------|--------|
| Profile model | `models/<profile_name>.pkl` (mặc định `models/main.pkl`) |
| Cấu hình hệ thống | `config/eyetrax.json` |
| Model MediaPipe | `~/.cache/eyetrax/mediapipe/face_landmarker.task` |
| Cài đặt extension | `chrome.storage.sync` (dwell, scroll, click toggles) |
| Log gaze / lịch sử | **Không lưu** vào database hay file |

### 4.3. Bảng phân loại dữ liệu

| STT | Loại dữ liệu | Nguồn phát sinh | Cách lưu trữ | Vai trò |
|-----|--------------|-----------------|--------------|---------|
| 1 | Frame webcam | `cv2.VideoCapture` trong `GazeLoop._run()` | RAM — xử lý từng frame, không ghi file | Input cho pipeline gaze |
| 2 | Landmark/feature mắt & khuôn mặt | `GazeEstimator.extract_features()` + MediaPipe | RAM — vector NumPy mỗi frame | Đầu vào dự đoán gaze |
| 3 | Dữ liệu hiệu chuẩn 9 điểm | `run_9_point_calibration()` thu `(features, screen_xy)` | RAM khi train; sau train → gộp vào `.pkl` | Huấn luyện mô hình cá nhân hóa |
| 4 | Model/profile người dùng | `GazeEstimator.train()` → `save_model()` | File `models/*.pkl` (pickle sklearn model + scaler) | Tái sử dụng không cần calibrate lại |
| 5 | Cấu hình hệ thống | `Settings.load()` | File `config/eyetrax.json` | Host, port, camera, filter, profile mặc định |
| 6 | Gaze realtime | `GazeLoop._broadcast()` | WebSocket JSON — không persist | Extension nhận và hiển thị overlay |
| 7 | Trạng thái phiên onboarding | `SessionInfo`, `SetupProgress` | RAM trong `GazeLoop.session` | REST `/health`, `/tracking/status` |
| 8 | Cài đặt UI extension | Popup sliders/checkboxes | `chrome.storage.sync` | Scroll speed, dwell UI (một số chưa áp dụng ở content script) |
| 9 | Blink flag | EAR trong `extract_features()` | RAM, gửi kèm JSON WebSocket | Kích hoạt click/scroll trên trình duyệt |

### 4.4. Dữ liệu chỉ xử lý tạm trong RAM

- Frame webcam từng vòng lặp.
- Vector đặc trưng và tọa độ gaze thô/sau smoother.
- Hàng đợi `asyncio.Queue` (tối đa 10 frame) cho mỗi WebSocket subscriber.
- Lịch sử EAR phục vụ phát hiện nháy mắt (`deque` maxlen=50).
- Trạng thái onboarding (`camera_ok`, `posture_ok`, …).

### 4.5. Dữ liệu lưu thành file vật lý

- **`models/main.pkl`** (hoặc tên profile khác): mô hình Ridge + `StandardScaler` sau hiệu chuẩn.
- **`config/eyetrax.json`**: cấu hình service.
- **`face_landmarker.task`**: model MediaPipe (tải lần đầu, cache local).

### 4.6. Đề xuất nội dung báo cáo mục 5.1 (10–15 dòng)

Hệ thống EyeTrax không sử dụng cơ sở dữ liệu quan hệ truyền thống mà lưu trữ dữ liệu theo mô hình **file-based** và **in-memory processing**. Dữ liệu đầu vào chính là luồng khung hình từ webcam, được xử lý realtime trong RAM thông qua OpenCV và MediaPipe để trích xuất đặc trưng vùng mắt và khuôn mặt. Trong quá trình hiệu chuẩn 9 điểm, hệ thống thu thập các cặp (đặc trưng, tọa độ màn hình) và huấn luyện mô hình hồi quy Ridge, sau đó lưu thành file profile `.pkl` trong thư mục `models/`. Cấu hình vận hành (địa chỉ service, chỉ số camera, bộ lọc làm mượt) được định nghĩa trong file `config/eyetrax.json`. Dữ liệu gaze sau khi ước lượng được truyền qua WebSocket dưới dạng JSON và không được ghi log vào cơ sở dữ liệu, phù hợp với yêu cầu xử lý realtime và bảo vệ quyền riêng tư người dùng. Model MediaPipe Face Landmarker được cache tại thư mục người dùng sau lần tải đầu tiên. Cài đặt giao diện Chrome Extension được lưu qua `chrome.storage.sync`. Như vậy, “cơ sở dữ liệu vật lý” của dự án bao gồm thư mục `models/`, `config/` và cache MediaPipe, thay cho schema CSDL quan hệ.

---

## 5. Phân tích mục 5.2: Viết code cho các module chương trình chính

### 5.1. Chrome Extension Popup/UI

- **Vị trí source:** `chrome-extension/popup/popup.html`, `chrome-extension/popup/popup.js`
- **Chức năng:** Giao diện 3 tab (Điều khiển, Hiệu chuẩn, Cài đặt); wizard onboarding 4–5 bước; hiển thị trạng thái kết nối/server/camera/model/tracking.
- **Input:** REST response từ `http://127.0.0.1:8765`; message từ service worker (`EYETRAX_STATUS`).
- **Output:** HTTP POST tới `/tracking/*`, `/profile/*`; message `RECONNECT`, `STOP_TRACKING` tới background.
- **Hàm/class chính:** `fetchHealth()`, `postJson()`, `startOnboarding()`, `executeOnboardingStep()`, `handleStartTracking()`, `handleStopTracking()`, `saveSettings()`.
- **Vai trò:** Điểm tương tác chính của người dùng với hệ thống.
- **Đưa vào báo cáo:** **Có** — kèm hình popup.

### 5.2. Service Worker

- **Vị trí source:** `chrome-extension/background/service_worker.js`
- **Chức năng:** Duy trì WebSocket `ws://127.0.0.1:8765/gaze`; reconnect exponential backoff; broadcast gaze tới tab active; keep-alive bằng `chrome.alarms`.
- **Input:** JSON gaze từ WebSocket; message từ popup (`RECONNECT`, `STOP_TRACKING`, `GET_STATUS`).
- **Output:** `chrome.tabs.sendMessage({ type: 'EYETRAX_GAZE', gaze })`; badge trạng thái extension.
- **Hàm/class chính:** `connect()`, `handleGaze()`, `sendToTab()`, `injectAndSend()`, `fetchHealth()`.
- **Vai trò:** Cầu nối realtime giữa Python service và content script.
- **Đưa vào báo cáo:** **Có**.

### 5.3. Gaze Overlay Content Script

- **Vị trí source:** `chrome-extension/content/gaze_overlay.js`, `gaze_overlay.css`
- **Chức năng:** Vẽ chấm gaze; chuyển tọa độ màn hình → viewport; hit-test DOM; blink-click ở vùng giữa; blink-scroll ở mép trên/dưới 10%.
- **Input:** Message `EYETRAX_GAZE`, `EYETRAX_SETTINGS`, `EYETRAX_STOP`.
- **Output:** DOM highlight, `element.click()`, `scrollBy()`, custom event `eyetrax:gaze`.
- **Hàm/class chính:** `showGaze()`, `toViewport()`, `runHitTest()`, `onBlinkAction()`, `performScroll()`, `activateTarget()`.
- **Vai trò:** Biến gaze thành tương tác trên trang web.
- **Đưa vào báo cáo:** **Có** — module trọng tâm đồ án.

### 5.4. Python Gaze Service

- **Vị trí source:** `src/eyetrax_service/main.py`, `routes/*`
- **Chức năng:** Khởi tạo FastAPI, CORS, lifespan; mount routers health/websocket/profile/tracking; CLI `eyetrax-service`.
- **Input:** CLI args, `config/eyetrax.json`, HTTP/WebSocket request.
- **Output:** REST JSON, WebSocket gaze stream.
- **Hàm/class chính:** `create_app()`, `run()`, routers trong `routes/`.
- **Vai trò:** Backend local cho extension.
- **Đưa vào báo cáo:** **Có**.

### 5.5. GazeLoop

- **Vị trí source:** `src/eyetrax_service/gaze_loop.py`
- **Chức năng:** Thread nền: webcam → extract → predict → smooth → broadcast; quản lý profile, calibration, onboarding steps.
- **Input:** `Settings`, `GazeEstimator`, subscriber queues.
- **Output:** JSON `{"type":"gaze","x","y","blink","fps","ts"}`; session dict.
- **Hàm/class chính:** `GazeLoop`, `start()`, `stop()`, `_run()`, `load_profile()`, `save_profile()`, `run_calibration()`, `finish_tracking()`.
- **Vai trò:** Engine realtime của service.
- **Đưa vào báo cáo:** **Có**.

### 5.6. Calibration 9 điểm

- **Vị trí source:** `src/eyetrax/calibration/nine_point.py`, `calibration/common.py`
- **Chức năng:** Hiển thị 9 điểm lưới 3×3; pulse + capture features; train `GazeEstimator`.
- **Input:** Webcam frames, `GazeEstimator`, kích thước màn hình.
- **Output:** Model đã train trong RAM; lưu `.pkl` qua `save_profile()`.
- **Hàm/class chính:** `run_9_point_calibration()`, `_pulse_and_capture()`, `compute_grid_points()`, `wait_for_face_and_countdown()`.
- **Vai trò:** Cá nhân hóa mô hình gaze theo người dùng.
- **Đưa vào báo cáo:** **Có**.

### 5.7. GazeEstimator

- **Vị trí source:** `src/eyetrax/gaze.py`
- **Chức năng:** MediaPipe landmark → chuẩn hóa → vector feature + yaw/pitch/roll; blink EAR; train/predict/save/load.
- **Input:** BGR frame (OpenCV).
- **Output:** `(features, blink)` hoặc `(x, y)` màn hình.
- **Hàm/class chính:** `GazeEstimator`, `extract_features()`, `train()`, `predict()`, `save_model()`, `load_model()`.
- **Vai trò:** Lõi thuật toán gaze tracking.
- **Đưa vào báo cáo:** **Có**.

### 5.8. Smoothing/Filter

- **Vị trí source:** `src/eyetrax/filters/` (`kalman.py`, `kalman_ema.py`, `kde.py`, `noop.py`)
- **Chức năng:** Làm mượt tọa độ gaze; mặc định service dùng `kalman_ema` (alpha=0.5 trong config).
- **Input:** Tọa độ thô `(x_raw, y_raw)` integer.
- **Output:** Tọa độ đã lọc `(x, y)`.
- **Hàm/class chính:** `KalmanEMASmoother.step()`, `_build_smoother()`, `prepare_smoother()`.
- **Vai trò:** Giảm rung, cải thiện trải nghiệm overlay.
- **Đưa vào báo cáo:** **Có**.

### 5.9. Profile/Storage

- **Vị trí source:** `src/eyetrax_service/gaze_loop.py` (load/save), `routes/profile.py`, `src/eyetrax/models/base.py`
- **Chức năng:** Liệt kê, load, calibrate và lưu profile `.pkl`.
- **Input:** Tên profile, đường dẫn `models/`.
- **Output:** File pickle chứa `RidgeModel` + scaler.
- **Hàm/class chính:** `load_profile()`, `save_profile()`, `list_profiles()`, `BaseModel.save()/load()`.
- **Vai trò:** Persistence mô hình người dùng.
- **Đưa vào báo cáo:** **Có**.

### 5.10. Config

- **Vị trí source:** `config/eyetrax.json`, `src/eyetrax_service/config.py`
- **Chức năng:** Dataclass `Settings`, `ServiceSettings`, `GazeSettings`, `ProfileSettings`; resolve đường dẫn `models/`.
- **Input:** File JSON, CLI override (`--port`, `--host`, `--profile`).
- **Output:** Object cấu hình cho `GazeLoop` và uvicorn.
- **Hàm/class chính:** `Settings.load()`, `models_path()`, `model_file()`.
- **Vai trò:** Tập trung hóa tham số vận hành.
- **Đưa vào báo cáo:** **Có** (ngắn gọn).

### 5.11. Bảng tổng hợp module

| STT | Module | File/Thư mục | Chức năng chính | Input | Output |
|-----|--------|--------------|-----------------|-------|--------|
| 1 | Popup/UI | `chrome-extension/popup/` | Onboarding, điều khiển start/stop | REST `/health`, `/tracking/*` | POST API, chrome messages |
| 2 | Service Worker | `chrome-extension/background/service_worker.js` | WebSocket client, relay gaze | WS `/gaze` | `EYETRAX_GAZE` message |
| 3 | GazeOverlay | `chrome-extension/content/gaze_overlay.js` | Overlay, hit-test, blink-click/scroll | Gaze JSON, settings | DOM events, scroll |
| 4 | Gaze Service | `src/eyetrax_service/main.py` | FastAPI app factory | Config, CLI | REST + WS server |
| 5 | GazeLoop | `src/eyetrax_service/gaze_loop.py` | Vòng lặp gaze realtime | Webcam frames | Gaze JSON broadcast |
| 6 | Calibration 9p | `src/eyetrax/calibration/nine_point.py` | Hiệu chuẩn 9 điểm | Frames + điểm màn hình | Trained model |
| 7 | GazeEstimator | `src/eyetrax/gaze.py` | Feature + predict + blink | BGR image | features, (x,y) |
| 8 | Smoothing | `src/eyetrax/filters/` | Lọc Kalman/EMA/KDE | Raw (x,y) | Smoothed (x,y) |
| 9 | Profile/Storage | `gaze_loop.py`, `routes/profile.py` | Lưu/tải `.pkl` | Profile name | File `models/*.pkl` |
| 10 | Config | `config/eyetrax.json`, `config.py` | Cấu hình hệ thống | JSON file | Settings object |

---

## 6. Phân tích chi tiết một số module quan trọng

### 6.1. Module Chrome Extension

#### Popup làm gì?

- Hiển thị trạng thái 5 dòng: server, camera, model, calibration, tracking.
- Tab **Điều khiển:** nút Thiết lập / Bắt đầu / Dừng điều khiển; toggle click, scroll, hiển thị chấm.
- Tab **Hiệu chuẩn:** tải profile, chạy calibrate qua `/profile/calibrate`.
- Tab **Cài đặt:** reconnect, slider dwell/sensitivity/scroll speed.
- Wizard overlay: camera → posture → calibrate 9p → accuracy → finish.

#### Service Worker làm gì?

- Kết nối WebSocket tới Python service khi extension load.
- Nhận JSON gaze → gửi tới **tab đang active** (mọi cửa sổ Chrome).
- Tự inject content script nếu tab mở trước khi cài extension.
- Reconnect khi mất kết nối; `chrome.alarms` giữ worker sống.

#### GazeOverlay làm gì?

- Vẽ chấm đỏ (`#eyetrax-gaze-dot`) theo gaze.
- Hit-test phần tử tương tác (`elementFromPoint` + `closest` selector).
- **Blink-click** ở vùng giữa; **blink-scroll** ở band 10% trên/dưới viewport.
- Ẩn overlay khi nhận `EYETRAX_STOP`.

#### Message chính giữa các phần

| Message | Hướng | Mục đích |
|---------|-------|----------|
| `GET_STATUS` / `EYETRAX_STATUS` | Popup ↔ Service Worker | Trạng thái WebSocket |
| `RECONNECT` | Popup → SW | Kết nối lại WS sau `/tracking/finish` |
| `STOP_TRACKING` / `DISCONNECT` | Popup → SW | Ngắt WS, ẩn overlay mọi tab |
| `EYETRAX_GAZE` | SW → Content Script | Payload gaze |
| `EYETRAX_SETTINGS` | Popup → Content Script | Cập nhật scroll/zones |
| `EYETRAX_STOP` | SW → Content Script | Ẩn overlay |

#### Kết nối backend

- **REST:** `http://127.0.0.1:8765` — `/health`, `/tracking/*`, `/profile/*`
- **WebSocket:** `ws://127.0.0.1:8765/gaze` — server push ~30fps, client chỉ nhận

> **Hình 5.2.** Giao diện Chrome Extension popup *(cần bổ sung ảnh chụp màn hình)*

---

### 6.2. Module Python Gaze Service

#### Khởi tạo FastAPI

1. `run()` parse CLI → `Settings.load()`.
2. Tạo `GazeLoop(settings)` → `load_profile()` nếu có file `.pkl`.
3. `create_app(gaze_loop, settings)` — lifespan start/stop `GazeLoop`.
4. `uvicorn.run(app, host, port)`.

#### API endpoint chính

| Method | Endpoint | Mô tả |
|--------|----------|--------|
| GET | `/health` | Trạng thái service, model, stream, onboarding |
| WS | `/gaze` | Stream gaze JSON |
| GET | `/profile/list` | Danh sách `.pkl` |
| POST | `/profile/load` | Tải profile |
| POST | `/profile/calibrate` | Calibrate + lưu (blocking OpenCV) |
| POST | `/tracking/start` | Bắt đầu phiên onboarding |
| GET | `/tracking/status` | Trạng thái session |
| POST | `/tracking/step/camera` | Kiểm tra webcam |
| POST | `/tracking/step/posture` | Hướng dẫn tư thế |
| POST | `/tracking/step/calibrate` | Hiệu chuẩn 9 điểm |
| POST | `/tracking/step/accuracy` | Test MAE 5 điểm |
| POST | `/tracking/finish` | Bật `GazeLoop.start()` |
| POST | `/tracking/stop` | Dừng stream |

#### WebSocket `/gaze`

- Chỉ accept khi `gaze_loop.is_running() == True`.
- Subscribe queue → `await q.get()` → `send_json(payload)`.
- Timeout 5s gửi `{"type":"ping"}` giữ kết nối.
- Payload gaze: `{"type":"gaze","x":int,"y":int,"blink":bool,"fps":float,"ts":float}`.

#### GazeLoop được gọi ở đâu?

- `finish_tracking()` / `--auto-track` → `gaze_loop.start(event_loop)`.
- Lifespan shutdown → `gaze_loop.stop()`.
- Background thread `_run()` đọc webcam liên tục khi phase = `TRACKING`.

---

### 6.3. Module hiệu chuẩn 9 điểm

#### Quy trình

1. Mở webcam fullscreen (`Calibration` window).
2. `wait_for_face_and_countdown()` — đợi nhận diện mặt 2 giây.
3. Lưới 9 điểm (thứ tự: giữa → 4 góc → 4 cạnh) qua `compute_grid_points()`.
4. Mỗi điểm: **pulse** 1s (điểm nhấp nháy) → **capture** 1s (thu features khi không blink).
5. `gaze_estimator.train(feats, targs)` — Ridge regression.
6. `save_profile()` → `models/<name>.pkl`.

#### Thu dữ liệu

- Mỗi frame hợp lệ: `extract_features()` → vector feature + kiểm tra blink.
- Ghép feature với tọa độ pixel mục tiêu `(x, y)` của điểm hiệu chuẩn.

#### Train model

- `BaseModel.train()`: `StandardScaler.fit_transform(X)` → `Ridge.fit(X, y)`.
- Mặc định `GazeEstimator(model_name="ridge")`.

#### Lưu profile

- `GazeEstimator.save_model(path)` → pickle toàn bộ model object.
- Đường dẫn: `Settings.model_file(name)` = `models/<name>.pkl`.

> **Hình 5.3.** Kết quả hiệu chuẩn 9 điểm *(cần bổ sung ảnh cửa sổ OpenCV calibration)*

---

### 6.4. Module ước lượng gaze realtime

#### Đọc webcam

- `GazeLoop._run()` → `open_camera(camera_index)` → `iter_frames(cap)` vòng lặp vô hạn.

#### `extract_features` (tổng quan)

1. BGR → RGB, gọi MediaPipe `detect_for_video`.
2. Lấy landmark 3D, chuẩn hóa theo tâm mắt, xoay theo yaw/pitch/roll.
3. Scale theo khoảng cách inter-eye; flatten subset indices mắt + góc đầu.
4. Tính EAR hai mắt → blink nếu EAR < ngưỡng động (mean history × 0.8).

#### Predict tọa độ

- `predict(np.array([features]))` → `(x_raw, y_raw)` pixel màn hình (scikit-learn Ridge).

#### Smoother

- `_smoother.step(x_raw, y_raw)` — mặc định `KalmanEMASmoother` (Kalman rồi EMA).
- Khi blink/không có mặt: gửi `x=0, y=0, blink=true`.

#### JSON gaze gửi đi

```json
{
  "type": "gaze",
  "x": 960,
  "y": 540,
  "blink": false,
  "fps": 28.5,
  "ts": 1717561234.567
}
```

---

### 6.5. Module điều khiển trình duyệt

#### Nhận dữ liệu gaze

- Service Worker `handleGaze()` → `chrome.tabs.sendMessage({ type: 'EYETRAX_GAZE', gaze })`.
- Content script `showGaze(msg.gaze)`.

#### Chuyển tọa độ sang viewport

```javascript
function toViewport(sx, sy) {
  const chromeUI = window.outerHeight - window.innerHeight;
  return { x: sx - window.screenX, y: sy - window.screenY - chromeUI };
}
```

Tọa độ `x,y` từ Python là **tọa độ màn hình**; trừ `screenX/screenY` và thanh Chrome để ra viewport.

#### Hit-test DOM

- Ẩn chấm gaze tạm thời → `document.elementFromPoint(vx, vy)`.
- `findInteractive()` tìm `button`, `a`, `input`, `[role=button]`, …
- Thêm class `eyetrax-focus` highlight phần tử.

#### Click/scroll: blink-click hay dwell-click?

| Thao tác | Cơ chế thực tế trong source |
|----------|------------------------------|
| **Click** | **Blink-click** — khi `gaze.blink === true` và vùng `center`, gọi `activateTarget()` |
| **Scroll** | **Blink-scroll** — khi blink và gaze ở band trên/dưới 10% viewport |
| **Dwell-click** | **Chưa implement** — `dwellTimeMs` có slider trong popup nhưng `gaze_overlay.js` **không đọc** setting này |

**Lưu ý thêm:** `clickEnabled`, `showGazeDot`, `gazeMoveSensitivity` cũng chỉ có trong popup UI, **chưa được content script áp dụng**.

> **Hình 5.4.** Kết quả tracking trên trình duyệt *(cần bổ sung ảnh chấm gaze + highlight trên trang web)*

---

## 7. Phân tích mục 5.3: Kiểm thử và đánh giá chương trình

### 7.1. Kiểm thử khởi động Python Gaze Service

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 1 | Khởi động service cơ bản | `eyetrax-service` trong venv, port 8765 | Log "EyeTrax Service ready", process lắng nghe | Cần kiểm thử thực tế | — |
| 2 | Health endpoint | GET `http://127.0.0.1:8765/health` | JSON `ok: true`, `model_loaded`, `phase` | Cần kiểm thử thực tế | — |
| 3 | Auto-track với profile có sẵn | `eyetrax-service --profile main --auto-track` | `stream_active: true` ngay khi khởi động | Cần kiểm thử thực tế | — |

### 7.2. Kiểm thử kết nối Chrome Extension với backend

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 4 | Popup nhận diện server | Service chạy, mở popup | Pill "Sẵn sàng" hoặc "Đang thiết lập", server = Đã kết nối | Cần kiểm thử thực tế | — |
| 5 | WebSocket kết nối | Service + stream active | Badge extension màu xanh, SW log "Connected" | Cần kiểm thử thực tế | — |
| 6 | Server chưa chạy | Tắt service, mở popup | Pill "Chưa kết nối", nút Kết nối lại | Cần kiểm thử thực tế | — |

### 7.3. Kiểm thử webcam

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 7 | POST `/tracking/step/camera` | Webcam index 0 hoạt động | `ok: true`, message chứa WxH | Cần kiểm thử thực tế | — |
| 8 | Webcam bị chiếm/không có | Rút webcam hoặc index sai | `ok: false`, thông báo lỗi | Cần kiểm thử thực tế | — |

### 7.4. Kiểm thử onboarding

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 9 | Wizard lần đầu | Profile chưa có, bấm Thiết lập | 4 bước: camera→posture→calibrate→accuracy | Cần kiểm thử thực tế | — |
| 10 | Wizard người quay lại | Đã có `main.pkl` | Bỏ qua calibrate/accuracy, chỉ camera+posture | Cần kiểm thử thực tế | — |
| 11 | Bước posture | Mặt trong khung 2 giây | `posture_ok: true` | Cần kiểm thử thực tế | — |

### 7.5. Kiểm thử hiệu chuẩn 9 điểm

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 12 | Calibrate qua wizard | POST `/tracking/step/calibrate` method `9p` | Cửa sổ 9 điểm, file `models/main.pkl` tạo mới | Cần kiểm thử thực tế | — |
| 13 | Calibrate qua tab Hiệu chuẩn | POST `/profile/calibrate` | Profile lưu, `model_loaded: true` | Cần kiểm thử thực tế | — |
| 14 | Hủy calibrate (ESC) | Nhấn ESC giữa chừng | Không lưu model / báo lỗi | Cần kiểm thử thực tế | — |

### 7.6. Kiểm thử lưu/tải profile

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thợ | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 15 | Liệt kê profile | GET `/profile/list` | Mảng tên `.pkl` trong `models/` | Cần kiểm thử thực tế | — |
| 16 | Tải profile | POST `/profile/load` name=`main` | `ok: true`, service dùng model mới | Cần kiểm thử thực tế | — |
| 17 | Tải profile không tồn tại | name=`khong_co` | HTTP 404 | Cần kiểm thử thực tế | — |

### 7.7. Kiểm thử gaze realtime

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 18 | Bật stream | POST `/tracking/finish` sau onboarding | `stream_active: true`, WS nhận JSON gaze | Cần kiểm thử thực tế | — |
| 19 | FPS ổn định | Di chuyển mắt 30 giây | `fps` ~15–30 trong payload | Cần kiểm thử thực tế | — |
| 20 | Blink flag | Nhắm mắt | `blink: true`, x/y = 0 | Cần kiểm thử thực tế | — |

### 7.8. Kiểm thử hiển thị điểm nhìn trên trình duyệt

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 21 | Chấm gaze di chuyển | Tab web bất kỳ, stream active | Chấm đỏ theo mắt trên viewport | Cần kiểm thử thực tế | — |
| 22 | Highlight phần tử | Nhìn nút/link | Class `eyetrax-focus` trên phần tử | Cần kiểm thử thực tế | — |

### 7.9. Kiểm thử click bằng blink

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 23 | Blink-click nút | Nhìn button vùng giữa, nháy mắt | `element.click()` kích hoạt, cooldown 500ms | Cần kiểm thử thực tế | — |
| 24 | Blink ở vùng scroll | Nhìn mép trên, nháy mắt | Scroll thay vì click | Cần kiểm thử thực tế | — |

### 7.10. Kiểm thử scroll bằng blink

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 25 | Scroll xuống | Gaze ở 10% dưới viewport, blink | `scrollBy(+160px)` hoặc container con | Cần kiểm thử thực tế | — |
| 26 | Scroll lên | Gaze ở 10% trên viewport, blink | `scrollBy(-160px)` | Cần kiểm thử thực tế | — |

### 7.11. Kiểm thử dừng tracking

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 27 | Dừng từ popup | Bấm "Dừng điều khiển" | POST `/tracking/stop`, WS ngắt, overlay ẩn | Cần kiểm thử thực tế | — |

### 7.12. Kiểm thử trường hợp lỗi

| STT | Chức năng kiểm thử | Dữ liệu/Điều kiện kiểm thử | Kết quả mong đợi | Kết quả thực tế | Đánh giá |
|-----|---------------------|----------------------------|------------------|-----------------|---------|
| 28 | Mất webcam giữa chừng | Rút camera khi đang stream | Loop crash/log exception, stream dừng | Cần kiểm thử thực tế | — |
| 29 | Không phát hiện mặt | Che mặt / tối | `blink: true` hoặc không có prediction hợp lệ | Cần kiểm thử thực tế | — |
| 30 | Backend chưa chạy | Extension mở, không có service | Popup báo lỗi kết nối | Cần kiểm thử thực tế | — |
| 31 | WebSocket ngắt | Kill service khi đang track | SW reconnect backoff; overlay mất dữ liệu | Cần kiểm thử thực tế | — |
| 32 | WS khi stream chưa bật | Connect WS trước `/tracking/finish` | Server gửi error, close 1011 | Cần kiểm thử thực tế | — |

---

## 8. Đánh giá kết quả chương trình

### 8.1. Chức năng đã hoàn thành

- Pipeline gaze realtime: webcam → MediaPipe → Ridge → Kalman+EMA → WebSocket.
- Hiệu chuẩn 9 điểm với UI OpenCV fullscreen, lưu profile `.pkl`.
- Python Gaze Service FastAPI: onboarding REST + WebSocket `/gaze`.
- Chrome Extension MV3: popup wizard, service worker relay, GazeOverlay trên mọi trang.
- Blink-click và blink-scroll trên trình duyệt.
- Onboarding đầy đủ: camera, posture, calibrate, accuracy test (MAE ≤ 120px).
- Tải/tạo nhiều profile; chạy lại không cần calibrate (returning user).

### 8.2. Chức năng hoạt động ổn định (theo thiết kế)

- Kiến trúc local-only, tách biệt Python (ML) và Chrome (DOM).
- Lưu profile pickle — khởi động nhanh với `--auto-track`.
- Reconnect WebSocket tự động; inject content script động.
- Bộ lọc `kalman_ema` giảm rung so với raw prediction.

### 8.3. Hạn chế còn tồn tại

- Độ chính xác gaze phụ thuộc ánh sáng, tư thế, chất lượng webcam — thấp hơn eye tracker chuyên dụng.
- Tọa độ màn hình → viewport có thể sai lệch khi multi-monitor hoặc scale DPI khác nhau.
- **`dwell-click` chưa triển khai** — chỉ blink-click; slider `dwellTimeMs` chưa có tác dụng ở content script.
- `clickEnabled`, `showGazeDot`, `gazeMoveSensitivity` trong popup **chưa được content script đọc**.
- Không lưu lịch sử gaze / log để đánh giá định lượng sau phiên dùng.
- Calibration và posture bắt buộc cửa sổ OpenCV — trải nghiệm chưa liền mạch trong browser.

### 8.4. Vấn đề kỹ thuật có thể gặp

- Xung đột NumPy 2.x với MediaPipe — yêu cầu `numpy<2`.
- Lần đầu cần tải `face_landmarker.task` (~vài MB).
- Service worker Chrome có thể idle — đã mitigated bằng `chrome.alarms`.
- `GazeLoop` chạy thread — calibration blocking không song song được (HTTP 409 nếu trùng bước).

### 8.5. Hướng cải tiến

- Triển khai **dwell-click** thật sự (đọc `dwellTimeMs`, timer trên phần tử focus).
- Đồng bộ settings popup → content script (`clickEnabled`, `showGazeDot`).
- Hiệu chuẩn trong browser (Canvas fullscreen) thay OpenCV — UX tốt hơn.
- Ghi log MAE/session để báo cáo định lượng trong đồ án.
- Hỗ trợ multi-monitor mapping chính xác hơn.
- Tối ưu FPS và độ trễ WebSocket end-to-end.

---

## 9. Bản nháp nội dung CHƯƠNG V: XÂY DỰNG CHƯƠNG TRÌNH

---

# CHƯƠNG V: XÂY DỰNG CHƯƠNG TRÌNH

Chương này trình bày quá trình xây dựng hệ thống EyeTrax — giải pháp theo dõi ánh nhìn bằng webcam và điều khiển trình duyệt web thông qua Chrome Extension. Hệ thống được triển khai theo mô hình **dịch vụ Python chạy local** kết hợp **tiện ích mở rộng Chrome**, không sử dụng cơ sở dữ liệu quan hệ hay Desktop Controller. Nội dung chương gồm ba mục: thu thập và lưu trữ dữ liệu, viết mã cho các module chính, kiểm thử và đánh giá chương trình.

---

## 5.1. Thu thập dữ liệu, xây dựng cơ sở dữ liệu vật lý

### 5.1.1. Đặc thù lưu trữ của hệ thống EyeTrax

Khác với các hệ thống quản lý thông tin truyền thống, EyeTrax không sử dụng MySQL, PostgreSQL hay SQL Server. Dữ liệu được phân thành hai nhóm: **dữ liệu xử lý tạm thời trong RAM** (frame webcam, vector đặc trưng, tọa độ gaze, hàng đợi WebSocket) và **dữ liệu lưu file vật lý** (profile mô hình, file cấu hình, cache MediaPipe).

### 5.1.2. Các loại dữ liệu chính

**Dữ liệu frame từ webcam** được đọc liên tục bằng OpenCV trong module `GazeLoop`, xử lý từng frame và không ghi ra đĩa.

**Dữ liệu landmark và đặc trưng** được trích xuất bởi `GazeEstimator` thông qua MediaPipe Face Landmarker, bao gồm tọa độ landmark vùng mắt đã chuẩn hóa theo hệ trục đầu (yaw, pitch, roll) và chỉ số EAR phục vụ phát hiện nháy mắt.

**Dữ liệu hiệu chuẩn 9 điểm** gồm các cặp (vector đặc trưng, tọa độ pixel màn hình) thu được khi người dùng lần lượt nhìn 9 điểm trên lưới 3×3. Dữ liệu này dùng để huấn luyện mô hình hồi quy Ridge ngay sau phiên hiệu chuẩn.

**Dữ liệu model/profile** được lưu dưới dạng file pickle (`.pkl`) trong thư mục `models/`, ví dụ `models/main.pkl`. File chứa mô hình Ridge và bộ chuẩn hóa `StandardScaler`.

**Dữ liệu cấu hình** nằm tại `config/eyetrax.json`, quy định địa chỉ host/port service (`127.0.0.1:8765`), chỉ số camera, phương pháp lọc (`kalman_ema`), tên profile mặc định.

**Dữ liệu gaze realtime** được đóng gói JSON và gửi qua WebSocket endpoint `/gaze` với các trường `x`, `y`, `blink`, `fps`, `ts`. Dữ liệu này không được lưu vào cơ sở dữ liệu.

### 5.1.3. Bảng tổng hợp lưu trữ dữ liệu

*Bảng 5.1. Phân loại dữ liệu hệ thống EyeTrax*

| STT | Loại dữ liệu | Nguồn phát sinh | Cách lưu trữ | Vai trò |
|-----|--------------|-----------------|--------------|---------|
| 1 | Frame webcam | `cv2.VideoCapture` | RAM | Đầu vào pipeline |
| 2 | Landmark/feature | `GazeEstimator.extract_features()` | RAM | Dự đoán gaze |
| 3 | Mẫu hiệu chuẩn 9 điểm | `run_9_point_calibration()` | RAM → `.pkl` | Train model cá nhân |
| 4 | Profile người dùng | `save_model()` | `models/*.pkl` | Tái sử dụng model |
| 5 | Cấu hình | `Settings.load()` | `config/eyetrax.json` | Tham số vận hành |
| 6 | Gaze realtime | `GazeLoop._broadcast()` | WebSocket (không persist) | Điều khiển trình duyệt |
| 7 | Cài đặt extension | Popup UI | `chrome.storage.sync` | Tùy chỉnh scroll/UI |

### 5.1.4. Mô hình MediaPipe

Lần chạy đầu tiên, hệ thống tải file `face_landmarker.task` từ Google Cloud Storage và cache tại `~/.cache/eyetrax/mediapipe/`. Đây là tài nguyên tĩnh, không thuộc mã nguồn dự án.

> **Hình 5.1.** Cấu trúc thư mục dự án *(bổ sung ảnh)*

---

## 5.2. Viết code cho các module chương trình chính

### 5.2.1. Tổng quan kiến trúc mã nguồn

Hệ thống gồm ba tầng mã nguồn chính: (1) thư viện **Core EyeTrax** (`src/eyetrax/`) xử lý computer vision và machine learning; (2) **Python Gaze Service** (`src/eyetrax_service/`) bọc core thành REST/WebSocket API; (3) **Chrome Extension** (`chrome-extension/`) nhận gaze và thực hiện tương tác DOM. Luồng dữ liệu: Webcam → GazeEstimator → Smoother → GazeLoop → WebSocket → Service Worker → GazeOverlay.

### 5.2.2. Module Core EyeTrax

**GazeEstimator** (`gaze.py`) là lớp trung tâm: khởi tạo MediaPipe Face Landmarker, triển khai `extract_features()` chuẩn hóa landmark theo tâm mắt và phát hiện blink bằng EAR; `train()` và `predict()` ủy quyền cho lớp `BaseModel` (Ridge mặc định); `save_model()`/`load_model()` serialize bằng pickle.

**Module hiệu chuẩn 9 điểm** (`calibration/nine_point.py`) triển khai quy trình: chờ nhận diện mặt → hiển thị lần lượt 9 điểm → pulse và capture mẫu → gọi `train()`. Hàm dùng chung `_pulse_and_capture()` trong `calibration/common.py`.

**Module làm mượt** (`filters/`) cung cấp `KalmanSmoother`, `KalmanEMASmoother`, `KDESmoother`, `NoSmoother`. Service mặc định dùng Kalman kết hợp EMA với `ema_alpha = 0.5`.

### 5.2.3. Module Python Gaze Service

Entry point `main.py` tạo ứng dụng FastAPI qua `create_app()`, đăng ký middleware CORS và bốn router: `health`, `websocket`, `profile`, `tracking`. Đối tượng `GazeLoop` được gắn vào `app.state` và quản lý vòng đời trong `lifespan`.

`GazeLoop` chạy thread nền `_run()`: đọc frame, gọi `extract_features()` và `predict()`, áp dụng smoother, broadcast JSON tới các subscriber queue. Các phương thức `begin_tracking_session()`, `run_calibration()`, `finish_tracking()` phục vụ onboarding từ popup.

API `/tracking/step/*` triển khai wizard từng bước; `/profile/*` quản lý danh sách và thao tác profile; WebSocket `/gaze` push dữ liệu realtime sau khi `finish_tracking()` kích hoạt stream.

### 5.2.4. Module Chrome Extension

**Popup** (`popup.js`) điều khiển trải nghiệm người dùng: gọi REST API, hiển thị wizard onboarding, quản lý profile và cài đặt. State-driven UI với ba tab Điều khiển, Hiệu chuẩn, Cài đặt.

**Service Worker** (`service_worker.js`) duy trì kết nối `ws://127.0.0.1:8765/gaze`, chuyển tiếp message `EYETRAX_GAZE` tới tab active, xử lý reconnect và keep-alive.

**GazeOverlay** (`gaze_overlay.js`) chuyển tọa độ màn hình sang viewport (`toViewport`), thực hiện hit-test DOM (`elementFromPoint`), highlight phần tử (`eyetrax-focus`). Cơ chế tương tác: **blink-click** ở vùng giữa, **blink-scroll** ở hai dải mép trên/dưới 10% chiều cao viewport.

### 5.2.5. Bảng tổng hợp module

*Bảng 5.2. Các module chương trình chính*

| STT | Module | File/Thư mục | Chức năng chính | Input | Output |
|-----|--------|--------------|-----------------|-------|--------|
| 1 | Popup/UI | `chrome-extension/popup/` | Onboarding, start/stop | REST API | HTTP POST, messages |
| 2 | Service Worker | `background/service_worker.js` | Relay WebSocket | WS gaze JSON | Tab messages |
| 3 | GazeOverlay | `content/gaze_overlay.js` | Overlay, click, scroll | Gaze JSON | DOM interaction |
| 4 | Gaze Service | `eyetrax_service/main.py` | FastAPI server | Config, HTTP/WS | REST + WS |
| 5 | GazeLoop | `eyetrax_service/gaze_loop.py` | Stream gaze | Webcam | JSON broadcast |
| 6 | Calibration 9p | `eyetrax/calibration/` | Hiệu chuẩn | Frames | Trained model |
| 7 | GazeEstimator | `eyetrax/gaze.py` | Feature, predict | Image | (x, y), blink |
| 8 | Smoothing | `eyetrax/filters/` | Lọc tọa độ | Raw (x,y) | Smooth (x,y) |
| 9 | Profile | `gaze_loop`, `routes/profile` | Lưu/tải model | Profile name | `.pkl` file |
| 10 | Config | `config/eyetrax.json` | Cấu hình | JSON | Settings |

> **Hình 5.2.** Giao diện Chrome Extension *(bổ sung ảnh popup)*  
> **Hình 5.3.** Màn hình hiệu chuẩn 9 điểm *(bổ sung ảnh cửa sổ OpenCV)*  
> **Hình 5.4.** Tracking gaze trên trình duyệt *(bổ sung ảnh overlay trên trang web)*

### 5.2.6. Ghi chú phạm vi

Dự án **không** triển khai Desktop Controller. Các lệnh CLI `eyetrax-demo` và `eyetrax-virtualcam` thuộc gói gốc EyeTrax, nằm ngoài luồng Chrome Extension và không trình bày trong phạm vi đồ án mở rộng trình duyệt.

---

## 5.3. Kiểm thử và đánh giá chương trình

### 5.3.1. Mục tiêu kiểm thử

Kiểm thử nhằm xác nhận các chức năng đã cài đặt hoạt động đúng theo thiết kế: service khởi động ổn định, extension kết nối backend, pipeline gaze realtime, hiệu chuẩn và lưu profile, overlay và tương tác blink-click/scroll, xử lý các tình huống lỗi thường gặp.

### 5.3.2. Môi trường kiểm thử

- Hệ điều hành: Windows 10/11
- Python 3.10 hoặc 3.11, virtual environment `.venv`
- Google Chrome với Extension EyeTrax đã load (Developer mode)
- Webcam laptop/USB, màn hình đơn
- Lệnh khởi động: `.\scripts\start_tracking.ps1` hoặc `eyetrax-service --profile main`

### 5.3.3. Kế hoạch kiểm thử chức năng

Kiểm thử được chia thành 12 nhóm: (1) khởi động service; (2) kết nối extension–backend; (3) webcam; (4) onboarding; (5) hiệu chuẩn 9 điểm; (6) lưu/tải profile; (7) gaze realtime; (8) hiển thị overlay; (9) blink-click; (10) blink-scroll; (11) dừng tracking; (12) xử lý lỗi (mất webcam, không có mặt, backend down, WebSocket ngắt).

*Bảng 5.3. Ma trận kiểm thử (trích)*

| STT | Nhóm | Điều kiện | Kết quả mong đợi | Kết quả thực tế |
|-----|------|-----------|------------------|-----------------|
| 1 | Khởi động service | `eyetrax-service` | `/health` trả `ok: true` | Cần kiểm thử thực tế |
| 5 | Kết nối WS | Stream active | Badge xanh, nhận JSON gaze | Cần kiểm thử thực tế |
| 12 | Calibrate 9p | Wizard bước 3 | `models/main.pkl` được tạo | Cần kiểm thử thực tế |
| 18 | Gaze realtime | `/tracking/finish` | `stream_active: true`, fps ~15–30 | Cần kiểm thử thực tế |
| 23 | Blink-click | Nhìn nút, nháy mắt | Phần tử được kích hoạt | Cần kiểm thử thực tế |
| 27 | Dừng tracking | Nút Dừng popup | Overlay ẩn, stream dừng | Cần kiểm thử thực tế |
| 30 | Backend down | Tắt service | Popup "Chưa kết nối" | Cần kiểm thử thực tế |

*Chi tiết đầy đủ 32 test case: xem Mục 7 tài liệu này.*

### 5.3.4. Đánh giá kết quả

**Ưu điểm:** Hệ thống hoàn thiện luồng end-to-end từ webcam đến tương tác trình duyệt; hiệu chuẩn 9 điểm cá nhân hóa mô hình; smoothing giảm rung; kiến trúc tách Python/Chrome dễ bảo trì; profile `.pkl` cho phép dùng lại không cần calibrate mỗi phiên.

**Hạn chế:** Độ chính xác gaze phụ thuộc môi trường (ánh sáng, tư thế, chất lượng camera); có độ trễ và sai lệch khi chuyển tọa độ màn hình sang viewport; blink-click chưa tự nhiên bằng dwell-click; một số tùy chọn popup (`dwellTimeMs`, `clickEnabled`) chưa được content script triển khai.

**Hướng cải tiến:** Bổ sung dwell-click; đồng bộ đầy đủ settings; hiệu chuẩn trong browser; ghi log MAE để đánh giá định lượng; tối ưu đa màn hình.

### 5.3.5. Kết luận chương

Chương V đã trình bày quá trình xây dựng hệ thống EyeTrax với mô hình lưu trữ file-based, mã nguồn module hóa rõ ràng và kế hoạch kiểm thử toàn diện. Hệ thống đáp ứng mục tiêu đồ án: theo dõi ánh nhìn bằng webcam thường và chuyển hóa thành thao tác trên trình duyệt web thông qua Chrome Extension, không yêu cầu thiết bị eye tracker chuyên dụng.

---

## Phụ lục: Danh sách ảnh cần bổ sung cho Word

| Hình | Nội dung | Ghi chú |
|------|----------|---------|
| Hình 5.1 | Cây thư mục dự án trong VS Code/Cursor | Chụp màn hình Explorer |
| Hình 5.2 | Popup Chrome Extension (3 tab) | Tab Điều khiển đang tracking |
| Hình 5.3 | Cửa sổ hiệu chuẩn 9 điểm OpenCV | Điểm xanh trên màn hình |
| Hình 5.4 | Overlay gaze trên trang web | Chấm đỏ + highlight nút |
| Hình 5.5 | Wizard onboarding (tùy chọn) | 4–5 bước trong popup |
| Hình 5.6 | Sơ đồ kiến trúc 3 tầng (tùy chọn) | Python ↔ Extension ↔ Browser |

---

*Tài liệu sinh từ phân tích mã nguồn thực tế — không mô tả chức năng không tồn tại (Desktop Controller, dwell-click, dashboard web riêng).*
