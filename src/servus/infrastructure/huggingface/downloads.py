"""Resumable, cancellation-aware downloads shared by all model importers."""

import time
from pathlib import PurePosixPath

import requests
from huggingface_hub import hf_hub_url
from huggingface_hub.utils import build_hf_headers

from servus.core.config import UserError


class DownloadService:
    def download(self, repo, revision, files, sizes, target, token, context, start=2, span=90):
        total = max(sum(sizes.get(f, 0) for f in files), 1)
        completed = 0
        for index, filename in enumerate(files):
            context.check()
            destination = target / filename
            expected = sizes.get(filename, 0)
            if destination.is_file() and (not expected or destination.stat().st_size == expected):
                completed += expected
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            partial = destination.with_suffix(destination.suffix + ".part")
            offset = partial.stat().st_size if partial.exists() else 0
            if expected and offset >= expected:
                partial.unlink()
                offset = 0
            headers = build_hf_headers(token=token)
            headers["Accept-Encoding"] = "identity"
            if offset:
                headers["Range"] = f"bytes={offset}-"
            message = f"Downloading {index + 1}/{len(files)} · {PurePosixPath(filename).name}"
            context.update(start + span * completed / total, message)
            # requests strips Authorization on cross-host redirects. Only the Hub
            # receives the user's token; Xet/CDN download URLs are signed by HF.
            with requests.get(
                hf_hub_url(repo, filename, revision=revision), headers=headers, stream=True, timeout=(15, 60)
            ) as response:
                response.raise_for_status()
                if response.status_code != 206:
                    offset = 0
                elif not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                    raise UserError("The server returned an unexpected download range. Try importing again.")
                downloaded = offset
                last_update = 0.0
                with partial.open("ab" if offset else "wb") as output:
                    for chunk in response.iter_content(chunk_size=1024 * 1024):
                        context.check()
                        output.write(chunk)
                        downloaded += len(chunk)
                        if time.monotonic() - last_update > 0.4:
                            context.update(start + span * min((completed + downloaded) / total, 1), message)
                            last_update = time.monotonic()
            if expected and downloaded != expected:
                raise UserError("The download was incomplete. Import the model again to resume it.")
            context.check()
            partial.replace(destination)
            completed += sizes.get(filename, 0)
