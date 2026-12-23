"""Install pinned official llama.cpp binaries, checking every archive's SHA256."""

import hashlib
import logging
import os
import platform
import posixpath
import shutil
import tarfile
import tempfile
import threading
import zipfile
from pathlib import Path

import httpx

from servus.core.config import UserError

VERSION = "b12445"
BASE = f"https://github.com/ggml-org/llama.cpp/releases/download/{VERSION}/"
ASSETS = {
    "windows-cpu": [
        (
            f"llama-{VERSION}-bin-win-cpu-x64.zip",
            "2a224215f248cd32eab5f79a0478ed36492dfeb0c05ac85a82884d6afb386ffc",
        )
    ],
    "windows-cuda": [
        (
            f"llama-{VERSION}-bin-win-cuda-12.4-x64.zip",
            "f9fed2ff62227c70130a227e035fdd58a727aba44b5e4811e527d08ab04149c0",
        ),
        (
            "cudart-llama-bin-win-cuda-12.4-x64.zip",
            "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6",
        ),
    ],
    "linux-cpu": [
        (
            f"llama-{VERSION}-bin-ubuntu-x64.tar.gz",
            "69571f7dd2e156a4aa2c985636956cfef11a725e49610d57bdf2809287ef04da",
        )
    ],
}
LOCK = threading.Lock()
logger = logging.getLogger(__name__)


def platform_key():
    system, arch = platform.system(), platform.machine().lower()
    if system == "Windows" and arch in {"amd64", "x86_64"}:
        return "windows-cuda" if shutil.which("nvidia-smi") else "windows-cpu"
    if system == "Linux" and arch in {"amd64", "x86_64"}:
        return "linux-cpu"
    raise UserError(
        "Servus supports 64-bit Windows and Linux. On other systems, install llama-server and set SERVUS_LLAMA_SERVER to its absolute path."
    )


def runtime_path(data_dir):
    override = os.environ.get("SERVUS_LLAMA_SERVER")
    if override:
        path = Path(override).expanduser()
        if not path.is_absolute() or not path.is_file():
            raise UserError("SERVUS_LLAMA_SERVER must point to an installed llama-server executable.")
        return path
    return (
        Path(data_dir)
        / "runtimes"
        / "llama.cpp"
        / (VERSION + "-" + platform_key() + ("-layout2" if platform_key() == "linux-cpu" else ""))
        / ("llama-server.exe" if os.name == "nt" else "llama-server")
    )


def unpack(archive, target):
    """Flatten verified archives; resolve library aliases only to files in the archive."""
    if archive.suffix == ".zip":
        with zipfile.ZipFile(archive) as package:
            for item in package.infolist():
                if item.is_dir():
                    continue
                name = Path(item.filename).name
                if not name or name in {".", ".."} or item.file_size > 2 * 1024**3:
                    raise UserError("Unexpected runtime archive entry.")
                with package.open(item) as source, (target / name).open("wb") as destination:
                    shutil.copyfileobj(source, destination)
    else:
        with tarfile.open(archive) as package:
            members = {posixpath.normpath(item.name): item for item in package.getmembers()}
            names = set()
            for item in members.values():
                if item.isdir():
                    continue
                name = Path(item.name).name
                if not name or name in {".", ".."} or name in names or item.size > 2 * 1024**3:
                    raise UserError("Unexpected or duplicate runtime archive entry.")
                names.add(name)
                if not item.isfile():
                    continue
                with package.extractfile(item) as source, (target / name).open("wb") as destination:
                    shutil.copyfileobj(source, destination)
                (target / name).chmod(0o755 if item.mode & 0o111 else 0o644)
            for item in members.values():
                if not (item.issym() or item.islnk()):
                    continue
                current, visited = item, set()
                while current.issym() or current.islnk():
                    if current.name in visited:
                        raise UserError("Cyclic runtime library alias.")
                    visited.add(current.name)
                    link = posixpath.normpath(
                        posixpath.join(posixpath.dirname(current.name), current.linkname)
                        if current.issym()
                        else current.linkname
                    )
                    if link.startswith(("/", "../")) or link not in members:
                        raise UserError("Runtime library alias points outside its archive.")
                    current = members[link]
                if not current.isfile():
                    raise UserError("Runtime library alias does not name a file.")
                # Materialize aliases instead of creating links into arbitrary filesystem paths.
                shutil.copy2(target / Path(current.name).name, target / Path(item.name).name)


def fetch(filename, archive, context):
    """Download one engine archive and return its SHA-256."""
    digest, count = hashlib.sha256(), 0
    # Honor system proxy and CA settings: office and school networks often require them.
    with httpx.stream("GET", BASE + filename, follow_redirects=True, timeout=60) as response:
        response.raise_for_status()
        with archive.open("wb") as file:
            for chunk in response.iter_bytes(1024**2):
                context.check()
                count += len(chunk)
                if count > 1024**3:
                    raise UserError("Runtime download exceeded its expected size limit.")
                file.write(chunk)
                digest.update(chunk)
    return digest.hexdigest()


def ensure_runtime(data_dir, context):
    with LOCK:
        binary = runtime_path(data_dir)
        if binary.is_file():
            return binary
        root = binary.parent.parent
        root.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(root).free < 3 * 1024**3:
            raise UserError("Free up at least 3 GB of disk space to install the chat engine.")
        try:
            with tempfile.TemporaryDirectory(prefix="install-", dir=root) as temporary:
                stage = Path(temporary)
                output = stage / "runtime"
                output.mkdir()
                for filename, expected in ASSETS[platform_key()]:
                    context.check()
                    context.update(1, "Installing the chat engine")
                    archive = stage / filename
                    for left in (2, 1, 0):
                        try:
                            digest = fetch(filename, archive, context)
                            break
                        except httpx.TransportError:
                            if not left:
                                raise
                            context.cancel.wait(3)
                    # Every byte that is installed is checked against the pinned SHA-256.
                    if digest != expected:
                        raise UserError(
                            "The chat engine download was damaged, so nothing was installed. Try again."
                        )
                    unpack(archive, output)
                if not (output / binary.name).is_file():
                    raise UserError("The runtime archive did not contain llama-server.")
                context.check()
                output.rename(binary.parent)
            return binary
        except (httpx.HTTPError, OSError, zipfile.BadZipFile, tarfile.TarError) as exc:
            logger.warning("llama.cpp runtime installation failed: %r", exc)
            raise UserError(
                "Could not download the chat engine. Check your internet connection and free disk space, then try again."
            ) from exc
