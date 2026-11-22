"""Build a relocatable sidecar on the target OS. No developer tools on user PCs."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DESKTOP = ROOT / "desktop"
PYTHON = "3.12.13"
UV_VERSION = "0.10.9"
DEV = {"pytest", "ruff", "pip-licenses", "iniconfig", "pluggy", "prettytable", "wcwidth"}


def run(*args, **kwargs):
    subprocess.run([str(arg) for arg in args], check=True, **kwargs)


def main():
    # uv's Windows venv launcher adds these to children; copying them would defeat relocation.
    for key in list(os.environ):
        if key.startswith(("PYTHON", "UV_INTERNAL__")) or key in {"VIRTUAL_ENV", "__PYVENV_LAUNCHER__"}:
            os.environ.pop(key)
    parser = argparse.ArgumentParser()
    parser.add_argument("--python-home", type=Path, help="Existing uv standalone CPython 3.12.13 directory")
    parser.add_argument(
        "--refresh-app", action="store_true", help="Refresh application code in an already prepared runtime"
    )
    args = parser.parse_args()
    runtime = DESKTOP / "runtime"
    windows = sys.platform == "win32"
    python = runtime / "python" / ("python.exe" if windows else "bin/python3")
    uv = shutil.which("uv")
    if not uv:
        raise SystemExit(
            "Install uv from https://docs.astral.sh/uv/getting-started/installation/ to build Servus."
        )
    if subprocess.check_output([uv, "--version"], text=True).split()[1] != UV_VERSION:
        raise SystemExit(f"Use uv {UV_VERSION} to build the pinned desktop runtime.")
    if not args.refresh_app:
        if runtime.exists():
            raise SystemExit(
                "desktop/runtime already exists. Use --refresh-app, or move it aside before a clean build."
            )
        source = args.python_home
        if source is None:
            install = ROOT / "build" / "desktop-python"
            run(uv, "python", "install", PYTHON, "--install-dir", install, "--no-bin", "--no-registry")
            candidates = list(install.glob("cpython-3.12.13-*"))
            if len(candidates) != 1:
                raise SystemExit("Expected one native CPython runtime in build/desktop-python.")
            source = candidates[0]
        source = source.resolve(strict=True)
        source_python = source / ("python.exe" if windows else "bin/python3")
        version = subprocess.check_output(
            [str(source_python), "-c", "import platform;print(platform.python_version())"], text=True
        ).strip()
        if version != PYTHON or (source / "pyvenv.cfg").exists():
            raise SystemExit("Use the pinned standalone CPython distribution, not a virtual environment.")
        shutil.copytree(
            source,
            runtime / "python",
            symlinks=not windows,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
        )
        shutil.copy2(uv, runtime / ("uv.exe" if windows else "uv"))
    if not python.is_file():
        raise SystemExit("Prepare the runtime before --refresh-app.")
    requirements = []
    for line in (ROOT / "requirements.lock").read_text().splitlines():
        if line.strip() and line.split("==")[0].lower() not in DEV:
            requirements.append(line)
    if not windows:
        requirements += ["SecretStorage==3.4.1", "jeepney==0.9.0"]
    (runtime / "requirements.txt").write_text("\n".join(requirements) + "\n")
    run(
        uv,
        "pip",
        "install",
        "--python",
        python,
        "--break-system-packages",
        "--no-deps",
        "--only-binary",
        ":all:",
        "-r",
        runtime / "requirements.txt",
    )
    site = Path(
        subprocess.check_output(
            [str(python), "-c", "import sysconfig;print(sysconfig.get_path('purelib'))"], text=True
        ).strip()
    )
    target = (site / "servus").resolve()
    if not target.is_relative_to(runtime.resolve()):
        raise SystemExit("Python site-packages escaped the prepared runtime.")
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(ROOT / "src" / "servus", target, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    shutil.copy2(ROOT / "LICENSE", runtime / "LICENSE-Servus.txt")
    for license_name in ("LICENSE-APACHE", "LICENSE-MIT"):
        license_path = runtime / f"{license_name}-uv.txt"
        if not license_path.is_file():
            with urllib.request.urlopen(
                f"https://raw.githubusercontent.com/astral-sh/uv/{UV_VERSION}/{license_name}", timeout=30
            ) as response:
                license_path.write_bytes(response.read(100000))
    shutil.copy2(DESKTOP / "resources" / "icon.png", runtime / "icon.png")
    browser_environment = {**os.environ, "PLAYWRIGHT_BROWSERS_PATH": str(runtime / "browsers")}
    run(python, "-m", "playwright", "install", "chromium", "--only-shell", env=browser_environment)
    run(
        python,
        "-c",
        "import fastapi,uvicorn,servus;from servus.app.factory import create_app;print('Runtime import OK',servus.__version__)",
        cwd=runtime,
    )
    report = "import importlib.metadata as m,json;print(json.dumps([{'name':d.metadata['Name'],'version':d.version,'license':d.metadata.get('License-Expression') or d.metadata.get('License'),'license_files':[str(p) for p in d.files or [] if 'license' in str(p).lower() or 'copying' in str(p).lower()]} for d in m.distributions()],indent=2))"
    (runtime / "THIRD-PARTY.json").write_bytes(subprocess.check_output([str(python), "-c", report]))
    (runtime / "build.json").write_text(
        json.dumps({"python": PYTHON, "platform": sys.platform, "architecture": "x64"}, indent=2)
    )
    print("Prepared:", runtime)


if __name__ == "__main__":
    main()
