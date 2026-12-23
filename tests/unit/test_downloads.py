"""Large downloads survive the connections people have at home."""

import pytest
import requests

from servus.core.config import UserError
from servus.infrastructure.huggingface import downloads

DATA = bytes(range(256)) * 40


class Context:
    def __init__(self):
        self.messages = []

    def check(self):
        pass

    def update(self, progress, message):
        self.messages.append((progress, message))


class Server:
    """Serves DATA and fails the way real connections do."""

    def __init__(self, *plan):
        self.plan, self.ranges = list(plan), []

    def __call__(self, url, headers, **_):
        start = int(headers.get("Range", "bytes=0-")[6:-1])
        self.ranges.append(start)
        step = self.plan.pop(0) if self.plan else "ok"
        if step == "refused":
            raise requests.ConnectionError("refused")
        return Response(start, step)


class Response:
    def __init__(self, start, step):
        self.start, self.step = start, step
        self.status_code = step if isinstance(step, int) else 206 if start else 200
        self.headers = {"Content-Range": f"bytes {start}-{len(DATA) - 1}/{len(DATA)}"}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(response=self)

    def iter_content(self, chunk_size):
        for index, at in enumerate(range(self.start, len(DATA), 1000)):
            if self.step == "drops" and index == 3:
                raise requests.exceptions.ChunkedEncodingError("gone")
            if self.step == "short" and index == 3:
                return
            yield DATA[at : at + 1000]


@pytest.fixture
def fetch(monkeypatch, tmp_path):
    def run(*plan):
        server, context = Server(*plan), Context()
        monkeypatch.setattr(downloads.requests, "get", server)
        monkeypatch.setattr(downloads.DownloadService, "pause", staticmethod(lambda *_: None))
        downloads.DownloadService().download(
            "a/b", "main", ["model.gguf"], {"model.gguf": len(DATA)}, tmp_path, False, context
        )
        assert (tmp_path / "model.gguf").read_bytes() == DATA
        return server, context

    return run


def test_a_lost_connection_continues_where_it_stopped(fetch):
    server, context = fetch("drops", "refused", 503, "short")
    assert server.ranges == [0, 3000, 3000, 3000, 6000]
    assert context.messages[-1][1].startswith("Downloading 0 MB of")


def test_it_gives_up_with_a_clear_message_and_keeps_the_part(fetch, tmp_path):
    with pytest.raises(UserError, match="continues where it stopped"):
        fetch("drops", *["refused"] * downloads.ATTEMPTS)
    assert (tmp_path / "model.gguf.part").stat().st_size == 3000
    server, _ = fetch()
    assert server.ranges == [3000]


def test_a_missing_file_is_not_tried_again(fetch):
    with pytest.raises(requests.HTTPError):
        fetch(404)


def test_a_crawling_connection_is_replaced_but_a_slow_line_is_left_alone(monkeypatch):
    now = [0.0]
    monkeypatch.setattr(downloads.time, "monotonic", lambda: now[0])
    pace = downloads.Pace()

    def seconds(speed, count=16):
        for _ in range(count):
            now[0] += 1
            if pace.crawls(speed):
                return True
        return False

    pace.start()
    assert not seconds(20_000_000)
    assert seconds(400_000)
    # After a few tries the lower speed is accepted as what this line can do.
    tries = 0
    pace.start()
    while seconds(400_000):
        tries += 1
        pace.start()
    assert 1 <= tries <= 6
    assert not seconds(400_000, 60)


def test_the_disk_check_counts_finished_parts_and_says_how_much_is_missing(monkeypatch, tmp_path):
    sizes = {"model.gguf": 4 * 10**9}
    monkeypatch.setattr(downloads.shutil, "disk_usage", lambda _: type("Disk", (), {"free": 2 * 10**9}))
    with pytest.raises(UserError, match="Free up 3.0 GB"):
        downloads.require_space(tmp_path, ["model.gguf"], sizes)
    with (tmp_path / "model.gguf.part").open("wb") as part:
        part.truncate(35 * 10**8)
    downloads.require_space(tmp_path, ["model.gguf"], sizes)
