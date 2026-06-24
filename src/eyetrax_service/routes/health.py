from fastapi import APIRouter, Request

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(request: Request):
    """
    Extension kiểm tra service + trạng thái onboarding.
    """
    loop = request.app.state.gaze_loop
    session = loop.session_dict()
    return {
        "ok": True,
        "model_loaded": loop.model_loaded,
        "active_profile": loop.active_profile,
        "stream_active": loop.is_running(),
        "profiles_available": loop.list_profiles(),
        **session,
    }
