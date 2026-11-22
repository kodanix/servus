"""Conservative admission when a provider does not expose its tokenizer.

This is a byte-based estimate, not an exact provider token count. Provider usage
remains authoritative. Keep the same estimator for fitting and cost reservation.
"""

import json
from types import SimpleNamespace


def estimated_tokens(messages, tools=()):
    result = len(json.dumps(messages, ensure_ascii=False).encode("utf-8")) + 256 * len(messages)
    if tools:
        result += len(json.dumps(tools, ensure_ascii=False).encode("utf-8")) + 256 * len(tools)
    return result


class ProviderTokenizer:
    def __init__(self, tools=()):
        self.tools = tools

    def apply_chat_template(self, messages, **_):
        return {
            "messages": messages,
            "input_ids": SimpleNamespace(shape=(1, estimated_tokens(messages, self.tools))),
        }
