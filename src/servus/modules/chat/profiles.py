"""Named configurations with model-scoped permissions and durable persistence."""

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.core.model_execution import model_reference
from servus.core.ports import FileDeletion
from servus.modules.chat.profile_schemas import Apply, Delete, Profile
from servus.modules.chat.schemas import ChatCreate, ChatUpdate


class Profiles:
    def __init__(self, store, chats, extensions):
        self.store = store
        self.chats = chats
        self.extensions = extensions

    def list(self):
        return sorted(self.store.list("profile"), key=lambda r: r["name"].casefold())

    def options(self, model_id: str):
        self.chats.resolve_model(model_id)
        return {
            "skills": [
                {"id": r["id"], "name": r["name"]}
                for r in self.store.list("skill")
                if r["enabled"] and model_id in r["model_ids"]
            ],
            "tools": [
                {"id": t["connection_id"] + ":" + t["name"], "name": t["server"] + " / " + t["name"]}
                for t in self.extensions.available(model_id)
            ],
        }

    def validate(self, request):
        available = self.options(request.model_id)
        if set(request.skill_ids) - {s["id"] for s in available["skills"]}:
            raise UserError("A selected skill is no longer enabled for this model. Update the profile.")
        if set(request.mcp_tools) - {t["id"] for t in available["tools"]}:
            raise UserError("A selected MCP tool is no longer allowed for this model. Update the profile.")
        if request.context_mode == "manual" and request.max_tokens > request.context_window - 256:
            raise UserError("Leave at least 256 context tokens for the conversation.")
        self.chats.validate_model_settings(self.chats.resolve_model(request.model_id), request.model_dump())

    def save(self, request, profile_id):
        self.validate(request)
        record = {
            "id": profile_id,
            **request.model_dump(),
            "model_ref": model_reference(request.model_id),
            "updated_at": now(),
            "schema_version": 1,
        }
        return self.store.persist(
            "profile", record, self.store.settings.data_dir / "profiles" / f"{profile_id}.json"
        )

    def create(self, request: Profile):
        return self.save(request, uid())

    def update(self, profile_id: str, request: Profile):
        self.store.get("profile", profile_id)
        return self.save(request, profile_id)

    def apply(self, profile_id: str, request: Apply):
        profile = self.store.get("profile", profile_id)
        fields = Profile.model_validate({k: profile[k] for k in Profile.model_fields if k in profile})
        self.validate(fields)
        with self.chats.jobs.lock:
            chat_id = request.chat_id or self.chats.create(ChatCreate(model_id=profile["model_id"]))["id"]
            return self.chats.update(chat_id, ChatUpdate(**fields.model_dump(exclude={"name"})))

    def delete(self, profile_id: str, request: Delete):
        self.store.flush_files()
        record = self.store.get("profile", profile_id)
        if request.confirmation != record["name"]:
            raise UserError("Type the exact profile name to delete it.")
        path = self.store.settings.data_dir / "profiles" / f"{record['id']}.json"
        self.store.persist_many(
            [], remove=[("profile", record["id"])], delete_files=[FileDeletion(path, "profile")]
        )
        return {"deleted": True}
