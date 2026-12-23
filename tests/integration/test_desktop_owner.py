import os
import socket
import subprocess
import sys
import time
import urllib.request


def test_the_workspace_closes_when_the_desktop_app_is_killed(tmp_path):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    app = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
    workspace = subprocess.Popen(
        [sys.executable, "-m", "servus", "--port", str(port)],
        env={
            **os.environ,
            "SERVUS_DESKTOP_PID": str(app.pid),
            "SERVUS_DATA_DIR": str(tmp_path / "data"),
            "SERVUS_PROJECTS_DIR": str(tmp_path / "projects"),
        },
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 60
        while True:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/api/system", timeout=2).close()
                break
            except OSError:
                assert workspace.poll() is None
                assert time.monotonic() < deadline
                time.sleep(0.2)
        # It keeps running for as long as the app does.
        time.sleep(1)
        assert workspace.poll() is None
        app.kill()
        app.wait()
        # Zero: an orderly stop, not the emergency exit.
        assert workspace.wait(timeout=25) == 0
    finally:
        for process in (app, workspace):
            if process.poll() is None:
                process.kill()
                process.wait()
