import os
import shutil
import subprocess
import sys
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.infrastructure.filesystem.repositories import git_view, repository_files
from servus.infrastructure.filesystem.workspace_files import digest
from servus.infrastructure.persistence.store import Store
from servus.infrastructure.processes import bounded_output
from servus.modules.projects.repository import ProjectRepository
from servus.modules.repositories.schemas import ProposePatch, RepositoryImport
from servus.modules.repositories.service import Repositories
from servus.modules.sandboxes.service import Sandboxes
from servus.runtime.jobs import Jobs


@pytest.fixture
def code_service(settings, tmp_path):
    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store)
    sandboxes = Sandboxes(store, jobs)
    service = Repositories(store, sandboxes)
    project = ProjectRepository(store).create("Code fixture")
    source = tmp_path / "source"
    source.mkdir()
    (source / "main.py").write_bytes(b'print("before")\n')
    record = service.import_folder(RepositoryImport(project_id=project["id"], path=str(source), name="Code"))
    yield service, record, source
    jobs.close()
    store.close()


def propose(service, record, content='print("after")\n'):
    before = service.sandboxes.files(service.workspace(record["id"]))["main.py"]
    return service.propose(
        record["id"],
        ProposePatch(files=[{"path": "main.py", "expected_sha256": digest(before), "content": content}]),
    )


def test_code_patch_apply_undo_never_changes_original(code_service):
    service, record, source = code_service
    patch = propose(service, record)
    assert '-print("before")' in patch["diff"]
    assert service.apply(patch["id"])["status"] == "applied"
    assert service.sandboxes.files(service.workspace(record["id"]))["main.py"] == b'print("after")\n'
    assert (source / "main.py").read_text(encoding="utf-8") == 'print("before")\n'
    assert service.apply(patch["id"], undo=True)["status"] == "undone"
    assert service.sandboxes.files(service.workspace(record["id"]))["main.py"] == b'print("before")\n'


def test_patch_conflict_preserves_all_files(code_service):
    service, record, _ = code_service
    patch = propose(service, record)
    workspace = service.workspace(record["id"])
    service.sandboxes.save_snapshot(workspace, {"main.py": b"new user change"})
    with pytest.raises(UserError, match="changed"):
        service.apply(patch["id"])
    assert service.sandboxes.files(service.workspace(record["id"]))["main.py"] == b"new user change"


def test_patch_pointer_rollback_is_atomic(code_service, monkeypatch):
    service, record, _ = code_service
    patch = propose(service, record)
    before = service.workspace(record["id"])["current_snapshot"]

    def fail(*args):
        raise RuntimeError("Injected commit failure")

    monkeypatch.setattr(service, "save_patch", fail)
    with pytest.raises(RuntimeError):
        service.apply(patch["id"])
    assert service.workspace(record["id"])["current_snapshot"] == before
    assert service.store.get("repository_patch", patch["id"])["status"] == "proposed"


def test_creation_conflicts_detect_new_empty_file(code_service):
    service, record, _ = code_service
    patch = service.propose(
        record["id"],
        ProposePatch(files=[{"path": "new.txt", "content": "planned", "expected_sha256": digest(b"")}]),
    )
    workspace = service.workspace(record["id"])
    files = service.sandboxes.files(workspace)
    service.sandboxes.save_snapshot(workspace, {**files, "new.txt": b""})
    with pytest.raises(UserError, match="created or removed"):
        service.apply(patch["id"])


def test_case_conflict_rejected_during_preview(code_service):
    service, record, _ = code_service
    with pytest.raises(UserError, match="letter case"):
        service.propose(
            record["id"],
            ProposePatch(
                files=[{"path": "Main.py", "content": "wrong case", "expected_sha256": digest(b"")}]
            ),
        )


def test_repository_input_contains_cited_code_and_immutable_source(code_service):
    service, record, _ = code_service
    value = service.task_input(
        {"source_id": record["id"], "query": "", "max_items": 5},
        record["project_id"],
        SimpleNamespace(check=lambda: None),
    )
    source = value["sources"][0]
    assert 'print("before")' in value["text"]
    assert source["sha256"] == digest(b'print("before")\n')
    service.apply(propose(service, record)["id"])
    assert service.source(record["id"], source["name"], source["snapshot_id"])[1] == b'print("before")\n'
    record["source_enabled"] = False
    service.store.put("repository", record)
    assert service.task_input(
        {"source_id": record["id"]}, record["project_id"], SimpleNamespace(check=lambda: None)
    )["sources"]
    with pytest.raises(UserError, match="Reconnect"):
        service.git(record["id"], "status")


def test_repository_scope_and_patch_folder_are_checked(code_service, tmp_path):
    service, record, _ = code_service
    with pytest.raises(UserError, match="another project"):
        service.get(record["id"], "other-project")
    record["folder"] = str(tmp_path)
    service.store.put("repository", record)
    with pytest.raises(UserError, match="belongs"):
        service.get(record["id"])


def test_reconnect_changes_external_binding_without_replacing_copy(code_service, tmp_path):
    from servus.modules.repositories.schemas import RepositorySource

    service, record, _ = code_service
    before = service.workspace(record["id"])["current_snapshot"]
    service.configure_source(record["id"], RepositorySource(enabled=False))
    other = tmp_path / "another-source"
    other.mkdir()
    (other / "main.py").write_text("another checkout", encoding="utf-8")
    changed = service.configure_source(record["id"], RepositorySource(enabled=True, path=str(other)))
    assert changed["source_path"] == str(other)
    assert service.workspace(record["id"])["current_snapshot"] == before


def test_import_ignores_secrets_and_prunes_linked_directories(tmp_path):
    root = tmp_path / "root"
    root.mkdir()
    (root / "main.py").write_text("safe", encoding="utf-8")
    (root / "credentials.json").write_text("private", encoding="utf-8")
    (root / ".env").write_text("private", encoding="utf-8")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "private.py").write_text("outside", encoding="utf-8")
    try:
        (root / "linked").symlink_to(outside, target_is_directory=True)
    except OSError:
        pass
    _, files, _ = repository_files(root)
    assert set(files) == {"main.py"}


def test_process_output_is_bounded_before_capture():
    code, output, truncated = bounded_output(
        [sys.executable, "-c", 'import sys;sys.stdout.buffer.write(b"x"*8000000)'],
        env=os.environ.copy(),
        limit=4096,
    )
    assert truncated
    assert len(output) == 4096


@pytest.mark.skipif(not shutil.which("git"), reason="Git is optional")
def test_git_view_filters_secrets_and_refuses_custom_filters(tmp_path):
    root = tmp_path / "git-source"
    root.mkdir()

    def git(*args):
        subprocess.run(
            ["git", "-C", str(root), *args], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE
        )

    git("init")
    (root / "main.py").write_text("before", encoding="utf-8")
    (root / "credentials.json").write_text("private-before", encoding="utf-8")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Fixture")
    (root / "main.py").write_text("after", encoding="utf-8")
    (root / "credentials.json").write_text("private-after", encoding="utf-8")
    result = git_view(root, "diff")
    assert "+after" in result["text"]
    assert "private-after" not in result["text"]
    git("config", "filter.unsafe.clean", "arbitrary executable")
    with pytest.raises(UserError, match="custom Git filters"):
        git_view(root, "diff")
