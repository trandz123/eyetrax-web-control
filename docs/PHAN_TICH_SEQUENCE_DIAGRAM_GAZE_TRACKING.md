# Phân tích Sequence Diagram — Ước lượng điểm nhìn và điều khiển trình duyệt

**Mục đích:** Chuẩn bị dữ liệu đầu vào để vẽ biểu đồ tuần tự UML (StarUML / PlantUML) cho luồng gaze realtime trong báo cáo đồ án.  
**Phạm vi:** GazeLoop, Webcam, GazeEstimator, Smoother, WebSocket `/gaze`, ServiceWorker, GazeOverlay, DOM.  
**Loại trừ:** Desktop Controller (không tồn tại trong source).  
**Ngày phân tích:** 05/06/2026

---

## 1. Tổng quan quy trình ước lượng điểm nhìn và điều khiển trình duyệt

Sau khi người dùng hoàn tất onboarding và gọi `POST /tracking/finish`, hệ thống chạy vòng lặp realtime ~30 fps từ webcam đến tương tác DOM trong Chrome.

| Bước | Mô tả (theo source code) |
|------|--------------------------|
| **Bắt đầu tracking** | `GazeLoop.finish_tracking()` → `prepare_smoother()` → `start(event_loop)` — khởi động daemon thread `_run` |
| **Mở webcam** | Trong `_run()`: `cap = open_camera(self._settings.gaze.camera_index)` |
| **Đọc frame** | `for frame in iter_frames(cap)` — generator vô hạn; nếu `cap.read()` fail thì `continue` (bỏ qua frame) |
| **Trích xuất đặc trưng** | `GazeEstimator.extract_features(frame)` — MediaPipe Face Landmarker → landmark mắt chuẩn hóa + yaw/pitch/roll; EAR blink detection |
| **Dự đoán gaze** | Nếu `features is not None and not blink`: `predict(np.array([features]))` → `(x_raw, y_raw)` qua `RidgeModel` (mặc định) |
| **Làm mượt** | `self._smoother.step(x_raw, y_raw)` — mặc định `KalmanEMASmoother` (`filter: "kalman_ema"` trong config) |
| **Tạo JSON** | `{"type":"gaze","x":int,"y":int,"blink":bool,"fps":float,"ts":float}` |
| **Broadcast** | `_broadcast(payload)` → `asyncio.Queue` của mỗi WebSocket subscriber |
| **WebSocket** | `gaze_ws()` — `q.get()` → `websocket.send_json(payload)`; timeout 5s → gửi `{"type":"ping"}` |
| **ServiceWorker** | `ws.onmessage` → `handleGaze(msg)` → `chrome.tabs.query({active:true})` → `sendToTab()` |
| **GazeOverlay** | `showGaze(gaze)` → `toViewport()` → hiển thị chấm → `runHitTest()` (debounce 80ms) |
| **Click/scroll** | Khi `gaze.blink === true` và `!wasBlinking` → `onBlinkAction()` → scroll (vùng trên/dưới) hoặc click (vùng giữa) |

### Sơ đồ luồng tóm tắt

```
Webcam → GazeLoop._run()
  → GazeEstimator.extract_features / predict
  → KalmanEMASmoother.step
  → _broadcast → asyncio.Queue
  → WebSocket /gaze → send_json
  → ServiceWorker.handleGaze
  → GazeOverlay.showGaze
  → [blink] onBlinkAction → DOM click/scroll
```

---

## 2. Các lifeline đề xuất (9 lifeline)

| Lifeline | Vai trò | File / source | Đưa vào biểu đồ? |
|----------|---------|---------------|------------------|
| **User** | Nhìn màn hình, nháy mắt để click/scroll | — | **Có** — actor kích hoạt blink |
| **Webcam** | Cung cấp frame video | `eyetrax/utils/video.py` (`open_camera`, `iter_frames`) | **Có** — thiết bị đầu vào |
| **GazeLoop** | Thread `_run`, broadcast gaze, lifecycle stream | `src/eyetrax_service/gaze_loop.py` | **Có** — orchestrator backend |
| **GazeEstimator** | `extract_features`, `predict`; chứa `BaseModel` | `src/eyetrax/gaze.py` | **Có** — CV + ML (gộp RidgeModel bên trong) |
| **KalmanEMASmoother** | `step(x_raw, y_raw)` làm mượt tọa độ | `src/eyetrax/filters/kalman_ema.py` | **Có** — filter mặc định |
| **WebSocketService** | Endpoint `WS /gaze`, push JSON | `src/eyetrax_service/routes/websocket.py` (`gaze_ws`) | **Có** — tầng truyền thông |
| **ServiceWorker** | WS client, relay tới tab active | `chrome-extension/background/service_worker.js` | **Có** — cầu nối Extension |
| **GazeOverlay** | Overlay, hit-test, blink-click/scroll | `chrome-extension/content/gaze_overlay.js` | **Có** — interaction layer |
| **BrowserDOM** | `elementFromPoint`, `click()`, `scrollBy` | DOM API trong content script | **Có** — đích tương tác |

### Không đưa vào biểu đồ (gộp hoặc loại)

| Thành phần | Lý do |
|------------|--------|
| **RidgeModel / BaseModel** | Gọi nội bộ qua `GazeEstimator.predict()` — không cần lifeline riêng |
| **PopupExtension** | Không tham gia vòng lặp realtime (chỉ `RECONNECT` lúc bắt đầu) |
| **MediaPipe / OpenCV / sklearn** | Thư viện ngoài |
| **Desktop Controller** | Không tồn tại |

---

## 3. Thứ tự message trong quy trình realtime

### Giai đoạn A — Khởi động stream (một lần, trước vòng lặp)

---

**STT 1**  
- **Sender:** GazeLoop  
- **Receiver:** GazeLoop  
- **Message:** `finish_tracking(event_loop)` → `prepare_smoother()` → `start(event_loop)`  
- **Loại:** sync  
- **Mục đích:** Chuẩn bị smoother và bật background thread  
- **Điều kiện:** `ready_for_tracking`, `model_loaded`, `phase` sẽ → `TRACKING`

---

**STT 2**  
- **Sender:** GazeLoop  
- **Receiver:** GazeLoop  
- **Message:** `threading.Thread(target=self._run).start()`  
- **Loại:** async (thread)  
- **Mục đích:** Chạy vòng lặp gaze song song event loop FastAPI  
- **Điều kiện:** `phase == TRACKING`, `model_loaded`

---

**STT 3**  
- **Sender:** GazeLoop  
- **Receiver:** Webcam  
- **Message:** `open_camera(camera_index)`  
- **Loại:** sync  
- **Mục đích:** Mở webcam trong `_run()`  
- **Điều kiện:** Đầu `_run()`

---

**STT 4**  
- **Sender:** ServiceWorker  
- **Receiver:** WebSocketService  
- **Message:** `new WebSocket('ws://127.0.0.1:8765/gaze')`  
- **Loại:** async  
- **Mục đích:** Kết nối WS sau `RECONNECT` từ Popup (sau `finish`)  
- **Điều kiện:** `gaze_loop.is_running() == true` — nếu không → server gửi error và đóng WS

---

**STT 5**  
- **Sender:** WebSocketService  
- **Receiver:** GazeLoop  
- **Message:** `gaze_loop.subscribe()` → `asyncio.Queue(maxsize=10)`  
- **Loại:** sync  
- **Mục đích:** Đăng ký nhận broadcast  
- **Điều kiện:** WS `accept()` thành công

---

### Giai đoạn B — Vòng lặp realtime (mỗi frame)

---

**STT 6**  
- **Sender:** GazeLoop  
- **Receiver:** Webcam  
- **Message:** `iter_frames(cap)` → `cap.read()`  
- **Loại:** sync (return frame)  
- **Mục đích:** Đọc frame tiếp theo  
- **Điều kiện:** `not _stop_event.is_set()`; nếu `ok=false` → bỏ qua, đọc frame kế

---

**STT 7**  
- **Sender:** GazeLoop  
- **Receiver:** GazeEstimator  
- **Message:** `extract_features(frame)`  
- **Loại:** sync  
- **Mục đích:** Landmark + blink detection  
- **Điều kiện:** Mỗi frame

---

**STT 8**  
- **Sender:** GazeEstimator  
- **Receiver:** GazeLoop  
- **Message:** return `(features, blink_detected)`  
- **Loại:** return  
- **Mục đích:** Kết quả trích xuất  
- **Điều kiện:** `features=None` nếu không có mặt

---

**STT 9** (nhánh gaze hợp lệ)  
- **Sender:** GazeLoop  
- **Receiver:** GazeEstimator  
- **Message:** `predict(np.array([features]))`  
- **Loại:** sync  
- **Mục đích:** Dự đoán tọa độ màn hình `(x_raw, y_raw)`  
- **Điều kiện:** `features is not None and not blink`

---

**STT 10**  
- **Sender:** GazeLoop  
- **Receiver:** KalmanEMASmoother  
- **Message:** `step(x_raw, y_raw)`  
- **Loại:** sync  
- **Mục đích:** Kalman + EMA → `(x, y)` làm mượt  
- **Điều kiện:** Sau predict thành công

---

**STT 11**  
- **Sender:** KalmanEMASmoother  
- **Receiver:** GazeLoop  
- **Message:** return `(x, y)`  
- **Loại:** return  
- **Mục đích:** Tọa độ đã smooth  
- **Điều kiện:** —

---

**STT 12**  
- **Sender:** GazeLoop  
- **Receiver:** GazeLoop  
- **Message:** Tạo `payload = {type:"gaze", x, y, blink:false, fps, ts}`  
- **Loại:** sync (nội bộ)  
- **Mục đích:** Chuẩn hóa dữ liệu gửi đi  
- **Điều kiện:** Gaze hợp lệ; hoặc `{x:0,y:0,blink:true}` nếu không hợp lệ/blink

---

**STT 13**  
- **Sender:** GazeLoop  
- **Receiver:** WebSocketService  
- **Message:** `_broadcast(payload)` → `q.put_nowait(payload)`  
- **Loại:** async (`run_coroutine_threadsafe`)  
- **Mục đích:** Push vào queue subscriber  
- **Điều kiện:** Có subscriber; queue full → bỏ frame

---

**STT 14**  
- **Sender:** WebSocketService  
- **Receiver:** ServiceWorker  
- **Message:** `websocket.send_json(payload)`  
- **Loại:** async  
- **Mục đích:** Server push JSON qua WS  
- **Điều kiện:** `await q.get()` thành công

---

**STT 15**  
- **Sender:** ServiceWorker  
- **Receiver:** ServiceWorker  
- **Message:** `ws.onmessage` → `JSON.parse(data)` → `handleGaze(msg)`  
- **Loại:** async (event)  
- **Mục đích:** Nhận gaze từ server  
- **Điều kiện:** `msg.type === 'gaze'`

---

**STT 16**  
- **Sender:** ServiceWorker  
- **Receiver:** GazeOverlay  
- **Message:** `chrome.tabs.sendMessage(tabId, {type:'EYETRAX_GAZE', gaze})`  
- **Loại:** async  
- **Mục đích:** Chuyển gaze tới tab active  
- **Điều kiện:** Tab không phải `chrome://`; fallback `injectAndSend` nếu chưa inject

---

**STT 17**  
- **Sender:** GazeOverlay  
- **Receiver:** GazeOverlay  
- **Message:** `showGaze(gaze)`  
- **Loại:** sync  
- **Mục đích:** Entry point xử lý frame gaze trên trang  
- **Điều kiện:** Mỗi message `EYETRAX_GAZE`

---

**STT 18** (không blink)  
- **Sender:** GazeOverlay  
- **Receiver:** GazeOverlay  
- **Message:** `toViewport(gaze.x, gaze.y)`  
- **Loại:** sync  
- **Mục đích:** Chuyển tọa độ màn hình → viewport  
- **Điều kiện:** `gaze.blink === false`

---

**STT 19**  
- **Sender:** GazeOverlay  
- **Receiver:** GazeOverlay  
- **Message:** Cập nhật `#eyetrax-gaze-dot`, `#eyetrax-gaze-fps`  
- **Loại:** sync (DOM)  
- **Mục đích:** Hiển thị điểm nhìn  
- **Điều kiện:** Không blink

---

**STT 20**  
- **Sender:** GazeOverlay  
- **Receiver:** GazeOverlay  
- **Message:** `setTimeout(runHitTest, 80ms)`  
- **Loại:** async (debounce)  
- **Mục đích:** Hit-test phần tử DOM  
- **Điều kiện:** Không blink

---

**STT 21**  
- **Sender:** GazeOverlay  
- **Receiver:** BrowserDOM  
- **Message:** `elementFromPoint(vx, vy)` → `findInteractive(el)`  
- **Loại:** sync  
- **Mục đích:** Tìm phần tử tương tác  
- **Điều kiện:** Zone = center, `scrollEnabled` hoặc zone center

---

**STT 22**  
- **Sender:** GazeOverlay  
- **Receiver:** BrowserDOM  
- **Message:** `classList.add('eyetrax-focus')` trên `lastHighlighted`  
- **Loại:** sync  
- **Mục đích:** Highlight phần tử  
- **Điều kiện:** Tìm thấy interactive element

---

**STT 23** (blink)  
- **Sender:** GazeOverlay  
- **Receiver:** GazeOverlay  
- **Message:** `onBlinkAction()` (chỉ khi `!wasBlinking`)  
- **Loại:** sync  
- **Mục đích:** Xử lý click hoặc scroll  
- **Điều kiện:** `gaze.blink === true`

---

**STT 24a** (scroll)  
- **Sender:** GazeOverlay  
- **Receiver:** BrowserDOM  
- **Message:** `performScroll(zone)` → `scrollBy({top: delta})`  
- **Loại:** sync  
- **Mục đích:** Cuộn trang lên/xuống  
- **Điều kiện:** Zone top/bottom, `scrollEnabled`, `canScroll()` (cooldown 500ms)

---

**STT 24b** (click)  
- **Sender:** GazeOverlay  
- **Receiver:** BrowserDOM  
- **Message:** `activateTarget(lastHighlighted)` → `el.click()` hoặc `MouseEvent`  
- **Loại:** sync  
- **Mục đích:** Kích hoạt click phần tử  
- **Điều kiện:** Zone center, `lastHighlighted`, `canClick()` (cooldown 500ms)

---

## 4. Vòng lặp realtime (UML `loop`)

### Fragment: `loop [Trong khi tracking đang chạy]`

**Điều kiện:** `GazeLoop.is_running() == true` và `not _stop_event.is_set()`

| STT | Sender | Receiver | Message |
|-----|--------|----------|---------|
| L1 | GazeLoop | Webcam | `iter_frames` → `cap.read()` → frame |
| L2 | GazeLoop | GazeEstimator | `extract_features(frame)` |
| L3 | GazeEstimator | GazeLoop | `(features, blink)` |
| L4a | GazeLoop | GazeEstimator | `predict([features])` → `(x_raw, y_raw)` |
| L4b | GazeLoop | KalmanEMASmoother | `step(x_raw, y_raw)` → `(x, y)` |
| L4c | GazeLoop | GazeLoop | `payload {blink:false, x, y, fps, ts}` |
| L5 | GazeLoop | WebSocketService | `_broadcast(payload)` |
| L6 | WebSocketService | ServiceWorker | `send_json(payload)` |
| L7 | ServiceWorker | GazeOverlay | `{type:'EYETRAX_GAZE', gaze}` |
| L8 | GazeOverlay | GazeOverlay | `showGaze(gaze)` |
| L9 | GazeOverlay | GazeOverlay | `toViewport()` + cập nhật dot |
| L10 | GazeOverlay | BrowserDOM | `runHitTest()` → highlight (nếu center) |

**Nhánh blink trong cùng loop (khi payload.blink=true):**

| Sender | Receiver | Message |
|--------|----------|---------|
| GazeOverlay | GazeOverlay | `onBlinkAction()` |
| GazeOverlay | BrowserDOM | `performScroll()` hoặc `activateTarget()` |

**Kết thúc loop:** `stop_stream()` set `_stop_event` → `_run` break → `cap.release()`

---

## 5. Các nhánh điều kiện `alt`

### alt 1 — Không đọc được frame webcam

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `iter_frames`: `cap.read()` return `ok=false` |
| **Message** | `continue` — bỏ qua frame, đọc tiếp |
| **Kết quả UI** | Không gửi frame mới; overlay giữ vị trí cũ đến frame kế |

---

### alt 2 — Không phát hiện khuôn mặt / feature không hợp lệ

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `features is None` hoặc `blink_detected == true` (trong nhánh predict) |
| **Message** | Payload `{x:0, y:0, blink:true, fps, ts}` — **không** gọi `predict`/`smoother` |
| **Kết quả UI** | `showGaze`: nhánh blink → có thể trigger `onBlinkAction`; chấm gaze ẩn sau 200ms |

---

### alt 3 — Phát hiện blink (trong payload)

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `gaze.blink === true` trong `showGaze()` |
| **Message** | Nếu `!wasBlinking` → `onBlinkAction()`; set `wasBlinking=true` |
| **Kết quả UI** | Chấm gaze class `eyetrax-blink`, ẩn FPS |

---

### alt 4 — Tọa độ gaze hợp lệ (không blink)

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `features OK` và `blink:false` trong payload |
| **Message** | predict → smoother → hiển thị dot tại `toViewport(x,y)` |
| **Kết quả UI** | Chấm gaze di chuyển theo ánh mắt, nhãn FPS |

---

### alt 5 — Vị trí gaze thuộc vùng scroll trên

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `getScrollZone(vy) === 'top'` (y < 10% innerHeight) **và** blink |
| **Message** | `performScroll('top')` → `scrollBy(-scrollStepPx)` |
| **Kết quả UI** | Toast 「↑ Cuộn lên」; không highlight phần tử |

---

### alt 6 — Vị trí gaze thuộc vùng scroll dưới

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `getScrollZone(vy) === 'bottom'` **và** blink |
| **Message** | `performScroll('bottom')` → `scrollBy(+scrollStepPx)` |
| **Kết quả UI** | Toast 「↓ Cuộn xuống」 |

---

### alt 7 — Vùng giữa + có phần tử DOM tương tác + blink

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | Zone `center`, `lastHighlighted != null`, blink, `canClick()` |
| **Message** | `activateTarget(el)` → `focus()` + `click()` |
| **Kết quả UI** | Phần tử được kích hoạt; hiệu ứng `eyetrax-dwell-active` (CSS animation, không phải dwell timer) |

---

### alt 8 — Không có phần tử tương tác

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `findInteractive(el) === null` hoặc blink nhưng `lastHighlighted === null` |
| **Message** | `clearHighlight()`; `onBlinkAction` không click |
| **Kết quả UI** | Chỉ hiển thị chấm gaze, không có hành động click |

---

### alt 9 — WebSocket bị ngắt kết nối

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `ws.onclose` / `ws.onerror` |
| **Message** | `onDisconnected()` → `scheduleReconnect()` nếu `autoReconnect=true` |
| **Kết quả UI** | Badge Extension đổi trạng thái; overlay không nhận frame mới; reconnect exponential backoff 2s–30s |

---

### alt 10 — Tracking dừng

| Hạng mục | Nội dung |
|----------|----------|
| **Điều kiện** | `POST /tracking/stop` hoặc `STOP_TRACKING` message |
| **Message** | `stop_stream()`; ServiceWorker `disconnect(true)`; `EYETRAX_STOP` → `hideOverlay()` |
| **Kết quả UI** | Chấm gaze ẩn, highlight xóa, WS đóng |

---

## 6. Cơ chế click/scroll thực tế trong source code

| Câu hỏi | Kết quả kiểm tra source |
|---------|-------------------------|
| **Blink-click hay dwell-click?** | **Blink-click** — click chỉ khi `gaze.blink === true` trong `showGaze()` |
| **Message phát hiện blink?** | Backend: EAR trong `extract_features()` → payload `blink:true`. Frontend: `if (gaze.blink)` trong `showGaze()` |
| **Blink ở vùng giữa → click?** | `onBlinkAction()` → zone `center` → `activateTarget(lastHighlighted)` |
| **Blink ở vùng trên/dưới → scroll?** | `onBlinkAction()` → `performScroll(zone)` nếu `scrollEnabled && zone !== 'center'` |
| **Tìm phần tử DOM?** | `document.elementFromPoint(vx, vy)` trong `runHitTest()` |
| **Tìm interactive?** | `findInteractive(el)` — `closest('a, button, input, ...')` |
| **Highlight?** | `target.classList.add('eyetrax-focus')` trong `runHitTest()` |
| **Kích hoạt click?** | `activateTarget()` — `el.click()` hoặc dispatch `MouseEvent` |
| **Scroll?** | `performScroll()` — `findScrollableAt()` hoặc `window.scrollBy()` |
| **Cooldown?** | **Có:** `CLICK_COOLDOWN_MS = 500`, `scrollCooldownMs = 500` (default) |
| **`dwellTimeMs` dùng trong content script?** | **Không** — grep `chrome-extension/content/` không có `dwellTimeMs`, `clickEnabled`, `showGazeDot`. Chỉ có trong `popup.js` UI |

### Phân vùng màn hình (scroll zones)

- `zoneHeightRatio = 0.1` (10% chiều cao viewport)
- `y < band` → **top**; `y > h - band` → **bottom**; còn lại → **center**
- Ở vùng top/bottom: `runHitTest` **không** highlight — chỉ chờ blink để scroll

---

## 7. Dữ liệu JSON gaze qua WebSocket

### Payload gaze (mỗi frame)

| Trường | Kiểu | Ý nghĩa |
|--------|------|---------|
| **type** | `string` | Luôn `"gaze"` cho frame tracking |
| **x** | `int` | Tọa độ ngang màn hình (pixel), đã smooth; `0` khi blink/không hợp lệ |
| **y** | `int` | Tọa độ dọc màn hình (pixel), đã smooth; `0` khi blink/không hợp lệ |
| **blink** | `bool` | `true` nếu không có feature hợp lệ hoặc phát hiện nháy mắt (EAR) |
| **fps** | `float` | FPS ước lượng từ khoảng thời gian giữa 2 frame (`round(..., 1)`) |
| **ts** | `float` | Unix timestamp (`time.time()`) tại thời điểm tạo payload |

**Nguồn định nghĩa:** `gaze_loop.py` `_run()` và docstring `routes/websocket.py`.

### Payload phụ (không phải gaze frame)

| Trường | Ý nghĩa |
|--------|---------|
| `{"type":"ping"}` | Server gửi khi queue timeout 5s — giữ kết nối WS |
| `{"type":"error","message":"..."}` | Khi connect WS nhưng stream chưa chạy |

### Message Extension nội bộ

```javascript
{ type: 'EYETRAX_GAZE', gaze: { type, x, y, blink, fps, ts } }
```

---

## 8. Đề xuất Sequence Diagram mức báo cáo đồ án

### Phạm vi

- **9 lifeline:** User, Webcam, GazeLoop, GazeEstimator, KalmanEMASmoother, WebSocketService, ServiceWorker, GazeOverlay, BrowserDOM
- **Bỏ qua:** Popup (chỉ note RECONNECT lúc đầu), RidgeModel riêng, MediaPipe
- **Có:** `loop` realtime, `alt` gaze hợp lệ / blink / scroll / click / không tương tác
- **Gộp:** `predict` nội bộ GazeEstimator (không lifeline RidgeModel)

### Cấu trúc biểu đồ

1. **Khởi tạo** (tùy chọn, gọn): `start()` → mở webcam; WS connect + subscribe  
2. **loop** mỗi frame: read → extract → [alt hợp lệ: predict+smooth | không: blink payload] → broadcast → WS → SW → Overlay  
3. **Trong Overlay:** [alt blink: scroll top/bottom | click center | không action]  
4. **alt** WS disconnect / stop tracking (note ngắn)

---

## 9. PlantUML Sequence Diagram

```plantuml
@startuml EyeTrax_Sequence_GazeTracking
title Biểu đồ tuần tự quá trình ước lượng điểm nhìn và điều khiển trình duyệt

skinparam shadowing false
skinparam monochrome true
skinparam defaultFontSize 11
skinparam sequenceMessageAlign center

actor User
participant "Webcam" as Cam
participant "GazeLoop" as Loop
participant "GazeEstimator" as Est
participant "KalmanEMASmoother" as Smooth
participant "WebSocketService\n/gaze" as WS
participant "ServiceWorker" as SW
participant "GazeOverlay" as Overlay
participant "BrowserDOM" as DOM

== Khởi động stream ==
Loop -> Loop : start()\nphase = TRACKING
Loop -> Cam : open_camera(camera_index)
activate Loop

SW -> WS : WebSocket connect\nws://127.0.0.1:8765/gaze
WS -> Loop : subscribe() → Queue
WS --> SW : connection accepted

== Vòng lặp realtime ==

loop [Trong khi tracking đang chạy]

  Loop -> Cam : iter_frames()\ncap.read()
  Cam --> Loop : frame

  Loop -> Est : extract_features(frame)
  activate Est
  Est --> Loop : features, blink_detected
  deactivate Est

  alt Không có mặt hoặc đang blink
    Loop -> Loop : payload\n{x:0, y:0, blink:true, fps, ts}
  else Gaze hợp lệ
    Loop -> Est : predict([features])
    Est --> Loop : (x_raw, y_raw)
    Loop -> Smooth : step(x_raw, y_raw)
    activate Smooth
    Smooth --> Loop : (x, y)
    deactivate Smooth
    Loop -> Loop : payload\n{x, y, blink:false, fps, ts}
  end

  Loop -> WS : _broadcast(payload)
  WS -> SW : send_json(payload)
  SW -> SW : handleGaze(gaze)
  SW -> Overlay : EYETRAX_GAZE\n{type, x, y, blink, fps, ts}
  activate Overlay

  Overlay -> Overlay : showGaze(gaze)

  alt Phát hiện blink (gaze.blink = true)
    Overlay -> Overlay : onBlinkAction()\n(chỉ lần đầu wasBlinking)

    alt Vùng trên hoặc dưới (scroll zone)
      Overlay -> DOM : performScroll(zone)\nscrollBy(±scrollStepPx)
      DOM --> User : Trang cuộn lên/xuống
    else Vùng giữa (center zone)
      alt Có phần tử tương tác (lastHighlighted)
        Overlay -> DOM : activateTarget(el)\nfocus() + click()
        DOM --> User : Phần tử được kích hoạt
      else Không có phần tử tương tác
        Overlay -> Overlay : Không thực hiện click
      end
    end

  else Gaze hợp lệ (blink = false)
    Overlay -> Overlay : toViewport(x, y)
    Overlay -> Overlay : Hiển thị chấm gaze + FPS
    Overlay -> DOM : runHitTest(vx, vy)\n[debounce 80ms]
    DOM --> Overlay : elementFromPoint()
    Overlay -> DOM : findInteractive()\n→ highlight eyetrax-focus
    Overlay --> User : Hiển thị điểm nhìn\ntrên trang web
  end

  deactivate Overlay

end

== Dừng tracking (tùy chọn) ==
note over Loop, SW
  POST /tracking/stop → stop_stream()
  STOP_TRACKING → disconnect()
  EYETRAX_STOP → hideOverlay()
end note

@enduml
```

---

## 10. Mô tả đưa vào Word

Biểu đồ tuần tự mô tả quy trình ước lượng điểm nhìn và điều khiển trình duyệt của hệ thống EyeTrax khi chế độ tracking đang hoạt động. Backend `GazeLoop` liên tục đọc từng khung hình từ webcam thông qua vòng lặp `_run()`, sau đó `GazeEstimator` trích xuất đặc trưng vùng mắt và khuôn mặt bằng MediaPipe, đồng thời phát hiện nháy mắt qua chỉ số EAR. Nếu dữ liệu hợp lệ, mô hình hồi quy dự đoán tọa độ gaze trên màn hình và bộ lọc `KalmanEMASmoother` làm mượt kết quả trước khi đóng gói thành JSON.

Dữ liệu gaze được broadcast qua hàng đợi asyncio tới endpoint WebSocket `/gaze`, nơi server push JSON tới Chrome Extension. Service Worker nhận message, chuyển tiếp tới content script `GazeOverlay` trên tab đang active. GazeOverlay chuyển tọa độ màn hình sang viewport, hiển thị chấm nhìn và xác định phần tử DOM tại vị trí gaze bằng `elementFromPoint`. Khi người dùng nháy mắt, hệ thống thực hiện cuộn trang nếu gaze nằm ở vùng trên hoặc dưới (10% chiều cao), hoặc kích hoạt click phần tử đang được highlight nếu gaze ở vùng giữa. Các nhánh thay thế trong biểu đồ thể hiện trường hợp mất khuôn mặt, payload blink, không có phần tử tương tác hoặc dừng tracking.

---

## Phụ lục — Bảng tra cứu hàm

| Hàm | File | Vai trò |
|-----|------|---------|
| `finish_tracking()` / `start()` | `gaze_loop.py` | Bật stream |
| `_run()` | `gaze_loop.py` | Vòng lặp chính |
| `open_camera()` / `iter_frames()` | `utils/video.py` | Webcam |
| `extract_features()` | `gaze.py` | Feature + blink |
| `predict()` | `gaze.py` → `BaseModel` | Tọa độ gaze |
| `step()` | `kalman_ema.py` | Smooth |
| `_broadcast()` | `gaze_loop.py` | Pub/sub |
| `gaze_ws()` | `routes/websocket.py` | WS endpoint |
| `handleGaze()` / `sendToTab()` | `service_worker.js` | Relay |
| `showGaze()` | `gaze_overlay.js` | Entry overlay |
| `toViewport()` | `gaze_overlay.js` | Chuyển tọa độ |
| `runHitTest()` | `gaze_overlay.js` | Hit-test DOM |
| `onBlinkAction()` | `gaze_overlay.js` | Click/scroll |
| `activateTarget()` | `gaze_overlay.js` | Click |
| `performScroll()` | `gaze_overlay.js` | Scroll |
| `findInteractive()` | `gaze_overlay.js` | Tìm phần tử |
| `stop_tracking()` / `hideOverlay()` | `gaze_loop.py` / `gaze_overlay.js` | Dừng |

---

*Tài liệu phục vụ Chương Thiết kế / Biểu đồ tuần tự UML — Đồ án EyeTrax (Gaze tracking & điều khiển trình duyệt).*
