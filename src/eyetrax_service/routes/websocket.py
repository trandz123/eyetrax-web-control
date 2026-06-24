import asyncio
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

logger = logging.getLogger(__name__)
router = APIRouter(tags=["websocket"])


@router.websocket("/gaze")
async def gaze_ws(websocket: WebSocket):
    """
    WebSocket stream: server push JSON gaze ~30fps.

    Payload:
        {"type": "gaze", "x": int, "y": int, "blink": bool, "fps": float, "ts": float}

    Client chỉ cần connect và nhận — không cần gửi gì.
    """
    await websocket.accept()
    gaze_loop = websocket.app.state.gaze_loop

    if not gaze_loop.is_running():
        await websocket.send_json({"type": "error", "message": "Gaze stream not running. Load a profile first."})
        await websocket.close(code=1011)
        return

    q = gaze_loop.subscribe()
    logger.info("WebSocket client connected.")
    try:
        while True:
            try:
                payload = await asyncio.wait_for(q.get(), timeout=5.0)
                await websocket.send_json(payload)
            except asyncio.TimeoutError:
                # Ping để giữ kết nối không bị browser timeout
                await websocket.send_json({"type": "ping"})
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected.")
    except Exception as exc:
        logger.warning("WebSocket error: %s", exc)
    finally:
        gaze_loop.unsubscribe(q)
