import threading
import time

import pytest

from servus.core.config import OutcomeUnknown, UserError
from servus.infrastructure.persistence.store import Store
from servus.runtime.jobs import Jobs


def finish(store, job):
    end = time.monotonic() + 5
    while time.monotonic() < end:
        result = store.get("job", job["id"])
        if result["status"] not in {"queued", "running", "reconciling"}:
            return result
        time.sleep(0.01)
    raise AssertionError("Job did not settle")


def test_external_lanes_do_not_hold_local_compute(settings):
    settings.prepare()
    store, release, entered = Store(settings), threading.Event(), threading.Event()
    jobs = Jobs(store)
    try:
        held = jobs.submit(
            "provider-text", "Provider", lambda c: (entered.set(), release.wait(3)), lane="provider"
        )
        assert entered.wait(1)
        local = jobs.submit("text", "Local reply", lambda c: {"ok": True})
        assert finish(store, local)["result"] == {"ok": True}
        assert store.get("job", held["id"])["status"] == "running"
        with pytest.raises(UserError, match="lane"):
            jobs.submit("test", "Bad lane", lambda c: None, lane="typo")
    finally:
        release.set()
        jobs.close()
        store.close()


def test_unknown_external_outcome_is_not_retryable(settings):
    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store)
    try:

        def work(context):
            raise OutcomeUnknown("The provider may have accepted this request.")

        result = finish(
            store, jobs.submit("provider-text", "Request", work, lane="provider", payload={"safe": True})
        )
        assert result["status"] == "outcome_unknown"
        jobs.retry_handlers["provider-text"] = lambda payload, token: pytest.fail("Must not retry")
        assert not jobs.list(include_retry=True)[0]["can_retry"]
        with pytest.raises(UserError):
            jobs.retry(result["id"])
    finally:
        jobs.close()
        store.close()


def test_startup_reconciles_before_retry_or_dispatch(settings):
    settings.prepare()
    store = Store(settings)
    for kind, lane in (("provider-text", "provider"), ("sandbox-command", "container"), ("text", "compute")):
        store.put("job", {"id": kind, "kind": kind, "lane": lane, "status": "running"})
    jobs = Jobs(store, recover=False)
    try:
        assert store.get("job", "sandbox-command")["status"] == "running"
        with pytest.raises(UserError, match="recover"):
            jobs.submit("text", "Too early", lambda c: None)
        jobs.recovery_handlers["sandbox-command"] = lambda job: {
            "status": "completed",
            "result": {"reconciled": True},
        }
        jobs.recover()
        assert store.get("job", "sandbox-command")["result"] == {"reconciled": True}
        assert store.get("job", "provider-text")["status"] == "outcome_unknown"
        assert store.get("job", "text")["status"] == "failed"
        jobs.recover()
        assert store.get("job", "provider-text")["status"] == "outcome_unknown"
    finally:
        jobs.close()
        store.close()


def test_tool_deadline_stops_waiting_and_cancels_descendants(settings):
    from servus.modules.assistant.session import run_tool_session
    from servus.modules.assistant.toolset import Toolset

    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store)
    release, entered = threading.Event(), threading.Event()

    class Engine:
        def converse(self, *args):
            return {"tool_calls": [{"id": "1", "name": "slow", "arguments": "{}"}]}

    def invoke(*args):
        entered.set()
        release.wait(5)
        return {"completed": True}

    slow = {"name": "slow", "description": "Slow", "arguments": {"type": "object"}, "mutates": True}
    try:
        parent = jobs.submit(
            "agent",
            "Bounded tool wait",
            lambda c: run_tool_session(
                Engine(), {}, [], c, Toolset([slow]), invoke, max_seconds=0.5
            ),
            lane="assistant",
        )
        assert entered.wait(2)
        result = finish(store, parent)
        assert result["status"] == "outcome_unknown"
        assert not release.is_set()  # Caller returned before the blocking adapter.
        child = next(
            j
            for j in store.list("job")
            if j.get("parent_job_id") == parent["id"] and j["kind"] == "tool-call"
        )
        assert jobs.cancellations[child["id"]].is_set()
    finally:
        release.set()
        jobs.close()
        store.close()
