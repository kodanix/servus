"""Which tools a model sees, in the native function format every engine understands.

A short, fixed list is what makes a small local model reliable and quick: it can tell the tools
apart, and the engine reads the list once and remembers it. Everything else in the catalogue
stays one step away through more_tools and use_tool.
"""

import json
import re

from servus.core.config import UserError

# What people ask for in a chat, in the order the model reads it.
CHAT_TOOLS = (
    "web_search",
    "web_read",
    "weather",
    "download_model",
    "make_project",
    "create_image",
    "create_spreadsheet",
    "edit_spreadsheet",
    "create_document",
    "create_presentation",
    "create_speech",
    "read_file",
    "calculate",
    "list_library",
    "computer_files",
    "remember",
    "servus_help",
)
NATIVE_LIMIT = 16

MORE = {
    "name": "more_tools",
    "description": "Find other Servus tools: existing projects, automations, scheduled tasks, LoRA training, "
    "browsing websites, code workspaces, connected services, deleting a project.",
    "arguments": {
        "type": "object",
        "properties": {"need": {"type": "string", "description": "What you want to do, in English"}},
        "required": ["need"],
    },
}
USE = {
    "name": "use_tool",
    "description": "Run a tool that more_tools found.",
    "arguments": {
        "type": "object",
        "properties": {"name": {"type": "string"}, "arguments": {"type": "object"}},
        "required": ["name", "arguments"],
    },
}
# Limits are checked when a tool runs. In the prompt they only cost time, and very large ones
# make the engine's argument grammar too big to build.
DROPPED = {
    "title", "default", "maxLength", "minLength", "maxItems", "minItems", "pattern", "minimum", "maximum",
    "exclusiveMinimum", "exclusiveMaximum", "additionalProperties", "format",
}  # fmt: skip
STOP_WORDS = set("a an the to in for and my is it can please with of on want you me i".split())


def compact_schema(value):
    """A tool's argument schema without retry keys, limits and other noise."""
    if isinstance(value, list):
        return [compact_schema(item) for item in value]
    if not isinstance(value, dict):
        return value
    result = {}
    for key, item in value.items():
        if key == "properties":
            result[key] = {name: compact_schema(v) for name, v in item.items() if name != "request_id"}
        elif key == "anyOf":
            options = [compact_schema(v) for v in item if v != {"type": "null"}]
            if len(options) == 1:
                result.update(options[0])
            else:
                result[key] = options
        elif key not in DROPPED:
            result[key] = compact_schema(item)
    return result


def native(item):
    return {
        "type": "function",
        "function": {
            "name": item["name"],
            "description": item["description"],
            "parameters": compact_schema(item["arguments"]),
        },
    }


def words(text):
    """Word beginnings, so "delete" finds "deletion" and "images" finds "image"."""
    found = set(re.findall(r"[\w]+", text.lower().replace("_", " "))) - STOP_WORDS
    return {word[:5] for word in found}


def catalog_of(tools):
    return [
        {
            "name": tool.name,
            "description": tool.description,
            "arguments": tool.schema.model_json_schema(),
            "mutates": tool.mutates,
        }
        for tool in tools
    ]


class Toolset:
    """The caller's already authorized catalogue, split into shown and discoverable tools."""

    def __init__(self, catalog, shown=None):
        self.allowed = {item["name"]: item for item in catalog}
        if shown is None:
            shown = list(self.allowed)[:NATIVE_LIMIT]
        self.shown = [name for name in shown if name in self.allowed]
        self.extra = len(self.shown) < len(self.allowed)

    def definitions(self):
        extra = [native(MORE), native(USE)] if self.extra else []
        return [native(self.allowed[name]) for name in self.shown] + extra

    def resolve(self, name, arguments):
        """The real tool behind a call. use_tool only forwards; it grants nothing."""
        if name == USE["name"]:
            name, arguments = arguments.get("name"), arguments.get("arguments") or {}
            if isinstance(arguments, str):
                try:
                    arguments = json.loads(arguments)
                except ValueError:
                    raise UserError("arguments must be a JSON object.") from None
        if name == MORE["name"] and self.extra:
            return name, arguments
        if name not in self.allowed:
            close = [known for known in self.rank(str(name))[:3]] or self.shown[:5]
            raise UserError(f"There is no tool called {name}. Available: {', '.join(close)}.")
        return name, arguments

    def rank(self, query):
        wanted = words(query)
        scored = []
        for name, item in self.allowed.items():
            score = 3 * len(wanted & words(name)) + len(wanted & words(item["description"]))
            if score:
                scored.append((-score, name))
        return [name for _, name in sorted(scored)]

    def find(self, arguments):
        need = str(arguments.get("need") or arguments.get("query") or "")
        found = [name for name in self.rank(need) if name not in self.shown][:4]
        if not found:
            return {"tools": [], "names": [name for name in self.allowed if name not in self.shown]}
        return {
            "tools": [
                {
                    "name": name,
                    "description": self.allowed[name]["description"],
                    "arguments": compact_schema(self.allowed[name]["arguments"]).get("properties", {}),
                }
                for name in found
            ],
            "next": "Call use_tool with one of these names and its arguments.",
        }
