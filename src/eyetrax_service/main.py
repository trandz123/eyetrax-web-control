"""
EyeTrax Service — entry point.

Khởi động:
    eyetrax-service                          # dùng default profile trong config
    eyetrax-service --profile main           # chỉ định profile
    eyetrax-service --calibrate              # calibrate rồi mới stream
    eyetrax-service --port 9000              # đổi port
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import Settings
from .gaze_loop import GazeLoop
from .routes import health, profile, tracking, websocket
from .session import TrackingPhase

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s: %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger(__name__)


# ------------------------------------------------------------------ #
#  App factory                                                         #
# ------------------------------------------------------------------ #

def create_app(gaze_loop: GazeLoop, settings: Settings, *, auto_track: bool = False) -> FastAPI:

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        event_loop = asyncio.get_running_loop()
        if auto_track and gaze_loop.model_loaded:
            gaze_loop.session.phase = TrackingPhase.TRACKING
            gaze_loop.session.setup.camera_ok = True
            gaze_loop.session.setup.posture_ok = True
            gaze_loop.session.setup.calibrated_ok = True
            gaze_loop.session.setup.accuracy_ok = True
            try:
                gaze_loop.prepare_smoother()
            except Exception as exc:
                logger.warning("Smoother prepare failed: %s", exc)
            gaze_loop.start(event_loop)
        else:
            logger.info(
                "Service san sang — hoan tat Start Tracking trong popup "
                "(hoac dung --auto-track)."
            )
        logger.info("EyeTrax Service ready on ws://%s:%d/gaze",
                    settings.service.host, settings.service.port)
        yield
        gaze_loop.stop()
        logger.info("EyeTrax Service shut down.")

    app = FastAPI(
        title="EyeTrax Service",
        version="0.1.0",
        description="Webcam gaze tracking — Python backend for Chrome Extension.",
        lifespan=lifespan,
    )

    # Cho phép Chrome extension và localhost kết nối
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],   # localhost-only service, không cần strict
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.gaze_loop = gaze_loop
    app.state.settings = settings

    app.include_router(health.router)
    app.include_router(websocket.router)
    app.include_router(profile.router)
    app.include_router(tracking.router)

    return app


# ------------------------------------------------------------------ #
#  CLI                                                                 #
# ------------------------------------------------------------------ #

def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        "eyetrax-service",
        description="Start EyeTrax gaze WebSocket service.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("--profile", default=None,
                   help="Profile name to load (e.g. 'main'). Looks for models/<name>.pkl")
    p.add_argument("--model-file", default=None,
                   help="Direct path to a .pkl file (overrides --profile)")
    p.add_argument("--calibrate", action="store_true",
                   help="Run calibration before starting. Saves to --profile.")
    p.add_argument("--calibration", default=None,
                   choices=["9p", "5p", "lissajous", "dense"],
                   help="Calibration method (default from config)")
    p.add_argument("--port", type=int, default=None,
                   help="WebSocket port (default from config: 8765)")
    p.add_argument("--host", default=None,
                   help="Bind host (default from config: 127.0.0.1)")
    p.add_argument("--config", default=None,
                   help="Path to eyetrax.json config file")
    p.add_argument("--auto-track", action="store_true",
                   help="Bo qua wizard — bat stream ngay neu da co profile (run_daily)")
    return p.parse_args()


# ------------------------------------------------------------------ #
#  Entry point                                                         #
# ------------------------------------------------------------------ #

def run() -> None:
    args = _parse_args()

    # 1. Load settings
    cfg_path = Path(args.config) if args.config else None
    settings = Settings.load(cfg_path)
    if args.port:
        settings.service.port = args.port
    if args.host:
        settings.service.host = args.host

    # 2. Build GazeLoop
    gaze_loop = GazeLoop(settings)

    # 3. Load model
    model_loaded = False

    if args.model_file:
        from eyetrax.gaze import GazeEstimator
        gaze_loop._estimator = GazeEstimator(model_name="ridge")
        gaze_loop._estimator.load_model(args.model_file)
        gaze_loop.model_loaded = True
        model_loaded = True
        logger.info("Loaded model from file: %s", args.model_file)
    else:
        profile_name = args.profile or settings.profile.default
        try:
            gaze_loop.load_profile(profile_name)
            model_loaded = True
        except FileNotFoundError:
            logger.warning("Profile '%s' not found in %s.",
                           profile_name, settings.models_path())

    # 4. Calibrate CLI (tương thích cu) — không auto khi chỉ chạy service
    if args.calibrate:
        try:
            gaze_loop.run_calibration(args.calibration)
            save_name = args.profile or settings.profile.default
            gaze_loop.save_profile(save_name)
            gaze_loop.mark_calibrated_ok()
            gaze_loop.session.setup.camera_ok = True
            gaze_loop.session.setup.posture_ok = True
            logger.info("Profile saved: %s", save_name)
        except Exception as exc:
            logger.error("Calibration failed: %s", exc)
            sys.exit(1)

    if args.auto_track and gaze_loop.model_loaded:
        try:
            gaze_loop.prepare_smoother()
        except Exception as exc:
            logger.warning("Smoother prepare failed (%s) — falling back to NoSmoother.", exc)

    # 5. Start uvicorn
    app = create_app(gaze_loop, settings, auto_track=args.auto_track)
    uvicorn.run(
        app,
        host=settings.service.host,
        port=settings.service.port,
        log_level=settings.service.log_level,
        access_log=False,
    )


if __name__ == "__main__":
    run()
