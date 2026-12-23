"""Route local model records to their format-specific runtime, keeping one loaded."""

from servus.runtime.engines.gguf import GgufEngine
from servus.runtime.engines.text import TextEngine


class LocalTextEngine:
    def __init__(self, store):
        self.transformers, self.gguf = TextEngine(store), GgufEngine(store)

    @property
    def loaded_id(self):
        return self.gguf.loaded_id or self.transformers.loaded_id

    def select(self, record):
        chosen, other = (
            (self.gguf, self.transformers)
            if record.get("backend") == "llama.cpp"
            else (self.transformers, self.gguf)
        )
        other.unload()
        return chosen

    def reply(self, record, *args):
        return self.select(record).reply(record, *args)

    def preload(self, record, options, context):
        engine = self.select(record)
        if engine is self.gguf:
            engine.warm(record, options, context)
        else:
            engine.plan(record, options, context)
            engine.load(record, context)
        return {"model_id": record["id"]}

    def converse(self, record, *args):
        return self.select(record).converse(record, *args)

    def unload(self):
        self.transformers.unload()
        self.gguf.unload()
