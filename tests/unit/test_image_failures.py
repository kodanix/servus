import pytest

from servus.core.config import UserError
from servus.runtime.engines import image


class Context:
    def __init__(self):
        self.messages = []

    def update(self, progress, message, **_):
        self.messages.append(message)


class Request:
    model_id = "m"


def engine(monkeypatch, failures, gpu=True):
    made = image.ImageEngine(None)

    def generate(project_id, request, context):
        if failures:
            raise failures.pop(0)
        return {"output_ids": ["done"]}

    monkeypatch.setattr(made, "_generate", generate)
    monkeypatch.setattr(made, "_has_gpu", lambda: gpu)
    return made


def test_a_full_graphics_card_gets_a_second_try_with_less_memory(monkeypatch):
    made, context = engine(monkeypatch, [RuntimeError("CUDA out of memory. Tried to allocate")]), Context()
    assert made.generate("p", Request(), context) == {"output_ids": ["done"]}
    assert made.frugal == {"m"} and "less memory" in context.messages[0]


def test_a_failure_says_what_went_wrong(monkeypatch):
    with pytest.raises(UserError, match="The reason: weights are broken$"):
        engine(monkeypatch, [ValueError("weights are broken\nlong trace")]).generate(
            "p", Request(), Context()
        )
    full = [OSError("The paging file is too small (os error 1455)")]
    with pytest.raises(UserError, match="ran out of memory"):
        engine(monkeypatch, full, gpu=False).generate("p", Request(), Context())
