import json

from fastapi import APIRouter, Query, Response
from pydantic import Field

from servus.core.config import UserError
from servus.core.contracts import (
    ChatFocusResponse,
    ChatPageResponse,
    ChatResponse,
    ChatSummaryResponse,
    ChatUpdatesResponse,
    JobResponse,
    TextModelResponse,
)
from servus.core.model_execution import ContextOptions, allocation_options
from servus.core.starter_models import gallery
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.modules.chat.memory import plan_context
from servus.modules.chat.schemas import (
    ChatCreate,
    ChatUpdate,
    CopyChat,
    DeleteChat,
    GgufSettings,
    HubModel,
    LocalModel,
    Revise,
    Send,
)


class ContextPreview(ContextOptions):
    model_id: str
    context_window: int = Field(default=4096, ge=1024, le=2000000)


def text_router(chats, models, imports):
    router = APIRouter(prefix="/api/text")

    @router.post("/context/preview")
    def context_preview(request: ContextPreview):
        policy = ResourceSettings(models.store).policy()
        current = chats.memory_status() if chats.memory_status else {}
        plan = current.get("context_plan")
        if (
            current.get("loaded_id") == request.model_id
            and plan
            and plan.get("allocation") == allocation_options(request.model_dump())
            and plan.get("resource_level", "moderate") == policy.level
        ):
            return {**plan, "status": "loaded"}
        model = chats.resolve_model(request.model_id)
        if (
            current.get("loaded_id")
            and request.context_mode == "auto"
            and model.get("execution") != "provider"
        ):
            raise UserError(
                "A model is loaded. Unload it in Model memory below to preview new allocation settings. Saved changes are recalculated automatically on the next reply."
            )
        return plan_context(model, request.model_dump(), models.store.settings.data_dir, policy=policy)

    @router.get("/models", response_model=list[TextModelResponse], response_model_exclude_unset=True)
    def list_models():
        return models.store.list("text_model")

    @router.get("/models/recommended")
    def recommended_models():
        return gallery(chats.extensions.hardware.profile(), models.store.list("text_model"))

    @router.get("/models/{model_id}/removal")
    def removal_preview(model_id: str):
        return chats.model_removal.preview(model_id)

    @router.delete("/models/{model_id}")
    def remove_model(model_id: str):
        return chats.model_removal.remove(model_id)

    @router.post("/models/inspect")
    def inspect(request: HubModel):
        return models.inspect(request.source, request.token, filename=request.filename)

    @router.patch(
        "/models/{model_id}/runtime", response_model=TextModelResponse, response_model_exclude_unset=True
    )
    def configure(model_id: str, request: GgufSettings):
        with chats.jobs.lock:
            return models.configure(model_id, request)

    @router.post(
        "/models/hub", response_model=JobResponse, response_model_exclude_unset=True, status_code=202
    )
    def import_hub(request: HubModel):
        return imports.start(request, kind="text")

    @router.post(
        "/models/local", response_model=JobResponse, response_model_exclude_unset=True, status_code=202
    )
    def import_local(request: LocalModel):
        return imports.start(request, kind="text", local=True)

    @router.get("/chats", response_model=list[ChatSummaryResponse], response_model_exclude_unset=True)
    def list_chats():
        return chats.list()

    @router.get("/chats/page", response_model=ChatPageResponse, response_model_exclude_unset=True)
    def chat_page(
        q: str = Query(default="", max_length=200),
        archived: bool = False,
        cursor: str | None = Query(default=None, max_length=512),
        limit: int = Query(default=40, ge=1, le=100),
    ):
        chats.reconcile_active()
        return chats.summaries.page(q, archived, cursor, limit)

    @router.post("/chats", response_model=ChatResponse, response_model_exclude_unset=True, status_code=201)
    def create(request: ChatCreate):
        return chats.create(request)

    @router.get("/chats/{chat_id}", response_model=ChatResponse, response_model_exclude_unset=True)
    def get(chat_id: str):
        return chats.get(chat_id)

    @router.get(
        "/chats/{chat_id}/summary", response_model=ChatSummaryResponse, response_model_exclude_unset=True
    )
    def summary(chat_id: str):
        return chats.summaries.get(chat_id)

    @router.get(
        "/chats/{chat_id}/updates", response_model=ChatUpdatesResponse, response_model_exclude_unset=True
    )
    def updates(chat_id: str, revision: str | None = Query(default=None, max_length=64)):
        chats.reconcile_active()
        return chats.updates.snapshot(chat_id, revision)

    @router.get("/chats/{chat_id}/deletion")
    def deletion_preview(chat_id: str):
        return chats.deletion.preview(chat_id)

    @router.post("/chats/{chat_id}/activate", response_model=ChatFocusResponse, status_code=202)
    def activate(chat_id: str):
        return chats.residency.activate(chat_id)

    @router.delete("/chats/{chat_id}")
    def delete(chat_id: str, request: DeleteChat):
        return chats.deletion.delete(chat_id, request.confirmation, request.files)

    @router.patch("/chats/{chat_id}", response_model=ChatResponse, response_model_exclude_unset=True)
    def update(chat_id: str, request: ChatUpdate):
        return chats.update(chat_id, request)

    @router.post(
        "/chats/{chat_id}/messages",
        response_model=ChatResponse,
        response_model_exclude_unset=True,
        status_code=202,
    )
    def send(chat_id: str, request: Send):
        with chats.jobs.lock:
            result = chats.send(
                chat_id,
                request.content,
                attachment_ids=request.attachment_ids,
                document_ids=request.document_ids,
                file_ids=request.file_ids,
                project_id=request.project_id,
            )
            return result

    @router.post("/chats/{chat_id}/stop", response_model=JobResponse, response_model_exclude_unset=True)
    def stop(chat_id: str):
        return chats.cancel(chat_id)

    @router.post(
        "/chats/{chat_id}/copy",
        response_model=ChatResponse,
        response_model_exclude_unset=True,
        status_code=201,
    )
    def duplicate(chat_id: str, request: CopyChat):
        return chats.duplicate(chat_id, request.message_id, request.title)

    @router.post(
        "/chats/{chat_id}/revise",
        response_model=ChatResponse,
        response_model_exclude_unset=True,
        status_code=202,
    )
    def revise(chat_id: str, request: Revise):
        return chats.revise(chat_id, request.message_id, request.content)

    @router.get("/chats/{chat_id}/export")
    def export(chat_id: str):
        chat = chats.get(chat_id)
        return Response(
            json.dumps(chat, ensure_ascii=False, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="servus-chat-{chat_id}.json"'},
        )

    return router
