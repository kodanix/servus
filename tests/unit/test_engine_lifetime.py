"""The chat engine must never outlive Servus: it holds gigabytes of memory."""

import subprocess
import sys
import time

import psutil
import pytest

OWNER = """
import subprocess, sys, time
from servus.infrastructure.llama_cpp.process import end_with_parent
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], preexec_fn=end_with_parent())
print(child.pid, flush=True)
time.sleep(60)
"""


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="Windows uses a job object")
def test_the_engine_ends_when_servus_is_killed():
    with subprocess.Popen([sys.executable, "-c", OWNER], stdout=subprocess.PIPE, text=True) as owner:
        engine = psutil.Process(int(owner.stdout.readline()))
        assert engine.is_running()
        owner.kill()
    deadline = time.monotonic() + 5
    while engine.is_running() and engine.status() != psutil.STATUS_ZOMBIE and time.monotonic() < deadline:
        time.sleep(0.05)
    assert not engine.is_running() or engine.status() == psutil.STATUS_ZOMBIE
