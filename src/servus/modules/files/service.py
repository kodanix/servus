"""The person's files: what they attach to a chat and what Servus makes for them.

Everything is an ordinary file in one folder, so it opens in Excel, Word or any other program
and can be kept when a chat is deleted.
"""

import re
import threading
from collections import OrderedDict
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.infrastructure.desktop.paths import open_file, reveal_file
from servus.modules.documents.extraction import safe_zip
from servus.modules.documents.worker import NoCancel, extract_bounded
from servus.modules.files import spreadsheets, writers

MAX_BYTES = 50 * 1024**2
KINDS = {
    "spreadsheet": ("xlsx", "csv", "tsv"),
    "document": ("docx",),
    "presentation": ("pptx",),
    "pdf": ("pdf",),
    "image": ("png", "jpg", "jpeg", "webp", "gif"),
    "audio": ("mp3", "wav", "m4a", "ogg", "opus", "flac"),
    "text": ("txt", "md", "json", "log", "html", "css", "js", "ts", "py", "java", "c", "cpp", "cs", "go",
             "rs", "sql", "xml", "yaml", "yml", "ini", "toml", "sh", "ps1", "srt", "tex"),
}  # fmt: skip
KIND_OF = {suffix: kind for kind, suffixes in KINDS.items() for suffix in suffixes}
# Never handed to the operating system, which would run them instead of showing them.
RUNNABLE = {"js", "py", "sh", "ps1", "html"}


def clean_name(name, suffix=""):
    """A file name that is valid on Windows and Linux."""
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", str(name)).strip(" .")
    if suffix and not name.lower().endswith("." + suffix):
        # "report.pdf" asked for as docx becomes report.docx, not report.pdf.docx.
        stem, dot, ending = name.rpartition(".")
        name = (stem if dot and ending.lower() in KIND_OF else name) + "." + suffix
    stem, dot, ending = name.rpartition(".")
    stem = (stem if dot else ending)[:120].strip(" .") or "File"
    if re.fullmatch(r"(?i)con|prn|aux|nul|com\d|lpt\d", stem):
        stem += " file"
    return stem + (dot + ending if dot else "")


class Files:
    def __init__(self, store, listener=None):
        """`listener` writes down what is said in a recording."""
        self.store, self.listener = store, listener
        self.root = store.settings.files_dir
        self.lock = threading.RLock()
        self.extracted = OrderedDict()

    def list(self, query="", kind=None):
        needle = query.strip().casefold()
        chats = {row["id"] for row in self.store.list("chat")}
        rows = [
            # Left behind by a chat that is gone; the Files page offers to clear these up.
            {**self.public(row), "leftover": bool(row.get("chat_id")) and row["chat_id"] not in chats}
            for row in self.store.list("file")
            if (not needle or needle in row["name"].casefold()) and (not kind or row["kind"] == kind)
        ]
        return sorted(rows, key=lambda row: row["updated_at"], reverse=True)

    def public(self, record):
        return {
            **{key: record.get(key) for key in ("id", "name", "kind", "size_bytes", "origin", "chat_id")},
            "created_at": record["created_at"],
            "updated_at": record["updated_at"],
            "available": Path(record["path"]).is_file(),
        }

    def get(self, identity):
        record = self.store.get("file", identity)
        path = Path(record["path"])
        if path.parent != self.root or not path.is_file() or path.is_symlink():
            raise UserError(f"“{record['name']}” is no longer in the Servus files folder.")
        return record, path

    def find(self, name, chat_id=None, kind=None):
        """The file a person or model means by a name: this chat's newest match first."""
        wanted = Path(str(name).strip().strip('"')).name.casefold()
        rows = [row for row in self.store.list("file") if not kind or row["kind"] == kind]
        for match in (
            lambda row: row["id"] == str(name),
            lambda row: row["name"].casefold() == wanted,
            lambda row: Path(row["name"]).stem.casefold() == Path(wanted).stem,
            lambda row: len(wanted) > 2 and wanted in row["name"].casefold(),
        ):
            found = [row for row in rows if match(row)]
            if found:
                return max(found, key=lambda row: (row.get("chat_id") == chat_id, row["updated_at"]))
        here = [row for row in rows if chat_id and row.get("chat_id") == chat_id]
        if len(here) == 1:
            # The only file this chat has is the one that is meant, whatever it was called.
            return here[0]
        known = [row["name"] for row in sorted(rows, key=lambda r: r["updated_at"], reverse=True)[:12]]
        raise UserError(
            f"There is no file called “{name}”. "
            + ("Files here: " + ", ".join(known) + "." if known else "No files have been added or made yet.")
        )

    def free_path(self, name):
        path = self.root / name
        stem, suffix = path.stem, path.suffix
        number = 2
        while path.exists():
            path = self.root / f"{stem} ({number}){suffix}"
            number += 1
        return path

    def save(self, name, content, *, origin, chat_id=None):
        suffix = Path(name).suffix.lower().removeprefix(".")
        if suffix not in KIND_OF:
            raise UserError(
                "This kind of file is not supported. Use Excel, CSV, Word, PowerPoint, PDF, pictures, sound or text files."
            )
        if len(content) > MAX_BYTES:
            raise UserError("Choose a file smaller than 50 MB.")
        with self.lock:
            self.root.mkdir(parents=True, exist_ok=True)
            path = self.free_path(clean_name(name))
            path.write_bytes(content)
            record = {
                "id": uid(),
                "name": path.name,
                "path": str(path),
                "kind": KIND_OF[suffix],
                "size_bytes": len(content),
                "origin": origin,
                "chat_id": chat_id,
                "created_at": now(),
                "updated_at": now(),
            }
            try:
                self.store.put("file", record)
            except Exception:
                path.unlink(missing_ok=True)
                raise
            return self.public(record)

    def replace(self, record, content):
        """Write a new version of a file completely before it takes the old one's place."""
        with self.lock:
            record, path = self.get(record["id"])
            draft = path.with_name(f".{record['id']}.part")
            try:
                draft.write_bytes(content)
                draft.replace(path)
            except PermissionError:
                draft.unlink(missing_ok=True)
                raise UserError(
                    f"“{record['name']}” is open in another program. Close it and try again."
                ) from None
            record.update(size_bytes=len(content), updated_at=now())
            self.store.put("file", record)
            self.extracted.pop(record["id"], None)
            return self.public(record)

    def rename(self, identity, name):
        with self.lock:
            record, path = self.get(identity)
            target = clean_name(name, path.suffix.removeprefix("."))
            if target != path.name:
                target = self.free_path(target)
                path.rename(target)
                record.update(name=target.name, path=str(target), updated_at=now())
                self.store.put("file", record)
            return self.public(record)

    def delete(self, identity):
        """Only called for a person's own click; no assistant tool reaches this."""
        with self.lock:
            record = self.store.get("file", identity)
            path = Path(record["path"])
            if path.parent == self.root:
                try:
                    path.unlink(missing_ok=True)
                except PermissionError:
                    raise UserError(
                        f"“{record['name']}” is open in another program. Close it and try again."
                    ) from None
            self.store.remove_records([("file", identity)])
            self.extracted.pop(identity, None)
            return {"deleted": True}

    def open(self, identity):
        record, path = self.get(identity)
        if path.suffix.lower().removeprefix(".") in RUNNABLE:
            reveal_file(path)
        else:
            open_file(path)
        return {"opened": True}

    def reveal(self, identity):
        reveal_file(self.get(identity)[1])
        return {"opened": True}

    def contents(self, identity):
        """Text sections and tables of any supported file, read in a separate bounded process."""
        record, path = self.get(identity)
        key = record["updated_at"]
        cached = self.extracted.get(identity)
        if cached and cached[0] == key:
            return cached[1]
        suffix = path.suffix.lower()
        if suffix == ".pptx":
            data = path.read_bytes()
            safe_zip(data).close()
            result = {"units": [{"text": writers.presentation_text(data)}], "tables": [], "warnings": []}
        elif record["kind"] == "audio":
            said = record.get("transcript")
            result = {"units": [{"text": said}] if said else [], "tables": [], "warnings": []}
        elif suffix == ".gif":
            result = {"units": [], "tables": [], "warnings": []}
        else:
            known = {".pdf", ".docx", ".xlsx", ".csv", ".tsv", ".json", ".png", ".jpg", ".jpeg", ".webp"}
            result = extract_bounded(path.read_bytes(), suffix if suffix in known else ".txt", NoCancel())
        for table in result["tables"]:
            table["rows"] = spreadsheets.computed(table["rows"])
        self.extracted[identity] = (key, result)
        while len(self.extracted) > 12:
            self.extracted.popitem(last=False)
        return result

    def preview(self, identity):
        """What the app shows without opening another program."""
        record, _ = self.get(identity)
        result = self.public(record)
        if record["kind"] == "image":
            return {**result, "tables": [], "text": ""}
        contents = self.contents(identity)
        tables = [
            {"name": t["name"], "rows": t["rows"][:200], "row_count": t["row_count"]}
            for t in contents["tables"]
        ]
        text = "" if tables else "\n\n".join(unit["text"] for unit in contents["units"])[:60_000]
        return {**result, "tables": tables, "text": text}

    def transcribe(self, identity, context):
        """Write down what is said in a recording. It is kept with the file, so once is enough."""
        record, path = self.get(identity)
        if record["kind"] != "audio" or not self.listener:
            raise UserError("Choose a sound recording.")
        heard = self.listener.transcribe_file(path, context)
        with self.lock:
            # The file may have been renamed or deleted while it was being listened to.
            record, _ = self.get(identity)
            record["transcript"] = heard["text"]
            self.store.put("file", record)
            self.extracted.pop(identity, None)
        return {"file_id": identity, "text": heard["text"], "language": heard["language"]}

    def transcribe_later(self, identity):
        record, _ = self.get(identity)
        return self.listener.jobs.submit(
            "transcription",
            f"Listening to {record['name']}",
            lambda context: self.transcribe(identity, context),
        )

    def describe(self, identity, *, part=1, characters=5000):
        """A file as a model should read it: exact column figures, and text one part at a time."""
        record, _ = self.get(identity)
        contents = self.contents(identity)
        if contents["tables"]:
            sheets = []
            for table in contents["tables"][:6]:
                rows = table["rows"]
                shown, size = [], 0
                for row in rows[(part - 1) * 60 :][:60]:
                    size += sum(len(str(cell)) + 3 for cell in row)
                    if size > characters:
                        break
                    shown.append(row)
                sheets.append(
                    {
                        "sheet": table["name"],
                        "rows_in_total": table["row_count"],
                        "column_figures": spreadsheets.column_summary(rows),
                        "rows": shown,
                    }
                )
            return {"file": record["name"], "sheets": sheets}
        if record["kind"] == "audio" and record.get("transcript") is None:
            return {
                "file": record["name"],
                "text": "This is a sound recording. Call read_file with its name to get what is said in it.",
            }
        text = "\n\n".join(unit["text"] for unit in contents["units"])
        parts = max(1, -(-len(text) // characters))
        return {
            "file": record["name"],
            "part": min(part, parts),
            "parts": parts,
            "text": text[(min(part, parts) - 1) * characters :][:characters]
            or "This file contains no readable text.",
        }

    # What Servus can make. Each returns the saved file.

    def spreadsheet(self, name, columns, rows, *, total=False, chart="none", chat_id=None):
        name = clean_name(name, "xlsx")
        title = Path(name).stem.replace("_", " ")
        content = spreadsheets.create_workbook(title, columns, rows, total=total, chart=chart)
        return self.save(name, content, origin="made", chat_id=chat_id)

    def document(self, name, text, kind=None, *, chat_id=None):
        text = str(text).strip()
        ending = Path(str(name)).suffix.lower().removeprefix(".")
        kind = kind or (ending if ending in {"pdf", "md", "txt"} else "docx")
        if not text:
            raise UserError("Write the complete text of the document in content.")
        name = clean_name(name, kind)
        title = writers.file_title(text, name)
        content = (
            writers.word_document(title, text)
            if kind == "docx"
            else writers.pdf_document(title, text)
            if kind == "pdf"
            else (text + "\n").encode("utf-8")
        )
        return self.save(name, content, origin="made", chat_id=chat_id)

    def presentation(self, name, slides, *, title="", chat_id=None):
        name = clean_name(name, "pptx")
        title = title.strip() or writers.file_title("", name)
        # The deck always opens with its own title slide; a second one with the same words is noise.
        if (
            len(slides) > 1
            and slides[0]["title"].strip().casefold() == title.casefold()
            and not slides[0]["points"]
        ):
            slides = slides[1:]
        return self.save(name, writers.presentation(title, slides), origin="made", chat_id=chat_id)

    def edit_spreadsheet(self, record, *, sheet=None, cells=None, rows=None):
        _, path = self.get(record["id"])
        if path.suffix.lower() != ".xlsx":
            if path.suffix.lower() not in {".csv", ".tsv"}:
                raise UserError("Only Excel and CSV files can be edited this way.")
            table = self.contents(record["id"])["tables"][0]["rows"]
            content = spreadsheets.create_workbook(path.stem, table[0], table[1:])
            record = self.save(path.stem + ".xlsx", content, origin="made", chat_id=record.get("chat_id"))
            _, path = self.get(record["id"])
        content = spreadsheets.edit_workbook(path.read_bytes(), sheet=sheet, cells=cells, rows=rows)
        return self.replace(record, content)
