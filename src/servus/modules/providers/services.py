"""Known AI services: a person picks one and pastes a key, Servus fills in the rest."""

import re
from datetime import datetime

from servus.modules.providers.schemas import ProviderModel

# Local programs need no key; the client still sends one, so they get a harmless placeholder.
SERVICES = (
    {
        "id": "openai",
        "name": "OpenAI",
        "kind": "openai",
        "endpoint": "https://api.openai.com/v1",
        "key_page": "https://platform.openai.com/api-keys",
    },
    {
        "id": "anthropic",
        "name": "Anthropic",
        "kind": "compatible",
        "endpoint": "https://api.anthropic.com/v1",
        "key_page": "https://platform.claude.com/keys/api-keys",
    },
    {
        "id": "gemini",
        "name": "Google Gemini",
        "kind": "compatible",
        "endpoint": "https://generativelanguage.googleapis.com/v1beta/openai",
        "key_page": "https://aistudio.google.com/apikey",
    },
    {
        "id": "openrouter",
        "name": "OpenRouter",
        "kind": "compatible",
        "endpoint": "https://openrouter.ai/api/v1",
        "key_page": "https://openrouter.ai/settings/keys",
    },
    {
        "id": "groq",
        "name": "Groq",
        "kind": "compatible",
        "endpoint": "https://api.groq.com/openai/v1",
        "key_page": "https://console.groq.com/keys",
    },
    {
        "id": "mistral",
        "name": "Mistral",
        "kind": "compatible",
        "endpoint": "https://api.mistral.ai/v1",
        "key_page": "https://console.mistral.ai/api-keys",
    },
    {
        "id": "deepseek",
        "name": "DeepSeek",
        "kind": "compatible",
        "endpoint": "https://api.deepseek.com",
        "key_page": "https://platform.deepseek.com/api_keys",
    },
    {
        "id": "ollama",
        "name": "Ollama",
        "kind": "compatible",
        "endpoint": "http://127.0.0.1:11434/v1",
        "key_page": None,
    },
    {
        "id": "lm-studio",
        "name": "LM Studio",
        "kind": "compatible",
        "endpoint": "http://127.0.0.1:1234/v1",
        "key_page": None,
    },
)
PLACEHOLDER_KEY = "local"
# A short list is easier to choose from. Every other model can be added by hand.
SUGGESTED = 12
CONTEXT, OUTPUT = 128000, 8192
NOT_FOR_CHAT = re.compile(
    r"embed|whisper|tts|audio|speech|voice|image|dall-e|moderation|realtime|transcri|rerank|guard|ocr|"
    r"sora|veo|imagen|lyria|aqa|robotics|computer-use|babbage|davinci|instruct-0914|bge-|minilm",
    re.IGNORECASE,
)
SNAPSHOT = re.compile(r"-(\d{4}-\d{2}-\d{2}|\d{8}|\d{4})$")


def service(identity):
    return next((item for item in SERVICES if item["id"] == identity), None)


def number(*values, low, high):
    """The first real number, kept inside what a connection may store."""
    for value in values:
        if isinstance(value, int) and not isinstance(value, bool) and value > 0:
            return max(low, min(high, value))
    return None


def price(value):
    """US dollars per million tokens, or nothing when the service names no fixed price."""
    try:
        amount = float(value) * 1_000_000
    except (TypeError, ValueError):
        return None
    return round(amount, 6) if 0 <= amount <= 100000 else None


def released(row):
    value = row.get("created", row.get("created_at"))
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
        except ValueError:
            return 0
    return value if isinstance(value, (int, float)) else 0


def section(row, name):
    value = row.get(name)
    return value if isinstance(value, dict) else {}


def answers_in_text(row):
    outputs = section(row, "architecture").get("output_modalities")
    if isinstance(outputs, list) and outputs != ["text"]:
        return False
    if section(row, "capabilities").get("completion_chat") is False or row.get("active") is False:
        return False
    return row.get("lifecycle") != "retired" and not NOT_FOR_CHAT.search(row["id"])


def uses_tools(row):
    parameters = row.get("supported_parameters")
    if isinstance(parameters, list):
        return "tools" in parameters
    return section(row, "capabilities").get("function_calling") is not False


def provider_model(row):
    """What a service says about one model, with careful values for what it leaves out."""
    top, pricing = section(row, "top_provider"), section(row, "pricing")
    name = row.get("display_name") or row.get("name") or row["id"].removeprefix("models/")
    return ProviderModel(
        id=row["id"],
        name=str(name)[:100],
        context_window=number(
            row.get("max_input_tokens"),
            row.get("context_length"),
            row.get("context_window"),
            row.get("max_context_length"),
            low=1024,
            high=2000000,
        )
        or CONTEXT,
        max_output_tokens=number(
            top.get("max_completion_tokens"),
            row.get("max_completion_tokens"),
            row.get("max_tokens"),
            low=32,
            high=131072,
        )
        or OUTPUT,
        tools=uses_tools(row),
        input_per_million=price(pricing.get("prompt")),
        output_per_million=price(pricing.get("completion")),
    )


def suggested_models(rows):
    """The newest chat models. Dated copies are left out when the plain name exists."""
    names = {row["id"] for row in rows}
    usable = [
        row
        for row in rows
        if answers_in_text(row)
        and not re.search(r"\s", row["id"])
        and not (SNAPSHOT.search(row["id"]) and SNAPSHOT.sub("", row["id"]) in names)
    ]
    # Sorting is stable: services without dates keep their own order.
    usable.sort(key=lambda row: (uses_tools(row), released(row)), reverse=True)
    return [provider_model(row) for row in usable[:SUGGESTED]]
