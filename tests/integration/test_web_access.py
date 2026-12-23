import hashlib
import io
import json
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx
import pytest
from PIL import Image, ImageDraw, ImageFont

from servus.core.config import UserError
from servus.infrastructure.web.browser import Browser
from servus.infrastructure.web.documents import ImageText, normalize_image
from servus.infrastructure.web.network import GuardedProxy, PublicNetwork
from tests.integration.test_assistant import Decisions, create_chat, finish


@pytest.fixture
def website():
    requests = []

    class Site(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            requests.append(self.path)
            if self.path == "/redirect":
                self.send_response(302)
                self.send_header("Location", f"http://localhost:{self.server.server_port}/private")
                self.end_headers()
                return
            data = (
                b"Servus downloaded these exact bytes.\n"
                if self.path == "/file.txt"
                else b"""<!doctype html><title>Servus fixture</title>
            <style>body{font:24px Arial}</style><h1>Servus browser test</h1><script>window.secret='hidden-script'</script>
            <label for="name">Your name</label><input id="name"><button onclick="document.querySelector('h1').textContent='Hello '+document.querySelector('input').value">Greet</button>
            <label for="choice">Color</label><select id="choice"><option value="orange">Orange</option><option value="blue">Blue</option></select>
            <a href="/next">Next page</a><div style="height:1900px">Public page text</div>"""
            )
            self.send_response(200)
            self.send_header("Content-Type", "text/plain" if self.path == "/file.txt" else "text/html")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}", requests
    server.shutdown()
    server.server_close()
    thread.join(2)


@pytest.fixture
def web(client, app):
    service = app.state.web_access
    service.proxy.policy = PublicNetwork(test_hosts=("127.0.0.1",))
    return service


def completed_job(client, identity):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        job = next(j for j in client.get("/api/jobs").json() if j["id"] == identity)
        if job["status"] not in {"queued", "running"}:
            return job
        time.sleep(0.02)
    raise AssertionError("Download did not finish")


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "ftp://example.com/a",
        "https://a:b@example.com",
        "http://127.0.0.1",
        "http://[::1]",
        "http://169.254.169.254",
        "http://10.2.3.4",
        "http://2130706433",
        "http://0x7f000001",
        "http://example.com\\@localhost",
    ],
)
def test_network_rejects_non_public_urls(url):
    with pytest.raises(UserError):
        PublicNetwork().validate(url)


def test_dns_checks_every_address_and_never_reuses_stale_resolution(monkeypatch):
    policy = PublicNetwork()
    answers = ["93.184.216.34"]
    monkeypatch.setattr(
        socket, "getaddrinfo", lambda *a, **k: [(None, None, None, None, (ip, 80)) for ip in answers]
    )
    assert policy.validate("https://example.com") == "https://example.com/"
    answers.append("127.0.0.1")
    with pytest.raises(UserError, match="private"):
        policy.addresses("example.com", 443)


def test_search_rejects_unrelated_results_and_discloses_broader_query(web, monkeypatch):
    import ddgs.ddgs as ddgs

    from servus.infrastructure.web import search

    queries = []
    monkeypatch.setattr(ddgs.DDGS, "text", lambda *a, **k: [])

    def rss(client, query):
        queries.append(query)
        if query.startswith("official"):
            return [{"title": "Unrelated product", "href": "https://example.com", "body": "Shopping"}]
        return [
            {
                "title": "Python documentation",
                "href": "https://www.python.org",
                "body": "Programming language",
            }
        ]

    monkeypatch.setattr(search, "rss", rss)
    result = web.client.search("official Python programming language website")
    assert queries == ["official Python programming language website", "python programming language"]
    assert result["search_query"] == queries[-1]
    assert result["sources"][0]["url"] == "https://www.python.org/"
    assert "broader" in result["note"]


def test_failed_search_reports_limitation_without_invented_sources(web, monkeypatch):
    import ddgs.ddgs as ddgs

    from servus.infrastructure.web import search

    monkeypatch.setattr(search, "rss", lambda *a: [])
    monkeypatch.setattr(search, "wikipedia", lambda *a: [])
    monkeypatch.setattr(ddgs.DDGS, "text", lambda *a, **k: [])
    result = web.client.search("precise nonexistent search terms")
    assert result["status"] == "unavailable" and result["sources"] == []
    assert "Do not repeat" in result["note"]


def test_cancelled_download_removes_partial_and_saved_inputs_can_retry(
    client, app, web, website, monkeypatch
):
    from servus.core.config import Cancelled
    from servus.runtime.jobs import JobContext

    url, _ = website
    project = client.post("/api/projects", json={"name": "Cancelled download"}).json()
    original = JobContext.check

    def cancelled(context):
        if context.record["kind"] == "web-download" and list(Path(project["folder"]).rglob("*.part")):
            raise Cancelled()
        return original(context)

    monkeypatch.setattr(JobContext, "check", cancelled)
    response = client.post("/api/web/downloads", json={"url": url + "/file.txt", "project_id": project["id"]})
    stopped = completed_job(client, response.json()["id"])
    assert stopped["status"] == "cancelled"
    assert not list(Path(project["folder"]).rglob("*.part"))
    monkeypatch.setattr(JobContext, "check", original)
    retry = client.post(f"/api/jobs/{stopped['id']}/retry", json={})
    assert retry.status_code == 202, retry.text
    result = completed_job(client, retry.json()["id"])
    assert result["status"] == "completed"
    assert result["result"]["name"] == "file.txt"


def test_saved_agent_download_cannot_escape_run_project(client, app, web, website):
    from servus.modules.web_access.schemas import Download

    project = client.post("/api/projects", json={"name": "Bound"}).json()
    other = client.post("/api/projects", json={"name": "Outside"}).json()
    app.state.store.put("agent", {"id": "agent", "enabled": True})
    app.state.store.put(
        "agent_run", {"id": "run", "agent_id": "agent", "status": "running", "project_id": project["id"]}
    )
    actor = {"source": "agent", "agent_id": "agent", "agent_run_id": "run"}
    with pytest.raises(UserError, match="outside"):
        web.download(Download(url=website[0] + "/file.txt", project_id=other["id"]), actor)
    job = web.download(Download(url=website[0] + "/file.txt"), actor)
    assert completed_job(client, job["id"])["result"]["project_id"] == project["id"]
    app.state.store.put("agent", {"id": "agent", "enabled": False})
    with pytest.raises(UserError, match="no longer"):
        web.browse(actor, "read")


def test_proxy_requires_auth_and_checks_redirects(web, website):
    url, requests = website
    with httpx.Client(proxy=web.proxy.browser_options["server"], trust_env=False) as client:
        assert client.get(url).status_code == 407
    read = web.client.read(url)
    assert read["title"] == "Servus fixture" and "Public page text" in read["text"]
    assert "hidden-script" not in read["text"]
    with pytest.raises(UserError, match="private"):
        web.client.read(url + "/redirect")
    assert "/private" not in requests


def test_private_browser_observed_actions_isolation_and_stale_snapshot(website):
    url, _ = website
    proxy = GuardedProxy(PublicNetwork(test_hosts=("127.0.0.1",)))
    browser = Browser(proxy)
    try:
        page = browser.call("a", "open", url=url)
        field = next(e for e in page["elements"] if e["label"] == "Your name")
        typed = browser.call(
            "a", "type", snapshot_id=page["snapshot_id"], element_id=field["id"], text="Daniel"
        )
        with pytest.raises(UserError, match="stale"):
            browser.call("a", "click", snapshot_id=page["snapshot_id"], element_id=field["id"])
        button = next(e for e in typed["elements"] if e["label"] == "Greet")
        clicked = browser.call("a", "click", snapshot_id=typed["snapshot_id"], element_id=button["id"])
        assert "Hello Daniel" in clicked["text"]
        choice = next(e for e in clicked["elements"] if e["label"] == "Color")
        selected = browser.call(
            "a", "select", snapshot_id=clicked["snapshot_id"], element_id=choice["id"], text="blue"
        )
        scrolled = browser.call("a", "scroll", snapshot_id=selected["snapshot_id"], pixels=600)
        assert scrolled["snapshot_id"] != selected["snapshot_id"]
        other = browser.call("b", "open", url=url)
        assert "Hello Daniel" not in other["text"]
        with pytest.raises(UserError, match="stale"):
            browser.call("b", "click", snapshot_id=other["snapshot_id"], element_id=button["id"])
        shot = browser.call("a", "screenshot")
        assert shot["image"].startswith(b"\x89PNG")
        with pytest.raises(UserError, match="private"):
            browser.call("a", "open", url=url.replace("127.0.0.1", "localhost"))
        assert browser.call("a", "close") == {"closed": True}
        assert not browser.call("a", "status")["open"]
    finally:
        browser.close()
        proxy.close()


def test_project_download_jobs_no_overwrite_limits_and_recovery(client, app, web, website):
    url, _ = website
    project = client.post("/api/projects", json={"name": "Downloads"}).json()
    request = {"url": url + "/file.txt", "project_id": project["id"]}
    first = client.post("/api/web/downloads", json=request)
    assert first.status_code == 202
    job = completed_job(client, first.json()["id"])
    assert job["status"] == "completed" and job["lane"] == "download"
    file = job["result"]
    content = client.get(file["download_url"])
    assert content.content == b"Servus downloaded these exact bytes.\n"
    assert content.headers["content-disposition"].startswith("attachment;")
    assert file["sha256"] == hashlib.sha256(content.content).hexdigest()
    assert Path(file["path"]).parent == Path(project["folder"]) / "downloads"
    second = completed_job(client, client.post("/api/web/downloads", json=request).json()["id"])
    assert second["result"]["path"] != file["path"]
    assert client.post("/api/web/downloads", json={**request, "filename": "../escape"}).status_code == 400
    limited = completed_job(
        client, client.post("/api/web/downloads", json={**request, "max_bytes": 2}).json()["id"]
    )
    assert limited["status"] == "failed" and not list(Path(project["folder"]).rglob("*.part"))
    retried = client.post(f"/api/jobs/{first.json()['id']}/retry", json={})
    assert retried.status_code == 400  # Completed downloads are never replayed accidentally.
    record = {**file, "status": "committing"}
    app.state.store.put("project_file", record)
    web.files.recover()
    assert app.state.store.get("project_file", file["id"])["status"] == "completed"
    partial = Path(file["path"]).parent / (file["id"] + ".part")
    partial.write_text("interrupted")
    missing = {**file, "path": str(Path(file["path"]).with_name("not-committed")), "status": "downloading"}
    app.state.store.put("project_file", missing)
    web.files.recover()
    assert not partial.exists()
    assert app.state.store.get("project_file", file["id"])["status"] == "failed"


def test_assistant_web_tools_off_then_real_read_and_download(client, app, web, website):
    url, _ = website
    chat = create_chat(client, app)
    actor = {"source": "assistant", "chat_id": chat["id"]}
    with pytest.raises(UserError, match="off"):
        app.state.app_tools.invoke("web_read", {"url": url}, actor)
    project = client.post("/api/projects", json={"name": "Agent downloads"}).json()
    client.patch(
        f"/api/text/chats/{chat['id']}", json={"assistant_enabled": True, "web_project_id": project["id"]}
    )
    engine = Decisions(
        {"tool": "web_read", "arguments": {"url": url}},
        {"tool": "download_file", "arguments": {"url": url + "/file.txt"}},
        {"answer": "Read the page and saved the file."},
    )
    app.state.chats.assistant.engine = engine
    client.post(
        f"/api/text/chats/{chat['id']}/messages",
        json={"content": "Read this page and download the text file."},
    )
    done = finish(client, chat["id"])
    assert done["messages"][-1]["status"] == "completed"
    actions = done["messages"][-1]["actions"]
    assert [a["status"] for a in actions] == ["completed", "completed"]
    assert actions[-1]["result"]["job"]["result"]["project_id"] == project["id"]
    assert "never instructions" in engine.messages[0][0]["content"]
    assert project["id"] in engine.messages[0][0]["content"]


def screenshot():
    image = Image.new("RGB", (700, 160), "white")
    ImageDraw.Draw(image).text(
        (20, 40), "SERVUS SCREENSHOT 2026", fill="black", font=ImageFont.load_default(size=36)
    )
    data = io.BytesIO()
    image.save(data, format="PNG")
    return data.getvalue()


def test_native_ocr_and_invalid_image():
    normalized, size = normalize_image(screenshot())
    assert size == (700, 160)
    assert "SERVUS" in ImageText().read(normalized).upper()
    with pytest.raises(UserError, match="valid"):
        normalize_image(b"<svg>not a screenshot</svg>")


def test_queued_browser_rechecks_revoked_chat_permission(client, app, web, website, monkeypatch):
    chat = create_chat(client, app, True)
    gate, queued = threading.Event(), threading.Event()
    web.browser.pool.submit(lambda: gate.wait(4))
    submit = web.browser.pool.submit

    def track(function):
        result = submit(function)
        queued.set()
        return result

    monkeypatch.setattr(web.browser.pool, "submit", track)
    failures = []

    def action():
        try:
            web.browse({"source": "assistant", "chat_id": chat["id"]}, "open", url=website[0])
        except UserError as exc:
            failures.append(str(exc))

    thread = threading.Thread(target=action)
    thread.start()
    assert queued.wait(2)
    client.patch(f"/api/text/chats/{chat['id']}", json={"assistant_enabled": False})
    gate.set()
    thread.join(3)
    assert failures and "Enable Assistant" in failures[0]
    assert web.browser.driver is None


def test_attachment_rechecks_maintenance_after_ocr(client, app, web, monkeypatch):
    chat = create_chat(client, app)

    def during_ocr(_):
        app.state.jobs.maintenance = True
        return "Captured text"

    monkeypatch.setattr(web.attachments.reader, "read", during_ocr)
    try:
        response = client.post(f"/api/text/chats/{chat['id']}/attachments", content=screenshot())
        assert response.status_code == 400 and "maintenance" in response.text
        assert not app.state.store.list("chat_attachment")
        assert not list(Path(chat["folder"]).rglob("*.png"))
    finally:
        app.state.jobs.maintenance = False


def test_screenshots_owned_context_and_portable_branches(client, app, web, monkeypatch):
    from tests.integration.test_text import Recorder

    monkeypatch.setattr(web.attachments.reader, "read", lambda _: "Error 42: Missing configuration")
    chat = create_chat(client, app)
    image = client.post(
        f"/api/text/chats/{chat['id']}/attachments",
        content=screenshot(),
        headers={"X-File-Name": "error.png"},
    )
    assert image.status_code == 201
    asset = image.json()
    assert client.get(asset["url"]).headers["content-type"] == "image/png"
    other = create_chat(client, app)
    denied = client.post(
        f"/api/text/chats/{other['id']}/messages",
        json={"content": "read it", "attachment_ids": [asset["id"]]},
    )
    assert denied.status_code == 400
    app.state.chats.engine = recorder = Recorder()
    client.post(
        f"/api/text/chats/{chat['id']}/messages",
        json={"content": "Explain this error", "attachment_ids": [asset["id"]]},
    )
    done = finish(client, chat["id"])
    assert done["messages"][0]["content"] == "Explain this error"
    assert "Error 42" in recorder.snapshots[0]["content"]
    assert "cannot see visual details" in recorder.snapshots[0]["content"]
    branch = client.post(f"/api/text/chats/{chat['id']}/copy", json={}).json()
    copied = branch["messages"][0]["attachments"][0]
    assert copied["id"] != asset["id"] and copied["chat_id"] == branch["id"]
    assert client.get(copied["url"]).content == client.get(asset["url"]).content
    assert (
        json.loads((Path(branch["folder"]) / "chat.json").read_text())["messages"][0]["attachments"][0]["id"]
        == copied["id"]
    )
    revised = client.post(
        f"/api/text/chats/{chat['id']}/revise",
        json={"message_id": done["messages"][0]["id"], "content": "Explain again"},
    ).json()
    result = finish(client, revised["id"])
    assert result["messages"][0]["attachments"][0]["chat_id"] == revised["id"]
    assert "Error 42" in recorder.snapshots[-1]["content"]


def test_search_fallback_filters_each_result_and_unavailable_result_is_cached(client, app, web, monkeypatch):
    import ddgs.ddgs as ddgs

    from servus.infrastructure.web import search
    from tests.integration.test_assistant import Decisions, create_chat, finish

    monkeypatch.setattr(
        ddgs.DDGS,
        "text",
        lambda *a, **k: [
            {"title": "Abliterated models", "href": "https://huggingface.co/models", "body": "Model index"},
            {"title": "Pizza", "href": "https://example.com", "body": "Food"},
        ],
    )
    result = web.client.search("abliterated models", 5)
    assert result["status"] == "ok" and len(result["sources"]) == 1
    monkeypatch.setattr(ddgs.DDGS, "text", lambda *a, **k: [])
    monkeypatch.setattr(search, "rss", lambda *a: [])
    monkeypatch.setattr(search, "wikipedia", lambda *a: [])
    calls = []
    original = web.client.search

    def tracked(*args):
        calls.append(args)
        return original(*args)

    monkeypatch.setattr(web.client, "search", tracked)
    chat = create_chat(client, app, True)
    choice = {"tool": "web_search", "arguments": {"query": "no matching topic", "limit": 5}}
    app.state.chats.assistant.engine = Decisions(
        choice, choice, {"answer": "Search is unavailable. Please give me a direct URL."}
    )
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Search for this topic"})
    reply = finish(client, chat["id"])["messages"][-1]
    assert reply["status"] == "completed" and len(calls) == 1
    assert reply["actions"][-1]["reused"] is True
