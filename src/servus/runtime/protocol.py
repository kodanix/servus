"""Typed, bounded command/event envelopes for the private inference pipe.

Named tuples preserve the existing wire representation and support deterministic
fixture workers. Only this fixed command vocabulary is accepted by the production
worker; no import path, callable or shell command can be supplied.
"""

from typing import Any, Literal, NamedTuple

from servus.core.config import UserError

Command = Literal["load", "reply", "converse", "generate", "fit", "ping", "hardware-benchmark"]
Event = Literal["progress", "state", "text", "training", "result", "cancelled", "error"]
ARGUMENT_COUNTS = {
    "load": 2,
    "reply": 3,
    "converse": 3,
    "generate": 2,
    "fit": 4,
    "ping": 0,
    "hardware-benchmark": 0,
}
EVENTS = frozenset({"progress", "state", "text", "training", "result", "cancelled", "error"})


class WorkerRequest(NamedTuple):
    command: Command
    args: tuple[Any, ...]
    record: dict[str, Any]
    provenance: dict[str, Any]

    @classmethod
    def decode(cls, value):
        if not isinstance(value, tuple) or len(value) != 4:
            raise UserError("Malformed inference request.")
        command, args, record, provenance = value
        if not isinstance(command, str) or command not in ARGUMENT_COUNTS:
            raise UserError("Unknown inference operation.")
        if not isinstance(args, (tuple, list)) or len(args) != ARGUMENT_COUNTS[command]:
            raise UserError("Invalid inference arguments.")
        if not isinstance(record, dict) or not isinstance(provenance, dict):
            raise UserError("Invalid inference metadata.")
        return cls(command, tuple(args), record, provenance)


class WorkerEvent(NamedTuple):
    kind: Event
    payload: Any

    @classmethod
    def decode(cls, value):
        if (
            not isinstance(value, tuple)
            or len(value) != 2
            or not isinstance(value[0], str)
            or value[0] not in EVENTS
        ):
            raise UserError("The model worker returned an invalid event.")
        return cls(*value)
