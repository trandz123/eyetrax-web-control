"""API Start Tracking — onboarding từng bước."""
from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from ..session import TrackingPhase

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/tracking", tags=["tracking"])


class StartRequest(BaseModel):
    profile_name: str = "main"
    force_recalibrate: bool = False


class CalibrateStepRequest(BaseModel):
    profile_name: str = "main"
    method: str = "9p"


class FinishRequest(BaseModel):
    skip_accuracy: bool = False


def _loop(request: Request):
    return request.app.state.gaze_loop


def _event_loop(request: Request):
    return asyncio.get_running_loop()


async def _run_blocking(request: Request, fn):
    gaze = _loop(request)
    if not gaze._busy.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Dang chay buoc khac — doi hoan tat")
    try:
        el = _event_loop(request)
        return await el.run_in_executor(None, fn)
    finally:
        gaze._busy.release()


@router.post("/start")
async def tracking_start(body: StartRequest, request: Request):
    """Bat dau phien Start Tracking."""
    gaze = _loop(request)
    el = _event_loop(request)
    return await el.run_in_executor(
        None,
        lambda: gaze.begin_tracking_session(
            body.profile_name,
            force_recalibrate=body.force_recalibrate,
        ),
    )


@router.get("/status")
async def tracking_status(request: Request):
    gaze = _loop(request)
    return gaze.session_dict()


@router.post("/step/camera")
async def step_camera(request: Request):
    """Buoc 1: kiem tra webcam."""
    gaze = _loop(request)
    if gaze.session.phase not in (
        TrackingPhase.IDLE,
        TrackingPhase.SETUP_CAMERA,
        TrackingPhase.SETUP_POSTURE,
    ):
        gaze.session.phase = TrackingPhase.SETUP_CAMERA
    result = await _run_blocking(request, gaze.run_camera_check)
    return {**result, "session": gaze.session_dict()}


@router.post("/step/posture")
async def step_posture(request: Request):
    """Buoc 2-3: nhan dien mat + huong dan tu the (cua so OpenCV)."""
    gaze = _loop(request)
    if not gaze.session.setup.camera_ok:
        raise HTTPException(status_code=400, detail="Chua qua buoc webcam")
    gaze.session.phase = TrackingPhase.SETUP_POSTURE
    result = await _run_blocking(request, gaze.run_posture_guide)
    return {**result, "session": gaze.session_dict()}


@router.post("/step/calibrate")
async def step_calibrate(body: CalibrateStepRequest, request: Request):
    """Buoc 4: hieu chuan 9 diem."""
    gaze = _loop(request)
    if not gaze.session.setup.posture_ok:
        raise HTTPException(status_code=400, detail="Chua qua buoc tu the")
    # Không skip calibrate nữa: nếu client gọi endpoint này nghĩa là người dùng
    # đang muốn hiệu chuẩn thật sự (kể cả khi đã có profile — returning user).

    def _cal():
        gaze.run_calibration(body.method)
        gaze.save_profile(body.profile_name)
        gaze.mark_calibrated_ok()

    gaze.session.phase = TrackingPhase.CALIBRATING
    try:
        await _run_blocking(request, _cal)
    except Exception as exc:
        logger.exception("Calibrate step failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return {
        "ok": True,
        "profile": body.profile_name,
        "session": gaze.session_dict(),
    }


@router.post("/step/accuracy")
async def step_accuracy(request: Request):
    """Buoc 5: test do chinh xac."""
    gaze = _loop(request)
    if not gaze.model_loaded:
        raise HTTPException(status_code=400, detail="Chua co model — calibrate truoc")
    gaze.session.phase = TrackingPhase.ACCURACY_TEST
    result = await _run_blocking(request, gaze.run_accuracy_test)
    return {**result, "session": gaze.session_dict()}


@router.post("/step/accuracy/skip")
async def step_accuracy_skip(request: Request):
    """Bo qua test do chinh xac — cho phep ca first_time (nguoi dung tu chiu trach nhiem)."""
    gaze = _loop(request)
    gaze.session.setup.accuracy_ok = True
    gaze.session.last_message = "Da bo qua test accuracy"
    return {"ok": True, "session": gaze.session_dict()}


@router.post("/finish")
async def tracking_finish(body: FinishRequest, request: Request):
    """Buoc 6: bat dau stream gaze + dung extension."""
    gaze = _loop(request)
    el = _event_loop(request)
    result = gaze.finish_tracking(el, skip_accuracy=body.skip_accuracy)
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail=result.get("message", "Chua san sang"))
    return {**result, "session": gaze.session_dict()}


@router.post("/stop")
async def tracking_stop(request: Request):
    """Dừng stream gaze (nút Dừng điều khiển trên extension)."""
    gaze = _loop(request)
    return gaze.stop_tracking()
