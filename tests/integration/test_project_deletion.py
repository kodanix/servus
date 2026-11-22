import json
import os
import subprocess
from pathlib import Path

import pytest
from PIL import Image

from servus.core.config import UserError
from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository
from servus.modules.projects.deletion import OWNED_KINDS


def project(client, name="Disposable", parent=None):
    response = client.post("/api/projects", json={"name": name, "parent_folder": parent})
    assert response.status_code == 201
    return response.json()


def delete(client, item, confirmation=None):
    return client.request(
        "DELETE",
        f"/api/projects/{item['id']}",
        json={
            "confirmation": item["name"] if confirmation is None else confirmation,
        },
    )


def test_delete_removes_entire_project_and_owned_catalogue_only(client, app, settings):
    item, other = project(client), project(client, "Keep me")
    store = app.state.store
    folder = Path(item["folder"])
    output = ImageRepository(store).save(item["id"], Image.new("RGB", (4, 4)), {"seed": 23})
    extra = folder / "notes" / "nested"
    extra.mkdir(parents=True)
    (extra / "user-file.txt").write_text("part of this project")
    for kind in OWNED_KINDS:
        if kind == "sandbox":
            for prefix, owner in (("owned-", item), ("other-", other)):
                workspace = client.post("/api/sandboxes", json={"project_id": owner["id"]}).json()
                workspace["id"] = prefix + kind
                previous_folder = Path(workspace["folder"])
                workspace["folder"] = str(previous_folder.with_name(workspace["id"]))
                previous_folder.rename(workspace["folder"])
                original_id = previous_folder.name
                store.remove_records([("sandbox", original_id)])
                store.put(kind, workspace)
            continue
        store.put(kind, {"id": "owned-" + kind, "project_id": item["id"], "status": "completed"})
        store.put(kind, {"id": "other-" + kind, "project_id": other["id"], "status": "completed"})
    model_path = settings.data_dir / "models" / "keep.safetensors"
    model_path.write_bytes(b"shared weights")
    model = {"id": "shared", "path": str(model_path), "name": "Keep weights", "kind": "model"}
    store.put("model", model)
    store.put("chat", {"id": "chat-keep", "messages": []})
    store.put("workflow", {"id": "global-workflow", "name": "Keep definition"})
    preview = client.get(f"/api/projects/{item['id']}/deletion").json()
    assert preview["counts"]["output"] == 2
    assert preview["preserved_models"] == []
    assert delete(client, item).status_code == 200
    assert not folder.exists() and Path(other["folder"]).is_dir()
    assert client.get(f"/api/images/{output['id']}").status_code == 400
    assert [p["id"] for p in client.get("/api/projects").json()] == [other["id"]]
    assert model_path.read_bytes() == b"shared weights" and store.get("model", "shared") == model
    assert store.get("chat", "chat-keep") and store.get("workflow", "global-workflow")
    for kind in OWNED_KINDS:
        assert [record["id"] for record in store.list(kind)] == ["other-" + kind]
    reopened = Store(settings)
    try:
        with pytest.raises(UserError):
            reopened.get("project", item["id"])
        assert reopened.get("model", "shared") == model
    finally:
        reopened.close()


def test_project_owned_registered_image_text_models_and_configs_are_preserved(client, app, settings):
    item = project(client)
    folder = Path(item["folder"])
    weights = folder / "training" / "finished.safetensors"
    weights.parent.mkdir()
    weights.write_bytes(b"trained model weights")
    configs = folder / "model-config"
    configs.mkdir()
    (configs / "config.json").write_text("{}")
    text_model = folder / "local-chat"
    text_model.mkdir()
    (text_model / "model.safetensors").write_bytes(b"chat weights")
    (text_model / "tokenizer.json").write_text("{}")
    lora = {
        "id": "lora",
        "name": "My LoRA",
        "kind": "lora",
        "path": str(weights),
        "config_path": str(configs),
        "base_model_id": "base",
        "custom_labels": ["favorite style"],
    }
    app.state.store.put("model", lora)
    app.state.store.put("text_model", {"id": "text", "name": "My chat", "path": str(text_model)})
    preview = client.get(f"/api/projects/{item['id']}/deletion").json()
    assert set(preview["preserved_models"]) == {"My LoRA", "My chat"}
    assert delete(client, item).status_code == 200
    saved = app.state.store.get("model", "lora")
    assert Path(saved["path"]).is_relative_to(settings.data_dir / "models")
    assert Path(saved["path"]).read_bytes() == b"trained model weights"
    assert (Path(saved["config_path"]) / "config.json").read_text() == "{}"
    assert saved["base_model_id"] == "base" and saved["custom_labels"] == ["favorite style"]
    saved_text = app.state.store.get("text_model", "text")
    assert Path(saved_text["path"]).is_relative_to(settings.data_dir / "text-models")
    assert (Path(saved_text["path"]) / "model.safetensors").read_bytes() == b"chat weights"
    assert not folder.exists()


def test_delete_requires_exact_name_and_idle_worker(client, app):
    item = project(client, "Exact Name")
    assert delete(client, item, "exact name").status_code == 400
    assert client.request("DELETE", f"/api/projects/{item['id']}", json={}).status_code == 422
    app.state.store.put("job", {"id": "busy", "kind": "import", "status": "queued", "project_id": None})
    response = delete(client, item)
    assert response.status_code == 400 and "current work" in response.json()["detail"]
    assert Path(item["folder"]).is_dir()


def test_delete_validates_manifest_protected_roots_and_overlapping_projects(client, app, settings):
    item = project(client)
    folder = Path(item["folder"])
    marker = folder / "project.json"
    original = marker.read_text()
    marker.write_text(json.dumps({**item, "id": "different"}))
    assert delete(client, item).status_code == 400
    marker.write_text(original)
    app.state.store.put("project", {**item, "folder": str(settings.data_dir)})
    assert delete(client, item).status_code == 400 and settings.data_dir.exists()
    app.state.store.put("project", item)
    nested = project(client, "Nested", str(folder))
    assert delete(client, item).status_code == 400
    assert delete(client, nested).status_code == 400
    assert marker.exists() and Path(nested["folder"]).is_dir()


def test_linked_project_children_do_not_delete_external_files(client, tmp_path):
    item = project(client)
    folder = Path(item["folder"])
    external = tmp_path / "external"
    external.mkdir()
    sentinel = external / "keep.txt"
    sentinel.write_text("keep this")
    link = folder / "linked-folder"
    if os.name == "nt":
        subprocess.run(
            ["cmd.exe", "/c", "mklink", "/J", str(link), str(external)],
            check=True,
            capture_output=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    else:
        link.symlink_to(external, target_is_directory=True)
    try:
        result = delete(client, item)
        assert result.status_code == 400 and "linked" in result.json()["detail"]
        assert sentinel.read_text() == "keep this" and folder.exists()
    finally:
        if os.name == "nt":
            link.rmdir()
        else:
            link.unlink()


def test_model_copy_failure_keeps_original_project(client, app, monkeypatch):
    item = project(client)
    weights = Path(item["folder"]) / "model.safetensors"
    weights.write_bytes(b"original")
    record = {"id": "inside", "name": "Inside", "path": str(weights)}
    app.state.store.put("model", record)

    def fail(*args, **kwargs):
        raise PermissionError("Cannot copy")

    monkeypatch.setattr("servus.modules.projects.deletion.shutil.copy2", fail)
    result = delete(client, item)
    assert result.status_code == 400 and "No project files were deleted" in result.json()["detail"]
    assert weights.read_bytes() == b"original" and app.state.store.get("model", "inside") == record


def test_filesystem_failure_keeps_retryable_project_and_model(client, app, monkeypatch):
    item = project(client)
    folder = Path(item["folder"])
    model = folder / "trained.safetensors"
    model.write_bytes(b"weights")
    app.state.store.put("model", {"id": "trained", "name": "Trained", "path": str(model)})

    def fail(*args, **kwargs):
        raise PermissionError("Locked folder")

    with monkeypatch.context() as patch:
        patch.setattr("servus.modules.projects.deletion.shutil.rmtree", fail)
        response = delete(client, item)
    assert response.status_code == 400 and "retry" in response.json()["detail"]
    assert (folder / "project.json").is_file()
    assert app.state.store.get("project", item["id"])
    saved = Path(app.state.store.get("model", "trained")["path"])
    assert saved.read_bytes() == b"weights" and not saved.is_relative_to(folder)
    assert delete(client, item).status_code == 200
    assert saved.read_bytes() == b"weights"


def test_archived_custom_folder_can_be_deleted_without_touching_parent(client, tmp_path):
    parent = tmp_path / "custom"
    parent.mkdir()
    sentinel = parent / "keep.txt"
    sentinel.write_text("keep")
    item = project(client, parent=str(parent))
    client.patch(f"/api/projects/{item['id']}", json={"archived": True})
    assert delete(client, item).status_code == 200
    assert sentinel.read_text() == "keep"
