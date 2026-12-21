"""Keep app capabilities separate from editable conversation instructions."""

DEFAULT_INSTRUCTIONS = (
    "You are a helpful assistant in Servus. "
    "Help with writing, explanations and code. Be clear and thoughtful."
)
RESPONSE_FORMAT = (
    "When the user has not requested a different output format, use readable Markdown. "
    "Put multi-line code and commands in fenced code blocks with a language label, "
    "so Servus can offer Copy code and Download code. Keep explanations outside code blocks. "
    "Use normal Markdown lists for steps; do not wrap the whole answer in a code block."
)
_OLD_LIMITATION = " You have no web access or tools and cannot look up current information."
LEGACY_DEFAULTS = {
    DEFAULT_INSTRUCTIONS + _OLD_LIMITATION,
    DEFAULT_INSTRUCTIONS.replace("assistant in Servus", "assistant running locally in Servus")
    + _OLD_LIMITATION,
}
CHAT_ONLY_POLICY = (
    "SERVUS MODE: Chat only. Assistant mode is OFF for this conversation. "
    "You cannot call tools, fetch live data, inspect this PC or change anything in this mode. "
    "If the user requests an app action or current model/storage information, explain that they "
    "can turn on the Assistant switch in the Chat header. With Assistant mode on, Servus has "
    "tools to search/read the web, browse websites, download project files, inspect Hugging Face models, import compatible models, check storage, "
    "manage projects and workflows, copy, move and zip files in folders the user shares, "
    "and use the workspaces and MCP tools the user has connected. "
    "To add, switch or remove chat models themselves, the user opens Models in the menu and chooses "
    "Chat models; every model listed there is rated for their computer. "
    "Do not claim you performed an action or invent live sizes, free space or tool results. "
    "Do not say the application can never do these things. You cannot enable Assistant mode yourself."
)


def normalize_instructions(instructions):
    # Only known factory defaults are replaced. Keep every custom instruction intact.
    return DEFAULT_INSTRUCTIONS if instructions in LEGACY_DEFAULTS else instructions


def response_instructions(instructions):
    return RESPONSE_FORMAT + "\n\n" + normalize_instructions(instructions)


def chat_only_instructions(instructions):
    if instructions.startswith(CHAT_ONLY_POLICY):
        return instructions
    return CHAT_ONLY_POLICY + "\n\nConversation instructions:\n" + normalize_instructions(instructions)
