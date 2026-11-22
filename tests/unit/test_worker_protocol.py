import pytest

from servus.core.config import UserError
from servus.runtime.protocol import WorkerEvent, WorkerRequest


@pytest.mark.parametrize(
    "wire", [None, (), ([], (), {}, {}), ("exec", (), {}, {}), ("reply", (), {}, {}), ("ping", (), [], {})]
)
def test_worker_rejects_malformed_or_unrecognized_requests(wire):
    with pytest.raises(UserError):
        WorkerRequest.decode(wire)


@pytest.mark.parametrize("wire", [None, (), ([], None), ({}, None), ("exec", None)])
def test_worker_rejects_malformed_events(wire):
    with pytest.raises(UserError, match="invalid event"):
        WorkerEvent.decode(wire)


def test_wire_contract_accepts_existing_tuple_transport():
    request = WorkerRequest.decode(("reply", [{"id": "model"}, [], {}], {"id": "job"}, {}))
    assert request.command == "reply" and request.args[0]["id"] == "model"
    assert WorkerEvent.decode(("result", {"ok": True})).payload == {"ok": True}
