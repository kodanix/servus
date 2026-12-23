"""Supervised, lazy, spawn-based inference process. The web server owns no weights.

Only trusted application commands cross the private pipe. A cancelled/stuck call
gets a short cooperative grace period, then its disposable process is terminated.
The next request starts a fresh worker; file/catalogue commits survive it.
"""

import logging
import multiprocessing
import os
import threading
import time

import psutil

from servus.core.config import Cancelled, UserError
from servus.runtime.protocol import WorkerEvent, WorkerRequest
from servus.runtime.worker import worker_main

logger = logging.getLogger(__name__)
INFERENCE_SILENCE_SECONDS = 180


def worker_died():
    """Nobody stopped it: nearly always the system ended it because memory ran out."""
    return UserError(
        "The model stopped by itself, most likely because this computer ran out of memory. "
        "Close other programs or use a smaller model, then try again."
    )


class ModelRuntime:
    def __init__(self, store, target=worker_main):
        self.store, self.target = store, target
        self.mp = multiprocessing.get_context("spawn")
        self.lock = threading.RLock()
        self.call_lock = threading.Lock()
        self.process = self.pipe = self.cancel_event = None
        self.busy = False
        self.closed = False
        self.state = {}
        self.last_used = time.monotonic()
        self.active_job_id = None
        self.preferences = next(
            (r for r in store.list("settings") if r["id"] == "runtime"), {"id": "runtime", "idle_minutes": 0}
        )
        self.stop_monitor = threading.Event()
        self.monitor = threading.Thread(target=self._idle, name="servus-idle", daemon=True)
        self.monitor.start()

    def _start(self):
        parent, child = self.mp.Pipe()
        self.cancel_event = self.mp.Event()
        self.process = self.mp.Process(
            target=self.target,
            args=(self.store.settings, child, self.cancel_event),
            name="Servus-model-worker",
            daemon=True,
        )
        self.process.start()
        child.close()
        self.pipe = parent

    def _stop(self):
        if self.process:
            try:
                children = psutil.Process(self.process.pid).children(recursive=True)
            except (psutil.Error, TypeError):
                children = []
            if self.process.is_alive():
                self.process.terminate()
            self.process.join(3)
            if self.process.is_alive():
                self.process.kill()
                self.process.join(2)
            for child in children:
                try:
                    child.kill()
                except psutil.Error:
                    pass
            # Large GPU allocations can take seconds to release after termination.
            # Do not report an unloaded worker while its server is still exiting.
            _, remaining = psutil.wait_procs(children, timeout=10)
            if remaining:
                raise UserError(
                    "The GGUF child process is still releasing memory. Wait briefly and reset the worker again."
                )
            self.process.close()
        if self.pipe:
            self.pipe.close()
        self.process = self.pipe = self.cancel_event = None
        self.state = {}

    def unload(self, force=False):
        with self.lock:
            if self.busy and not force:
                raise UserError("Stop the active model task before unloading it.")
            self._stop()
        return self.status()

    def status(self):
        with self.lock:
            alive = self.process is not None and self.process.is_alive()
            state = dict(self.state) if alive else {}
            if alive:
                try:
                    state["rss_bytes"] = psutil.Process(self.process.pid).memory_info().rss + state.get(
                        "gguf_rss_bytes", 0
                    )
                except psutil.Error:
                    pass
            model = next(
                (
                    m
                    for kind in ("text_model", "model")
                    for m in self.store.list(kind)
                    if m["id"] == state.get("loaded_id")
                ),
                {},
            )
            return {
                **state,
                "alive": alive,
                "server_pid": os.getpid(),
                "busy": self.busy,
                "pid": self.process.pid if alive else None,
                "model_name": model.get("name"),
                "active_job_id": self.active_job_id,
                "idle_seconds": round(time.monotonic() - self.last_used) if not self.busy else 0,
                "idle_minutes": self.preferences["idle_minutes"],
            }

    def configure(self, minutes):
        with self.lock:
            self.preferences = self.store.put("settings", {"id": "runtime", "idle_minutes": minutes})
        return self.status()

    def _idle(self):
        while not self.stop_monitor.wait(1):
            with self.lock:
                minutes = self.preferences["idle_minutes"]
                if (
                    minutes
                    and self.process
                    and not self.busy
                    and time.monotonic() - self.last_used >= minutes * 60
                ):
                    self._stop()

    def call(self, command, args, context, on_update=None, on_training=None):
        with self.call_lock:
            owner = getattr(context, "context", context)
            context.check()
            with self.lock:
                if self.closed:
                    raise Cancelled()
                if self.process and not self.process.is_alive():
                    self._stop()
                if not self.process:
                    self._start()
                self.busy = True
                self.active_job_id = owner.record.get("id")
                pipe, process, cancel = self.pipe, self.process, self.cancel_event
                cancel.clear()
                pipe.send(
                    WorkerRequest(command, tuple(args), owner.record, getattr(context, "provenance", {}))
                )
            cancelled_at = None
            started = time.monotonic()
            inference_activity = None
            try:
                while True:
                    if owner.cancel.is_set():
                        cancelled_at = cancelled_at or time.monotonic()
                        cancel.set()
                        if time.monotonic() - cancelled_at > 3:
                            raise Cancelled()
                    if time.monotonic() - started > 1800 and command != "fit":
                        raise UserError(
                            "The model task exceeded 30 minutes. Its worker was stopped. Try a smaller model or context."
                        )
                    if (
                        inference_activity is not None
                        and time.monotonic() - inference_activity > INFERENCE_SILENCE_SECONDS
                    ):
                        raise UserError(
                            "The model reported no progress for three minutes, so its worker was stopped. "
                            "Close memory-heavy apps, use a smaller model or context, then retry. Saved work is kept."
                        )
                    if pipe.poll(0.1):
                        event, data = WorkerEvent.decode(pipe.recv())
                        if event == "result":
                            context.check()
                            if command == "fit":
                                with self.lock:
                                    self._stop()
                            return data
                        if event == "cancelled":
                            raise Cancelled()
                        if event == "error":
                            raise UserError(data)
                        if event == "state":
                            with self.lock:
                                self.state = data
                        elif event == "progress":
                            if not cancelled_at:
                                if data[2].get("inference_activity"):
                                    inference_activity = time.monotonic()
                                context.update(data[0], data[1], **data[2])
                        elif event == "text" and on_update:
                            on_update(*data)
                        elif event == "training" and on_training:
                            on_training(**data)
                    elif not process.is_alive():
                        raise worker_died()
            except (EOFError, OSError, ValueError) as exc:
                context.check()
                process.join(1)
                with self.lock:
                    died = self.process is process and not process.is_alive()
                    if died:
                        self._stop()
                if died:
                    raise worker_died() from exc
                raise UserError(
                    "The model worker was restarted or stopped. Retry to continue in a fresh worker."
                ) from exc
            except BaseException:
                with self.lock:
                    self._stop()
                raise
            finally:
                with self.lock:
                    self.busy = False
                    self.active_job_id = None
                    self.last_used = time.monotonic()

    def close(self):
        self.closed = True
        self.stop_monitor.set()
        self.unload(force=True)
        self.monitor.join(2)
