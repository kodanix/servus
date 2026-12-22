import json
import sqlite3
import threading
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import UserError
from servus.core.starter_models import GALLERY, gallery
from servus.infrastructure.desktop.upgrades import prepare_upgrade
from servus.modules.onboarding.service import Onboarding
from servus.modules.onboarding.starters import starter


def test_upgrade_snapshot_and_downgrade_guard(settings):
    settings.desktop = True
    settings.prepare()
    database = settings.data_dir / "library.sqlite3"
    with sqlite3.connect(database) as db:
        db.execute("create table example(value text)")
        db.execute("insert into example values ('keep me')")
    prepare_upgrade(settings, "0.19.0")
    snapshots = list((settings.data_dir / "backups").glob("*/catalogue.sqlite3"))
    assert len(snapshots) == 1
    with sqlite3.connect(snapshots[0]) as db:
        assert db.execute("select value from example").fetchone()[0] == "keep me"
    prepare_upgrade(settings, "0.19.0")
    assert len(list((settings.data_dir / "backups").glob("*/catalogue.sqlite3"))) == 1
    with pytest.raises(UserError, match="downgrade"):
        prepare_upgrade(settings, "0.18.1")
    assert json.loads((settings.data_dir / "application-version.json").read_text())["version"] == "0.19.0"


def test_desktop_token_and_atomic_shutdown(settings):
    settings.desktop = True
    settings.session_token = "test-desktop-session-token"
    app = create_app(settings)
    stopped = []
    app.state.request_shutdown = lambda: stopped.append(True)
    with TestClient(app, headers={"x-servus-client": "1"}) as client:
        assert client.get("/api/system").status_code == 403
        client.headers["x-servus-desktop-token"] = settings.session_token
        assert client.get("/api/system").status_code == 200
        assert client.get("/api/onboarding").json()["needs_setup"] is True
        assert client.post("/api/desktop/prepare-update").json() == {"ready": True}
        assert stopped == [True]
        assert client.post("/api/text/chats", json={}).status_code == 409


def test_source_launch_still_works_without_desktop_token(client):
    assert client.get("/api/system").status_code == 200
    assert client.get("/api/onboarding").json()["needs_setup"] is False
    assert client.post("/api/desktop/prepare-update").status_code == 400


def test_starters_are_pinned_and_small_is_available():
    profile = {"starter": {"repo": "Qwen/Qwen3-4B"}}
    recommended, small = starter(profile), starter(profile, small=True)
    assert recommended["size_bytes"] > small["size_bytes"]
    assert "/tree/" in recommended["source"]
    assert recommended["filename"].endswith(".gguf")
    assert small["license"] == "Apache-2.0"


def test_starter_matches_memory_and_gpu():
    gib = 1024**3

    def repo(ram, vram=0):
        gpu = {"total_bytes": vram * gib} if vram else None
        return starter({"ram_total": ram * gib, "gpu": gpu})["repo"]

    # First start downloads the version of each size that has no content filter.
    def unfiltered(size):
        return f"bartowski/mlabonne_Qwen3-{size}-abliterated-GGUF"

    assert repo(4) == unfiltered("0.6B")
    assert repo(7.7) == unfiltered("1.7B")  # an "8 GB" computer
    assert repo(15.7) == unfiltered("1.7B")  # a "16 GB" computer, CPU only
    assert repo(31.3) == unfiltered("4B")  # a "32 GB" computer
    assert repo(7.7, vram=6) == unfiltered("4B")
    assert repo(7.7, vram=8) == unfiltered("8B")  # a graphics card that holds the smarter model
    assert repo(31.3, vram=24) == unfiltered("8B")  # first start never downloads more than 8B
    assert starter({"ram_total": 64 * gib, "gpu": None}, small=True)["repo"] == unfiltered("0.6B")
    assert starter({"ram_total": 64 * gib, "gpu": None})["unfiltered"] is True
    # The Linux chat engine runs on the processor, so a graphics card there changes nothing.
    linux = {"ram_total": 15.7 * gib, "gpu": {"total_bytes": 24 * gib}, "platform": "Linux"}
    assert starter(linux)["repo"] == unfiltered("1.7B")
    assert {item["key"]: item["fit"] for item in gallery(linux)}["qwen3-8b-unfiltered"] == "slow"


def test_model_gallery_rates_each_model_for_the_computer():
    gib = 1024**3

    def fits(ram, vram=0):
        profile = {"ram_total": ram * gib, "gpu": {"total_bytes": vram * gib}}
        return {item["key"]: item["fit"] for item in gallery(profile)}

    small = fits(7.7)
    assert small["qwen3-0.6b-unfiltered"] == "good" and small["qwen3-4b-unfiltered"] == "slow"
    assert small["qwen3-8b-unfiltered"] == small["qwen3-14b-unfiltered"] == "too_large"
    laptop = fits(15.7)
    assert laptop["qwen3-1.7b-unfiltered"] == "good" and laptop["qwen3-8b-unfiltered"] == "slow"
    assert laptop["qwen3-14b-unfiltered"] == "slow"
    assert set(fits(15.7, vram=24).values()) == {"good"}
    gaming = fits(15.7, vram=8)
    assert gaming["qwen3-8b-unfiltered"] == "good" and gaming["qwen3-14b-unfiltered"] == "slow"
    # Only models without a content filter are offered, and the best one that fits is suggested.
    assert all(item["unfiltered"] for item in gallery({"ram_total": 15.7 * gib, "gpu": None}))
    strong = gallery({"ram_total": 31 * gib, "gpu": {"total_bytes": 16 * gib}})
    assert [item["key"] for item in strong if item["recommended"]] == ["qwen3-14b-unfiltered"]

    items = gallery({"ram_total": 15.7 * gib, "gpu": None})
    assert [item["key"] for item in items if item["recommended"]] == ["qwen3-1.7b-unfiltered"]
    assert len({item["key"] for item in GALLERY}) == len(GALLERY)
    for item in items:
        assert item["source"] == f"https://huggingface.co/{item['repo']}/tree/{item['revision']}"
        assert len(item["revision"]) == 40 and item["filename"].endswith(".gguf")
        assert item["license"] in {"Apache-2.0", "MIT"} and item["installed_id"] is None
    assert {item["fit"] for item in gallery({})} == {"unknown"}

    # Every model without a content filter says so; the suggested one is always one of them.
    unfiltered = {item["key"] for item in items if item["unfiltered"]}
    assert unfiltered == {f"qwen3-{size}-unfiltered" for size in ("0.6b", "1.7b", "4b", "8b", "14b")}
    assert all("abliterated" in item["repo"] for item in items if item["unfiltered"])
    assert not any("abliterated" in item["repo"] for item in items if not item["unfiltered"])
    for ram, vram in ((7.7, 0), (15.7, 0), (31, 0), (15.7, 8), (63, 24)):
        profile = {"ram_total": ram * gib, "gpu": {"total_bytes": vram * gib} if vram else None}
        assert [item["unfiltered"] for item in gallery(profile) if item["recommended"]] == [True]


def test_model_gallery_endpoint_marks_installed_models(client, app):
    listed = client.get("/api/text/models/recommended").json()
    assert [item["key"] for item in listed] == [item["key"] for item in GALLERY]
    assert sum(item["recommended"] for item in listed) == 1
    chosen = listed[1]
    app.state.store.put(
        "text_model",
        {
            "id": "fixture",
            "name": chosen["filename"].removesuffix(".gguf"),
            "repo": chosen["repo"],
            "path": f"/models/{chosen['filename']}",
        },
    )
    after = {item["key"]: item["installed_id"] for item in client.get("/api/text/models/recommended").json()}
    assert after.pop(chosen["key"]) == "fixture"
    assert not any(after.values())


def test_update_waits_for_jobs_and_resets_flags_when_shutdown_fails(settings):
    settings.desktop = True
    app = create_app(settings)
    finished = threading.Event()
    app.state.request_shutdown = lambda: None
    with TestClient(app, headers={"x-servus-client": "1"}) as client:
        jobs = app.state.jobs
        job = jobs.submit("desktop-fixture", "Working", lambda context: finished.wait(5))
        try:
            response = client.post("/api/desktop/prepare-update")
            assert response.status_code == 400
            assert not jobs.closing and not jobs.maintenance
        finally:
            finished.set()
        deadline = time.monotonic() + 5
        while jobs.outcome(job["id"])["status"] != "completed" and time.monotonic() < deadline:
            time.sleep(0.01)

        def fail():
            raise RuntimeError("Shutdown fixture")

        app.state.request_shutdown = fail
        with pytest.raises(RuntimeError, match="Shutdown fixture"):
            client.post("/api/desktop/prepare-update")
        assert not jobs.closing and not jobs.maintenance


def test_failed_first_reply_can_retry_without_redownloading(settings):
    settings.desktop = True
    app = create_app(settings)
    imports, checks = [], []

    def import_model(request, context):
        imports.append(request)
        model = {
            "id": "starter-fixture",
            "name": "Starter",
            "repo": request.source.split("huggingface.co/")[1].split("/tree/")[0],
            "filename": request.filename,
        }
        app.state.store.put("text_model", model)
        return model

    def reply(*args):
        checks.append(True)
        if len(checks) == 1:
            raise UserError("Temporary load failure")
        return {"content": "Hello."}

    with TestClient(app):
        service = Onboarding(
            app.state.store,
            app.state.jobs,
            SimpleNamespace(
                profile=lambda: {
                    "starter": {"repo": "Qwen/Qwen3-0.6B"},
                    "ram_total": 8 * 1024**3,
                    "gpu": None,
                }
            ),
            SimpleNamespace(import_hub=import_model),
            SimpleNamespace(reply=reply),
            SimpleNamespace(starter_skill=lambda _: None),
        )

        def wait(job):
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                result = app.state.jobs.outcome(job["id"])
                if result["status"] in {"completed", "failed", "cancelled"}:
                    return result
                time.sleep(0.01)
            raise AssertionError("Setup fixture timed out")

        assert wait(service.start(small=True))["status"] == "failed"
        assert service.state()["needs_setup"] is True
        assert wait(service.start(small=True))["status"] == "completed"
        assert len(imports) == 1
        assert service.state()["completed"] is True
        assert service.state()["model_id"] == "starter-fixture"


def test_failed_optional_runtime_is_never_activated(settings, monkeypatch, tmp_path):
    from servus.infrastructure.desktop import inference_runtime as runtime
    from servus.infrastructure.desktop.inference_runtime import RUNTIME_ID

    uv = tmp_path / "uv.exe"
    uv.write_bytes(b"fixture")
    monkeypatch.setenv("SERVUS_MANAGED_RUNTIME", "1")
    monkeypatch.setenv("SERVUS_UV_PATH", str(uv))
    monkeypatch.setattr(runtime.importlib.util, "find_spec", lambda _: None)
    monkeypatch.setattr(runtime.shutil, "disk_usage", lambda _: SimpleNamespace(free=32 * 1024**3))
    monkeypatch.setattr(
        runtime.subprocess, "Popen", lambda *args, **kwargs: SimpleNamespace(returncode=1, poll=lambda: 1)
    )
    activated = []
    monkeypatch.setattr(runtime, "activate", activated.append)
    context = SimpleNamespace(check=lambda: None, update=lambda *args: None, cancel=threading.Event())
    with pytest.raises(UserError, match="could not finish downloading"):
        runtime.ensure_torch(settings.data_dir, context)
    assert not activated
    assert not (settings.data_dir / "runtimes" / "inference" / RUNTIME_ID).exists()


def test_linux_runtime_library_aliases_stay_inside_archive(tmp_path):
    import io
    import tarfile

    from servus.infrastructure.llama_cpp.installation import unpack

    archive = tmp_path / "runtime.tar.gz"
    output = tmp_path / "output"
    output.mkdir()
    with tarfile.open(archive, "w:gz") as tar:
        real = tarfile.TarInfo("runtime/libllama.so.1.0")
        real.size = 7
        tar.addfile(real, io.BytesIO(b"library"))
        alias = tarfile.TarInfo("runtime/libllama.so.1")
        alias.type = tarfile.SYMTYPE
        alias.linkname = "libllama.so.1.0"
        tar.addfile(alias)
    unpack(archive, output)
    assert (output / "libllama.so.1").read_bytes() == b"library"
    assert not (output / "libllama.so.1").is_symlink()
    with tarfile.open(archive, "w:gz") as tar:
        alias = tarfile.TarInfo("outside")
        alias.type = tarfile.SYMTYPE
        alias.linkname = "../../private"
        tar.addfile(alias)
    with pytest.raises(UserError, match="outside"):
        unpack(archive, output)


def test_restored_desktop_uses_installed_executable(tmp_path, monkeypatch):
    from servus.infrastructure.desktop.launchers import restored_launchers

    executable = str(tmp_path / "Servus 'app'.exe")
    monkeypatch.setenv("SERVUS_DESKTOP_EXECUTABLE", executable)
    message = restored_launchers(tmp_path)
    assert "desktop workspace" in message
    windows = (tmp_path / "Start-Restored-Servus.ps1").read_text()
    assert "--data-dir=" in windows and "''app''" in windows
    linux = (tmp_path / "Start-Restored-Servus.sh").read_text()
    assert '"--data-dir=$workspace"' in linux
