"""
GazeLoop — chạy GazeEstimator trong background thread.
Broadcast GazeFrame JSON đến tất cả WebSocket subscriber qua asyncio.Queue.
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time
from pathlib import Path

import numpy as np

from eyetrax.calibration import (
    run_5_point_calibration,
    run_9_point_calibration,
    run_dense_grid_calibration,
    run_lissajous_calibration,
)
from eyetrax.filters import (
    KDESmoother,
    KalmanEMASmoother,
    KalmanSmoother,
    NoSmoother,
    make_kalman,
)
from eyetrax.gaze import GazeEstimator
from eyetrax.utils.screen import get_screen_size
from eyetrax.utils.video import open_camera, iter_frames

from .config import GazeSettings, Settings
from . import onboarding
from .session import SessionInfo, SetupProgress, TrackingPhase

logger = logging.getLogger(__name__)


WARMUP_FRAMES = 45


def _build_smoother(
    settings: GazeSettings,
    estimator: GazeEstimator,
    *,
    skip_tune: bool = True,
):
    """Khởi tạo bộ lọc. Service bo qua tune() tuong tac — auto-tune tu warmup frames."""
    sw, sh = get_screen_size()
    f = settings.filter
    cam = settings.camera_index
    if f == "kalman":
        smoother = KalmanSmoother(make_kalman())
        if not skip_tune:
            smoother.tune(estimator, camera_index=cam)
        return smoother
    if f == "kalman_ema":
        smoother = KalmanEMASmoother(make_kalman(), ema_alpha=settings.ema_alpha)
        if not skip_tune:
            smoother.tune(estimator, camera_index=cam)
        return smoother
    if f == "kde":
        return KDESmoother(sw, sh)
    return NoSmoother()


class GazeLoop:
    """
    Vòng lặp gaze chạy trong thread riêng.

    Luồng chính:
        webcam → extract_features → predict → smoother → broadcast JSON

    Thread-safety:
        - _subscribers được bảo vệ bởi _lock
        - Mỗi subscriber nhận asyncio.Queue riêng (max 10 item)
        - Broadcast dùng run_coroutine_threadsafe để push vào event loop chính
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._estimator: GazeEstimator | None = None
        self._smoother = None

        self._thread: threading.Thread | None = None
        self._stop_event = threading.Event()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock = threading.Lock()
        self._subscribers: set[asyncio.Queue] = set()

        self.model_loaded: bool = False
        self.active_profile: str = settings.profile.default
        self.session = SessionInfo()
        self._busy = threading.Lock()

        # Runtime stats — cập nhật bởi _run, đọc bởi /health
        self._last_fps:    float | None = None
        self._last_gaze_x: int | None   = None
        self._last_gaze_y: int | None   = None

    # ------------------------------------------------------------------ #
    #  Session / onboarding                                                #
    # ------------------------------------------------------------------ #

    def session_dict(self) -> dict:
        s = self.session
        return {
            "phase": s.phase.value,
            "mode": s.mode,
            "setup": s.setup.to_dict(),
            "accuracy_mae_px": s.accuracy_mae_px,
            "accuracy_threshold_px": s.accuracy_threshold_px,
            "last_message": s.last_message,
            "ready_for_tracking": s.setup.ready_for_tracking(
                first_time=(s.mode == "first_time"),
            ),
        }

    def begin_tracking_session(
        self,
        profile_name: str | None = None,
        *,
        force_recalibrate: bool = False,
    ) -> dict:
        """Start Tracking — xác định lần đầu hay quay lại.

        force_recalibrate=True: reset toàn bộ về first_time dù đã có profile,
        buộc người dùng đi qua đủ 4 bước (camera → posture → calibrate → accuracy).
        """
        name = profile_name or self._settings.profile.default
        self.active_profile = name
        has_profile = self._settings.model_file(name).exists()

        if has_profile:
            try:
                self.load_profile(name)
            except FileNotFoundError:
                has_profile = False

        self.session.setup = SetupProgress()

        if has_profile and self.model_loaded and not force_recalibrate:
            # Quay lại — có profile, không cần hiệu chuẩn lại
            self.session.mode = "returning"
            self.session.setup.calibrated_ok = True
            self.session.phase = TrackingPhase.SETUP_CAMERA
            steps = self.session.setup.steps_for_returning()
            msg = "Da co profile — kiem tra webcam & tu the"
        else:
            # Lần đầu hoặc force_recalibrate — chạy đủ 4 bước
            self.session.mode = "first_time"
            self.session.phase = TrackingPhase.SETUP_CAMERA
            if self._estimator is None:
                self._estimator = GazeEstimator(model_name="ridge")
            if force_recalibrate:
                # Giữ model cũ trong bộ nhớ làm fallback, nhưng reset flag
                # để buộc chạy lại calibrate
                self.model_loaded = False
            steps = self.session.setup.steps_for_first_time()
            msg = "Hieu chuan lai — lam day du cac buoc tu dau" if force_recalibrate \
                else "Lan dau — lam day du cac buoc"

        self.session.last_message = msg
        return {"ok": True, "mode": self.session.mode, "steps": steps, "message": msg}

    def mark_camera_ok(self, result: dict) -> None:
        self.session.setup.camera_ok = bool(result.get("ok"))
        self.session.last_message = result.get("message", "")
        if self.session.setup.camera_ok:
            self.session.phase = TrackingPhase.SETUP_POSTURE

    def mark_posture_ok(self, result: dict) -> None:
        self.session.setup.posture_ok = bool(result.get("ok"))
        self.session.last_message = result.get("message", "")
        if self.session.setup.posture_ok:
            if self.session.mode == "first_time" and not self.session.setup.calibrated_ok:
                self.session.phase = TrackingPhase.CALIBRATING
            elif self.session.mode == "returning":
                self.session.phase = TrackingPhase.IDLE
            else:
                self.session.phase = TrackingPhase.ACCURACY_TEST

    def mark_calibrated_ok(self) -> None:
        self.session.setup.calibrated_ok = True
        self.session.phase = TrackingPhase.ACCURACY_TEST
        self.session.last_message = "Hieu chuan xong"

    def mark_accuracy_ok(self, result: dict) -> None:
        self.session.setup.accuracy_ok = bool(result.get("ok"))
        self.session.accuracy_mae_px = result.get("mae_px")
        self.session.last_message = result.get("message", "")
        if self.session.setup.accuracy_ok:
            self.session.phase = TrackingPhase.TRACKING

    def run_camera_check(self) -> dict:
        cam = self._settings.gaze.camera_index
        result = onboarding.check_camera(cam)
        self.mark_camera_ok(result)
        return result

    def run_posture_guide(self) -> dict:
        if self._estimator is None:
            self._estimator = GazeEstimator(model_name="ridge")
        result = onboarding.run_posture_guide(
            self._estimator, self._settings.gaze.camera_index,
        )
        self.mark_posture_ok(result)
        return result

    def run_accuracy_test(self) -> dict:
        if not self.model_loaded or self._estimator is None:
            return {"ok": False, "message": "Chua co model"}
        result = onboarding.run_accuracy_test(
            self._estimator,
            self._settings.gaze.camera_index,
            threshold_px=self.session.accuracy_threshold_px,
        )
        self.mark_accuracy_ok(result)
        return result

    def finish_tracking(self, event_loop: asyncio.AbstractEventLoop,
                        *, skip_accuracy: bool = False) -> dict:
        """Bat dau stream gaze sau khi hoan tat onboarding."""
        first = self.session.mode == "first_time"
        if skip_accuracy and not first:
            self.session.setup.accuracy_ok = True

        if not self.session.setup.ready_for_tracking(first_time=first):
            missing = []
            s = self.session.setup
            if not s.camera_ok:
                missing.append("camera")
            if not s.posture_ok:
                missing.append("posture")
            if first and not s.calibrated_ok:
                missing.append("calibrate")
            if first and not s.accuracy_ok:
                missing.append("accuracy")
            return {
                "ok": False,
                "message": f"Chua xong cac buoc: {', '.join(missing)}",
            }

        if not self.model_loaded:
            return {"ok": False, "message": "Chua co model"}

        self._smoother = None
        try:
            self.prepare_smoother()
        except Exception as exc:
            logger.warning("Smoother prepare failed: %s", exc)
            self._smoother = NoSmoother()

        self.session.phase = TrackingPhase.TRACKING
        self.session.last_message = "Dang theo doi gaze"
        self.start(event_loop)
        return {
            "ok": True,
            "message": "Da bat dau tracking",
            "stream_active": self.is_running(),
        }

    # ------------------------------------------------------------------ #
    #  Model / Profile                                                     #
    # ------------------------------------------------------------------ #

    def load_profile(self, name: str | None = None) -> Path:
        """Load .pkl đã lưu. Raises FileNotFoundError nếu không tìm thấy."""
        path = self._settings.model_file(name)
        if not path.exists():
            raise FileNotFoundError(f"Profile not found: {path}")
        if self._estimator is None:
            self._estimator = GazeEstimator(model_name="ridge")
        self._estimator.load_model(path)
        self.model_loaded = True
        self.active_profile = name or self._settings.profile.default
        logger.info("Loaded profile '%s' from %s", self.active_profile, path)
        return path

    def save_profile(self, name: str | None = None) -> Path:
        """Lưu model hiện tại vào models/<name>.pkl."""
        if not self.model_loaded or self._estimator is None:
            raise RuntimeError("No trained model to save — run calibration first.")
        path = self._settings.model_file(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        self._estimator.save_model(path)
        self.active_profile = name or self._settings.profile.default
        logger.info("Saved profile '%s' → %s", self.active_profile, path)
        return path

    def run_calibration(self, method: str | None = None) -> None:
        """Chạy calibration đồng bộ (blocks, mở cửa sổ OpenCV)."""
        if self._estimator is None:
            self._estimator = GazeEstimator(model_name="ridge")
        m = method or self._settings.gaze.calibration_method
        cam = self._settings.gaze.camera_index
        logger.info("Starting calibration: method=%s camera=%d", m, cam)
        _CALIBRATIONS = {
            "9p": lambda: run_9_point_calibration(self._estimator, camera_index=cam),
            "5p": lambda: run_5_point_calibration(self._estimator, camera_index=cam),
            "lissajous": lambda: run_lissajous_calibration(self._estimator, camera_index=cam),
            "dense": lambda: run_dense_grid_calibration(self._estimator, camera_index=cam),
        }
        if m not in _CALIBRATIONS:
            raise ValueError(f"Unknown calibration method '{m}'. Choices: {list(_CALIBRATIONS)}")
        _CALIBRATIONS[m]()
        self.model_loaded = True
        logger.info("Calibration done.")

    def list_profiles(self) -> list[str]:
        d = self._settings.models_path()
        if not d.exists():
            return []
        return sorted(p.stem for p in d.glob("*.pkl"))

    def prepare_smoother(self, *, skip_tune: bool = True) -> None:
        """
        Build smoother với model đã load.
        Service mac dinh skip_tune=True — khong mo cua so Fine Tuning.
        """
        if self._estimator is None:
            raise RuntimeError("Load a profile before preparing the smoother.")
        self._smoother = _build_smoother(
            self._settings.gaze, self._estimator, skip_tune=skip_tune,
        )

    # ------------------------------------------------------------------ #
    #  Stream lifecycle                                                    #
    # ------------------------------------------------------------------ #

    def start(self, event_loop: asyncio.AbstractEventLoop) -> None:
        """Khởi động background thread. Gọi từ FastAPI lifespan hoặc finish_tracking."""
        if self._thread and self._thread.is_alive():
            return
        if self.session.phase != TrackingPhase.TRACKING:
            logger.info(
                "Gaze stream chua bat — phase=%s (hoan tat Start Tracking truoc).",
                self.session.phase.value,
            )
            return
        if not self.model_loaded:
            logger.warning("No model loaded — gaze stream will be empty.")
            return
        if self._smoother is None:
            logger.info("Smoother not prepared, defaulting to NoSmoother.")
            self._smoother = NoSmoother()
        self._loop = event_loop
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, daemon=True, name="gaze-loop")
        self._thread.start()
        logger.info("Gaze stream started (filter=%s, camera=%d).",
                    self._settings.gaze.filter, self._settings.gaze.camera_index)

    def stop_stream(self) -> None:
        """Dừng thread gaze, giữ model để bật lại nhanh."""
        self._stop_event.set()
        if self._thread:
            self._thread.join(timeout=5)
            self._thread = None
        self._last_fps = self._last_gaze_x = self._last_gaze_y = None
        logger.info("Gaze stream paused.")

    def stop_tracking(self) -> dict:
        """Dừng điều khiển từ popup — tắt stream, không đóng estimator."""
        if self.is_running():
            self.stop_stream()
        if self.session.phase == TrackingPhase.TRACKING:
            self.session.phase = TrackingPhase.IDLE
        self.session.last_message = "Đã dừng điều khiển"
        return {
            "ok": True,
            "message": self.session.last_message,
            "stream_active": self.is_running(),
            **self.session_dict(),
        }

    def stop(self) -> None:
        """Dừng background thread. Gọi từ FastAPI lifespan shutdown."""
        self.stop_stream()
        if self._estimator:
            self._estimator.close()
        logger.info("Gaze stream stopped.")

    def is_running(self) -> bool:
        return bool(self._thread and self._thread.is_alive())

    # ------------------------------------------------------------------ #
    #  Pub/Sub                                                             #
    # ------------------------------------------------------------------ #

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=10)
        with self._lock:
            self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        with self._lock:
            self._subscribers.discard(q)

    def _broadcast(self, payload: dict) -> None:
        if self._loop is None:
            return
        with self._lock:
            subs = list(self._subscribers)
        for q in subs:
            try:
                asyncio.run_coroutine_threadsafe(q.put_nowait(payload), self._loop)
            except asyncio.QueueFull:
                pass  # Client đọc chậm — bỏ qua frame này
            except Exception:
                pass

    # ------------------------------------------------------------------ #
    #  Background thread                                                   #
    # ------------------------------------------------------------------ #

    def _run(self) -> None:
        assert self._estimator is not None
        cap = open_camera(self._settings.gaze.camera_index)
        prev_ts = time.perf_counter()
        warmup_samples: list[list[int]] = []
        warmup_done = not isinstance(self._smoother, (KalmanSmoother, KalmanEMASmoother))
        last_x, last_y = 0, 0
        try:
            for frame in iter_frames(cap):
                if self._stop_event.is_set():
                    break

                features, blink = self._estimator.extract_features(frame)
                now = time.perf_counter()
                fps = round(1.0 / max(now - prev_ts, 1e-6), 1)
                prev_ts = now

                if features is not None and not blink:
                    x_raw, y_raw = map(int, self._estimator.predict(np.array([features]))[0])

                    if not warmup_done:
                        warmup_samples.append([x_raw, y_raw])
                        if len(warmup_samples) >= WARMUP_FRAMES:
                            self._smoother.auto_tune_from_samples(
                                np.array(warmup_samples, dtype=np.float32),
                            )
                            warmup_done = True
                            logger.info("Kalman auto-tuned from %d warmup frames.", WARMUP_FRAMES)
                        continue

                    x, y = self._smoother.step(x_raw, y_raw)
                    last_x, last_y = x, y
                    self._last_gaze_x = x
                    self._last_gaze_y = y
                    self._last_fps    = fps
                    payload = {"type": "gaze", "x": x, "y": y,
                               "blink": False, "face_ok": True,
                               "fps": fps, "ts": time.time()}
                elif features is not None and blink:
                    payload = {"type": "gaze", "x": last_x, "y": last_y,
                               "blink": True, "face_ok": True,
                               "fps": fps, "ts": time.time()}
                else:
                    payload = {"type": "gaze", "x": last_x, "y": last_y,
                               "blink": False, "face_ok": False,
                               "fps": fps, "ts": time.time()}

                self._broadcast(payload)
        except Exception as exc:
            logger.exception("Gaze loop crashed: %s", exc)
        finally:
            cap.release()
