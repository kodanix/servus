"""Shared web tools with actor isolation and project-owned downloads."""

from servus.core.config import UserError
from servus.infrastructure.web.browser import Browser
from servus.infrastructure.web.client import WebClient
from servus.infrastructure.web.documents import ImageText
from servus.infrastructure.web.network import GuardedProxy
from servus.modules.chat.attachments import Attachments
from servus.modules.web_access.files import ProjectFiles


class WebAccess:
    def __init__(self, store, jobs, *, proxy=None):
        self.store, self.jobs = store, jobs
        self.proxy = proxy or GuardedProxy()
        self.client = WebClient(self.proxy)
        self.browser = Browser(self.proxy)
        self.attachments = Attachments(store, ImageText(), jobs)
        self.files = ProjectFiles(store, jobs, self.client)
        self.files.recover()

    @staticmethod
    def owner(actor):
        if actor["source"] == "assistant":
            return "chat:" + actor["chat_id"]
        if actor["source"] == "agent":
            return "agent:" + actor["agent_run_id"]
        raise UserError("Browser sessions require an in-app chat or saved agent.")

    def authorize(self, actor):
        if self.jobs.maintenance or self.jobs.closing:
            raise UserError("The workspace is unavailable during maintenance or shutdown.")
        if actor["source"] == "assistant":
            chat = self.store.get("chat", actor["chat_id"])
            if not chat.get("assistant_enabled") or chat.get("archived"):
                raise UserError("Enable Assistant mode in this chat to use web tools.")
            if actor.get("message_id"):
                message = next((m for m in chat["messages"] if m["id"] == actor["message_id"]), {})
                if message.get("status") not in {"queued", "running"}:
                    raise UserError("This assistant turn has already stopped.")
                self.check_cancelled(message.get("job_id"))
        elif actor["source"] == "agent":
            run = self.store.get("agent_run", actor["agent_run_id"])
            if run.get("status") != "running" or not self.store.get("agent", actor["agent_id"]).get(
                "enabled"
            ):
                raise UserError("This agent is no longer running.")
            self.check_cancelled(run.get("job_id"))

    def check_cancelled(self, job_id):
        if job_id:
            with self.jobs.lock:
                event = self.jobs.cancellations.get(job_id)
                if event and event.is_set():
                    raise UserError("This task was stopped before its browser action ran.")

    def browse(self, actor, operation, **values):
        self.authorize(actor)
        return self.browser.call(
            self.owner(actor), operation, authorize=lambda: self.authorize(actor), **values
        )

    def screenshot(self, actor):
        result = self.browse(actor, "screenshot")
        if actor["source"] != "assistant":
            # Saved agents can read screenshot text; their run already records the result.
            return {
                "url": result["url"],
                "title": result["title"],
                "text": self.attachments.reader.read(result["image"]),
                "interpretation": "ocr",
                "note": "Text extraction only; no visual reasoning.",
            }
        asset = self.attachments.save(
            actor["chat_id"], "Browser screenshot.png", result["image"], source_url=result["url"]
        )
        return {
            "image": asset,
            "url": result["url"],
            "title": result["title"],
            "text": asset["text"],
            "note": "Screenshot saved. OCR text is available; this text model cannot see visual details.",
        }

    def read_image(self, actor, identity):
        self.authorize(actor)
        if actor["source"] != "assistant":
            raise UserError("Chat screenshots are only available to their own conversation.")
        return {"image": self.attachments.selected(actor["chat_id"], [identity])[0]}

    def download(self, request, actor):
        self.authorize(actor)
        project_id = request.project_id
        if actor["source"] == "agent":
            selected = self.store.get("agent_run", actor["agent_run_id"]).get("project_id")
            if project_id and selected != project_id:
                raise UserError("This download is outside the agent's project.")
            project_id = selected
        elif actor["source"] == "assistant" and not project_id:
            project_id = self.store.get("chat", actor["chat_id"]).get("web_project_id")
        if not project_id:
            raise UserError(
                "Choose a download project in Chat settings, or ask the user which project to use."
            )
        job = self.files.start(request.url, project_id, request.filename, request.max_bytes)
        # Always await the job, including tiny downloads that finish before dispatch returns.
        return {**job, "job_id": job["id"]}

    def status(self, chat_id):
        chat = self.store.get("chat", chat_id)
        return {
            "browser": self.browser.call("chat:" + chat_id, "status"),
            "project_id": chat.get("web_project_id"),
            "screenshots": "Local OCR text extraction",
            "downloads": self.files.list(chat.get("web_project_id"))[:50],
        }

    def close(self):
        self.browser.close()
        self.proxy.close()
