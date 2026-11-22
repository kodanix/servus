"""Bounded local-engine calls and a restricted trusted-supervisor profile."""

import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from servus.core.config import OutcomeUnknown, UserError

TEMPLATES = {
    "python": {"image": "docker.io/library/python:3.12-slim", "entrypoint": "python3", "args": ["-I", "-u", "-c"], "script": "python_supervisor.py"},
    "node": {"image": "docker.io/library/node:22-bookworm-slim", "entrypoint": "node", "args": ["-e"], "script": "node_supervisor.js"},
}


def minimal_environment():
    allowed = {"SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "HOME", "LOCALAPPDATA", "APPDATA", "PROGRAMDATA"}
    env = {key: value for key, value in os.environ.items() if key in allowed}
    env["PATH"] = os.environ.get("PATH", "")
    return env


class ContainerEngine:
    def __init__(self, kind):
        if kind not in {"docker", "podman"}:
            raise UserError("Choose Docker or Podman.")
        self.kind = kind
        executable = shutil.which(kind)
        if not executable:
            raise UserError(f"{kind.title()} is not installed. Install and start it, then refresh.")
        self.executable = str(Path(executable).resolve())

    def call(self, args, *, payload=None, timeout=15, context=None, limit=1024 * 1024, check=True):
        process = subprocess.Popen(
            [self.executable, *args], stdin=subprocess.PIPE if payload is not None else subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=str(Path(self.executable).parent),
            env=minimal_environment(), creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        buffers = [bytearray(), bytearray()]
        overflow = threading.Event()

        def read(stream, output, maximum):
            while data := stream.read(16384):
                room = max(0, maximum - len(output))
                output.extend(data[:room])
                if len(data) > room:
                    overflow.set()
                    process.kill()
                    return

        readers = [threading.Thread(target=read, args=(process.stdout, buffers[0], limit), daemon=True),
                   threading.Thread(target=read, args=(process.stderr, buffers[1], 64 * 1024), daemon=True)]
        for reader in readers:
            reader.start()
        if payload is not None:
            def write():
                try:
                    process.stdin.write(payload)
                    process.stdin.close()
                except (BrokenPipeError, OSError):
                    pass
            threading.Thread(target=write, daemon=True).start()
        deadline = time.monotonic() + timeout
        try:
            while process.poll() is None:
                if context:
                    context.check()
                if time.monotonic() > deadline:
                    raise TimeoutError()
                time.sleep(0.05)
        except BaseException:
            process.kill()
            process.wait(timeout=5)
            raise
        for reader in readers:
            reader.join(timeout=3)
        if overflow.is_set():
            raise UserError("The container returned more output than its allowed limit.")
        if check and process.returncode:
            # Never surface raw engine errors containing host paths or registry credentials.
            raise UserError(f"{self.kind.title()} could not complete this operation. Check the engine is running and the image is available.")
        return process.returncode, bytes(buffers[0]), bytes(buffers[1])

    def json(self, args, **options):
        try:
            return json.loads(self.call(args, **options)[1])
        except (ValueError, TimeoutError, OSError) as exc:
            raise UserError("The local container engine did not return a valid response.") from exc

    def probe(self):
        if self.kind == "docker":
            endpoint = self.json(["context", "inspect"])[0]["Endpoints"]["docker"]["Host"]
            local_pipe = re.fullmatch(r"npipe:/{2,4}\./pipe/[A-Za-z0-9_.-]+", endpoint)
            local_unix = endpoint.startswith("unix:///") and not any(c in endpoint for c in ("?", "#", "\x00"))
            if not (local_pipe or local_unix):
                raise UserError("Only a local Docker socket or named pipe is supported.")
            info = self.json(["info", "--format", "{{json .}}"])
            if info.get("OSType") != "linux":
                raise UserError("Switch Docker to Linux containers before using a workspace.")
            if info.get("NoMemoryLimit") or info.get("NoSwapLimit") or info.get("NoCPUQuota") or info.get("NoPidsLimit"):
                raise UserError("This engine cannot enforce all required resource limits.")
            return {"kind": self.kind, "available": True, "version": info.get("ServerVersion"), "platform": f"linux/{info.get('Architecture', 'unknown')}", "rootless": "name=rootless" in info.get("SecurityOptions", [])}
        connections = self.json(["system", "connection", "list", "--format=json"])
        for connection in connections:
            if connection.get("Default") and not re.match(r"^(unix://|ssh://[^/@]+@(127\.0\.0\.1|localhost|\[::1\])[:/])", connection.get("URI", "")):
                raise UserError("Only a local Podman machine connection is supported.")
        info = self.json(["info", "--format=json"])
        host = info.get("host", {})
        if host.get("os") != "linux" or host.get("cgroupVersion") != "v2":
            raise UserError("Podman requires Linux and cgroup v2 for the workspace limits.")
        return {"kind": self.kind, "available": True, "version": info.get("version", {}).get("Version"), "platform": f"linux/{host.get('arch', 'unknown')}", "rootless": bool(host.get("security", {}).get("rootless"))}

    def prepare(self, template, context):
        profile = self.probe()
        self.call(["pull", TEMPLATES[template]["image"]], timeout=300, context=context)
        record = self.json(["image", "inspect", TEMPLATES[template]["image"]])[0]
        digests = record.get("RepoDigests", [])
        image = next((value for value in digests if re.fullmatch(r"[^\s]+@sha256:[a-f0-9]{64}", value)), None)
        if not image:
            raise UserError("The image has no immutable registry digest; this workspace cannot use it.")
        return image, profile

    def inspect(self, name):
        code, body, _ = self.call(["container", "inspect", name], check=False)
        if code:
            # Distinguish a missing container from a missing daemon by probing.
            self.probe()
            return None
        return json.loads(body)[0]

    def owned(self, name, owner, workspace):
        record = self.inspect(name)
        if record and (record.get("Config", {}).get("Labels", {}).get("servus.owner") != owner or record.get("Config", {}).get("Labels", {}).get("servus.workspace") != workspace):
            raise UserError("Container ownership does not match this workspace.")
        return record

    def remove(self, name, owner, workspace):
        if self.owned(name, owner, workspace):
            self.call(["rm", "--force", name], timeout=15)

    def execute(self, record, operation, payload, context):
        self.probe()
        recipe = record["recipe"]
        template = TEMPLATES[recipe["template"]]
        script = Path(__file__).with_name(template["script"]).read_text(encoding="utf-8")
        name = operation["container_name"]
        arguments = ["create", "--name", name, "--interactive", "--network", "none", "--read-only",
                     "--cap-drop", "ALL", "--cap-add", "CHOWN", "--cap-add", "DAC_OVERRIDE", "--cap-add", "SETUID", "--cap-add", "SETGID", "--cap-add", "KILL",
                     "--security-opt", "no-new-privileges", "--pids-limit", "64",
                     "--memory", f"{recipe['memory_mb']}m", "--memory-swap", f"{recipe['memory_mb']}m",
                     "--cpus", str(recipe["cpus"]), "--user", "0:0", "--workdir", "/workspace",
                     "--tmpfs", f"/workspace:rw,nosuid,nodev,size={recipe['scratch_mb']}m,mode=0755",
                     "--tmpfs", "/tmp:rw,nosuid,nodev,size=16m,mode=1777",
                     "--shm-size", "4m", "--ulimit", "nofile=256:256", "--ulimit", "fsize=33554432:33554432",
                     "--log-driver", "none", "--label", f"servus.owner={record['owner_id']}",
                     "--label", f"servus.workspace={record['id']}", "--label", f"servus.operation={operation['id']}",
                     "--entrypoint", template["entrypoint"], record["image_digest"], *template["args"], script]
        self.call(arguments, timeout=30, context=context)
        created = self.owned(name, record["owner_id"], record["id"])
        host = created.get("HostConfig", {})
        capabilities = {value.removeprefix("CAP_") for value in host.get("CapAdd", [])}
        scratch = host.get("Tmpfs", {})
        if (not host.get("ReadonlyRootfs") or host.get("NetworkMode") != "none" or host.get("Privileged")
                or host.get("Binds") or host.get("Mounts") or host.get("VolumesFrom")
                or created.get("Config", {}).get("Volumes")
                or any(mount.get("Type") != "tmpfs" or mount.get("Destination") not in {"/workspace", "/tmp"} for mount in created.get("Mounts", []))
                or host.get("PidsLimit") != 64
                or host.get("Memory") != recipe["memory_mb"] * 1024**2
                or host.get("MemorySwap") != recipe["memory_mb"] * 1024**2
                or host.get("NanoCpus") != int(recipe["cpus"] * 1_000_000_000)
                or capabilities != {"CHOWN", "DAC_OVERRIDE", "SETUID", "SETGID", "KILL"}
                or not {"ALL", "CAP_ALL"}.intersection(host.get("CapDrop", []))
                or not any(value.startswith("no-new-privileges") for value in host.get("SecurityOpt", []))
                or set(scratch) != {"/workspace", "/tmp"}
                or f"size={recipe['scratch_mb']}m" not in scratch["/workspace"]):
            self.remove(name, record["owner_id"], record["id"])
            raise UserError("The engine did not apply the required workspace restrictions.")
        try:
            _, body, _ = self.call(["start", "--attach", "--interactive", name],
                payload=json.dumps(payload).encode(), timeout=payload["timeout"] + 45,
                context=context, limit=48 * 1024**2, check=False)
            try:
                result = json.loads(body)
            except ValueError as exc:
                raise OutcomeUnknown("The workspace stopped without a complete snapshot. The last saved files remain intact; this command will not be retried automatically.") from exc
            if "supervisor_error" in result:
                raise UserError("Workspace snapshot could not be saved: " + str(result["supervisor_error"])[:500])
            return result
        except TimeoutError as exc:
            raise OutcomeUnknown("The workspace exceeded its time limit before a snapshot arrived. Previous saved files remain intact.") from exc
        finally:
            # Even a stopped supervisor may leave a container after engine communication fails.
            self.remove(name, record["owner_id"], record["id"])


def engines():
    values = []
    for kind in ("podman", "docker"):
        try:
            values.append(ContainerEngine(kind).probe())
        except (UserError, TimeoutError, OSError) as exc:
            values.append({"kind": kind, "available": False, "message": str(exc) if isinstance(exc, UserError) else "The local engine did not respond."})
    return values
