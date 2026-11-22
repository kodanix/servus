from fastapi import APIRouter, Query


def everyday_router(store, chats, mcp_inputs):
    router = APIRouter(prefix="/api")

    @router.get("/connections/mcp-tools")
    def mcp_tools(model_id: str = Query(max_length=500)):
        return mcp_inputs.available(model_id)

    @router.get("/search")
    def search(q: str = Query(default="", max_length=200)):
        needle = q.strip().casefold()
        if len(needle) < 2:
            return []
        rows = []
        for kind, page in (
            ("project", "projects"),
            ("task", "tasks"),
            ("document", "documents"),
            ("text_model", "models"),
            ("model", "models"),
        ):
            for item in store.list(kind):
                if item.get("archived") or item.get("removed"):
                    continue
                if needle in item.get("name", "").casefold():
                    rows.append(
                        {
                            "id": item["id"],
                            "name": item["name"],
                            "kind": kind,
                            "page": page,
                            "project_id": item.get("project_id"),
                        }
                    )
                    if len(rows) >= 25:
                        break
        rows.extend(
            {"id": item["id"], "name": item["title"], "kind": "chat", "page": "text"}
            for item in chats.summaries.page(q, limit=10)["items"]
        )
        return rows[:35]

    return router
