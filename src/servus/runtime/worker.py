import logging
import os
import sys
import threading
from logging.handlers import RotatingFileHandler
from pathlib import Path

import psutil

from servus.core.config import Cancelled, UserError
from servus.infrastructure.desktop.inference_runtime import ensure_torch
from servus.infrastructure.llama_cpp.installation import ensure_runtime
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.infrastructure.persistence.store import Store
from servus.runtime.protocol import WorkerEvent, WorkerRequest
from servus.runtime.resources import configure_torch, prepare_environment

logger = logging.getLogger(__name__)


def worker_main(settings, pipe, cancel):
    logging.basicConfig(
        level=logging.INFO,
        handlers=[
            RotatingFileHandler(
                settings.data_dir / "model-worker.log", maxBytes=2_000_000, backupCount=1, encoding="utf-8"
            )
        ],
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        force=True,
    )
    from servus.modules.images.schemas import GenerateRequest
    from servus.runtime.engines.image import ImageEngine
    from servus.runtime.engines.local_text import LocalTextEngine
    from servus.runtime.engines.training import LoraRunner

    store = Store(settings, recover=False)
    text, images = LocalTextEngine(store), ImageEngine(store)
    resident_key = None
    resource_level = None
    send_lock = threading.Lock()

    def send(event, data):
        with send_lock:
            pipe.send(WorkerEvent(event, data))

    class Context:
        def __init__(self, record, provenance):
            self.cancel, self.record, self.provenance = cancel, record, provenance

        def check(self):
            if cancel.is_set():
                raise Cancelled()

        def update(self, progress, message, **changes):
            self.check()
            send("progress", (progress, message, changes))

    def memory():
        result = {
            "rss_bytes": psutil.Process().memory_info().rss + text.gguf.server.memory_bytes(),
            "gguf_rss_bytes": text.gguf.server.memory_bytes(),
            "loaded_backend": "llama.cpp"
            if text.gguf.loaded_id
            else "transformers"
            if text.loaded_id
            else None,
            "loaded_id": text.loaded_id or images.loaded_id,
            "loaded_kind": "text" if text.loaded_id else "image" if images.loaded_id else None,
            "resident_key": resident_key if text.loaded_id else None,
            "context_plan": text.gguf.memory_plan
            if text.gguf.loaded_id
            else text.transformers.context_plan
            if text.transformers.loaded_id
            else None,
            "gpu_allocated_bytes": 0,
            "gpu_reserved_bytes": 0,
            "gpu_peak_bytes": 0,
        }
        torch = sys.modules.get("torch")
        cuda = getattr(torch, "cuda", None) if torch else None
        if text.gguf.loaded_id:
            # PyTorch allocator counters do not measure the separate C++ runtime.
            result.update(gpu_allocated_bytes=None, gpu_reserved_bytes=None, gpu_peak_bytes=None)
        elif cuda and getattr(cuda, "is_initialized", lambda: False)():
            result.update(
                gpu_allocated_bytes=torch.cuda.memory_allocated(),
                gpu_reserved_bytes=torch.cuda.memory_reserved(),
                gpu_peak_bytes=torch.cuda.max_memory_allocated(),
            )
        return result

    try:
        while True:
            command, args, record, provenance = WorkerRequest.decode(pipe.recv())
            context = Context(record, provenance)
            finished = threading.Event()
            peaks = {"worker_peak_rss_bytes": 0}

            def sample(finished=finished, peaks=peaks):
                while not finished.is_set():
                    try:
                        state = memory()
                        peaks["worker_peak_rss_bytes"] = max(
                            peaks["worker_peak_rss_bytes"], state["rss_bytes"]
                        )
                        send("state", state)
                    except (OSError, EOFError):
                        return
                    finished.wait(0.5)

            monitor = threading.Thread(target=sample, daemon=True)
            monitor.start()
            try:
                policy = ResourceSettings(store).policy()
                if command in {"load", "reply", "converse", "generate", "fit"}:
                    if resource_level is not None and resource_level != policy.level:
                        text.unload()
                        images.unload()
                        resident_key = None
                    resource_level = policy.level
                    prepare_environment(policy)
                if command in {"load", "reply", "converse"} and args[0].get("backend") == "llama.cpp":
                    ensure_runtime(store.settings.data_dir, context)
                if command in {"generate", "fit", "hardware-benchmark"} or (
                    command in {"load", "reply", "converse"} and args[0].get("backend") != "llama.cpp"
                ):
                    ensure_torch(store.settings.data_dir, context)
                    if command != "hardware-benchmark":
                        configure_torch(policy)
                torch = sys.modules.get("torch")
                if torch and torch.cuda.is_initialized():
                    torch.cuda.reset_peak_memory_stats()
                if command in {"load", "reply", "converse"}:
                    images.unload() if images.loaded_id else None
                    if command == "load":
                        result = text.preload(*args, context)
                    elif command == "reply":
                        result = text.reply(
                            *args, context, lambda content, usage: send("text", (content, usage))
                        )
                    else:
                        result = text.converse(
                            *args, context, lambda content, usage: send("text", (content, usage))
                        )
                    from servus.core.model_execution import residency_key

                    options = (
                        args[1]
                        if command == "load"
                        else args[2]
                        if command == "reply"
                        else args[0].get("context_options")
                    )
                    resident_key = residency_key(args[0], options, policy.level)
                elif command == "generate":
                    text.unload()
                    result = images.generate(args[0], GenerateRequest.model_validate(args[1]), context)
                elif command == "fit":
                    text.unload()
                    images.unload()
                    result = str(
                        LoraRunner().fit(
                            *args[:3], Path(args[3]), context, lambda **changes: send("training", changes)
                        )
                    )
                elif command == "ping":
                    result = {"pid": os.getpid()}
                elif command == "hardware-benchmark":
                    from servus.modules.insights.benchmark import measure

                    text.unload()
                    images.unload()
                    result = measure(context)
                else:
                    raise UserError("Unknown inference operation.")
                context.check()
                state = memory()
                if isinstance(result, dict):
                    peaks["worker_peak_rss_bytes"] = max(peaks["worker_peak_rss_bytes"], state["rss_bytes"])
                    result.update(**peaks, gpu_peak_bytes=state["gpu_peak_bytes"])
                finished.set()
                monitor.join(2)
                send("state", state)
                send("result", result)
                if command == "fit":
                    return
            except Cancelled:
                finished.set()
                monitor.join(2)
                send("cancelled", None)
            except Exception as exc:
                logger.exception("Inference worker failed")
                finished.set()
                monitor.join(2)
                send(
                    "error",
                    str(exc)
                    if isinstance(exc, UserError)
                    else "This task exceeded the model memory budget. Choose High system usage, a smaller model, or smaller generation settings."
                    if type(exc).__name__ == "OutOfMemoryError"
                    else "The model worker failed. Retry the task; a fresh worker will be started.",
                )
                return
    except (EOFError, BrokenPipeError, OSError):
        pass
    finally:
        text.unload()
        images.unload()
        store.close()
        pipe.close()
