import pytest

from servus.core.config import UserError
from servus.modules.automation.catalog import automation_blocks
from servus.modules.automation.graph import compile_graph
from servus.modules.automation.schemas import CONFIGS, Workflow


def test_examples_compile_and_block_schemas_match_runtime():
    catalog = automation_blocks()
    assert {b["kind"] for b in catalog["blocks"]} == set(CONFIGS)
    for example in catalog["examples"]:
        compile_graph(Workflow.model_validate(example))
    for kind, schema in CONFIGS.items():
        assert automation_blocks(kind)["config_schema"] == schema.model_json_schema()


def test_catalog_is_read_only_and_respects_assistant_mode(client, app):
    store = app.state.store
    store.put("text_model", {"id": "catalog-model", "name": "Fixture", "path": "unused"})
    chat = client.post("/api/text/chats", json={"model_id": "catalog-model", "assistant_enabled": False}).json()
    actor = {"source": "assistant", "chat_id": chat["id"]}
    with pytest.raises(UserError, match="Assistant mode is off"):
        app.state.app_tools.invoke("automation_blocks", {}, actor)
    client.patch(f"/api/text/chats/{chat['id']}", json={"assistant_enabled": True})
    before = {kind: store.list(kind) for kind in ["project", "workflow", "job"]}
    result = app.state.app_tools.invoke("automation_blocks", {"kind": "text"}, actor)
    assert result["output"] == "prompts"
    assert "model_id" in result["config_schema"]["properties"]
    assert {kind: store.list(kind) for kind in before} == before
    assert not app.state.app_tools.tools["automation_blocks"].mutates
