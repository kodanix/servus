"""Fit a conversation with tool calls into a measured token budget.

Instructions, the current request and every tool call are kept intact. Older turns go
first, then tool results become explicitly marked excerpts. Saved history and the full
results in the action log never change.
"""

import copy
import json

from servus.core.config import UserError

# Room for one answer. A document or a presentation is written inside a single tool call.
OUTPUT_RESERVE = 4096
# About 1,500 tokens: enough for one web page or table, quick to read without a graphics card.
RESULT_CHARACTERS = 6000


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def excerpt(value, text_limit, item_limit):
    """Keep valid JSON and identifiers; never present omitted text as complete."""
    if isinstance(value, str):
        if len(value) <= text_limit:
            return value
        return value[:text_limit] + f"\n[excerpt: {len(value) - text_limit} characters omitted]"
    if isinstance(value, list):
        result = [excerpt(item, text_limit, item_limit) for item in value[:item_limit]]
        if len(value) > item_limit:
            result.append({"_servus_omitted_items": len(value) - item_limit})
        return result
    if isinstance(value, dict):
        # Small identifying fields survive every reduction, including nested jobs.
        identity = {
            "id",
            "name",
            "title",
            "status",
            "error",
            "url",
            "path",
            "filename",
            "confirmation_required",
        }
        keep = [key for key in value if key in identity or key.endswith(("_id", "_path", "_url"))]
        others = [key for key in value if key not in keep]
        keep += others[:item_limit]
        result = {
            key: item
            if key in keep and isinstance(item := value[key], str) and len(item) <= 512
            else excerpt(value[key], text_limit, item_limit)
            for key in keep
        }
        if len(keep) < len(value):
            result["_servus_omitted_fields"] = len(value) - len(keep)
        return result
    return value


def tool_result_content(result, limit=RESULT_CHARACTERS):
    """A tool result as complete JSON of a bounded size, never cut in the middle of a value."""
    value, reduced = result, False
    for text_limit, item_limit in ((limit, 60), (limit * 2 // 3, 30), (1500, 12), (400, 5), (120, 2)):
        if len(encoded(value)) <= limit:
            break
        value, reduced = excerpt(result, text_limit, item_limit), True
    return encoded({"excerpt_of_a_longer_result": value} if reduced else value)


def fit_conversation(messages, measure, window, reserve=OUTPUT_RESERVE, *, compact=True):
    """Return messages that fit the window, and an observable account of what was left out.

    ``measure`` counts the tokens of a message list exactly as the model will receive it.
    """
    fitted = copy.deepcopy(messages)
    budget = window - reserve
    original = tokens = measure(fitted)
    if not compact and tokens > budget:
        raise UserError(
            f"Automatic compaction is off. This prompt needs {tokens:,} input tokens plus {reserve:,} response tokens, exceeding the {window:,}-token window. Enable compaction or increase context. Nothing was trimmed."
        )

    def current_request():
        return max(index for index, message in enumerate(fitted) if message["role"] == "user")

    omitted = 0
    while tokens > budget:
        start = next((i for i, m in enumerate(fitted) if m["role"] != "system"), len(fitted))
        end = current_request()
        if start >= end:
            break
        # One whole turn: the question, and everything up to the next question.
        following = next((i for i in range(start + 1, end) if fitted[i]["role"] == "user"), end)
        del fitted[start:following]
        omitted += 1
        tokens = measure(fitted)

    shortened = set()
    for limit in (3000, 1200, 500, 160):
        for index, message in enumerate(fitted):
            if tokens <= budget:
                break
            if message["role"] != "tool" or len(message["content"]) <= limit:
                continue
            try:
                value = json.loads(message["content"])
            except ValueError:
                value = message["content"]
            message["content"] = tool_result_content(value, limit)
            shortened.add(index)
            tokens = measure(fitted)

    if tokens > budget:
        raise UserError(
            f"This request needs {tokens:,} input tokens after trimming, but the model has "
            f"{window:,} context tokens with {reserve:,} reserved for its response. "
            "Send a shorter message, or give the model a longer memory in Chat settings."
        )
    return fitted, {
        "input_tokens": tokens,
        "original_input_tokens": original,
        "context_window": window,
        "reserved_output_tokens": reserve,
        "omitted_turns": omitted,
        "compacted_tool_results": len(shortened),
    }
