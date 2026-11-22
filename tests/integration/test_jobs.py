import threading
import time

from servus.infrastructure.persistence.store import Store
from servus.runtime.jobs import Jobs


def wait_done(store, job_id):
    for _ in range(100):
        record = store.get("job", job_id)
        if record["status"] in {"completed", "cancelled", "failed"}:
            return record
        time.sleep(0.01)
    raise AssertionError("Job did not finish")


def test_jobs_cancel_and_next_job_still_runs(client, app):
    started = threading.Event()
    release = threading.Event()

    def work(context):
        started.set()
        release.wait(2)
        context.check()

    job = app.state.jobs.submit("test", "test", work)
    assert started.wait(2)
    client.post(f"/api/jobs/{job['id']}/cancel")
    release.set()
    assert wait_done(app.state.store, job["id"])["status"] == "cancelled"
    following = app.state.jobs.submit("test", "next", lambda c: {"value": 42})
    assert wait_done(app.state.store, following["id"])["result"] == {"value": 42}


def test_restart_marks_interrupted_jobs_failed(settings):
    settings.prepare()
    store = Store(settings)
    store.put("job", {"id": "interrupted", "status": "running"})
    jobs = Jobs(store)
    try:
        record = store.get("job", "interrupted")
        assert record["status"] == "failed"
        assert "Interrupted" in record["message"]
    finally:
        jobs.close()
        store.close()
