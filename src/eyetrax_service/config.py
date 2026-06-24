"""
Settings loaded from config/eyetrax.json.
CLI arguments always override file values.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

_DEFAULT_CONFIG = Path(__file__).resolve().parents[2] / "config" / "eyetrax.json"


@dataclass
class ServiceSettings:
    host: str = "127.0.0.1"
    port: int = 8765
    log_level: str = "info"


@dataclass
class GazeSettings:
    camera_index: int = 0
    filter: str = "kalman_ema"
    ema_alpha: float = 0.5
    calibration_method: str = "9p"


@dataclass
class ProfileSettings:
    default: str = "main"
    models_dir: str = "models"


@dataclass
class Settings:
    service: ServiceSettings = field(default_factory=ServiceSettings)
    gaze: GazeSettings = field(default_factory=GazeSettings)
    profile: ProfileSettings = field(default_factory=ProfileSettings)

    @classmethod
    def load(cls, path: Path | None = None) -> "Settings":
        cfg_path = path or _DEFAULT_CONFIG
        if not cfg_path.exists():
            return cls()
        raw: dict = json.loads(cfg_path.read_text(encoding="utf-8"))
        raw = {k: v for k, v in raw.items() if not k.startswith("_")}

        svc = ServiceSettings(**raw.get("service", {}))
        gaze = GazeSettings(**raw.get("gaze", {}))
        profile = ProfileSettings(**raw.get("profile", {}))
        return cls(service=svc, gaze=gaze, profile=profile)

    def models_path(self) -> Path:
        p = Path(self.profile.models_dir)
        return p if p.is_absolute() else Path(__file__).resolve().parents[2] / p

    def model_file(self, name: str | None = None) -> Path:
        return self.models_path() / f"{name or self.profile.default}.pkl"
