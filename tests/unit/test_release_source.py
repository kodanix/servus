import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "release_source", Path(__file__).resolve().parents[2] / "scripts/release-source.py"
)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


def test_release_rejects_private_paths_even_if_git_tracks_them(tmp_path):
    private = [
        "data/library.sqlite3", "Projects/private/notes.md", "artifacts/screenshots.png",
        "desktop/.release-keys/update.pem", "desktop/runtime/python.exe", ".env", "model.gguf",
    ]
    accepted, errors = release.inspect_sources(tmp_path, [Path(name) for name in private])
    assert not accepted
    assert len(errors) == len(private)


def test_release_checks_content_without_echoing_secrets(tmp_path):
    secret = "hf_" + "sensitive" * 8
    (tmp_path / "settings.txt").write_text(secret)
    (tmp_path / "README.md").write_text("Public source")
    accepted, errors = release.inspect_sources(tmp_path, [Path("settings.txt"), Path("README.md")])
    assert accepted == [Path("README.md")]
    assert len(errors) == 1
    assert secret not in errors[0]


def test_release_does_not_publish_machine_paths(tmp_path):
    (tmp_path / "report.md").write_text(str(Path.home() / "private.txt"))
    accepted, errors = release.inspect_sources(tmp_path, [Path("report.md")])
    assert not accepted
    assert errors == ["report.md: contains the build user's home path"]
