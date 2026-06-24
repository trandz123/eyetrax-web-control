# Tổng quan dự án EyeTrax

> Tài liệu tóm tắt đồ án — **theo dõi ánh nhìn (gaze tracking) bằng webcam** và **điều khiển trình duyệt Chrome bằng mắt**.  
> Phiên bản hiện tại trong repo: **v0.4.0** — cập nhật theo mã nguồn thư mục `EyeTrax`.

---

## 1. Chủ đề đồ án

**EyeTrax** là hệ thống theo dõi ánh nhìn bằng **webcam thường**, không cần thiết bị eye tracker chuyên dụng (Tobii, hồng ngoại, v.v.).

Dự án mở rộng từ thư viện open source [EyeTrax](https://github.com/ck-zhang/EyeTrax) (MIT, Chenkai Zhang) thành **giải pháp end-to-end**:

| Thành phần | Vai trò |
|------------|---------|
| **Thư viện Python lõi** (`src/eyetrax/`) | Computer Vision + ML: webcam → tọa độ gaze |
| **Python Gaze Service** (`src/eyetrax_service/`) | Backend FastAPI — camera, onboarding, stream gaze |
| **Chrome Extension** (`chrome-extension/`) | Overlay trên trang web, click/cuộn bằng mắt |

**Luồng xử lý chính:**

1. Webcam → OpenCV đọc frame
2. MediaPipe trích landmark khuôn mặt / mắt
3. **Hiệu chuẩn (calibration)** — người dùng nhìn các điểm trên màn hình
4. **Học máy (regression)** — ánh xạ đặc trưng mắt → tọa độ màn hình
5. **Làm mượt** — Kalman, Kalman+EMA (mặc định service), KDE
6. Stream JSON qua **WebSocket** → Extension vẽ điểm nhìn và tương tác DOM

**Lĩnh vực:** Computer Vision + Human–Computer Interaction (HCI) — accessibility, điều khiển trình duyệt không chạm tay.

---

## 2. Kiến trúc hệ thống

```mermaid
flowchart TB
    subgraph Local["Máy người dùng (local-only)"]
        CAM[Webcam]
        subgraph PY["Python — eyetrax-service :8765"]
            GE[GazeEstimator + models/*.pkl]
            SM[kalman_ema filter]
            API[FastAPI REST + WS /gaze]
            CAM --> GE --> SM --> API
        end

        subgraph CH["Chrome Extension MV3"]
            POP[Popup — UI điều khiển]
            BG[Service Worker]
            CS[Content Script — overlay]
            POP --> BG
            BG <-->|WebSocket| API
            BG --> CS
        end

        CS --> WEB[Trang web bất kỳ]
    end
```

**Nguyên tắc thiết kế (đã chốt):**

- Chỉ **Python** mở webcam — extension **không** dùng `getUserMedia` (tránh xung đột camera).
- Giao tiếp qua **localhost** (`127.0.0.1:8765`) — REST onboarding + WebSocket stream gaze ~30 fps.
- Profile người dùng lưu tại `models/<tên>.pkl` — lần sau không cần hiệu chuẩn lại.
- Chi tiết kiến trúc: [PHUONG_AN_CHROME_EXTENSION.md](./PHUONG_AN_CHROME_EXTENSION.md)

---

## 3. Công nghệ sử dụng

### 3.1. Python lõi & Service

| Thành phần | Công nghệ |
|------------|-----------|
| Ngôn ngữ | Python ≥ 3.9 (khuyến nghị **3.10 / 3.11**) |
| Nhận diện khuôn mặt | **MediaPipe Face Landmarker** (`.task`, cache `~/.cache/eyetrax/`) |
| Xử lý ảnh / video | **OpenCV** (`cv2`) |
| Tính toán | **NumPy** (< 2), **SciPy** |
| Dự đoán gaze | **scikit-learn** (Ridge mặc định, Elastic Net, SVR, MLP nhỏ) |
| Thông tin màn hình | **screeninfo** |
| Webcam ảo (CLI) | **pyvirtualcam** |
| Service backend | **FastAPI**, **uvicorn**, **websockets** |
| Đóng gói | **Hatchling**; có thể dùng **uv** (`uv.lock`) |

### 3.2. Chrome Extension

| Thành phần | Công nghệ |
|------------|-----------|
| Platform | **Chrome Extension Manifest V3** |
| Ngôn ngữ | JavaScript (popup, service worker, content script) |
| Lưu cài đặt | `chrome.storage.sync` |
| Quyền | `storage`, `tabs`, `alarms`, `scripting`, host `127.0.0.1:8765` |

### 3.3. Nguồn gốc upstream

- GitHub: https://github.com/ck-zhang/EyeTrax  
- PyPI: https://pypi.org/project/eyetrax/  
- DOI: https://doi.org/10.5281/zenodo.17188537  

*Nên trích dẫn nguồn gốc trong luận văn nếu fork hoặc mở rộng từ bản gốc.*

---

## 4. Cấu trúc thư mục

```
EyeTrax/
├── README.md                      # Hướng dẫn đầy đủ (tiếng Việt)
├── TONG_QUAN_DU_AN.md             # Tài liệu này
├── HUONG_DAN_CHAY.md              # Hướng dẫn cài đặt & chạy Windows
├── PHUONG_AN_CHROME_EXTENSION.md  # Kiến trúc & plan extension
├── pyproject.toml                 # Metadata, CLI scripts, [service] extra
├── uv.lock
├── config/
│   └── eyetrax.json               # Host, port, camera, filter, profile
├── models/                        # Profile .pkl (gitignore, trừ .gitkeep)
├── scripts/
│   ├── start_tracking.ps1         # Lần đầu / onboarding
│   ├── run_service_daily.ps1      # Lần sau — auto-track
│   └── first_calibration.ps1
├── docs/                          # Sơ đồ UML, luồng, chương luận văn
├── chrome-extension/
│   ├── manifest.json              # MV3, v0.4.0
│   ├── background/service_worker.js
│   ├── content/gaze_overlay.js    # Overlay, click, scroll
│   ├── popup/popup.html           # UI 3 tab + status card
│   └── pages/demo.html
└── src/
    ├── eyetrax/                   # Thư viện lõi
    │   ├── gaze.py                # GazeEstimator
    │   ├── calibration/           # 9p, 5p, dense, lissajous, adaptive
    │   ├── models/                # ridge, elastic_net, svr, tiny_mlp
    │   ├── filters/               # kalman, kalman_ema, kde, none
    │   ├── app/                   # demo, virtualcam, build_model
    │   └── utils/
    └── eyetrax_service/           # Backend cho extension
        ├── main.py                # Entry: eyetrax-service
        ├── gaze_loop.py           # Thread gaze + broadcast WS
        ├── onboarding.py          # Camera, posture, calibrate, accuracy
        ├── session.py             # TrackingPhase, SetupProgress
        └── routes/                # health, websocket, profile, tracking
```

---

## 5. Thư viện Python lõi — cách hoạt động

### 5.1. Trích đặc trưng — `GazeEstimator`

File: `src/eyetrax/gaze.py`

- MediaPipe trả về landmark 3D khuôn mặt.
- Chuẩn hóa theo tâm mắt, xoay theo hệ trục đầu (**yaw, pitch, roll**), scale theo khoảng cách hai mắt.
- Lấy tập chỉ số vùng mắt + điểm mũi/trán/cằm (`constants.py`).
- **Phát hiện nháy mắt:** EAR (Eye Aspect Ratio) so với ngưỡng động từ lịch sử gần đây.

### 5.2. Hiệu chuẩn (calibration)

| Mã | Mô tả |
|----|--------|
| `9p` | Lưới 9 điểm (**mặc định** service & demo) |
| `5p` | 5 điểm — nhanh hơn |
| `dense` | Lưới dày (`--grid-rows`, `--grid-cols`) |
| `lissajous` | Điểm chạy theo đường Lissajous (~5 giây) |
| adaptive | Lệnh `eyetrax-build-model` — điểm blue-noise, retrain dần |

### 5.3. Mô hình & bộ lọc

| `--model` | Thuật toán |
|-----------|------------|
| `ridge` | Ridge regression (**mặc định**) |
| `elastic_net` | Elastic Net |
| `svr` / `linear_svr` | Support Vector Regression |
| `tiny_mlp` | MLP nhỏ |

| `--filter` | Mô tả |
|------------|--------|
| `none` | Không lọc |
| `kalman` | Bộ lọc Kalman (OpenCV) |
| `kalman_ema` | Kalman + EMA — **mặc định service** (`ema_alpha: 0.5`) |
| `kde` | Kernel Density Estimation |

---

## 6. Python Gaze Service & Chrome Extension

### 6.1. Luồng Start Tracking (onboarding)

```text
Start Tracking
  → (1) Kiểm tra webcam
  → (2) Nhận diện mặt + hướng dẫn tư thế (cửa sổ OpenCV fullscreen)
  → (3) Hiệu chuẩn 9 điểm              [lần đầu]
  → (4) Test độ chính xác (MAE ≤ 120px) [lần đầu]
  → (5) Stream gaze + overlay extension
```

**Lần sau** (đã có `models/main.pkl`): bỏ bước 3–4, chỉ webcam + tư thế → stream ngay.

Chi tiết: [docs/LUONG_START_TRACKING.md](./docs/LUONG_START_TRACKING.md)

### 6.2. REST API (popup gọi)

| Endpoint | Mô tả |
|----------|--------|
| `GET /health` | Trạng thái service, profile, `phase`, `setup`, `ready_for_tracking` |
| `POST /tracking/start` | Bắt đầu phiên Start Tracking |
| `GET /tracking/status` | Trạng thái session hiện tại |
| `POST /tracking/step/camera` | Kiểm tra webcam |
| `POST /tracking/step/posture` | Kiểm tra tư thế |
| `POST /tracking/step/calibrate` | Hiệu chuẩn 9 điểm |
| `POST /tracking/step/accuracy` | Test độ chính xác |
| `POST /tracking/finish` | Bắt đầu stream gaze |
| `POST /tracking/stop` | Dừng stream |

### 6.3. WebSocket `/gaze`

Server push JSON ~30 fps:

```json
{"type": "gaze", "x": 960, "y": 540, "blink": false, "fps": 28.5, "ts": 1718551029.1}
```

Client (Service Worker) chỉ cần connect và nhận — không gửi dữ liệu ngược.

### 6.4. Chrome Extension — giao diện popup

Popup gồm **3 tab**: Điều khiển · Hiệu chuẩn · Cài đặt.

**Status card** (luôn hiển thị) theo dõi 5 chỉ số:

| Chỉ số | Ý nghĩa |
|--------|---------|
| **Server** | `eyetrax-service` có phản hồi tại `127.0.0.1:8765` không |
| **Camera** | Webcam hoạt động qua Python |
| **Mô hình AI** | Profile `.pkl` đã load |
| **Hiệu chuẩn** | Đã hoàn tất calibration |
| **Tracking** | Đang stream gaze hay không |

Mỗi dòng có **dot màu** (xanh / vàng / xám) phản ánh trạng thái realtime — ví dụ `#si-server-dot` cho kết nối server.

### 6.5. Điều khiển trên trang web (content script)

| Hành động | Cách dùng |
|-----------|-----------|
| Di chuyển điểm nhìn | Nhìn xung quanh — chấm overlay theo gaze |
| **Click** | Nhìn vào phần tử → **nháy mắt** |
| **Cuộn lên** | Nhìn mép trên (~10% viewport) → **nháy mắt** |
| **Cuộn xuống** | Nhìn mép dưới → **nháy mắt** |

---

## 7. Cấu hình mặc định

File `config/eyetrax.json`:

```json
{
  "service": { "host": "127.0.0.1", "port": 8765 },
  "gaze": {
    "camera_index": 0,
    "filter": "kalman_ema",
    "ema_alpha": 0.5,
    "calibration_method": "9p"
  },
  "profile": { "default": "main", "models_dir": "models" }
}
```

---

## 8. Cách chạy dự án

### 8.1. Cài đặt (một lần)

```powershell
cd D:\do_an\eyeTrax_final\EyeTrax
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[service]"
```

Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → chọn `chrome-extension/`

Hướng dẫn chi tiết: [HUONG_DAN_CHAY.md](./HUONG_DAN_CHAY.md)

### 8.2. Lần đầu sử dụng

**Terminal** (giữ cửa sổ mở):

```powershell
eyetrax-service
# hoặc: .\scripts\start_tracking.ps1
```

Khi khởi động thành công, log hiển thị:

```text
Service san sang — hoan tat Start Tracking trong popup (hoac dung --auto-track).
EyeTrax Service ready on ws://127.0.0.1:8765/gaze
```

**Chrome:** Mở popup → **Bắt đầu theo dõi** → chạy lần lượt các bước onboarding → **Bắt đầu dùng (stream gaze)**.

### 8.3. Các lần sau

```powershell
eyetrax-service --profile main --auto-track
# hoặc: .\scripts\run_service_daily.ps1
```

### 8.4. CLI demo độc lập (không cần extension)

| Lệnh | Mục đích |
|------|----------|
| `eyetrax-demo` | Demo toàn màn hình + con trỏ gaze |
| `eyetrax-virtualcam` | Xuất overlay ra webcam ảo (OBS) |
| `eyetrax-build-model` | Hiệu chuẩn adaptive, lưu `.pkl` |
| `eyetrax-service` | Backend cho Chrome Extension |

---

## 9. Sơ đồ luồng dữ liệu (end-to-end)

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant POP as Popup Extension
    participant SVC as eyetrax-service
    participant CV as OpenCV / MediaPipe
    participant CS as Content Script

    U->>POP: Bắt đầu theo dõi
    POP->>SVC: POST /tracking/start
    POP->>SVC: POST /tracking/step/camera
    POP->>SVC: POST /tracking/step/posture
    SVC->>CV: Calibration 9 điểm (lần đầu)
    POP->>SVC: POST /tracking/finish
    SVC->>SVC: GazeLoop thread start
    SVC-->>POP: WS /gaze JSON stream
    POP->>CS: Broadcast gaze
    CS->>U: Overlay + click/scroll
```

---

## 10. Đóng góp mở rộng so với bản gốc

Dự án upstream chỉ cung cấp thư viện Python + CLI demo. **Đồ án đã bổ sung:**

- [x] **Python Gaze Service** (`eyetrax-service`) — FastAPI, WebSocket, quản lý profile
- [x] **Onboarding từng bước** — camera, tư thế, calibrate, kiểm tra MAE
- [x] **Chrome Extension MV3** — popup UI, service worker, content script overlay
- [x] **Điều khiển trình duyệt bằng mắt** — nháy mắt click, nhìn mép cuộn trang
- [x] **Lưu profile** `models/<tên>.pkl` — không calibrate lại mỗi lần
- [x] **Script PowerShell** — `start_tracking.ps1`, `run_service_daily.ps1`
- [x] **Tài liệu tiếng Việt** — README, hướng dẫn chạy, sơ đồ UML trong `docs/`
- [x] **Cải thiện Kalman / camera** — tune smoother, xử lý webcam ổn định hơn cho service

---

## 11. Điểm mạnh (nhấn khi bảo vệ)

- Chi phí thấp — chỉ cần webcam + màn hình + Chrome.
- Chạy **realtime** sau khi hiệu chuẩn (~30 fps qua WebSocket).
- **Điều khiển trình duyệt không chạm tay** — click, cuộn bằng mắt.
- Onboarding có hướng dẫn tư thế + kiểm tra độ chính xác (MAE).
- **Lưu profile** — trải nghiệm lần sau nhanh hơn.
- Tách biệt rõ: Python xử lý CV/ML, Extension xử lý DOM — dễ bảo trì.
- Vẫn giữ được CLI demo gốc (`eyetrax-demo`) để so sánh / demo offline.

---

## 12. Hạn chế & câu hỏi hội đồng thường gặp

| Vấn đề | Giải thích ngắn |
|--------|----------------|
| Độ chính xác | Thấp hơn eye tracker chuyên nghiệp; phụ thuộc setup, ngưỡng MAE ~120px |
| Calibration | Cần calibrate theo người dùng / vị trí ghế / màn hình |
| Môi trường | Ánh sáng, tư thế đầu, khoảng cách camera ảnh hưởng nhiều |
| Local-only | Service chỉ chạy localhost — không deploy cloud |
| Phụ thuộc | MediaPipe; lần đầu cần tải `face_landmarker.task` |
| NumPy | Yêu cầu `numpy<2`; tránh Python 3.13 khi cài đặt |
| Chrome only | Extension MV3 — chưa hỗ trợ Firefox/Safari |

---

## 13. Gợi ý kịch bản demo bảo vệ (~5–7 phút)

1. **Giới thiệu** (30s): Vấn đề accessibility — điều khiển web bằng mắt, không cần thiết bị đắt.
2. **Khởi động service** (30s): Terminal `eyetrax-service` — chỉ server dot xanh trên popup.
3. **Onboarding** (2 phút): Webcam → tư thế → calibrate 9 điểm → test accuracy.
4. **Demo trên web** (2 phút): Mở Google/Wikipedia — điểm nhìn theo mắt; nháy mắt click link; cuộn bằng mép màn hình.
5. **Lần sau** (30s): `--auto-track`, bỏ calibrate — chứng minh profile `.pkl`.
6. *(Tùy chọn)* So sánh `eyetrax-demo` CLI vs extension.
7. **Kết** (30s): Ứng dụng accessibility, nghiên cứu HCI, hướng mở rộng.

---

## 14. Tài liệu tham khảo trong repo

| File | Nội dung |
|------|----------|
| [README.md](./README.md) | Hướng dẫn đầy đủ, API, cấu trúc |
| [HUONG_DAN_CHAY.md](./HUONG_DAN_CHAY.md) | Cài đặt Windows từng bước |
| [PHUONG_AN_CHROME_EXTENSION.md](./PHUONG_AN_CHROME_EXTENSION.md) | Kiến trúc & plan triển khai |
| [docs/LUONG_START_TRACKING.md](./docs/LUONG_START_TRACKING.md) | Luồng onboarding chi tiết |
| `docs/*DIAGRAM*` | Use case, class, sequence, activity diagram |

---

## 15. Phiên bản & trạng thái hiện tại

| Mục | Giá trị |
|-----|---------|
| Package Python | **0.4.0** (`src/eyetrax/_version.py`) |
| Chrome Extension | **0.4.0** (`manifest.json`) |
| Service API | **0.1.0** (`eyetrax_service/main.py`) |
| Port mặc định | `8765` |
| Profile mặc định | `main` → `models/main.pkl` |

**Trạng thái chạy mẫu** (khi chưa có profile):

```text
WARNING: Profile 'main' not found in models.
INFO: Service san sang — hoan tat Start Tracking trong popup.
INFO: EyeTrax Service ready on ws://127.0.0.1:8765/gaze
```

→ Service đã sẵn sàng; cần hoàn tất onboarding trong popup Chrome để tạo `models/main.pkl`.

---

## 16. Trích dẫn (BibTeX)

```bibtex
@software{Zhang2025_EyeTrax,
  author       = {Chenkai Zhang},
  title        = {EyeTrax},
  version      = {0.2.2},
  date         = {2025-04-23},
  url          = {https://pypi.org/project/eyetrax/},
  repository   = {https://github.com/ck-zhang/EyeTrax},
  doi          = {10.5281/zenodo.17188537},
  keywords     = {eye tracking, computer vision}
}
```

---

*Tài liệu mô tả trạng thái dự án EyeTrax v0.4 trong repo hiện tại. Bổ sung kết quả đánh giá / số liệu thực nghiệm trước khi nộp luận văn.*
