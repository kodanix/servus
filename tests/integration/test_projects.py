import json
from pathlib import Path

from PIL import Image

from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository


def test_project_and_images_survive_catalogue_reopen(client, app, settings):
    response = client.post("/api/projects", json={"name": "Blue / hour"})
    assert response.status_code == 201
    project = response.json()
    folder = Path(project["folder"])
    assert folder.parent == settings.projects_dir
    assert json.loads((folder / "project.json").read_text())["name"] == "Blue / hour"
    record = ImageRepository(app.state.store).save(
        project["id"], Image.new("RGB", (64, 64), "navy"), {"prompt": "lake", "seed": 42}
    )
    response = client.get(f"/api/images/{record['id']}")
    assert response.status_code == 200 and response.headers["content-type"] == "image/png"
    path = folder / "outputs" / record["filename"]
    assert json.loads(path.with_suffix(".json").read_text())["seed"] == 42
    with Image.open(path) as image:
        assert json.loads(image.info["servus"])["prompt"] == "lake"
    second = Store(settings)
    try:
        assert second.get("project", project["id"])["image_count"] == 1
        assert ImageRepository(second).list(project["id"])[0]["id"] == record["id"]
    finally:
        second.close()


def test_duplicate_project_names_get_distinct_folders(client):
    first = client.post("/api/projects", json={"name": "CON"}).json()
    second = client.post("/api/projects", json={"name": "CON"}).json()
    assert first["folder"] != second["folder"]
    assert Path(first["folder"]).is_dir()


def test_draft_saved_without_model_and_can_be_cleared(client):
    project = client.post("/api/projects", json={"name": "draft"}).json()
    url = f"/api/projects/{project['id']}/draft"
    assert client.put(url, json={"prompt": "a new idea"}).status_code == 200
    response = client.put(url, json={"prompt": ""})
    assert response.status_code == 200
    assert response.json()["draft"]["prompt"] == ""


def test_blank_name_and_missing_parent_are_actionable(client, tmp_path):
    assert client.post("/api/projects", json={"name": "  "}).status_code == 422
    response = client.post("/api/projects", json={"name": "test", "parent_folder": str(tmp_path / "missing")})
    assert response.status_code == 400
    assert "existing parent" in response.json()["detail"]


def test_custom_project_parent(client, tmp_path):
    chosen = tmp_path / "chosen"
    chosen.mkdir()
    result = client.post("/api/projects", json={"name": "New idea", "parent_folder": str(chosen)}).json()
    assert Path(result["folder"]).parent == chosen


def test_generation_without_model_does_not_enqueue(client):
    project = client.post("/api/projects", json={"name": "test"}).json()
    response = client.post(
        f"/api/projects/{project['id']}/generate", json={"model_id": "missing", "prompt": "A landscape"}
    )
    assert response.status_code == 400
    assert client.get("/api/jobs").json() == []


def test_image_record_cannot_escape_output_directory(client, app, tmp_path):
    project = client.post("/api/projects", json={"name": "test"}).json()
    secret = tmp_path / "secret.txt"
    secret.write_text("private")
    app.state.store.put("output", {"id": "bad", "project_id": project["id"], "filename": str(secret)})
    assert client.get("/api/images/bad").status_code == 400


def test_local_api_rejects_cross_origin_and_missing_header(client):
    response = client.post(
        "/api/projects", json={"name": "bad"}, headers={"Origin": "https://elsewhere.example"}
    )
    assert response.status_code == 403
    response = client.post("/api/projects", json={"name": "bad"}, headers={"x-servus-client": ""})
    assert response.status_code == 403
    assert client.get("/api/system", headers={"Host": "attacker.example"}).status_code == 400


def test_valid_same_origin_request_and_security_headers(client):
    response = client.post("/api/projects", json={"name": "good"}, headers={"Origin": "http://testserver"})
    assert response.status_code == 201
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert "frame-ancestors 'none'" in response.headers["Content-Security-Policy"]
