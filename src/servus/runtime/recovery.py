"""Versioned retry inputs, validated again against the current workspace."""

from servus.core.config import UserError
from servus.modules.chat.schemas import HubModel, LocalModel
from servus.modules.images.schemas import GenerateRequest
from servus.modules.models.schemas import HubImport, LocalImport
from servus.modules.training.schemas import TrainingCreate


def import_payload(request, **extra):
    return {
        "request": request.model_dump(exclude={"token"}),
        "requires_token": bool(getattr(request, "token", None)),
        **extra,
    }


def register_retries(jobs, library, text_models, generation, chats, training, automations, extensions):
    for kind, service, schema, method in (
        ("download", library, HubImport, "import_hub"),
        ("import", library, LocalImport, "import_local"),
        ("text-download", text_models, HubModel, "import_hub"),
        ("text-import", text_models, LocalModel, "import_local"),
    ):

        def retry(payload, token, kind=kind, service=service, schema=schema, method=method):
            values = dict(payload["request"])
            if payload.get("requires_token") and not token:
                raise UserError(
                    "This import needs its Hugging Face token again. Tokens are never saved with jobs."
                )
            if "token" in schema.model_fields:
                values["token"] = token
            request = schema.model_validate(values)

            def work(context):
                result = getattr(service, method)(request, context)
                if payload.get("starter"):
                    extensions.starter_skill(result["id"])
                return result

            return jobs.submit(kind, "Retrying model import", work, payload=payload)

        jobs.retry_handlers[kind] = retry

    def generate(payload, token):
        request = GenerateRequest.model_validate(payload["request"])
        return generation.start(payload["project_id"], request, retry_payload=payload)

    def train(payload, token):
        request = TrainingCreate.model_validate(payload["request"])
        if jobs.store.get("dataset", request.dataset_id) != payload["dataset"]:
            raise UserError("The training dataset changed. Start a new run to use the updated dataset.")
        run = training.start(request)
        return jobs.store.get("job", run["job_id"])

    def automate(payload, token):
        run = (
            automations.resume(payload["run_id"])
            if payload.get("run_id")
            else automations.start(
                payload["workflow_id"], snapshot=payload["workflow"], source_ids=payload["source_model_ids"]
            )
        )
        return jobs.store.get("job", run["job_id"])

    def chat(payload, token):
        result = chats.retry_saved(payload)
        return jobs.store.get("job", result["messages"][-1]["job_id"])

    jobs.retry_handlers.update(generate=generate, train=train, automation=automate, text=chat, assistant=chat)
