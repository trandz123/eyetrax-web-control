"""
Onboarding OpenCV — webcam, posture, accuracy test.
Chạy trong thread executor (blocking UI).
"""

from __future__ import annotations

import random
import time

import cv2
import numpy as np

from eyetrax.calibration.common import compute_grid_points
from eyetrax.gaze import GazeEstimator
from eyetrax.utils.screen import get_screen_size
from eyetrax.utils.video import open_camera

WINDOW = "EyeTrax Setup"
ACCURACY_THRESHOLD_PX = 600
ACCURACY_NUM_POINTS = 5

POSTURE_TIPS = [
    "Dat mat o GIUA khung hinh",
    "Khoang cach 50-70 cm voi man hinh",
    "Anh sang deu, khong che webcam",
    "Giu dau yen khi hieu chuan",
    "Nhan ESC de huy",
]


def _setup_window(sw: int, sh: int) -> None:
    cv2.namedWindow(WINDOW, cv2.WND_PROP_FULLSCREEN)
    cv2.setWindowProperty(WINDOW, cv2.WND_PROP_FULLSCREEN, cv2.WINDOW_FULLSCREEN)


def _draw_tips(canvas: np.ndarray, extra: str = "") -> None:
    sh = canvas.shape[0]
    y = 40
    for i, line in enumerate(POSTURE_TIPS):
        cv2.putText(
            canvas,
            line,
            (40, y + i * 36),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.75,
            (200, 200, 200),
            2,
            cv2.LINE_AA,
        )
    if extra:
        cv2.putText(
            canvas,
            extra,
            (40, sh - 50),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.9,
            (0, 255, 255),
            2,
            cv2.LINE_AA,
        )


def check_camera(camera_index: int = 0) -> dict:
    """Kiểm tra webcam đọc được frame thực (không mở UI).

    Mở trực tiếp camera_index — không fallback sang index khác để tránh
    nhầm virtual camera (OBS, DroidCam, ...).
    Ba lớp kiểm tra:
      1. isOpened + read trả frame thực (ret=True)
      2. Frame có nội dung (std >= 5 — loại frame đen / privacy-blocked)
      3. Frame thay đổi theo thời gian (loại frozen/cached frame)
    """
    cap = None
    try:
        # Mở trực tiếp — không dùng open_camera() để tránh fallback
        cap = cv2.VideoCapture(camera_index)
        if not cap.isOpened():
            return {
                "ok": False,
                "message": (
                    f"Không mở được camera {camera_index} — "
                    "kiểm tra kết nối và quyền truy cập camera trong Windows Settings"
                ),
            }

        # Warmup: bỏ qua vài frame đầu để driver ổn định
        for _ in range(5):
            cap.read()

        # Thu thập frame
        raw_frames: list[np.ndarray] = []
        for _ in range(12):
            ret, frame = cap.read()
            if ret and frame is not None and frame.size > 0:
                raw_frames.append(frame)

        if not raw_frames:
            return {"ok": False, "message": "Camera không trả về frame — có thể đang bị dùng bởi app khác"}

        # Kiểm tra 1: frame phải có đủ độ biến thiên không gian (std >= 5)
        # Frame đen (privacy OFF) hoặc phủ vật lý kín: std thường < 5
        good_frames = [f for f in raw_frames if float(f.std()) >= 5.0]
        if len(good_frames) < 3:
            return {
                "ok": False,
                "message": (
                    "Camera bị chặn hoặc không có tín hiệu — "
                    "kiểm tra cài đặt quyền riêng tư (Windows Settings › Privacy › Camera)"
                ),
            }

        # Kiểm tra 2: frame phải thay đổi theo thời gian (không frozen)
        # Driver bị block đôi khi trả về cùng 1 frame lặp lại
        diffs = [
            float(np.mean(np.abs(good_frames[i].astype(np.float32) - good_frames[i - 1].astype(np.float32))))
            for i in range(1, min(len(good_frames), 5))
        ]
        if diffs and all(d < 0.5 for d in diffs):
            return {
                "ok": False,
                "message": (
                    "Camera trả về frame đứng yên (frozen) — "
                    "có thể bị chặn bởi phần mềm bảo mật hoặc privacy setting"
                ),
            }

        h, w = good_frames[0].shape[:2]
        return {
            "ok": True,
            "message": f"Webcam OK ({w}x{h})",
            "width": int(w),
            "height": int(h),
        }
    except Exception as exc:
        return {"ok": False, "message": str(exc)}
    finally:
        if cap is not None:
            cap.release()


def run_posture_guide(
    gaze_estimator: GazeEstimator, camera_index: int = 0, countdown_sec: float = 2.0
) -> dict:
    """
    Hướng dẫn ngồi đúng + đợi nhận diện mặt ổn định (countdown).
    """
    sw, sh = get_screen_size()
    cap = open_camera(camera_index)
    _setup_window(sw, sh)
    fd_start = None
    countdown = False
    cancelled = False

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                continue
            features, blink = gaze_estimator.extract_features(frame)
            face_ok = features is not None and not blink

            canvas = np.zeros((sh, sw, 3), dtype=np.uint8)
            _draw_tips(canvas, "Nhin vao ovan giua — cho vong xanh day")

            cx, cy = sw // 2, sh // 2
            cv2.ellipse(
                canvas,
                (cx, cy),
                (int(sw * 0.12), int(sh * 0.22)),
                0,
                0,
                360,
                (80, 80, 120),
                2,
            )

            now = time.time()
            if face_ok:
                if not countdown:
                    fd_start = now
                    countdown = True
                elapsed = now - fd_start
                if elapsed >= countdown_sec:
                    return {"ok": True, "message": "Tư thế & mắt OK"}
                t = elapsed / countdown_sec
                e = t * t * (3 - 2 * t)
                ang = 360 * (1 - e)
                cv2.ellipse(
                    canvas, (cx, cy), (55, 55), 0, -90, -90 + ang, (0, 255, 0), -1
                )
            else:
                countdown = False
                fd_start = None
                cv2.putText(
                    canvas,
                    "Chua thay mat — dieu chinh tu the",
                    (cx - 280, cy + int(sh * 0.25)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    1.0,
                    (0, 0, 255),
                    2,
                    cv2.LINE_AA,
                )

            cv2.imshow(WINDOW, canvas)
            key = cv2.waitKey(1) & 0xFF
            if key == 27:
                cancelled = True
                break
    finally:
        cap.release()
        cv2.destroyWindow(WINDOW)

    if cancelled:
        return {"ok": False, "message": "Da huy (ESC)"}
    return {"ok": False, "message": "Khong hoan thanh huong dan tu the"}


def run_accuracy_test(
    gaze_estimator: GazeEstimator,
    camera_index: int = 0,
    num_points: int = ACCURACY_NUM_POINTS,
    threshold_px: float = ACCURACY_THRESHOLD_PX,
) -> dict:
    """Kiểm tra 5 điểm ngẫu nhiên — MAE pixel vs mục tiêu."""
    if not hasattr(gaze_estimator.model, "predict"):
        return {
            "ok": False,
            "message": "Chua co model — calibrate truoc",
            "mae_px": None,
        }

    sw, sh = get_screen_size()
    cap = open_camera(camera_index)
    _setup_window(sw, sh)

    grid = [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2), (2, 0), (2, 1), (2, 2)]
    picks = random.sample(grid, min(num_points, len(grid)))
    pts = compute_grid_points(picks, sw, sh)
    errors: list[float] = []
    cancelled = False

    try:
        for idx, (tx, ty) in enumerate(pts):
            pulse_end = time.time() + 1.0
            while time.time() < pulse_end:
                ret, frame = cap.read()
                if not ret:
                    continue
                canvas = np.zeros((sh, sw, 3), dtype=np.uint8)
                r = 15 + int(12 * abs(np.sin(2 * np.pi * time.time())))
                cv2.circle(canvas, (tx, ty), r, (0, 255, 0), -1)
                cv2.putText(
                    canvas,
                    f"Test {idx + 1}/{len(pts)} — nhin dau xanh",
                    (40, 50),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    1.0,
                    (255, 255, 255),
                    2,
                )
                cv2.imshow(WINDOW, canvas)
                if (cv2.waitKey(1) & 0xFF) == 27:
                    cancelled = True
                    break
            if cancelled:
                break

            samples: list[tuple[float, float]] = []
            cap_end = time.time() + 1.4
            while time.time() < cap_end:
                ret, frame = cap.read()
                if not ret:
                    continue
                canvas = np.zeros((sh, sw, 3), dtype=np.uint8)
                cv2.circle(canvas, (tx, ty), 22, (0, 255, 0), -1)
                cv2.putText(
                    canvas,
                    f"Thu {idx + 1}/{len(pts)}",
                    (40, 50),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    1.0,
                    (255, 255, 255),
                    2,
                )
                cv2.imshow(WINDOW, canvas)
                if (cv2.waitKey(1) & 0xFF) == 27:
                    cancelled = True
                    break
                ft, blink = gaze_estimator.extract_features(frame)
                if ft is not None and not blink:
                    px, py = gaze_estimator.predict(np.array([ft]))[0]
                    samples.append((float(px), float(py)))

            if cancelled:
                break
            if samples:
                pred_x = float(np.median([s[0] for s in samples]))
                pred_y = float(np.median([s[1] for s in samples]))
                err = float(np.hypot(pred_x - tx, pred_y - ty))
                errors.append(err)

        if cancelled:
            return {"ok": False, "message": "Da huy test (ESC)", "mae_px": None}

        if not errors:
            return {"ok": False, "message": "Khong thu du mau", "mae_px": None}

        mae = float(np.mean(errors))
        passed = mae <= threshold_px
        return {
            "ok": passed,
            "message": f"MAE {mae:.0f}px — {'DAT' if passed else 'CHUA DAT'} (nguong {threshold_px:.0f}px)",
            "mae_px": round(mae, 1),
            "threshold_px": threshold_px,
            "points_tested": len(errors),
            "errors_px": [round(e, 1) for e in errors],
        }
    finally:
        cap.release()
        cv2.destroyWindow(WINDOW)
