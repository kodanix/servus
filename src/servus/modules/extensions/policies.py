"""The same explicit-confirmation boundary applies to chat and unattended inputs."""

import re


def requires_confirmation(tool, connection):
    name = re.sub(r"([a-z])([A-Z])", r"\1_\2", tool["name"])
    hints = tool.get("annotations") or {}
    return bool(
        re.search(
            r"(^|[_\-.])(delete|remove|destroy|purge|drop|erase|unlink|truncate|rm)([_\-.]|$)", name, re.I
        )
        or isinstance(hints, dict)
        and hints.get("destructiveHint") is True
        or tool["name"] in connection.get("confirmation_tools", [])
    )
