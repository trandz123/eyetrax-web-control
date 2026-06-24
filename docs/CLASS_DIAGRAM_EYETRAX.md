# Biểu đồ lớp (Class Diagram) — EyeTrax

**Phạm vi:** Chrome Extension + Python Gaze Service + Core `eyetrax`  
**Loại trừ:** Desktop Windows, Desktop Controller, `eyetrax-demo`, `eyetrax-virtualcam`, điều khiển chuột toàn hệ điều hành.

**Phong cách tham chiếu:** UML 3 ngăn (Tên lớp | Thuộc tính | Phương thức), nền trắng–đen, quan hệ Composition (◆) và Inheritance (△ Extends), gọn như StarUML.

---

## 1. Sơ đồ tổng quan (bố cục giống mẫu thư viện)

Lớp trung tâm đặt **phía trên**: `EyeTrax Gaze Service` (FastAPI + `GazeLoop`).  
Các thành phần con nối bằng **Composition**; nhánh ML và Filter dùng **Extends**.

```
                    ┌─────────────────────────────┐
                    │   EyeTrax Gaze Service      │
                    │  (FastAPI + GazeLoop)       │
                    └──────────┬──────────────────┘
           ◆─────────┼─────────◆─────────┼─────────◆
              ┌──────┴──────┐     ┌──────┴──────┐     ┌──────────────┐
              │  Settings   │     │ SessionInfo │     │ GazeEstimator│
              └─────────────┘     └─────────────┘     └──────┬───────┘
                                                             │
                    ┌────────────────────────────────────────┼────────────┐
                    │                                        │            │
              ┌─────▼─────┐                          ┌───────▼──────┐  ┌─▼────────────┐
              │ BaseModel │◄──── Extends ────────────│  RidgeModel  │  │ BaseSmoother │
              └───────────┘                          └──────────────┘  └───┬──────────┘
                                                                             │ Extends
                                                                    ┌────────▼─────────┐
                                                                    │KalmanEMASmoother │
                                                                    └──────────────────┘

     Chrome Extension (phía dưới / bên phải — Dependency ──► Service)
     ┌─────────────────┐      ┌──────────────────┐      ┌─────────────┐
     │ PopupExtension  │      │  ServiceWorker   │─────►│ GazeOverlay │
     └────────┬────────┘      └────────┬─────────┘      └─────────────┘
              └──────── HTTP/WS ───────┘
```

---

## 2. Chi tiết từng lớp (3 ngăn — dùng khi vẽ tay / StarUML)

### EyeTrax Gaze Service

| Thuộc tính | Phương thức |
|------------|-------------|
| `gaze_loop: GazeLoop` | `GET /health()` |
| `settings: Settings` | `POST /tracking/*()` |
| | `WS /gaze()` |
| | `POST /profile/*()` |

*Vai trò:* Lớp “quản lý” trung tâm — nhận request từ Extension, ủy quyền cho `GazeLoop`.

---

### GazeLoop

| Thuộc tính | Phương thức |
|------------|-------------|
| `_settings: Settings` | `begin_tracking_session(profile)` |
| `_estimator: GazeEstimator` | `run_calibration(method)` |
| `_smoother: BaseSmoother` | `load_profile(name)` |
| `session: SessionInfo` | `save_profile(name)` |
| `model_loaded: bool` | `finish_tracking(loop)` |
| `active_profile: string` | `start(event_loop)` |
| | `stop_tracking()` |
| | `_run()` |

*Vai trò:* Vòng webcam → features → predict → smoother → broadcast WebSocket.

---

### Settings

| Thuộc tính | Phương thức |
|------------|-------------|
| `service: ServiceSettings` | `load(path): Settings` |
| `gaze: GazeSettings` | `model_file(name): Path` |
| `profile: ProfileSettings` | `models_path(): Path` |

*File:* `src/eyetrax_service/config.py`

---

### SessionInfo

| Thuộc tính | Phương thức |
|------------|-------------|
| `phase: TrackingPhase` | *(qua `SetupProgress`)* |
| `mode: string` | `ready_for_tracking(first_time): bool` |
| `setup: SetupProgress` | `to_dict(): dict` |
| `accuracy_mae_px: float` | |
| `last_message: string` | |

*File:* `src/eyetrax_service/session.py`

---

### GazeEstimator

| Thuộc tính | Phương thức |
|------------|-------------|
| `model: BaseModel` | `extract_features(image)` |
| `_face_landmarker` | `train(X, y)` |
| `_ear_history: deque` | `predict(X)` |
| | `load_model(path)` |
| | `save_model(path)` |

*File:* `src/eyetrax/gaze.py`

---

### BaseModel *(abstract)*

| Thuộc tính | Phương thức |
|------------|-------------|
| `scaler: StandardScaler` | `train(X, y)` |
| `variable_scaling` | `predict(X)` |
| | `save(path)` |
| | `load(path): BaseModel` |

*File:* `src/eyetrax/models/base.py`

---

### RidgeModel

| Thuộc tính | Phương thức |
|------------|-------------|
| `model: Ridge` | `_native_train(X, y)` |
| `alpha: float` | `_native_predict(X)` |

*Extends:* `BaseModel`  
*File:* `src/eyetrax/models/ridge.py`

---

### BaseSmoother *(abstract)*

| Thuộc tính | Phương thức |
|------------|-------------|
| `debug: dict` | `step(x, y): Tuple[int,int]` |

*File:* `src/eyetrax/filters/base.py`

---

### KalmanEMASmoother

| Thuộc tính | Phương thức |
|------------|-------------|
| `ema_alpha: float` | `step(x, y)` |
| `kf: KalmanFilter` | `tune(estimator, camera_index)` |
| `ema_x, ema_y: float` | |

*Extends:* `KalmanSmoother` → `BaseSmoother`  
*File:* `src/eyetrax/filters/kalman_ema.py`  
*Mặc định config:* `filter: "kalman_ema"`

---

### Calibration9P <<module>>

| Thuộc tính | Phương thức |
|------------|-------------|
| — | `run_9_point_calibration(estimator, camera_index)` |

*File:* `src/eyetrax/calibration/nine_point.py`  
*Quan hệ:* Dependency → `GazeEstimator.train()`

---

### PopupExtension <<extension>>

| Thuộc tính | Phương thức |
|------------|-------------|
| `state: object` | `postJson(path, body)` |
| `serverConnected: bool` | `handleStartTracking()` |
| `phase, setup` | `finishTracking()` |
| | `fetchHealth()` |

*File:* `chrome-extension/popup/popup.js`

---

### ServiceWorker <<extension>>

| Thuộc tính | Phương thức |
|------------|-------------|
| `ws: WebSocket` | `connect()` |
| `connectionStatus: string` | `handleGaze(msg)` |
| `autoReconnect: bool` | `disconnect()` |
| | `sendToTab(tabId, gaze)` |

*File:* `chrome-extension/background/service_worker.js`

---

### GazeOverlay <<extension>>

| Thuộc tính | Phương thức |
|------------|-------------|
| `settings: object` | `showGaze(gaze)` |
| `lastGazeVp: {x,y}` | `runHitTest(vx, vy)` |
| `lastHighlighted: Element` | `onBlinkAction()` |

*File:* `chrome-extension/content/gaze_overlay.js`  
*Lưu ý:* Chỉ tương tác DOM trong tab (click/scroll), không điều khiển chuột OS.

---

## 3. Quan hệ UML (tóm tắt)

| Nguồn | Quan hệ | Đích | Ghi chú |
|-------|---------|------|---------|
| EyeTrax Gaze Service | Composition ◆ | GazeLoop | `app.state.gaze_loop` |
| GazeLoop | Composition ◆ | Settings | 1—1 |
| GazeLoop | Composition ◆ | SessionInfo | 1—1 |
| GazeLoop | Composition ◆ | GazeEstimator | 0..1 khi chưa khởi tạo |
| GazeLoop | Composition ◆ | BaseSmoother | 0..1 sau `prepare_smoother` |
| GazeEstimator | Composition ◆ | BaseModel | 1—1 |
| RidgeModel | **Extends** △ | BaseModel | |
| KalmanEMASmoother | **Extends** △ | KalmanSmoother | |
| KalmanSmoother | **Extends** △ | BaseSmoother | |
| GazeLoop | Dependency | Calibration9P | `run_calibration()` |
| PopupExtension | Dependency | EyeTrax Gaze Service | HTTP |
| ServiceWorker | Dependency | EyeTrax Gaze Service | WebSocket |
| ServiceWorker | Dependency | GazeOverlay | `EYETRAX_GAZE` message |

---

## 4. Luồng dữ liệu (ngắn)

1. **Popup** → `POST /tracking/start` … `finish` → **GazeLoop** bật stream.  
2. **GazeLoop._run** → **GazeEstimator.extract_features** → **predict** → **KalmanEMASmoother.step**.  
3. JSON gaze → queue → **WebSocket /gaze** → **ServiceWorker** → **GazeOverlay.showGaze**.  
4. Hiệu chuẩn: **Calibration9P** thu mẫu → **GazeEstimator.train** → **save_profile** → file `models/<name>.pkl`.

---

## 5. PlantUML — kiểu ảnh mẫu (trắng đen, 3 ngăn, Extends)

Dán vào [PlantUML Online](https://www.plantuml.com/plantuml/uml) hoặc StarUML (import PlantUML) để xuất PNG/SVG.

```plantuml
@startuml EyeTrax_Class_Diagram
' Phong cach giong mau thu vien: trang den, 3 ngan, Extends, Composition
skinparam shadowing false
skinparam monochrome true
skinparam classAttributeIconSize 0
skinparam classFontStyle bold
skinparam defaultFontSize 11
skinparam linetype ortho
hide empty members

' ===== Lop trung tam (tren cung) =====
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

class "Calibration9P\n<<module>>" as Cal9P {
  --
  run_9_point_calibration()
}

' ===== Chrome Extension (duoi) =====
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
}

' ===== Composition (kim cuong) =====
Service *-- GazeLoop
GazeLoop *-- Settings
GazeLoop *-- SessionInfo
GazeLoop *-- GazeEstimator
GazeLoop *-- BaseSmoother
GazeEstimator *-- BaseModel

' ===== Inheritance (Extends) =====
RidgeModel -up-|> BaseModel : Extends
KalmanEMASmoother -up-|> KalmanSmoother : Extends
KalmanSmoother -up-|> BaseSmoother : Extends

' ===== Dependency =====
GazeLoop ..> Cal9P : uses
Cal9P ..> GazeEstimator
Popup ..> Service : HTTP
SW ..> Service : WebSocket
SW ..> Overlay : message

note bottom of Overlay
  Chi dieu khien DOM trong tab Chrome.
  Khong Desktop Controller / OS mouse.
end note

@enduml
```

---

## 6. Bảng tra cứu nhanh

### Bảng 1 — Class/Module có trong biểu đồ

| STT | Class/Module | File | Đưa vào biểu đồ |
|-----|--------------|------|-----------------|
| 1 | EyeTrax Gaze Service | `main.py`, `routes/*` | Có (lớp trên) |
| 2 | GazeLoop | `gaze_loop.py` | Có |
| 3 | Settings | `config.py` | Có |
| 4 | SessionInfo | `session.py` | Có |
| 5 | GazeEstimator | `gaze.py` | Có |
| 6 | BaseModel | `models/base.py` | Có |
| 7 | RidgeModel | `models/ridge.py` | Có |
| 8 | BaseSmoother | `filters/base.py` | Có |
| 9 | KalmanEMASmoother | `filters/kalman_ema.py` | Có |
| 10 | Calibration9P | `calibration/nine_point.py` | Có (module) |
| 11 | PopupExtension | `popup/popup.js` | Có |
| 12 | ServiceWorker | `service_worker.js` | Có |
| 13 | GazeOverlay | `gaze_overlay.js` | Có |

### Bảng 2 — Không đưa vào biểu đồ

| Thành phần | Lý do |
|------------|--------|
| Desktop / demo.py / virtualcam | Ngoài phạm vi đồ án hiện tại |
| ElasticNet, SVR, TinyMLP, KDE | Trùng vai trò Ridge/KalmanEMA |
| ProfileManager (class) | Không tồn tại — logic trong GazeLoop |
| Pydantic StartRequest… | DTO API, không phải domain class |

---

## 7. Hướng dẫn vẽ trong StarUML (giống ảnh mẫu)

1. Tạo **Class Diagram** mới, nền grid xám nhạt (mặc định StarUML).  
2. Kéo lớp **EyeTrax Gaze Service** lên **giữa-trên**.  
3. Dưới Service: **GazeLoop**; bên trái **Settings**, **SessionInfo**; bên phải **GazeEstimator**.  
4. Từ `GazeLoop` → chọn quan hệ **Composition** (◆ phía GazeLoop) tới Settings, SessionInfo, GazeEstimator, BaseSmoother.  
5. **GazeEstimator** ◆→ **BaseModel**; **RidgeModel** → Generalization (mũi tên rỗng) → BaseModel, nhãn **Extends**.  
6. **KalmanEMASmoother** Extends **KalmanSmoother** Extends **BaseSmoother**.  
7. Hàng dưới: **PopupExtension**, **ServiceWorker**, **GazeOverlay**; Dependency (mũi tên nét đứt) tới Service và giữa SW–Overlay.  
8. Không tô màu lớp; chỉ viền đen, chữ đen.

---

## 8. Xác nhận phạm vi

| Kiểm tra | Trạng thái |
|----------|------------|
| Không Desktop Windows | Đạt |
| Không Desktop Controller | Đạt |
| Không điều khiển chuột toàn hệ điều hành | Đạt |
| Chỉ Chrome Extension + Python Gaze Service | Đạt |

---

*Tài liệu phục vụ Chương thiết kế / Biểu đồ lớp đồ án EyeTrax.*
