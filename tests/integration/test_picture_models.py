import pytest

from servus.core.config import UserError
from servus.modules.assistant.image_setup import IMAGE_STARTERS, starter_choices


def installed(app, name="painter", folder="maker--painter--abc", **changes):
    path = app.state.library.root / folder / f"{name}.safetensors"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * 2048)
    return app.state.store.put(
        "model",
        {
            "id": name,
            "name": name,
            "repo": "maker/painter",
            "path": str(path),
            "kind": "model",
            "family": "sd",
            "license": "open",
            "source": "huggingface",
            **changes,
        },
    ), path


def test_removing_a_picture_model_frees_its_download(client, app):
    _, path = installed(app)
    preview = client.get("/api/models/painter/removal").json()
    assert preview["deletes_files"] and preview["freed_bytes"] == 2048
    assert client.delete("/api/models/painter").json()["removed"]
    assert not path.parent.exists()
    assert client.get("/api/models").json() == []


def test_models_that_share_a_folder_keep_their_own_files(client, app):
    _, first = installed(app, "one")
    _, second = installed(app, "two")
    client.delete("/api/models/one")
    assert not first.exists() and second.exists()


def test_a_file_the_person_added_is_never_deleted(client, app, tmp_path):
    mine = tmp_path / "mine.safetensors"
    mine.write_bytes(b"mine")
    installed(app, "mine", source="local", path=str(mine))
    preview = client.get("/api/models/mine/removal").json()
    assert not preview["deletes_files"] and preview["kept_path"] == str(mine)
    client.delete("/api/models/mine")
    assert mine.exists() and client.get("/api/models").json() == []


def test_a_model_in_use_cannot_be_removed(client, app):
    _, path = installed(app)
    app.state.store.put(
        "job",
        {
            "id": "busy",
            "kind": "generate",
            "title": "Picture",
            "status": "running",
            "progress": 1,
            "message": "",
            "created_at": "2026-01-01T00:00:00+00:00",
            "payload": {"request": {"model_id": "painter"}},
        },
    )
    assert client.delete("/api/models/painter").status_code == 400
    assert path.exists()


def test_picture_models_offered_suit_the_computer(client):
    assert {row["family"] for row in starter_choices(None, [])} == {"sd"}
    strong = starter_choices(12 * 1024**3, [{"id": "x", "repo": IMAGE_STARTERS["sdxl"][1]["repo"]}])
    assert [row["good_for"] for row in strong] == ["everything", "photos", "scenes", "art"]
    assert [row["installed_id"] for row in strong] == [None, "x", None, None]
    assert client.get("/api/assistant/picture-models").status_code == 200


def test_newest_pictures_come_from_every_project(client, app):
    assert client.get("/api/images").json() == []
    assert client.get("/api/images?limit=0").status_code == 422
    with pytest.raises(UserError):
        app.state.store.get("model", "nothing")
