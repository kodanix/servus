"""Fetch only pinned package archives; no host package-manager or build hooks."""

import hashlib
import re
import stat
from pathlib import Path
from urllib.parse import urlsplit

import requests

from servus.core.config import UserError

MAX_DEPENDENCIES = 32 * 1024**2


def download_dependencies(recipe, folder, context):
    template = recipe["template"]
    allowed = {"files.pythonhosted.org"} if template == "python" else {"registry.npmjs.org"}
    suffix = ".whl" if template == "python" else ".tgz"
    total = 0
    result = []
    seen = set()
    for item in recipe["dependencies"]:
        name = item["filename"]
        parsed = urlsplit(item["url"])
        if not re.fullmatch(r"[A-Za-z0-9_.+-]{1,160}", name) or not name.endswith(suffix) or name.casefold() in seen:
            raise UserError("Dependencies need unique wheel/npm archive filenames.")
        seen.add(name.casefold())
        if parsed.scheme != "https" or parsed.hostname not in allowed or parsed.username or parsed.password or parsed.port not in {None, 443} or parsed.query or parsed.fragment:
            raise UserError("Use a direct HTTPS file URL from the official Python/npm package registry, without credentials or query parameters.")
        target = Path(folder) / item["sha256"]
        temporary = target.with_suffix(".partial")
        for candidate in (target, temporary):
            if candidate.is_symlink() or candidate.exists() and (
                not candidate.is_file() or candidate.lstat().st_nlink != 1
                or getattr(candidate.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            ):
                raise UserError("A dependency cache path is linked or invalid. Use a regular workspace folder.")
        if target.exists() and target.stat().st_size > MAX_DEPENDENCIES:
            raise UserError("Keep all workspace dependency archives below 32 MiB.")
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == item["sha256"]:
            total += target.stat().st_size
        else:
            checksum = hashlib.sha256()
            try:
                with requests.get(item["url"], stream=True, timeout=(10, 20), allow_redirects=False) as response:
                    if response.status_code != 200:
                        raise UserError("A pinned dependency could not be downloaded. Use its direct registry file URL.")
                    with temporary.open("wb") as output:
                        for chunk in response.iter_content(65536):
                            context.check()
                            total += len(chunk)
                            if total > MAX_DEPENDENCIES:
                                raise UserError("Keep all workspace dependency archives below 32 MiB.")
                            checksum.update(chunk)
                            output.write(chunk)
                if checksum.hexdigest() != item["sha256"]:
                    raise UserError("A dependency checksum does not match the pinned recipe.")
                temporary.replace(target)
            except requests.RequestException as exc:
                raise UserError("A dependency download failed. Check the URL and connection, then prepare again.") from exc
            finally:
                temporary.unlink(missing_ok=True)
        if total > MAX_DEPENDENCIES:
            raise UserError("Keep all workspace dependency archives below 32 MiB.")
        result.append({"filename": name, "sha256": item["sha256"], "bytes": target.stat().st_size})
    return result
