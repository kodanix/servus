"""Folder capabilities for the in-app chat. A person allows every folder first.

The assistant works with ordinary full paths. A path outside the shared folders does not fail:
it puts a permission question in the chat, and the tool reports that it is waiting. That keeps
"ask first" out of the model's hands, so even a small model cannot skip it.
"""

import os
from pathlib import Path

from pydantic import Field

from servus.core.config import UserError
from servus.modules.assistant.schemas import Args

FULL = "Full path on this computer, for example C:\\Users\\You\\Documents\\Trip or /home/you/Trip."


class AskFolder(Args):
    path: str = Field(min_length=1, max_length=1000, description=FULL)
    reason: str = Field(default="", max_length=300, description="One sentence the person will read.")


class FolderPath(Args):
    path: str = Field(min_length=1, max_length=1000, description=FULL)


class FolderText(FolderPath):
    text: str = Field(max_length=200 * 1024)


class FolderTransfer(Args):
    source: str = Field(min_length=1, max_length=1000, description="Existing file or folder. " + FULL)
    destination: str = Field(
        min_length=1, max_length=1000, description="New full path that does not exist yet."
    )


class FolderZip(FolderPath):
    destination: str | None = Field(
        default=None, max_length=1000, description="New .zip path. Default: next to the original."
    )


class Waiting(Exception):
    def __init__(self, result):
        self.result = result


def register_folder_tools(tools, folders):
    def chat(actor):
        # Host folders are for the person's own chat only: not saved agents, not outside MCP clients.
        if actor.get("source") != "assistant":
            raise UserError("Shared folders are available only in a Servus chat with Assistant mode on.")
        return actor["chat_id"]

    def reason(actor):
        record = tools.store.get("chat", actor["chat_id"])
        asked = next(
            (m["content"] for m in reversed(record.get("messages", [])) if m.get("role") == "user"), ""
        )
        return " ".join(str(asked).split())[:300]

    def place(value, actor):
        """(folder_id, path inside it) for a full path, or ask the person and stop."""
        shared = [row for row in folders.list() if row["available"]]
        text = str(value).strip().strip('"')
        if not os.path.isabs(os.path.expanduser(text)):
            if len(shared) != 1:
                raise UserError("Give the full path, for example C:\\Users\\You\\Documents\\Trip\\notes.txt.")
            text = os.path.join(shared[0]["path"], text)
        full = os.path.normpath(os.path.abspath(os.path.expanduser(text)))
        key = os.path.normcase(full)
        for row in sorted(shared, key=lambda item: -len(item["path"])):
            root = os.path.normcase(row["path"])
            if key == root or key.startswith(root.rstrip("\\/") + os.sep):
                return row["id"], os.path.relpath(full, row["path"]).replace("\\", "/").removeprefix(".")
        # Not shared yet: ask for the folder itself, or for the folder that holds a file or new item.
        wanted = Path(full)
        if not wanted.is_dir():
            wanted = wanted.parent
        raise Waiting(folders.ask(chat(actor), str(wanted), reason(actor)))

    def guarded(action):
        def run(request, actor):
            chat(actor)
            try:
                return action(request, actor)
            except Waiting as waiting:
                return waiting.result

        return run

    def listed(request, actor):
        rows = [row for row in folders.list() if row["available"]]
        return {
            "folders": [{"name": row["name"], "path": row["path"]} for row in rows],
            "hint": "Use full paths inside these folders. Any other folder needs the person's permission; "
            "using its path asks them automatically.",
        }

    def ask(request, actor):
        # The question shows the person their own request, not words chosen by the model.
        return folders.ask(chat(actor), request.path, reason(actor) or request.reason)

    def entries(request, actor):
        return folders.entries(*place(request.path, actor))

    def read(request, actor):
        return folders.read_text(*place(request.path, actor))

    def write(request, actor):
        return folders.write_text(*place(request.path, actor), request.text)

    def not_archive(source, destination):
        # A small model may "copy" a folder to photos.zip and report a ZIP that is not one.
        if str(destination).lower().endswith(".zip") and not str(source).lower().endswith(".zip"):
            raise UserError(
                "Copying or renaming does not create a ZIP archive. Use folder_zip for this path instead."
            )

    def create(request, actor):
        not_archive("", request.path)
        return folders.make_folder(*place(request.path, actor))

    def transfer(action):
        def run(request, actor):
            not_archive(request.source, request.destination)
            target = place(request.destination, actor)
            origin = place(request.source, actor)
            return action(*origin, *target)

        return run

    def compress(request, actor):
        if request.destination:
            # Asked first: the folder that will hold the ZIP usually holds the original too.
            to_identity, to_inner = place(request.destination, actor)
        identity, inner = place(request.path, actor)
        if request.destination:
            if to_identity != identity:
                raise UserError("Create the ZIP in the same shared folder as the original.")
        else:
            # Next to the original; a whole shared folder is zipped into itself.
            to_inner = (inner or Path(folders.root(identity)).name) + ".zip"
        return folders.zip(identity, inner, to_inner)

    limits = " Use full paths. Never deletes or overwrites. A folder the person has not shared yet makes Servus ask them."
    for name, description, schema, handler, mutates in (
        (
            "list_shared_folders",
            "List the folders on this computer that the person has shared with you.",
            Args,
            listed,
            False,
        ),
        (
            "request_folder_access",
            "Ask the person for permission to use a folder on this computer. They see the question "
            "in the chat and decide. This grants nothing by itself.",
            AskFolder,
            ask,
            True,
        ),
        (
            "folder_list",
            "List the files and folders inside a folder on this computer." + limits,
            FolderPath,
            entries,
            False,
        ),
        (
            "folder_read_text",
            "Read a plain text file (up to 200 KB) on this computer." + limits,
            FolderPath,
            read,
            False,
        ),
        (
            "folder_write_text",
            "Create a new text file on this computer." + limits,
            FolderText,
            write,
            True,
        ),
        (
            "folder_create",
            "Create a new empty folder on this computer." + limits,
            FolderPath,
            create,
            True,
        ),
        (
            "folder_copy",
            "Copy (copy and paste) a file or folder to a new place on this computer." + limits,
            FolderTransfer,
            transfer(folders.copy),
            True,
        ),
        (
            "folder_move",
            "Move or rename a file or folder on this computer." + limits,
            FolderTransfer,
            transfer(folders.move),
            True,
        ),
        (
            "folder_zip",
            "Zip: compress a file or folder on this computer into a new .zip archive." + limits,
            FolderZip,
            compress,
            True,
        ),
    ):
        tools.add(name, description, schema, guarded(handler), mutates=mutates)
