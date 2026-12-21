import threading
import time
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.infrastructure.persistence.store import Store
from servus.modules.projects.repository import ProjectRepository
from servus.modules.tasks.schemas import FolderGrant, RunTask, Schedule, TaskDefinition
from servus.modules.tasks.service import Tasks
from servus.runtime.jobs import LANES, Jobs


def finish(service, identity):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        run = service.get_run(identity)
        if run["status"] not in {"queued", "running"}:
            return run
        time.sleep(0.01)
    pytest.fail("Task did not finish")


@pytest.fixture
def task_service(settings, monkeypatch):
    monkeypatch.setitem(LANES, "task", 2)
    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store)
    project = ProjectRepository(store).create("Task fixture")
    engine = SimpleNamespace(
        resolve=lambda *args: {"id": "model", "name": "Fixture"},
        lane=lambda model: "compute",
        reply=lambda model, snapshot, settings, context, progress: {
            "content": "Draft based on supplied inputs",
            "output_tokens": 7,
        },
    )
    documents = SimpleNamespace(
        retrieve=lambda *args, **kwargs: {
            "context": "[S1] Vendor quote: EUR 120.",
            "excerpts": [
                {
                    "citation": "S1",
                    "document_id": "quote",
                    "name": "Quote.pdf",
                    "locator": "Page 1",
                    "text": "Vendor quote: EUR 120.",
                }
            ],
        }
    )
    service = Tasks(store, jobs, engine, documents, None)
    yield service, project, engine
    service.close()
    jobs.close()
    store.close()


def test_task_runs_use_immutable_settings_and_keep_citations(task_service):
    service, project, engine = task_service
    entered, release = threading.Event(), threading.Event()
    inputs = []

    def reply(model, snapshot, settings, context, progress):
        inputs.append(snapshot)
        entered.set()
        assert release.wait(3)
        return {"content": "The quote is EUR 120 [S1]."}

    engine.reply = reply
    task = service.save(
        TaskDefinition(
            name="Compare",
            project_id=project["id"],
            kind="document_answer",
            model_id="model",
            instructions="Use euros",
            settings={"auto_compact": False},
            document_ids=["quote"],
        )
    )
    run = service.run(task["id"], RunTask(input_text="What is the price?"))
    assert entered.wait(3)
    service.save(
        TaskDefinition(
            name="Changed",
            project_id=project["id"],
            kind="document_answer",
            model_id="model",
            instructions="Use dollars",
            document_ids=["quote"],
        ),
        task["id"],
    )
    release.set()
    result = finish(service, run["id"])
    assert result["status"] == "completed"
    assert result["snapshot"]["definition"]["instructions"] == "Use euros"
    assert result["sources"][0]["document_id"] == "quote"
    assert "EUR 120" in result["result"]["text"]
    assert "source data" in inputs[0]["system_prompt"]
    assert inputs[0]["auto_compact"] is False


def test_table_review_uses_exact_values_without_a_model(task_service):
    service, project, engine = task_service
    engine.reply = lambda *args: pytest.fail("A CSV review does not require an LLM")
    task = service.save(TaskDefinition(name="Review table", project_id=project["id"], kind="table_review"))
    run = service.run(task["id"], RunTask(input_text="Name,Amount\nA,10.5\nB,2\nB,2\nC,\n"))
    result = finish(service, run["id"])
    assert result["status"] == "completed"
    assert result["result"]["table"]["rows"] == 4
    assert result["result"]["table"]["duplicate_rows"] == 1
    assert result["result"]["table"]["columns"][1]["sum"] == "14.5"


def test_schedule_claims_once_and_restarts_do_not_replay(task_service, monkeypatch):
    service, project, _ = task_service
    task = service.save(
        TaskDefinition(
            name="Scheduled table",
            project_id=project["id"],
            kind="table_review",
            input_text="A,B\n1,2",
            schedule=Schedule(enabled=True, mode="interval", interval_minutes=1),
        )
    )
    due = datetime(2026, 11, 21, 9, 0, tzinfo=UTC)
    task["next_due_at"] = due.isoformat()
    service.store.put("task", task)
    service.tick(due)
    service.tick(due)
    runs = service.runs(task["id"])
    assert len(runs) == 1
    assert finish(service, runs[0]["id"])["status"] == "completed"
    restored = Tasks(service.store, service.jobs, service.text_engine, service.documents, None)
    try:
        restored.tick(due)
        assert len(restored.runs(task["id"])) == 1
    finally:
        restored.close()


def test_folder_scope_is_explicit_bounded_and_excludes_secrets(task_service, tmp_path):
    service, project, _ = task_service
    folder = tmp_path / "inbox"
    folder.mkdir()
    (folder / "notes.txt").write_text("Public work notes", encoding="utf-8")
    (folder / ".env").write_text("PRIVATE_TOKEN=secret", encoding="utf-8")
    (folder / "credentials.json").write_text('{"secret":"hidden"}', encoding="utf-8")
    with pytest.raises(UserError):
        service.folder_snapshot("missing", project["id"])
    grant = service.authorize_folder(FolderGrant(project_id=project["id"], path=str(folder)))
    files, _ = service.folder_snapshot(grant["id"], project["id"])
    assert [name for name, _ in files] == ["notes.txt"]
    service.revoke_source(grant["id"])
    with pytest.raises(UserError):
        service.folder_snapshot(grant["id"], project["id"])


def test_unknown_outcome_cannot_be_retried(task_service):
    service, project, _ = task_service
    task = service.save(
        TaskDefinition(name="Table", project_id=project["id"], kind="table_review", input_text="A\n1")
    )
    run = service.run(task["id"])
    result = finish(service, run["id"])
    result["status"] = "outcome_unknown"
    service.store.put("task_run", result)
    with pytest.raises(UserError, match="unknown"):
        service.retry_run(result["id"])


def test_daily_schedule_handles_dst_without_duplicate_local_runs():
    from servus.modules.tasks.scheduling import next_due

    schedule = Schedule(enabled=True, mode="daily", local_time="02:30", timezone="Europe/Budapest")
    before = datetime(2026, 10, 25, 0, 0, tzinfo=UTC)
    first = next_due(schedule.model_dump(), before)
    second = next_due(schedule.model_dump(), first)
    assert first.date().isoformat() == "2026-10-25"
    assert second.astimezone(__import__("zoneinfo").ZoneInfo("Europe/Budapest")).day == 26


def test_retry_keeps_acquired_inputs_and_does_not_refetch(task_service):
    service, project, engine = task_service
    reads = []

    def acquire(config, project_id, context):
        reads.append(project_id)
        return {
            "text": "Original source text",
            "sources": [{"name": "Mail", "citation": "M1", "locator": "UID 42"}],
        }

    service.input_sources["imap"] = acquire

    def fail(*args):
        raise UserError("Temporary model failure")

    engine.reply = fail
    task = service.save(
        TaskDefinition(
            name="Report",
            project_id=project["id"],
            model_id="model",
            input_text="Summarize",
            input_sources=[{"kind": "imap", "source_id": "mailbox"}],
        )
    )
    first = finish(service, service.run(task["id"])["id"])
    assert first["status"] == "failed"
    engine.reply = lambda model, prompt, *args: {"content": prompt["content"]}
    second = finish(service, service.retry_run(first["id"])["id"])
    assert second["status"] == "completed"
    assert reads == [project["id"]]
    assert "Original source text" in second["result"]["text"]
    assert second["retry_of"] == first["id"]


def test_cancel_reaches_model_child(task_service):
    service, project, engine = task_service
    entered = threading.Event()

    def reply(model, snapshot, settings, context, progress):
        entered.set()
        assert context.cancel.wait(3)
        context.check()

    engine.reply = reply
    task = service.save(
        TaskDefinition(name="Stop me", project_id=project["id"], model_id="model", input_text="Wait")
    )
    run = service.run(task["id"])
    assert entered.wait(3)
    service.cancel(run["id"])
    assert finish(service, run["id"])["status"] == "cancelled"


def test_folder_watch_debounces_and_ignores_output_subdirectories(task_service, tmp_path):
    from datetime import timedelta

    service, project, _ = task_service
    folder = tmp_path / "incoming"
    folder.mkdir()
    (folder / "notes.txt").write_text("First version", encoding="utf-8")
    (folder / "outputs").mkdir()
    (folder / "outputs" / "generated.txt").write_text("Ignored", encoding="utf-8")
    grant = service.authorize_folder(FolderGrant(project_id=project["id"], path=str(folder)))
    task = service.save(
        TaskDefinition(
            name="Watch",
            project_id=project["id"],
            model_id="model",
            input_text="Summarize",
            input_sources=[{"kind": "folder", "source_id": grant["id"]}],
            schedule=Schedule(enabled=True, mode="watch"),
        )
    )
    start = datetime(2026, 11, 21, 10, 0, tzinfo=UTC)
    task["next_due_at"] = start.isoformat()
    service.store.put("task", task)
    service.tick(start)
    assert not service.runs(task["id"])
    (folder / "notes.txt").write_text("Second version", encoding="utf-8")
    service.tick(start + timedelta(seconds=30))
    assert not service.runs(task["id"])
    service._inputs = lambda *args: {"text": "Second version", "sources": [], "table_text": ""}
    service.tick(start + timedelta(seconds=60))
    assert len(service.runs(task["id"])) == 1
    assert finish(service, service.runs(task["id"])[0]["id"])["status"] == "completed"
    service.tick(start + timedelta(seconds=90))
    assert len(service.runs(task["id"])) == 1


def test_explicit_folder_grants_cannot_cross_projects(task_service, tmp_path):
    service, project, _ = task_service
    other = ProjectRepository(service.store).create("Other")
    grant = service.authorize_folder(FolderGrant(project_id=project["id"], path=str(tmp_path)))
    with pytest.raises(UserError, match="this project"):
        service.folder_snapshot(grant["id"], other["id"])
    with pytest.raises(UserError, match="this project"):
        service.save(
            TaskDefinition(
                name="Wrong scope",
                project_id=other["id"],
                input_sources=[{"kind": "folder", "source_id": grant["id"]}],
            )
        )


def test_table_arithmetic_does_not_round_long_decimals():
    from servus.modules.tasks.tabular import review_csv

    result = review_csv("Amount\n123456789012345678901234567890.1\n0.000000000000000000000000000001")
    assert (
        result["table"]["columns"][0]["sum"]
        == "123456789012345678901234567890.100000000000000000000000000001"
    )


def test_daily_schedule_rolls_forward_nonexistent_spring_hour():
    from zoneinfo import ZoneInfo

    from servus.modules.tasks.scheduling import next_due

    result = next_due(
        Schedule(enabled=True, mode="daily", local_time="02:30", timezone="Europe/Budapest").model_dump(),
        datetime(2026, 3, 29, 0, 0, tzinfo=UTC),
    )
    assert result.astimezone(ZoneInfo("Europe/Budapest")).hour == 3


def test_task_routes_keep_list_payload_small_and_export(task_service):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from servus.modules.tasks.routes import task_router

    service, project, _ = task_service
    app = FastAPI()
    app.include_router(task_router(service))
    with TestClient(app) as client:
        created = client.post(
            "/api/tasks",
            json={
                "name": "Árvíztűrő 表",
                "project_id": project["id"],
                "kind": "table_review",
                "input_text": "Amount\n1\n2",
            },
        )
        assert created.status_code == 201
        started = client.post(f"/api/tasks/{created.json()['id']}/run", json={})
        assert started.status_code == 202
        completed = finish(service, started.json()["id"])
        assert completed["status"] == "completed"
        listing = client.get("/api/tasks/runs").json()
        assert "snapshot" not in listing[0]
        assert "result" not in listing[0]
        assert "Table review" in listing[0]["result_preview"]
        exported = client.get(f"/api/tasks/runs/{completed['id']}/export?format=txt")
        assert exported.status_code == 200
        assert "Data rows: 2" in exported.text
        assert "filename*=UTF-8''" in exported.headers["content-disposition"]


def test_save_from_chat_preserves_saved_settings_and_only_project_documents(task_service):
    from servus.core.identity import now, uid
    from servus.modules.tasks.schemas import SaveChatTask

    service, project, _ = task_service
    chat_id, message_id, job_id = uid(), uid(), uid()
    service.store.put("document", {"id": "own-document", "project_id": project["id"]})
    service.store.put("document", {"id": "foreign-document", "project_id": "other"})
    service.store.put(
        "job",
        {
            "id": job_id,
            "status": "completed",
            "payload": {
                "chat_id": chat_id,
                "message_id": message_id,
                "model_id": "model",
                "settings": {
                    "temperature": 0.8,
                    "max_tokens": 32768,
                    "context_mode": "manual",
                    "context_window": 65536,
                    "auto_compact": False,
                },
                "chat_settings": {"system_prompt": "Original user instructions"},
            },
        },
    )
    service.store.put(
        "chat",
        {
            "id": chat_id,
            "title": "Chat fixture",
            "created_at": now(),
            "updated_at": now(),
            "model_id": "new-model",
            "temperature": 0.1,
            "max_tokens": 512,
            "system_prompt": "Changed after reply",
            "messages": [
                {"id": uid(), "role": "user", "content": "Write a proposal", "status": "completed"},
                {
                    "id": message_id,
                    "role": "assistant",
                    "content": "Proposal",
                    "status": "completed",
                    "job_id": job_id,
                    "document_sources": [
                        {"document_id": "own-document"},
                        {"document_id": "foreign-document"},
                        {"document_id": "deleted-document"},
                    ],
                },
            ],
        },
    )
    task = service.from_chat(SaveChatTask(chat_id=chat_id, message_id=message_id, project_id=project["id"]))
    assert task["settings"]["temperature"] == 0.8
    assert task["settings"]["max_tokens"] == 32768
    assert task["settings"]["auto_compact"] is False
    assert task["instructions"] == "Original user instructions"
    assert task["model_id"] == "model"
    assert task["document_ids"] == ["own-document"]
    assert task["input_sources"] == []
    assert task["schedule"]["enabled"] is False


def test_document_task_rejects_silently_omitted_sources(task_service):
    service, project, _ = task_service
    service.documents.retrieve = lambda *args, **kwargs: {
        "context": "Partial",
        "excerpts": [{"name": "Included"}],
        "omitted_document_ids": ["other"],
    }
    task = service.save(
        TaskDefinition(
            name="Compare",
            project_id=project["id"],
            kind="document_compare",
            model_id="model",
            document_ids=["own", "other"],
        )
    )
    run = finish(service, service.run(task["id"])["id"])
    assert run["status"] == "failed"
    assert "Select fewer documents" in run["message"]


def test_retried_workflow_revalidates_current_project_binding(task_service):
    service, project, _ = task_service
    service.automations = SimpleNamespace(
        definition=lambda row: row,
        preview=lambda row: {"project_id": None},
        start=lambda *args, **kwargs: pytest.fail("Foreign workflow must not start"),
    )
    service.store.put("workflow", {"id": "flow", "environment_binding": {"project_id": "other-project"}})
    task = service.save(
        TaskDefinition(name="Flow", project_id=project["id"], kind="workflow", workflow_id="flow")
    )
    snapshot = {"definition": {key: task[key] for key in TaskDefinition.model_fields}, "workflow": {}}
    run = finish(service, service.run(task["id"], snapshot=snapshot)["id"])
    assert run["status"] == "failed"
    assert "no longer belongs" in run["message"]


def test_saved_retry_snapshot_cannot_change_project_scope(task_service):
    service, project, _ = task_service
    task = service.save(
        TaskDefinition(name="Owned task", project_id=project["id"], kind="table_review", input_text="A\n1")
    )
    definition = {key: task[key] for key in TaskDefinition.model_fields}
    with pytest.raises(UserError, match="another project"):
        service.run(task["id"], snapshot={"definition": {**definition, "project_id": "foreign"}})
    assert not service.runs(task["id"])


def test_combined_source_budget_fails_without_silently_omitting_documents(task_service):
    service, project, engine = task_service
    engine.reply = lambda *args: pytest.fail("A model must not see silently omitted selected sources")
    service.input_sources["imap"] = lambda *args: {"text": "M" * 24000, "sources": [{"name": "Mail"}]}
    service.documents.retrieve = lambda *args, **kwargs: {
        "context": "D" * 1000,
        "excerpts": [{"name": "Selected document", "document_id": "doc"}],
    }
    task = service.save(
        TaskDefinition(
            name="Large request",
            project_id=project["id"],
            model_id="model",
            input_text="R" * 40000,
            document_ids=["doc"],
            input_sources=[{"kind": "imap", "source_id": "mail"}],
        )
    )
    run = finish(service, service.run(task["id"])["id"])
    assert run["status"] == "failed"
    assert "split this work" in run["message"]
    assert "inputs" not in run["snapshot"]


@pytest.mark.parametrize(
    "content",
    [
        {"text": "R" * 24001, "sources": []},
        {"text": "Small", "sources": [{"name": str(index)} for index in range(26)]},
    ],
)
def test_connector_overflow_requires_narrower_selection(task_service, content):
    service, project, engine = task_service
    engine.reply = lambda *args: pytest.fail("An oversized connector must not be silently cut")
    service.input_sources["imap"] = lambda *args: content
    task = service.save(
        TaskDefinition(
            name="Connector",
            project_id=project["id"],
            model_id="model",
            input_text="Summarize",
            input_sources=[{"kind": "imap", "source_id": "mail"}],
        )
    )
    run = finish(service, service.run(task["id"])["id"])
    assert run["status"] == "failed"
    assert "Narrow its query" in run["message"]


def test_document_results_show_numbered_references_instead_of_internal_labels(task_service):
    service, project, engine = task_service
    miller = "[D:acc064c4a9cf42f4a1aa140c07690bb4:f9fab0ab5e:1]"
    oak = "[D:0b1c2d3e4f5a46b7c8d9e0f1a2b3c4d5:1a2b3c4d5e:1]"
    excerpts = [
        {
            "citation": miller,
            "document_id": "acc064c4a9cf42f4a1aa140c07690bb4",
            "name": "Quote - Miller Kitchens.txt",
            "locator": "Section 1",
            "text": "Total: EUR 4,200.",
        },
        {
            "citation": oak,
            "document_id": "0b1c2d3e4f5a46b7c8d9e0f1a2b3c4d5",
            "name": "Quote - Oak Interiors.txt",
            "locator": "Section 1",
            "text": "Total: EUR 3,900.",
        },
    ]
    service.documents.retrieve = lambda *args, **kwargs: {
        "context": "Cite the exact reference labels.\n"
        + "".join(
            f"\n{row['citation']} {row['name']} — {row['locator']}\n{row['text']}\n" for row in excerpts
        ),
        "excerpts": excerpts,
    }
    prompts = []

    def reply(model, prompt, *args):
        prompts.append(prompt)
        # A small model may ignore the short labels and echo internal ones in several shapes.
        return {
            "content": "| Item | Reference Document |\n| --- | --- |\n"
            f"| Miller total EUR 4,200 | {miller[1:-1]} |\n"
            f"| Oak total EUR 3,900 | {oak} |\n"
            "| Delivery | D:acc064c4a9cf42f4a1aa140c07690bb4:f9fab0ab5e:7 |\n"
            "| Warranty | [D:ffffffffffffffffffffffffffffffff:0000000000:1] [2] |"
        }

    engine.reply = reply
    task = service.save(
        TaskDefinition(
            name="Compare quotes",
            project_id=project["id"],
            kind="document_compare",
            model_id="model",
            document_ids=[row["document_id"] for row in excerpts],
        )
    )
    run = finish(service, service.run(task["id"], RunTask(input_text="Compare the totals"))["id"])
    assert run["status"] == "completed"
    assert "D:" not in prompts[0]["content"]
    assert "[1] Quote - Miller Kitchens.txt" in prompts[0]["content"]
    assert "[2] Quote - Oak Interiors.txt" in prompts[0]["content"]
    text = run["result"]["text"]
    assert "D:" not in text
    assert "| Miller total EUR 4,200 | [1] |" in text
    assert "| Oak total EUR 3,900 | [2] |" in text
    assert "| Delivery | [1] |" in text
    assert [(row["citation"], row["name"]) for row in run["sources"]] == [
        ("[1]", "Quote - Miller Kitchens.txt"),
        ("[2]", "Quote - Oak Interiors.txt"),
    ]
    assert run["sources"][0]["internal_citation"] == miller
    exported = service.export_result(run["id"], "md")[0].decode()
    assert "- [1] Quote - Miller Kitchens.txt" in exported
    assert "D:" not in exported

    # Runs stored before numbering are shown readable too.
    legacy = service.store.get("task_run", run["id"])
    legacy["sources"] = excerpts
    legacy["result"] = {"text": f"Miller is cheaper {miller}."}
    service._persist("task_run", legacy)
    shown = service.get_run(run["id"])
    assert shown["result"]["text"] == "Miller is cheaper [1]."
    assert shown["sources"][0]["citation"] == "[1]"
