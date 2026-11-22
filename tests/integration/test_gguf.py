import json
import struct
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from servus.core.config import UserError
from servus.modules.chat.schemas import HubModel
from servus.modules.models.gguf import check_file, metadata, variants


def fixture_gguf(path, **extra):
    values = {
        "general.architecture": "qwen35",
        "tokenizer.chat_template": "{{ messages }}",
        "qwen35.context_length": 32768,
        **extra,
    }

    def string(value):
        data = value.encode()
        return struct.pack("<Q", len(data)) + data

    data = b"GGUF" + struct.pack("<IQQ", 3, 1, len(values))
    for key, value in values.items():
        data += string(key)
        data += (
            struct.pack("<I", 8) + string(value) if isinstance(value, str) else struct.pack("<II", 4, value)
        )
    path.write_bytes(data + b"tensor-fixture")
    return path


def test_llama_server_delegates_idle_lifetime_to_servus(monkeypatch, tmp_path):
    import servus.infrastructure.llama_cpp.process as module

    binary = tmp_path / "llama-server.exe"
    binary.touch()
    monkeypatch.setattr(module, "runtime_path", lambda _: binary)
    monkeypatch.setenv("LLAMA_ARG_SLEEP_IDLE_SECONDS", "300")
    launched = {}

    class LaunchCaptured(Exception):
        pass

    def capture(args, **kwargs):
        launched.update(args=args, env=kwargs["env"])
        raise LaunchCaptured()

    monkeypatch.setattr(module.subprocess, "Popen", capture)
    server = module.LlamaServer(tmp_path)
    with pytest.raises(LaunchCaptured):
        server.start(
            {"path": str(tmp_path / "model.gguf")},
            {"context_window": 4096, "gpu_layers": 0, "threads": 0},
            SimpleNamespace(),
        )
    args = launched["args"]
    assert args[args.index("--sleep-idle-seconds") + 1] == "-1"
    assert args[args.index("--reasoning") + 1] == "off"
    assert args[args.index("--reasoning-budget") + 1] == "0"
    assert "LLAMA_ARG_SLEEP_IDLE_SECONDS" not in launched["env"]
    assert server.log is None


def test_stream_reports_real_progress_without_exposing_reasoning(monkeypatch):
    from servus.runtime.engines import gguf

    events = [
        {"prompt_progress": {"processed": 0, "total": 1024, "cache": 256}},
        {"prompt_progress": {"processed": 512, "total": 1024}},
        {"prompt_progress": {"processed": 512, "total": 1024}},
        {"prompt_progress": {"processed": 1024, "total": 1024}},
        {"choices": [{"delta": {"reasoning_content": "private reasoning"}}]},
        {"choices": []},
        {"choices": [{"delta": {"content": '{"final":"Hello"}'}}]},
        {
            "choices": [],
            "usage": {
                "prompt_tokens": 1024,
                "completion_tokens": 8,
                "prompt_tokens_details": {"cached_tokens": 256},
            },
        },
    ]
    stream = "".join("data: " + json.dumps(event) + "\n\n" for event in events) + "data: [DONE]\n\n"
    sent = {}

    def request(req):
        sent.update(json.loads(req.content))
        return httpx.Response(200, text=stream)

    clock = iter(range(0, 100, 2))
    monkeypatch.setattr(gguf, "time", SimpleNamespace(monotonic=lambda: next(clock)))
    progress, output = [], []
    context = SimpleNamespace(check=lambda: None, update=lambda p, m, **kw: progress.append((m, kw)))
    engine = gguf.GgufEngine.__new__(gguf.GgufEngine)
    with httpx.Client(base_url="http://fixture", transport=httpx.MockTransport(request)) as client:
        engine.server = SimpleNamespace(client=client, check=lambda r: r.raise_for_status())
        result = engine.generate([], 128, 0, context, lambda c, u: output.append(c), {}, decision=True)
    assert sent["return_progress"] is True and sent["reasoning_budget"] == 0
    assert sent["cache_prompt"] is True
    assert result["prompt_cached_tokens"] == 256 and result["prompt_processed_tokens"] == 1024
    assert result["content"] == '{"final":"Hello"}' and result["input_tokens"] == 1024
    assert len(progress) == 6  # Start, three distinct prefill counts, two output chunks.
    assert "private reasoning" not in str(progress) + str(output) + str(result)
    assert all(change["inference_activity"] for _, change in progress)


def test_metadata_shards_and_non_chat_files(tmp_path):
    first = fixture_gguf(tmp_path / "model-00001-of-00002.gguf", **{"split.count": 2, "split.no": 0})
    with pytest.raises(UserError, match="every numbered"):
        check_file(first)
    second = fixture_gguf(tmp_path / "model-00002-of-00002.gguf", **{"split.count": 2, "split.no": 1})
    family, size, _ = check_file(first)
    assert family == "qwen35" and size == first.stat().st_size + second.stat().st_size
    with pytest.raises(UserError, match="first GGUF"):
        check_file(second)
    no_template = fixture_gguf(tmp_path / "base.gguf", **{"tokenizer.chat_template": ""})
    with pytest.raises(UserError, match="chat template"):
        check_file(no_template)
    (tmp_path / "broken.gguf").write_bytes(b"GGUF" + struct.pack("<IQQQ", 3, 1, 1, 2**50))
    with pytest.raises(UserError, match="oversized"):
        metadata(tmp_path / "broken.gguf")


def test_variant_filter_groups_shards_and_explains_special_formats():
    rows = variants(
        {
            "model-Q4.gguf": 20,
            "model-Q8-00001-of-00002.gguf": 30,
            "model-Q8-00002-of-00002.gguf": 40,
            "patch-unsloth/model.gguf": 2,
            "mmproj.gguf": 5,
            "model-Ternary-Bonsai-PQ2_0.gguf": 8,
            "../escape.gguf": 1,
        }
    )
    assert len(rows) == 5
    split = next(r for r in rows if "00001" in r["filename"])
    assert split["size_bytes"] == 70 and len(split["files"]) == 2
    assert sum(r["compatible"] for r in rows) == 2
    assert all(r["reason"] for r in rows if not r["compatible"])


def hub_fixture(monkeypatch, names):
    import servus.modules.models.text_imports as module

    info = SimpleNamespace(
        sha="a" * 40, siblings=[SimpleNamespace(rfilename=n, size=100) for n in names], card_data=None
    )
    monkeypatch.setattr(module, "HfApi", lambda **kw: SimpleNamespace(model_info=lambda *a, **k: info))
    return info


def test_inspect_and_import_choose_one_variant_pin_retry_and_keep_settings(
    app, client, tmp_path, monkeypatch
):
    names = ["chat-Q4.gguf", "chat-Q8.gguf", "README.md"]
    hub_fixture(monkeypatch, names)
    inspect = client.post("/api/text/models/inspect", json={"source": "owner/repo"}).json()
    assert inspect["backend"] == "llama.cpp" and inspect["selection_required"]
    assert inspect["files"] == [] and inspect["size_bytes"] == 0
    selected = client.post(
        "/api/text/models/inspect", json={"source": "owner/repo", "filename": names[0]}
    ).json()
    assert selected["files"] == [names[0]] and selected["size_bytes"] == 100
    downloads = []

    def download(repo, revision, files, sizes, folder, token, context):
        downloads.append((revision, files))
        fixture_gguf(folder / files[0])

    monkeypatch.setattr(app.state.text_models.downloader, "download", download)
    monkeypatch.setattr(app.state.text_models, "ensure_gguf_runtime", lambda context: None)

    class Context:
        record = {"payload": {"request": {"source": "owner/repo"}}}

        def check(self):
            pass

        def update(self, p, m, **changes):
            self.record.update(changes)

    context = Context()
    with pytest.raises(UserError, match="Choose one"):
        app.state.text_models.import_hub(HubModel(source="owner/repo"), context)
    result = app.state.text_models.import_hub(
        HubModel(
            source="https://huggingface.co/owner/repo/blob/main/chat-Q4.gguf",
            runtime_config={"gpu_layers": 0, "context_window": 4096},
        ),
        context,
    )
    assert result["format"] == "GGUF" and Path(result["path"]).name == names[0]
    assert downloads == [("a" * 40, [names[0]])]
    assert context.record["payload"]["request"]["filename"] == names[0]
    assert result["runtime_config"]["gpu_layers"] == 0
    response = client.patch(
        f"/api/text/models/{result['id']}/runtime", json={"context_window": 16384, "gpu_layers": 12}
    )
    assert response.status_code == 200 and response.json()["runtime_config"]["gpu_layers"] == 12
    assert (
        client.patch(f"/api/text/models/{result['id']}/runtime", json={"gpu_layers": -2}).status_code == 422
    )
    assert (
        client.patch(f"/api/text/models/{result['id']}/runtime", json={"context_window": 65536}).status_code
        == 400
    )


def test_gguf_backup_keeps_external_shards_and_names(app, tmp_path):
    from servus.modules.workspace.backups import Backups

    first = fixture_gguf(tmp_path / "model-00001-of-00002.gguf", **{"split.count": 2})
    second = fixture_gguf(tmp_path / "model-00002-of-00002.gguf", **{"split.count": 2, "split.no": 1})
    model = app.state.text_models.register(first)
    workspace = SimpleNamespace(
        store=app.state.store, library=app.state.library, text_models=app.state.text_models
    )
    files, mappings = Backups(workspace).inventory(True)
    selected = [(p, member) for p, member in files if f"external/{model['id']}/weights" in member]
    assert {p for p, _ in selected} == {first, second}
    assert all(member.endswith(p.name) for p, member in selected)


def test_workflow_export_and_resolution_preserve_gguf_quantization(app, tmp_path):
    import json

    from servus.modules.automation.packages.format import decode_package
    from tests.integration.test_workflow_packages import graph

    path = fixture_gguf(tmp_path / "model-Q4.gguf")
    record = app.state.text_models.register(path, repo="owner/model", revision="a" * 40, filename=path.name)
    exported = app.state.workflow_packages.export(graph(record["id"]).model_dump())
    package = json.loads(exported)
    dependency = package["dependencies"][0]
    assert dependency["source"]["filename"] == path.name
    decode_package(exported)
    assert app.state.workflow_packages._matches(record, dependency)
    assert not app.state.workflow_packages._matches({**record, "filename": "model-Q8.gguf"}, dependency)
