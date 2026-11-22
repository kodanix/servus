from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from servus.core.config import UserError


class Scan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    include_app: bool = False


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    warnings_enabled: bool


def insights_router(insights, hardware, benchmarks=None):
    router = APIRouter(prefix="/api/insights")

    @router.get("/storage")
    def storage():
        return insights.status()

    @router.post("/scan", status_code=202)
    def scan(request: Scan):
        return insights.start(request.include_app)

    @router.get("/usage")
    def usage():
        return insights.usage()

    @router.get("/history")
    def history():
        return insights.store.list("storage_snapshot")[:120]

    @router.get("/hardware")
    def profile():
        return hardware.profile()

    @router.get("/live")
    def live():
        return hardware.sample()

    @router.post("/benchmark", status_code=202)
    def benchmark():
        return benchmarks.start()

    @router.get("/benchmarks")
    def benchmark_history():
        return sorted(insights.store.list("hardware_benchmark"), key=lambda r: r["created_at"], reverse=True)[
            :50
        ]

    @router.put("/preferences")
    def preferences(request: Preferences):
        return hardware.configure(request.warnings_enabled)

    @router.get("/warnings/{model_id}")
    def warnings(model_id: str, kind: str = "text"):
        if kind not in {"text", "image"}:
            raise UserError("Choose image or text.")
        model = insights.store.get("text_model" if kind == "text" else "model", model_id)
        return {"warnings": hardware.warnings(model, kind)}

    @router.post("/items/{item_id}/open")
    def open_item(item_id: str):
        return insights.open_item(item_id)

    return router
