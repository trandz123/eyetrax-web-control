"""Trạng thái phiên Start Tracking — onboarding → stream."""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class TrackingPhase(str, Enum):
    IDLE = "idle"
    SETUP_CAMERA = "setup_camera"
    SETUP_POSTURE = "setup_posture"
    CALIBRATING = "calibrating"
    ACCURACY_TEST = "accuracy_test"
    TRACKING = "tracking"


@dataclass
class SetupProgress:
    camera_ok: bool = False
    posture_ok: bool = False
    calibrated_ok: bool = False
    accuracy_ok: bool = False

    def to_dict(self) -> dict:
        return {
            "camera_ok": self.camera_ok,
            "posture_ok": self.posture_ok,
            "calibrated_ok": self.calibrated_ok,
            "accuracy_ok": self.accuracy_ok,
        }

    def steps_for_first_time(self) -> list[str]:
        return ["camera", "posture", "calibrate", "accuracy", "finish"]

    def steps_for_returning(self) -> list[str]:
        return ["camera", "posture", "finish"]

    def ready_for_tracking(self, *, first_time: bool) -> bool:
        base = self.camera_ok and self.posture_ok
        if not base:
            return False
        if first_time:
            return self.calibrated_ok and self.accuracy_ok
        return self.calibrated_ok  # profile đã có từ trước


@dataclass
class SessionInfo:
    phase: TrackingPhase = TrackingPhase.IDLE
    setup: SetupProgress = field(default_factory=SetupProgress)
    mode: str = "idle"  # idle | first_time | returning
    accuracy_mae_px: float | None = None
    accuracy_threshold_px: float = 350.0
    last_message: str = ""
