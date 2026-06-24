# Phương án Chrome Extension + EyeTrax (Python)

> **Tài liệu chốt kiến trúc** cho đồ án: mở rộng EyeTrax lên trình duyệt.  
> Phương án được chọn: **Python Gaze Service (giữ code hiện tại) + Chrome Extension (JavaScript mới)**.  
> Cập nhật: 2025 — bản trong repo `EyeTrax`.

---

## 1. Quyết định kiến trúc (chốt)

| Hạng mục | Quyết định |
|----------|------------|
| **Lõi eye tracking** | Giữ **Python** — `GazeEstimator`, calibration, `kalman_ema` (đã tune `--ema-alpha 0.5`) |
| **Trình duyệt** | **Chrome Extension MV3** (TypeScript/JavaScript) — overlay gaze, tương tác DOM |
| **Giao tiếp** | **WebSocket** + REST nhẹ trên `http://127.0.0.1:8765` (chỉ localhost) |
| **Webcam** | Chỉ **Python** mở camera — extension **không** dùng `getUserMedia` (tránh xung đột) |
| **Calibration** | Giai đoạn 1: OpenCV như hiện tại; lưu `.pkl` — lần sau **không** calibrate lại |
| **Profile người dùng** | Thư mục `models/<tên>.pkl` + `config.json` (default profile) — không cần nhận diện khuôn mặt AI |
| **Không làm (giai đoạn 1)** | Port toàn bộ ML sang JavaScript / MediaPipe WASM |

**Lý do chốt:** Tái sử dụng code đã chạy ổn, rủi ro thấp, đủ demo bảo vệ; extension chỉ làm phần bắt buộc phải chạy trong Chrome.

---

## 2. Tổng quan thành phần

```mermaid
flowchart TB
    subgraph Local["Máy người dùng (local-only)"]
        subgraph PY["Python — eyetrax-service"]
            CAM[Webcam]
            GE[GazeEstimator + .pkl]
            SM[kalman_ema]
            API[FastAPI :8765]
            CAM --> GE --> SM --> API
        end

        subgraph CH["Chrome Extension"]
            BG[Service Worker]
            CS[Content Script]
            POP[Popup / Side Panel]
            BG --> CS
            POP --> BG
        end

        API <-->|WS /gaze + REST| BG
        CS --> WEB[Trang web bất kỳ]
    end
```

| Thành phần | Công nghệ | Trách nhiệm |
|------------|-----------|-------------|
| `eyetrax-service` | Python 3.10/11, FastAPI, uvicorn | Camera, predict, smooth, broadcast gaze |
| `chrome-extension/` | JS/TS, Manifest V3 | Nhận gaze, vẽ overlay, UI kết nối |
| `models/` | File `.pkl` (gitignore) | Profile calibration đã lưu |
| EyeTrax core | Package hiện có `src/eyetrax/` | Không đổi logic ML — chỉ gọi từ service |

---

## 3. Luồng chạy chi tiết

### 3.1. Lần đầu sử dụng (có calibration)

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant T as Terminal
    participant S as eyetrax-service
    participant CV as OpenCV Calibration
    participant E as Chrome Extension
    participant Tab as Tab trình duyệt

    U->>T: pip install -e . (đã cài)
    U->>T: eyetrax-service --calibrate 9p
    S->>CV: run_9_point_calibration
    U->>CV: Nhìn 9 điểm
    CV->>S: Train + save models/user.pkl
    U->>E: Bật extension → Connect
    E->>S: WS connect + GET /health
    S-->>E: connected
    U->>Tab: Mở trang demo
    loop ~30 Hz
        S-->>E: {x, y, blink, fps}
        E->>Tab: Vẽ overlay gaze
    end
```

### 3.2. Các lần sau (đã có profile — không calibrate)

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as eyetrax-service
    participant E as Chrome Extension

    U->>S: eyetrax-service --profile user
    Note over S: Auto-load models/user.pkl
    U->>E: Connect
    loop Realtime
        S-->>E: gaze stream
    end
```

### 3.3. Mỗi frame (runtime)

```mermaid
flowchart LR
    F[Frame webcam] --> EX[extract_features]
    EX --> BL{Blink?}
    BL -->|Yes| HID[WS: blink=true]
    BL -->|No| PR[predict x,y]
    PR --> KF[kalman_ema]
    KF --> WS[WebSocket broadcast]
    WS --> BG[Extension background]
    BG --> CS[Content script]
    CS --> OV[Overlay + optional DOM hit-test]
```

**Payload WebSocket (JSON):**

```json
{
  "type": "gaze",
  "x": 1240,
  "y": 680,
  "blink": false,
  "fps": 28,
  "ts": 1718000000.12
}
```

### 3.4. Quy đổi tọa độ (extension)

Python trả tọa độ **màn hình** (`screeninfo`). Content script cần đổi sang **viewport tab**:

```text
x_viewport = x_screen - window.screenX
y_viewport = y_screen - window.screenY - offset_chrome_ui
```

*`offset_chrome_ui` có thể hiệu chỉnh một lần trong trang `calibrate.html` của extension.*

---

## 4. Cấu trúc thư mục dự án (sau khi triển khai)

```text
EyeTrax/
├── src/eyetrax/                    # Giữ nguyên — core library
├── src/eyetrax_service/            # MỚI — Python service
│   ├── __init__.py
│   ├── main.py                     # FastAPI entry
│   ├── gaze_loop.py                # Tách logic từ demo.py
│   ├── config.py                   # Port, profile, filter mặc định
│   └── routes/
│       ├── health.py
│       ├── profile.py
│       └── websocket.py
├── chrome-extension/               # MỚI — Extension MV3
│   ├── manifest.json
│   ├── background/service_worker.js
│   ├── content/gaze_overlay.js
│   ├── content/gaze_overlay.css
│   ├── popup/popup.html
│   ├── popup/popup.js
│   └── pages/demo.html             # Trang test cho hội đồng
├── models/                         # Profile .pkl (gitignore)
│   └── .gitkeep
├── config/
│   └── eyetrax.json                # default_profile, ema_alpha, port
├── PHUONG_AN_CHROME_EXTENSION.md   # File này
├── TONG_QUAN_DU_AN.md
└── HUONG_DAN_CHAY.md
```

**Entry point CLI mới (dự kiến):**

```text
eyetrax-service = eyetrax_service.main:run
```

---

## 5. API service (localhost)

| Method | Path | Mô tả |
|--------|------|--------|
| `GET` | `/health` | `{ "ok": true, "profile": "user", "model_loaded": true }` |
| `WS` | `/gaze` | Stream message `gaze` (xem mục 3.3) |
| `POST` | `/calibrate` | Body: `{ "method": "9p" }` — chạy calibration, lưu profile đang chọn |
| `POST` | `/profile/load` | Body: `{ "name": "user" }` — load `models/user.pkl` |
| `GET` | `/profile/list` | Danh sách file trong `models/` |
| `POST` | `/stream/start` | Bắt đầu vòng gaze (nếu tách start/stop) |
| `POST` | `/stream/stop` | Dừng camera |

*Giai đoạn 1 có thể gộp: service start là auto stream gaze.*

**Bảo mật:** `uvicorn` bind `127.0.0.1` only — không expose LAN.

---

## 6. Chrome Extension (MV3)

### 6.1. Quyền (`manifest.json`)

```json
{
  "host_permissions": ["http://127.0.0.1:8765/*"],
  "permissions": ["storage", "activeTab"]
}
```

- **Không** `camera` — Python giữ webcam.

### 6.2. Luồng extension

```mermaid
flowchart TB
    POP[Popup: Connect / Profile / Status]
    BG[Service Worker: WebSocket]
    CS[Content Script: overlay]
    POP -->|user click| BG
    BG -->|onMessage gaze| CS
```

### 6.3. Chức năng theo phase

| Phase | Extension làm |
|-------|----------------|
| 1 | Chấm đỏ gaze, trạng thái Connected/Disconnected |
| 2 | Dropdown profile (gọi REST Python) |
| 3 | `elementFromPoint` + highlight link/button |
| 4 | Trang `demo.html` — nút to để demo “nhìn = chọn” |

---

## 7. Profile người dùng (không calibrate mỗi lần)

| Khái niệm | Cách làm |
|----------|----------|
| **Lưu gì** | File `models/<ten>.pkl` (Ridge + scaler đã train) |
| **Không lưu** | Ảnh mặt, embedding, tài khoản cloud |
| **Config** | `config/eyetrax.json` → `"default_profile": "main"` |
| **Lần đầu** | `eyetrax-service --calibrate 9p --profile main` |
| **Lần sau** | `eyetrax-service --profile main` (auto load, không 9 điểm) |
| **Calibrate lại** | Khi đổi màn hình / ghế — nút trong popup hoặc CLI |

**Tham số filter mặc định (đã chốt demo):**

```text
--filter kalman_ema --ema-alpha 0.5
```

Ghi trong `config/eyetrax.json` để service luôn dùng cấu hình này.

---

## 8. Plan triển khai (tốt nhất — theo tuần)

### Phase 0 — Chuẩn bị (0.5 ngày)

- [ ] Tạo nhánh git `feature/chrome-extension` (nếu dùng git)
- [ ] Tạo `models/.gitkeep`, `config/eyetrax.json` mẫu
- [ ] Ghi nhận lệnh demo ổn định:  
  `eyetrax-demo --model-file models/main.pkl --filter kalman_ema --ema-alpha 0.5`
- [ ] Một lần calibrate → lưu `models/main.pkl` ( `eyetrax-build-model` hoặc script save sau demo)

**Deliverable:** Có file `main.pkl` để test load.

---

### Phase 1 — Python Gaze Service (3–4 ngày) — **ưu tiên cao**

| # | Task | Chi tiết |
|---|------|----------|
| 1.1 | Tách `gaze_loop.py` | Copy vòng lặp từ `demo.py`: camera → extract → predict → `kalman_ema` |
| 1.2 | Package `eyetrax_service` | Thêm vào `pyproject.toml` script `eyetrax-service` |
| 1.3 | FastAPI + WebSocket `/gaze` | Broadcast JSON mỗi frame |
| 1.4 | `GET /health` | Extension kiểm tra service |
| 1.5 | CLI args | `--profile`, `--model-file`, `--port 8765`, filter từ config |
| 1.6 | Load profile | Nếu `models/<profile>.pkl` tồn tại → `load_model`, skip calibrate |

**Deliverable:** Chạy `eyetrax-service --profile main` → test bằng script WS hoặc Postman thấy stream `x,y`.

**Phụ thuộc:** `fastapi`, `uvicorn[standard]` — thêm vào `pyproject.toml` optional dependency group `service`.

---

### Phase 2 — Chrome Extension skeleton (2–3 ngày)

| # | Task | Chi tiết |
|---|------|----------|
| 2.1 | `manifest.json` MV3 | host_permissions localhost |
| 2.2 | Service worker | WebSocket client, reconnect, ping `/health` |
| 2.3 | Content script | Div overlay `position:fixed`, `pointer-events:none`, z-index max |
| 2.4 | Chuyển đổi tọa độ | Hàm `screenToViewport(x, y)` |
| 2.5 | Popup | Connected / Disconnected, URL service |

**Deliverable:** Load extension unpacked → thấy chấm đỏ theo mắt trên mọi tab.

---

### Phase 3 — Profile + Calibration API (2 ngày)

| # | Task | Chi tiết |
|---|------|----------|
| 3.1 | `POST /calibrate` | Gọi `run_9_point_calibration`, save `models/<profile>.pkl` |
| 3.2 | `GET /profile/list` | List `.pkl` |
| 3.3 | `POST /profile/load` | Hot-reload model không restart service (optional) |
| 3.4 | Popup dropdown | Chọn profile, gọi API |

**Deliverable:** Đổi user A / user B không cần sửa CLI.

---

### Phase 4 — Tương tác web & demo đồ án (2–3 ngày)

| # | Task | Chi tiết |
|---|------|----------|
| 4.1 | DOM hit-test | Debounce 100ms, `elementFromPoint`, class highlight |
| 4.2 | `chrome-extension/pages/demo.html` | Lưới nút to — demo bảo vệ |
| 4.3 | Ẩn gaze khi `blink: true` | Giống demo Python |
| 4.4 | Tài liệu | Cập nhật `HUONG_DAN_CHAY.md` — thứ tự: service → extension |

**Deliverable:** Video demo 3–5 phút: calibrate một lần → mở Gmail/demo page → highlight nút.

---

### Phase 5 — Đánh bóng & luận văn (1–2 ngày)

| # | Task | Chi tiết |
|---|------|----------|
| 5.1 | Script `scripts/run_demo.ps1` | Một lệnh bật service + nhắc load extension |
| 5.2 | Xử lý lỗi | Service chưa chạy → popup hiện hướng dẫn |
| 5.3 | Slide / báo cáo | Sơ đồ mục 2–3, ưu/nhược Python+JS, phạm vi local-only |
| 5.4 | *(Tùy chọn)* | `nativeMessaging` hoặc installer — chỉ nếu còn thời gian |

---

## 9. Timeline gợi ý (tổng ~2–3 tuần part-time)

```mermaid
gantt
    title Plan EyeTrax Extension
    dateFormat  YYYY-MM-DD
    section Core
    Phase 0 Chuẩn bị           :p0, 2025-06-01, 1d
    Phase 1 Python Service     :p1, after p0, 4d
    section Browser
    Phase 2 Extension skeleton :p2, after p1, 3d
    Phase 3 Profile API        :p3, after p2, 2d
    section Demo
    Phase 4 Web interaction    :p4, after p3, 3d
    Phase 5 Polish + docs      :p5, after p4, 2d
```

*Chỉnh ngày theo lịch bảo vệ của bạn.*

---

## 10. Rủi ro & cách giảm

| Rủi ro | Giảm |
|--------|------|
| Tọa độ lệch trên tab | Trang hiệu chỉnh offset; fullscreen một màn hình khi demo |
| Quên bật Python service | Popup đỏ “Start eyetrax-service”; script `.ps1` |
| Model cũ sai sau đổi màn hình | Nút “Calibrate lại” + README giải thích |
| WebSocket đứt | Auto-reconnect 3s trong background |
| Hội đồng máy khác | USB chứa `models/main.pkl` + hướng dẫn 1 trang A4 |

---

## 11. Tiêu chí hoàn thành (Definition of Done)

- [ ] `eyetrax-service` chạy với profile đã lưu — **không** 9 điểm mỗi lần mở máy
- [ ] Extension hiển thị gaze overlay mượt (`kalman_ema` 0.5)
- [ ] Popup: Connect + trạng thái service + chọn profile
- [ ] Trang demo: highlight ít nhất 1 loại phần tử (button/link)
- [ ] Tài liệu: `HUONG_DAN_CHAY.md` có mục “Chạy với Chrome Extension”
- [ ] Bảo vệ: giải thích được sơ đồ mục 2–3 trong 2 phút

---

## 12. Lệnh vận hành (mục tiêu cuối)

```powershell
# Terminal 1 — một lần calibrate (hoặc khi đổi setup)
eyetrax-service --calibrate 9p --profile main --save

# Terminal 1 — hàng ngày
eyetrax-service --profile main

# Chrome → Extensions → Load unpacked → chrome-extension/
# Popup → Connect → mở tab demo
```

---

## 13. Liên kết tài liệu khác

| File | Nội dung |
|------|----------|
| [TONG_QUAN_DU_AN.md](./TONG_QUAN_DU_AN.md) | Mô tả dự án EyeTrax gốc |
| [HUONG_DAN_CHAY.md](./HUONG_DAN_CHAY.md) | Cài đặt venv, `eyetrax-demo` |
| [README.md](./README.md) | Upstream library |

---

## 14. Tóm tắt một đoạn (đưa vào báo cáo)

> Hệ thống mở rộng EyeTrax bằng kiến trúc **client–server cục bộ**: module Python đảm nhiệm thu hình webcam, trích đặc trưng MediaPipe, dự đoán gaze và lọc Kalman-EMA; module Chrome Extension đảm nhiệm hiển thị và tương tác trên trang web. Hai module giao tiếp qua WebSocket tại `127.0.0.1`. Mô hình hiệu chuẩn được lưu theo **profile** (file `.pkl`) để người dùng không phải hiệu chuẩn lại mỗi phiên khi môi trường không đổi. Phạm vi triển khai **local-only**, đảm bảo dữ liệu hình ảnh không rời khỏi máy người dùng.

---

*Bước tiếp theo trong code: bắt đầu **Phase 1** — tạo package `eyetrax_service` và WebSocket `/gaze`.*
