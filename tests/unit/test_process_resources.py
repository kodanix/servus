from contextlib import nullcontext
from types import SimpleNamespace

import psutil

from servus.infrastructure.desktop import resources


class Process:
    def __init__(self, pid, cpu=0, ram=100):
        self.pid, self.cpu, self.ram, self.created = pid, cpu, ram, 1
        self.children_list = []
        self.io = SimpleNamespace(read_bytes=0, write_bytes=0)

    def children(self, recursive):
        return self.children_list

    def oneshot(self):
        return nullcontext()

    def create_time(self):
        return self.created

    def cpu_times(self):
        return SimpleNamespace(user=self.cpu, system=0)

    def memory_info(self):
        return SimpleNamespace(rss=self.ram)

    def io_counters(self):
        return self.io


def test_process_tree_deltas_cpu_capacity_pid_reuse_and_unknown_gpu(monkeypatch):
    root, child = Process(1), Process(2, ram=200)
    root.children_list = [child]
    ticks = iter([10, 12, 14])
    monkeypatch.setattr(resources.psutil, "Process", lambda: root)
    monkeypatch.setattr(resources.psutil, "cpu_count", lambda: 4)
    monkeypatch.setattr(resources.time, "monotonic", lambda: next(ticks))
    monkeypatch.setattr(resources, "gpu_process_memory", lambda pids: None)
    sampler = resources.ProcessResources()
    first = sampler.sample()
    assert first["cpu_percent"] is None and first["ram_bytes"] == 300
    root.cpu, child.cpu = 1, 3
    child.io.read_bytes = 200
    sample = sampler.sample()
    assert sample["cpu_percent"] == 50
    assert sample["read_bytes_per_second"] == 100
    assert sample["gpu_memory_bytes"] is None
    child.created, child.cpu = 2, 100
    assert sampler.sample()["cpu_percent"] == 0


def test_unreadable_children_mark_partial_and_desktop_root_is_verified(monkeypatch):
    root, parent = Process(1), Process(2)
    root.parent = lambda: parent
    monkeypatch.setattr(resources.psutil, "Process", lambda: root)
    monkeypatch.setattr(resources, "gpu_process_memory", lambda pids: None)
    monkeypatch.setenv("SERVUS_DESKTOP_PID", "2")
    assert resources.ProcessResources(desktop=True).scope == "desktop"
    monkeypatch.setenv("SERVUS_DESKTOP_PID", "3")
    sampler = resources.ProcessResources(desktop=True)
    assert sampler.scope == "backend"
    root.children = lambda recursive: (_ for _ in ()).throw(psutil.AccessDenied(1))
    assert sampler.sample()["partial"]


def test_live_endpoint_includes_app_scope_without_starting_worker(client):
    sample = client.get("/api/insights/live").json()["app"]
    assert sample["scope"] == "backend"
    assert sample["ram_bytes"] > 0
    assert sample["process_count"] >= 1
