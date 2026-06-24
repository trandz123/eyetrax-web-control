# Phân tích Use Case Diagram — EyeTrax Chrome Extension

> Tài liệu phục vụ vẽ Use Case Diagram cho đồ án.  
> **Phạm vi:** Chỉ Chrome Extension + Python Gaze Service + Core Engine + Webcam.  
> **Loại trừ:** Desktop Windows, Desktop Controller, điều khiển chuột toàn hệ điều hành, `eyetrax-demo`, `eyetrax-virtualcam`.  
> Cập nhật theo mã nguồn repo `EyeTrax` (v0.4.0).

---

## Mục lục

1. [Tổng quan phạm vi hệ thống](#1-tổng-quan-phạm-vi-hệ-thống)
2. [Danh sách tác nhân](#2-danh-sách-tác-nhân-dùng-cho-use-case-diagram)
3. [Danh sách chức năng chính](#3-danh-sách-chức-năng-chính-của-hệ-thống)
4. [Luồng nghiệp vụ chính](#4-luồng-nghiệp-vụ-chính-của-người-dùng)
5. [Quan hệ Include / Extend](#5-mối-quan-hệ-include--extend-giữa-các-use-case)
6. [Gợi ý System Boundary](#6-gợi-ý-system-boundary-cho-use-case-diagram)
7. [Gợi ý vẽ StarUML](#7-gợi-ý-sơ-đồ-use-case-chuẩn-staruml)
8. [Ba bảng tổng hợp](#8-xuất-kết-quả-cuối-cùng-dưới-dạng-bảng)
9. [Kiểm tra lần cuối](#9-kiểm-tra-lại-lần-cuối)

---

## 1. Tổng quan phạm vi hệ thống

### Hệ thống EyeTrax hiện tại dùng để làm gì?

EyeTrax là hệ thống **điều khiển và trợ giúp tương tác trình duyệt Chrome bằng ánh mắt** thông qua webcam thường. Luồng chính:

1. Python service đọc webcam → nhận diện khuôn mặt/mắt (MediaPipe) → hiệu chuẩn → ước lượng tọa độ gaze trên màn hình → lọc tín hiệu.
2. Stream tọa độ gaze qua WebSocket (`ws://127.0.0.1:8765/gaze`).
3. Chrome Extension nhận dữ liệu → hiển thị con trỏ gaze trên trang web → highlight / click / scroll phần tử DOM.

### Người dùng tương tác qua những giao diện nào?

| Giao diện | Vai trò |
|-----------|---------|
| **Popup Extension** (`chrome-extension/popup/`) | Điều khiển chính: kết nối, onboarding, bật/tắt tracking, hiệu chuẩn, cài đặt |
| **Trang web đang duyệt** | Nơi hiển thị overlay gaze và thực hiện click/scroll |
| **Cửa sổ OpenCV fullscreen** (`EyeTrax Setup`) | Hiệu chuẩn, căn tư thế, kiểm tra độ chính xác (do Python mở) |
| **Terminal** | Chạy `eyetrax-service` (người dùng / kỹ thuật viên) |
| **Trang demo** (`chrome-extension/pages/demo.html`) | Demo bảo vệ đồ án — chọn ô bằng gaze |

**Không có Dashboard web riêng** trong repo hiện tại — Popup Extension đóng vai trò giao diện điều khiển.

### Chrome Extension đóng vai trò gì?

| Thành phần | File | Trách nhiệm |
|------------|------|-------------|
| **Service Worker** | `background/service_worker.js` | Duy trì WebSocket, reconnect, broadcast gaze tới tab active, badge trạng thái |
| **Content Script** | `content/gaze_overlay.js` | Vẽ chấm gaze, hit-test DOM, click/scroll bằng nháy mắt |
| **Popup** | `popup/popup.html`, `popup.js` | UI điều khiển, wizard onboarding, quản lý profile qua REST API |

Extension **không** mở webcam (`manifest.json` không có quyền `camera`).

### Backend / Web Server đóng vai trò gì?

**`eyetrax-service`** (FastAPI + uvicorn trên `127.0.0.1:8765`):

- **REST:** `/health`, `/profile/*`, `/tracking/*`
- **WebSocket:** `/gaze` — push JSON `{x, y, blink, fps, ts}` ~30 Hz
- **GazeLoop:** vòng lặp webcam → predict → filter → broadcast

Đây là **backend cục bộ (localhost-only)**, không phải cloud server.

### Webcam đóng vai trò gì?

Thiết bị đầu vào duy nhất cho video. **Chỉ Python service** mở camera (`open_camera()`). Extension không truy cập webcam.

### Sơ đồ kiến trúc tổng quan

```text
[Webcam]
    ↓
[Python eyetrax-service]
  ├── GazeEstimator (MediaPipe + ML)
  ├── Signal Filter (kalman_ema)
  └── FastAPI (REST + WebSocket :8765)
    ↕ localhost
[Chrome Extension]
  ├── Service Worker (nhận WS)
  ├── Content Script (overlay + DOM)
  └── Popup (UI điều khiển)
    ↓
[Trang web Chrome — tương tác bằng mắt]
```

---

## 2. Danh sách tác nhân dùng cho Use Case Diagram

### Tác nhân nên đưa vào sơ đồ (theo chuẩn UML)

| Tác nhân | Vai trò | Loại | Use Case liên quan |
|----------|---------|------|-------------------|
| **Người dùng** | Người dùng cuối điều khiển trình duyệt bằng mắt | Primary (bên ngoài) | Thiết lập hệ thống, Bắt đầu/Dừng tracking, Điều khiển trang web, Cấu hình, Quản lý profile |
| **Người dùng thử nghiệm / Nhà phát triển** | Chạy service, debug, demo hội đồng | Secondary (bên ngoài) | Khởi động service, Demo trang test, Xem debug panel |
| **Webcam** | Cung cấp khung hình video cho gaze engine | Secondary (phần cứng) | Kiểm tra webcam, Thu thập frame, Hiệu chuẩn, Tracking |

### Thành phần KHÔNG nên là tác nhân UML (nằm trong System Boundary)

| Thành phần | Lý do |
|------------|-------|
| **Chrome Extension / Service Worker / Content Script** | Phần mềm nội bộ hệ thống, không phải thực thể bên ngoài |
| **EyeTrax Gaze Service (FastAPI)** | Backend nội bộ |
| **Core Gaze Engine (`GazeEstimator`)** | Module lõi — mô tả bằng `<<include>>`, không vẽ actor |
| **Module hiệu chuẩn** | Subsystem nội bộ |
| **Mô hình ước lượng gaze (Ridge/MLP…)** | Component nội bộ |
| **Bộ lọc tín hiệu (Kalman/EMA/KDE)** | Component nội bộ |
| **Dashboard** | **Không tồn tại** trong dự án — UI thay bằng Popup Extension |
| **Trang web bên thứ ba** | Đối tượng bị điều khiển, thường không vẽ actor |

---

## 3. Danh sách chức năng chính của hệ thống

### Nhóm A — Thiết lập & khởi động

| Use Case đề xuất | Mô tả | Tác nhân | Điều kiện trước | Kết quả sau | Chính? |
|------------------|-------|----------|-----------------|-------------|--------|
| **Khởi động EyeTrax Service** | Chạy `eyetrax-service` trên localhost | Nhà phát triển | Python + webcam đã cài | API/WS lắng nghe port 8765 | Có |
| **Kết nối Extension với Service** | SW mở WebSocket + gọi `/health` | Người dùng | Service đang chạy | Trạng thái Connected, badge xanh | Có |
| **Ngắt kết nối / Kết nối lại** | DISCONNECT / RECONNECT | Người dùng | Extension đã cài | WS đóng/mở lại | Phụ |
| **Bắt đầu phiên Start Tracking** | `POST /tracking/start` | Người dùng | Đã kết nối service | Xác định `first_time` / `returning` | Có |
| **Kiểm tra webcam** | `POST /tracking/step/camera` | Người dùng, Webcam | Phiên tracking đã start | `camera_ok = true` | Có |
| **Căn chỉnh tư thế khuôn mặt** | UI OpenCV, nhận diện mặt ổn định ~2s | Người dùng, Webcam | Webcam OK | `posture_ok = true` | Có |
| **Hiệu chuẩn điểm nhìn** | 9p/5p/dense/lissajous, train + lưu `.pkl` | Người dùng, Webcam | Tư thế OK (lần đầu) | Profile lưu trong `models/` | Có |
| **Kiểm tra độ chính xác** | 5 điểm ngẫu nhiên, MAE ≤ 120px | Người dùng, Webcam | Đã calibrate | `accuracy_ok = true/false` | Có (lần đầu) |
| **Hoàn tất và bắt đầu tracking** | `POST /tracking/finish` → bật GazeLoop | Người dùng | Các bước setup đủ | `stream_active = true` | Có |
| **Dừng điều khiển bằng mắt** | `POST /tracking/stop` + STOP_TRACKING | Người dùng | Đang tracking | Stream dừng, overlay ẩn | Có |
| **Hướng dẫn thiết lập (Onboarding Wizard)** | Popup wizard 4–5 bước | Người dùng | Lần đầu hoặc recalibrate | Hoàn tất setup | Có |

### Nhóm B — Xử lý gaze (nội bộ, gom bằng `<<include>>`)

| Use Case đề xuất | Mô tả | Tác nhân | Điều kiện trước | Kết quả sau | Chính? |
|------------------|-------|----------|-----------------|-------------|--------|
| **Nhận diện khuôn mặt và vùng mắt** | MediaPipe Face Landmarker | Webcam | Frame hợp lệ | Landmark 3D | Include |
| **Phát hiện nháy mắt** | EAR động | — | Features trích xuất | `blink: true/false` | Include |
| **Ước lượng tọa độ nhìn** | Regression → (x, y) màn hình | — | Model đã load, không blink | Tọa độ pixel màn hình | Include |
| **Lọc và làm mượt tọa độ** | kalman_ema (mặc định) | — | Raw gaze | Tọa độ đã smooth | Include |
| **Truyền dữ liệu gaze thời gian thực** | WebSocket broadcast | — | Stream active | Extension nhận JSON ~30fps | Include |

### Nhóm C — Tương tác trình duyệt (Extension)

| Use Case đề xuất | Mô tả | Tác nhân | Điều kiện trước | Kết quả sau | Chính? |
|------------------|-------|----------|-----------------|-------------|--------|
| **Điều khiển trình duyệt bằng ánh mắt** | Use case tổng hợp | Người dùng | Tracking active + WS connected | Tương tác trên trang web | **Cốt lõi** |
| **Hiển thị con trỏ gaze giả lập** | Chấm đỏ + FPS trên viewport | Người dùng | Nhận gaze frame | Dot di chuyển theo mắt | Có |
| **Chuyển đổi tọa độ màn hình → viewport** | `screenX/Y` + offset Chrome UI | — | Tọa độ màn hình | Tọa độ tab | Include |
| **Highlight phần tử đang nhìn** | `elementFromPoint` + class `eyetrax-focus` | Người dùng | Gaze ở vùng giữa | Phần tử được highlight | Phụ |
| **Click phần tử web bằng nháy mắt** | Nháy mắt ở vùng giữa → `.click()` | Người dùng | Có phần tử interactive | Click kích hoạt | Có |
| **Cuộn trang bằng nháy mắt** | Mép trên/dưới 10% → scroll | Người dùng | `scrollEnabled` | Trang/container cuộn | Có |
| **Bật/tắt click bằng ánh mắt** | Toggle popup `clickEnabled` | Người dùng | — | Lưu `chrome.storage` | Phụ* |
| **Bật/tắt scroll bằng ánh mắt** | Toggle `scrollEnabled` | Người dùng | — | Content script áp dụng | Có |
| **Hiển thị vùng scroll** | Toggle `scrollShowZones` | Người dùng | Scroll bật | Band trên/dưới hiện/ẩn | Phụ |
| **Hiển thị trạng thái hệ thống** | Header pill + 5 dòng status | Người dùng | Popup mở | Server/Camera/Model/Calib/Tracking | Có |

> **\* Ghi chú mã nguồn:** `clickEnabled`, `showGazeDot`, `dwellTimeMs` có UI trong popup nhưng **content script chưa đọc/áp dụng** — click hiện luôn qua nháy mắt, không dwell.

### Nhóm D — Quản lý profile & cấu hình

| Use Case đề xuất | Mô tả | Tác nhân | Điều kiện trước | Kết quả sau | Chính? |
|------------------|-------|----------|-----------------|-------------|--------|
| **Liệt kê profile** | `GET /profile/list` | Người dùng | Service chạy | Danh sách `.pkl` | Phụ |
| **Tải profile** | `POST /profile/load` | Người dùng | Profile tồn tại | Model loaded | Có |
| **Hiệu chuẩn và lưu profile** | Tab Hiệu chuẩn hoặc `/profile/calibrate` | Người dùng, Webcam | Service chạy | File `models/<name>.pkl` | Có |
| **Lưu cấu hình người dùng** | `chrome.storage.sync` | Người dùng | — | Settings đồng bộ tab | Phụ |
| **Khôi phục cài đặt mặc định** | Reset settings popup | Người dùng | — | Defaults restored | Phụ |
| **Demo tương tác gaze** | `pages/demo.html` | Nhà phát triển | WS + extension | Chọn ô demo | Phụ |

### Chức năng LOẠI TRỪ khỏi sơ đồ đồ án

| Chức năng | Lý do loại |
|-----------|------------|
| `eyetrax-demo` | Demo toàn màn hình desktop |
| `eyetrax-virtualcam` | Webcam ảo OBS |
| `eyetrax-build-model` | Adaptive calibration CLI |
| Điều khiển chuột OS | Không có trong extension |

---

## 4. Luồng nghiệp vụ chính của người dùng

### Luồng tóm tắt

```text
Start Tracking
  → (1) Kiểm tra webcam
  → (2) Nhận diện mặt + hướng dẫn ngồi đúng
  → (3) Hiệu chuẩn 9 điểm        [lần đầu]
  → (4) Test độ chính xác (MAE)   [lần đầu, ngưỡng 120px]
  → (5) Bắt đầu dùng (stream gaze + extension)
```

**Lần sau** (đã có `models/<profile>.pkl`): bỏ bước 3–4, chỉ webcam + tư thế → **Bắt đầu dùng**.

### Sơ đồ tuần tự

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant T as Terminal
    participant S as EyeTrax Service
    participant W as Webcam
    participant E as Chrome Extension
    participant P as Popup
    participant C as Content Script
    participant Web as Trang web

    U->>T: Chạy eyetrax-service
    T->>S: Khởi động FastAPI :8765
    U->>P: Mở popup Extension
    P->>S: GET /health
    E->>S: WebSocket /gaze (auto connect)

    alt Lần đầu (chưa có profile)
        U->>P: Thiết lập EyeTrax (Wizard)
        P->>S: POST /tracking/start
        P->>S: POST /tracking/step/camera
        S->>W: Đọc frame kiểm tra
        P->>S: POST /tracking/step/posture
        S->>W: Nhận diện mặt + UI OpenCV
        P->>S: POST /tracking/step/calibrate
        S->>W: 9 điểm hiệu chuẩn → train → lưu .pkl
        P->>S: POST /tracking/step/accuracy
        S->>W: Test 5 điểm MAE
    else Lần sau (đã có profile)
        P->>S: POST /tracking/start
        P->>S: camera + posture
        Note over S: Bỏ calibrate + accuracy
    end

    U->>P: Bắt đầu điều khiển / Hoàn tất wizard
    P->>S: POST /tracking/finish
    S->>S: GazeLoop.start() — predict + filter
    loop ~30 Hz
        W->>S: Frame
        S->>E: WS {x,y,blink,fps}
        E->>C: EYETRAX_GAZE
        C->>Web: Vẽ dot + hit-test
        alt Nháy mắt ở giữa + có phần tử
            C->>Web: Click phần tử
        else Nháy mắt ở mép trên/dưới
            C->>Web: Scroll trang
        end
    end

    U->>P: Dừng điều khiển
    P->>S: POST /tracking/stop
    P->>E: STOP_TRACKING
    C->>Web: Ẩn overlay
```

### API popup gọi (tham chiếu)

| Bước | Endpoint |
|------|----------|
| Bắt đầu phiên | `POST /tracking/start` |
| Webcam | `POST /tracking/step/camera` |
| Tư thế | `POST /tracking/step/posture` |
| Calibrate 9p | `POST /tracking/step/calibrate` |
| Test accuracy | `POST /tracking/step/accuracy` |
| Stream gaze | `POST /tracking/finish` |
| Dừng | `POST /tracking/stop` |
| Health | `GET /health` |

---

## 5. Mối quan hệ Include / Extend giữa các Use Case

### Bảng quan hệ đề xuất

| Use Case nguồn | Quan hệ | Use Case đích | Lý do |
|----------------|---------|---------------|-------|
| **Điều khiển trình duyệt bằng ánh mắt** | `<<include>>` | **Truyền dữ liệu gaze thời gian thực** | Luôn cần WS stream |
| ↑ | `<<include>>` | **Hiển thị con trỏ gaze giả lập** | Luôn vẽ dot khi tracking |
| ↑ | `<<include>>` | **Chuyển đổi tọa độ màn hình → viewport** | Bắt buộc trước overlay |
| ↑ | `<<extend>>` | **Click phần tử bằng nháy mắt** | Tùy vùng giữa + blink |
| ↑ | `<<extend>>` | **Cuộn trang bằng nháy mắt** | Tùy vùng mép + `scrollEnabled` |
| ↑ | `<<extend>>` | **Highlight phần tử đang nhìn** | Chỉ vùng giữa |
| **Bắt đầu tracking** | `<<include>>` | **Kiểm tra webcam** | Bắt buộc mọi phiên |
| ↑ | `<<include>>` | **Căn chỉnh tư thế** | Bắt buộc mọi phiên |
| ↑ | `<<extend>>` | **Hiệu chuẩn điểm nhìn** | Chỉ `first_time` hoặc recalibrate |
| ↑ | `<<extend>>` | **Kiểm tra độ chính xác** | Chỉ `first_time` |
| **Hiệu chuẩn điểm nhìn** | `<<include>>` | **Nhận diện khuôn mặt và vùng mắt** | Mỗi frame calibrate |
| ↑ | `<<include>>` | **Thu thập dữ liệu mẫu** | Nhìn từng điểm calibration |
| ↑ | `<<include>>` | **Huấn luyện mô hình regression** | Train Ridge sau thu mẫu |
| ↑ | `<<include>>` | **Lưu profile** | `save_profile()` |
| **Ước lượng tọa độ nhìn** | `<<include>>` | **Nhận diện khuôn mặt và vùng mắt** | `extract_features()` |
| ↑ | `<<include>>` | **Phát hiện nháy mắt** | EAR trước predict |
| **Truyền gaze thời gian thực** | `<<include>>` | **Ước lượng tọa độ nhìn** | Mỗi frame |
| ↑ | `<<include>>` | **Lọc và làm mượt tọa độ** | kalman_ema sau predict |

### Trả lời các câu hỏi phân tích

| Câu hỏi | Kết luận |
|---------|----------|
| “Điều khiển trình duyệt” có include “Nhận gaze”, “Hiển thị dot”, “Cuộn”? | **Include:** nhận gaze + hiển thị dot + chuyển tọa độ. **Extend:** cuộn và click (tùy điều kiện). |
| “Click bằng ánh mắt” extend từ “Điều khiển trình duyệt”? | **Đúng** — extend, vì chỉ xảy ra khi nháy mắt ở vùng giữa. |
| “Hiệu chuẩn” include “Thu thập dữ liệu mẫu”? | **Đúng**. |
| “Ước lượng tọa độ” include “Nhận diện khuôn mặt”? | **Đúng**. |

### Use Case độc lập

- Khởi động EyeTrax Service
- Kết nối / Ngắt kết nối Extension
- Quản lý profile (list, load)
- Lưu / Khôi phục cấu hình Extension
- Demo trang test

---

## 6. Gợi ý System Boundary cho Use Case Diagram

### Tên khung hệ thống

**Đề xuất chính:** `Hệ thống EyeTrax điều khiển trình duyệt bằng ánh mắt`

**Tên ngắn (tiếng Anh):** `EyeTrax Browser Gaze Control System`

### Trong khung hệ thống

**Use Case cấp cao:**

1. Thiết lập hệ thống (Onboarding)
2. Bắt đầu / Dừng tracking
3. Điều khiển trình duyệt bằng ánh mắt
4. Quản lý profile hiệu chuẩn
5. Cấu hình tương tác
6. Hiển thị trạng thái hệ thống

**Use Case chi tiết (sơ đồ mở rộng):**

Hiệu chuẩn, Kiểm tra webcam, Căn tư thế, Kiểm tra accuracy, Stream gaze, Hiển thị dot, Click, Scroll, Highlight.

**Thành phần nội bộ (không vẽ actor):**

Chrome Extension (SW + Content + Popup), EyeTrax Gaze Service, Core Gaze Engine, Calibration Module, ML Model, Signal Filter.

### Ngoài khung hệ thống

- **Người dùng** (bên trái)
- **Người dùng thử nghiệm / Nhà phát triển** (có thể gộp với Người dùng)
- **Webcam** (bên phải — thiết bị phần cứng)

---

## 7. Gợi ý sơ đồ Use Case chuẩn StarUML

### Bố cục

| Vị trí | Nội dung |
|--------|----------|
| **Trái** | Actor **Người dùng** — association tới UC điều khiển & thiết lập |
| **Phải** | Actor **Webcam** — association tới UC cần frame video |
| **Giữa (trên)** | UC tổng: *Thiết lập hệ thống*, *Bắt đầu tracking*, *Dừng tracking* |
| **Giữa (core)** | UC cốt lõi: **Điều khiển trình duyệt bằng ánh mắt** |
| **Gần UC core (dưới)** | Include: Stream gaze, Hiển thị dot, Chuyển tọa độ |
| **Gần UC core (bên)** | Extend: Click, Scroll, Highlight |
| **Gần Thiết lập** | Include/Extend: Webcam, Tư thế, Calibrate, Accuracy |
| **Dưới cùng** | UC phụ: Quản lý profile, Cấu hình, Kết nối service |

### Quy tắc nối StarUML

| Loại | Ký hiệu | Hướng |
|------|---------|-------|
| **Association** | Đường liền | Actor ↔ Use Case |
| **`<<include>>`** | Đường đứt + mũi tên | Từ UC nguồn → UC đích (bắt buộc) |
| **`<<extend>>`** | Đường đứt + mũi tên | Từ UC mở rộng → UC cơ sở |

### Không nên đưa vào sơ đồ chính (tránh rối)

- MediaPipe model download, Kalman tune window
- Keep-alive alarm, inject content script động
- REST endpoint từng dòng — gom thành UC cấp cao
- Module nội bộ (Ridge, KalmanEMA) — chỉ trong sơ đồ component nếu cần
- `clickEnabled` / `dwellTime` chưa implement trong content script
- CLI desktop (`eyetrax-demo`, `virtualcam`)

---

## 8. Xuất kết quả cuối cùng dưới dạng bảng

### Bảng 1: Danh sách tác nhân

| STT | Tác nhân | Vai trò | Loại tác nhân | Use Case liên quan |
|-----|----------|---------|---------------|-------------------|
| 1 | Người dùng | Điều khiển trình duyệt bằng mắt, thiết lập, cấu hình | Primary — bên ngoài | Thiết lập hệ thống, Bắt đầu/Dừng tracking, Điều khiển trang web, Quản lý profile, Cấu hình |
| 2 | Người dùng thử nghiệm / Nhà phát triển | Chạy service, demo, debug | Secondary — bên ngoài | Khởi động Service, Demo gaze, Debug panel |
| 3 | Webcam | Cung cấp video frame | Secondary — phần cứng | Kiểm tra webcam, Căn tư thế, Hiệu chuẩn, Ước lượng gaze, Phát hiện nháy mắt |

### Bảng 2: Danh sách Use Case

| STT | Use Case | Mô tả | Tác nhân chính | Tác nhân phụ | Mức độ quan trọng |
|-----|----------|-------|----------------|--------------|-------------------|
| 1 | Khởi động EyeTrax Service | Chạy FastAPI gaze service localhost | Nhà phát triển | — | Cao |
| 2 | Kết nối Extension với Service | WebSocket + health check | Người dùng | — | Cao |
| 3 | Thiết lập hệ thống (Onboarding) | Wizard camera→tư thế→calibrate→accuracy | Người dùng | Webcam | **Rất cao** |
| 4 | Kiểm tra webcam | Xác minh camera đọc được frame | Người dùng | Webcam | Cao |
| 5 | Căn chỉnh tư thế khuôn mặt | UI OpenCV, mặt ổn định | Người dùng | Webcam | Cao |
| 6 | Hiệu chuẩn điểm nhìn | 9p/5p/dense/lissajous, lưu profile | Người dùng | Webcam | **Rất cao** |
| 7 | Kiểm tra độ chính xác | MAE 5 điểm, ngưỡng 120px | Người dùng | Webcam | Cao (lần đầu) |
| 8 | Bắt đầu tracking | `/tracking/finish`, bật GazeLoop | Người dùng | — | **Rất cao** |
| 9 | Dừng điều khiển bằng mắt | Dừng stream + ẩn overlay | Người dùng | — | Cao |
| 10 | **Điều khiển trình duyệt bằng ánh mắt** | Use case tổng hợp tương tác web | Người dùng | — | **Cốt lõi** |
| 11 | Truyền dữ liệu gaze thời gian thực | WebSocket ~30fps | — (include) | Webcam | Cao |
| 12 | Hiển thị con trỏ gaze giả lập | Chấm đỏ trên trang | Người dùng | — | Cao |
| 13 | Highlight phần tử đang nhìn | elementFromPoint | Người dùng | — | Trung bình |
| 14 | Click phần tử bằng nháy mắt | Blink ở vùng giữa | Người dùng | — | Cao |
| 15 | Cuộn trang bằng nháy mắt | Blink ở mép 10% | Người dùng | — | Cao |
| 16 | Quản lý profile | List / Load / Calibrate / Save | Người dùng | Webcam | Cao |
| 17 | Hiển thị trạng thái hệ thống | Popup status 5 mục | Người dùng | — | Trung bình |
| 18 | Cấu hình tương tác | Scroll/click toggles, sliders | Người dùng | — | Trung bình |
| 19 | Ngắt kết nối / Kết nối lại | DISCONNECT / RECONNECT | Người dùng | — | Thấp |
| 20 | Demo tương tác gaze | Trang demo.html | Nhà phát triển | — | Thấp (demo) |
| 21 | Nhận diện khuôn mặt và vùng mắt | MediaPipe (include) | — | Webcam | Nội bộ |
| 22 | Ước lượng tọa độ nhìn | ML predict (include) | — | Webcam | Nội bộ |
| 23 | Lọc và làm mượt tọa độ | kalman_ema (include) | — | — | Nội bộ |
| 24 | Phát hiện nháy mắt | EAR (include) | — | Webcam | Nội bộ |

### Bảng 3: Quan hệ giữa các Use Case

| STT | Use Case nguồn | Quan hệ | Use Case đích | Lý do |
|-----|----------------|---------|---------------|-------|
| 1 | Thiết lập hệ thống | `<<include>>` | Kiểm tra webcam | Luôn là bước đầu wizard |
| 2 | Thiết lập hệ thống | `<<include>>` | Căn chỉnh tư thế | Bắt buộc sau webcam |
| 3 | Thiết lập hệ thống | `<<extend>>` | Hiệu chuẩn điểm nhìn | Chỉ lần đầu / recalibrate |
| 4 | Thiết lập hệ thống | `<<extend>>` | Kiểm tra độ chính xác | Chỉ lần đầu |
| 5 | Bắt đầu tracking | `<<include>>` | Thiết lập hệ thống | Phải đủ điều kiện setup |
| 6 | Bắt đầu tracking | `<<include>>` | Truyền dữ liệu gaze thời gian thực | Bật GazeLoop + WS |
| 7 | Điều khiển trình duyệt bằng ánh mắt | `<<include>>` | Truyền dữ liệu gaze thời gian thực | Không có gaze thì không điều khiển |
| 8 | Điều khiển trình duyệt bằng ánh mắt | `<<include>>` | Hiển thị con trỏ gaze giả lập | Luôn hiển thị khi tracking |
| 9 | Điều khiển trình duyệt bằng ánh mắt | `<<include>>` | Chuyển đổi tọa độ màn hình→viewport | Bắt buộc trước overlay |
| 10 | Điều khiển trình duyệt bằng ánh mắt | `<<extend>>` | Click phần tử bằng nháy mắt | Tùy blink + vùng giữa |
| 11 | Điều khiển trình duyệt bằng ánh mắt | `<<extend>>` | Cuộn trang bằng nháy mắt | Tùy blink + vùng mép |
| 12 | Điều khiển trình duyệt bằng ánh mắt | `<<extend>>` | Highlight phần tử đang nhìn | Khi gaze ở vùng giữa |
| 13 | Hiệu chuẩn điểm nhìn | `<<include>>` | Nhận diện khuôn mặt và vùng mắt | Mỗi frame calibration |
| 14 | Hiệu chuẩn điểm nhìn | `<<include>>` | Thu thập dữ liệu mẫu | Nhìn từng điểm |
| 15 | Hiệu chuẩn điểm nhìn | `<<include>>` | Lưu profile | Sau train model |
| 16 | Truyền dữ liệu gaze thời gian thực | `<<include>>` | Ước lượng tọa độ nhìn | Mỗi frame runtime |
| 17 | Truyền dữ liệu gaze thời gian thực | `<<include>>` | Lọc và làm mượt tọa độ | Sau predict |
| 18 | Ước lượng tọa độ nhìn | `<<include>>` | Nhận diện khuôn mặt và vùng mắt | extract_features |
| 19 | Ước lượng tọa độ nhìn | `<<include>>` | Phát hiện nháy mắt | Bỏ qua predict khi blink |
| 20 | Quản lý profile | `<<extend>>` | Hiệu chuẩn điểm nhìn | Khi tạo/cập nhật profile |

---

## 9. Kiểm tra lại lần cuối

| Tiêu chí | Kết quả |
|----------|---------|
| Không còn chức năng Desktop Windows (`eyetrax-demo`) | ✅ Loại trừ |
| Không còn Desktop Controller | ✅ Không có trong phạm vi extension |
| Không còn điều khiển chuột toàn hệ điều hành | ✅ Extension chỉ tương tác DOM trong tab Chrome |
| Chỉ còn Chrome Extension + Web Server local + Webcam + Core Gaze Engine + điều khiển trình duyệt | ✅ Đúng phạm vi |

---

## Tài liệu liên quan trong repo

- [PHUONG_AN_CHROME_EXTENSION.md](../PHUONG_AN_CHROME_EXTENSION.md) — Kiến trúc chốt
- [LUONG_START_TRACKING.md](./LUONG_START_TRACKING.md) — Luồng Start Tracking v0.4
- [HUONG_DAN_CHAY.md](../HUONG_DAN_CHAY.md) — Hướng dẫn chạy
- [TONG_QUAN_DU_AN.md](../TONG_QUAN_DU_AN.md) — Tổng quan dự án

---

*Tài liệu tổng hợp từ phân tích mã nguồn — phục vụ vẽ Use Case Diagram đồ án EyeTrax.*
