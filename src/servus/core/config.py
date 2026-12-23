"""Filesystem and runtime settings; no account or cloud backend required."""

import os
from dataclasses import dataclass, field
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOT = PACKAGE_ROOT.parent
APPLICATION_ROOT = Path(os.environ.get("SERVUS_APPLICATION_ROOT", SOURCE_ROOT.parent)).resolve()


@dataclass
class Settings:
    desktop: bool = field(default_factory=lambda: os.environ.get("SERVUS_DESKTOP") == "1")
    session_token: str | None = field(default_factory=lambda: os.environ.get("SERVUS_SESSION_TOKEN"), repr=False)
    data_dir: Path = field(
        default_factory=lambda: Path(
            os.environ.get("SERVUS_DATA_DIR", os.environ.get("SIMPLER_DATA_DIR", "data"))
        ).resolve()
    )
    projects_dir: Path = field(
        default_factory=lambda: Path(
            os.environ.get("SERVUS_PROJECTS_DIR", os.environ.get("SIMPLER_PROJECTS_DIR", "Projects"))
        ).resolve()
    )
    web_dir: Path = field(default_factory=lambda: PACKAGE_ROOT / "web")

    @property
    def files_dir(self):
        """Documents, spreadsheets and pictures a person attached or Servus made."""
        return self.projects_dir / "Files"

    def prepare(self):
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        self.files_dir.mkdir(exist_ok=True)
        (self.data_dir / "models").mkdir(exist_ok=True)
        os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
        os.environ.setdefault("DO_NOT_TRACK", "1")
        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")


class UserError(Exception):
    """An actionable error safe to display in the interface."""


class Cancelled(Exception):
    """Cooperative cancellation, checked between downloads and diffusion steps."""


class OutcomeUnknown(UserError):
    """An external effect may have occurred; automatic retry is not safe."""
