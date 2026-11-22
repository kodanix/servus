"""Trusted container entry point. This file is sent to Python in the container, never run on the host."""

import base64
import json
import os
import queue
import signal
import stat
import subprocess
import sys
import threading
import time

LIMIT = 128 * 1024
MAX_FILES = 500
MAX_FILE = 8 * 1024**2
MAX_TOTAL = 32 * 1024**2
SKIP = {".servus", ".packages", "node_modules"}


def stop_tasks():
    for _ in range(8):
        found = False
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            try:
                status = open("/proc/" + name + "/status").read()
                real_uid = next(line.split()[1] for line in status.splitlines() if line.startswith("Uid:"))
                if real_uid == "1000":
                    os.kill(int(name), signal.SIGKILL)
                    found = True
            except (FileNotFoundError, ProcessLookupError):
                pass
        if not found:
            return
        time.sleep(0.03)
    # Zombies cannot write. A non-zombie process under the task UID blocks collection.
    for name in os.listdir("/proc"):
        if name.isdigit():
            try:
                status = open("/proc/" + name + "/status").read()
                real_uid = next(line.split()[1] for line in status.splitlines() if line.startswith("Uid:"))
                if real_uid == "1000":
                    state = next(line.split()[1] for line in status.splitlines() if line.startswith("State:"))
                    if state != "Z":
                        raise RuntimeError("Task processes did not stop; snapshot was not collected.")
            except FileNotFoundError:
                pass


def child_identity():
    os.setgroups([])
    os.setgid(1000)
    os.setuid(1000)
    os.setsid()


def run(argv, timeout):
    env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/workspace", "TMPDIR": "/tmp",
           "PYTHONPATH": "/workspace/.packages", "PYTHONDONTWRITEBYTECODE": "1",
           "PIP_DISABLE_PIP_VERSION_CHECK": "1", "PIP_NO_INPUT": "1"}
    process = subprocess.Popen(argv, cwd="/workspace", env=env, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, preexec_fn=child_identity)
    output = bytearray()
    limited = threading.Event()

    def read():
        while data := process.stdout.read(4096):
            room = max(0, LIMIT - len(output))
            output.extend(data[:room])
            if len(data) > room:
                limited.set()
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass

    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    timed_out = False
    try:
        process.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=3)
    stop_tasks()
    reader.join(timeout=3)
    if reader.is_alive():
        raise RuntimeError("Task output did not close; snapshot was not collected.")
    return {"exit_code": process.returncode, "stdout": output.decode("utf-8", errors="replace"),
            "timed_out": timed_out, "output_limited": limited.is_set()}


def safe_name(value):
    if not isinstance(value, str) or value.startswith("/") or any(p in {"", ".", ".."} for p in value.split("/")) or "\\" in value or "\x00" in value:
        raise ValueError("Invalid file path")
    return "/workspace/" + value


def mcp_exchange(request, timeout):
    process = subprocess.Popen(request["argv"], cwd="/workspace", env={"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/workspace", "PYTHONPATH": "/workspace/.packages"},
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, preexec_fn=child_identity)
    lines = queue.Queue(maxsize=16)

    def read():
        try:
            for _ in range(256):
                line = process.stdout.readline(512 * 1024 + 1)
                if not line:
                    break
                if len(line) > 512 * 1024:
                    raise ValueError("MCP response exceeded 512 KiB")
                lines.put(json.loads(line), timeout=1)
        except BaseException:
            pass
        finally:
            try:
                lines.put(None, timeout=1)
            except queue.Full:
                pass

    threading.Thread(target=read, daemon=True).start()
    deadline = time.monotonic() + timeout

    def send(value):
        process.stdin.write((json.dumps(value) + "\n").encode())
        process.stdin.flush()

    def response(request_id):
        while True:
            value = lines.get(timeout=max(0.1, deadline - time.monotonic()))
            if value is None:
                raise ValueError("MCP server closed or returned an invalid response")
            if not isinstance(value, dict) or value.get("jsonrpc") != "2.0":
                raise ValueError("Invalid MCP frame")
            if value.get("id") == request_id and "method" not in value:
                if "error" in value:
                    raise ValueError("MCP server returned an error")
                return value.get("result")
            if "id" in value and "method" in value:
                send({"jsonrpc": "2.0", "id": value["id"], "error": {"code": -32601, "message": "Client capability unavailable"}})

    try:
        send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "servus-sandbox", "version": "1"}}})
        response(1)
        send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        tool = request.get("tool")
        send({"jsonrpc": "2.0", "id": 2, "method": "tools/call" if tool else "tools/list", "params": {"name": tool, "arguments": request.get("arguments", {})} if tool else {}})
        result = response(2)
        return {"exit_code": 0, "stdout": "", "mcp_result": result, "timed_out": False, "output_limited": False}
    finally:
        stop_tasks()
        process.wait(timeout=3)


def main():
    payload = json.loads(sys.stdin.buffer.read(96 * 1024**2))
    os.chown("/workspace", 1000, 1000)
    for row in payload["files"]:
        path = safe_name(row["path"])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "xb") as target:
            target.write(base64.b64decode(row["content"], validate=True))
    for root, _directories, files in os.walk("/workspace"):
        os.chown(root, 1000, 1000)
        for name in files:
            os.chown(os.path.join(root, name), 1000, 1000)
    dependencies = payload.get("dependencies", [])
    install = ""
    if dependencies:
        os.makedirs("/workspace/.servus/deps", exist_ok=True)
        paths = []
        for item in dependencies:
            name = item["filename"]
            if "/" in name or "\\" in name or not name.endswith(".whl"):
                raise ValueError("Only pinned wheel files are supported")
            path = "/workspace/.servus/deps/" + name
            with open(path, "xb") as target:
                target.write(base64.b64decode(item["content"], validate=True))
            os.chmod(path, 0o444)
            paths.append(path)
        preparation = run(["python3", "-m", "pip", "install", "--no-index", "--no-cache-dir",
                           "--only-binary=:all:", "--target", "/workspace/.packages", *paths], payload["timeout"])
        install = preparation["stdout"]
        if preparation["exit_code"] != 0:
            preparation.update(files=payload["files"], phase="dependencies")
            return preparation
    result = mcp_exchange(payload["mcp"], payload["timeout"]) if payload.get("mcp") else run(payload["argv"], payload["timeout"])
    result["stdout"] = (install + result["stdout"])[-LIMIT:]
    result["files"] = []
    total = 0
    for root, directories, files in os.walk("/workspace", followlinks=False):
        if root == "/workspace":
            directories[:] = [name for name in directories if name not in SKIP]
        for name in directories:
            if not stat.S_ISDIR(os.lstat(os.path.join(root, name)).st_mode):
                raise RuntimeError("Linked workspace folders cannot be collected")
        for name in files:
            path = os.path.join(root, name)
            info = os.lstat(path)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > MAX_FILE:
                raise RuntimeError("Only regular, nonlinked files below 8 MiB can be collected")
            total += info.st_size
            if total > MAX_TOTAL or len(result["files"]) >= MAX_FILES:
                raise RuntimeError("Workspace snapshot exceeded its size or file-count limit")
            with open(path, "rb") as source:
                data = source.read(MAX_FILE + 1)
            result["files"].append({"path": os.path.relpath(path, "/workspace"), "content": base64.b64encode(data).decode()})
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(main(), separators=(",", ":")))
    except BaseException as exc:
        print(json.dumps({"supervisor_error": str(exc)[:500]}))
        sys.exit(2)
