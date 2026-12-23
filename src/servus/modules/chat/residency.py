"""Keep the last submitted chat's model ready after active work drains.

Selection is session-local and coalesced, not a durable task to replay on restart.
No polling of a chat activates it. Manual unload and reset suspend the selection.
Only weights/allocation are prepared; transcripts are never combined or generated.
"""

import copy

from servus.core.config import UserError
from servus.core.model_execution import ContextOptions, residency_key
from servus.infrastructure.persistence.resource_settings import ResourceSettings

MODEL_LANES = {"compute", "assistant", "workflow", "maintenance"}


class ChatResidency:
    def __init__(self, chats, runtime):
        self.chats, self.runtime = chats, runtime
        self.jobs, self.store = chats.jobs, chats.store
        self.chat_id = None
        self.target = None
        self.reply_job_id = None
        self.revision = 0
        self.pending = False
        self.loading_revision = None
        self.error = None
        self.jobs.completion_listeners.append(self.after_task)

    def _selection(self):
        chat = self.chats.get(self.chat_id)
        if chat.get("archived") or (not self.target and not chat.get("model_id")):
            raise UserError("Select a model in an active conversation first.")
        if self.target:
            model, options = self.target
            self.chats.resolve_model(model["id"])
            return chat, model, options
        model = self.chats.resolve_model(chat["model_id"], chat.get("model_ref"))
        options = {
            **ContextOptions.model_validate(chat).model_dump(),
            "context_window": chat["context_window"],
        }
        return chat, model, options

    def activate(self, chat_id, *, schedule=True, reply_job_id=None):
        with self.jobs.lock:
            if self.jobs.closing or self.jobs.maintenance:
                raise UserError("Wait for workspace maintenance to finish before preparing a chat model.")
            previous = self.chat_id, self.target, self.reply_job_id
            self.chat_id = chat_id
            self.target = None
            try:
                _, model, options = self._selection()
                self.target = copy.deepcopy((model, options))
                self.reply_job_id = reply_job_id
            except Exception:
                self.chat_id, self.target, self.reply_job_id = previous
                raise
            self.revision += 1
            self.pending, self.error = True, None
            if schedule:
                self._schedule()
            return self.status()

    def pause(self):
        """Called after a successful explicit unload/reset; polling cannot undo it."""
        with self.jobs.lock:
            self.chat_id = None
            self.target = self.reply_job_id = None
            self.revision += 1
            self.pending, self.error = False, None

    def _matches(self, model, options):
        current = self.runtime.status()
        if model.get("execution") == "provider":
            return not current["alive"]
        return current.get("loaded_id") == model["id"] and current.get("resident_key") == residency_key(
            model, options, ResourceSettings(self.store).policy().level
        )

    def _schedule(self):
        # Every caller owns the scheduler lock, including selection + enqueue.
        if not self.chat_id or self.error or self.jobs.closing or self.jobs.maintenance:
            return
        if self.loading_revision is not None:
            return
        if any(
            self.store.get("job", job_id).get("lane") in MODEL_LANES for job_id in self.jobs.futures.values()
        ):
            return
        try:
            chat, model, options = self._selection()
        except UserError:
            self.pause()  # The chat/model may have been archived or deleted while waiting.
            return
        if self._matches(model, options):
            self.pending = False
            return
        revision = self.revision
        self.loading_revision = revision
        try:
            self.jobs.submit(
                "chat-model-load",
                "Preparing model for " + chat["title"],
                lambda context: self._prepare(revision, context),
                payload={"chat_id": chat["id"]},
                lane="compute",
            )
        except Exception:
            self.loading_revision = None
            raise

    def _prepare(self, revision, context):
        try:
            with self.jobs.lock:
                if revision != self.revision or not self.chat_id:
                    return {"superseded": True}
                chat, model, options = self._selection()
            if chat.get("assistant_enabled") and self.chats.assistant:
                # Read the unchanging instructions now, so the first answer starts at once.
                model = {**model, "warmup": self.chats.assistant.warmup(self.chats.prefix(chat, model))}
            result = self.chats.engine.preload(model, options, context)
            with self.jobs.lock:
                if revision == self.revision:
                    self.pending = False
            return {"chat_id": chat["id"], **result}
        except Exception as exc:
            with self.jobs.lock:
                if revision == self.revision:
                    self.pending = False
                    self.error = (
                        str(exc)
                        if isinstance(exc, UserError)
                        else "Could not prepare this model. Send another message to retry."
                    )
            raise
        finally:
            with self.jobs.lock:
                self.loading_revision = None

    def after_task(self, job_id):
        with self.jobs.lock:
            if not self.chat_id or not job_id:
                return
            job = self.store.get("job", job_id)
            if job_id == self.reply_job_id and job["status"] in {"failed", "cancelled", "outcome_unknown"}:
                self.pending = False
                self.error = job.get("message") or "The reply stopped. Send another message to retry."
                return
            # Do not resurrect a failed/cancelled worker or an explicitly unloaded
            # model when an unrelated download finishes. New selections may proceed.
            relevant = job.get("lane") in MODEL_LANES and job["status"] == "completed"
            if self.pending or (relevant and job["kind"] != "chat-model-load"):
                self._schedule()

    def status(self):
        with self.jobs.lock:
            if not self.chat_id:
                return None
            try:
                chat, model, options = self._selection()
            except UserError:
                return None
            phase = (
                "error"
                if self.error
                else "loading"
                if self.loading_revision == self.revision
                else "waiting"
                if self.pending
                else "ready"
                if self._matches(model, options)
                else "unloaded"
            )
            return {
                "chat_id": chat["id"],
                "chat_title": chat["title"],
                "model_id": model["id"],
                "phase": phase,
                "error": self.error,
            }
