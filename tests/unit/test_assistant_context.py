import copy
import json

import pytest

from servus.core.config import UserError
from servus.modules.assistant.context import fit_conversation, tool_result_content


def measure(messages):
    # Deliberately one character per token: catches assumptions about English text.
    return sum(len(m.get("content") or "") + 8 for m in messages)


def turn(question, answer):
    return [{"role": "user", "content": question}, {"role": "assistant", "content": answer}]


SYSTEM = {"role": "system", "content": "Permissions and instructions stay."}
REQUEST = {"role": "user", "content": "Keep THIS request exactly, including \u65e5\u672c\u8a9e."}


def test_the_oldest_turns_go_first_and_the_original_never_changes():
    messages = [SYSTEM, *turn("first", "old " * 2000), *turn("second", "new " * 200), REQUEST]
    original = copy.deepcopy(messages)
    fitted, usage = fit_conversation(messages, measure, 4000, 1536)
    assert messages == original
    assert fitted == [SYSTEM, *turn("second", "new " * 200), REQUEST]
    assert usage["omitted_turns"] == 1
    assert usage["input_tokens"] + usage["reserved_output_tokens"] <= 4000


def test_a_dropped_turn_takes_its_tool_calls_with_it():
    call = {"role": "assistant", "content": "", "tool_calls": [{"id": "a"}]}
    result = {"role": "tool", "tool_call_id": "a", "content": "x" * 3000}
    question, answer = turn("make a file", "Done.")
    fitted, usage = fit_conversation([SYSTEM, question, call, result, answer, REQUEST], measure, 4000, 1536)
    assert fitted == [SYSTEM, REQUEST] and usage["omitted_turns"] == 1


def test_large_tool_results_of_the_current_request_are_shortened_not_lost():
    call = {"role": "assistant", "content": "", "tool_calls": [{"id": "a"}]}
    payload = {"id": "job-123", "path": "C:/project/download", "text": "webpage " * 10000}
    result = {"role": "tool", "tool_call_id": "a", "content": json.dumps(payload)}
    messages = [SYSTEM, REQUEST, call, result]
    original = copy.deepcopy(messages)
    fitted, usage = fit_conversation(messages, measure, 4096, 1536)
    assert messages == original and fitted[:3] == original[:3]
    kept = json.loads(fitted[-1]["content"])["excerpt_of_a_longer_result"]
    assert kept["id"] == "job-123" and kept["path"] == "C:/project/download"
    assert "omitted" in kept["text"]
    assert usage["compacted_tool_results"] == 1 and usage["input_tokens"] <= 4096 - 1536


def test_small_context_gives_measured_actionable_error_without_cutting_request():
    messages = [{"role": "system", "content": "Policy" * 1000}, {"role": "user", "content": "Keep exact"}]
    with pytest.raises(UserError, match=r"6,026 input tokens.*2,048 context tokens.*1,536"):
        fit_conversation(messages, measure, 2048, 1536)
    assert messages[1]["content"] == "Keep exact"


def test_compaction_off_stops_before_anything_is_trimmed():
    messages = [SYSTEM, *turn("first", "old " * 2000), REQUEST]
    with pytest.raises(UserError, match="Nothing was trimmed"):
        fit_conversation(messages, measure, 4096, 1536, compact=False)


def test_tool_results_are_bounded_valid_json_and_do_not_change_the_log():
    result = {"items": [{"id": f"model-{n}", "text": "large \u4e16\u754c " * 10000} for n in range(40)]}
    original = copy.deepcopy(result)
    content = tool_result_content(result)
    assert len(content) < 25000 and result == original
    assert json.loads(content)["excerpt_of_a_longer_result"]["items"][0]["id"] == "model-0"
    assert json.loads(tool_result_content({"small": 1})) == {"small": 1}


def test_nothing_changes_when_it_fits():
    messages = [SYSTEM, *turn("a", "b"), REQUEST]
    fitted, usage = fit_conversation(messages, measure, 4096, 1536)
    assert fitted == messages
    assert usage["original_input_tokens"] == usage["input_tokens"]
    assert usage["omitted_turns"] == usage["compacted_tool_results"] == 0
