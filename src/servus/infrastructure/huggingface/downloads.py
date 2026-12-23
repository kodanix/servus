"""Resumable, cancellation-aware downloads shared by all model importers.

Models are gigabytes large and home connections are not perfect, so a dropped or crawling
connection is replaced and the file continues where it stopped.
"""

import logging
import shutil
import time

import requests
from huggingface_hub import hf_hub_url
from huggingface_hub.utils import build_hf_headers

from servus.core.config import UserError

logger = logging.getLogger(__name__)

# How often in a row a file may fail to grow before the person is asked to act.
ATTEMPTS = 6
# A connection is judged by what it brought in this many seconds.
WINDOW = 15.0
# Below this share of the best speed seen so far, a new connection is worth trying.
CRAWLING = 0.2
# Kept free after a download, so the computer still works well.
ROOM_TO_WORK = 10**9
TEMPORARY = {408, 425, 429, 500, 502, 503, 504}


def gigabytes(size):
    return f"{size / 1e9:.1f} GB" if size >= 1e8 else f"{size / 1e6:.0f} MB"


def require_space(target, files, sizes):
    """Refuse before a long download when the rest of it would not fit. Finished parts count."""
    missing = 0
    for name in files:
        done = target / name
        part = done.with_suffix(done.suffix + ".part")
        kept = next((path.stat().st_size for path in (done, part) if path.is_file()), 0)
        missing += max(0, sizes.get(name, 0) - kept)
    short = missing + ROOM_TO_WORK - shutil.disk_usage(target).free
    if missing and short > 0:
        raise UserError(
            f"Your disk is too full for this model. Free up {gigabytes(max(short, 10**8))} and try again."
        )


class Pace:
    """Notices when a connection became much slower than this download can be."""

    def __init__(self):
        self.best = 0.0

    def start(self):
        self.since, self.received = time.monotonic(), 0

    def crawls(self, received):
        self.received += received
        elapsed = time.monotonic() - self.since
        if elapsed < WINDOW:
            return False
        speed = self.received / elapsed
        self.start()
        if speed < self.best * CRAWLING:
            # Expect less next time, so a connection that is simply slow now is soon left alone.
            self.best *= 0.5
            return True
        self.best = max(self.best, speed)
        return False


class DownloadService:
    def download(self, repo, revision, files, sizes, target, token, context, start=2, span=90):
        total = sum(sizes.get(name, 0) for name in files)
        completed = 0
        pace = Pace()
        for index, filename in enumerate(files):
            context.check()
            destination = target / filename
            expected = sizes.get(filename, 0)
            if destination.is_file() and (not expected or destination.stat().st_size == expected):
                completed += expected
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            partial = destination.with_suffix(destination.suffix + ".part")
            if expected and partial.exists() and partial.stat().st_size >= expected:
                partial.unlink()

            def report(received, index=index, completed=completed):
                done = completed + received
                context.update(
                    start + span * min(done / max(total, 1), 1),
                    f"Downloading {gigabytes(done)} of {gigabytes(total)}"
                    if total
                    else f"Downloading file {index + 1} of {len(files)}",
                )

            url = hf_hub_url(repo, filename, revision=revision)
            self.fetch(url, partial, expected, token, context, report, pace)
            context.check()
            partial.replace(destination)
            completed += expected

    def fetch(self, url, partial, expected, token, context, report, pace):
        failures = 0
        while True:
            before = partial.stat().st_size if partial.exists() else 0
            try:
                self.receive(url, partial, before, token, context, report, pace)
                size = partial.stat().st_size
                if not expected or size == expected:
                    return
                if size > expected:
                    partial.unlink()
                    raise UserError("The download was damaged, so it was removed. Try again.")
                logger.info("Download paused at %s of %s bytes", size, expected)
            except requests.HTTPError as exc:
                if exc.response is None or exc.response.status_code not in TEMPORARY:
                    raise
                logger.info("Download interrupted: %r", exc)
            except (
                requests.ConnectionError,
                requests.Timeout,
                requests.exceptions.ChunkedEncodingError,
            ) as exc:
                logger.info("Download interrupted: %r", exc)
            after = partial.stat().st_size if partial.exists() else 0
            failures = 0 if after > before else failures + 1
            if failures >= ATTEMPTS:
                raise UserError(
                    "The connection was lost. Check your internet and try again. "
                    "The download continues where it stopped."
                )
            if failures:
                self.pause(2 ** (failures - 1), context)

    @staticmethod
    def pause(seconds, context):
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            context.check()
            time.sleep(0.2)

    @staticmethod
    def receive(url, partial, offset, token, context, report, pace):
        """Add to the partial file until it is complete or this connection is not worth keeping."""
        headers = build_hf_headers(token=token)
        headers["Accept-Encoding"] = "identity"
        if offset:
            headers["Range"] = f"bytes={offset}-"
        report(offset)
        # requests strips Authorization on cross-host redirects. Only the Hub
        # receives the user's token; Xet/CDN download URLs are signed by HF.
        with requests.get(url, headers=headers, stream=True, timeout=(15, 30)) as response:
            response.raise_for_status()
            if response.status_code != 206:
                offset = 0
            elif not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                raise UserError("The server returned an unexpected download range. Try importing again.")
            last_update = 0.0
            pace.start()
            with partial.open("ab" if offset else "wb") as output:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    context.check()
                    output.write(chunk)
                    offset += len(chunk)
                    if time.monotonic() - last_update > 0.4:
                        report(offset)
                        last_update = time.monotonic()
                    if pace.crawls(len(chunk)):
                        return
