"""Bounded committed-change notifications; reconnects can request a fresh snapshot."""

import threading
from collections import deque


class Changes:
    def __init__(self, capacity=1024):
        self.condition = threading.Condition()
        self.events = deque(maxlen=capacity)
        self.version = 0
        self.closed = False

    def publish(self, records):
        if not records:
            return
        with self.condition:
            self.version += 1
            self.events.append((self.version, sorted(set(records))))
            self.condition.notify_all()

    def wait(self, since, timeout=15):
        with self.condition:
            self.condition.wait_for(lambda: self.version != since or self.closed, timeout)
            reset = since > self.version or bool(self.events and since < self.events[0][0] - 1)
            records = sorted({item for version, items in self.events if version > since for item in items})
            return {"version": self.version, "reset": reset, "records": records}

    def close(self):
        with self.condition:
            self.closed = True
            self.condition.notify_all()
