import hashlib
import secrets

from servus.core.config import UserError
from servus.core.identity import now
from servus.core.starter_models import starter

DEFAULT_REPO = "Qwen/Qwen3-4B"
DEFAULT_REVISION = "1cfa9a7208912126459214e8b04321603b3df60c"
DEFAULT_SOURCE = f"https://huggingface.co/{DEFAULT_REPO}/tree/{DEFAULT_REVISION}"


class AssistantSettings:
    def __init__(self, store, hardware=None):
        self.store = store
        self.hardware = hardware
        try:
            store.get("settings", "assistant")
        except UserError:
            store.put("settings", {"id": "assistant", "mcp_enabled": False, "token_hash": None})

    def status(self):
        settings = self.store.get("settings", "assistant")
        starter = self.starter()
        model = next((m for m in self.store.list("text_model") if m.get("repo") == starter["repo"]), None)
        return {
            "mcp_enabled": settings["mcp_enabled"],
            "has_token": bool(settings["token_hash"]),
            "default_repo": starter["repo"],
            "default_model_id": model["id"] if model else None,
            "default_revision": starter["revision"],
            "default_model_size_gb": starter["size_gb"],
            "recommended_context": starter["context"],
            "mcp_path": "/mcp/",
        }

    def starter(self):
        if self.hardware:
            # Source and desktop installs share the compact GGUF starter: smaller download,
            # no PyTorch needed and fast enough on computers without a graphics card.
            return starter(self.hardware.profile())
        return {
            "repo": DEFAULT_REPO,
            "revision": DEFAULT_REVISION,
            "source": DEFAULT_SOURCE,
            "size_gb": 8.1,
            "context": 4096,
        }

    def update(self, enabled):
        with self.store.lock:
            state = self.store.get("settings", "assistant")
            if enabled and not state["token_hash"]:
                raise UserError("Create an MCP access token before enabling the server.")
            state["mcp_enabled"] = enabled
            self.store.put("settings", state)
            return self.status()

    def rotate(self):
        token = secrets.token_urlsafe(32)
        with self.store.lock:
            state = self.store.get("settings", "assistant")
            state.update(token_hash=hashlib.sha256(token.encode()).hexdigest(), rotated_at=now())
            self.store.put("settings", state)
        return {"token": token}

    def authorized(self, token):
        state = self.store.get("settings", "assistant")
        return (
            state["mcp_enabled"]
            and bool(state["token_hash"])
            and secrets.compare_digest(state["token_hash"], hashlib.sha256(token.encode()).hexdigest())
        )
