from pathlib import Path

from servus.core.config import UserError
from servus.modules.workspace.backups import Backups
from servus.modules.workspace.relocation import LibraryRelocation
from servus.modules.workspace.restore import Restore


class WorkspaceFiles:
    def __init__(self, store, jobs, runtime, library, text_models, extensions):
        self.store, self.jobs, self.runtime = store, jobs, runtime
        self.library, self.text_models, self.extensions = library, text_models, extensions
        self.backups = Backups(self)
        self.restoration = Restore(self)
        self.relocation = LibraryRelocation(self)
        self.sandboxes = None

    def protected(self):
        return [
            self.store.settings.data_dir.resolve(),
            self.store.settings.projects_dir.resolve(),
            self.library.root.resolve(),
            self.text_models.root.resolve(),
            *[Path(p["folder"]).resolve() for p in self.store.list("project")],
        ]

    def start(self, kind, title, operation):
        with self.jobs.lock, self.extensions.lock:
            if (
                self.jobs.maintenance
                or any(j["status"] in {"queued", "running", "reconciling"} for j in self.store.list("job"))
                or self.extensions.active
            ):
                raise UserError(
                    "Wait for running tasks and extension calls to finish before storage maintenance."
                )
            self.jobs.maintenance = True

            def work(context):
                try:
                    self.runtime.unload()
                    if self.sandboxes:
                        self.sandboxes.prepare_backup()
                    return operation(context)
                finally:
                    self.jobs.maintenance = False

            try:
                return self.jobs.submit(kind, title, work, lane="maintenance")
            except BaseException:
                self.jobs.maintenance = False
                raise

    def backup(self, destination, include_models=False):
        return self.backups.backup(destination, include_models)

    def inspect_backup(self, source):
        return self.backups.inspect_backup(source)

    def restore(self, source, destination):
        return self.restoration.restore(source, destination)

    def move_preview(self, destination):
        return self.relocation.move_preview(destination)

    def move(self, destination):
        return self.relocation.move(destination)

    def delete_old(self, move_id, confirmation):
        return self.relocation.delete_old(move_id, confirmation)
