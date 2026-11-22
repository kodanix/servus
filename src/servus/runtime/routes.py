from fastapi import APIRouter

from servus.core.contracts import JobResponse


def jobs_router(store, jobs):
    router = APIRouter(prefix="/api")

    @router.get("/jobs", response_model=list[JobResponse], response_model_exclude_unset=True)
    def list_jobs():
        return jobs.list()

    @router.post("/jobs/{job_id}/cancel", response_model=JobResponse, response_model_exclude_unset=True)
    def cancel(job_id: str):
        return jobs.cancel(job_id)

    @router.post("/jobs/{job_id}/dismiss", response_model=JobResponse, response_model_exclude_unset=True)
    def dismiss(job_id: str):
        return jobs.dismiss(job_id)

    return router
