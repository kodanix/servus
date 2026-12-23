"""Private llama-server process with explicit lifetime and bounded startup."""

import os
import secrets
import signal
import socket
import subprocess
import sys
import time

import httpx
import psutil

from servus.core.config import UserError
from servus.infrastructure.llama_cpp.installation import runtime_path


def windows_job(process):
    """Closing the owner's handle (including worker termination) kills the child."""
    if os.name != "nt":
        return None
    import ctypes
    from ctypes import wintypes

    class Limits(ctypes.Structure):
        _fields_ = [
            ("process_time", ctypes.c_longlong),
            ("job_time", ctypes.c_longlong),
            ("flags", wintypes.DWORD),
            ("min_working", ctypes.c_size_t),
            ("max_working", ctypes.c_size_t),
            ("active", wintypes.DWORD),
            ("affinity", ctypes.c_size_t),
            ("priority", wintypes.DWORD),
            ("scheduling", wintypes.DWORD),
        ]

    class IO(ctypes.Structure):
        _fields_ = [
            (name, ctypes.c_ulonglong)
            for name in ("read", "write", "other", "read_bytes", "write_bytes", "other_bytes")
        ]

    class Extended(ctypes.Structure):
        _fields_ = [
            ("basic", Limits),
            ("io", IO),
            ("process_memory", ctypes.c_size_t),
            ("job_memory", ctypes.c_size_t),
            ("peak_process", ctypes.c_size_t),
            ("peak_job", ctypes.c_size_t),
        ]

    api = ctypes.WinDLL("kernel32", use_last_error=True)
    api.CreateJobObjectW.restype = wintypes.HANDLE
    api.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    api.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    api.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    api.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = api.CreateJobObjectW(None, None)
    limits = Extended()
    limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (
        not handle
        or not api.SetInformationJobObject(handle, 9, ctypes.byref(limits), ctypes.sizeof(limits))
        or not api.AssignProcessToJobObject(handle, int(process._handle))
    ):
        if handle:
            api.CloseHandle(handle)
        raise UserError(
            "Could not supervise the GGUF process safely. Close other runtime managers and retry."
        )
    return lambda: api.CloseHandle(handle)


def end_with_parent():
    """On Linux, let the kernel stop the engine when its owner ends, however that happens.

    Without this, an engine keeps gigabytes of memory after Servus was closed by force.
    Windows gets the same from windows_job.
    """
    if not sys.platform.startswith("linux"):
        return None
    import ctypes

    # Looked up before the new process exists: only the call itself is safe in between.
    prctl, owner = ctypes.CDLL(None).prctl, os.getpid()

    def prepare():
        prctl(1, signal.SIGKILL)  # PR_SET_PDEATHSIG
        if os.getppid() != owner:
            os._exit(1)

    return prepare


class LlamaServer:
    def __init__(self, data_dir):
        self.data_dir = data_dir
        self.process = self.client = self.close_job = self.log = None

    def close(self):
        if self.client:
            self.client.close()
            self.client = None
        if self.close_job:
            self.close_job()
            self.close_job = None
        if self.process:
            if self.process.poll() is None:
                self.process.terminate()
                try:
                    self.process.wait(3)
                except subprocess.TimeoutExpired:
                    self.process.kill()
            self.process.wait()
            self.process = None
        if self.log:
            self.log.close()
            self.log = None

    def start(self, record, config, context):
        binary = runtime_path(self.data_dir)
        if not binary.is_file():
            raise UserError("The chat engine is missing. Download the model again to reinstall it.")
        self.close()
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        key = secrets.token_urlsafe(32)
        env = {k: v for k, v in os.environ.items() if not k.startswith("LLAMA_")}
        env["LLAMA_API_KEY"] = key
        # Never inherit llama.cpp's optional built-in shell, MCP or remote-media tools.
        args = [
            str(binary),
            "--model",
            record["path"],
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--ctx-size",
            str(config["context_window"]),
            "--parallel",
            "1",
            # Servus owns the optional idle timer. A second timer in llama.cpp
            # must not silently unload a model while our worker reports Ready.
            "--sleep-idle-seconds",
            "-1",
            "--n-gpu-layers",
            "auto" if config["gpu_layers"] == -1 else str(config["gpu_layers"]),
            "--fit-target",
            "1536",
            "--jinja",
            "--reasoning",
            "off",
            "--reasoning-budget",
            "0",
            "--chat-template-kwargs",
            '{"enable_thinking":false}',
            "--no-slots",
            # Keeps a few recent conversations ready without taking gigabytes of memory.
            "--cache-ram",
            "1024",
            # Repeated text, such as the cells of a table being changed, is predicted from the
            # conversation itself and only verified. Results are the same, up to three times faster.
            "--spec-type",
            "ngram-simple",
            "--spec-ngram-simple-size-n",
            "6",
            "--spec-ngram-simple-size-m",
            "16",
        ]
        if config["threads"]:
            args += ["--threads", str(config["threads"]), "--threads-batch", str(config["threads"])]
        if config["gpu_layers"] == 0:
            args += ["--device", "none"]
        self.log = (self.data_dir / "llama-server.log").open("wb")
        try:
            self.process = subprocess.Popen(
                args,
                cwd=binary.parent,
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=self.log,
                stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
                preexec_fn=end_with_parent(),
            )
            self.close_job = windows_job(self.process)
            self.client = httpx.Client(
                base_url=f"http://127.0.0.1:{port}",
                headers={"Authorization": "Bearer " + key},
                trust_env=False,
                timeout=httpx.Timeout(180, connect=2),
                follow_redirects=False,
            )
            deadline = time.monotonic() + 300
            while time.monotonic() < deadline:
                context.check()
                if self.process.poll() is not None:
                    raise UserError(
                        "llama.cpp could not load this model. Check data/llama-server.log for the exact architecture, quantization or memory error. Try fewer GPU layers or a shorter context; specialized forks are not supported."
                    )
                try:
                    if self.client.get("/health", timeout=1).status_code == 200:
                        return
                except httpx.HTTPError:
                    pass
                context.cancel.wait(0.2)
            raise UserError(
                "The model took more than five minutes to start. Try again, or choose a smaller model."
            )
        except BaseException:
            self.close()
            raise

    def memory_bytes(self):
        try:
            return psutil.Process(self.process.pid).memory_info().rss if self.process else 0
        except psutil.Error:
            return 0

    def post(self, path, data):
        response = self.client.post(path, json=data)
        self.check(response)
        return response.json()

    @staticmethod
    def check(response):
        if response.status_code >= 400:
            raise UserError(
                "llama.cpp rejected this request: " + response.read().decode("utf-8", errors="replace")[:1000]
            )
