import json
from pathlib import Path

import pytest

from servus.infrastructure.persistence.store import Store


@pytest.mark.parametrize(
    ("template_id", "folders"),
    [
        ("text-to-image", ["outputs"]),
        ("speech-to-text", ["inputs/audio", "outputs/transcripts"]),
        ("text-to-speech", ["inputs/scripts", "outputs/audio"]),
        ("custom", ["inputs", "outputs"]),
    ],
)
def test_template_prepares_folders_and_survives_draft_archive_and_restart(
    client, settings, template_id, folders
):
    response = client.post(
        "/api/projects",
        json={"name": "Template fixture", "template_id": template_id, "brief": "  A useful brief  "},
    )
    assert response.status_code == 201
    project = response.json()
    folder = Path(project["folder"])
    assert all((folder / path).is_dir() for path in folders)
    assert project["template_id"] == template_id and project["brief"] == "A useful brief"
    url = f"/api/projects/{project['id']}"
    assert client.put(url + "/draft", json={"prompt": "Keep the settings too"}).status_code == 200
    assert client.patch(url, json={"archived": True}).status_code == 200
    restored = client.patch(url, json={"archived": False, "brief": "Edited brief"}).json()
    assert restored["template_id"] == template_id and restored["brief"] == "Edited brief"
    assert restored["draft"]["prompt"] == "Keep the settings too"
    assert json.loads((folder / "project.json").read_text(encoding="utf-8"))["template_id"] == template_id
    assert client.get("/api/jobs").json() == []
    reopened = Store(settings)
    try:
        assert reopened.get("project", project["id"])["template_id"] == template_id
        assert reopened.list("model") == [] and reopened.list("text_model") == []
    finally:
        reopened.close()


def test_audio_templates_disclose_missing_runner_and_catalogue_is_read_only(client, settings):
    before = list(settings.projects_dir.iterdir())
    response = client.get("/api/projects/templates")
    assert response.status_code == 200
    templates = {item["id"]: item for item in response.json()}
    assert set(templates) == {"text-to-image", "speech-to-text", "text-to-speech", "custom"}
    for key in ("speech-to-text", "text-to-speech"):
        assert templates[key]["setup_required"] is True
        assert "not available yet" in templates[key]["setup_note"]
    assert list(settings.projects_dir.iterdir()) == before
    assert client.get("/api/jobs").json() == []


def test_legacy_project_defaults_and_invalid_template_have_no_side_effects(client, app, settings):
    project = client.post("/api/projects", json={"name": "Existing flow"}).json()
    assert project["template_id"] == "text-to-image"
    legacy = {key: value for key, value in project.items() if key not in {"template_id", "brief"}}
    app.state.store.put("project", legacy)
    assert client.get("/api/projects").status_code == 200
    before = list(settings.projects_dir.iterdir())
    for payload in ({"template_id": "../../elsewhere"}, {"brief": "x" * 2001}):
        assert client.post("/api/projects", json={"name": "Invalid", **payload}).status_code == 422
    assert list(settings.projects_dir.iterdir()) == before
    assert "template_id" not in app.state.store.get("project", project["id"])
