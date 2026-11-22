"""Process-tree samples, normalized to total machine CPU capacity."""

import os
import time

import psutil

from servus.infrastructure.desktop.hardware import gpu_process_memory


class ProcessResources:
    def __init__(self, desktop=False):
        self.root = psutil.Process()
        self.scope = "backend"
        if desktop:
            try:
                parent = self.root.parent()
                if parent and parent.pid == int(os.environ.get("SERVUS_DESKTOP_PID", "0")):
                    self.root, self.scope = parent, "desktop"
            except (ValueError, psutil.Error):
                pass
        self.previous = {}
        self.gpu_at = 0
        self.gpu_bytes = None

    def sample(self):
        at = time.monotonic()
        cpu, read, written, ram, measured, io_measured = 0, 0, 0, 0, 0, 0
        current, pids = {}, set()
        partial = False
        try:
            processes = [self.root, *self.root.children(recursive=True)]
        except psutil.Error:
            processes, partial = [self.root], True
        for process in processes:
            try:
                with process.oneshot():
                    key = (process.pid, process.create_time())
                    times = process.cpu_times()
                    used_cpu = times.user + times.system
                    rss = process.memory_info().rss
                    try:
                        io = process.io_counters()
                        reads, writes = io.read_bytes, io.write_bytes
                    except (psutil.Error, AttributeError):
                        reads = writes = None
                previous = self.previous.get(key)
                if previous and at > previous[0]:
                    elapsed = at - previous[0]
                    cpu += max(0, used_cpu - previous[1]) / elapsed
                    if reads is not None and previous[2] is not None:
                        read += max(0, reads - previous[2]) / elapsed
                        written += max(0, writes - previous[3]) / elapsed
                        io_measured += 1
                    measured += 1
                current[key] = (at, used_cpu, reads, writes)
                ram += rss
                pids.add(process.pid)
            except psutil.Error:
                partial = True
        self.previous = current
        if at - self.gpu_at >= 3:
            self.gpu_bytes = gpu_process_memory(pids)
            self.gpu_at = at
        return {
            "scope": self.scope,
            "cpu_percent": min(100, 100 * cpu / (psutil.cpu_count() or 1)) if measured else None,
            "ram_bytes": ram if pids else None,
            "gpu_memory_bytes": self.gpu_bytes,
            "read_bytes_per_second": round(read) if io_measured else None,
            "write_bytes_per_second": round(written) if io_measured else None,
            "process_count": len(pids),
            "partial": partial,
        }
