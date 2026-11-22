"""Human-readable launchers for a separately restored workspace."""

import os
import shlex
import sys
from pathlib import Path


def restored_launchers(folder):
    executable = os.environ.get("SERVUS_DESKTOP_EXECUTABLE")
    if executable and not Path(executable).is_absolute():
        executable = None
    if executable:
        windows = f"& '{executable.replace(chr(39), chr(39) * 2)}' ('--data-dir=' + $PSScriptRoot)\n"
        linux = f'exec {shlex.quote(executable)} "--data-dir=$workspace"\n'
        message = "Restored separately. Close this workspace, then open Start-Restored-Servus to use the restored desktop workspace."
    else:
        python = str(Path(sys.executable))
        windows = (
            "$env:SERVUS_DATA_DIR = Join-Path $PSScriptRoot 'data'\n"
            "$env:SERVUS_PROJECTS_DIR = Join-Path $PSScriptRoot 'projects'\n"
            f"& '{python.replace(chr(39), chr(39) * 2)}' -m servus --port 7867 --open\n"
        )
        linux = f'export SERVUS_DATA_DIR="$workspace/data" SERVUS_PROJECTS_DIR="$workspace/projects"\nexec {shlex.quote(python)} -m servus --port 7867 --open\n'
        message = "Restored separately. Open Start-Restored-Servus.cmd on Windows, or run Start-Restored-Servus.sh on Linux."
    (folder / "Start-Restored-Servus.ps1").write_text(windows, encoding="utf-8")
    (folder / "Start-Restored-Servus.cmd").write_text(
        '@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Restored-Servus.ps1"\r\n',
        encoding="utf-8",
    )
    script = folder / "Start-Restored-Servus.sh"
    script.write_text(
        '#!/bin/sh\nset -eu\nworkspace=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\n' + linux,
        encoding="utf-8",
    )
    script.chmod(0o755)
    return message
