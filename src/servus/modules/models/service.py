"""Schedule imports consistently for HTTP, assistant tools and the model catalogue."""

from servus.core.config import UserError
from servus.modules.chat.schemas import HubModel
from servus.modules.models.schemas import HubImport
from servus.runtime.recovery import import_payload


class ModelImports:
    def __init__(self, jobs, library, text_models):
        self.jobs, self.library, self.text_models = jobs, library, text_models

    def start(self, request, *, kind="image", local=False, title=None):
        if kind not in {"image", "text"}:
            raise UserError("Choose image or text.")
        importer = self.text_models if kind == "text" else self.library
        operation = importer.import_local if local else importer.import_hub
        job_kind = ("text-" if kind == "text" else "") + ("import" if local else "download")
        title = title or ("Adding " if local else "Importing ") + (
            "text model" if kind == "text" else "model"
        )
        # Token is only captured in the worker closure. Durable inputs are redacted.
        return self.jobs.submit(
            job_kind, title, lambda context: operation(request, context), payload=import_payload(request)
        )

    def install_catalogue(self, record, token=None):
        if record.get("selection_required"):
            raise UserError("Choose a GGUF quantization in the model import dialog before downloading.")
        if not record.get("revision") or record.get("runner") not in {"text", "image"}:
            raise UserError(
                "This catalog entry has no compatible Servus importer. Open its source page for other runtimes."
            )
        source = f"https://huggingface.co/{record['repo']}/tree/{record['revision']}"
        schema = HubModel if record["runner"] == "text" else HubImport
        return self.start(
            schema(source=source, token=token), kind=record["runner"], title="Downloading " + record["name"]
        )
