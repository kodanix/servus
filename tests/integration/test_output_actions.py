import io
import json
import sqlite3
import zipfile
from pathlib import Path

import pytest
from PIL import Image

from servus.core.config import UserError
from servus.infrastructure.persistence.migrations import VERSION
from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository
from servus.modules.projects.repository import ProjectRepository


def fixture_images(app, count=3):
    project = ProjectRepository(app.state.store).create("Bulk gallery")
    outputs = [
        ImageRepository(app.state.store).save(
            project["id"],
            Image.new("RGB", (16, 24), "orange"),
            {
                "prompt": f"Image {i}",
                "model_name": "Fixture",
                "settings": {"width": 16, "height": 24},
                "request": {"prompt": f"Image {i}"},
                "seed": i,
            },
        )
        for i in range(count)
    ]
    return project, outputs


def test_favorites_and_export_preserve_each_image_and_settings(app, client):
    project, images = fixture_images(app)
    ids = [image["id"] for image in images[:2]]
    base = f"/api/projects/{project['id']}/outputs"
    assert client.put(base + "/favorites", json={"ids": ids, "favorite": True}).status_code == 200
    assert sum(r["favorite"] for r in client.get(base).json()) == 2
    response = client.post(base + "/export", json={"ids": ids})
    assert response.status_code == 200 and response.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(response.content)) as zipped:
        assert len(zipped.namelist()) == 5
        assert json.loads(zipped.read("selection.json"))["images"] == ids
        for image in images[:2]:
            assert (
                zipped.read(image["filename"])
                == ImageRepository(app.state.store).path(image["id"]).read_bytes()
            )
            record = json.loads(zipped.read(Path(image["filename"]).with_suffix(".json").name))
            assert record["seed"] == image["seed"] and record["request"] == image["request"]
    assert client.put(base + "/favorites", json={"ids": ids, "favorite": False}).status_code == 200
    assert not any(r["favorite"] for r in client.get(base).json())


def test_deletion_updates_cover_favorites_run_history_and_keeps_models(app, client, tmp_path):
    project, images = fixture_images(app)
    store = app.state.store
    ids = [image["id"] for image in images[1:]]
    ImageRepository(store).favorite(ids[0], True)
    weights = tmp_path / "model.safetensors"
    weights.write_bytes(b"keep-model")
    store.put("model", {"id": "model", "path": str(weights)})
    folder = Path(project["folder"]) / "automations" / "run"
    run = {
        "id": "run",
        "project_id": project["id"],
        "folder": str(folder),
        "output_ids": [i["id"] for i in images],
    }
    store.persist("automation_run", run, folder / "run.json")
    response = client.post(
        f"/api/projects/{project['id']}/outputs/delete", json={"ids": ids, "confirmation": "DELETE 2"}
    )
    assert response.status_code == 200 and not response.json()["cleanup_pending"]
    updated = store.get("project", project["id"])
    assert (
        updated["image_count"] == 1
        and updated["cover_id"] == images[0]["id"]
        and updated["favorite_ids"] == []
    )
    assert len(ImageRepository(store).list(project["id"])) == 1 and weights.read_bytes() == b"keep-model"
    for image in images[1:]:
        path = Path(project["folder"]) / "outputs" / image["filename"]
        assert not path.exists() and not path.with_suffix(".json").exists()
    history = json.loads((folder / "run.json").read_text())
    assert history["output_ids"] == [images[0]["id"]] and set(history["deleted_output_ids"]) == set(ids)


def test_wrong_project_confirmation_and_active_work_are_rejected_without_partial_changes(app, client):
    project, images = fixture_images(app)
    other, outside = fixture_images(app, 1)
    base = f"/api/projects/{project['id']}/outputs"
    for suffix, method, extra in [
        ("/favorites", "put", {"favorite": True}),
        ("/delete", "post", {"confirmation": "DELETE 2"}),
        ("/export", "post", {}),
    ]:
        response = getattr(client, method)(
            base + suffix, json={"ids": [images[0]["id"], outside[0]["id"]], **extra}
        )
        assert response.status_code == 400
    assert len(ImageRepository(app.state.store).list(project["id"])) == 3
    assert (
        client.post(base + "/delete", json={"ids": [images[0]["id"]], "confirmation": "DELETE 9"}).status_code
        == 400
    )
    app.state.store.put(
        "job", {"id": "busy", "kind": "generate", "project_id": project["id"], "status": "running"}
    )
    assert (
        client.post(base + "/delete", json={"ids": [images[0]["id"]], "confirmation": "DELETE 1"}).status_code
        == 400
    )
    assert ImageRepository(app.state.store).path(images[0]["id"]).exists()
    app.state.store.remove_records([("job", "busy")])


def test_traversal_and_model_assets_are_never_deleted(app, client, tmp_path):
    project, images = fixture_images(app, 1)
    base = f"/api/projects/{project['id']}/outputs"
    store = app.state.store
    outside = tmp_path / "outside.png"
    outside.write_bytes(b"keep-outside")
    store.put("output", {**images[0], "filename": str(outside)})
    assert (
        client.post(base + "/delete", json={"ids": [images[0]["id"]], "confirmation": "DELETE 1"}).status_code
        == 400
    )
    assert outside.read_bytes() == b"keep-outside"
    store.put("output", images[0])
    model_path = ImageRepository(store).path(images[0]["id"]).with_suffix(".json")
    store.put(
        "text_model", {"id": "protected", "path": str(tmp_path / "weights"), "config_path": str(model_path)}
    )
    assert (
        client.post(base + "/delete", json={"ids": [images[0]["id"]], "confirmation": "DELETE 1"}).status_code
        == 400
    )
    assert model_path.exists()


def test_interrupted_cleanup_is_replayed_on_restart(app, client, monkeypatch):
    project, images = fixture_images(app, 1)
    path = ImageRepository(app.state.store).path(images[0]["id"])
    original = Path.unlink

    def busy(self, *args, **kwargs):
        if self == path:
            raise PermissionError("File in use")
        return original(self, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", busy)
        response = client.post(
            f"/api/projects/{project['id']}/outputs/delete",
            json={"ids": [images[0]["id"]], "confirmation": "DELETE 1"},
        )
    assert response.json()["cleanup_pending"] and path.exists()
    assert ImageRepository(app.state.store).list(project["id"]) == []
    reopened = Store(app.state.store.settings)
    assert not path.exists() and not path.with_suffix(".json").exists()
    assert reopened.db.execute("select count(*) from file_deletes").fetchone()[0] == 0
    reopened.close()


def test_v1_migration_backs_up_and_preserves_records(settings):
    settings.prepare()
    with sqlite3.connect(settings.data_dir / "library.sqlite3") as db:
        db.execute("CREATE TABLE records (kind TEXT, id TEXT PRIMARY KEY, body TEXT)")
        db.execute("INSERT INTO records VALUES ('project', 'keep', '{\"id\":\"keep\"}')")
        db.execute("PRAGMA user_version=1")
    store = Store(settings)
    assert store.get("project", "keep") == {"id": "keep"}
    assert store.db.execute("PRAGMA user_version").fetchone()[0] == VERSION
    assert list((settings.data_dir / "upgrade-backups").glob("catalogue-v1-*.sqlite3"))
    store.close()


def test_deletion_replay_rejects_paths_outside_outputs(settings, tmp_path):
    settings.prepare()
    store = Store(settings)
    keep = tmp_path / "keep.json"
    keep.write_text("keep")
    with store.db:
        store.db.execute("INSERT INTO file_deletes (path) VALUES (?)", (str(keep),))
    with pytest.raises(UserError):
        store.flush_files()
    assert keep.read_text() == "keep"
    store.close()
