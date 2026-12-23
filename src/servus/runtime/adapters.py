"""Application-facing inference adapters backed by the supervised worker."""

from pathlib import Path


class LocalProcessTextBackend:
    def __init__(self, runtime):
        self.runtime = runtime

    def reply(self, model, snapshot, settings, context, on_update):
        return self.runtime.call("reply", (model, snapshot, settings), context, on_update)

    def preload(self, model, settings, context):
        return self.runtime.call("load", (model, settings), context)

    def converse(self, model, messages, tools, context, on_update):
        return self.runtime.call("converse", (model, messages, tools), context, on_update)

    def unload(self):
        self.runtime.unload()


class RemoteImageEngine:
    def __init__(self, runtime):
        self.runtime = runtime

    def generate(self, project_id, request, context):
        return self.runtime.call("generate", (project_id, request.model_dump()), context)

    def unload(self):
        self.runtime.unload()


class RemoteTrainer:
    def __init__(self, runtime):
        self.runtime = runtime

    def fit(self, model, dataset, config, folder, context, on_update):
        return Path(
            self.runtime.call("fit", (model, dataset, config, str(folder)), context, on_training=on_update)
        )
