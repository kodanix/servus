import threading

import pytest

from servus.runtime.priority_executor import PriorityExecutor


def test_interactive_job_runs_before_queued_background_without_interrupting_active_work():
    executor = PriorityExecutor()
    started, release = threading.Event(), threading.Event()
    order = []

    def active():
        started.set()
        release.wait(3)
        order.append("active")

    first = executor.submit(active)
    assert started.wait(2)
    background = executor.submit(order.append, "background")
    foreground = executor.submit(order.append, "chat", priority=10)
    release.set()
    for future in (first, foreground, background):
        future.result(timeout=3)
    executor.shutdown()
    assert order == ["active", "chat", "background"]


def test_cancelled_queue_entry_never_runs():
    executor = PriorityExecutor()
    started, release = threading.Event(), threading.Event()
    first = executor.submit(lambda: (started.set(), release.wait(3)))
    assert started.wait(2)
    ran = []
    second = executor.submit(ran.append, True)
    assert second.cancel()
    release.set()
    first.result(timeout=3)
    executor.shutdown()
    assert not ran


def test_shutdown_cancellation_callbacks_can_attempt_resubmission_without_deadlock():
    executor = PriorityExecutor()
    started, release, callback_done = threading.Event(), threading.Event(), threading.Event()
    active = executor.submit(lambda: (started.set(), release.wait(2)))
    assert started.wait(1)
    queued = executor.submit(lambda: pytest.fail("Cancelled work ran"))

    def on_cancel(_):
        with pytest.raises(RuntimeError, match="closed"):
            executor.submit(lambda: None)
        callback_done.set()

    queued.add_done_callback(on_cancel)
    shutdown = threading.Thread(
        target=lambda: executor.shutdown(wait=False, cancel_futures=True), daemon=True
    )
    shutdown.start()
    try:
        assert callback_done.wait(1), "Cancellation callback blocked on the executor submission lock"
        shutdown.join(1)
        assert not shutdown.is_alive()
    finally:
        release.set()
        active.result(timeout=3)
