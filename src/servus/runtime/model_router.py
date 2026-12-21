"""Choose a local inference process or an explicit API connection."""

from servus.core.config import UserError
from servus.core.model_execution import model_reference


class ModelRouter:
    def __init__(self, store, local_engine, providers):
        self.store, self.local, self.providers = store, local_engine, providers

    def resolve(self, model_id=None, model_ref=None):
        reference = model_reference(model_id, model_ref)
        if reference["kind"] == "provider":
            return self.providers.model(reference)
        try:
            return self.store.get("text_model", reference["model_id"])
        except UserError as exc:
            raise UserError(
                "This chat model is no longer installed. Choose another model in Models."
            ) from exc

    @staticmethod
    def lane(model):
        return "provider" if model.get("execution") == "provider" else "compute"

    def reply(self, model, snapshot, settings, context, on_update):
        if self.lane(model) == "provider":
            return self.providers.reply(model, snapshot, settings, context, on_update)
        return self.local.reply(model, snapshot, settings, context, on_update)

    def preload(self, model, settings, context):
        if self.lane(model) == "provider":
            # Selecting a remote chat never makes a provider call or incurs cost.
            self.local.unload()
            return {"provider": True}
        return self.local.preload(model, settings, context)

    def decide(self, model, messages, context):
        return self.decide_tools(model, messages, context, [])

    def decide_tools(self, model, messages, context, tools):
        if self.lane(model) == "provider":
            return self.providers.decide(model, messages, context, tools)
        return self.local.decide(model, messages, context)

    def unload(self):
        self.local.unload()
