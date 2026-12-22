"""One bounded tool loop for interactive assistants and saved workflow agents."""

import copy
import hashlib
import json
import re
import time

from servus.core.assistant_limits import DEFAULT_ASSISTANT_STEPS
from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.modules.assistant.context import tool_result_content

# Small local models often need a second and third try at a tool's arguments.
MAX_FAILURES = 4
# Longest wait for one started job, such as a model download on a slow connection.
MAX_JOB_WAIT = 6 * 3600


def parse_decision(raw):
    if isinstance(raw, dict):
        value = raw
    else:
        raw = re.sub(r"^\s*<think>.*?</think>\s*", "", str(raw), flags=re.S).strip()
        if raw.startswith("```json") and raw.endswith("```"):
            raw = raw[7:-3].strip()
        elif raw.startswith("```") and raw.endswith("```"):
            raw = raw[3:-3].strip()
        try:
            value = json.loads(raw)
        except (ValueError, TypeError) as exc:
            raise UserError("The model did not return a valid tool decision. Try another model.") from exc
    if isinstance(value, dict):
        if set(value) == {"answer"} and isinstance(value["answer"], str) and value["answer"].strip():
            return value
        if (
            set(value) == {"tool", "arguments"}
            and isinstance(value["tool"], str)
            and isinstance(value["arguments"], dict)
        ):
            return value
    raise UserError("Return exactly tool/arguments or answer, without extra fields.")


def wait_job(job_id, context, deadline):
    """Waiting is coordination, never a reservation of the child's execution lane."""
    manager = context.manager
    try:
        while time.monotonic() < deadline:
            context.check()
            job = manager.outcome(job_id)
            if job["status"] == "completed":
                return job
            if job["status"] == "outcome_unknown":
                raise OutcomeUnknown(job["message"])
            if job["status"] in {"failed", "cancelled"}:
                raise UserError(job["message"])
            context.update(job.get("progress", 0), job.get("message", "Waiting for task"))
            context.cancel.wait(0.1)
    except Cancelled:
        outcome = manager.outcome(job_id)
        manager.cancel(job_id)
        if outcome.get("lane") == "tool" and outcome["status"] == "running":
            raise OutcomeUnknown(
                "Stopped waiting for a dispatched tool. Inspect its recorded outcome before repeating it."
            ) from None
        raise
    except UserError:
        manager.cancel(job_id)
        raise
    manager.cancel(job_id)
    if manager.outcome(job_id).get("lane") in {"container", "provider", "tool"}:
        raise OutcomeUnknown("The external task exceeded its wait limit. Check its outcome before retrying.")
    raise UserError("The task reached its time limit and was stopped.")


def run_tool_session(
    engine,
    model,
    messages,
    context,
    catalog,
    invoke,
    on_step=None,
    *,
    max_steps=DEFAULT_ASSISTANT_STEPS,
    max_seconds=300,
    request_prefix=None,
    check=None,
    on_context=None,
    discovery=None,
):
    """Invoke receives (name, arguments, request_id); on_step receives action snapshots."""
    actions, cached = [], {}
    known = {item["name"]: item for item in catalog}
    failures = 0
    deadline = time.monotonic() + max_seconds
    prefix = request_prefix or context.record["id"]

    def notify():
        if on_step:
            on_step(copy.deepcopy(actions))

    def limited(content=None):
        completed = sum(a["status"] == "completed" for a in actions)
        return {
            "content": content
            or (
                f"Reached this run's {max_steps}-step budget. {completed} tool actions completed; "
                "their results are saved in the action details. Review those results before continuing."
            ),
            "actions": actions,
            "finish_reason": "step_limit",
            "step_limit": max_steps,
        }

    # A final, answer-only decision is reserved outside the action budget.
    # It cannot dispatch another tool, even if the model ignores the instruction.
    for step in range(max_steps + 1):
        context.check()
        if check:
            check()
        if time.monotonic() >= deadline:
            raise UserError("The agent reached its time limit. Completed results are kept.")
        final = step == max_steps
        decision_messages = copy.deepcopy(messages)
        catalog = discovery.catalog() if discovery else catalog
        if discovery:
            known = {**discovery.allowed, **{item["name"]: item for item in catalog}}
            decision_messages[0]["content"] += discovery.instructions()
        remaining = max_steps - step
        instruction = (
            "RUN BUDGET: No tool calls remain. Return only an answer summarizing verified results "
            "and any unfinished work. Do not claim unfinished tasks succeeded."
            if final
            else f"RUN BUDGET: {remaining} decisions remain. Answer as soon as the requested work is done."
        )
        if decision_messages and decision_messages[0]["role"] == "system":
            decision_messages[0]["content"] += "\n\n" + instruction
        else:
            decision_messages.insert(0, {"role": "system", "content": instruction})
        with context.manager.child_scope(context.record["id"]):
            lane = engine.lane(model) if hasattr(engine, "lane") else "compute"

            def decide(child, decision_messages=decision_messages, final=final, catalog=catalog):
                if hasattr(engine, "decide_tools"):
                    return engine.decide_tools(model, decision_messages, child, [] if final else catalog)
                return engine.decide(model, decision_messages, child)

            thinking = context.manager.submit("text", "Choosing the next action", decide, lane=lane)
        decision_job = wait_job(thinking["id"], context, deadline)
        if on_context and decision_job.get("assistant_context"):
            on_context(decision_job["assistant_context"])
        raw = decision_job["result"]
        try:
            choice = parse_decision(raw)
        except UserError as exc:
            if final:
                return limited()
            failures += 1
            if failures >= 3:
                raise
            messages.extend(
                [
                    {"role": "assistant", "content": str(raw)[:8000]},
                    {"role": "user", "content": str(exc)},
                ]
            )
            continue
        if "answer" in choice:
            if final:
                return limited(choice["answer"])
            return {"content": choice["answer"], "actions": actions}
        if final:
            return limited()
        action = {
            "id": uid(),
            "tool": choice["tool"],
            "arguments": choice["arguments"],
            "status": "running",
            "created_at": now(),
        }
        actions.append(action)
        notify()
        fingerprint = hashlib.sha256(json.dumps(choice, sort_keys=True).encode()).hexdigest()
        try:
            if choice["tool"] not in known:
                raise UserError("This tool is not available to this agent.")
            context.check()
            if check:
                check()
            if discovery:
                discovery.used(choice["tool"])
            if discovery and choice["tool"] == "discover_tools":
                result = discovery.discover(choice["arguments"])
            elif (
                known[choice["tool"]].get("mutates") or choice["tool"] == "web_search"
            ) and fingerprint in cached:
                result = cached[fingerprint]
                action["reused"] = True
            else:
                tool_name, arguments = choice["tool"], copy.deepcopy(choice["arguments"])
                request_id = prefix + ":" + fingerprint[:20]

                def call(child, name=tool_name, values=arguments, identity=request_id):
                    child.check()
                    if check:
                        check()
                    with child.manager.child_scope(child.record["id"]):
                        return invoke(name, values, identity)

                with context.manager.child_scope(context.record["id"]):
                    dispatched = context.manager.submit(
                        "tool-call", "Running " + tool_name, call, lane="tool"
                    )
                action["dispatch_job_id"] = dispatched["id"]
                notify()
                result = wait_job(dispatched["id"], context, deadline)["result"]
                child_id = (
                    (
                        result.get("job_id")
                        or (
                            result.get("id")
                            if result.get("status") in {"queued", "running"} and result.get("kind")
                            else None
                        )
                    )
                    if isinstance(result, dict)
                    else None
                )
                if child_id:
                    action["job_id"] = child_id
                    notify()
                    # A download or a generation takes as long as it takes. Its waiting time is
                    # not the model's working time, so it must not use up the run's time limit.
                    waited = time.monotonic()
                    result = {"job": wait_job(child_id, context, waited + MAX_JOB_WAIT)}
                    deadline += time.monotonic() - waited
                if known[choice["tool"]].get("mutates") or choice["tool"] == "web_search":
                    cached[fingerprint] = result
            action.update(status="completed", result=result, finished_at=now())
            failures = 0
        except OutcomeUnknown:
            action.update(status="outcome_unknown", finished_at=now())
            notify()
            raise
        except UserError as exc:
            action.update(status="failed", error=str(exc), finished_at=now())
            result = {"error": str(exc)}
            failures += 1
        notify()
        if (
            action.get("reused")
            and choice["tool"] == "web_search"
            and isinstance(result, dict)
            and result.get("status") == "unavailable"
        ):
            return {
                "content": "Web search is temporarily unavailable or returned no relevant results. I could not verify this topic. Give me a direct website URL to read, or try a different query later.",
                "actions": actions,
            }
        if isinstance(result, dict) and result.get("confirmation_required"):
            return {
                "content": result.get("message", "Waiting for confirmation in Servus."),
                "actions": actions,
                "approval_id": result.get("approval_id"),
                "awaiting_confirmation": True,
            }
        if failures >= MAX_FAILURES:
            raise UserError(
                "Several actions in a row did not work. Check the action details before trying again."
            )
        messages.extend(
            [
                {"role": "assistant", "content": json.dumps(choice, ensure_ascii=False)},
                {
                    "role": "user",
                    "content": tool_result_content(
                        result, model.get("context_options", {}).get("auto_compact", True)
                    ),
                },
            ]
        )
    raise AssertionError("The answer-only decision must finish the session.")
