import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/clean-workspace.ps1"
POWERSHELL = shutil.which("powershell.exe")
pytestmark = pytest.mark.skipif(os.name != "nt" or not POWERSHELL, reason="Windows cleanup script")


def write(root, name, content="fixture"):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return path


@pytest.fixture
def workspace(tmp_path):
    root = tmp_path / "checkout"
    for name in ("pyproject.toml", "src/servus/__init__.py", "frontend/package.json"):
        write(root, name)
    write(root, "desktop/package.json", '{"version":"0.20.0"}')
    for name in (
        "artifacts/old-preview.txt",
        "src/servus/__pycache__/module.pyc",
        "frontend/dist/index.html",
        "desktop/runtime/python.exe",
        "dist/Servus-0.20.0-source.zip",
        "dist/Servus-source.zip",
        "data/chats/chat.json",
        "data/library.sqlite3",
        "Projects/example/project.json",
        "backups/state.zip",
        ".env",
        "frontend/.env.local",
        "desktop/.env.local",
        "data/models/weights.bin",
        "data/text-models/weights.gguf",
        "data/speech-models/weights.bin",
        "data/runtimes/llama-server.exe",
        "desktop/.release-keys/update.pem",
        "desktop/update-public-key.pem",
        "src/servus/web/index.html",
        "src/servus/main.py",
        "README.md",
        "docs/architecture.md",
        "tests/check.py",
        ".git/config",
        ".env.example",
        ".venv/pyvenv.cfg",
        "frontend/node_modules/package/index.js",
    ):
        write(root, name)
    script = root / "scripts/clean-workspace.ps1"
    script.parent.mkdir()
    script.write_bytes(SCRIPT.read_bytes())
    return root


def powershell(root, code, *, dot_source=True):
    prelude = '. $env:SERVUS_CLEANUP_SCRIPT\nfunction Remove-Item { throw "Deletion is forbidden in planner tests" }\n'
    return subprocess.run(
        [
            POWERSHELL,
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            (prelude if dot_source else "") + code,
        ],
        cwd=root,
        env={
            **os.environ,
            "SERVUS_CLEANUP_SCRIPT": str(root / "scripts/clean-workspace.ps1"),
            "SERVUS_CLEANUP_ROOT": str(root),
        },
        capture_output=True,
        text=True,
        timeout=30,
    )


def planned(root, *, personal=False):
    result = powershell(
        root,
        "$paths = @(Get-CleanupTargets -Root $env:SERVUS_CLEANUP_ROOT "
        + ("-PersonalData " if personal else "")
        + "| Select-Object -ExpandProperty Path)\nConvertTo-Json -InputObject $paths -Compress",
    )
    assert result.returncode == 0, result.stderr
    return {Path(path).relative_to(root).as_posix() for path in json.loads(result.stdout)}


def test_generated_and_personal_plans_keep_source_models_and_keys(workspace):
    generated = planned(workspace)
    personal = planned(workspace, personal=True)
    assert {
        "artifacts",
        "src/servus/__pycache__",
        "frontend/dist",
        "desktop/runtime",
        "dist/Servus-0.20.0-source.zip",
        "dist/Servus-source.zip",
    } <= generated
    assert generated < personal
    reset_paths = {
        "data/chats",
        "data/library.sqlite3",
        "Projects",
        "backups",
        ".env",
        "frontend/.env.local",
        "desktop/.env.local",
    }
    assert reset_paths <= personal
    assert not reset_paths & generated
    protected = (
        "data/models",
        "data/text-models",
        "data/speech-models",
        "data/runtimes",
        "desktop/.release-keys",
        "desktop/update-public-key.pem",
        "src/servus/web",
        "src/servus/main.py",
        "README.md",
        "docs",
        "tests",
        ".git",
        ".venv",
        "frontend/node_modules",
        ".env.example",
    )
    for keep in protected:
        assert not any(
            target == keep or keep.startswith(target + "/") or target.startswith(keep + "/")
            for target in personal
        )


def test_installers_keep_unique_current_and_newer_packages(workspace):
    old = "desktop/out/Servus-0.19.0-win-x64.exe"
    duplicate = "desktop/out/Servus-0.20.0-win-x64.exe"
    unique = "desktop/out/Servus-0.20.0-linux-x64.AppImage"
    newer = "desktop/out/Servus-0.21.0-win-x64.exe"
    write(workspace, old)
    write(workspace, duplicate, "same package")
    retained = "desktop/out/clean-release/Servus-0.20.0-win-x64.exe"
    write(workspace, retained, "same package")
    write(workspace, unique, "different package")
    write(workspace, "desktop/out/clean-release/Servus-0.20.0-linux-x64.AppImage", "release package")
    write(workspace, newer)
    targets = planned(workspace)
    assert {old, duplicate} <= targets
    assert not {unique, newer, retained} & targets


def test_paths_reject_workspace_root_and_escape(workspace):
    result = powershell(
        workspace,
        r"""
$root = $env:SERVUS_CLEANUP_ROOT
foreach ($path in @($root, ($root + '\'), ($root + '\.'), ($root + '\..\outside'), ($root + '-other\file'))) {
    $rejected = $false
    try { $null = Assert-WorkspacePath -Root $root -Path $path } catch { $rejected = $true }
    if (-not $rejected) { throw "Unsafe path was accepted: $path" }
}
$null = Assert-WorkspacePath -Root $root -Path (Join-Path $root 'artifacts')
""",
    )
    assert result.returncode == 0, result.stderr


def test_linked_content_is_rejected(workspace):
    outside = workspace.parent / "outside"
    outside.mkdir()
    link = workspace / "artifacts/link"
    try:
        link.symlink_to(outside, target_is_directory=True)
    except OSError:
        junction = powershell(
            workspace,
            r"""
New-Item -ItemType Junction -Path (Join-Path $env:SERVUS_CLEANUP_ROOT 'artifacts/link') -Target (Join-Path (Split-Path -Parent $env:SERVUS_CLEANUP_ROOT) 'outside') | Out-Null
""",
        )
        if junction.returncode:
            pytest.skip("Creating a test symlink or junction is unavailable on this system")
    result = powershell(
        workspace,
        r"""
Get-TreeSize -Root $env:SERVUS_CLEANUP_ROOT -Path (Join-Path $env:SERVUS_CLEANUP_ROOT 'artifacts')
""",
    )
    assert result.returncode != 0
    assert "Linked content requires manual review" in result.stderr


@pytest.mark.parametrize("options", ["", "-IncludePersonalData"])
def test_preview_does_not_modify_files(workspace, options):
    def snapshot():
        return {
            path.relative_to(workspace): path.read_bytes() for path in workspace.rglob("*") if path.is_file()
        }

    before = snapshot()
    result = powershell(workspace, "& $env:SERVUS_CLEANUP_SCRIPT " + options, dot_source=False)
    assert result.returncode == 0, result.stderr
    assert "PREVIEW ONLY: nothing was deleted" in result.stdout
    assert snapshot() == before


def test_running_servus_prevents_cleanup(workspace):
    result = powershell(
        workspace,
        r"""
function Get-CimInstance {
    [pscustomobject]@{Name='Servus.exe'; ProcessId=123; ExecutablePath=''; CommandLine=''}
}
Assert-ServusStopped -Root $env:SERVUS_CLEANUP_ROOT
""",
    )
    assert result.returncode != 0
    assert "Close Servus and workspace development processes" in result.stderr
