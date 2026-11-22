"""One cooperative compute worker; queued interactive work precedes background work."""

import itertools
import queue
import threading
from concurrent.futures import Future


class PriorityExecutor:
    def __init__(self):
        self.queue = queue.PriorityQueue()
        self.sequence = itertools.count()
        self.lock = threading.Lock()
        self.closed = False
        self.worker = threading.Thread(target=self._work, name="servus-compute", daemon=True)
        self.worker.start()

    def submit(self, fn, *args, priority=0, **kwargs):
        with self.lock:
            if self.closed:
                raise RuntimeError("Compute worker has closed")
            future = Future()
            self.queue.put((-priority, next(self.sequence), (future, fn, args, kwargs)))
            return future

    def _work(self):
        while True:
            _, _, item = self.queue.get()
            if item is None:
                return
            future, fn, args, kwargs = item
            if future.set_running_or_notify_cancel():
                try:
                    future.set_result(fn(*args, **kwargs))
                except BaseException as exc:
                    future.set_exception(exc)

    def shutdown(self, wait=True, *, cancel_futures=False):
        cancelled = []
        with self.lock:
            if not self.closed:
                self.closed = True
                if cancel_futures:
                    while True:
                        try:
                            _, _, item = self.queue.get_nowait()
                        except queue.Empty:
                            break
                        if item is not None:
                            cancelled.append(item[0])
                self.queue.put((float("inf"), next(self.sequence), None))
        # Future callbacks may call submit/shutdown. Never invoke them under our lock.
        for future in cancelled:
            future.cancel()
        if wait and threading.current_thread() is not self.worker:
            self.worker.join()
