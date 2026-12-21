"""Install optional PyTorch into a versioned user directory, never the app folder."""

import importlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from servus.core.config import UserError
from servus.infrastructure.filesystem.atomic import write_json

TORCH_VERSION = "2.8.0"
RUNTIME_ID = "torch-2.8.0-py312-v1"
LOCK = threading.Lock()


def activate(folder):
    value = str(folder)
    if value not in sys.path:
        sys.path.insert(0, value)
    importlib.invalidate_caches()


def ensure_torch(data_dir, context):
    if importlib.util.find_spec("torch") is not None:
        return
    if os.environ.get("SERVUS_MANAGED_RUNTIME") != "1":
        raise UserError(
            "This feature needs extra components. Run Setup-Servus, or use the desktop app, which installs them automatically."
        )
    uv = Path(os.environ.get("SERVUS_UV_PATH", ""))
    if not uv.is_absolute() or not uv.is_file():
        raise UserError(
            "The managed runtime installer is missing. Reinstall Servus; your saved data will be kept."
        )
    root = Path(data_dir) / "runtimes" / "inference"
    destination = root / RUNTIME_ID
    with LOCK:
        context.check()
        if (destination / "complete.json").is_file():
            activate(destination)
            return
        root.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(root).free < 14 * 1024**3:
            raise UserError(
                "This feature needs at least 14 GB of free disk space for extra components. Chat works without them."
            )
        context.update(0, "Downloading extra components for this feature. This happens once and can take several GB.")
        with tempfile.TemporaryDirectory(prefix="install-", dir=root) as temporary:
            stage = Path(temporary) / "packages"
            log_path = Path(temporary) / "install.log"
            command = [
                str(uv),
                "pip",
                "install",
                "--python",
                sys.executable,
                "--target",
                str(stage),
                "--torch-backend",
                "auto",
                "--link-mode",
                "copy",
                "--only-binary",
                ":all:",
                "--no-progress",
                f"torch=={TORCH_VERSION}",
            ]
            constraints = Path(sys.prefix).parent / "requirements.txt"
            if constraints.is_file():
                command.extend(["--constraint", str(constraints)])
            environment = {k: v for k, v in os.environ.items() if not k.startswith(("UV_", "PIP_"))}
            environment["UV_CACHE_DIR"] = str(root / "download-cache")
            with log_path.open("wb") as log:
                process = subprocess.Popen(
                    command,
                    stdout=log,
                    stderr=log,
                    env=environment,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
                )
                try:
                    while process.poll() is None:
                        context.check()
                        context.cancel.wait(0.3)
                except BaseException:
                    process.terminate()
                    try:
                        process.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=10)
                    raise
            if process.returncode:
                (root / "last-install-error.txt").write_bytes(log_path.read_bytes()[-16000:])
                raise UserError(
                    "Extra components could not finish downloading. Check your internet connection and free disk space, then try again. Finished parts are kept."
                )
            probe = subprocess.run(
                [
                    sys.executable,
                    "-c",
                    "import sys,json;sys.path.insert(0,sys.argv[1]);import torch;print(json.dumps({'version':torch.__version__,'cuda':torch.cuda.is_available()}))",
                    str(stage),
                ],
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
            if probe.returncode:
                raise UserError(
                    "The extra components could not start. Update your graphics card drivers and try again. Chat still works without them."
                )
            details = json.loads(probe.stdout.strip().splitlines()[-1])
            if details["version"].split("+")[0] != TORCH_VERSION:
                raise UserError("The inference runtime version did not match the pinned release.")
            write_json(stage / "complete.json", {"runtime": RUNTIME_ID, **details})
            stage.rename(destination)
        activate(destination)
        context.update(1, "Components ready. Loading your model…")
