"""Parse bounded Hugging Face repository and pinned-file references."""

import re
from pathlib import PurePosixPath
from urllib.parse import unquote, urlparse

from servus.core.config import UserError


def parse_source(source: str):
    value = source.strip().rstrip("/")
    filename = None
    revision = "main"
    if "://" in value:
        parsed = urlparse(value)
        if parsed.scheme != "https" or parsed.netloc != "huggingface.co":
            raise UserError("Use a huggingface.co model link or an owner/model name.")
        parts = unquote(parsed.path).strip("/").split("/")
        if len(parts) < 2:
            raise UserError("Include both the model owner and model name.")
        value = "/".join(parts[:2])
        if len(parts) > 2:
            if len(parts) < 4 or parts[2] not in {"tree", "blob", "resolve"}:
                raise UserError("Use the model page or a link to a model file.")
            revision = parts[3]
            if len(parts) > 4:
                filename = "/".join(parts[4:])
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", value) or ".." in value:
        raise UserError("Use a model name like owner/model-name.")
    if filename and (".." in PurePosixPath(filename).parts or "\\" in filename):
        raise UserError("Invalid model filename.")
    return value, revision, filename
