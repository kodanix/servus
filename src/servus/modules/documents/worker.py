"""Bound parsing time and resident memory independently from the UI process."""

import multiprocessing
import time

import psutil

from servus.core.config import UserError
from servus.modules.documents.extraction import extract


def _extract_child(connection, data, suffix):
    try:
        connection.send(("result", extract(data, suffix)))
    except BaseException as exc:
        connection.send(
            (
                "error",
                str(exc)
                if isinstance(exc, UserError)
                else "Document extraction failed. Try a smaller file or a fresh export.",
            )
        )
    finally:
        connection.close()


class NoCancel:
    """For short reads that no job controls."""

    def check(self):
        pass


def extract_bounded(data, suffix, context, timeout=90, memory_limit=1536 * 1024**2):
    spawn = multiprocessing.get_context("spawn")
    parent, child = spawn.Pipe(duplex=False)
    process = spawn.Process(
        target=_extract_child, args=(child, data, suffix), name="Servus-document-reader", daemon=True
    )
    process.start()
    child.close()
    started = time.monotonic()
    try:
        watched = psutil.Process(process.pid)
        while True:
            context.check()
            if parent.poll(0.1):
                kind, value = parent.recv()
                if kind == "error":
                    raise UserError(value)
                return value
            if not process.is_alive():
                raise UserError("The document reader stopped unexpectedly. Try a smaller file.")
            if time.monotonic() - started > timeout:
                raise UserError(
                    "Document extraction exceeded 90 seconds. Split the document into smaller parts."
                )
            if watched.memory_info().rss > memory_limit:
                raise UserError(
                    "Document extraction exceeded its memory limit. Split the document into smaller parts."
                )
    except EOFError:
        raise UserError("The document reader stopped unexpectedly. Try a smaller file.") from None
    finally:
        if process.is_alive():
            process.terminate()
        process.join(2)
        if process.is_alive():
            process.kill()
            process.join(2)
        process.close()
        parent.close()
