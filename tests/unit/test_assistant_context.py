import copy
import json
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.modules.assistant.context import (
    BACKGROUND,
    REQUEST,
    TOOL_RESULT,
    prepare_assistant_context,
    tool_result_content,
)


def render(messages):
    # Deliberately one character per token: catches assumptions about English text.
    count = sum(len(m["content"]) + 8 for m in messages)
    return {"input_ids": SimpleNamespace(shape=(1, count)), "messages": copy.deepcopy(messages)}


def background(turns, sources=()):
    return {
        "role": "user",
        "content": BACKGROUND
        + json.dumps({"prior_turns": turns, "selected_reference_chats": list(sources)})
        + REQUEST
        + "Keep THIS request exactly, including \u65e5\u672c\u8a9e.",
    }


def test_preserves_current_request_instructions_and_original_history():
    messages = [
        {"role": "system", "content": "Permissions and instructions stay."},
        background(["old " * 2000, "new " * 200]),
    ]
    original = copy.deepcopy(messages)
    fitted, inputs, usage = prepare_assistant_context(messages, render, 4000)
    assert messages == original
    assert fitted[0] == original[0]
    assert fitted[1]["content"].split(REQUEST)[-1] == original[1]["content"].split(REQUEST)[-1]
    assert usage["omitted_turns"] == 1
    assert "new " in fitted[1]["content"]
    assert usage["input_tokens"] + usage["reserved_output_tokens"] <= 4000
    assert inputs["messages"] == fitted


def test_reference_counts_describe_only_the_retained_turns():
    messages = [background([], [{"id": "reference", "title": "Shared", "turns": ["old " * 2000, "new"]}])]
    _, _, usage = prepare_assistant_context(messages, render, 2400)
    assert usage["context_sources"] == [{"id": "reference", "title": "Shared", "turns": 1}]
    assert usage["omitted_turns"] == 1


def test_large_tool_results_fit_without_losing_completed_calls_or_ids():
    choice = {
        "role": "assistant",
        "content": '{"tool":"download_file","arguments":{"url":"https://example.org/model"}}',
    }
    messages = [
        {"role": "system", "content": "Policy"},
        {"role": "user", "content": "Current request"},
        choice,
        {
            "role": "user",
            "content": TOOL_RESULT
            + json.dumps(
                {
                    "job": {
                        "id": "job-123",
                        "status": "completed",
                        "result": {"path": "C:/project/download", "text": "webpage " * 10000},
                    }
                }
            ),
        },
    ]
    original = copy.deepcopy(messages)
    fitted, _, usage = prepare_assistant_context(messages, render, 4096)
    assert messages == original
    assert fitted[:3] == original[:3]
    result = json.loads(fitted[-1]["content"][len(TOOL_RESULT) :])
    assert result["result"]["job"]["status"] == "completed"
    assert result["result"]["job"]["id"] == "job-123"
    assert result["result"]["job"]["result"]["path"] == "C:/project/download"
    assert "omitted" in result["result"]["job"]["result"]["text"]
    assert usage["compacted_tool_results"] == 1
    assert usage["input_tokens"] <= 4096 - 1536


def test_small_context_gives_measured_actionable_error_without_cutting_request():
    messages = [{"role": "system", "content": "Policy" * 1000}, {"role": "user", "content": "Keep exact"}]
    with pytest.raises(UserError, match=r"6,026 input tokens.*2,048 context tokens.*1,536"):
        prepare_assistant_context(messages, render, 2048)
    assert messages[1]["content"] == "Keep exact"


def test_tool_result_transport_is_bounded_valid_json_and_does_not_change_log():
    result = {"items": [{"id": f"model-{n}", "text": "large \u4e16\u754c " * 10000} for n in range(40)]}
    original = copy.deepcopy(result)
    content = tool_result_content(result)
    assert len(content) < 25000
    assert result == original
    value = json.loads(content[len(TOOL_RESULT) :])
    assert "Excerpt" in value["_servus_context"]
    assert value["result"]["items"][0]["id"] == "model-0"
    _, _, usage = prepare_assistant_context([{"role": "user", "content": content}], render, 32768)
    assert usage["compacted_tool_results"] == 1


def test_no_compaction_when_budget_fits():
    messages = [{"role": "system", "content": "Policy"}, background(["keep this"])]
    fitted, _, usage = prepare_assistant_context(messages, render, 4096)
    assert fitted == messages
    assert usage["original_input_tokens"] == usage["input_tokens"]
    assert usage["omitted_turns"] == usage["compacted_tool_results"] == 0
