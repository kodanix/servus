import hashlib
import json
from pathlib import Path

from PIL import Image

from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository


def test_rename_archive_restore_keep_images_drafts_and_folder(client, app):
    project = client.post("/api/projects", json={"name": "Before"}).json()
    url = f"/api/projects/{project['id']}"
    draft = {
        "prompt": "Keep this idea",
        "negative_prompt": "blur",
        "model_id": "base",
        "aspect": "portrait",
        "quality": "best",
        "count": 3,
        "seed": 7319,
        "lora_id": "adapter",
        "lora_strength": 1.2,
    }
    client.put(f"{url}/draft", json=draft)
    output = ImageRepository(app.state.store).save(project["id"], Image.new("RGB", (12, 12)), {"seed": 4})
    client.put(f"/api/outputs/{output['id']}/favorite", json={"favorite": True})
    image = ImageRepository(app.state.store).path(output["id"])
    original = image.read_bytes()
    history = Path(project["folder"]) / "training-settings.json"
    history.write_text('{"steps":400,"rank":8,"learning_rate":0.0001}')
    renamed = client.patch(url, json={"name": "  After  "}).json()
    assert renamed["name"] == "After"
    assert renamed["folder"] == project["folder"]
    assert renamed["draft"]["prompt"] == "Keep this idea"
    assert client.patch(url, json={"name": " "}).status_code == 422
    assert client.patch(url, json={"archived": True}).json()["archived"] is True
    assert client.get(f"/api/images/{output['id']}").status_code == 200
    response = client.post(f"{url}/generate", json={"model_id": "unused", "prompt": "lake"})
    assert response.status_code == 400 and "Restore" in response.json()["detail"]
    restored = client.patch(url, json={"archived": False}).json()
    assert restored["image_count"] == 1 and restored["cover_id"] == output["id"]
    assert restored["draft"] == draft and restored["favorite_ids"] == [output["id"]]
    assert image.read_bytes() == original
    assert json.loads(history.read_text()) == {"steps": 400, "rank": 8, "learning_rate": 0.0001}
    on_disk = json.loads((Path(project["folder"]) / "project.json").read_text())
    assert on_disk["name"] == "After" and on_disk["archived"] is False


def test_archive_refuses_queued_work(client, app):
    project = client.post("/api/projects", json={"name": "Busy"}).json()
    app.state.store.put("job", {"id": "pending", "status": "queued", "project_id": project["id"]})
    response = client.patch(f"/api/projects/{project['id']}", json={"archived": True})
    assert response.status_code == 400
    assert app.state.store.get("project", project["id"])["archived"] is False


def test_favorites_survive_restart_without_changing_original_files(client, app, settings):
    first = client.post("/api/projects", json={"name": "First"}).json()
    second = client.post("/api/projects", json={"name": "Second"}).json()
    output = ImageRepository(app.state.store).save(first["id"], Image.new("RGB", (12, 12)), {"seed": 42})
    path = ImageRepository(app.state.store).path(output["id"])
    before = {p: hashlib.sha256(p.read_bytes()).hexdigest() for p in (path, path.with_suffix(".json"))}
    url = f"/api/outputs/{output['id']}/favorite"
    for _ in range(2):
        assert client.put(url, json={"favorite": True}).json()["favorite"] is True
    reopened = Store(settings)
    try:
        assert ImageRepository(reopened).list(first["id"])[0]["favorite"] is True
        assert ImageRepository(reopened).list(second["id"]) == []
    finally:
        reopened.close()
    assert json.loads((Path(first["folder"]) / "project.json").read_text())["favorite_ids"] == [output["id"]]
    assert client.put(url, json={"favorite": False}).json()["favorite"] is False
    assert all(hashlib.sha256(p.read_bytes()).hexdigest() == digest for p, digest in before.items())
    assert client.put("/api/outputs/missing/favorite", json={"favorite": True}).status_code == 400


def test_legacy_client_header_remains_compatible(client):
    response = client.post(
        "/api/projects", json={"name": "Legacy"}, headers={"x-servus-client": "", "x-simpler-client": "1"}
    )
    assert response.status_code == 201
