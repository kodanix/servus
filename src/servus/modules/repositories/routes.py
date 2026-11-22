from pathlib import PurePosixPath
from urllib.parse import quote

from fastapi import APIRouter, Query
from fastapi.responses import Response

from servus.modules.repositories.schemas import ProposePatch, RepositoryImport, RepositorySource


def repository_router(repositories):
    router = APIRouter(prefix="/api/repositories")

    @router.get("")
    def list_repositories(project_id: str):
        repositories.store.get("project", project_id)
        return [row for row in repositories.store.list("repository") if row["project_id"] == project_id]

    @router.post("", status_code=201)
    def import_repository(request: RepositoryImport):
        return repositories.import_folder(request)

    @router.get("/{identity}")
    def read(identity: str):
        return repositories.read(identity)

    @router.get("/{identity}/search")
    def search(identity: str, q: str = Query(max_length=500)):
        return repositories.search(identity, q)

    @router.get("/{identity}/source")
    def source(identity: str, path: str = Query(max_length=240), snapshot: str | None = None):
        name, content = repositories.source(identity, path, snapshot)
        return Response(
            content,
            media_type="text/plain",
            headers={
                "Content-Disposition": "attachment; filename*=UTF-8''"
                + quote(PurePosixPath(name).name, safe="")
            },
        )

    @router.get("/{identity}/git")
    def git(identity: str, mode: str = Query(default="status", pattern="^(status|diff)$")):
        return repositories.git(identity, mode)

    @router.patch("/{identity}/source")
    def configure_source(identity: str, request: RepositorySource):
        return repositories.configure_source(identity, request)

    @router.post("/{identity}/patches", status_code=201)
    def propose(identity: str, request: ProposePatch):
        return repositories.propose(identity, request)

    @router.get("/{identity}/patches")
    def patches(identity: str):
        repositories.get(identity)
        return [
            row for row in repositories.store.list("repository_patch") if row["repository_id"] == identity
        ]

    @router.post("/patches/{identity}/apply")
    def apply(identity: str):
        return repositories.apply(identity)

    @router.post("/patches/{identity}/undo")
    def undo(identity: str):
        return repositories.apply(identity, undo=True)

    @router.get("/patches/{identity}/export")
    def export(identity: str):
        patch = repositories.store.get("repository_patch", identity)
        return Response(
            patch["diff"],
            media_type="text/x-diff",
            headers={"Content-Disposition": 'attachment; filename="servus-edit.patch"'},
        )

    return router
