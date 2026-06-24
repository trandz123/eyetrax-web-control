# Phân tích Sequence Diagram — Hiệu chuẩn 9 điểm (EyeTrax)

**Mục đích:** Chuẩn bị dữ liệu đầu vào để vẽ biểu đồ tuần tự UML (StarUML / PlantUML) cho quy trình hiệu chuẩn 9 điểm trong báo cáo đồ án.  
**Phạm vi:** Chrome Extension Popup, Python Gaze Service, GazeLoop, Calibration9P, Webcam, GazeEstimator, lưu profile.  
**Loại trừ:** Desktop Controller (không tồn tại trong source).  
**Ngày phân tích:** 05/06/2026

---

## 1. Tổng quan quy trình hiệu chuẩn 9 điểm

### Quy trình trong hệ thống EyeTrax

Hiệu chuẩn 9 điểm huấn luyện mô hình ML ánh xạ **đặc trưng mắt/khuôn mặt** → **tọa độ màn hình**, lưu thành file profile `.pkl` để dùng khi tracking.

| Câu hỏi | Trả lời (theo source code) |
|---------|---------------------------|
| **Người dùng bắt đầu từ đâu?** | **(A) Wizard onboarding** — bước 「Hiệu chuẩn 9 điểm」 sau camera + tư thế; hoặc **(B) Tab Hiệu chuẩn** — nút hiệu chuẩn độc lập. Luồng chính trong đồ án: **(A)**. |
| **Popup gọi API nào?** | **(A)** `POST /tracking/step/calibrate`; **(B)** `POST /profile/calibrate` |
| **Backend xử lý qua đâu?** | FastAPI route → `GazeLoop` (trong thread executor, blocking) |
| **GazeLoop gọi Calibration9P?** | `run_calibration("9p")` → `run_9_point_calibration(self._estimator, camera_index)` |
| **Webcam?** | `open_camera(camera_index)` trong `nine_point.py`; đọc frame qua `cap.read()` |
| **GazeEstimator trích xuất?** | MediaPipe Face Landmarker → landmark mắt chuẩn hóa + yaw/pitch/roll → vector `features`; phát hiện blink qua EAR |
| **Thu thập 9 điểm?** | Mỗi điểm: pulse 1s + capture 1s → cặp `(features, [x,y])` vào list `feats`, `targs` |
| **Train & lưu profile?** | `gaze_estimator.train(feats, targs)` → `GazeLoop.save_profile(name)` → `models/<name>.pkl` |

### Sơ đồ luồng tóm tắt

```
User → PopupExtension → POST /tracking/step/calibrate
  → EyeTraxGazeService (step_calibrate)
  → GazeLoop.run_calibration("9p")
  → Calibration9P.run_9_point_calibration()
       → Webcam (open/read)
       → wait_for_face_and_countdown (2s)
       → loop 9 điểm: hiển thị → extract_features → thu feats/targs
       → GazeEstimator.train()
  → GazeLoop.save_profile() → ProfileStorage (.pkl)
  → mark_calibrated_ok()
  → return JSON → PopupExtension hiển thị thành công
```

---

## 2. Các đối tượng / lifeline đề xuất

| Lifeline | Vai trò | File / source | Đưa vào biểu đồ? |
|----------|---------|---------------|------------------|
| **User** | Nhìn từng điểm, nhấn nút hiệu chuẩn | — | **Có** — actor khởi phát |
| **PopupExtension** | Gửi HTTP, hiển thị trạng thái wizard/tab | `chrome-extension/popup/popup.js` | **Có** — client chính |
| **EyeTraxGazeService** | Nhận REST, ủy quyền GazeLoop | `routes/tracking.py` hoặc `routes/profile.py` | **Có** — facade API (gộp route layer) |
| **GazeLoop** | Điều phối calibrate, save profile, session | `src/eyetrax_service/gaze_loop.py` | **Có** — orchestrator backend |
| **Calibration9P** | Module `run_9_point_calibration` + `common.py` | `src/eyetrax/calibration/nine_point.py`, `common.py` | **Có** — stereotype `<<module>>`, điều phối UI OpenCV + vòng lặp 9 điểm |
| **Webcam** | Thiết bị video, cung cấp frame | `eyetrax/utils/video.py` (`open_camera`) | **Có** — external device, gọn 1 lifeline |
| **GazeEstimator** | `extract_features`, `train`, `save_model` | `src/eyetrax/gaze.py` | **Có** — xử lý CV/ML |
| **ProfileStorage** | File `models/<profile>.pkl` | `GazeLoop.save_profile`, `Settings.model_file()` | **Có** — đại diện lưu trữ (không có class `ProfileManager`) |

### Không đưa vào biểu đồ

| Thành phần | Lý do |
|------------|--------|
| Desktop Controller | Không tồn tại |
| MediaPipe / OpenCV / sklearn | Thư viện ngoài, chi tiết nằm trong `GazeEstimator` |
| ServiceWorker | Không tham gia luồng calibrate |
| `BaseModel` / `RidgeModel` | Chi tiết nội bộ của `GazeEstimator.train()` |

---

## 3. Thứ tự message (luồng chính — Onboarding)

> **Phạm vi message:** Từ người dùng nhấn 「Bắt đầu hiệu chuẩn」 trong wizard đến lưu profile thành công.  
> **Tiền điều kiện:** Đã hoàn thành bước camera (`camera_ok`) và tư thế (`posture_ok`).

---

**STT 1**  
- **Sender:** User  
- **Receiver:** PopupExtension  
- **Message:** Nhấn 「Bắt đầu hiệu chuẩn」 (wizard onboarding)  
- **Loại:** sync  
- **Mục đích:** Bắt đầu bước calibrate trong onboarding  
- **Điều kiện:** Wizard đang ở bước `id: 'calibrate'`

---

**STT 2**  
- **Sender:** PopupExtension  
- **Receiver:** PopupExtension  
- **Message:** `executeOnboardingStep()` — `ob.loading = true`  
- **Loại:** sync (nội bộ)  
- **Mục đích:** Hiển thị trạng thái đang thực hiện  
- **Điều kiện:** Luôn khi chạy bước

---

**STT 3**  
- **Sender:** PopupExtension  
- **Receiver:** EyeTraxGazeService  
- **Message:** `POST /tracking/step/calibrate`  
  Body: `{ profile_name: string, method: "9p" }`  
- **Loại:** async (HTTP), timeout 180_000 ms  
- **Mục đích:** Yêu cầu backend chạy hiệu chuẩn 9 điểm  
- **Điều kiện:** `posture_ok === true`

---

**STT 4**  
- **Sender:** EyeTraxGazeService  
- **Receiver:** EyeTraxGazeService  
- **Message:** `step_calibrate()` — kiểm tra `posture_ok`; đặt `phase = CALIBRATING`  
- **Loại:** sync  
- **Mục đích:** Validate tiền điều kiện session  
- **Điều kiện:** Nếu `!posture_ok` → HTTP 400, dừng

---

**STT 5**  
- **Sender:** EyeTraxGazeService  
- **Receiver:** GazeLoop  
- **Message:** `_run_blocking(_cal)` — chạy trong `run_in_executor`  
- **Loại:** async → sync (thread pool)  
- **Mục đích:** Chạy OpenCV blocking không block event loop  
- **Điều kiện:** Không có bước khác đang chạy (`_busy`)

---

**STT 6**  
- **Sender:** GazeLoop  
- **Receiver:** GazeLoop  
- **Message:** `run_calibration("9p")`  
- **Loại:** sync  
- **Mục đích:** Dispatch tới hàm 9 điểm; tạo `GazeEstimator` nếu `None`  
- **Điều kiện:** `method == "9p"`

---

**STT 7**  
- **Sender:** GazeLoop  
- **Receiver:** Calibration9P  
- **Message:** `run_9_point_calibration(estimator, camera_index)`  
- **Loại:** sync  
- **Mục đích:** Bắt đầu quy trình calibrate fullscreen  
- **Điều kiện:** Luôn khi method 9p

---

**STT 8**  
- **Sender:** Calibration9P  
- **Receiver:** Webcam  
- **Message:** `open_camera(camera_index)`  
- **Loại:** sync  
- **Mục đích:** Mở webcam (fallback index 1 nếu 0 lỗi)  
- **Điều kiện:** Đầu quy trình calibrate

---

**STT 9**  
- **Sender:** Calibration9P  
- **Receiver:** Calibration9P  
- **Message:** `get_screen_size()` → `(sw, sh)`  
- **Loại:** sync  
- **Mục đích:** Lấy kích thước màn hình cho lưới 9 điểm  
- **Điều kiện:** Sau mở webcam

---

**STT 10**  
- **Sender:** Calibration9P  
- **Receiver:** Webcam  
- **Message:** `cap.read()` (trong vòng lặp)  
- **Loại:** sync  
- **Mục đích:** Đọc frame cho countdown mặt  
- **Điều kiện:** Giai đoạn `wait_for_face_and_countdown`

---

**STT 11**  
- **Sender:** Calibration9P  
- **Receiver:** GazeEstimator  
- **Message:** `extract_features(frame)`  
- **Loại:** sync  
- **Mục đích:** Kiểm tra có mặt, không blink  
- **Điều kiện:** Mỗi frame trong countdown

---

**STT 12**  
- **Sender:** Calibration9P  
- **Receiver:** Calibration9P  
- **Message:** `wait_for_face_and_countdown(..., dur=2)` → `True` / `False`  
- **Loại:** return  
- **Mục đích:** Đợi mặt ổn định 2 giây trước khi calibrate  
- **Điều kiện:** `True` → tiếp tục; `False` (ESC/không mặt) → alt lỗi

---

**STT 13**  
- **Sender:** Calibration9P  
- **Receiver:** Calibration9P  
- **Message:** `compute_grid_points(order, sw, sh)` → 9 tọa độ `(x, y)`  
- **Loại:** sync  
- **Mục đích:** Tạo danh sách 9 điểm lưới 3×3  
- **Điều kiện:** Sau countdown thành công

---

**STT 14–N (trong loop 9 điểm — xem mục 5)**  
- Vòng lặp `_pulse_and_capture` cho từng điểm

---

**STT sau loop**  
- **Sender:** Calibration9P  
- **Receiver:** GazeEstimator  
- **Message:** `train(np.array(feats), np.array(targs))`  
- **Loại:** sync  
- **Mục đích:** Huấn luyện RidgeModel (mặc định)  
- **Điều kiện:** `feats` không rỗng

---

**STT**  
- **Sender:** Calibration9P  
- **Receiver:** Webcam  
- **Message:** `cap.release()`; `cv2.destroyAllWindows()`  
- **Loại:** sync  
- **Mục đích:** Giải phóng webcam và cửa sổ OpenCV  
- **Điều kiện:** Kết thúc calibrate module

---

**STT**  
- **Sender:** GazeLoop  
- **Receiver:** GazeLoop  
- **Message:** `model_loaded = True` (trong `run_calibration`)  
- **Loại:** sync  
- **Mục đích:** Đánh dấu đã có model  
- **Điều kiện:** Sau `_CALIBRATIONS["9p"]()` return

---

**STT**  
- **Sender:** GazeLoop  
- **Receiver:** GazeEstimator  
- **Message:** `save_model(path)` qua `save_profile(profile_name)`  
- **Loại:** sync  
- **Mục đích:** Pickle model ra file  
- **Điều kiện:** Trong `_cal()` sau `run_calibration`

---

**STT**  
- **Sender:** GazeEstimator  
- **Receiver:** ProfileStorage  
- **Message:** Ghi `models/<profile_name>.pkl`  
- **Loại:** sync (filesystem)  
- **Mục đích:** Lưu profile calibration  
- **Điều kiện:** `path.parent.mkdir(parents=True, exist_ok=True)`

---

**STT**  
- **Sender:** GazeLoop  
- **Receiver:** GazeLoop  
- **Message:** `mark_calibrated_ok()` → `calibrated_ok = true`, `phase = ACCURACY_TEST`  
- **Loại:** sync  
- **Mục đích:** Cập nhật session onboarding  
- **Điều kiện:** Save thành công

---

**STT**  
- **Sender:** EyeTraxGazeService  
- **Receiver:** PopupExtension  
- **Message:** HTTP 200 `{ ok: true, profile, session }`  
- **Loại:** return (async response)  
- **Mục đích:** Thông báo calibrate xong  
- **Điều kiện:** Không exception

---

**STT**  
- **Sender:** PopupExtension  
- **Receiver:** EyeTraxGazeService  
- **Message:** `GET /health`  
- **Loại:** async  
- **Mục đích:** Đồng bộ UI (`calibrated_ok`, `model_loaded`)  
- **Điều kiện:** Sau response thành công

---

**STT**  
- **Sender:** PopupExtension  
- **Receiver:** User  
- **Message:** Hiển thị 「✓ Bước hoàn thành」 / tự chuyển bước accuracy  
- **Loại:** sync (UI)  
- **Mục đích:** Phản hồi người dùng  
- **Điều kiện:** `data.ok !== false`

---

### Luồng phụ — Tab Hiệu chuẩn (không qua onboarding)

| Bước | Khác biệt |
|------|-----------|
| Trigger | `handleCalibrate()` — nút trên tab Calibration |
| API | `POST /profile/calibrate` — `{ method, profile_name }` |
| Route | `profile.py` → `calibrate()` |
| Backend | `run_in_executor`: `run_calibration` + `save_profile` + `mark_calibrated_ok` (giống logic) |
| Không kiểm tra | `posture_ok` (có thể calibrate độc lập) |

---

## 4. API và hàm liên quan

### Luồng chính (Onboarding)

| Hạng mục | Giá trị thực tế trong source |
|----------|----------------------------|
| **API endpoint** | `POST http://127.0.0.1:8765/tracking/step/calibrate` |
| **Request body** | `{ "profile_name": "main", "method": "9p" }` — Pydantic `CalibrateStepRequest` |
| **Popup gọi** | `postJson(step.endpoint, body, 180_000)` trong `executeOnboardingStep()`; body từ `getBody()` |
| **Backend route** | `step_calibrate()` — `src/eyetrax_service/routes/tracking.py` |
| **GazeLoop** | `_cal()` gọi lần lượt: `run_calibration(body.method)` → `save_profile(body.profile_name)` → `mark_calibrated_ok()` |
| **Calibration9P** | `run_9_point_calibration(gaze_estimator, camera_index)` — `nine_point.py` |
| **Hàm phụ (common)** | `wait_for_face_and_countdown()`, `compute_grid_points()`, `_pulse_and_capture()` |
| **GazeEstimator** | `extract_features(image)`, `train(X, y)`, (gián tiếp) `model.train()` / `RidgeModel._native_train` |
| **Lưu profile** | `GazeLoop.save_profile(name)` → `self._estimator.save_model(path)` → `BaseModel.save(path)` → pickle file |

### Luồng phụ (Tab Calibration)

| Hạng mục | Giá trị |
|----------|---------|
| **API** | `POST /profile/calibrate` |
| **Body** | `{ "method": "9p", "profile_name": "main" }` |
| **Route** | `calibrate()` — `routes/profile.py` |
| **GazeLoop** | Cùng `run_calibration`, `save_profile`, `mark_calibrated_ok` |

### Đường dẫn file profile

```text
Settings.model_file(name)
  → {project_root}/models/{name}.pkl
```

Mặc định: `config/eyetrax.json` → `profile.default = "main"`, `models_dir = "models"`.

---

## 5. Vòng lặp 9 điểm (UML `loop`)

### Tạo danh sách 9 điểm

```python
order = [(1,1), (0,0), (2,0), (0,2), (2,2), (1,0), (0,1), (2,1), (1,2)]  # lưới 3x3
pts = compute_grid_points(order, sw, sh)  # margin 10%, chuyển (row,col) → pixel
```

Thứ tự hiển thị: **giữa → 4 góc → 4 cạnh** (không phải row-major).

### Fragment: `loop [i = 1 .. 9]` — message trong mỗi điểm

| STT | Sender | Receiver | Message | Mục đích |
|-----|--------|----------|---------|----------|
| L1 | Calibration9P | User (UI OpenCV) | Hiển thị chấm xanh pulse tại `(x, y)` — 1.0s | Hướng dẫn nhìn điểm |
| L2 | User | — | Nhìn vào điểm đang pulse | — |
| L3 | Calibration9P | Webcam | `cap.read()` | Đọc frame (giai đoạn pulse) |
| L4 | Calibration9P | User (UI) | Hiển thị chấm cố định + vòng trắng thu — 1.0s | Giai đoạn capture |
| L5 | Calibration9P | Webcam | `cap.read()` | Đọc frame (capture) |
| L6 | Calibration9P | GazeEstimator | `extract_features(frame)` | Trích đặc trưng |
| L7 | Calibration9P | Calibration9P | Nếu `features != None` và `!blink` → `feats.append(ft)`, `targs.append([x,y])` | Thu mẫu hợp lệ |
| L8 | Calibration9P | Calibration9P | `i++`; tiếp điểm kế | Lặp đến hết `pts` |

**Tham số mặc định:** `pulse_d = 1.0`, `cd_d = 1.0` (giây) trong `_pulse_and_capture`.

### Sau vòng lặp

| Sender | Receiver | Message |
|--------|----------|---------|
| Calibration9P | GazeEstimator | `train(feats, targs)` nếu `feats` không rỗng |
| Calibration9P | Webcam | `cap.release()` |

### Điều kiện kết thúc vòng lặp

- **Bình thường:** Đã xử lý đủ 9 phần tử trong `pts`
- **Hủy:** `cv2.waitKey == 27` (ESC) trong pulse/capture → `_pulse_and_capture` return `None` → không gọi `train`

---

## 6. Các nhánh điều kiện `alt`

### alt 1 — Webcam không mở được

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `open_camera()` raise `RuntimeError` |
| **Message** | Exception propagate → `step_calibrate` catch → HTTP **500** |
| **Kết quả Popup** | `ob.error = friendlyError(...)` — 「Bước chưa thành công」 |

---

### alt 2 — Không phát hiện khuôn mặt (countdown)

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `wait_for_face_and_countdown` return `False` (ESC hoặc timeout không đủ mặt 2s) |
| **Message** | `run_9_point_calibration` return sớm; **không** gọi `train` |
| **Kết quả Popup** | *Lưu ý source:* `run_calibration` vẫn set `model_loaded=True`; `save_profile` vẫn có thể chạy với model Ridge chưa train — **cần kiểm tra lại hành vi edge case**. Thông thường user thấy HTTP 200 nếu save không lỗi. |

---

### alt 3 — Người dùng nhấn ESC / hủy trong vòng lặp 9 điểm

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | ESC trong `_pulse_and_capture` → return `None` |
| **Message** | Không `train`; đóng camera |
| **Kết quả** | Tương tự alt 2 — có thể vẫn save model mặc định |

---

### alt 4 — Không thu được dữ liệu features (`feats` rỗng)

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | Sau 9 điểm, `if feats:` là False |
| **Message** | Không gọi `gaze_estimator.train()` |
| **Kết quả** | `save_profile` vẫn có thể lưu model Ridge ban đầu |

---

### alt 5 — Calibration thành công

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `train` OK, `save_profile` OK, `mark_calibrated_ok` |
| **Message** | HTTP 200 `{ ok: true, profile, session }` |
| **Kết quả Popup** | `ob.doneIds.push('calibrate')`, success message, `GET /health`, chuyển bước accuracy (first_time) |

---

### alt 6 — Lưu profile thất bại

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `save_profile` raise `RuntimeError` (hiếm nếu `model_loaded=True`) hoặc exception khác |
| **Message** | HTTP **500** `detail=str(exc)` |
| **Kết quả Popup** | `ob.error` — thử lại |

---

### alt 7 — Chưa qua bước tư thế (chỉ luồng onboarding)

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `!gaze.session.setup.posture_ok` |
| **Message** | HTTP **400** `"Chua qua buoc tu the"` |
| **Kết quả Popup** | Error trong `executeOnboardingStep` |

---

### alt 8 — Đã có profile (returning user, bỏ qua calibrate)

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `mode != "first_time"` và `model_loaded` |
| **Message** | Return ngay `{ ok: true, skipped: true, message: "Da co profile — bo qua calibrate" }` |
| **Kết quả Popup** | Bước calibrate đánh dấu xong mà không chạy OpenCV |

---

## 7. Đề xuất Sequence Diagram mức báo cáo đồ án

### Phạm vi biểu đồ

- **8 lifeline:** User, PopupExtension, EyeTraxGazeService, GazeLoop, Calibration9P, Webcam, GazeEstimator, ProfileStorage
- **Luồng:** Onboarding `POST /tracking/step/calibrate` (luồng đồ án chính)
- **Gộp bỏ:** `compute_grid_points`, chi tiết MediaPipe, `BaseModel._native_train`
- **Có:** activation bar, `loop [9 điểm]`, `alt` thành công/thất bại, return message
- **Không có:** Desktop Controller, thư viện ngoài

### Cấu trúc đề xuất

1. User click → Popup POST  
2. Service → GazeLoop → Calibration9P  
3. Mở webcam + countdown mặt (`alt` không mặt / ESC)  
4. `loop` 9 điểm: hiển thị → read frame → extract_features → thu mẫu  
5. train → save_profile → ProfileStorage  
6. mark_calibrated_ok → return 200 → Popup cập nhật UI  
7. `alt` HTTP 400/500 cho lỗi

---

## 8. PlantUML Sequence Diagram

```plantuml
@startuml EyeTrax_Sequence_Calibration9P
title Biểu đồ tuần tự quá trình hiệu chuẩn 9 điểm

skinparam shadowing false
skinparam monochrome true
skinparam defaultFontSize 11
skinparam sequenceMessageAlign center

actor User
participant "PopupExtension" as Popup
participant "EyeTraxGazeService" as Service
participant "GazeLoop" as Loop
participant "Calibration9P\n<<module>>" as Cal9P
participant "Webcam" as Cam
participant "GazeEstimator" as Est
database "ProfileStorage\n(models/*.pkl)" as Storage

== Bắt đầu hiệu chuẩn ==

User -> Popup : Nhấn "Bắt đầu hiệu chuẩn"\n(wizard onboarding)
activate Popup

Popup -> Popup : executeOnboardingStep()\nloading = true
Popup -> Service : POST /tracking/step/calibrate\n{profile_name, method:"9p"}
activate Service

Service -> Service : Kiểm tra posture_ok\nphase = CALIBRATING

alt Chưa qua bước tư thế
  Service --> Popup : HTTP 400\n"Chua qua buoc tu the"
  Popup --> User : Hiển thị lỗi
  deactivate Service
  deactivate Popup
else Đã qua tư thế
  Service -> Loop : run_calibration("9p")\n[thread executor]
  activate Loop

  Loop -> Cal9P : run_9_point_calibration(estimator, camera_index)
  activate Cal9P

  Cal9P -> Cam : open_camera(camera_index)
  activate Cam

  alt Webcam không mở được
    Cam --> Cal9P : RuntimeError
    Cal9P --> Loop : exception
    Loop --> Service : HTTP 500
    Service --> Popup : Lỗi hiệu chuẩn
    Popup --> User : Thông báo lỗi
  else Webcam OK

    loop Chờ phát hiện mặt (countdown 2s)
      Cal9P -> Cam : cap.read()
      Cam --> Cal9P : frame
      Cal9P -> Est : extract_features(frame)
      activate Est
      Est --> Cal9P : features, blink
      deactivate Est
    end

    alt Không phát hiện mặt / ESC
      Cal9P -> Cam : cap.release()
      Cal9P --> Loop : return (không train)
      note right of Cal9P
        Không thu mẫu 9 điểm
      end note
    else Mặt ổn định 2 giây

      Cal9P -> Cal9P : compute_grid_points()\n→ 9 tọa độ (x, y)

      loop [i = 1 .. 9] Lặp qua 9 điểm hiệu chuẩn

        Cal9P -> User : Hiển thị điểm pulse (1s)\ntại (x, y) — OpenCV
        User -> User : Nhìn vào điểm

        loop Giai đoạn capture (1s)
          Cal9P -> Cam : cap.read()
          Cam --> Cal9P : frame
          Cal9P -> Est : extract_features(frame)
          activate Est
          Est --> Cal9P : features, blink
          deactivate Est
          Cal9P -> Cal9P : Nếu hợp lệ:\nfeats.append(features)\ntargs.append([x,y])
        end

        alt Người dùng nhấn ESC
          Cal9P --> Loop : return None\n(không train)
        end

      end

      Cal9P -> Est : train(feats, targs)
      activate Est
      Est --> Cal9P : model đã huấn luyện
      deactivate Est

      Cal9P -> Cam : cap.release()\ndestroyAllWindows()
      deactivate Cam
      Cal9P --> Loop : hoàn tất calibrate
      deactivate Cal9P

      Loop -> Loop : model_loaded = true
      Loop -> Est : save_model(path)
      activate Est
      Est -> Storage : ghi models/profile.pkl
      activate Storage
      Storage --> Est : OK
      deactivate Storage
      Est --> Loop : path
      deactivate Est

      Loop -> Loop : mark_calibrated_ok()\ncalibrated_ok = true

      Loop --> Service : OK
      deactivate Loop
      Service --> Popup : HTTP 200\n{ok:true, profile, session}
      deactivate Service

      Popup -> Service : GET /health
      Service --> Popup : model_loaded, setup

      Popup --> User : ✓ Hiệu chuẩn thành công\nChuyển bước tiếp theo
      deactivate Popup

    end
  end
end

@enduml
```

---

## 9. Mô tả đưa vào Word

Biểu đồ tuần tự mô tả quy trình hiệu chuẩn 9 điểm của hệ thống EyeTrax, bắt đầu khi người dùng nhấn nút hiệu chuẩn trên Chrome Extension Popup trong wizard thiết lập lần đầu. Popup gửi yêu cầu `POST /tracking/step/calibrate` tới Python Gaze Service; backend kiểm tra điều kiện tiền đề (đã hoàn thành bước căn chỉnh tư thế) rồi ủy quyền cho `GazeLoop` thực thi hiệu chuẩn trong luồng nền.

Module Calibration9P mở webcam, yêu cầu người dùng giữ khuôn mặt trong tầm nhìn camera trong 2 giây, sau đó lần lượt hiển thị 9 điểm trên lưới màn hình. Tại mỗi điểm, hệ thống thu thập đặc trưng mắt và khuôn mặt qua `GazeEstimator.extract_features()`, ghép với tọa độ điểm nhìn tương ứng. Khi đủ 9 điểm, mô hình hồi quy gaze được huấn luyện bằng `train()` và lưu thành file profile `.pkl` trong thư mục `models/`.

Kết quả được phản hồi về Popup dưới dạng JSON thành công, cập nhật trạng thái `calibrated_ok` trong phiên onboarding. Các nhánh thay thế trong biểu đồ thể hiện trường hợp webcam không khả dụng, không phát hiện khuôn mặt, người dùng hủy bằng phím ESC hoặc lỗi từ phía server. Profile sau khi lưu được sử dụng cho các phiên theo dõi ánh mắt tiếp theo mà không cần hiệu chuẩn lại toàn bộ quy trình.

---

## Phụ lục — Bảng tra cứu hàm

| Thành phần | Hàm / endpoint | File |
|------------|----------------|------|
| Popup (onboarding) | `executeOnboardingStep()` → `postJson('/tracking/step/calibrate')` | `popup.js` |
| Popup (tab riêng) | `handleCalibrate()` → `POST /profile/calibrate` | `popup.js` |
| Route onboarding | `step_calibrate()` | `routes/tracking.py` |
| Route độc lập | `calibrate()` | `routes/profile.py` |
| Orchestrator | `run_calibration()`, `save_profile()`, `mark_calibrated_ok()` | `gaze_loop.py` |
| Calibrate 9p | `run_9_point_calibration()` | `calibration/nine_point.py` |
| Countdown mặt | `wait_for_face_and_countdown()` | `calibration/common.py` |
| Vòng lặp 9 điểm | `_pulse_and_capture()` | `calibration/common.py` |
| Lưới điểm | `compute_grid_points()` | `calibration/common.py` |
| Feature + blink | `extract_features()` | `gaze.py` |
| Train | `train(X, y)` | `gaze.py` → `BaseModel.train()` |
| Lưu file | `save_model(path)` | `gaze.py` → `BaseModel.save()` |
| Mở webcam | `open_camera(index)` | `utils/video.py` |

---

*Tài liệu phục vụ Chương Thiết kế / Biểu đồ tuần tự UML — Đồ án EyeTrax (Hiệu chuẩn 9 điểm).*
