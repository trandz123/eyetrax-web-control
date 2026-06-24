# EyeTrax

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.17188537.svg)](https://doi.org/10.5281/zenodo.17188537)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![Python](https://img.shields.io/badge/Python-3.9%2B-blue.svg)
![Version](https://img.shields.io/badge/version-0.4.0-green.svg)

**EyeTrax** là hệ thống **theo dõi ánh nhìn (gaze tracking) bằng webcam thường** — không cần thiết bị eye tracker chuyên dụng. Dự án gồm thư viện Python lõi, **Python Gaze Service** (FastAPI + WebSocket) và **Chrome Extension** để hiển thị điểm nhìn, click và cuộn trang trên trình duyệt.

> Dựa trên thư viện open source [EyeTrax](https://github.com/ck-zhang/EyeTrax) (MIT) — mở rộng thêm luồng Chrome Extension cho đồ án.

---

## Tính năng

### Hệ thống Chrome Extension (luồng chính)

- Onboarding từng bước: kiểm tra webcam → căn tư thế → hiệu chuẩn 9 điểm → kiểm tra độ chính xác
- Stream gaze realtime qua WebSocket (`~30 fps`)
- Overlay điểm nhìn trên mọi tab trình duyệt
- **Nháy mắt** để click phần tử đang nhìn
- **Nhìn mép trên/dưới màn hình + nháy mắt** để cuộn trang
- Lưu profile người dùng (`models/<tên>.pkl`) — lần sau không cần hiệu chuẩn lại

### Thư viện Python lõi

- Ước lượng gaze realtime từ webcam
- Nhiều quy trình hiệu chuẩn: `9p`, `5p`, `dense`, `lissajous`, adaptive
- Bộ lọc làm mượt: Kalman, Kalman+EMA, KDE
- Lưu / tải model (`GazeEstimator`)
- CLI demo toàn màn hình và virtual webcam (OBS)

---

## Kiến trúc

```text
┌─────────────────────────────────────────────────────────────┐
│  Máy người dùng (local-only)                                │
│                                                             │
│  Webcam ──► Python Gaze Service (:8765)                     │
│               ├─ GazeEstimator + profile .pkl               │
│               ├─ REST API (onboarding, profile)             │
│               └─ WebSocket /gaze                            │
│                        │                                    │
│                        ▼                                    │
│               Chrome Extension (MV3)                        │
│               ├─ Service Worker (nhận gaze)                 │
│               ├─ Popup (UI điều khiển)                      │
│               └─ Content Script (overlay, click, scroll)  │
└─────────────────────────────────────────────────────────────┘
```

| Thành phần | Thư mục | Vai trò |
|------------|---------|---------|
| Core EyeTrax | `src/eyetrax/` | CV + ML: webcam → tọa độ gaze |
| Python Gaze Service | `src/eyetrax_service/` | FastAPI backend cho extension |
| Chrome Extension | `chrome-extension/` | UI, WebSocket client, overlay DOM |
| Profile | `models/*.pkl` | Model đã train sau hiệu chuẩn |
| Cấu hình | `config/eyetrax.json` | Host, port, camera, filter, profile |

**Lưu ý:** Chỉ **Python** mở webcam (OpenCV). Extension **không** dùng `getUserMedia` để tránh xung đột camera.

---

## Yêu cầu hệ thống

| Yêu cầu | Ghi chú |
|---------|---------|
| **Python 3.10 hoặc 3.11** | Khuyến nghị. Tránh Python 3.13 (dễ lỗi `numpy<2`) |
| **Google Chrome** | Cài extension ở chế độ Developer |
| **Webcam** | Laptop hoặc USB, thường là camera `0` |
| **Windows 10/11** | Script `.ps1` hỗ trợ Windows; có thể chạy thủ công trên OS khác |
| **Mạng (lần đầu)** | Tải model MediaPipe `face_landmarker.task` (~vài MB) |

---

## Cài đặt

### 1. Clone và tạo môi trường

```powershell
cd D:\do_an\eyeTrax_final\EyeTrax

py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1

python -m pip install --upgrade pip
pip install -e ".[service]"
```

Lệnh `pip install -e ".[service]"` cài cả thư viện lõi và dependency service (`fastapi`, `uvicorn`, `websockets`).

**Thay thế bằng uv:**

```bash
pip install uv
uv sync
uv pip install -e ".[service]"
```

### 2. Kiểm tra cài đặt

```powershell
eyetrax-service --help
eyetrax-demo --help
```

Thấy version `0.4.0` là thành công.

### 3. Cài Chrome Extension

1. Mở `chrome://extensions`
2. Bật **Developer mode**
3. **Load unpacked** → chọn thư mục `chrome-extension/`
4. Icon **EyeTrax Gaze Overlay** xuất hiện trên thanh công cụ

---

## Chạy nhanh — Chrome Extension

### Lần đầu (có hiệu chuẩn)

**Terminal** — giữ cửa sổ này mở:

```powershell
.\scripts\start_tracking.ps1
```

Hoặc:

```powershell
eyetrax-service --profile main
```

Service lắng nghe `http://127.0.0.1:8765`.

**Chrome:**

1. Mở popup EyeTrax → **Bắt đầu theo dõi**
2. Lần đầu: chạy lần lượt **Webcam** → **Tư thế** → **Hiệu chuẩn 9 điểm** → **Kiểm tra độ chính xác**
3. Bấm **Bắt đầu dùng (stream gaze)**
4. Mở trang web bất kỳ — điểm nhìn hiển thị trên trang

### Các lần sau (đã có profile)

```powershell
.\scripts\run_service_daily.ps1
```

Hoặc:

```powershell
eyetrax-service --profile main --auto-track
```

Mở popup → **Bắt đầu theo dõi** → chỉ cần webcam + tư thế → stream ngay.

### Luồng onboarding

```text
Start Tracking
  → (1) Kiểm tra webcam
  → (2) Nhận diện mặt + hướng dẫn tư thế
  → (3) Hiệu chuẩn 9 điểm        [lần đầu]
  → (4) Test độ chính xác (MAE)   [lần đầu, ngưỡng ≤ 120px]
  → (5) Stream gaze + extension overlay
```

Chi tiết: [docs/LUONG_START_TRACKING.md](docs/LUONG_START_TRACKING.md)

---

## Điều khiển bằng mắt (trên trang web)

| Hành động | Cách dùng |
|-----------|-----------|
| Di chuyển điểm nhìn | Nhìn xung quanh trang — chấm overlay theo gaze |
| Click | Nhìn vào nút/link/ô nhập → **nháy mắt** |
| Cuộn lên | Nhìn **mép trên** màn hình (~10%) → **nháy mắt** |
| Cuộn xuống | Nhìn **mép dưới** màn hình → **nháy mắt** |
| Dừng | Popup → **Dừng điều khiển** |

---

## Python Gaze Service

### Khởi động

```powershell
eyetrax-service                          # profile mặc định trong config
eyetrax-service --profile main           # chỉ định profile
eyetrax-service --calibrate              # hiệu chuẩn rồi lưu profile
eyetrax-service --auto-track             # bỏ wizard, stream ngay nếu có .pkl
eyetrax-service --port 9000              # đổi port
eyetrax-service --model-file path.pkl    # load file .pkl trực tiếp
```

### REST API

| Endpoint | Mô tả |
|----------|-------|
| `GET /health` | Trạng thái service, profile, phase onboarding |
| `POST /tracking/start` | Bắt đầu phiên Start Tracking |
| `POST /tracking/step/camera` | Kiểm tra webcam |
| `POST /tracking/step/posture` | Kiểm tra tư thế |
| `POST /tracking/step/calibrate` | Hiệu chuẩn 9 điểm |
| `POST /tracking/step/accuracy` | Test độ chính xác |
| `POST /tracking/step/accuracy/skip` | Bỏ qua test accuracy |
| `POST /tracking/finish` | Bắt đầu stream gaze |
| `POST /tracking/stop` | Dừng stream |
| `GET /tracking/status` | Trạng thái phiên hiện tại |
| `GET /profile/list` | Danh sách profile `.pkl` |
| `POST /profile/load` | Load profile |
| `POST /profile/calibrate` | Hiệu chuẩn và lưu profile |

### WebSocket

```
ws://127.0.0.1:8765/gaze
```

Payload mẫu:

```json
{"type": "gaze", "x": 640, "y": 360, "blink": false, "fps": 28.5, "ts": 1710000000.0}
```

---

## Cấu hình

File mặc định: `config/eyetrax.json`

```json
{
  "service": {
    "host": "127.0.0.1",
    "port": 8765,
    "log_level": "info"
  },
  "gaze": {
    "camera_index": 0,
    "filter": "kalman_ema",
    "ema_alpha": 0.5,
    "calibration_method": "9p"
  },
  "profile": {
    "default": "main",
    "models_dir": "models"
  }
}
```

Profile sau hiệu chuẩn lưu tại `models/main.pkl` (hoặc tên profile khác).

Model MediaPipe cache: `~/.cache/eyetrax/mediapipe/face_landmarker.task`

---

## CLI — Demo độc lập (không cần extension)

| Lệnh | Mục đích |
|------|----------|
| `eyetrax-demo` | Demo toàn màn hình + con trỏ gaze |
| `eyetrax-virtualcam` | Xuất overlay ra webcam ảo (OBS) |
| `eyetrax-build-model` | Hiệu chuẩn adaptive, lưu `.pkl` |
| `eyetrax-service` | Backend cho Chrome Extension |

### Tham số thường dùng

| Flag | Giá trị / mặc định | Ý nghĩa |
|------|-------------------|---------|
| `--camera` | `0` | Chỉ số webcam |
| `--calibration` | `9p` | `9p`, `5p`, `lissajous`, `dense` |
| `--filter` | `none` | `kalman`, `kalman_ema`, `kde`, `none` |
| `--model` | `ridge` | `ridge`, `elastic_net`, `svr`, `tiny_mlp` |
| `--model-file` | — | Đường dẫn `.pkl` đã train |
| `--ema-alpha` | `0.25` | Độ mượt EMA (với `kalman_ema`) |

### Ví dụ

```powershell
eyetrax-demo --calibration 9p --filter kalman --camera 0

eyetrax-demo --filter kalman_ema --ema-alpha 0.5

eyetrax-demo --calibration dense --grid-rows 7 --grid-cols 7

eyetrax-virtualcam --filter kde --calibration 5p

eyetrax-build-model --outfile gaze_model.pkl --camera 0
```

Hướng dẫn chi tiết từng bước cài đặt: [HUONG_DAN_CHAY.md](HUONG_DAN_CHAY.md)

---

## Sử dụng như thư viện Python

```python
from eyetrax import GazeEstimator, run_9_point_calibration
import cv2

estimator = GazeEstimator()
run_9_point_calibration(estimator)
estimator.save_model("models/main.pkl")

# Load lại
estimator = GazeEstimator()
estimator.load_model("models/main.pkl")

cap = cv2.VideoCapture(0)
while True:
    ret, frame = cap.read()
    features, blink = estimator.extract_features(frame)
    if features is not None and not blink:
        x, y = estimator.predict([features])[0]
        print(f"Gaze: ({x:.0f}, {y:.0f})")
```

---

## Cấu trúc thư mục

```text
EyeTrax/
├── README.md
├── pyproject.toml              # Metadata, dependencies, entry points
├── uv.lock
├── config/
│   └── eyetrax.json            # Cấu hình service
├── models/
│   └── *.pkl                   # Profile người dùng (gitignore)
├── scripts/
│   ├── start_tracking.ps1      # Khởi động service + wizard popup
│   ├── run_service_daily.ps1   # Service --auto-track (đã có profile)
│   ├── first_calibration.ps1
│   └── run_daily.ps1
├── chrome-extension/
│   ├── manifest.json           # Manifest MV3
│   ├── background/             # Service Worker, WebSocket client
│   ├── popup/                  # Giao diện popup
│   ├── content/                # GazeOverlay, click, scroll
│   └── icons/
├── src/
│   ├── eyetrax/                # Core library
│   │   ├── gaze.py
│   │   ├── calibration/
│   │   ├── models/
│   │   ├── filters/
│   │   └── app/                # demo, virtualcam, build_model
│   └── eyetrax_service/        # FastAPI service
│       ├── main.py
│       ├── gaze_loop.py
│       ├── onboarding.py
│       └── routes/
└── docs/                       # Tài liệu UML, luồng, báo cáo
```

---

## Công nghệ

| Thành phần | Công nghệ |
|------------|-----------|
| Ngôn ngữ lõi | Python ≥ 3.9 |
| Backend service | FastAPI, Uvicorn, WebSockets |
| Extension | JavaScript, Chrome Extension MV3 |
| Nhận diện khuôn mặt | MediaPipe Face Landmarker |
| Xử lý ảnh | OpenCV |
| ML | scikit-learn (Ridge mặc định) |
| Làm mượt | Kalman, Kalman+EMA, KDE |
| Đóng gói | Hatchling, uv |

---

## Xử lý sự cố

| Vấn đề | Cách xử lý |
|--------|------------|
| Extension không kết nối service | Kiểm tra terminal đang chạy `eyetrax-service`; thử `GET http://127.0.0.1:8765/health` |
| Không thấy mặt / calibrate lỗi | Đổi `camera_index` trong config; chỉnh ánh sáng; nhìn thẳng webcam |
| `eyetrax-service` không nhận lệnh | Activate venv; chạy lại `pip install -e ".[service]"` |
| Lỗi NumPy / mediapipe | Dùng Python 3.11; trong venv: `pip install "numpy<2"` rồi cài lại |
| Lỗi tải MediaPipe | Kiểm tra mạng; hoặc set `EYETRAX_FACE_LANDMARKER_MODEL` trỏ tới file `.task` |
| Profile không tìm thấy | Chạy hiệu chuẩn lần đầu hoặc `eyetrax-service --calibrate` |

---

## Tài liệu thêm

| Tài liệu | Nội dung |
|----------|----------|
| [HUONG_DAN_CHAY.md](HUONG_DAN_CHAY.md) | Hướng dẫn cài đặt và chạy từng bước (Windows) |
| [TONG_QUAN_DU_AN.md](TONG_QUAN_DU_AN.md) | Tổng quan kỹ thuật thư viện lõi |
| [PHUONG_AN_CHROME_EXTENSION.md](PHUONG_AN_CHROME_EXTENSION.md) | Kiến trúc và phương án extension |
| [docs/LUONG_START_TRACKING.md](docs/LUONG_START_TRACKING.md) | Luồng Start Tracking chi tiết |
| [docs/](docs/) | Phân tích UML, sequence diagram, báo cáo đồ án |

---

## Nguồn gốc & trích dẫn

Thư viện lõi dựa trên **EyeTrax** của Chenkai Zhang (MIT License):

- GitHub: https://github.com/ck-zhang/EyeTrax
- PyPI: https://pypi.org/project/eyetrax/
- DOI: https://doi.org/10.5281/zenodo.17188537

**BibTeX**

```bibtex
@software{Zhang2025_EyeTrax,
  author       = {Chenkai Zhang},
  title        = {EyeTrax},
  version      = {0.4.0},
  date         = {2025-04-23},
  url          = {https://pypi.org/project/eyetrax/},
  repository   = {https://github.com/ck-zhang/EyeTrax},
  doi          = {10.5281/zenodo.17188537},
  keywords     = {eye tracking, computer vision}
}
```

**APA**

```
Zhang, C. (2025). EyeTrax (0.4.0) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.17188537
```

---

## Giấy phép

Dự án sử dụng giấy phép [MIT](LICENSE).
