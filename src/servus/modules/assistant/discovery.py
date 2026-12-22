"""Bounded schema discovery over the caller's already-authorized tool catalogue."""

import json
import re

from servus.core.config import UserError

DISCOVER = {
    "name": "discover_tools",
    "description": "Find application tools by task or exact names and load their argument schemas. Use English keywords or exact names from the directory. Discovery grants no additional permissions.",
    "arguments": {
        "type": "object",
        "properties": {
            "query": {"type": "string", "maxLength": 400},
            "names": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
        },
        "additionalProperties": False,
    },
    "mutates": False,
}


def words(text):
    return set(re.findall(r"[\w]+", text.lower().replace("_", " ")))


# Always ready, whatever language the request is in: keyword ranking only understands English,
# and these are what people ask for first (see my things, make images, look something up, get a model).
CORE = ("list_projects", "list_models", "setup_image_project", "web_search", "import_model")


class ToolDiscovery:
    def __init__(self, catalog, request="", limit=8):
        self.allowed = {item["name"]: item for item in catalog}
        self.limit = limit
        core = [name for name in CORE if name in self.allowed]
        self.selected = list(dict.fromkeys(self.rank(request)[:2] + core))[:limit]

    def used(self, name):
        """A tool the model called by name keeps its schema loaded, so a wrong argument can be corrected."""
        if name in self.allowed and name not in self.selected:
            self.selected = [name, *self.selected][: self.limit]

    def rank(self, query):
        tokens = words(query) - {
            "a",
            "an",
            "the",
            "to",
            "in",
            "for",
            "and",
            "my",
            "is",
            "it",
            "can",
            "please",
        }
        scored = []
        for name, item in self.allowed.items():
            score = 3 * len(tokens & words(name)) + len(tokens & words(item["description"]))
            if score:
                scored.append((score, name))
        return [name for _, name in sorted(scored, key=lambda pair: (-pair[0], pair[1]))]

    def discover(self, arguments):
        if set(arguments) - {"query", "names"}:
            raise UserError("Use query or names to discover tools.")
        query, names = arguments.get("query", ""), arguments.get("names", [])
        if not isinstance(query, str) or len(query) > 400 or not isinstance(names, list) or len(names) > 5:
            raise UserError("Discover up to five tool names or use a short keyword query.")
        if any(not isinstance(name, str) or name not in self.allowed for name in names):
            raise UserError("A requested tool is not available to this agent.")
        matches = list(dict.fromkeys(names + self.rank(query)))[: self.limit]
        if not matches:
            return {
                "tools": [],
                "hint": "Use exact names from the tool directory or different English keywords.",
            }
        # Keep recently requested definitions, not an ever-growing prompt.
        self.selected = list(dict.fromkeys(matches + self.selected))[: self.limit]
        return {"tools": [self.allowed[name] for name in matches]}

    def catalog(self):
        return [DISCOVER, *(self.allowed[name] for name in self.selected)]

    def instructions(self):
        directory = ", ".join(self.allowed)
        return (
            "\nTOOL DIRECTORY (names only): "
            + directory
            + "\nOnly the schemas below are loaded. Call discover_tools to load other schemas before using them. "
            "For conversation or greetings, answer directly without tools.\n"
            + json.dumps(self.catalog(), separators=(",", ":"), ensure_ascii=False)
        )
