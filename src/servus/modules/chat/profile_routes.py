"""HTTP adapter for saved model profiles."""

from fastapi import APIRouter

from servus.modules.chat.profile_schemas import Apply, Delete, Profile


def profiles_router(profiles):
    router = APIRouter(prefix="/api/text/profiles")

    @router.get("")
    def list_profiles():
        return profiles.list()

    @router.get("/options/{model_id}")
    def options(model_id: str):
        return profiles.options(model_id)

    @router.post("", status_code=201)
    def create(request: Profile):
        return profiles.create(request)

    @router.put("/{profile_id}")
    def update(profile_id: str, request: Profile):
        return profiles.update(profile_id, request)

    @router.post("/{profile_id}/apply")
    def apply(profile_id: str, request: Apply):
        return profiles.apply(profile_id, request)

    @router.post("/{profile_id}/delete")
    def delete(profile_id: str, request: Delete):
        return profiles.delete(profile_id, request)

    return router
