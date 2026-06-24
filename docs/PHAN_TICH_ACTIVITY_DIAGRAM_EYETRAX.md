# Phân tích Activity Diagram — EyeTrax

**Mục đích:** Chuẩn bị dữ liệu đầu vào để vẽ biểu đồ hoạt động UML (StarUML / PlantUML) cho báo cáo đồ án.  
**Phạm vi:** Chrome Extension + Python Gaze Service + Core `eyetrax` + Webcam.  
**Loại trừ:** Desktop Controller (không tồn tại trong source).  
**Ngày phân tích:** 05/06/2026

---

## 1. Tổng quan các luồng hoạt động chính

| # | Tên luồng | Mục đích | Actor / thành phần | Vẽ Activity Diagram riêng? |
|---|-----------|----------|-------------------|---------------------------|
| 1 | **Khởi động hệ thống** | Chạy Python service, Extension kết nối localhost | User, Terminal/script, FastAPI, ServiceWorker | **Không** — quá đơn giản, gộp vào luồng tổng quát |
| 2 | **Start Tracking** | Bắt đầu phiên theo dõi từ Popup | User, PopupExtension, GazeLoop | **Có** — nên gộp với Onboarding (biểu đồ 1) |
| 3 | **Onboarding người dùng** | Thiết lập camera, tư thế, calibrate, accuracy | User, PopupExtension, GazeLoop, onboarding.py | **Có** — luồng nghiệp vụ chính của đồ án |
| 4 | **Kiểm tra camera** | Xác nhận webcam đọc được frame | GazeLoop, `check_camera()` | **Không** — là bước con trong Onboarding |
| 5 | **Hiệu chuẩn 9 điểm** | Thu mẫu gaze, train model, lưu profile | User, GazeLoop, Calibration9P, GazeEstimator | **Có** — biểu đồ 2, chi tiết kỹ thuật |
| 6 | **Xử lý gaze realtime** | Webcam → predict → WS → overlay | GazeLoop, GazeEstimator, ServiceWorker, GazeOverlay | **Không riêng** — mô tả trong biểu đồ tổng quát hoặc ghi chú |
| 7 | **Click/scroll trên trang web** | Tương tác DOM bằng gaze + blink | GazeOverlay | **Có** — biểu đồ 3 |
| 8 | **Lưu / tải profile** | Persist model `.pkl` | GazeLoop, Settings, filesystem | **Không** — nằm trong luồng calibrate và start |
| 9 | **Dừng tracking** | Tắt stream, ẩn overlay | User, PopupExtension, GazeLoop, ServiceWorker | **Không riêng** — gộp vào biểu đồ 1 (nhánh cuối) |

**Kết luận:** Đề xuất **3 Activity Diagram** cho báo cáo (mục 8).

---

## 2. Phân tích chi tiết luồng Start Tracking

Luồng bắt đầu khi người dùng nhấn **「▶ Bắt đầu điều khiển」** trên tab Control của Popup Extension (điều kiện: server đã kết nối và đã có profile — `calibrationReady === true`).

**Bước 1:** Người dùng nhấn nút **「Bắt đầu điều khiển」** (`handleStartTracking()` trong `popup.js`).

**Bước 2:** Popup đặt `state.isLoading = true`, hiển thị trạng thái đang khởi động.

**Bước 3:** Popup gọi `POST /tracking/start` với body `{ profile_name }` (mặc định `"main"`).

**Bước 4:** Backend `GazeLoop.begin_tracking_session()`:
- Kiểm tra file `models/<profile>.pkl` có tồn tại không.
- **Nếu có profile:** `load_profile()`, `mode = "returning"`, `calibrated_ok = true`, phase → `SETUP_CAMERA`.
- **Nếu chưa có profile:** `mode = "first_time"`, tạo `GazeEstimator` mới, `model_loaded = false`, phase → `SETUP_CAMERA`.
- Reset `SetupProgress` (camera, posture, calibrated, accuracy = false — trừ `calibrated_ok` nếu returning).

**Bước 5:** Popup gọi `GET /health` để cập nhật UI (`phase`, `mode`, `setup`, `ready_for_tracking`, `stream_active`).

**Bước 6 — Rẽ nhánh:**

| Điều kiện | Hành động tiếp theo |
|-----------|---------------------|
| `ready_for_tracking === true` **và** `stream_active === false` | Nhảy tới Bước 10 (bật stream ngay) |
| Ngược lại | Mở wizard onboarding (`startOnboarding(false)`) → xem mục 3 |

> **Lưu ý:** Sau `POST /tracking/start`, `ready_for_tracking` thường là `false` vì `camera_ok` và `posture_ok` bị reset. Nhánh "bật stream ngay" chỉ xảy ra khi các bước setup đã hoàn thành trong cùng phiên (ví dụ chạy lại finish mà chưa stop).

**Bước 7:** (Nhánh onboarding) Popup hiển thị overlay wizard, xác định danh sách bước:
- `first_time` hoặc chưa có model → 4 bước: camera, posture, calibrate, accuracy.
- `returning` → 2 bước: camera, posture (bỏ calibrate, accuracy).

**Bước 8:** Người dùng thực hiện lần lượt từng bước onboarding (mục 3).

**Bước 9:** Sau bước cuối, Popup gọi `POST /tracking/finish`.

**Bước 10:** Backend `GazeLoop.finish_tracking()`:
- Kiểm tra `ready_for_tracking(first_time)`.
- Nếu chưa đủ bước → trả lỗi 400.
- `prepare_smoother()` (Kalman + EMA mặc định).
- `session.phase = TRACKING`.
- `start(event_loop)` → khởi động background thread `_run()`.

**Bước 11:** Popup gửi `chrome.runtime.sendMessage({ type: 'RECONNECT' })`.

**Bước 12:** **ServiceWorker** nhận `RECONNECT` → `disconnect()` → `connect()` → mở WebSocket `ws://127.0.0.1:8765/gaze`.

**Bước 13:** WebSocket handler kiểm tra `gaze_loop.is_running()`; nếu đúng → `subscribe()` queue, bắt đầu push JSON gaze.

**Bước 14:** ServiceWorker `handleGaze()` → `sendToTab()` → **GazeOverlay** `showGaze()` trên tab đang active.

**Bước 15:** Popup cập nhật health, đóng wizard, hiển thị toast **「EyeTrax đang hoạt động」**, header pill = **「Đang theo dõi」**.

### Kiểm tra trong luồng Start Tracking

| Kiểm tra | Khi nào | Cách thực hiện |
|----------|---------|----------------|
| Service/backend chạy | Mở popup / trước Start | `GET /health` (timeout 3s); nếu lỗi → UI **「Chưa kết nối」** |
| Webcam | Bước onboarding camera | `POST /tracking/step/camera` → `check_camera()` |
| Profile cũ | `POST /tracking/start` | Kiểm tra `models/<name>.pkl` tồn tại |
| Người dùng mới | Không có `.pkl` | `mode = first_time`, đủ 4 bước onboarding |
| Người dùng quay lại | Có `.pkl` | `mode = returning`, chỉ camera + posture |
| WebSocket | Sau `finish` + RECONNECT | ServiceWorker connect WS |
| Gaze tới content script | WS onmessage | `EYETRAX_GAZE` message |

---

## 3. Phân tích luồng onboarding người dùng

Onboarding được kích hoạt bởi:
- Nút **「Thiết lập EyeTrax」** (chưa có profile), hoặc
- Nhánh `startOnboarding(false)` sau `handleStartTracking()`, hoặc
- Nút **「Hiệu chuẩn lại」** (`forceCalibrate = true`, bắt đầu từ bước calibrate).

### Các bước onboarding (first_time)

| STT | Bước | API | Backend xử lý |
|-----|------|-----|---------------|
| 1 | Kiểm tra camera | `POST /tracking/step/camera` | `onboarding.check_camera()` — đọc 8 frame, không mở UI |
| 2 | Căn chỉnh khuôn mặt | `POST /tracking/step/posture` | `run_posture_guide()` — cửa sổ OpenCV fullscreen, oval giữa, countdown 2s khi phát hiện mặt |
| 3 | Hiệu chuẩn 9 điểm | `POST /tracking/step/calibrate` | `run_calibration("9p")` + `save_profile()` |
| 4 | Kiểm tra độ chính xác | `POST /tracking/step/accuracy` | `run_accuracy_test()` — 5 điểm ngẫu nhiên, MAE ≤ 120px |
| 5 | Hoàn tất | `POST /tracking/finish` | Bật gaze stream + RECONNECT WS |

### Các bước onboarding (returning — đã có profile)

Chỉ **camera** và **posture**, sau đó **finish** (bỏ calibrate, accuracy).

### Điểm rẽ nhánh điều kiện

```
                    [Bắt đầu onboarding]
                            |
              +-------------+-------------+
              |                           |
    [GET /health thất bại]      [Service phản hồi OK]
              |                           |
    [Hiển thị "Chưa kết nối"]            |
    [Kết thúc / thử RECONNECT]          v
                              [POST /tracking/start]
                                        |
                        +---------------+---------------+
                        |                               |
              [Có models/<profile>.pkl]     [Không có profile]
                        |                               |
              [mode = returning]              [mode = first_time]
              [2 bước: cam, posture]          [4 bước: cam, posture,
                                                calibrate, accuracy]
                        |                               |
                        +---------------+---------------+
                                        |
                              [Bước: Kiểm tra camera]
                                        |
                        +---------------+---------------+
                        |                               |
              [ok = true]                    [ok = false]
              [camera_ok = true]             [Hiển thị lỗi webcam]
                        |                    [Cho phép thử lại]
                        v
                              [Bước: Căn chỉnh tư thế]
                                        |
              +-------------------------+-------------------------+
              |                         |                         |
    [Phát hiện mặt 2s]        [Không phát hiện mặt]      [User nhấn ESC]
              |                         |                         |
    [posture_ok = true]        [Đợi / hướng dẫn lại]      [ok = false, hủy]
              |
    +---------+---------+
    |                   |
[first_time]      [returning]
    |                   |
    v                   v
[Calibrate 9p]    [Bỏ qua calibrate]
    |                   |
    +---------+---------+
              |
    (first_time only)
              v
      [Test accuracy MAE]
              |
    +---------+---------+
    |                   |
[MAE ≤ 120px]      [MAE > 120px]
[accuracy_ok]      [ok = false, thử lại]
              |
              v
      [POST /tracking/finish]
              |
    +---------+---------+
    |                   |
[ready_for_tracking] [Thiếu bước → lỗi 400]
              |
              v
      [Bật stream + WS + Overlay]
```

### Ghi chú từ source code

- Bước **posture** và **accuracy** có `skippable: true` trên UI (có thể bỏ qua trong wizard), nhưng `finish_tracking` vẫn kiểm tra `ready_for_tracking` — lần đầu **bắt buộc** `calibrated_ok` và `accuracy_ok`.
- API `POST /tracking/step/accuracy/skip` chỉ cho `returning`, không cho `first_time`.
- Mỗi bước blocking chạy trong `run_in_executor` — nếu bước khác đang chạy → HTTP 409.

---

## 4. Phân tích luồng hiệu chuẩn 9 điểm

**Kích hoạt:** `POST /tracking/step/calibrate` với `{ profile_name, method: "9p" }` hoặc `GazeLoop.run_calibration("9p")`.

### Các bước chi tiết

**Bước 1:** Kiểm tra `posture_ok` (API trả 400 nếu chưa qua bước tư thế). Đặt `phase = CALIBRATING`.

**Bước 2:** `GazeLoop.run_calibration("9p")` gọi `run_9_point_calibration(estimator, camera_index)`.

**Bước 3:** Mở webcam (`open_camera`), lấy kích thước màn hình (`get_screen_size`).

**Bước 4:** `wait_for_face_and_countdown(cap, estimator, sw, sh, dur=2)`:
- Hiển thị cửa sổ OpenCV fullscreen **「Calibration」**.
- Vòng lặp: đọc frame → `extract_features` → kiểm tra có mặt và không blink.
- Nếu **không có mặt:** hiển thị **「Face not detected」**, reset countdown.
- Nếu **có mặt liên tục 2 giây:** vòng ellipse xanh đầy → trả `True`.
- Nếu **ESC:** trả `False` → kết thúc calibrate (không train).

**Bước 5:** Tính 9 tọa độ lưới 3×3 (`compute_grid_points`) theo thứ tự: giữa → 4 góc → 4 cạnh.

**Bước 6 — Vòng lặp 9 điểm** (`for x, y in pts` trong `_pulse_and_capture`):

Với **mỗi điểm**:

1. **Giai đoạn pulse (1.0s):** hiển thị chấm xanh nhấp nháy tại `(x, y)` — người dùng nhìn vào điểm.
2. **Giai đoạn capture (1.0s):** giữ chấm, vòng trắng thu hẹp; mỗi frame hợp lệ (có feature, không blink) → thêm vào `feats[]`, `targs[]` với target `[x, y]`.
3. Nếu **ESC** trong vòng lặp → trả `None` → không train.

**Bước 7:** Sau 9 điểm, đóng camera và cửa sổ OpenCV.

**Bước 8:** Kiểm tra `feats` không rỗng → `gaze_estimator.train(np.array(feats), np.array(targs))`.

**Bước 9:** `GazeLoop.save_profile(profile_name)` → ghi `models/<profile>.pkl` (pickle `BaseModel`).

**Bước 10:** `mark_calibrated_ok()` → `calibrated_ok = true`, `phase = ACCURACY_TEST`.

**Bước 11:** Trả JSON `{ ok: true, profile, session }` cho Popup.

### Điều kiện kết thúc

| Kết quả | Điều kiện |
|---------|-----------|
| **Thành công** | Thu đủ ít nhất 1 mẫu (`feats` không rỗng), train + save OK |
| **Thất bại / hủy** | ESC; không phát hiện mặt ở countdown; `feats` rỗng; exception → HTTP 500 |
| **Bỏ qua** | `mode = returning` và `model_loaded` → API trả `skipped: true` |

---

## 5. Phân tích luồng xử lý gaze realtime

Bắt đầu sau `GazeLoop.start()` khi `phase == TRACKING` và `model_loaded == true`.

### Vòng lặp chính (`GazeLoop._run()`)

```
while not stop_event:
    1. Đọc frame từ webcam (iter_frames)
    2. GazeEstimator.extract_features(frame)
       → features (ndarray) hoặc None; blink (bool)
    3. Tính fps
    4. Nếu features OK và không blink:
         predict → (x_raw, y_raw)
         smoother.step(x_raw, y_raw) → (x, y)
         payload = {type:"gaze", x, y, blink:false, fps, ts}
       Ngược lại:
         payload = {type:"gaze", x:0, y:0, blink:true, fps, ts}
    5. _broadcast(payload) → tất cả asyncio.Queue subscriber
```

### Luồng từ broadcast đến Extension

**Bước 1:** `_broadcast` dùng `run_coroutine_threadsafe` push vào queue của mỗi WebSocket client.

**Bước 2:** `routes/websocket.py` — vòng `while True`: `q.get()` → `websocket.send_json(payload)`. Timeout 5s → gửi `{"type":"ping"}`.

**Bước 3:** **ServiceWorker** `ws.onmessage` → parse JSON → nếu `type === 'gaze'` → `handleGaze(msg)`.

**Bước 4:** `handleGaze` query tab `active: true` → `sendToTab(tabId, gaze)`.

**Bước 5:** Nếu content script chưa inject → `injectAndSend` (dynamic `scripting.executeScript`).

**Bước 6:** **GazeOverlay** nhận `{ type: 'EYETRAX_GAZE', gaze }` → `showGaze(gaze)`:
- `toViewport(gaze.x, gaze.y)` — chuyển tọa độ màn hình sang viewport.
- Cập nhật vị trí chấm gaze và nhãn FPS.
- Debounce 80ms → `runHitTest(x, y)`.

**Tần suất:** ~30 fps (phụ thuộc webcam và tốc độ xử lý MediaPipe + ML).

---

## 6. Phân tích luồng tương tác click/scroll trên trang web

**Cơ chế thực tế trong source:** **blink-click** và **blink-scroll** — **không có dwell-click** (`dwellTimeMs` có UI popup nhưng `gaze_overlay.js` không đọc).

### Luồng mỗi frame gaze (không blink)

**Bước 1:** `showGaze(gaze)` nhận `{ x, y, blink, fps }`.

**Bước 2:** `toViewport(sx, sy)` — trừ `window.screenX`, `window.screenY`, chrome UI height.

**Bước 3:** Hiển thị chấm gaze (`#eyetrax-gaze-dot`) và FPS tại vị trí viewport.

**Bước 4:** `runHitTest(vx, vy)` (sau debounce 80ms):
- `getScrollZone(vy)` — vùng **top** / **center** / **bottom** (mặc định 10% chiều cao).
- Nếu `scrollEnabled` và zone ≠ center → xóa highlight, **không hit-test click**.
- Ẩn chấm gaze tạm thời → `elementFromPoint(vx, vy)`.
- `findInteractive(el)` — tìm `a, button, input, ...`.
- Nếu có → thêm class `eyetrax-focus` (highlight).

### Luồng khi phát hiện blink (`gaze.blink === true`)

**Bước 5:** Chỉ kích hoạt **lần đầu** trong chuỗi blink (`!wasBlinking`) → `onBlinkAction()`.

**Bước 6 — Rẽ nhánh zone:**

| Zone | Hành động |
|------|-----------|
| **top** (và `scrollEnabled`) | `performScroll('top')` — scroll lên `scrollStepPx` (mặc định 160px) |
| **bottom** (và `scrollEnabled`) | `performScroll('bottom')` — scroll xuống |
| **center** | Nếu `lastHighlighted` → `activateTarget()` |

**Bước 7 — Scroll:** `findScrollableAt(vx, vy)` hoặc `window.scrollBy`; cooldown `scrollCooldownMs` (500ms).

**Bước 8 — Click:** `activateTarget(el)`:
- Kiểm tra `canClick()` — không disabled, pointer-events OK, cooldown 500ms.
- `el.focus()`, `el.click()` hoặc dispatch `MouseEvent`.
- Thêm hiệu ứng `eyetrax-dwell-active` (chỉ animation CSS, **không phải dwell timer**).

**Bước 9:** Nếu không có phần tử tương tác hoặc ngoài vùng scroll → không thực hiện hành động.

### Cài đặt Extension ảnh hưởng tương tác

| Setting | Nguồn | Content script |
|---------|-------|----------------|
| `scrollEnabled` | `chrome.storage.sync` | Có |
| `zoneHeightRatio`, `scrollStepPx` | sync | Có |
| `clickEnabled`, `showGazeDot`, `dwellTimeMs` | popup UI | **Chưa implement** trong content script |

---

## 7. Phân tích luồng dừng tracking

**Bước 1:** Người dùng nhấn **「⏹ Dừng điều khiển」** (`handleStopTracking()`).

**Bước 2:** Popup gọi `POST /tracking/stop`.

**Bước 3:** Backend `GazeLoop.stop_tracking()`:
- Nếu stream đang chạy → `stop_stream()` → set `_stop_event`, join thread, release webcam.
- `session.phase = IDLE` (nếu đang TRACKING).
- `last_message = "Đã dừng điều khiển"`.
- Trả `{ ok, stream_active: false, session }`.

**Bước 4:** Popup gửi `chrome.runtime.sendMessage({ type: 'STOP_TRACKING' })`.

**Bước 5:** **ServiceWorker** xử lý `STOP_TRACKING`:
- `disconnect(pauseReconnect=true)` — đóng WebSocket, tắt auto-reconnect.
- `hideGazeOnAllTabs()` — gửi `EYETRAX_STOP` tới mọi tab.

**Bước 6:** **GazeOverlay** nhận `EYETRAX_STOP` → `hideOverlay()`:
- Xóa highlight, ẩn chấm gaze, xóa FPS, tắt vùng scroll active.

**Bước 7:** Popup `GET /health` → cập nhật UI: `isTracking = false`, pill **「Sẵn sàng」** hoặc **「Đang thiết lập」**.

**Bước 8:** Hệ thống về trạng thái chờ — model vẫn loaded trong memory, có thể Start lại mà không cần calibrate lại.

> **Lưu ý:** `stop_tracking` không gọi `estimator.close()` — chỉ `stop()` (lifespan shutdown) mới đóng MediaPipe.

---

## 8. Đề xuất các Activity Diagram cho báo cáo

### Biểu đồ 1 — Start Tracking và Onboarding

| Hạng mục | Nội dung |
|----------|----------|
| **Tên** | Activity Diagram — Quy trình Start Tracking và Onboarding |
| **Phạm vi** | Từ nhấn Start / Thiết lập → hoàn tất onboarding → bật stream gaze |
| **Swimlane** | Người dùng, Popup Extension, Gaze Service (Backend), Service Worker |
| **Bước chính** | Kiểm tra server → start session → camera → posture → [calibrate + accuracy nếu first_time] → finish → WS connect → overlay |
| **Rẽ nhánh** | Server không phản hồi; webcam lỗi; không phát hiện mặt; first_time vs returning; finish thất bại |

### Biểu đồ 2 — Hiệu chuẩn 9 điểm

| Hạng mục | Nội dung |
|----------|----------|
| **Tên** | Activity Diagram — Quy trình Hiệu chuẩn 9 điểm |
| **Phạm vi** | `run_9_point_calibration` từ mở webcam đến lưu profile |
| **Swimlane** | Người dùng, GazeLoop, Calibration Module, GazeEstimator |
| **Bước chính** | Chờ mặt 2s → vòng lặp 9 điểm (pulse + capture) → train → save .pkl |
| **Rẽ nhánh** | ESC / không mặt; feats rỗng; thành công / thất bại |

### Biểu đồ 3 — Gaze Interaction Click/Scroll

| Hạng mục | Nội dung |
|----------|----------|
| **Tên** | Activity Diagram — Tương tác Gaze Click/Scroll trên trang web |
| **Phạm vi** | Từ nhận JSON gaze đến click hoặc scroll DOM |
| **Swimlane** | Service Worker, GazeOverlay (Content Script), Trang web (DOM) |
| **Bước chính** | Nhận gaze → toViewport → hiển thị chấm → hit-test → [blink → scroll hoặc click] |
| **Rẽ nhánh** | Zone top/bottom/center; có/không phần tử tương tác; cooldown; scrollEnabled |

---

## 9. PlantUML Activity Diagram

### 9.1 — Start Tracking và Onboarding

```plantuml
@startuml EyeTrax_Activity_StartTracking
skinparam shadowing false
skinparam monochrome true
skinparam defaultFontSize 11

|Người dùng|
start
:Mở Popup Extension;

|Popup Extension|
:GET /health;
if (Server phản hồi?) then (không)
  :Hiển thị "Chưa kết nối";
  stop
else (có)
endif

|Người dùng|
:Nhấn "Bắt đầu điều khiển"\nhoặc "Thiết lập EyeTrax";

|Popup Extension|
:POST /tracking/start\n{profile_name};

|Gaze Service|
:begin_tracking_session();
if (Có file models/profile.pkl?) then (có)
  :load_profile();\nmode = returning;
else (không)
  :mode = first_time;\ntạo GazeEstimator mới;
endif
:Reset SetupProgress;

|Popup Extension|
:GET /health;
if (ready_for_tracking\nvà chưa stream?) then (có)
  :POST /tracking/finish;
else (không)
  :Mở wizard onboarding;
endif

|Người dùng|
partition "Onboarding" {
  :Thực hiện bước camera;

  |Gaze Service|
  :check_camera();
  if (Đọc được frame?) then (không)
    :Trả lỗi webcam;
    |Popup Extension|
    :Hiển thị lỗi — thử lại;
    stop
  else (có)
    :camera_ok = true;
  endif

  |Người dùng|
  :Thực hiện bước tư thế;

  |Gaze Service|
  :run_posture_guide()\nOpenCV fullscreen;
  if (Phát hiện mặt 2 giây?) then (không)
    if (Nhấn ESC?) then (có)
      stop
    else (tiếp tục chờ)
      :Hướng dẫn điều chỉnh;
    endif
  else (có)
    :posture_ok = true;
  endif

  if (mode = first_time?) then (có)
    |Người dùng|
    :Hiệu chuẩn 9 điểm;
    |Gaze Service|
    :run_calibration(9p)\n+ save_profile();
    if (Calibrate thành công?) then (không)
      :HTTP 500 / hủy ESC;
      stop
    else (có)
      :calibrated_ok = true;
    endif

    |Người dùng|
    :Kiểm tra độ chính xác;
    |Gaze Service|
    :run_accuracy_test()\nMAE 5 điểm;
    if (MAE <= 120px?) then (không)
      :accuracy_ok = false;
      stop
    else (có)
      :accuracy_ok = true;
    endif
  else (returning)
    :Bỏ qua calibrate\nvà accuracy;
  endif
}

|Popup Extension|
:POST /tracking/finish;

|Gaze Service|
if (ready_for_tracking?) then (không)
  :Trả lỗi 400;
  stop
else (có)
  :prepare_smoother();\nphase = TRACKING;\nstart() — bật thread gaze;
endif

|Popup Extension|
:sendMessage RECONNECT;

|Service Worker|
:connect WebSocket\nws://127.0.0.1:8765/gaze;

|Gaze Service|
:Push JSON gaze\nqua WebSocket;

|Service Worker|
:handleGaze()\n→ tab active;

|GazeOverlay|
:showGaze()\nhiển thị chấm nhìn;

|Người dùng|
:Theo dõi và điều khiển\ntrang web bằng mắt;
stop

@enduml
```

**Mô tả cho báo cáo Word (Biểu đồ 1):**

Biểu đồ hoạt động này mô tả quy trình từ khi người dùng khởi động theo dõi ánh mắt trên Chrome Extension đến khi hệ thống sẵn sàng stream dữ liệu gaze. Luồng bắt đầu bằng kiểm tra kết nối tới Python Gaze Service qua endpoint `/health`. Sau đó, backend xác định người dùng lần đầu hay quay lại dựa trên sự tồn tại của file profile `.pkl`. Người dùng mới phải hoàn tất đủ các bước kiểm tra webcam, căn chỉnh tư thế, hiệu chuẩn 9 điểm và kiểm tra độ chính xác; người dùng quay lại chỉ cần webcam và tư thế. Khi tất cả điều kiện thỏa mãn, `finish_tracking` khởi động vòng lặp gaze và Service Worker kết nối WebSocket để chuyển tọa độ tới content script hiển thị trên trang web.

---

### 9.2 — Hiệu chuẩn 9 điểm

```plantuml
@startuml EyeTrax_Activity_Calibration9P
skinparam shadowing false
skinparam monochrome true
skinparam defaultFontSize 11

|Người dùng|
start
:Nhấn "Bắt đầu hiệu chuẩn"\ntrong wizard;

|Gaze Service|
:POST /tracking/step/calibrate\nphase = CALIBRATING;
:run_9_point_calibration();

|Calibration Module|
:Mở webcam;
:wait_for_face_and_countdown(2s);

|GazeEstimator|
repeat
  :extract_features(frame);
repeat while (Có mặt và không blink?) is (chưa đủ 2s)
->có mặt liên tục 2s;

if (ESC hoặc không mặt?) then (có)
  :Đóng camera;\nKhông train;
  stop
endif

|Calibration Module|
:compute_grid_points()\n9 tọa độ lưới 3x3;
:i = 0;

repeat
  |Người dùng|
  :Nhìn vào điểm hiện tại;

  |Calibration Module|
  :Pulse điểm (1.0s)\nchấm xanh nhấp nháy;
  :Capture (1.0s)\nvòng trắng thu;

  |GazeEstimator|
  repeat
    :extract_features(frame);
    if (Feature hợp lệ\nvà không blink?) then (có)
      :Thêm (features, x, y)\nvào feats/targs;
    endif
  repeat while (Hết thời gian capture?) is (chưa)

  if (ESC?) then (có)
    :Trả None;\nKhông train;
    stop
  endif

  :i = i + 1;
repeat while (i < 9?) is (có)
->đủ 9 điểm;

|Calibration Module|
:Đóng webcam và cửa sổ OpenCV;

if (feats không rỗng?) then (không)
  :Không gọi train;
  stop
else (có)
  |GazeEstimator|
  :train(feats, targs);
endif

|Gaze Service|
:save_profile(name)\n→ models/name.pkl;
:mark_calibrated_ok();
:Trả ok = true;

|Người dùng|
:Thông báo hiệu chuẩn thành công;
stop

@enduml
```

**Mô tả cho báo cáo Word (Biểu đồ 2):**

Biểu đồ hoạt động này trình bày chi tiết quy trình hiệu chuẩn 9 điểm của hệ thống EyeTrax. Trước khi thu thập dữ liệu, hệ thống yêu cầu người dùng giữ khuôn mặt trong tầm nhìn webcam liên tục trong 2 giây. Sau đó, lần lượt 9 điểm trên lưới màn hình được hiển thị; tại mỗi điểm, hệ thống thực hiện hai giai đoạn pulse (hướng dẫn nhìn) và capture (thu mẫu). Các đặc trưng mắt được trích xuất qua `GazeEstimator` và ghép cặp với tọa độ điểm nhìn tương ứng. Khi đủ 9 điểm, mô hình hồi quy được huấn luyện và lưu thành file profile `.pkl` để sử dụng cho các phiên tracking sau.

---

### 9.3 — Gaze Interaction Click/Scroll

```plantuml
@startuml EyeTrax_Activity_GazeInteraction
skinparam shadowing false
skinparam monochrome true
skinparam defaultFontSize 11

|Gaze Service|
start
:Broadcast JSON gaze\n{x, y, blink, fps};

|Service Worker|
:Nhận qua WebSocket;
:Gửi EYETRAX_GAZE\ntới tab active;

|GazeOverlay|
:showGaze(gaze);

if (gaze.blink = true?) then (có)
  if (Lần đầu trong chuỗi blink?) then (không)
    :Ẩn chấm gaze;
    stop
  else (có)
    :onBlinkAction();
  endif
else (không)
  :toViewport(x, y);
  :Hiển thị chấm gaze + FPS;
  :runHitTest(vx, vy)\nsau debounce 80ms;
endif

|GazeOverlay|
:Xác định scroll zone\n(top / center / bottom);

if (blink và zone = top/bottom\nvà scrollEnabled?) then (có)
  if (Qua cooldown scroll?) then (có)
    |Trang web|
    :scrollBy lên hoặc xuống\nscrollStepPx;
    :Hiển thị toast scroll;
  else (chưa)
    :Bỏ qua;
  endif
  stop
endif

if (blink và zone = center?) then (có)
  if (Có lastHighlighted?) then (không)
    :Không thực hiện;
    stop
  else (có)
    if (canClick()\nkhông disabled, cooldown?) then (không)
      :Bỏ qua click;
      stop
    else (có)
      |Trang web|
      :focus() + click()\nhoặc dispatch MouseEvent;
      :Hiệu ứng eyetrax-dwell-active;
    endif
  endif
  stop
endif

if (Không blink?) then (có)
  if (Zone = center?) then (có)
    :elementFromPoint(vx, vy);
    :findInteractive();
    if (Có phần tử tương tác?) then (có)
      |Trang web|
      :Highlight eyetrax-focus;
    else (không)
      :Xóa highlight;
    endif
  else (top/bottom)
    :Xóa highlight;\nChờ blink để scroll;
  endif
endif

stop

@enduml
```

**Mô tả cho báo cáo Word (Biểu đồ 3):**

Biểu đồ hoạt động này mô tả cách EyeTrax chuyển đổi tọa độ gaze thành thao tác trên trang web. Service Worker nhận dữ liệu gaze từ WebSocket và chuyển tiếp tới content script `GazeOverlay`. Tọa độ màn hình được chuyển sang hệ tọa độ viewport để hiển thị chấm nhìn và xác định phần tử DOM bằng `elementFromPoint`. Khi người dùng nháy mắt, hệ thống phân vùng màn hình: vùng trên và dưới (10% chiều cao) kích hoạt cuộn trang, vùng giữa kích hoạt click vào phần tử đang được highlight. Cơ chế thực tế là blink-click và blink-scroll; tính năng dwell-click chưa được triển khai trong content script phiên bản hiện tại.

---

## 10. Bảng tóm tắt luồng (tra cứu nhanh)

| Luồng | Điểm bắt đầu | Điểm kết thúc | API / Message chính |
|-------|--------------|---------------|---------------------|
| Start Tracking | Nhấn Start / Thiết lập | Stream active + overlay | `/tracking/start`, `/finish`, `RECONNECT` |
| Onboarding camera | Wizard bước 1 | `camera_ok` | `/tracking/step/camera` |
| Onboarding posture | Wizard bước 2 | `posture_ok` | `/tracking/step/posture` |
| Calibrate 9p | Wizard bước 3 | `calibrated_ok` + `.pkl` | `/tracking/step/calibrate` |
| Accuracy test | Wizard bước 4 | `accuracy_ok` | `/tracking/step/accuracy` |
| Gaze realtime | `GazeLoop.start()` | `stop_stream()` | WS `/gaze`, `EYETRAX_GAZE` |
| Click/scroll | `showGaze` + blink | DOM action | Nội bộ content script |
| Stop tracking | Nhấn Dừng | IDLE, overlay ẩn | `/tracking/stop`, `STOP_TRACKING`, `EYETRAX_STOP` |

---

## 11. Xác nhận phạm vi và hạn chế

| Kiểm tra | Trạng thái |
|----------|------------|
| Không Desktop Controller | Đạt |
| Blink-click (không dwell-click) | Đạt — ghi rõ trong biểu đồ 3 |
| Calibration 9 điểm mặc định | Đạt — `method: "9p"` |
| Dashboard = Popup Extension | Đạt — không có web dashboard riêng |
| `clickEnabled` / `dwellTimeMs` | Có UI, **chưa** trong content script |

---

*Tài liệu phục vụ Chương Thiết kế / Biểu đồ hoạt động UML — Đồ án EyeTrax.*
