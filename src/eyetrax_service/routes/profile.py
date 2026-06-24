import asyncio
import logging

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/profile", tags=["profile"])


class CalibrateRequest(BaseModel):
    method: str = "9p"
    profile_name: str = "main"


class LoadProfileRequest(BaseModel):
    name: str


@router.get("/list")
async def list_profiles(request: Request):
    """Danh sách các profile .pkl đã lưu trong models/."""
    loop = request.app.state.gaze_loop
    return {"profiles": loop.list_profiles()}


@router.post("/load")
async def load_profile(body: LoadProfileRequest, request: Request):
    """
    Load profile khác mà không cần restart service.
    Nếu stream đang chạy, nó sẽ tự dùng model mới ở frame tiếp theo.
    """
    gaze_loop = request.app.state.gaze_loop
    try:
        path = gaze_loop.load_profile(body.name)
        return {"ok": True, "profile": body.name, "path": str(path)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/calibrate")
async def calibrate(body: CalibrateRequest, request: Request):
    """
    Chạy calibration (mở cửa sổ OpenCV), sau đó lưu profile.

    Lưu ý: endpoint này BLOCK trong vài giây trong khi cửa sổ calibration
    đang mở. Client nên tăng timeout khi gọi (ít nhất 60s).
    """
    gaze_loop = request.app.state.gaze_loop
    event_loop = asyncio.get_running_loop()

    try:
        # Chạy calibration trong thread executor (blocking OpenCV call)
        await event_loop.run_in_executor(
            None, lambda: gaze_loop.run_calibration(body.method)
        )
        path = gaze_loop.save_profile(body.profile_name)
        gaze_loop.mark_calibrated_ok()

        # Chi bat stream neu da o phase TRACKING (hoan tat wizard)
        from ..session import TrackingPhase

        if gaze_loop.session.phase == TrackingPhase.TRACKING and not gaze_loop.is_running():
            gaze_loop._smoother = None
            gaze_loop.prepare_smoother()
            gaze_loop.start(event_loop)

        return {
            "ok": True,
            "profile": body.profile_name,
            "saved_to": str(path),
        }
    except Exception as exc:
        logger.exception("Calibration failed: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc))
